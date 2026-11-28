"""Dịch file Word (.docx) và Excel (.xlsx) bằng Gemini, giữ định dạng.

Dùng cho cả hai luồng của công cụ PDF sang Word / Excel:
- dịch file Word / Excel người dùng tải lên trực tiếp;
- dịch file Word vừa dựng từ PDF (pdf2docx / OCR).

Word: mỗi đoạn văn (cả trong bảng, header / footer, khung chữ) là một đơn vị dịch. Đoạn có nhiều
kiểu chữ (một chữ in đậm giữa câu) được gửi kèm thẻ <r1>…</r1> theo từng nhóm run cùng định dạng,
nên bản dịch trả lại đúng kiểu chữ cho từng phần; Gemini làm mất thẻ thì cả đoạn lấy định dạng
của nhóm đầu (vẫn đúng chữ). Hình, bảng, bố cục giữ nguyên.

Excel: dịch ô chữ (bỏ ô công thức, số), giữ định dạng ô / ô gộp / độ rộng cột.
"""
import functools
import math
import re
import unicodedata
import zipfile

from app.services.office_text import clean_text, safe_text

WORD_MAIN = 'word/document.xml'
EXCEL_MAIN = 'xl/workbook.xml'
# Giới hạn ký tự mỗi lần dịch (≈ 150 trang A4) để một file không ăn hết hạn mức của key.
MAX_TRANSLATE_CHARS = 400_000
_TAG_RE = re.compile(r'<r(\d+)>(.*?)</r\1>', re.S)
_ANY_TAG_RE = re.compile(r'</?r\d+>')


class DocError(Exception):
    """Lỗi có câu báo cho người dùng."""


# ---------- Nhận dạng file ----------

def office_kind(path):
    """'docx' | 'xlsx' theo nội dung zip (không tin đuôi file), ngược lại None."""
    try:
        with zipfile.ZipFile(path) as archive:
            names = set(archive.namelist())
    except (zipfile.BadZipFile, OSError):
        return None
    if WORD_MAIN in names:
        return 'docx'
    if EXCEL_MAIN in names:
        return 'xlsx'
    return None


def inspect_office(path, kind):
    """{'chars', 'units', 'has_drawings', 'pages', 'page_marks', 'sheets'} — số ký tự cần dịch và phạm vi chọn được.

    Word: `pages` = số trang theo vị trí ngắt trang Word lưu trong file; `page_marks` False = file không lưu
    vị trí ngắt trang (vd. tạo bằng phần mềm khác) → chỉ dịch được toàn bộ. Excel: `sheets` = tên các sheet.
    Raise DocError khi file hỏng.
    """
    info = {'pages': None, 'page_marks': False, 'sheets': []}
    try:
        if kind == 'docx':
            doc, units = _docx_units(path)
            info['pages'], info['page_marks'] = _docx_page_count(doc, path)
        else:
            wb, units = _xlsx_units(path)
            info['sheets'] = [ws.title for ws in wb.worksheets]
            info['pages'] = len(info['sheets'])
    except DocError:
        raise
    except Exception:
        raise DocError('Không đọc được file. File có thể bị hỏng, đang khóa mật khẩu hoặc không phải Word / Excel 2007 trở lên.') from None
    texts = [unit[-1] for unit in units]
    chars = sum(len(_ANY_TAG_RE.sub('', text)) for text in texts)
    with zipfile.ZipFile(path) as archive:
        has_drawings = any(name.startswith(('xl/drawings/', 'xl/charts/')) for name in archive.namelist())
    return {'chars': chars, 'units': len(texts), 'has_drawings': kind == 'xlsx' and has_drawings, **info}


# ---------- Word ----------

def _is_on(element, name):
    """w:pageBreakBefore không có w:val, hoặc w:val khác false / 0."""
    from docx.oxml.ns import qn

    node = element.find(qn(name))
    return node is not None and node.get(qn('w:val')) not in ('0', 'false', 'off')


def _body_page_spans(body):
    """Trang của từng đoạn trong thân: ([(w:p, trang đầu, trang cuối), …], số trang, có vị trí ngắt trang).

    Word lưu chỗ ngắt trang lần hiển thị cuối (w:lastRenderedPageBreak) khi lưu file → chính xác như số trang
    người dùng thấy. File không có (tạo bằng phần mềm khác): dùng ngắt trang tay (Ctrl+Enter, "ngắt trang
    trước đoạn", ngắt section sang trang mới). Không có cả hai → không biết trang (chỉ dịch được toàn bộ).
    Ngắt trang trước chữ đầu tiên của đoạn = đoạn bắt đầu ở trang mới; trang cuối = trang của chữ cuối
    (ngắt trang tay ở cuối đoạn không kéo đoạn sang trang sau).
    """
    from docx.oxml.ns import qn

    p_tag, t_tag = qn('w:p'), qn('w:t')
    rendered_tag = qn('w:lastRenderedPageBreak')
    rendered = next(body.iter(rendered_tag), None) is not None
    br_tag, ppr_tag, sect_tag = qn('w:br'), qn('w:pPr'), qn('w:sectPr')

    spans = []
    page = 1
    marks = False
    for node in body.iter():
        tag = node.tag
        if tag == p_tag:
            spans.append([node, page, page, False])
            continue
        if not spans:
            continue
        last = spans[-1]
        if tag == t_tag:
            if node.text and node.text.strip():
                last[2] = page
                last[3] = True
            continue
        if rendered:
            is_break = tag == rendered_tag
        elif tag == br_tag:
            is_break = node.get(qn('w:type')) == 'page'
        elif tag == ppr_tag:
            is_break = _is_on(node, 'w:pageBreakBefore')
        elif tag == sect_tag and node.getparent() is not None and node.getparent().tag == ppr_tag:
            # Ngắt section ở cuối đoạn: trang mới bắt đầu từ đoạn sau.
            kind = node.find(qn('w:type'))
            if kind is None or kind.get(qn('w:val')) != 'continuous':
                page += 1
                marks = True
            continue
        else:
            is_break = False
        if not is_break:
            continue
        page += 1
        marks = True
        if not last[3]:
            last[1] = last[2] = page
    return [(node, first, end) for node, first, end, _text in spans], page, marks or rendered


def _docx_page_count(doc, path):
    """(số trang, chọn trang được). File chỉ một trang theo Word (docProps/app.xml) cũng chọn được."""
    _spans, pages, marks = _body_page_spans(doc.element.body)
    if marks:
        return pages, True
    try:
        with zipfile.ZipFile(path) as archive:
            app_xml = archive.read('docProps/app.xml').decode('utf-8', 'replace')
        match = re.search(r'<(?:\w+:)?Pages>(\d+)</', app_xml)
        saved = int(match.group(1)) if match else 0
    except (KeyError, OSError, zipfile.BadZipFile, ValueError):
        saved = 0
    if saved <= 1:
        return 1, True
    return saved, False


def _paragraph_elements(doc):
    """Mọi w:p trong thân, header / footer (kể cả trong bảng, khung chữ), không trùng → (w:p, (trang đầu, cuối)).

    Header / footer lặp ở mọi trang → khoảng trang None (luôn dịch).
    """
    from docx.oxml.ns import qn

    spans, _pages, _marks = _body_page_spans(doc.element.body)
    roots = []
    for section in doc.sections:
        for part in (section.header, section.footer, section.first_page_header, section.first_page_footer,
                     section.even_page_header, section.even_page_footer):
            try:
                if not part.is_linked_to_previous:
                    roots.append(part._element)
            except Exception:
                continue
    # Giữ tham chiếu mọi phần tử đã trả: lxml tạo đối tượng Python tạm cho mỗi phần tử, đối tượng bị thu hồi
    # thì id() được dùng lại cho phần tử sau → đoạn sau bị coi là "đã gặp" và bỏ qua (2026-10: bài báo 2 trang
    # chỉ dịch 3 đoạn đầu, tùy bộ nhớ lúc chạy).
    seen = set()
    kept = []
    for element, first, last in spans:
        seen.add(id(element))
        kept.append(element)
        yield element, (first, last)
    for root in roots:
        for element in root.iter(qn('w:p')):
            if id(element) in seen:
                continue
            seen.add(id(element))
            kept.append(element)
            yield element, None


# Phần cố định của dòng, không gửi dịch và giữ nguyên vị trí: tab / xuống dòng (cột, dấu chấm dẫn), chuỗi
# dấu chấm / gạch / gạch dưới ≥ 3 (mục lục, ô điền "Họ tên: ........"), hai dấu cách trở lên (căn cột bằng cách).
_FIXED_RE = re.compile(r'[\t\n\r]+|[ \u00a0]{2,}|[.…·_\-–—=*~]{3,}|…+')
_LEADER_RE = re.compile(r'([.·_\-=*~])\1{2,}')
# Số đầu / cuối phần chữ (số mục "8.3.1", số trang "37") không gửi dịch, giữ đúng chỗ.
_NUMBER_RE = re.compile(r'\d[\d.,:/()\-–]*')
_TRAIL_NUMBER_RE = re.compile(r'\d[\d.,:/()\-–]*$')
# Bản dịch rộng hơn bản gốc (sau khi đã bớt dấu chấm dẫn) → thu nhỏ chữ của đoạn theo tỉ lệ để giữ số dòng
# (không nhỏ hơn 70%, bước 5%).
FIT_MIN_SCALE = 0.7
FIT_TOLERANCE = 1.05
MIN_HALF_POINTS = 12
MIN_LEADER = 3
# Chừa ~3 dấu chấm khi tự tính số chấm (không dùng được tab phải): font máy người xem khác bảng độ rộng.
LEADER_SAFETY_EM = 0.8
_PAGE_NUMBER_AFTER_RE = re.compile(r'[  ]*\d')
_TAB_LEADERS = {'.': 'dot', '·': 'middleDot', '-': 'hyphen', '_': 'underscore'}


def _paragraph_runs(p_element):
    """w:r của đoạn theo thứ tự, gồm cả run trong hyperlink / chèn sửa đổi / smartTag / trường đơn."""
    return p_element.xpath('./w:r | ./w:hyperlink/w:r | ./w:ins/w:r | ./w:smartTag/w:r | ./w:fldSimple/w:r')


def _format_key(r_element):
    from docx.oxml.ns import qn
    from lxml import etree

    rpr = r_element.find(qn('w:rPr'))
    if rpr is None:
        return ''
    # Bỏ dấu kiểm chính tả / ngôn ngữ: khác nhau giữa các run nhưng không phải định dạng nhìn thấy.
    keep = [child for child in rpr if child.tag not in (qn('w:lang'), qn('w:noProof'), qn('w:rFonts'))]
    return b''.join(etree.tostring(child) for child in keep).decode('utf-8', 'replace')


def _is_bold(t_node):
    from docx.oxml.ns import qn

    run = t_node.getparent()
    bold = run.find(f'{qn("w:rPr")}/{qn("w:b")}') if run is not None else None
    return bold is not None and bold.get(qn('w:val')) not in ('0', 'false', 'off')


@functools.lru_cache(maxsize=4096)
def _char_width(char, bold):
    """Độ rộng ký tự theo Arial / Helvetica (đơn vị em). Chữ có dấu tiếng Việt = độ rộng chữ gốc."""
    base = unicodedata.normalize('NFD', char)[0] if char not in 'đĐ' else ('d' if char == 'đ' else 'D')
    try:
        import fitz

        width = fitz.get_text_length(base, fontname='hebo' if bold else 'helv', fontsize=1)
    except Exception:
        width = 0.0
    return width or 0.55


def text_width(text, bold=False):
    """Độ rộng ước tính của chữ (em) — so sánh bản gốc và bản dịch cùng kiểu chữ."""
    return sum(_char_width(char, bold) for char in text)


def _keep_edge_spaces(original, translated):
    """Giữ dấu cách đầu / cuối của phần gốc (Gemini hay bỏ) để hai kiểu chữ không dính nhau."""
    body = translated.strip()
    lead = original[:len(original) - len(original.lstrip())]
    trail = original[len(original.rstrip()):]
    return f'{lead}{body}{trail}' if body else translated


def _split_words(text, widths, bold=False):
    """Chia bản dịch thành len(widths) dòng tại ranh giới từ: mỗi dòng (trừ dòng cuối) lấy từ cho tới khi
    đầy độ rộng dòng gốc tương ứng — không dòng nào rộng hơn bản gốc nên không bị tự xuống thêm dòng;
    phần còn lại vào dòng cuối (dấu chấm dẫn của dòng cuối co giãn theo). Mỗi dòng ít nhất một từ."""
    words = text.split()
    count = len(widths)
    if len(words) < count:
        return [text] + [''] * (count - 1)
    parts, start = [], 0
    for index in range(count - 1):
        end = start + 1
        last_allowed = len(words) - (count - index - 1)
        while end < last_allowed and text_width(' '.join(words[start:end + 1]), bold) <= widths[index] + 1e-6:
            end += 1
        parts.append(' '.join(words[start:end]))
        start = end
    parts.append(' '.join(words[start:]))
    return parts


class _Piece:
    """Một phần chữ cần dịch nằm giữa các phần cố định. `spans` = [(w:t đầu tiên của nhóm, chữ gốc), …]:
    mỗi nhóm = các ký tự liền nhau cùng định dạng; bản dịch của nhóm ghi vào w:t đầu tiên của nhóm.
    `next` = phần ở dòng sau cùng câu (tiêu đề xuống dòng bằng ngắt dòng) — dịch chung, chia lại theo dòng."""

    def __init__(self, spans):
        self.spans = spans
        self.translation = None
        self.next = None
        self.prev = None
        self.bold = _is_bold(spans[0][0])

    @property
    def text(self):
        if len(self.spans) == 1:
            return self.spans[0][1]
        return ''.join(f'<r{index}>{text}</r{index}>' for index, (_node, text) in enumerate(self.spans, start=1))

    @property
    def plain(self):
        return ''.join(text for _node, text in self.spans)

    def outputs(self):
        """Chữ ghi cho từng nhóm (cùng thứ tự `spans`)."""
        originals = [text for _node, text in self.spans]
        translated = self.translation
        if translated is None or translated == self.text:
            return originals
        # Phần gửi dịch không có tab / xuống dòng; Gemini tự thêm thì đổi thành dấu cách (w:t không hiện được).
        translated = re.sub(r'[\t\r\n]+', ' ', translated)
        if len(self.spans) > 1:
            parts = dict((int(number), body) for number, body in _TAG_RE.findall(translated))
            if sorted(parts) == list(range(1, len(self.spans) + 1)):
                return [_keep_edge_spaces(original, parts[index]) for index, original in enumerate(originals, start=1)]
        # Mất thẻ: cả phần lấy định dạng của nhóm đầu (vẫn đúng chữ).
        plain = _ANY_TAG_RE.sub('', translated).strip()
        joined = ''.join(originals)
        return [_keep_edge_spaces(joined, plain)] + [''] * (len(originals) - 1)


_TAB_MARK = '\x00'
_BREAK_MARK = '\x01'
_XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'
# Word: tab stop sát mép trái / phải vùng chữ; trừ thêm chút để số trang không chạm mép rồi rơi dòng.
RIGHT_TAB_INSET_TWIPS = 10
WORD_DEFAULT_CELL_MARGIN = 108


def _twips(element, attribute='w'):
    from docx.oxml.ns import qn

    if element is None:
        return None
    if element.get(qn('w:type')) not in (None, 'dxa'):
        return None
    try:
        return int(float(element.get(qn(f'w:{attribute}'))))
    except (TypeError, ValueError):
        return None


def _right_tab_twips(p_element):
    """Vị trí tab phải sát mép phải vùng chữ của đoạn (twip, tính từ mép trái vùng chữ); None = không biết."""
    from docx.oxml.ns import qn

    cell = next((item for item in p_element.iterancestors(qn('w:tc'))), None)
    if cell is not None:
        tc_pr = cell.find(qn('w:tcPr'))
        width = _twips(tc_pr.find(qn('w:tcW')) if tc_pr is not None else None)
        if not width:
            return None
        margins = []
        for names in (('w:start', 'w:left'), ('w:end', 'w:right')):
            value = None
            sources = [tc_pr.find(qn('w:tcMar')) if tc_pr is not None else None]
            table = next((item for item in cell.iterancestors(qn('w:tbl'))), None)
            if table is not None:
                sources.append(table.find(f'{qn("w:tblPr")}/{qn("w:tblCellMar")}'))
            for source in sources:
                if source is None or value is not None:
                    continue
                for name in names:
                    value = _twips(source.find(qn(name)))
                    if value is not None:
                        break
            margins.append(WORD_DEFAULT_CELL_MARGIN if value is None else value)
        available = width - sum(margins)
    else:
        body = next((item for item in p_element.iterancestors(qn('w:body'))), None)
        sect = body.find(qn('w:sectPr')) if body is not None else None
        if sect is None:
            return None
        page = _twips(sect.find(qn('w:pgSz')))
        margin = sect.find(qn('w:pgMar'))
        left, right = _twips(margin, 'left'), _twips(margin, 'right')
        if not page or left is None or right is None:
            return None
        available = page - left - right
    indent = p_element.find(f'{qn("w:pPr")}/{qn("w:ind")}')
    right_indent = 0
    if indent is not None:
        right_indent = _twips(indent, 'right') or _twips(indent, 'end') or 0
    position = available - right_indent - RIGHT_TAB_INSET_TWIPS
    return position if position > 500 else None


def _has_custom_tabs(p_element):
    from docx.oxml.ns import qn

    tabs = p_element.find(f'{qn("w:pPr")}/{qn("w:tabs")}')
    return tabs is not None and any(tab.get(qn('w:val')) != 'clear' for tab in tabs)


class _LineBreak:
    """Ngắt dòng thêm sau số trang khi dấu chấm dẫn trước đó thành tab phải."""

    def __init__(self, leader):
        self.leader = leader


def _write_with_tabs(node, text):
    """Ghi chữ vào w:t; _TAB_MARK → phần tử w:tab, _BREAK_MARK → w:br (tách w:t trong cùng run)."""
    from docx.oxml import OxmlElement

    parts = re.split(f'([{_TAB_MARK}{_BREAK_MARK}])', text)
    node.text = safe_text(parts[0])
    node.set(_XML_SPACE, 'preserve')
    current = node
    for mark, part in zip(parts[1::2], parts[2::2]):
        element = OxmlElement('w:tab' if mark == _TAB_MARK else 'w:br')
        current.addnext(element)
        current = element
        if part:
            piece = OxmlElement('w:t')
            piece.text = safe_text(part)
            piece.set(_XML_SPACE, 'preserve')
            current.addnext(piece)
            current = piece


class _Leader:
    """Chuỗi dấu chấm dẫn ngay sau một phần chữ (mục lục "Thiết kế ........ 32", ô điền "Họ tên: ......").

    `page_number` (chấm + số trang): khi được, thay chuỗi chấm bằng tab phải có dấu chấm dẫn ở mép phải ô
    (`as_tab`, như mục lục thật của Word) → Word tự vẽ chấm và đặt số trang sát mép phải, đúng với mọi độ
    dài bản dịch và mọi font. Không được (đoạn đã có tab stop riêng, không biết độ rộng ô): bớt / thêm dấu
    chấm theo độ rộng bản dịch, chừa `LEADER_SAFETY_EM` vì độ rộng ước tính không khớp tuyệt đối với font
    máy người xem (bản gốc pdf2docx đã kín mép ô, rộng hơn một chút là số trang rơi xuống dòng và bị che)."""

    def __init__(self, text, piece, page_number=False):
        self.text = text
        self.piece = piece
        self.output = text
        self.bold = piece.bold
        self.page_number = page_number
        self.as_tab = False

    def adjust(self, outputs):
        char = self.text[0]
        if self.text != char * len(self.text):
            return
        if outputs == [text for _node, text in self.piece.spans]:
            return  # phần chữ không đổi → giữ nguyên chấm
        before = text_width(self.piece.plain, self.piece.bold)
        after = text_width(''.join(outputs), self.piece.bold)
        unit = _char_width(char, self.bold)
        # Làm tròn lên số chấm cần bớt + chừa khoảng an toàn: dòng luôn hẹp hơn bản gốc một chút.
        change = math.ceil((after - before + LEADER_SAFETY_EM) / unit - 1e-6)
        self.output = char * max(MIN_LEADER, len(self.text) - change)


class _ParagraphPlan:
    """Đoạn văn tách thành phần cố định (giữ nguyên) và phần chữ cần dịch.

    Chỉ sửa chữ trong w:t; w:tab, w:br, ngắt trang, trường, hình, bookmark… không bị đụng tới, nên cột,
    xuống dòng và ngắt trang của bản gốc giữ đúng vị trí. (Bản đầu gửi cả đoạn kèm tab / xuống dòng cho
    Gemini rồi ghi lại bằng `run.text`: Gemini bỏ tab → lệch cột, và `run.text` xóa luôn ngắt trang.)
    Mục lục do pdf2docx dựng dùng dấu chấm thật + tự xuống dòng theo độ rộng ô → dấu chấm dẫn được
    tính lại theo độ rộng bản dịch (`_Leader`) để mỗi dòng giữ đúng độ rộng như bản gốc.
    """

    def __init__(self, p_element):
        from docx.oxml.ns import qn

        t_tag = qn('w:t')
        fixed_tags = {qn('w:tab'): '\t', qn('w:ptab'): '\t', qn('w:br'): '\n', qn('w:cr'): '\n'}
        self.p = p_element
        self.runs = []
        chars = []  # (ký tự, w:t — None nếu là phần tử tab / xuống dòng, nhóm định dạng)
        group = -1
        last_key = None
        for r_element in _paragraph_runs(p_element):
            items = []
            for child in r_element:
                if child.tag == t_tag and child.text:
                    items.extend((char, child) for char in child.text)
                elif child.tag in fixed_tags:
                    items.append((fixed_tags[child.tag], None))
            if not items:
                continue
            self.runs.append(r_element)
            key = _format_key(r_element)
            if key != last_key:
                group += 1
                last_key = key
            chars.extend((char, node, group) for char, node in items)
        self.chars = chars
        self.text = ''.join(char for char, _node, _group in chars)
        self.pieces = []
        self.leaders = []
        # Cách ghi lại từng w:t: [(w:t, chữ cố định | _Piece | _Leader, số nhóm trong phần | None), …].
        self.layout = []
        self._last = None  # (phần chữ vừa thêm, vị trí kết thúc, đã có dấu chấm dẫn)
        self._after_page_number = None  # dấu chấm dẫn + số trang vừa gặp (mục sau cùng đoạn → ngắt dòng)
        position = 0
        for match in _FIXED_RE.finditer(self.text):
            self._add_text(position, match.start())
            self._add_fixed_match(match)
            position = match.end()
        self._add_text(position, len(self.text))

    def _add_fixed(self, start, end):
        for char, node, _group in self.chars[start:end]:
            if node is not None:
                self.layout.append((node, char, None))

    def _add_fixed_match(self, match):
        last = self._last
        if (last and not last[2] and _LEADER_RE.fullmatch(match.group())
                and not self.text[last[1]:match.start()].strip()):
            page_number = bool(_PAGE_NUMBER_AFTER_RE.match(self.text, match.end()))
            leader = _Leader(match.group(), last[0], page_number=page_number)
            self.leaders.append(leader)
            self._last = (last[0], last[1], True)
            if page_number:
                self._after_page_number = leader
            first = True
            for _char, node, _group in self.chars[match.start():match.end()]:
                if node is not None:
                    # Cả chuỗi chấm ghi vào w:t đầu tiên của chuỗi.
                    self.layout.append((node, leader if first else '', 0 if first else None))
                    first = False
            return
        self._add_fixed(match.start(), match.end())

    def _boundary(self, index):
        """Giữa ký tự index−1 và index là dấu cách hoặc ranh giới hai run (pdf2docx để "8.10" run riêng, liền chữ)."""
        if self.text[index] in ' \u00a0' or self.text[index - 1] in ' \u00a0':
            return True
        return self.chars[index][1] is not self.chars[index - 1][1]

    def _trim_numbers(self, start, end):
        """Bỏ số mục đầu ("8.3.1", "8.10") và số trang cuối ("37") ra khỏi phần gửi dịch — giữ đúng chỗ."""
        from app.services.gemini_translate import has_letters

        while start < end:
            match = _NUMBER_RE.match(self.text, start, end)
            if not match or match.end() >= end or not self._boundary(match.end()):
                break
            rest = match.end()
            while rest < end and self.text[rest] in ' \u00a0':
                rest += 1
            if not has_letters(self.text[rest:end]):
                break
            start = rest
        while start < end:
            match = _TRAIL_NUMBER_RE.search(self.text, start, end)
            if not match or match.start() <= start or not self._boundary(match.start()):
                break
            cut = match.start()
            while cut > start and self.text[cut - 1] in ' \u00a0':
                cut -= 1
            if not has_letters(self.text[start:cut]):
                break
            end = cut
        return start, end

    def _add_text(self, start, end):
        from app.services.gemini_translate import has_letters

        text = self.text[start:end]
        core_start = start + len(text) - len(text.lstrip())
        core_end = start + len(text.rstrip())
        core_start, core_end = self._trim_numbers(core_start, core_end)
        core = self.text[core_start:core_end]
        leader, self._after_page_number = self._after_page_number, None
        if core_start >= core_end or not has_letters(core):
            self._add_fixed(start, end)
            return
        self._add_fixed(start, core_start)
        if leader is not None and core_start > start:
            # "…… 37 Assembly ……. 41" trong một đoạn: bản gốc xuống dòng nhờ dòng đã kín mép ô. Khi chấm
            # thành tab phải, Word canh phải cả cụm "37 Assembly" → thêm ngắt dòng sau số trang.
            node = next((node for _char, node, _group in reversed(self.chars[start:core_start]) if node is not None), None)
            if node is not None:
                self.layout.append((node, _LineBreak(leader), None))
        spans = []
        for char, node, group in self.chars[core_start:core_end]:
            if spans and spans[-1][2] == group:
                spans[-1][1].append(char)
            else:
                spans.append([node, [char], group])
        piece = _Piece([(node, ''.join(span_chars)) for node, span_chars, _group in spans])
        last = self._last
        # Tiêu đề xuống dòng bằng ngắt dòng (dòng sau có thể thụt bằng tab): một câu → dịch chung rồi chia lại.
        # Khác định dạng (vd. "Toll and Toll HighSpeed" ↵ "Table of Contents" cỡ chữ khác) = hai dòng riêng.
        if (last and not last[2] and len(last[0].spans) == 1 and len(piece.spans) == 1
                and self.chars[core_start][2] == self.chars[last[1] - 1][2]
                and self.text[last[1]:core_start].strip(' \u00a0\t') == '\n'):
            last[0].next = piece
            piece.prev = last[0]
        self.pieces.append(piece)
        self._last = (piece, core_end, False)
        for index, (node, _chars, _group) in enumerate(spans):
            self.layout.append((node, piece, index))
        self._add_fixed(core_end, end)

    def apply(self, fit=True):
        """Ghi bản dịch vào các w:t. Trả về True nếu đoạn có thay đổi."""
        outputs = {id(piece): piece.outputs() for piece in self.pieces}
        for leader in self.leaders:
            leader.adjust(outputs[id(leader.piece)])
        if any(outputs[id(piece)] != [text for _node, text in piece.spans] for piece in self.pieces):
            self._use_right_tab()
        texts = {}
        order = []
        for node, value, index in self.layout:
            if id(node) not in texts:
                texts[id(node)] = []
                order.append(node)
            if isinstance(value, _LineBreak):
                texts[id(node)].append(_BREAK_MARK if value.leader.as_tab else '')
            elif isinstance(value, _Leader):
                texts[id(node)].append(_TAB_MARK if value.as_tab else value.output)
            elif index is None:
                texts[id(node)].append(value)
            else:
                texts[id(node)].append(outputs[id(value)][index])
        changed = False
        for node in order:
            joined = ''.join(texts[id(node)])
            if _TAB_MARK in joined or _BREAK_MARK in joined:
                _write_with_tabs(node, joined)
                changed = True
                continue
            new_text = safe_text(joined)
            if new_text != node.text:
                node.text = new_text
                node.set(_XML_SPACE, 'preserve')
                changed = True
        # w:t chỉ chứa chữ đã gộp vào nhóm bắt đầu ở w:t trước → làm rỗng.
        kept = {id(node) for node in order}
        for _char, node, _group in self.chars:
            if node is not None and id(node) not in kept and node.text:
                node.text = ''
                changed = True
        if changed and fit:
            self._fit(outputs)
        return changed

    def _use_right_tab(self):
        """Chấm + số trang → tab phải có dấu chấm dẫn ở mép phải (khi đoạn chưa có tab stop riêng: tab
        sẽ nhảy tới tab stop riêng gần nhất thay vì mép phải)."""
        from docx.shared import Twips
        from docx.text.paragraph import Paragraph
        from docx.enum.text import WD_TAB_ALIGNMENT, WD_TAB_LEADER

        leaders = [leader for leader in self.leaders if leader.page_number and leader.text[0] in _TAB_LEADERS
                   and leader.text == leader.text[0] * len(leader.text)]
        if not leaders or _has_custom_tabs(self.p) or len({leader.text[0] for leader in leaders}) > 1:
            return
        position = _right_tab_twips(self.p)
        if position is None:
            return
        kind = {'dot': WD_TAB_LEADER.DOTS, 'middleDot': WD_TAB_LEADER.MIDDLE_DOT, 'hyphen': WD_TAB_LEADER.DASHES,
                'underscore': WD_TAB_LEADER.LINES}[_TAB_LEADERS[leaders[0].text[0]]]
        Paragraph(self.p, None).paragraph_format.tab_stops.add_tab_stop(Twips(position), WD_TAB_ALIGNMENT.RIGHT, kind)
        for leader in leaders:
            leader.as_tab = True
            # Độ rộng để tính thu nhỏ chữ: tab co giãn, coi như còn tối thiểu vài chấm.
            leader.output = leader.text[0] * min(len(leader.output), MIN_LEADER)

    def _fit(self, outputs):
        """Bản dịch (kèm dấu chấm dẫn đã bớt) vẫn rộng hơn → thu nhỏ cỡ chữ cả đoạn để không tràn thêm dòng."""
        before = sum(text_width(piece.plain, piece.bold) for piece in self.pieces)
        before += sum(text_width(leader.text, leader.bold) for leader in self.leaders)
        after = sum(text_width(''.join(outputs[id(piece)]), piece.bold) for piece in self.pieces)
        after += sum(text_width(leader.output, leader.bold) for leader in self.leaders)
        if not before or after <= before * FIT_TOLERANCE:
            return
        # Bước 5%: các đoạn dài hơn gần như nhau có cùng cỡ chữ.
        scale = max(FIT_MIN_SCALE, int(before / after * 20 + 1e-9) / 20)
        for r_element in self.runs:
            size = _effective_half_points(r_element, self.p)
            _set_half_points(r_element, max(MIN_HALF_POINTS, int(round(size * scale))))


# styles.xml của tài liệu đang dịch (đặt trong _docx_units; đọc cỡ chữ kế thừa từ kiểu).
_STYLES = {'root': None}


def _style_half_points(style_id):
    """Cỡ chữ (nửa point) theo chuỗi kiểu (basedOn), None nếu không khai báo."""
    from docx.oxml.ns import qn

    styles = _STYLES['root']
    seen = set()
    while style_id and style_id not in seen and styles is not None:
        seen.add(style_id)
        style = next((item for item in styles.iter(qn('w:style')) if item.get(qn('w:styleId')) == style_id), None)
        if style is None:
            return None
        size = style.find(f'{qn("w:rPr")}/{qn("w:sz")}')
        if size is not None and size.get(qn('w:val')):
            return int(size.get(qn('w:val')))
        based = style.find(qn('w:basedOn'))
        style_id = based.get(qn('w:val')) if based is not None else None
    return None


def _effective_half_points(r_element, p_element):
    """Cỡ chữ đang hiển thị của run: run → kiểu ký tự → kiểu đoạn → mặc định tài liệu → 10 pt."""
    from docx.oxml.ns import qn

    val = qn('w:val')
    rpr = r_element.find(qn('w:rPr'))
    if rpr is not None:
        size = rpr.find(qn('w:sz'))
        if size is not None and size.get(val):
            return int(size.get(val))
        r_style = rpr.find(qn('w:rStyle'))
        found = _style_half_points(r_style.get(val)) if r_style is not None else None
        if found:
            return found
    styles = _STYLES['root']
    p_style = p_element.find(f'{qn("w:pPr")}/{qn("w:pStyle")}')
    style_id = p_style.get(val) if p_style is not None else None
    if style_id is None and styles is not None:
        default = next((item for item in styles.iter(qn('w:style'))
                        if item.get(qn('w:type')) == 'paragraph' and item.get(qn('w:default')) in ('1', 'true')), None)
        style_id = default.get(qn('w:styleId')) if default is not None else None
    found = _style_half_points(style_id)
    if found:
        return found
    if styles is not None:
        size = styles.find(f'{qn("w:docDefaults")}/{qn("w:rPrDefault")}/{qn("w:rPr")}/{qn("w:sz")}')
        if size is not None and size.get(val):
            return int(size.get(val))
    return 20


# Thứ tự phần tử trong w:rPr theo schema (Word báo file lỗi nếu sai thứ tự).
_RPR_ORDER = (
    'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow',
    'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern',
    'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs',
    'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath',
)


def _set_half_points(r_element, value):
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    rpr = r_element.find(qn('w:rPr'))
    if rpr is None:
        rpr = OxmlElement('w:rPr')
        r_element.insert(0, rpr)
    for tag in ('w:sz', 'w:szCs'):
        node = rpr.find(qn(tag))
        if node is None:
            node = OxmlElement(tag)
            rpr.append(node)
        node.set(qn('w:val'), str(value))
    rank = {qn(f'w:{name}'): index for index, name in enumerate(_RPR_ORDER)}
    children = list(rpr)
    ordered = sorted(children, key=lambda child: rank.get(child.tag, len(rank)))
    if ordered != children:
        for child in children:
            rpr.remove(child)
        for child in ordered:
            rpr.append(child)


def _docx_units(path, pages=None):
    """Phần chữ cần dịch → (doc, [(đoạn, [phần, …], chữ gửi dịch)]); nhiều phần = một câu nhiều dòng. `pages` = tập số trang (từ 1); None = toàn bộ."""
    from docx import Document

    from app.services.office_text import zip_bomb_reason

    bomb = zip_bomb_reason(str(path))
    if bomb:
        raise DocError(bomb)
    doc = Document(str(path))
    try:
        _STYLES['root'] = doc.styles.element
    except Exception:
        _STYLES['root'] = None
    wanted = set(pages) if pages else None
    units = []
    for element, span in _paragraph_elements(doc):
        if wanted is not None and span is not None and not wanted.intersection(range(span[0], span[1] + 1)):
            continue
        plan = _ParagraphPlan(element)
        for piece in plan.pieces:
            if piece.prev is not None:
                continue
            chain = [piece]
            while chain[-1].next is not None:
                chain.append(chain[-1].next)
            units.append((plan, chain, ' '.join(item.plain.strip() for item in chain) if len(chain) > 1 else piece.text))
    return doc, units


def count_chars(path, kind, pages=None):
    """Số ký tự cần dịch trong phạm vi chọn (trang Word / sheet Excel)."""
    units = _docx_units(path, pages)[1] if kind == 'docx' else _xlsx_units(path, pages)[1]
    return sum(len(_ANY_TAG_RE.sub('', unit[-1])) for unit in units)


def translate_docx(path, translator, target=None, pages=None, fit=True):
    """Dịch file Word tại chỗ (hoặc ghi ra `target`). `pages` = chỉ dịch các trang này, phần còn lại giữ nguyên.

    Chỉ chữ thay đổi: tab, xuống dòng, ngắt trang, chuỗi dấu chấm / gạch, căn lề, bảng, hình giữ nguyên;
    `fit` = bản dịch dài hơn thì thu nhỏ chữ của đoạn để giữ số dòng như bản gốc.
    """
    doc, units = _docx_units(path, pages)
    results = translator.translate_many([text for _plan, _chain, text in units])
    plans = []
    for (plan, chain, _text), translated in zip(units, results):
        if len(chain) == 1:
            chain[0].translation = translated
        else:
            # Câu xuống dòng bằng ngắt dòng: chia bản dịch lại theo tỉ lệ độ dài từng dòng gốc.
            parts = _split_words(re.sub(r'\s+', ' ', _ANY_TAG_RE.sub('', translated)).strip(),
                                 [text_width(item.plain.strip(), item.bold) for item in chain], chain[0].bold)
            for item, part in zip(chain, parts):
                item.translation = part or item.text
        if not plans or plans[-1] is not plan:
            plans.append(plan)
    for plan in plans:
        plan.apply(fit=fit)
    doc.save(str(target or path))


# ---------- Excel ----------

def _xlsx_units(path, sheets=None):
    """Dòng chữ cần dịch trong ô: [(ô, số dòng trong ô, chữ)]. `sheets` = tập số thứ tự sheet (từ 1); None = mọi sheet."""
    from openpyxl import load_workbook

    from app.services.gemini_translate import has_letters

    from app.services.office_text import zip_bomb_reason

    bomb = zip_bomb_reason(str(path))
    if bomb:
        raise DocError(bomb)
    wb = load_workbook(str(path))
    units = []
    for number, ws in enumerate(wb.worksheets, start=1):
        if sheets and number not in sheets:
            continue
        for row in ws.iter_rows():
            for cell in row:
                if cell.data_type == 's' and isinstance(cell.value, str) and cell.value.strip():
                    for index, line in enumerate(cell.value.split('\n')):
                        if has_letters(line):
                            units.append((cell, index, line))
    return wb, units


def translate_xlsx(path, translator, target=None, sheets=None):
    """Dịch ô chữ (bỏ công thức, số) của các sheet chọn (None = mọi sheet). Trả về câu cảnh báo hoặc ''.

    Mỗi dòng trong ô dịch riêng nên xuống dòng giữ nguyên; giữ dấu cách đầu / cuối dòng. Ô không xuống
    dòng mà bản dịch dài hơn → bật "Thu nhỏ cho vừa ô" để chữ không tràn sang ô bên cạnh.
    """
    from copy import copy

    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

    wb, units = _xlsx_units(path, set(sheets) if sheets else None)
    results = translator.translate_many([text for _cell, _index, text in units])
    cells = {}
    for (cell, index, original), translated in zip(units, results):
        lines = cells.setdefault(id(cell), (cell, cell.value.split('\n')))[1]
        text = clean_text(_ANY_TAG_RE.sub('', translated))
        if text.strip():
            lines[index] = _keep_edge_spaces(original, text)
    for cell, lines in cells.values():
        before = cell.value
        cell.value = ILLEGAL_CHARACTERS_RE.sub('', '\n'.join(lines))
        alignment = cell.alignment
        if len(cell.value) > len(before) * FIT_TOLERANCE and not alignment.wrap_text and not alignment.shrink_to_fit:
            fitted = copy(alignment)
            fitted.shrink_to_fit = True
            cell.alignment = fitted
    wb.save(str(target or path))
    return ''
