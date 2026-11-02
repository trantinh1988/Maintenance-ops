"""OCR layout bằng Google Gemini cho PDF scan (công cụ PDF sang Word / Excel).

Khác Tesseract (đọc chữ + đoán cột theo tọa độ): Gemini nhìn cả ảnh trang và trả JSON có cấu trúc:
- heading / paragraph / list_item kèm căn lề, in đậm;
- table: từng hàng → từng ô, ô gộp ghi một lần kèm colspan / rowspan, số hàng tiêu đề;
- image: khung [ymin, xmin, ymax, xmax] (0–1000) của logo, chữ ký, con dấu, hình → cắt từ ảnh trang
  thật (không để AI vẽ lại) rồi chèn vào Word.

Bảng được dựng thành lưới chữ nhật (`_grid`) + danh sách ô gộp, nên Word / Excel giữ đúng hàng
cột như bản scan, kể cả tiêu đề 2 tầng của BOQ / biên bản.

Chống lỗi chữ: mọi chuỗi qua office_text.clean_text (NFC, bỏ ký tự điều khiển). JSON hỏng
(trang quá dày bị cắt ngang) → thử lại 1 lần → lùi về chế độ Markdown (bảng | … |), không làm
hỏng cả việc.

Gọi REST generateContent (inline ảnh JPEG), dùng chung API key / model / cơ chế đổi model
với services/gemini_translate.py. Không cần Tesseract khi chọn engine = gemini.
"""
import base64
import io
import json
import logging
import re
from pathlib import Path

from app.services import gemini_translate as gt
from app.services.office_text import clean_text, number_value

logger = logging.getLogger(__name__)

# Ảnh trang gửi Gemini: 200 dpi JPEG + mediaResolution HIGH đủ đọc chữ nhỏ trong bảng.
DPI = 200
JPEG_QUALITY = 85
# Hình cắt chèn vào Word: màu (con dấu đỏ, logo), 200 dpi.
IMAGE_DPI = 200
MAX_IMAGES_PER_PAGE = 6
MAX_OCR_PAGES = 30
MAX_OUTPUT_TOKENS = 32768
MAX_COLSPAN = 60
MAX_ROWSPAN = 300
# Nghỉ giữa trang (cộng với REQUEST_GAP của key) để hạn chế 429 trên key miễn phí.
PAGE_GAP_SECONDS = 0.8

BLOCK_TYPES = ('heading', 'paragraph', 'list_item', 'table', 'image')
TEXT_TYPES = ('heading', 'paragraph', 'list_item')
ALIGNS = ('left', 'center', 'right', 'justify')

PAGE_SCHEMA = {
    'type': 'OBJECT',
    'properties': {
        'blocks': {
            'type': 'ARRAY',
            'items': {
                'type': 'OBJECT',
                'properties': {
                    'type': {'type': 'STRING', 'enum': list(BLOCK_TYPES)},
                    'text': {'type': 'STRING'},
                    'align': {'type': 'STRING', 'enum': list(ALIGNS)},
                    'bold': {'type': 'BOOLEAN'},
                    'header_rows': {'type': 'INTEGER'},
                    'rows': {
                        'type': 'ARRAY',
                        'items': {
                            'type': 'OBJECT',
                            'properties': {
                                'cells': {
                                    'type': 'ARRAY',
                                    'items': {
                                        'type': 'OBJECT',
                                        'properties': {
                                            'text': {'type': 'STRING'},
                                            'colspan': {'type': 'INTEGER'},
                                            'rowspan': {'type': 'INTEGER'},
                                        },
                                        'required': ['text'],
                                    },
                                },
                            },
                            'required': ['cells'],
                        },
                    },
                    'box': {'type': 'ARRAY', 'items': {'type': 'INTEGER'}},
                },
                'required': ['type'],
            },
        },
    },
    'required': ['blocks'],
}

SYSTEM_PROMPT = (
    'Bạn là công cụ OCR tài liệu kỹ thuật tiếng Việt và tiếng Anh. Nhìn ảnh một trang tài liệu (scan hoặc chụp), '
    'chép lại TOÀN BỘ nội dung theo đúng thứ tự đọc (trên xuống dưới; văn bản 2 cột thì hết cột trái rồi cột phải) '
    'và giữ đúng cấu trúc.\n'
    'Trả về JSON {"blocks": [...]}, mỗi block một loại:\n'
    '- heading: tiêu đề, quốc hiệu, tên biên bản. text, align, bold.\n'
    '- paragraph: đoạn văn / dòng chữ thường. Các dòng của cùng một đoạn nối thành một text; '
    'giữ xuống dòng (\\n) chỉ khi bản gốc ngắt dòng có chủ ý (địa chỉ, khối chữ ký).\n'
    '- list_item: một gạch đầu dòng / mục đánh số, giữ nguyên ký hiệu đầu dòng ("-", "1.", "a)").\n'
    '- table: rows = từng hàng của bảng trên ảnh, theo thứ tự; mỗi hàng là cells theo thứ tự từ trái sang phải. '
    'Ô gộp chỉ ghi MỘT lần ở vị trí đầu, kèm colspan (số cột gộp) / rowspan (số hàng gộp); các hàng bên dưới '
    'bỏ qua phần đã bị ô gộp chiếm. Ô trống vẫn ghi với text = "". header_rows = số hàng tiêu đề của bảng. '
    'Không bỏ sót hàng nào, kể cả hàng cộng / tổng.\n'
    '- image: logo, con dấu, chữ ký, ảnh chụp, hình vẽ kỹ thuật. box = [ymin, xmin, ymax, xmax] theo thang 0–1000 '
    'của ảnh trang; không mô tả hình. Chữ in bên trong con dấu không chép.\n'
    'Quy tắc chép chữ: chép đúng từng ký tự và dấu tiếng Việt như trên ảnh; không dịch, không sửa chính tả, '
    'không diễn đạt lại, không thêm lời giải thích; giữ nguyên số, dấu chấm / phẩy trong số, đơn vị, mã hiệu, '
    'ký hiệu kỹ thuật; chữ quá mờ không đọc được thì ghi "…" thay vì đoán. Bỏ số trang đứng riêng ở đầu / cuối trang.'
)

USER_PROMPT = 'Chép toàn bộ chữ, bảng và vị trí hình trên trang này thành JSON blocks theo đúng bố cục nhìn thấy.'

MARKDOWN_PROMPT = (
    'Chép toàn bộ chữ trên trang theo đúng thứ tự đọc, đúng từng ký tự và dấu tiếng Việt, không dịch, không giải thích. '
    'Bảng viết dạng Markdown: mỗi hàng một dòng "| ô | ô |", ô trống để trống, ô gộp lặp lại ở mọi ô nó chiếm. '
    'Tiêu đề bắt đầu bằng "# ". Đoạn văn cách nhau một dòng trống.'
)


class OcrError(Exception):
    """Lỗi có câu báo cho người dùng (cùng vai trò pdf_ocr.OcrError)."""


def is_ready():
    return gt.is_ready()


def _render_jpeg(doc, page_no, path):
    import fitz

    page = doc[page_no - 1]
    pixmap = page.get_pixmap(dpi=DPI, colorspace=fitz.csGRAY)
    Path(path).write_bytes(pixmap.tobytes('jpeg', jpg_quality=JPEG_QUALITY))
    return path


# ---------- Chuẩn hóa JSON ----------

def _int(value, default, low, high):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(low, min(high, number))


def _cell_list(row):
    """Một hàng (mảng chuỗi kiểu cũ, hoặc {cells: [...]}) → [(text, colspan, rowspan)]."""
    if isinstance(row, dict):
        row = row.get('cells') or []
    if not isinstance(row, (list, tuple)):
        return []
    cells = []
    for cell in row:
        if isinstance(cell, dict):
            cells.append((
                clean_text(cell.get('text')),
                _int(cell.get('colspan'), 1, 1, MAX_COLSPAN),
                _int(cell.get('rowspan'), 1, 1, MAX_ROWSPAN),
            ))
        else:
            cells.append((clean_text(cell), 1, 1))
    return cells


def _grid(raw_rows):
    """Hàng có ô gộp → (lưới chữ nhật, [(r0, c0, r1, c1)] ô gộp). Ô bị gộp che = ''."""
    rows = [_cell_list(row) for row in raw_rows or []]
    rows = [row for row in rows if row]
    if not rows:
        return [], []
    total = len(rows)
    texts = {}
    taken = set()
    merges = []
    for r, row in enumerate(rows):
        c = 0
        for text, colspan, rowspan in row:
            while (r, c) in taken:
                c += 1
            rowspan = min(rowspan, total - r)
            texts[(r, c)] = text
            for dr in range(rowspan):
                for dc in range(colspan):
                    taken.add((r + dr, c + dc))
            if colspan > 1 or rowspan > 1:
                merges.append((r, c, r + rowspan - 1, c + colspan - 1))
            c += colspan
    width = max(col for _row, col in taken) + 1
    matrix = [[texts.get((r, c), '') for c in range(width)] for r in range(total)]
    # Bỏ hàng trống hẳn ở cuối bảng (không bị ô gộp phủ).
    while matrix and not any(matrix[-1]) and not any(m[0] <= len(matrix) - 1 <= m[2] for m in merges):
        matrix.pop()
    return matrix, merges


def _box(raw):
    if not isinstance(raw, (list, tuple)) or len(raw) != 4:
        return None
    try:
        ymin, xmin, ymax, xmax = (max(0, min(1000, int(value))) for value in raw)
    except (TypeError, ValueError):
        return None
    if ymax <= ymin or xmax <= xmin:
        return None
    area = (ymax - ymin) * (xmax - xmin) / 1_000_000
    # Quá nhỏ (vết bẩn) hoặc gần cả trang (AI khoanh nhầm cả trang) thì bỏ.
    if area < 0.002 or area > 0.6:
        return None
    return [ymin, xmin, ymax, xmax]


def _normalize_blocks(raw):
    """Chuẩn hóa JSON Gemini → [{'type': heading|paragraph|list_item|table|image, ...}]."""
    if isinstance(raw, dict):
        items = raw.get('blocks')
        if items is None and ('text' in raw or 'rows' in raw):
            items = [raw]
        items = items if isinstance(items, list) else []
    elif isinstance(raw, list):
        items = raw
    else:
        items = []

    blocks = []
    images = 0
    for item in items:
        if not isinstance(item, dict):
            continue
        kind = str(item.get('type') or '').lower().strip()
        if kind == 'table':
            matrix, merges = _grid(item.get('rows'))
            if matrix and any(any(row) for row in matrix):
                blocks.append({
                    'type': 'table',
                    'rows': matrix,
                    'merges': merges,
                    'header_rows': _int(item.get('header_rows'), 1, 0, len(matrix)),
                })
            continue
        if kind == 'image':
            box = _box(item.get('box'))
            if box and images < MAX_IMAGES_PER_PAGE:
                images += 1
                blocks.append({'type': 'image', 'box': box})
            continue
        text = clean_text(item.get('text'))
        if not text:
            continue
        align = str(item.get('align') or '').lower()
        blocks.append({
            'type': kind if kind in TEXT_TYPES else 'paragraph',
            'text': text,
            'align': align if align in ALIGNS else 'left',
            'bold': bool(item.get('bold')) or kind == 'heading',
        })
    return blocks


_MD_SEPARATOR_RE = re.compile(r'^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$')


def markdown_blocks(text):
    """Dự phòng khi JSON hỏng: Markdown (# tiêu đề, | bảng |, đoạn cách dòng trống) → blocks."""
    blocks = []
    table = []
    paragraph = []

    def flush_paragraph():
        if paragraph:
            joined = clean_text(' '.join(paragraph))
            if joined:
                blocks.append({'type': 'paragraph', 'text': joined, 'align': 'left', 'bold': False})
            paragraph.clear()

    def flush_table():
        if table:
            width = max(len(row) for row in table)
            matrix = [row + [''] * (width - len(row)) for row in table]
            blocks.append({'type': 'table', 'rows': matrix, 'merges': [], 'header_rows': 1})
            table.clear()

    for line in (text or '').splitlines():
        stripped = line.strip()
        if stripped.startswith('|'):
            flush_paragraph()
            if _MD_SEPARATOR_RE.match(stripped):
                continue
            cells = [clean_text(cell) for cell in stripped.strip('|').split('|')]
            table.append(cells)
            continue
        flush_table()
        if not stripped:
            flush_paragraph()
        elif stripped.startswith('#'):
            flush_paragraph()
            blocks.append({'type': 'heading', 'text': clean_text(stripped.lstrip('#')), 'align': 'center', 'bold': True})
        else:
            paragraph.append(stripped)
    flush_paragraph()
    flush_table()
    return [block for block in blocks if block.get('text') or block.get('rows')]


def _parse_json(raw):
    text = (raw or '').strip()
    if text.startswith('```'):
        text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text)
    try:
        return json.loads(text)
    except ValueError:
        return None


# ---------- Gọi Gemini ----------

class PageLayoutReader(gt.ModelCaller):
    """Đọc layout từng trang qua Gemini (đổi model / thử lại / model chậm: xem gt.ModelCaller)."""

    # Trang dày chữ ở mediaResolution HIGH có thể mất 30–60 giây; quá 90 giây coi là model không phản hồi.
    timeout = gt.TIMEOUT_SECONDS
    gap_seconds = max(gt.REQUEST_GAP_SECONDS, PAGE_GAP_SECONDS)

    task = 'ocr'

    def __init__(self, key, *, model=None, on_progress=None, remember=False, on_status=None):
        super().__init__(key, model=model, remember=remember, on_status=on_status)
        self.on_progress = on_progress
        self.use_media_resolution = True
        self.fallback_pages = 0

    @classmethod
    def from_settings(cls, **kwargs):
        row = gt.get_settings()
        return cls(gt.api_key(row), model=gt.model_for(row, 'ocr'), remember=True, **kwargs)

    def _payload(self, model, image_b64, markdown=False):
        config = {'temperature': 0.1, 'maxOutputTokens': MAX_OUTPUT_TOKENS}
        if not markdown:
            config['responseMimeType'] = 'application/json'
            config['responseSchema'] = PAGE_SCHEMA
        if self.use_media_resolution:
            config['mediaResolution'] = 'MEDIA_RESOLUTION_HIGH'
        return {
            'systemInstruction': {'parts': [{'text': SYSTEM_PROMPT if not markdown else MARKDOWN_PROMPT}]},
            'contents': [{
                'role': 'user',
                'parts': [
                    {'inlineData': {'mimeType': 'image/jpeg', 'data': image_b64}},
                    {'text': USER_PROMPT if not markdown else 'Chép trang này.'},
                ],
            }],
            'generationConfig': self._generation_config(model, config),
        }

    def _relax(self, exc):
        if exc.kind == 'other' and self.use_media_resolution and 'resolution' in str(exc).lower():
            # Model / phiên bản API không nhận mediaResolution: gửi lại không kèm.
            self.use_media_resolution = False
            return True
        return super()._relax(exc)

    def read_image(self, image_path):
        """Blocks của một ảnh trang. JSON hỏng → thử lại → Markdown; chỉ lỗi khi cả ba đều rỗng."""
        image_b64 = base64.b64encode(Path(image_path).read_bytes()).decode('ascii')
        for _attempt in range(2):
            parsed = _parse_json(self._call(image_b64))
            if parsed is not None:
                return _normalize_blocks(parsed)
        self.fallback_pages += 1
        blocks = markdown_blocks(self._call(image_b64, markdown=True))
        if not blocks:
            raise OcrError('Gemini trả về bố cục trang không đọc được. Thử lại, chọn ít trang hơn hoặc dùng OCR Tesseract.')
        return blocks


def _crop_png(page, box):
    import fitz

    ymin, xmin, ymax, xmax = box
    width, height = page.rect.width, page.rect.height
    pad = 0.005
    rect = fitz.Rect(
        max(0, (xmin / 1000 - pad) * width), max(0, (ymin / 1000 - pad) * height),
        min(width, (xmax / 1000 + pad) * width), min(height, (ymax / 1000 + pad) * height),
    )
    pixmap = page.get_pixmap(dpi=IMAGE_DPI, clip=rect)
    return pixmap.tobytes('png'), rect.width / 72, (rect.x0 + rect.x1) / 2 / width


def ocr_pages(source, pages, workdir, on_page=None, reader=None):
    """[(số trang, blocks)] — blocks đã chuẩn hóa; block image có thêm png / width_in / center."""
    import fitz

    reader = reader or PageLayoutReader.from_settings()
    workdir = Path(workdir)
    result = []
    with fitz.open(str(source)) as doc:
        numbers = pages or list(range(1, doc.page_count + 1))
        total = len(numbers)
        if total > MAX_OCR_PAGES:
            raise OcrError(
                f'OCR Gemini tối đa {MAX_OCR_PAGES} trang mỗi lần (đang chọn {total} trang). '
                'Chọn "Chọn trang cụ thể" và chuyển từng phần, vd. 1-30.'
            )
        if on_page:
            on_page(0, total)
        for index, page_no in enumerate(numbers, start=1):
            image = workdir / f'gemini-ocr-{page_no}.jpg'
            try:
                _render_jpeg(doc, page_no, image)
                blocks = reader.read_image(image)
            finally:
                try:
                    image.unlink()
                except OSError:
                    pass
            for block in blocks:
                if block['type'] == 'image':
                    try:
                        block['png'], block['width_in'], block['center'] = _crop_png(doc[page_no - 1], block['box'])
                    except Exception:
                        logger.warning('gemini ocr crop failed page=%s box=%s', page_no, block['box'])
            result.append((page_no, [block for block in blocks if block['type'] != 'image' or block.get('png')]))
            if on_page:
                on_page(index, total)
    return result


# ---------- Ghi file ----------

def _set_font(style_or_run, name='Times New Roman', size=None):
    from docx.oxml.ns import qn
    from docx.shared import Pt

    font = style_or_run.font
    font.name = name
    if size:
        font.size = Pt(size)
    element = style_or_run.element if hasattr(style_or_run, 'element') else style_or_run._element
    rpr = element.get_or_add_rPr()
    fonts = rpr.find(qn('w:rFonts'))
    if fonts is None:
        fonts = rpr.makeelement(qn('w:rFonts'), {})
        rpr.append(fonts)
    for attr in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'):
        fonts.set(qn(attr), name)


def _align(value):
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    return {
        'center': WD_ALIGN_PARAGRAPH.CENTER,
        'right': WD_ALIGN_PARAGRAPH.RIGHT,
        'justify': WD_ALIGN_PARAGRAPH.JUSTIFY,
    }.get(value, WD_ALIGN_PARAGRAPH.LEFT)


def _repeat_header(row):
    from docx.oxml.ns import qn

    trpr = row._tr.get_or_add_trPr()
    node = trpr.makeelement(qn('w:tblHeader'), {qn('w:val'): 'true'})
    trpr.append(node)


def _write_table(doc, block):
    from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Pt

    rows = block['rows']
    width = max(len(row) for row in rows)
    covered = set()
    for r0, c0, r1, c1 in block.get('merges') or []:
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                if (r, c) != (r0, c0):
                    covered.add((r, c))
    header_rows = block.get('header_rows', 1)
    size = 10 if width <= 6 else 9
    table = doc.add_table(rows=len(rows), cols=width)
    table.style = 'Table Grid'
    for r, row in enumerate(rows):
        for c in range(width):
            cell = table.cell(r, c)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            text = row[c] if c < len(row) and (r, c) not in covered else ''
            paragraph = cell.paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(0)
            if not text:
                continue
            run = paragraph.add_run(text)
            run.font.size = Pt(size)
            if r < header_rows:
                run.bold = True
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
            elif number_value(text) is not None:
                paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    for r0, c0, r1, c1 in block.get('merges') or []:
        try:
            table.cell(r0, c0).merge(table.cell(r1, c1))
        except Exception:
            logger.warning('gemini ocr merge skipped: %s', (r0, c0, r1, c1))
    for r in range(min(header_rows, len(rows))):
        _repeat_header(table.rows[r])
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def write_docx(pages, target):
    """pages = [(page_no, blocks)] → Word A4 (mỗi trang PDF một trang Word): tiêu đề, đoạn, bảng có ô gộp, hình."""
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.shared import Cm, Inches, Pt

    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2)
    section.top_margin = section.bottom_margin = Cm(1.8)
    _set_font(doc.styles['Normal'], size=12)
    usable_in = (21 - 4) / 2.54
    for position, (page_no, blocks) in enumerate(pages):
        if position:
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        if not blocks:
            doc.add_paragraph(f'(Trang {page_no}: không nhận ra chữ)')
            continue
        for block in blocks:
            kind = block['type']
            if kind == 'table':
                _write_table(doc, block)
            elif kind == 'image':
                width = Inches(max(0.4, min(usable_in, block.get('width_in') or 1)))
                doc.add_picture(io.BytesIO(block['png']), width=width)
                center = block.get('center') or 0.5
                doc.paragraphs[-1].alignment = _align('center' if 0.35 < center < 0.65 else ('right' if center >= 0.65 else 'left'))
            else:
                paragraph = doc.add_paragraph()
                paragraph.alignment = _align(block.get('align'))
                paragraph.paragraph_format.space_after = Pt(4)
                if kind == 'list_item':
                    paragraph.paragraph_format.left_indent = Cm(0.6)
                lines = block['text'].split('\n')
                for index, line in enumerate(lines):
                    run = paragraph.add_run(line)
                    run.bold = bool(block.get('bold'))
                    if kind == 'heading':
                        run.font.size = Pt(13)
                    if index < len(lines) - 1:
                        run.add_break()
    doc.save(str(target))


def extracted_for_xlsx(pages):
    """pages → cấu trúc convert_to_xlsx (số trang, [bảng], [dòng chữ]).

    Bảng là dict {rows, merges, header_rows, continues}: `continues` = bảng đầu trang nối tiếp bảng cuối
    trang trước (cùng số cột) → chế độ "Gộp vào một sheet" ghi liền, không lặp tiêu đề.
    """
    result = []
    previous_last = None
    for page_no, blocks in pages:
        tables = []
        first_content = next((b for b in blocks if b['type'] != 'image'), None)
        for block in blocks:
            if block['type'] != 'table':
                continue
            table = {key: block[key] for key in ('rows', 'merges', 'header_rows')}
            table['continues'] = bool(
                block is first_content and previous_last is not None
                and len(previous_last['rows'][0]) == len(block['rows'][0])
            )
            tables.append(table)
        lines = [block['text'] for block in blocks if block['type'] in TEXT_TYPES]
        result.append((page_no, tables, lines))
        content = [block for block in blocks if block['type'] != 'image']
        previous_last = content[-1] if content and content[-1]['type'] == 'table' else None
    return result


def page_has_text(pages):
    for _page_no, blocks in pages:
        for block in blocks:
            if block['type'] in TEXT_TYPES and block['text'].strip():
                return True
            if block['type'] == 'table' and any(any(cell.strip() for cell in row) for row in block['rows']):
                return True
    return False
