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
import re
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


def _text_runs(p_element, parent):
    """Run có chữ của đoạn, gồm cả run trong hyperlink / chèn sửa đổi / smartTag."""
    from docx.text.run import Run

    nodes = p_element.xpath('./w:r | ./w:hyperlink/w:r | ./w:ins/w:r | ./w:smartTag/w:r | ./w:fldSimple/w:r')
    runs = [Run(node, parent) for node in nodes]
    return [run for run in runs if run.text]


def _format_key(run):
    from docx.oxml.ns import qn

    rpr = run._r.find(qn('w:rPr'))
    if rpr is None:
        return ''
    # Bỏ dấu kiểm chính tả / ngôn ngữ: khác nhau giữa các run nhưng không phải định dạng nhìn thấy.
    keep = [child for child in rpr if child.tag not in (qn('w:lang'), qn('w:noProof'), qn('w:rFonts'))]
    from lxml import etree

    return b''.join(etree.tostring(child) for child in keep).decode('utf-8', 'replace')


def _run_groups(runs):
    """Gộp run liền nhau cùng định dạng → [[run, …], …]."""
    groups = []
    last_key = None
    for run in runs:
        key = _format_key(run)
        if groups and key == last_key:
            groups[-1].append(run)
        else:
            groups.append([run])
            last_key = key
    return groups


def _tagged_text(groups):
    if len(groups) == 1:
        return ''.join(run.text for run in groups[0])
    return ''.join(f'<r{index}>' + ''.join(run.text for run in group) + f'</r{index}>'
                   for index, group in enumerate(groups, start=1))


def _set_run_text(run, text):
    """Đổi chữ của run, không đụng hình nằm cùng run."""
    from docx.oxml.ns import qn

    text = safe_text(text)
    if run._r.find(qn('w:drawing')) is None and run._r.find(qn('w:pict')) is None:
        run.text = text
        return
    nodes = run._r.findall(qn('w:t'))
    for node in nodes[1:]:
        run._r.remove(node)
    if nodes:
        nodes[0].text = text


def _keep_edge_spaces(original, translated):
    """Giữ dấu cách đầu / cuối của phần gốc (Gemini hay bỏ) để hai kiểu chữ không dính nhau."""
    body = translated.strip()
    lead = original[:len(original) - len(original.lstrip())]
    trail = original[len(original.rstrip()):]
    return f'{lead}{body}{trail}' if body else translated


def _apply_translation(groups, translated):
    """Ghi bản dịch vào các nhóm run. Thẻ đủ và đúng thứ tự → từng nhóm giữ kiểu chữ riêng."""
    if len(groups) > 1:
        parts = dict((int(number), body) for number, body in _TAG_RE.findall(translated))
        if sorted(parts) == list(range(1, len(groups) + 1)):
            for index, group in enumerate(groups, start=1):
                original = ''.join(run.text for run in group)
                _set_run_text(group[0], _keep_edge_spaces(original, parts[index]))
                for run in group[1:]:
                    _set_run_text(run, '')
            return
    plain = _ANY_TAG_RE.sub('', translated)
    first = groups[0]
    _set_run_text(first[0], plain)
    for run in first[1:]:
        _set_run_text(run, '')
    for group in groups[1:]:
        for run in group:
            _set_run_text(run, '')


def _docx_units(path, pages=None):
    """Đoạn cần dịch → [(nhóm run, chữ có thẻ)]. `pages` = tập số trang (từ 1); None = toàn bộ."""
    from docx import Document
    from docx.text.paragraph import Paragraph

    doc = Document(str(path))
    wanted = set(pages) if pages else None
    units = []
    for element, span in _paragraph_elements(doc):
        if wanted is not None and span is not None and not wanted.intersection(range(span[0], span[1] + 1)):
            continue
        paragraph = Paragraph(element, doc)
        runs = _text_runs(element, paragraph)
        if not runs or not ''.join(run.text for run in runs).strip():
            continue
        groups = _run_groups(runs)
        units.append((groups, _tagged_text(groups)))
    return doc, units


def count_chars(path, kind, pages=None):
    """Số ký tự cần dịch trong phạm vi chọn (trang Word / sheet Excel)."""
    units = _docx_units(path, pages)[1] if kind == 'docx' else _xlsx_units(path, pages)[1]
    return sum(len(_ANY_TAG_RE.sub('', unit[-1])) for unit in units)


def translate_docx(path, translator, target=None, pages=None):
    """Dịch file Word tại chỗ (hoặc ghi ra `target`). `pages` = chỉ dịch các trang này, phần còn lại giữ nguyên."""
    doc, units = _docx_units(path, pages)
    results = translator.translate_many([text for _groups, text in units])
    for (groups, original), translated in zip(units, results):
        if translated != original:
            _apply_translation(groups, translated)
    doc.save(str(target or path))


# ---------- Excel ----------

def _xlsx_units(path, sheets=None):
    """Ô chữ cần dịch. `sheets` = tập số thứ tự sheet (từ 1); None = mọi sheet."""
    from openpyxl import load_workbook

    wb = load_workbook(str(path))
    units = []
    for number, ws in enumerate(wb.worksheets, start=1):
        if sheets and number not in sheets:
            continue
        for row in ws.iter_rows():
            for cell in row:
                if cell.data_type == 's' and isinstance(cell.value, str) and cell.value.strip():
                    units.append((cell, cell.value))
    return wb, units


def translate_xlsx(path, translator, target=None, sheets=None):
    """Dịch ô chữ (bỏ công thức, số) của các sheet chọn (None = mọi sheet). Trả về câu cảnh báo hoặc ''."""
    from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

    wb, units = _xlsx_units(path, set(sheets) if sheets else None)
    results = translator.translate_many([text for _cell, text in units])
    for (cell, original), translated in zip(units, results):
        if translated != original:
            cell.value = ILLEGAL_CHARACTERS_RE.sub('', clean_text(_ANY_TAG_RE.sub('', translated)))
    wb.save(str(target or path))
    return ''
