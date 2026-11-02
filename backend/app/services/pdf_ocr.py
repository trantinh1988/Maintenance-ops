"""OCR cho PDF scan (ảnh, không có lớp chữ) bằng Tesseract — bước trước của công cụ PDF sang Word / Excel.

PyMuPDF render từng trang thành ảnh xám 300 dpi, gọi `tesseract … tsv` (CLI, không cần pytesseract)
để lấy chữ kèm tọa độ, rồi:
- Word: mỗi đoạn Tesseract nhận ra = một đoạn văn, ngắt trang giữa các trang; trang có bảng
  (≥ 2 hàng nhiều ô) thì các hàng nhiều ô liền nhau thành bảng Word.
- Excel: mỗi dòng chữ = một hàng; các cụm chữ cách xa nhau tách thành ô, gom cột theo vị trí x
  trên cả trang (bảng scan thẳng hàng thì ra đúng cột).

Máy chủ cần gói `tesseract-ocr` + dữ liệu ngôn ngữ (`tesseract-ocr-vie`), xem backend/Dockerfile.
"""
import csv
import functools
import io
import logging
import os
import shutil
import subprocess
from pathlib import Path

logger = logging.getLogger(__name__)

DPI = 300
PAGE_TIMEOUT_SECONDS = 180
# OCR chậm (~3–8 giây / trang): giới hạn riêng, file dài thì chọn trang.
MAX_OCR_PAGES = 60
MIN_WORD_CONF = 30
# Hai cụm chữ trên cùng dòng cách nhau hơn ngần này lần chiều cao chữ = hai ô khác nhau.
CELL_GAP_RATIO = 1.6
# Đầu ô lệch nhau dưới ngần này phần bề rộng trang = cùng một cột.
COLUMN_TOLERANCE = 0.025

OCR_LANGUAGES = {
    'vie+eng': 'Tiếng Việt + Anh',
    'vie': 'Tiếng Việt',
    'eng': 'Tiếng Anh',
    'chi_sim': 'Tiếng Trung (giản thể)',
    'jpn': 'Tiếng Nhật',
    'kor': 'Tiếng Hàn',
}
DEFAULT_LANG = 'vie+eng'


class OcrError(Exception):
    """Lỗi có câu báo cho người dùng."""


def tesseract_cmd():
    return os.environ.get('TESSERACT_CMD') or shutil.which('tesseract') or ''


@functools.lru_cache(maxsize=1)
def _installed_langs(cmd):
    try:
        result = subprocess.run([cmd, '--list-langs'], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return frozenset()
    lines = (result.stdout or '').splitlines()
    return frozenset(line.strip() for line in lines[1:] if line.strip())


def installed_langs():
    cmd = tesseract_cmd()
    return _installed_langs(cmd) if cmd else frozenset()


def is_available():
    return bool(installed_langs())


def available_languages():
    """Lựa chọn ngôn ngữ OCR mà máy chủ có dữ liệu."""
    langs = installed_langs()
    return [
        {'value': code, 'label': label}
        for code, label in OCR_LANGUAGES.items()
        if all(part in langs for part in code.split('+'))
    ]


def resolve_lang(code):
    allowed = {item['value'] for item in available_languages()}
    if code in allowed:
        return code
    for fallback in (DEFAULT_LANG, 'eng'):
        if fallback in allowed:
            return fallback
    raise OcrError('Máy chủ chưa có dữ liệu ngôn ngữ cho OCR.')


# ---------- Nhận dạng ----------

def _render_page(doc, page_no, path):
    import fitz

    page = doc[page_no - 1]
    pixmap = page.get_pixmap(dpi=DPI, colorspace=fitz.csGRAY)
    pixmap.save(str(path))
    return pixmap.width


def _run_tesseract(image, lang):
    env = {**os.environ, 'OMP_THREAD_LIMIT': '2'}
    try:
        result = subprocess.run(
            [tesseract_cmd(), str(image), 'stdout', '-l', lang, '--psm', '3', 'tsv'],
            capture_output=True, timeout=PAGE_TIMEOUT_SECONDS, env=env,
        )
    except subprocess.TimeoutExpired:
        raise OcrError('Một trang OCR quá lâu. Thử chọn ít trang hơn hoặc scan lại rõ hơn.') from None
    except OSError:
        raise OcrError('Máy chủ chưa cài Tesseract OCR. Báo quản trị viên build lại backend.') from None
    if result.returncode != 0:
        logger.warning('tesseract failed: %s', (result.stderr or b'')[:500])
        raise OcrError('Tesseract không đọc được trang này.')
    return result.stdout.decode('utf-8', 'replace')


def parse_tsv(text):
    """TSV của Tesseract → các dòng [{block, par, words: [(left, top, width, height, text)]}] theo thứ tự đọc."""
    lines = {}
    order = []
    reader = csv.DictReader(io.StringIO(text), delimiter='\t', quoting=csv.QUOTE_NONE)
    for row in reader:
        word = (row.get('text') or '').strip()
        if row.get('level') != '5' or not word:
            continue
        try:
            conf = float(row.get('conf') or -1)
            box = tuple(int(row[key]) for key in ('left', 'top', 'width', 'height'))
            key = (int(row['block_num']), int(row['par_num']), int(row['line_num']))
        except (KeyError, TypeError, ValueError):
            continue
        if conf < MIN_WORD_CONF and len(word) <= 1:
            # Chấm bẩn, vạch kẻ bảng bị đọc thành ký tự lẻ.
            continue
        if key not in lines:
            lines[key] = {'block': key[0], 'par': key[1], 'words': []}
            order.append(key)
        lines[key]['words'].append((*box, word))
    return [lines[key] for key in order]


def _join_lines(texts):
    result = ''
    for text in texts:
        if result.endswith('-') and len(result) > 1 and result[-2].isalpha():
            result = result[:-1] + text
        else:
            result = f'{result} {text}' if result else text
    return result


def paragraphs(lines):
    """Gộp các dòng cùng đoạn (block + par) thành một đoạn văn; nối chữ bị ngắt bằng gạch nối."""
    result = []
    current_key = None
    for line in lines:
        key = (line['block'], line['par'])
        text = ' '.join(word[4] for word in line['words'])
        if key != current_key:
            result.append([])
            current_key = key
        result[-1].append(text)
    return [_join_lines(texts) for texts in result if texts]


def _line_segments(line):
    """Tách một dòng thành các cụm chữ (ô) theo khoảng trống lớn: [(left, text)]."""
    words = sorted(line['words'], key=lambda word: word[0])
    heights = sorted(word[3] for word in words)
    gap_limit = heights[len(heights) // 2] * CELL_GAP_RATIO
    segments = []
    for left, _top, width, _height, text in words:
        if segments and left - segments[-1][2] <= gap_limit:
            segments[-1][1].append(text)
            segments[-1][2] = left + width
        else:
            segments.append([left, [text], left + width])
    return [(left, ' '.join(texts)) for left, texts, _right in segments]


def visual_rows(lines):
    """Gộp các dòng Tesseract nằm ngang hàng nhau thành một hàng.

    Bảng scan: Tesseract thường coi mỗi cột là một khối riêng, nên một hàng của bảng
    bị tách thành nhiều dòng ở các khối khác nhau nhưng cùng tọa độ y.
    """
    boxes = []
    for line in lines:
        top = min(word[1] for word in line['words'])
        bottom = max(word[1] + word[3] for word in line['words'])
        boxes.append((top, bottom, line['words']))
    rows = []
    for top, bottom, words in sorted(boxes, key=lambda item: item[0]):
        center = (top + bottom) / 2
        if rows and rows[-1]['top'] <= center <= rows[-1]['bottom']:
            rows[-1]['words'].extend(words)
            rows[-1]['bottom'] = max(rows[-1]['bottom'], bottom)
        else:
            rows.append({'top': top, 'bottom': bottom, 'words': list(words)})
    return rows


def table_rows(lines, page_width):
    """Các dòng của một trang → ma trận ô; cột gom theo vị trí bắt đầu của ô trên cả trang."""
    rows = [_line_segments(row) for row in visual_rows(lines)]
    tolerance = max(1, page_width * COLUMN_TOLERANCE)
    anchors = []
    for left in sorted(left for row in rows for left, _text in row):
        if not anchors or left - anchors[-1][-1] > tolerance:
            anchors.append([left])
        else:
            anchors[-1].append(left)
    starts = [group[0] for group in anchors]

    def column(left):
        index = 0
        for position, start in enumerate(starts):
            if start <= left + tolerance:
                index = position
        return index

    matrix = []
    for row in rows:
        cells = [None] * len(starts)
        for left, text in row:
            index = column(left)
            cells[index] = f'{cells[index]} {text}' if cells[index] else text
        while cells and cells[-1] is None:
            cells.pop()
        matrix.append(cells)
    return matrix


def ocr_pages(source, pages, lang, workdir, on_page=None):
    """[(số trang, các dòng, bề rộng ảnh)] cho các trang đã chọn (None = tất cả)."""
    import fitz

    workdir = Path(workdir)
    result = []
    with fitz.open(str(source)) as doc:
        numbers = pages or list(range(1, doc.page_count + 1))
        for index, page_no in enumerate(numbers, start=1):
            image = workdir / f'ocr-{page_no}.png'
            try:
                width = _render_page(doc, page_no, image)
                lines = parse_tsv(_run_tesseract(image, lang))
            finally:
                try:
                    image.unlink()
                except OSError:
                    pass
            result.append((page_no, lines, width))
            if on_page:
                on_page(index, len(numbers))
    return result


# ---------- Ghi file ----------

def _is_table_page(matrix):
    return sum(1 for row in matrix if _filled(row) > 1) >= 2


def _filled(row):
    return len([cell for cell in row if cell])


def _add_table(doc, rows):
    width = max(len(row) for row in rows)
    table = doc.add_table(rows=len(rows), cols=width)
    table.style = 'Table Grid'
    for r, row in enumerate(rows):
        for c in range(width):
            table.cell(r, c).text = (row[c] if c < len(row) else None) or ''


def _write_table_page(doc, matrix):
    """Trang có bảng: hàng nhiều ô liền nhau = bảng Word, hàng một ô = đoạn văn."""
    pending = []
    for row in matrix:
        if _filled(row) > 1:
            pending.append(row)
            continue
        if pending:
            _add_table(doc, pending)
            pending = []
        text = next((cell for cell in row if cell), '')
        if text:
            doc.add_paragraph(text)
    if pending:
        _add_table(doc, pending)


def write_docx(scanned, target):
    """Kết quả OCR → Word: đoạn văn theo thứ tự đọc (trang có bảng ghi thành bảng), mỗi trang PDF một trang Word."""
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.shared import Pt

    doc = Document()
    doc.styles['Normal'].font.size = Pt(11)
    for position, (page_no, lines, width) in enumerate(scanned):
        if position:
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        if not lines:
            doc.add_paragraph(f'(Trang {page_no}: không nhận ra chữ)')
            continue
        matrix = table_rows(lines, width)
        if _is_table_page(matrix):
            _write_table_page(doc, matrix)
        else:
            for text in paragraphs(lines):
                doc.add_paragraph(text)
    doc.save(str(target))


def extracted_for_xlsx(scanned):
    """Kết quả OCR → cấu trúc (số trang, [bảng], [dòng]) mà pdf_convert ghi ra Excel.

    Trang có từ 2 hàng nhiều ô = bảng (một dòng căn đều lỡ tách ô không biến cả trang thành bảng);
    còn lại = văn bản theo dòng.
    """
    result = []
    for page_no, lines, width in scanned:
        matrix = table_rows(lines, width) if lines else []
        if _is_table_page(matrix):
            result.append((page_no, [matrix], []))
        else:
            result.append((page_no, [], [next(cell for cell in row if cell) for row in matrix if any(row)]))
    return result
