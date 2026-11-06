"""Công cụ PDF sang Word / Excel: bảng ô gộp (OCR Gemini), làm sạch chữ, dịch file Word / Excel,
tải lên hai bước + danh sách việc gần đây. Gemini được giả lập, không gọi Google thật."""
import io
import json
import re
import unicodedata
import zipfile
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from docx.enum.text import WD_TAB_ALIGNMENT, WD_TAB_LEADER
from rest_framework.test import APIClient

from app.models import GeminiSettings, User
from app.secret_box import encrypt_secret
from app.services import doc_translate, gemini_ocr, gemini_translate, pdf_convert
from app.services.office_text import clean_text, number_value
from app.tests.test_pdf_convert import TempJobsMixin, make_scanned_pdf, make_text_pdf

# Bảng BOQ có tiêu đề 2 tầng: "Khối lượng" gộp 2 cột, "STT" và "Hạng mục" gộp 2 hàng.
BOQ_ROWS = [
    {'cells': [{'text': 'STT', 'rowspan': 2}, {'text': 'Hạng mục', 'rowspan': 2}, {'text': 'Khối lượng', 'colspan': 2}]},
    {'cells': [{'text': 'ĐVT'}, {'text': 'SL'}]},
    {'cells': [{'text': '1'}, {'text': 'Camera 2MP'}, {'text': 'Bộ'}, {'text': '16'}]},
    {'cells': [{'text': '2'}, {'text': 'Cáp mạng'}, {'text': 'm'}, {'text': '1.250.000'}]},
]


# Cache trong bộ nhớ: trạng thái model Gemini (gemini_ok / gemini_slow) không ghi lên Redis thật của máy dev.
GEMINI_TEST_CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-tests'}}


class FakeTranslator:
    """Thêm "VI " vào đầu mỗi phần (trong từng thẻ <rN> nếu có)."""

    def translate_many(self, texts):
        out = []
        for text in texts:
            if re.search(r'<r\d+>', text):
                out.append(re.sub(r'(<r\d+>)', r'\1VI ', text))
            else:
                out.append(f'VI {text}' if gemini_translate.has_letters(text) else text)
        return out


def make_docx(path):
    from docx import Document

    doc = Document()
    paragraph = doc.add_paragraph()
    paragraph.add_run('Kiểm tra ')
    paragraph.add_run('camera').bold = True
    paragraph.add_run(' tại cổng')
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = 'Thiết bị'
    table.cell(0, 1).text = '16'
    doc.sections[0].header.paragraphs[0].text = 'Công ty Gia Bảo'
    doc.save(str(path))


def make_xlsx(path):
    from openpyxl import Workbook

    wb = Workbook()
    ws = wb.active
    ws['A1'] = 'Thiết bị'
    ws['B1'] = 16
    ws['C1'] = '=B1*2'
    ws.merge_cells('A3:B3')
    ws['A3'] = 'Tổng cộng'
    wb.save(str(path))


def make_paged_docx(path, rendered=True):
    """Word 3 trang, mỗi trang 2 đoạn "Page N line K". `rendered` = ngắt trang Word lưu khi hiển thị
    (w:lastRenderedPageBreak ở đầu đoạn đầu trang); False = ngắt trang tay (Ctrl+Enter) cuối trang."""
    from docx import Document
    from docx.enum.text import WD_BREAK
    from docx.oxml import OxmlElement

    doc = Document()
    for page in range(1, 4):
        for line in (1, 2):
            paragraph = doc.add_paragraph()
            run = paragraph.add_run(f'Page {page} line {line}')
            if rendered and page > 1 and line == 1:
                run._r.insert(0, OxmlElement('w:lastRenderedPageBreak'))
            if not rendered and page < 3 and line == 2:
                run.add_break(WD_BREAK.PAGE)
    doc.sections[0].header.paragraphs[0].text = 'Header text'
    doc.save(str(path))


def make_multi_sheet_xlsx(path):
    from openpyxl import Workbook

    wb = Workbook()
    wb.active.title = 'Tổng hợp'
    wb.active['A1'] = 'Sheet one'
    wb.create_sheet('BOQ')['A1'] = 'Sheet two'
    wb.create_sheet('Ghi chú')['A1'] = 'Sheet three'
    wb.save(str(path))


@override_settings(CACHES=GEMINI_TEST_CACHES)
class OfficeTextTests(SimpleTestCase):
    def test_clean_text_nfc_and_control_chars(self):
        decomposed = unicodedata.normalize('NFD', 'Biên bản nghiệm thu')
        self.assertNotEqual(decomposed, 'Biên bản nghiệm thu')
        self.assertEqual(clean_text(decomposed + '\x0b\x00  '), 'Biên bản nghiệm thu')
        self.assertEqual(clean_text('a  b'), 'a b')

    def test_number_value_only_unambiguous(self):
        self.assertEqual(number_value('16'), (16, None))
        self.assertEqual(number_value('1.250.000'), (1250000, '#,##0'))
        self.assertEqual(number_value('1.234,5'), (1234.5, '#,##0.0'))
        self.assertEqual(number_value('12,5'), (12.5, '0.0'))
        self.assertIsNone(number_value('1.234'))
        self.assertIsNone(number_value('0123'))
        self.assertIsNone(number_value('1,234'))


@override_settings(CACHES=GEMINI_TEST_CACHES)
class GeminiLayoutTests(TempJobsMixin, SimpleTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()

    def test_grid_expands_merged_header(self):
        matrix, merges = gemini_ocr._grid(BOQ_ROWS)
        self.assertEqual(matrix[0], ['STT', 'Hạng mục', 'Khối lượng', ''])
        self.assertEqual(matrix[1], ['', '', 'ĐVT', 'SL'])
        self.assertEqual(matrix[2], ['1', 'Camera 2MP', 'Bộ', '16'])
        self.assertEqual(sorted(merges), [(0, 0, 1, 0), (0, 1, 1, 1), (0, 2, 0, 3)])

    def test_old_string_rows_still_supported(self):
        blocks = gemini_ocr._normalize_blocks({'blocks': [{'type': 'table', 'rows': [['A', 'B'], ['1']]}]})
        self.assertEqual(blocks[0]['rows'], [['A', 'B'], ['1', '']])
        self.assertEqual(blocks[0]['merges'], [])

    def test_bad_image_boxes_dropped(self):
        blocks = gemini_ocr._normalize_blocks({'blocks': [
            {'type': 'image', 'box': [0, 0, 1000, 1000]},
            {'type': 'image', 'box': [10, 10, 11, 11]},
            {'type': 'image', 'box': [50, 700, 150, 950]},
        ]})
        self.assertEqual([block['box'] for block in blocks], [[50, 700, 150, 950]])

    def _pages(self):
        blocks = gemini_ocr._normalize_blocks({'blocks': [
            {'type': 'heading', 'text': 'BIÊN BẢN NGHIỆM THU', 'align': 'center'},
            {'type': 'table', 'rows': BOQ_ROWS, 'header_rows': 2},
        ]})
        return [(1, blocks)]

    def test_word_table_has_merges_and_repeated_header(self):
        from docx import Document

        target = self.jobs / 'boq.docx'
        pages = self._pages()
        png = io.BytesIO()
        from PIL import Image
        Image.new('RGB', (40, 20), 'red').save(png, 'PNG')
        pages[0][1].append({'type': 'image', 'box': [50, 700, 150, 950], 'png': png.getvalue(), 'width_in': 1.5, 'center': 0.8})
        gemini_ocr.write_docx(pages, target)
        with zipfile.ZipFile(target) as archive:
            xml = archive.read('word/document.xml').decode('utf-8')
            self.assertTrue(any(name.startswith('word/media/') for name in archive.namelist()))
        self.assertIn('w:gridSpan w:val="2"', xml)
        self.assertIn('w:vMerge', xml)
        self.assertIn('w:tblHeader', xml)
        doc = Document(str(target))
        self.assertEqual(doc.paragraphs[0].text, 'BIÊN BẢN NGHIỆM THU')
        self.assertEqual([cell.text for cell in doc.tables[0].rows[2].cells], ['1', 'Camera 2MP', 'Bộ', '16'])

    def test_excel_merges_numbers_and_formula_like_text(self):
        from openpyxl import load_workbook

        pages = self._pages()
        pages[0][1][1]['rows'].append(['3', '=Ghi chú', '', ''])
        target = self.jobs / 'boq.xlsx'
        pdf_convert.convert_to_xlsx(None, target, 'per_page', extracted=gemini_ocr.extracted_for_xlsx(pages))
        ws = load_workbook(target).active
        self.assertEqual(sorted(str(rng) for rng in ws.merged_cells.ranges), ['A1:A2', 'B1:B2', 'C1:D1'])
        self.assertEqual(ws['D4'].value, 1250000)
        self.assertEqual(ws['D4'].number_format, '#,##0')
        self.assertEqual(ws['B5'].value, '=Ghi chú')
        self.assertEqual(ws['B5'].data_type, 's')
        self.assertTrue(ws['A1'].font.bold)

    def test_single_sheet_joins_table_continued_on_next_page(self):
        from openpyxl import load_workbook

        header = ['Mã', 'Thiết bị']
        pages = [
            (1, gemini_ocr._normalize_blocks({'blocks': [{'type': 'table', 'rows': [header, ['A1', 'Camera']]}]})),
            (2, gemini_ocr._normalize_blocks({'blocks': [{'type': 'table', 'rows': [header, ['A2', 'Đầu ghi']]}]})),
        ]
        extracted = gemini_ocr.extracted_for_xlsx(pages)
        self.assertTrue(extracted[1][1][0]['continues'])
        target = self.jobs / 'join.xlsx'
        pdf_convert.convert_to_xlsx(None, target, 'single', extracted=extracted)
        rows = [row for row in load_workbook(target).active.iter_rows(values_only=True)]
        self.assertEqual(rows[1:4], [('Mã', 'Thiết bị'), ('A1', 'Camera'), ('A2', 'Đầu ghi')])

    def test_markdown_fallback_when_json_broken(self):
        replies = iter(['{"blocks": [{"type": "para', '{"blocks": [', '# BÁO GIÁ\n\n| Mã | SL |\n|---|---|\n| A1 | 16 |\n\nGhi chú cuối'])
        reader = gemini_ocr.PageLayoutReader('k' * 30)
        image = self.jobs / 'p.jpg'
        image.write_bytes(b'\xff\xd8fake')
        with patch.object(reader, '_call', side_effect=lambda *args, **kwargs: next(replies)):
            blocks = reader.read_image(image)
        self.assertEqual(reader.fallback_pages, 1)
        self.assertEqual(blocks[0]['type'], 'heading')
        self.assertEqual(blocks[1]['rows'], [['Mã', 'SL'], ['A1', '16']])
        self.assertEqual(blocks[2]['text'], 'Ghi chú cuối')

    def test_media_resolution_rejected_is_retried_without_it(self):
        payloads = []

        def fake_request(method, url, key, payload=None, **_kwargs):
            payloads.append(payload)
            if 'mediaResolution' in payload['generationConfig']:
                raise gemini_translate.GeminiError('Unknown name "mediaResolution"', kind='other')
            return {'candidates': [{'content': {'parts': [{'text': '{"blocks": []}'}]}}]}

        reader = gemini_ocr.PageLayoutReader('k' * 30)
        with patch.object(gemini_translate, '_request', side_effect=fake_request):
            reader._call('aW1n')
        self.assertEqual(len([p for p in payloads if 'systemInstruction' in p]), 2)
        self.assertFalse(reader.use_media_resolution)


@override_settings(CACHES=GEMINI_TEST_CACHES)
class DocTranslateTests(TempJobsMixin, SimpleTestCase):
    def test_docx_keeps_bold_part_and_translates_header_and_table(self):
        from docx import Document

        source = self.jobs / 'a.docx'
        make_docx(source)

        class EnglishTranslator(FakeTranslator):
            # Gemini hay bỏ dấu cách ở biên thẻ: bản dịch vẫn không được dính chữ.
            def translate_many(self, texts):
                fixed = {'<r1>Kiểm tra </r1><r2>camera</r2><r3> tại cổng</r3>': '<r1>Check</r1><r2>camera</r2><r3>at gate</r3>'}
                return [fixed.get(text) or super(EnglishTranslator, self).translate_many([text])[0] for text in texts]

        doc_translate.translate_docx(source, EnglishTranslator(), target=self.jobs / 'b.docx')
        doc = Document(str(self.jobs / 'b.docx'))
        runs = [(run.text, bool(run.bold)) for run in doc.paragraphs[0].runs if run.text]
        self.assertEqual(runs, [('Check ', False), ('camera', True), (' at gate', False)])
        self.assertEqual(doc.paragraphs[0].text, 'Check camera at gate')
        self.assertEqual(doc.tables[0].cell(0, 0).text, 'VI Thiết bị')
        self.assertEqual(doc.tables[0].cell(0, 1).text, '16')
        self.assertEqual(doc.sections[0].header.paragraphs[0].text, 'VI Công ty Gia Bảo')

    def test_docx_lost_tags_fall_back_to_plain_text(self):
        from docx import Document

        source = self.jobs / 'a.docx'
        make_docx(source)

        class TagLosingTranslator:
            def translate_many(self, texts):
                return [re.sub(r'</?r\d+>', '', text).upper() for text in texts]

        doc_translate.translate_docx(source, TagLosingTranslator())
        self.assertEqual(Document(str(source)).paragraphs[0].text, 'KIỂM TRA CAMERA TẠI CỔNG')

    def test_docx_keeps_tabs_dot_leaders_breaks_and_page_break(self):
        # Mục lục / biểu mẫu: tab + dấu chấm dẫn, xuống dòng trong đoạn, ngắt trang nằm cùng run với chữ.
        from docx import Document
        from docx.enum.text import WD_BREAK
        from docx.oxml.ns import qn

        source = self.jobs / 'form.docx'
        doc = Document()
        doc.add_paragraph('Scope of work\t5')
        doc.add_paragraph('Name: ..................  Date: ........')
        lines = doc.add_paragraph()
        run = lines.add_run('First line')
        run.add_break()
        run.add_text('Second line')
        run.add_break(WD_BREAK.PAGE)
        doc.add_paragraph('  Indented   column text')
        doc.save(str(source))

        doc_translate.translate_docx(source, FakeTranslator())
        doc = Document(str(source))
        texts = [p.text for p in doc.paragraphs]
        self.assertEqual(texts[0], 'VI Scope of work\t5')
        # Dấu chấm dẫn bớt đúng bằng độ rộng chữ dịch thêm vào ("VI "), tối thiểu 3 chấm.
        self.assertEqual(texts[1], 'VI Name: ..........  VI Date: ...')
        # Hai dòng ngắt bằng xuống dòng = một câu: dịch chung một lần rồi chia lại đúng 2 dòng; dòng đầu
        # không rộng hơn "First line" gốc nên chữ thừa sang dòng sau.
        self.assertEqual(texts[2], 'VI First\nline Second line')
        self.assertEqual(texts[3], '  VI Indented   VI column text')
        page_breaks = doc.paragraphs[2]._p.xpath('.//w:br[@w:type="page"]')
        self.assertEqual(len(page_breaks), 1)
        self.assertEqual(len(doc.paragraphs[0]._p.findall(f'.//{qn("w:tab")}')), 1)

    def test_docx_toc_keeps_line_width_numbers_and_wrapped_heading(self):
        # Mục lục do pdf2docx dựng (tài liệu thật 58150008EN.pdf, 2026-11): dấu chấm thật + tự xuống dòng theo
        # độ rộng ô; hai mục chung một đoạn; tiêu đề 2 dòng bằng ngắt dòng.
        from docx import Document

        source = self.jobs / 'toc.docx'
        doc = Document()
        doc.add_paragraph('Design ' + '.' * 40 + ' 32')
        doc.add_paragraph('Design notes for induction loops ' + '.' * 20 + ' 37 ').add_run('Assembly ' + '.' * 30 + ' 41')
        wrapped = doc.add_paragraph().add_run('Foundation and empty conduits for the ')
        wrapped.add_break()
        wrapped.add_text('barrier ' + '.' * 30 + ' 44')
        doc.save(str(source))
        vi = {
            'Design': 'Thiết kế',
            'Design notes for induction loops': 'Lưu ý thiết kế cho vòng cảm ứng',
            'Assembly': 'Lắp ráp',
            'Foundation and empty conduits for the barrier': 'Móng và ống chờ cho thanh chắn',
        }
        sent = []

        class VietTranslator:
            def translate_many(self, texts):
                sent.extend(texts)
                return [vi[text] for text in texts]

        doc_translate.translate_docx(source, VietTranslator())
        # Số mục / số trang không gửi dịch; câu 2 dòng gửi một lần.
        self.assertEqual(sorted(sent), sorted(vi))
        paragraphs = Document(str(source)).paragraphs
        # Chấm + số trang → tab phải có dấu chấm dẫn ở mép phải: số trang luôn sát mép phải, không rơi dòng
        # dù font máy người xem khác (bản tự tính số chấm vẫn làm số trang rơi xuống dòng và bị che).
        self.assertEqual(paragraphs[0].text, 'Thiết kế \t 32')
        # Hai mục chung một đoạn: thêm ngắt dòng sau số trang, không thì Word canh phải cả "37 Lắp ráp".
        self.assertEqual(paragraphs[1].runs[0].text, 'Lưu ý thiết kế cho vòng cảm ứng \t 37 \n')
        self.assertEqual(paragraphs[1].runs[1].text, 'Lắp ráp \t 41')
        for paragraph in paragraphs:
            stops = list(paragraph.paragraph_format.tab_stops)
            self.assertEqual(len(stops), 1)
            self.assertEqual(stops[0].alignment, WD_TAB_ALIGNMENT.RIGHT)
            self.assertEqual(stops[0].leader, WD_TAB_LEADER.DOTS)
            # Trang A4 mặc định của python-docx: 12240 − 1800 − 1800 twip, trừ 10 twip.
            self.assertEqual(stops[0].position.twips, 12240 - 3600 - 10)
        first, second = paragraphs[2].text.split('\n')
        # Dòng trên lấy chữ tới khi đầy độ rộng gốc, phần còn lại + tab + số trang xuống dòng dưới.
        head, tail = second.split(' \t ')
        self.assertEqual(tail, '44')
        self.assertEqual(f'{first.strip()} {head}', 'Móng và ống chờ cho thanh chắn')
        self.assertLessEqual(doc_translate.text_width(first.strip()),
                             doc_translate.text_width('Foundation and empty conduits for the'))
        self.assertIsNone(paragraphs[0].runs[0].font.size)  # tab hấp thụ phần dài thêm, không thu nhỏ chữ

    def test_docx_leader_without_room_for_tab_shrinks_dots_with_margin(self):
        # Đoạn đã có tab stop riêng (pdf2docx: "8.12.1 ⇥ Setting springs ..... 66") → không thêm tab phải,
        # tự tính số chấm và chừa khoảng an toàn để dòng hẹp hơn bản gốc.
        from docx import Document
        from docx.shared import Twips

        source = self.jobs / 'tabs.docx'
        doc = Document()
        paragraph = doc.add_paragraph('Design ' + '.' * 40 + ' 32')
        paragraph.paragraph_format.tab_stops.add_tab_stop(Twips(4678))
        doc.save(str(source))

        class VietTranslator:
            def translate_many(self, texts):
                return ['Thiết kế' for _text in texts]

        doc_translate.translate_docx(source, VietTranslator())
        text = Document(str(source)).paragraphs[0].text
        self.assertTrue(text.startswith('Thiết kế .') and text.endswith(' 32') and '\t' not in text, text)
        before = doc_translate.text_width('Design ' + '.' * 40 + ' 32')
        self.assertLess(doc_translate.text_width(text), before - doc_translate.LEADER_SAFETY_EM + 0.3)

    def test_docx_longer_translation_shrinks_font(self):
        from docx import Document
        from docx.shared import Pt

        source = self.jobs / 'fit.docx'
        doc = Document()
        doc.add_paragraph().add_run('Short label').font.size = Pt(12)
        doc.add_paragraph('Same size')
        doc.save(str(source))

        class LongTranslator:
            def translate_many(self, texts):
                return ['Nhãn ngắn gọn dài hơn nhiều' if text == 'Short label' else text for text in texts]

        doc_translate.translate_docx(source, LongTranslator())
        doc = Document(str(source))
        self.assertEqual(doc.paragraphs[0].runs[0].font.size, Pt(8.5))  # 12 pt × 70% (tối thiểu), làm tròn nửa point
        self.assertIsNone(doc.paragraphs[1].runs[0].font.size)
        # Không thu nhỏ khi tắt.
        doc_translate.translate_docx(source, LongTranslator(), target=self.jobs / 'nofit.docx', fit=False)

    def test_xlsx_keeps_line_breaks_and_shrinks_long_cells(self):
        from openpyxl import Workbook, load_workbook

        source = self.jobs / 'lines.xlsx'
        wb = Workbook()
        ws = wb.active
        ws['A1'] = 'Line one\n  Line two'
        ws['A2'] = 'Code 12'
        wb.save(str(source))
        doc_translate.translate_xlsx(source, FakeTranslator())
        ws = load_workbook(source).active
        self.assertEqual(ws['A1'].value, 'VI Line one\n  VI Line two')
        self.assertTrue(ws['A2'].alignment.shrink_to_fit)

    def test_long_document_translates_every_paragraph(self):
        # pdf2docx xen đoạn trống giữa các đoạn chữ; bản cũ nhận diện đoạn bằng id() của đối tượng lxml tạm
        # nên id bị dùng lại → bài báo 2 trang chỉ dịch 3 đoạn đầu (code cũ tìm được 4 / 300 đoạn ở ca này).
        from docx import Document

        source = self.jobs / 'long.docx'
        doc = Document()
        for index in range(300):
            doc.add_paragraph('')
            doc.add_paragraph(f'Paragraph number {index}')
        doc.save(str(source))
        doc_translate.translate_docx(source, FakeTranslator())
        texts = [p.text for p in Document(str(source)).paragraphs if p.text]
        self.assertEqual(len(texts), 300)
        self.assertTrue(all(text.startswith('VI Paragraph number') for text in texts), texts[:5])

    def test_xlsx_translates_text_only(self):
        from openpyxl import load_workbook

        source = self.jobs / 'a.xlsx'
        make_xlsx(source)
        doc_translate.translate_xlsx(source, FakeTranslator(), target=self.jobs / 'b.xlsx')
        ws = load_workbook(self.jobs / 'b.xlsx').active
        self.assertEqual(ws['A1'].value, 'VI Thiết bị')
        self.assertEqual(ws['B1'].value, 16)
        self.assertEqual(ws['C1'].value, '=B1*2')
        self.assertEqual(ws['A3'].value, 'VI Tổng cộng')
        self.assertEqual([str(rng) for rng in ws.merged_cells.ranges], ['A3:B3'])

    def test_docx_pages_from_rendered_and_manual_breaks(self):
        from docx import Document

        for rendered in (True, False):
            source = self.jobs / f'paged-{rendered}.docx'
            make_paged_docx(source, rendered=rendered)
            info = doc_translate.inspect_office(source, 'docx')
            self.assertEqual((info['pages'], info['page_marks']), (3, True), rendered)
            target = self.jobs / f'out-{rendered}.docx'
            doc_translate.translate_docx(source, FakeTranslator(), target=target, pages=[2])
            texts = [p.text for p in Document(str(target)).paragraphs]
            self.assertEqual(texts, [
                'Page 1 line 1', 'Page 1 line 2', 'VI Page 2 line 1', 'VI Page 2 line 2', 'Page 3 line 1', 'Page 3 line 2',
            ], rendered)
            # Header lặp ở mọi trang → luôn dịch.
            self.assertEqual(Document(str(target)).sections[0].header.paragraphs[0].text, 'VI Header text')
            self.assertEqual(doc_translate.count_chars(source, 'docx', [3]), len('Page 3 line') * 2 + len('Header text'))  # số cuối không gửi dịch

    def test_docx_without_page_breaks_cannot_pick(self):
        source = self.jobs / 'a.docx'
        make_docx(source)
        info = doc_translate.inspect_office(source, 'docx')
        # Một trang (theo docProps/app.xml của mẫu python-docx) → coi như biết trang.
        self.assertEqual(info['pages'], 1)

    def test_xlsx_selected_sheets_only(self):
        from openpyxl import load_workbook

        source = self.jobs / 'multi.xlsx'
        make_multi_sheet_xlsx(source)
        self.assertEqual(doc_translate.inspect_office(source, 'xlsx')['sheets'], ['Tổng hợp', 'BOQ', 'Ghi chú'])
        doc_translate.translate_xlsx(source, FakeTranslator(), target=self.jobs / 'out.xlsx', sheets=[1, 3])
        wb = load_workbook(self.jobs / 'out.xlsx')
        self.assertEqual([ws['A1'].value for ws in wb.worksheets], ['VI Sheet one', 'Sheet two', 'VI Sheet three'])

    def test_inspect_counts_chars(self):
        source = self.jobs / 'a.docx'
        make_docx(source)
        self.assertEqual(doc_translate.office_kind(source), 'docx')
        info = doc_translate.inspect_office(source, 'docx')
        self.assertGreater(info['chars'], 20)


@override_settings(CACHES=GEMINI_TEST_CACHES)
class ToolFlowApiTests(TempJobsMixin, TestCase):
    def setUp(self):
        super().setUp()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'flow_{suffix}', email=f'flow_{suffix}@test.com', password='test',
            full_name='Flow Admin', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        row, _ = GeminiSettings.objects.get_or_create(pk=1)
        row.api_key = encrypt_secret('A' * 39)
        row.model = 'gemini-3.8-flash'
        row.save()
        self.patches = [
            patch.object(pdf_convert, 'start_worker', side_effect=pdf_convert.run_job),
            patch.object(gemini_translate.Translator, 'translate_many', side_effect=lambda texts: FakeTranslator().translate_many(texts)),
        ]
        for item in self.patches:
            item.start()

    def tearDown(self):
        for item in self.patches:
            item.stop()
        super().tearDown()

    def _upload(self, data, name):
        return self.client.post('/api/tools/pdf-convert/upload/', {'file': SimpleUploadedFile(name, data)}, format='multipart')

    def _download(self, job_id, name):
        response = self.client.get(f'/api/tools/pdf-convert/{job_id}/download/')
        self.assertEqual(response.status_code, 200)
        path = self.jobs / name
        path.write_bytes(b''.join(response.streaming_content))
        return path

    def test_upload_reports_info_then_start_and_list(self):
        staged = self._upload(make_text_pdf(), 'bao-cao.pdf')
        self.assertEqual(staged.status_code, 201, staged.data)
        self.assertEqual(staged.data['state'], 'uploaded')
        self.assertEqual(staged.data['source_kind'], 'pdf')
        self.assertEqual(staged.data['pages'], 1)
        self.assertTrue(staged.data['has_text'])
        job_id = staged.data['job_id']

        started = self.client.post(f'/api/tools/pdf-convert/{job_id}/start/', {'target': 'xlsx'}, format='multipart')
        self.assertEqual(started.status_code, 202, started.data)
        listed = self.client.get('/api/tools/pdf-convert/').data['results']
        self.assertEqual([item['job_id'] for item in listed], [job_id])
        self.assertEqual(listed[0]['state'], 'done')
        self.assertIsNotNone(listed[0]['expires_at'])

        # Chạy lại với định dạng khác: việc mới từ cùng file gốc, việc cũ vẫn tải được.
        again = self.client.post(f'/api/tools/pdf-convert/{job_id}/start/', {'target': 'docx'}, format='multipart')
        self.assertEqual(again.status_code, 202, again.data)
        self.assertNotEqual(again.data['job_id'], job_id)
        listed = self.client.get('/api/tools/pdf-convert/').data['results']
        self.assertEqual({item['target'] for item in listed}, {'xlsx', 'docx'})
        self._download(job_id, 'old.xlsx')

        self.assertEqual(self.client.delete(f'/api/tools/pdf-convert/{job_id}/').status_code, 204)
        self.assertEqual(len(self.client.get('/api/tools/pdf-convert/').data['results']), 1)

    def test_scanned_pdf_upload_flags_ocr_needed(self):
        staged = self._upload(make_scanned_pdf(), 'scan.pdf')
        self.assertEqual(staged.status_code, 201)
        self.assertFalse(staged.data['has_text'])

    def test_translate_word_file(self):
        from docx import Document

        source = self.jobs / 'in.docx'
        make_docx(source)
        staged = self._upload(source.read_bytes(), 'quy-trinh.docx')
        self.assertEqual(staged.data['source_kind'], 'docx')
        self.assertGreater(staged.data['chars'], 0)
        started = self.client.post(
            f"/api/tools/pdf-convert/{staged.data['job_id']}/start/", {'target_lang': 'en'}, format='multipart',
        )
        self.assertEqual(started.status_code, 202, started.data)
        status = self.client.get(f"/api/tools/pdf-convert/{staged.data['job_id']}/").data
        self.assertEqual(status['state'], 'done', status)
        self.assertEqual(status['output_name'], 'quy-trinh_en.docx')
        doc = Document(str(self._download(status['job_id'], 'out.docx')))
        self.assertIn('VI camera', doc.paragraphs[0].text)

    def test_translate_word_selected_pages(self):
        from docx import Document

        source = self.jobs / 'paged.docx'
        make_paged_docx(source)
        staged = self._upload(source.read_bytes(), 'bai-bao.docx')
        self.assertEqual((staged.data['pages'], staged.data['page_marks']), (3, True))
        job_id = staged.data['job_id']
        bad = self.client.post(f'/api/tools/pdf-convert/{job_id}/start/', {'target_lang': 'en', 'pages': '4'}, format='multipart')
        self.assertEqual(bad.status_code, 400)
        started = self.client.post(f'/api/tools/pdf-convert/{job_id}/start/', {'target_lang': 'en', 'pages': '1, 3'}, format='multipart')
        self.assertEqual(started.status_code, 202, started.data)
        status = self.client.get(f'/api/tools/pdf-convert/{job_id}/').data
        self.assertEqual((status['state'], status['page_spec'], status['selected_pages']), ('done', '1, 3', 2), status)
        texts = [p.text for p in Document(str(self._download(job_id, 'out.docx'))).paragraphs]
        self.assertEqual([text.startswith('VI ') for text in texts], [True, True, False, False, True, True])

    def test_translate_excel_selected_sheets(self):
        from openpyxl import load_workbook

        source = self.jobs / 'multi.xlsx'
        make_multi_sheet_xlsx(source)
        staged = self._upload(source.read_bytes(), 'boq.xlsx')
        self.assertEqual(staged.data['sheets'], ['Tổng hợp', 'BOQ', 'Ghi chú'])
        job_id = staged.data['job_id']
        started = self.client.post(f'/api/tools/pdf-convert/{job_id}/start/', {'target_lang': 'en', 'pages': '2'}, format='multipart')
        self.assertEqual(started.status_code, 202, started.data)
        wb = load_workbook(self._download(job_id, 'out.xlsx'))
        self.assertEqual([ws['A1'].value for ws in wb.worksheets], ['Sheet one', 'VI Sheet two', 'Sheet three'])

    def test_translate_excel_file_one_shot(self):
        from openpyxl import load_workbook

        source = self.jobs / 'in.xlsx'
        make_xlsx(source)
        created = self.client.post('/api/tools/pdf-convert/', {
            'file': SimpleUploadedFile('boq.xlsx', source.read_bytes()), 'target_lang': 'en',
        }, format='multipart')
        self.assertEqual(created.status_code, 202, created.data)
        ws = load_workbook(self._download(created.data['job_id'], 'out.xlsx')).active
        self.assertEqual(ws['A1'].value, 'VI Thiết bị')

    def test_word_translate_requires_key_and_rejects_old_formats(self):
        GeminiSettings.objects.filter(pk=1).update(api_key='')
        source = self.jobs / 'in.docx'
        make_docx(source)
        staged = self._upload(source.read_bytes(), 'a.docx')
        response = self.client.post(f"/api/tools/pdf-convert/{staged.data['job_id']}/start/", {'target_lang': 'en'}, format='multipart')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Gemini API Key', response.data['detail'])
        old = self._upload(b'\xd0\xcf\x11\xe0' + b'0' * 100, 'cu.doc')
        self.assertEqual(old.status_code, 400)
        self.assertIn('.docx', old.data['detail'])
        self.assertEqual(self._upload(b'PK\x03\x04garbage', 'x.docx').status_code, 400)

    def test_other_user_cannot_start_or_delete(self):
        staged = self._upload(make_text_pdf(), 'a.pdf')
        other = User.objects.create_user(
            username=f'flow2_{uuid4().hex[:8]}', email=f'flow2_{uuid4().hex[:8]}@test.com', password='test',
            full_name='Other', role='admin',
        )
        client = APIClient()
        client.force_authenticate(user=other)
        job_id = staged.data['job_id']
        self.assertEqual(client.post(f'/api/tools/pdf-convert/{job_id}/start/', {'target': 'docx'}).status_code, 404)
        client.delete(f'/api/tools/pdf-convert/{job_id}/')
        self.assertTrue((self.jobs / job_id).is_dir())
        self.assertEqual(client.get('/api/tools/pdf-convert/').data['results'], [])

    def test_keeps_at_most_max_jobs_per_user(self):
        with patch.object(pdf_convert, 'MAX_JOBS_PER_USER', 2):
            for index in range(3):
                self._upload(make_text_pdf(), f'{index}.pdf')
        names = [item['source_name'] for item in self.client.get('/api/tools/pdf-convert/').data['results']]
        self.assertEqual(names, ['2.pdf', '1.pdf'])
