"""Công cụ PDF sang Word / Excel và dịch tài liệu (trang Công cụ kỹ thuật).

Nhận 3 loại file (nhận theo nội dung, không theo đuôi):
- PDF → Word (pdf2docx) hoặc Excel (pdfplumber + openpyxl); PDF scan đọc bằng OCR Tesseract
  (services/pdf_ocr.py) hoặc Gemini layout (services/gemini_ocr.py); tùy chọn dịch.
- Word (.docx) / Excel (.xlsx) → bản dịch cùng định dạng (services/doc_translate.py).

Hai bước, để giao diện chỉ hiện tùy chọn hợp với file:
1. `stage_upload`: lưu file, đọc thông tin (số trang, PDF scan hay văn bản, số ký tự cần dịch)
   → việc ở trạng thái `uploaded`.
2. `start_job`: nhận tùy chọn, chạy ở luồng nền. Chạy lại một việc đã xong / lỗi với tùy chọn khác
   tạo việc mới từ cùng file gốc (không phải tải lên lại).
`create_job` = cả hai bước (API một lần, giữ cho tương thích).

Chạy ở luồng nền trong tiến trình gunicorn: chuyển file lớn mất hàng phút, không được giữ worker
đồng bộ (4 worker phục vụ cả ứng dụng) và không vượt timeout 120 giây.
Trạng thái mỗi việc là `status.json` trong thư mục tạm dùng chung của container, nên worker nào
nhận câu hỏi trạng thái cũng đọc được; `list_jobs` đọc lại các việc của người dùng (giao diện
nối lại tiến trình và hiện "File gần đây" khi quay lại tab). File gốc và kết quả xóa sau 1 giờ
không dùng, mỗi người giữ tối đa MAX_JOBS_PER_USER việc.

Thư viện chỉ import trong hàm: worker nền (backup-cron, plan-cache-warmer) nạp urls.py khi chạy
system check, không được chết vì máy chủ chưa cài pdf2docx.
"""
import json
import logging
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
from pathlib import Path

from app.services import doc_translate, gemini_ocr, gemini_translate, pdf_ocr
from app.services.office_text import clean_text, number_value

logger = logging.getLogger(__name__)

MAX_BYTES = 30 * 1024 * 1024
MAX_PAGES = 200
JOB_TTL_SECONDS = 60 * 60
STALE_RUNNING_SECONDS = 20 * 60
MAX_JOBS_PER_USER = 8
SOURCE_KINDS = ('pdf', 'docx', 'xlsx')
TARGETS = ('docx', 'xlsx')
EXCEL_MODES = ('per_page', 'single')
# auto = OCR khi PDF không có lớp chữ; force = luôn OCR (lớp chữ hỏng / lẫn trang scan); off = không OCR.
OCR_MODES = ('auto', 'force', 'off')
# tesseract = CLI nhanh; gemini = layout AI (cột/dòng chuẩn hơn, cần API key, chậm hơn).
OCR_ENGINES = ('tesseract', 'gemini')
JOB_RE = re.compile(r'^[0-9a-f]{32}$')
PAGE_PART_RE = re.compile(r'^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$')
PAGE_SPEC_MAX_CHARS = 200
# Ít hơn số này ký tự trên các trang đầu = PDF là ảnh scan, không có lớp chữ.
MIN_TEXT_CHARS = 20
SAMPLE_PAGES = 5

ACTIVE_STATES = ('queued', 'running')
FINISHED_STATES = ('done', 'failed')
# Mỗi tiến trình gunicorn chỉ chuyển một file một lúc; việc khác xếp hàng.
_slot = threading.BoundedSemaphore(1)


class ConvertError(Exception):
    """Lỗi có câu báo cho người dùng."""


# ---------- Thư mục việc ----------

def jobs_root():
    path = Path(tempfile.gettempdir()) / 'mnt_pdf_convert'
    path.mkdir(parents=True, exist_ok=True)
    return path


def job_dir(job_id):
    if not JOB_RE.match(str(job_id or '')):
        return None
    path = jobs_root() / job_id
    return path if path.is_dir() else None


def read_status(path):
    try:
        return json.loads((path / 'status.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def _write_status(path, data):
    tmp = path / 'status.json.tmp'
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
    os.replace(tmp, path / 'status.json')


def _update_status(path, **changes):
    data = read_status(path) or {}
    data.update(changes)
    _write_status(path, data)
    return data


def sweep_jobs(now=None):
    """Xóa việc không dùng quá 1 giờ (file gốc và file kết quả)."""
    now = now or time.time()
    for child in jobs_root().iterdir():
        try:
            if child.is_dir() and now - child.stat().st_mtime > JOB_TTL_SECONDS:
                shutil.rmtree(child, ignore_errors=True)
        except OSError:
            continue


def _user_jobs(owner_id):
    """[(path, data)] của một người, mới nhất trước."""
    items = []
    for child in jobs_root().iterdir():
        data = read_status(child) if child.is_dir() else None
        if data and data.get('owner') == owner_id:
            items.append((child, data))
    items.sort(key=lambda item: item[1].get('created') or 0, reverse=True)
    return items


def _trim_user_jobs(owner_id):
    """Giữ tối đa MAX_JOBS_PER_USER việc mỗi người (bỏ việc cũ nhất không đang chạy)."""
    for path, data in _user_jobs(owner_id)[MAX_JOBS_PER_USER:]:
        if public_status(data)['state'] not in ACTIVE_STATES:
            shutil.rmtree(path, ignore_errors=True)


def user_has_active_job(user_id):
    return any(public_status(data)['state'] in ACTIVE_STATES for _path, data in _user_jobs(user_id))


def list_jobs(owner_id):
    sweep_jobs()
    return [public_status(data) for _path, data in _user_jobs(owner_id)]


def delete_job(path, data):
    if public_status(data)['state'] in ACTIVE_STATES:
        raise ConvertError('Việc đang chạy, chờ xong rồi xóa.')
    shutil.rmtree(path, ignore_errors=True)


def public_status(data, now=None):
    """Trạng thái trả cho trình duyệt; việc treo quá lâu (worker bị khởi động lại) coi như lỗi."""
    now = now or time.time()
    state = data.get('state')
    touched = next((data[key] for key in ('updated', 'created') if data.get(key) is not None), now)
    if state in ACTIVE_STATES and now - float(touched) > STALE_RUNNING_SECONDS:
        state = 'failed'
        data = {**data, 'error': 'Quá thời gian xử lý. Vui lòng chuyển lại.'}
    return {
        'job_id': data.get('job_id'),
        'state': state,
        'source_kind': data.get('source_kind') or 'pdf',
        'target': data.get('target'),
        'source_name': data.get('source_name'),
        'source_size': data.get('source_size'),
        'output_name': data.get('output_name'),
        'pages': data.get('pages'),
        'has_text': data.get('has_text'),
        'chars': data.get('chars'),
        'has_drawings': bool(data.get('has_drawings')),
        'page_marks': bool(data.get('page_marks')),
        'sheets': data.get('sheets') or [],
        'error': data.get('error') or '',
        'warning': data.get('warning') or '',
        'seconds': data.get('seconds'),
        'progress': data.get('progress'),
        'step': data.get('step') or '',
        'page_spec': data.get('page_spec') or '',
        'selected_pages': data.get('selected_pages'),
        'excel_mode': data.get('excel_mode') or '',
        'translate': bool(data.get('translate')),
        'ocr': bool(data.get('ocr')),
        'ocr_engine': data.get('ocr_engine') or '',
        'ocr_lang': data.get('ocr_lang') or '',
        'source_lang': data.get('source_lang') or '',
        'target_lang': data.get('target_lang') or '',
        'created': data.get('created'),
        'started': data.get('started'),
        'expires_at': (float(touched) + JOB_TTL_SECONDS) if touched else None,
    }


def output_name_for(source_name, target, lang=''):
    base = os.path.splitext(os.path.basename(str(source_name or 'tai-lieu')))[0]
    base = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', '_', base).strip(' ._') or 'tai-lieu'
    suffix = f'_{lang}' if lang else ''
    return f'{base[:120]}{suffix}.{target}'


# ---------- Kiểm tra file ----------

def _check_ocr(lang, page_count, has_text, engine='tesseract'):
    """Kiểm tra engine OCR sẵn sàng và số trang trong giới hạn.

    Tesseract: trả về mã ngôn ngữ. Gemini: trả về '' (model tự nhận ngôn ngữ).
    """
    if engine == 'gemini':
        if not gemini_ocr.is_ready():
            raise ConvertError(
                'OCR Gemini cần API key. Vào Hệ thống → Cài đặt để nhập key, '
                'hoặc chọn engine Tesseract nếu máy chủ đã cài OCR.'
            )
        if page_count > gemini_ocr.MAX_OCR_PAGES:
            raise ConvertError(
                f'OCR Gemini tối đa {gemini_ocr.MAX_OCR_PAGES} trang mỗi lần '
                f'(đang chọn {page_count} trang). Chọn "Chọn trang cụ thể", vd. 1-30.'
            )
        return ''
    if not pdf_ocr.is_available():
        if gemini_ocr.is_ready():
            raise ConvertError(
                'Máy chủ chưa cài Tesseract OCR. Chọn engine "Gemini (layout)" hoặc báo quản trị viên build lại backend.'
            )
        if has_text:
            raise ConvertError('Máy chủ chưa cài Tesseract OCR. Tắt "Luôn OCR" hoặc báo quản trị viên build lại backend.')
        raise ConvertError(
            'PDF này là ảnh scan (không có lớp chữ) và máy chủ chưa cài Tesseract OCR nên chưa đọc được. '
            'Bật OCR Gemini (cần API key ở Hệ thống → Cài đặt) hoặc báo quản trị viên build lại backend.'
        )
    if page_count > pdf_ocr.MAX_OCR_PAGES:
        raise ConvertError(
            f'OCR tối đa {pdf_ocr.MAX_OCR_PAGES} trang mỗi lần (file đang chọn {page_count} trang). '
            'Chọn "Chọn trang cụ thể" và chuyển từng phần, vd. 1-60.'
        )
    try:
        return pdf_ocr.resolve_lang(lang or pdf_ocr.DEFAULT_LANG)
    except pdf_ocr.OcrError as exc:
        raise ConvertError(str(exc)) from None


def parse_page_spec(spec, total):
    """`1, 3, 5-10` → [1, 3, 5, …, 10] (số trang từ 1, tăng dần, không trùng).

    Chuỗi trống = toàn bộ tài liệu (trả về None). Raise ConvertError với câu báo dễ hiểu.
    """
    text = str(spec or '').strip().replace(';', ',')
    if not text:
        return None
    if len(text) > PAGE_SPEC_MAX_CHARS:
        raise ConvertError('Chuỗi trang quá dài.')
    pages = set()
    for part in text.split(','):
        if not part.strip():
            continue
        match = PAGE_PART_RE.match(part)
        if not match:
            raise ConvertError(f'Không hiểu "{part.strip()}". Nhập số trang hoặc khoảng trang, vd. 1, 3, 5-10.')
        start = int(match.group(1))
        end = int(match.group(2) or start)
        if start < 1:
            raise ConvertError('Số trang bắt đầu từ 1.')
        if start > end:
            raise ConvertError(f'Khoảng "{part.strip()}" bị ngược — số đầu phải nhỏ hơn số sau.')
        if end > total:
            raise ConvertError(f'File chỉ có {total} trang, không có trang {end}.')
        pages.update(range(start, end + 1))
    if not pages:
        raise ConvertError('Chưa nhập trang nào. Vd. 1, 3, 5-10.')
    return sorted(pages)


def inspect_pdf_info(path):
    """(số trang, có lớp chữ không). Raise ConvertError khi file hỏng / khóa / quá dài."""
    import pdfplumber
    from pdfminer.pdfdocument import PDFPasswordIncorrect

    try:
        with pdfplumber.open(path) as pdf:
            pages = len(pdf.pages)
            if pages == 0:
                raise ConvertError('File PDF không có trang nào.')
            if pages > MAX_PAGES:
                raise ConvertError(f'File có {pages} trang, tối đa {MAX_PAGES} trang mỗi lần. Hãy tách file rồi chuyển từng phần.')
            chars = 0
            for page in pdf.pages[:SAMPLE_PAGES]:
                chars += len((page.extract_text() or '').strip())
                if chars >= MIN_TEXT_CHARS:
                    break
    except ConvertError:
        raise
    except Exception as exc:
        # pdfplumber bọc lỗi của pdfminer trong PdfminerException(args[0] = lỗi gốc).
        inner = exc.args[0] if exc.args else None
        if isinstance(exc, PDFPasswordIncorrect) or isinstance(inner, PDFPasswordIncorrect):
            raise ConvertError('PDF đang khóa bằng mật khẩu. Hãy mở khóa rồi chuyển lại.')
        logger.warning('pdf inspect failed: %s', exc)
        raise ConvertError('Không đọc được file PDF. File có thể bị hỏng hoặc không phải PDF.')
    return pages, chars >= MIN_TEXT_CHARS


SCANNED_MESSAGE = (
    'PDF này là ảnh scan (không có lớp chữ) nên không chuyển trực tiếp được. '
    'Bật "Nhận dạng chữ (OCR)" để đọc chữ từ ảnh.'
)


def inspect_pdf(path):
    """Số trang của PDF dạng văn bản; PDF scan bị từ chối (dùng khi tắt OCR)."""
    pages, has_text = inspect_pdf_info(path)
    if not has_text:
        raise ConvertError(SCANNED_MESSAGE)
    return pages


def _detect_kind(upload):
    head = upload.read(8)
    upload.seek(0)
    if head.startswith(b'%PDF-'):
        return 'pdf'
    if head.startswith(b'PK\x03\x04'):
        return 'office'
    if head.startswith(b'\xd0\xcf\x11\xe0'):
        raise ConvertError('File Word / Excel đời cũ (.doc, .xls). Mở bằng Word / Excel, Lưu thành .docx / .xlsx rồi tải lên lại.')
    raise ConvertError('Chỉ nhận file PDF, Word (.docx) hoặc Excel (.xlsx).')


# ---------- Word ----------

def convert_to_docx(source, target, pages=None):
    """`pages` = số trang (từ 1) cần chuyển; None = toàn bộ."""
    from pdf2docx import Converter

    converter = Converter(str(source))
    try:
        if pages:
            converter.convert(str(target), pages=[page - 1 for page in pages], multi_processing=False)
        else:
            converter.convert(str(target), multi_processing=False)
    finally:
        converter.close()


def translate_docx(path, translator):
    """Dịch file Word tại chỗ, giữ kiểu chữ từng phần trong đoạn (xem services/doc_translate.py)."""
    doc_translate.translate_docx(path, translator)


# ---------- Excel ----------

def _cell_value(raw):
    """Giá trị ghi vào ô: chữ đã làm sạch, hoặc số khi không mơ hồ.

    "1.234" giữ chữ (có thể là 1234 hoặc 1,234); "1.234.567", "12,5" thành số; mã có số 0 đầu giữ chữ.
    """
    if raw is None:
        return None
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

    text = ILLEGAL_CHARACTERS_RE.sub('', clean_text(raw))
    if not text:
        return None
    number = number_value(text)
    return number[0] if number else text


def _set_cell(ws, row, column, raw):
    cell = ws.cell(row=row, column=column, value=_cell_value(raw))
    if isinstance(cell.value, str):
        # Chữ bắt đầu bằng "=" là chữ, không phải công thức (Excel hiện #NAME?).
        cell.data_type = 's'
    elif cell.value is not None:
        number = number_value(clean_text(raw))
        if number and number[1]:
            cell.number_format = number[1]
    return cell


def _sheet_title(title, used):
    title = re.sub(r'[\\/*?:\[\]]', ' ', title)[:31].strip() or 'Sheet'
    candidate = title
    index = 2
    while candidate.lower() in used:
        suffix = f' ({index})'
        candidate = f'{title[:31 - len(suffix)]}{suffix}'
        index += 1
    used.add(candidate.lower())
    return candidate


def _table_parts(table):
    """Bảng là danh sách hàng (pdfplumber, Tesseract) hoặc dict {rows, merges, header_rows} (Gemini)."""
    if isinstance(table, dict):
        return table.get('rows') or [], table.get('merges') or [], table.get('header_rows', 1), bool(table.get('continues'))
    return table, [], 1, False


def _write_table(ws, row_index, table, styles, skip_header=False):
    """Ghi một bảng bắt đầu từ row_index (gộp ô, in đậm hàng tiêu đề). Trả về dòng kế tiếp."""
    bold, border, wrap, header_fill = styles
    rows, merges, header_rows, _continues = _table_parts(table)
    start = header_rows if skip_header else 0
    rows = rows[start:]
    for r, row in enumerate(rows):
        for c, raw in enumerate(row or []):
            cell = _set_cell(ws, row_index + r, c + 1, raw)
            cell.border = border
            cell.alignment = wrap
            if r + start < header_rows:
                cell.font = bold
                cell.fill = header_fill
    for r0, c0, r1, c1 in merges:
        r0, r1 = r0 - start, r1 - start
        if r0 < 0 or r1 < r0 or (r0 == r1 and c0 == c1):
            continue
        try:
            ws.merge_cells(start_row=row_index + r0, start_column=c0 + 1, end_row=row_index + r1, end_column=c1 + 1)
        except ValueError:
            logger.warning('xlsx merge skipped: %s', (r0, c0, r1, c1))
    return row_index + len(rows)


def _autosize(ws):
    widths = {}
    merged = {cell for rng in ws.merged_cells.ranges for row in ws.iter_rows(
        min_row=rng.min_row, max_row=rng.max_row, min_col=rng.min_col, max_col=rng.max_col) for cell in row}
    for row in ws.iter_rows():
        for cell in row:
            if cell.value is None or cell in merged:
                continue
            longest = max((len(part) for part in str(cell.value).split('\n')), default=0)
            widths[cell.column_letter] = max(widths.get(cell.column_letter, 0), longest)
    for letter, width in widths.items():
        ws.column_dimensions[letter].width = min(60, max(8, width + 2))


def _extract_pages(source, pages=None, on_page=None):
    """[(số trang, [bảng], [dòng chữ khi trang không có bảng])] theo danh sách trang đã chọn."""
    import pdfplumber

    result = []
    with pdfplumber.open(source) as pdf:
        numbers = pages or list(range(1, len(pdf.pages) + 1))
        for index, page_no in enumerate(numbers, start=1):
            page = pdf.pages[page_no - 1]
            tables = [table for table in page.extract_tables() if table and any(any(cell for cell in row) for row in table)]
            lines = [] if tables else (page.extract_text() or '').splitlines()
            result.append((page_no, tables, lines))
            if on_page:
                on_page(index, len(numbers))
    return result


def _translate_extracted(extracted, translator):
    """Dịch chữ trong ô bảng và dòng văn bản; ô số giữ nguyên."""
    texts = []
    for _page_no, tables, lines in extracted:
        for table in tables:
            for row in _table_parts(table)[0]:
                texts.extend(str(raw) for raw in row or [] if isinstance(_cell_value(raw), str))
        texts.extend(str(line) for line in lines if isinstance(_cell_value(line), str))
    mapping = dict(zip(texts, translator.translate_many(texts)))

    def swap(raw):
        return mapping.get(str(raw), raw) if raw is not None else raw

    def swap_table(table):
        rows = [[swap(raw) for raw in row or []] for row in _table_parts(table)[0]]
        return {**table, 'rows': rows} if isinstance(table, dict) else rows

    return [
        (page_no, [swap_table(table) for table in tables], [swap(line) for line in lines])
        for page_no, tables, lines in extracted
    ]


def convert_to_xlsx(source, target, mode='per_page', pages=None, translator=None, on_extract=None, extracted=None):
    """Bảng trong PDF → Excel. Trang không có bảng: ghi văn bản theo dòng (chế độ mỗi trang một sheet).

    `pages` = số trang (từ 1) cần lấy; `translator` = gemini_translate.Translator khi bật dịch;
    `extracted` = nội dung đã có sẵn (kết quả OCR) thay cho đọc bằng pdfplumber.
    Chế độ một sheet: bảng nối tiếp sang trang sau (OCR Gemini, `continues`) ghi liền, bỏ tiêu đề lặp.
    Trả về câu cảnh báo (hoặc '') để hiện cho người dùng.
    """
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    thin = Side(style='thin', color='BFBFBF')
    styles = (
        Font(bold=True),
        Border(left=thin, right=thin, top=thin, bottom=thin),
        Alignment(wrap_text=True, vertical='top'),
        PatternFill('solid', fgColor='F2F2F2'),
    )
    note_font = Font(italic=True, color='808080')

    wb = Workbook()
    wb.remove(wb.active)
    used_titles = set()
    table_count = 0
    single = wb.create_sheet(_sheet_title('Bảng', used_titles)) if mode == 'single' else None
    single_row = 1
    last_header = None

    if extracted is None:
        extracted = _extract_pages(source, pages, on_extract)
    if translator is not None:
        extracted = _translate_extracted(extracted, translator)

    for page_no, tables, lines in extracted:
        table_count += len(tables)
        if single is not None:
            for index, table in enumerate(tables, start=1):
                rows, _merges, header_rows, continues = _table_parts(table)
                header = rows[:header_rows]
                if continues and last_header is not None and len(rows[0]) == len(last_header[0]):
                    # Bảng chạy sang trang sau: ghi liền, bỏ tiêu đề nếu trang sau lặp lại tiêu đề.
                    single_row = _write_table(single, single_row - 1, table, styles, skip_header=header == last_header) + 1
                    continue
                label = single.cell(row=single_row, column=1, value=f'Trang {page_no} — Bảng {index}')
                label.font = note_font
                single_row = _write_table(single, single_row + 1, table, styles) + 1
                last_header = header or None
            continue
        ws = wb.create_sheet(_sheet_title(f'Trang {page_no}', used_titles))
        row_index = 1
        if tables:
            for index, table in enumerate(tables, start=1):
                if len(tables) > 1:
                    ws.cell(row=row_index, column=1, value=f'Bảng {index}').font = note_font
                    row_index += 1
                row_index = _write_table(ws, row_index, table, styles) + 1
        else:
            ws.cell(row=1, column=1, value='Trang này không có bảng — văn bản theo từng dòng:').font = note_font
            for offset, line in enumerate(lines, start=2):
                _set_cell(ws, offset, 1, line)
        _autosize(ws)

    if single is not None:
        if table_count == 0:
            single.cell(row=1, column=1, value='Không tìm thấy bảng nào trong PDF.').font = note_font
        _autosize(single)
    wb.save(target)

    if table_count == 0:
        if mode == 'single':
            return 'Không tìm thấy bảng nào trong PDF. Chọn "Mỗi trang một sheet" để lấy văn bản theo dòng, hoặc chuyển sang Word.'
        return 'Không tìm thấy bảng nào trong PDF — đã xuất văn bản theo từng dòng. PDF chủ yếu là chữ thì nên chuyển sang Word.'
    return ''


# ---------- Việc ----------

def stage_upload(upload, *, owner_id):
    """Bước 1: kiểm tra, lưu file và đọc thông tin. Trả về trạng thái việc `uploaded`."""
    size = getattr(upload, 'size', 0) or 0
    if size <= 0:
        raise ConvertError('File trống.')
    if size > MAX_BYTES:
        raise ConvertError(f'File tối đa {MAX_BYTES // (1024 * 1024)} MB.')
    detected = _detect_kind(upload)

    sweep_jobs()
    job_id = uuid.uuid4().hex
    path = jobs_root() / job_id
    path.mkdir()
    source = path / 'source.bin'
    info = {}
    try:
        with open(source, 'wb') as handle:
            for chunk in upload.chunks():
                handle.write(chunk)
        kind = 'pdf' if detected == 'pdf' else doc_translate.office_kind(source)
        if kind is None:
            raise ConvertError('Chỉ nhận file PDF, Word (.docx) hoặc Excel (.xlsx).')
        # Đổi tên theo loại trước khi đọc: openpyxl từ chối file không có đuôi .xlsx.
        os.replace(source, path / f'source.{kind}')
        source = path / f'source.{kind}'
        if kind == 'pdf':
            info['pages'], info['has_text'] = inspect_pdf_info(source)
        else:
            try:
                info.update(doc_translate.inspect_office(source, kind))
            except doc_translate.DocError as exc:
                raise ConvertError(str(exc)) from None
            if not info['chars']:
                raise ConvertError('File không có chữ nào để dịch.')
            if info['chars'] > doc_translate.MAX_TRANSLATE_CHARS:
                raise ConvertError(
                    f'File có khoảng {info["chars"]:,} ký tự, tối đa {doc_translate.MAX_TRANSLATE_CHARS:,} ký tự mỗi lần. '
                    'Tách file rồi dịch từng phần.'.replace(',', '.')
                )
            info.pop('units', None)
    except Exception:
        shutil.rmtree(path, ignore_errors=True)
        raise

    now = time.time()
    data = {
        'job_id': job_id,
        'owner': owner_id,
        'state': 'uploaded',
        'source_kind': kind,
        'source_name': os.path.basename(str(getattr(upload, 'name', '') or f'tai-lieu.{kind}'))[:200],
        'source_size': size,
        'progress': 0,
        'step': '',
        'created': now,
        'updated': now,
        **info,
    }
    _write_status(path, data)
    _trim_user_jobs(owner_id)
    return public_status(data)


def _clone_job(path, data):
    """Việc mới từ cùng file gốc (chạy lại với tùy chọn khác)."""
    kind = data.get('source_kind') or 'pdf'
    source = path / f'source.{kind}'
    if not source.is_file():
        raise ConvertError('File gốc đã hết hạn (file chỉ giữ 1 giờ). Tải file lên lại.')
    new_id = uuid.uuid4().hex
    new_path = jobs_root() / new_id
    new_path.mkdir()
    shutil.copy2(source, new_path / source.name)
    now = time.time()
    keep = ('owner', 'source_kind', 'source_name', 'source_size', 'pages', 'has_text', 'chars', 'has_drawings',
            'page_marks', 'sheets')
    clone = {'job_id': new_id, 'state': 'uploaded', 'progress': 0, 'step': '', 'created': now, 'updated': now,
             **{key: data.get(key) for key in keep}}
    _write_status(new_path, clone)
    _trim_user_jobs(data.get('owner'))
    return new_path, clone


def _validate_translate(translate, source_lang, target_lang):
    if not translate:
        return '', ''
    if target_lang not in gemini_translate.LANGUAGES or target_lang == 'auto':
        raise ConvertError('Chọn ngôn ngữ đích.')
    if source_lang not in gemini_translate.LANGUAGES:
        source_lang = 'auto'
    if source_lang == target_lang:
        raise ConvertError('Ngôn ngữ gốc và ngôn ngữ đích đang giống nhau.')
    if not gemini_translate.is_ready():
        raise ConvertError('Chưa nhập Gemini API Key. Vào Hệ thống → Cài đặt để nhập key rồi dịch lại.')
    return source_lang, target_lang


def _office_selection(path, data, kind, page_spec):
    """Trang Word / sheet Excel cần dịch (None = toàn bộ). Phạm vi chọn không có chữ → báo lỗi."""
    if not str(page_spec or '').strip():
        return None
    unit = 'sheet' if kind == 'xlsx' else 'trang'
    if kind == 'docx' and not data.get('page_marks'):
        raise ConvertError(
            'File Word này không lưu vị trí ngắt trang (thường do tạo bằng phần mềm khác Word) nên chưa chọn trang được. '
            'Mở bằng Word, bấm Lưu rồi tải lên lại, hoặc dịch toàn bộ.'
        )
    try:
        selected = parse_page_spec(page_spec, data.get('pages') or 0)
    except ConvertError as exc:
        raise ConvertError(str(exc).replace('trang', unit)) from None
    if selected and len(selected) == (data.get('pages') or 0):
        return None
    if selected:
        try:
            chars = doc_translate.count_chars(path / f'source.{kind}', kind, selected)
        except Exception:
            chars = None
        if chars == 0:
            raise ConvertError(f'{unit.capitalize()} đã chọn không có chữ nào để dịch.')
    return selected


def start_job(path, data, *, target='', excel_mode='per_page', page_spec='', translate=False,
              source_lang='auto', target_lang='vi', ocr_mode='auto', ocr_lang='', ocr_engine='tesseract'):
    """Bước 2: kiểm tra tùy chọn và chạy ở luồng nền. Việc đã xong / lỗi → tạo việc mới cùng file gốc."""
    state = public_status(data)['state']
    if state in ACTIVE_STATES:
        raise ConvertError('Việc này đang chạy.')
    owner_id = data.get('owner')
    if user_has_active_job(owner_id):
        raise ConvertError('Bạn đang có một file chuyển dở. Chờ xong rồi chuyển file tiếp theo.')
    kind = data.get('source_kind') or 'pdf'
    if excel_mode not in EXCEL_MODES:
        excel_mode = 'per_page'
    if ocr_mode not in OCR_MODES:
        ocr_mode = 'auto'
    if ocr_engine not in OCR_ENGINES:
        ocr_engine = 'tesseract'

    options = {'excel_mode': '', 'page_spec': '', 'page_list': None, 'ocr': False, 'ocr_engine': '', 'ocr_lang': ''}
    if kind == 'pdf':
        if target not in TARGETS:
            raise ConvertError('Chọn định dạng Word hoặc Excel.')
        source_lang, target_lang = _validate_translate(translate, source_lang, target_lang)
        pages = data.get('pages') or 0
        has_text = bool(data.get('has_text'))
        selected = parse_page_spec(page_spec, pages)
        use_ocr = ocr_mode == 'force' or (ocr_mode == 'auto' and not has_text)
        if not has_text and not use_ocr:
            raise ConvertError(SCANNED_MESSAGE)
        if use_ocr:
            ocr_lang = _check_ocr(ocr_lang, len(selected) if selected else pages, has_text, engine=ocr_engine)
        options.update({
            'excel_mode': excel_mode if target == 'xlsx' else '',
            'page_spec': str(page_spec or '').strip() if selected else '',
            'page_list': selected,
            'selected_pages': len(selected) if selected else pages,
            'ocr': use_ocr,
            'ocr_engine': ocr_engine if use_ocr else '',
            'ocr_lang': ocr_lang if use_ocr and ocr_engine == 'tesseract' else '',
        })
    else:
        # Word / Excel: chỉ dịch, ra cùng định dạng; chọn trang (Word) / sheet (Excel), phần còn lại giữ nguyên.
        target = kind
        translate = True
        source_lang, target_lang = _validate_translate(True, source_lang, target_lang)
        selected = _office_selection(path, data, kind, page_spec)
        options.update({
            'page_spec': str(page_spec or '').strip() if selected else '',
            'page_list': selected,
            'selected_pages': len(selected) if selected else data.get('pages'),
        })

    if state in FINISHED_STATES:
        path, data = _clone_job(path, data)
    now = time.time()
    data.update(options)
    data.update({
        'state': 'queued',
        'target': target,
        'output_name': output_name_for(data.get('source_name'), target, target_lang if translate else ''),
        'translate': bool(translate),
        'source_lang': source_lang if translate else '',
        'target_lang': target_lang if translate else '',
        'error': '',
        'warning': '',
        'seconds': None,
        'progress': 0,
        'step': 'Đang xếp hàng',
        'started': now,
        'updated': now,
    })
    _write_status(path, data)
    start_worker(path)
    return public_status(data)


def create_job(upload, *, owner_id, **options):
    """Tải lên + chạy trong một lần (API cũ). Lỗi tùy chọn → xóa file vừa lưu."""
    staged = stage_upload(upload, owner_id=owner_id)
    path = job_dir(staged['job_id'])
    try:
        return start_job(path, read_status(path), **options)
    except Exception:
        shutil.rmtree(path, ignore_errors=True)
        raise


def _progress_reporter(path, start, end, label):
    """on_progress(done, total) → ghi % trong khoảng [start, end] vào status.json."""

    def report(done, total):
        share = (done / total) if total else 1
        _update_status(
            path,
            progress=int(start + (end - start) * share),
            step=f'{label} ({done}/{total})' if total else label,
            updated=time.time(),
        )

    return report


def _status_reporter(path):
    """on_status(text) → dòng tiến trình (vd. "Model X không phản hồi — chuyển sang Y")."""

    def report(text):
        _update_status(path, step=text, updated=time.time())

    return report


def _translator(path, data, start):
    if not data.get('translate'):
        return None
    return gemini_translate.Translator.from_settings(
        target=data.get('target_lang') or 'vi',
        source=data.get('source_lang') or 'auto',
        on_progress=_progress_reporter(path, start, 95, 'Đang dịch đoạn'),
        on_status=_status_reporter(path),
    )


def _convert(path, data, output):
    """Chạy chuyển đổi (+ dịch) của một việc. Trả về câu cảnh báo."""
    kind = data.get('source_kind') or 'pdf'
    source = path / f'source.{kind}'
    if kind in ('docx', 'xlsx'):
        translator = _translator(path, data, 5)
        _update_status(path, progress=3, step='Đang đọc tài liệu', updated=time.time())
        selected = data.get('page_list') or None
        if kind == 'docx':
            doc_translate.translate_docx(source, translator, target=output, pages=selected)
            return ''
        doc_translate.translate_xlsx(source, translator, target=output, sheets=selected)
        if data.get('has_drawings'):
            return 'File có hình / biểu đồ: Excel sau khi dịch có thể không giữ được các đối tượng này — kiểm tra lại.'
        return ''

    pages = data.get('page_list') or None
    translator = _translator(path, data, 45 if data['target'] == 'docx' else 30)
    if data.get('ocr'):
        return _convert_ocr(path, data, output, pages, translator)
    if data['target'] == 'docx':
        _update_status(path, progress=5, step='Đang dựng file Word', updated=time.time())
        convert_to_docx(source, output, pages)
        if translator is not None:
            _update_status(path, progress=45, step='Đang dịch bằng Gemini', updated=time.time())
            translate_docx(output, translator)
        return ''
    extract_end = 30 if translator is not None else 90
    return convert_to_xlsx(
        source, output, data.get('excel_mode') or 'per_page',
        pages=pages, translator=translator,
        on_extract=_progress_reporter(path, 5, extract_end, 'Đang đọc bảng trang'),
    )


OCR_WARNING = 'Chữ được nhận dạng từ ảnh (OCR) — kiểm tra lại số liệu, tên riêng trước khi dùng.'
OCR_GEMINI_WARNING = (
    'Chữ và bảng được nhận dạng bằng Gemini (layout AI) — kiểm tra lại số liệu, tên riêng trước khi dùng.'
)


def _convert_ocr(path, data, output, pages, translator):
    """PDF scan: Tesseract hoặc Gemini đọc từng trang rồi ghi Word / Excel (dịch nếu bật)."""
    ocr_end = 45 if translator is not None else 90
    engine = data.get('ocr_engine') or 'tesseract'
    if engine == 'gemini':
        return _convert_ocr_gemini(path, data, output, pages, translator, ocr_end)
    source = path / 'source.pdf'
    scanned = pdf_ocr.ocr_pages(
        source, pages, data.get('ocr_lang') or pdf_ocr.DEFAULT_LANG, path,
        on_page=_progress_reporter(path, 5, ocr_end, 'Đang nhận dạng chữ (OCR) trang'),
    )
    if not any(lines for _page_no, lines, _width in scanned):
        raise pdf_ocr.OcrError('OCR không nhận ra chữ nào. Ảnh scan có thể quá mờ, nghiêng hoặc sai ngôn ngữ OCR.')
    if data['target'] == 'docx':
        pdf_ocr.write_docx(scanned, output)
        if translator is not None:
            _update_status(path, progress=ocr_end, step='Đang dịch bằng Gemini', updated=time.time())
            translate_docx(output, translator)
        return OCR_WARNING
    warning = convert_to_xlsx(
        source, output, data.get('excel_mode') or 'per_page',
        translator=translator, extracted=pdf_ocr.extracted_for_xlsx(scanned),
    )
    return ' '.join(part for part in (OCR_WARNING, warning) if part)


def _convert_ocr_gemini(path, data, output, pages, translator, ocr_end):
    """PDF scan: Gemini đọc layout từng trang → Word / Excel."""
    source = path / 'source.pdf'
    reader = gemini_ocr.PageLayoutReader.from_settings(on_status=_status_reporter(path))
    scanned = gemini_ocr.ocr_pages(
        source, pages, path, reader=reader,
        on_page=_progress_reporter(path, 5, ocr_end, 'Đang đọc layout bằng Gemini trang'),
    )
    if not gemini_ocr.page_has_text(scanned):
        raise gemini_ocr.OcrError(
            'Gemini không nhận ra chữ nào. Ảnh scan có thể quá mờ, nghiêng — thử OCR Tesseract hoặc scan lại rõ hơn.'
        )
    notes = [OCR_GEMINI_WARNING]
    if reader.fallback_pages:
        notes.append(f'{reader.fallback_pages} trang quá dày được đọc ở chế độ đơn giản (bảng không có ô gộp) — kiểm tra kỹ các trang này.')
    if data['target'] == 'docx':
        gemini_ocr.write_docx(scanned, output)
        if translator is not None:
            _update_status(path, progress=ocr_end, step='Đang dịch bằng Gemini', updated=time.time())
            translate_docx(output, translator)
        return ' '.join(notes)
    warning = convert_to_xlsx(
        source, output, data.get('excel_mode') or 'per_page',
        translator=translator, extracted=gemini_ocr.extracted_for_xlsx(scanned),
    )
    return ' '.join(part for part in (*notes, warning) if part)


def run_job(path):
    """Chuyển một việc (gọi trong luồng nền). File gốc giữ lại để chạy lại với tùy chọn khác."""
    with _slot:
        data = _update_status(path, state='running', step='Đang đọc file', progress=2, updated=time.time())
        started = time.time()
        output = path / f'output.{data["target"]}'
        try:
            warning = _convert(path, data, output)
            _update_status(
                path, state='done', warning=warning, progress=100, step='Xong',
                updated=time.time(), seconds=round(time.time() - started, 1),
            )
        except (pdf_ocr.OcrError, gemini_ocr.OcrError, doc_translate.DocError) as exc:
            _update_status(path, state='failed', error=str(exc), updated=time.time())
        except gemini_translate.GeminiError as exc:
            logger.warning('pdf gemini failed: job=%s kind=%s', data.get('job_id'), exc.kind)
            _update_status(path, state='failed', error=f'Lỗi Gemini: {exc}', updated=time.time())
        except Exception:
            logger.exception('pdf convert failed: job=%s', data.get('job_id'))
            message = (
                'Không dịch được file này. File có thể có cấu trúc đặc biệt — mở bằng Word / Excel, lưu lại rồi thử lại.'
                if data.get('source_kind') in ('docx', 'xlsx') else
                'Không chuyển được file này. PDF có thể có cấu trúc đặc biệt — thử định dạng còn lại hoặc xuất lại PDF.'
            )
            _update_status(path, state='failed', error=message, updated=time.time())


def start_worker(path):
    threading.Thread(target=run_job, args=(path,), name=f'pdf-convert-{path.name[:8]}', daemon=True).start()
