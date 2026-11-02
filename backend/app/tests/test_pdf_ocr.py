"""OCR (Tesseract) cho PDF scan ở công cụ PDF sang Word / Excel. Tesseract được giả lập bằng TSV mẫu."""
import zipfile
from unittest.mock import patch
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.models import User
from app.services import pdf_convert, pdf_ocr
from app.tests.test_pdf_convert import TempJobsMixin, make_scanned_pdf, make_text_pdf

HEADER = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'


def tsv(words):
    """words: (block, par, line, left, top, text[, conf]) → TSV giống `tesseract … tsv`."""
    rows = [HEADER, '1\t1\t0\t0\t0\t0\t0\t0\t2480\t3508\t-1\t']
    for index, item in enumerate(words, start=1):
        block, par, line, left, top, text, *rest = item
        conf = rest[0] if rest else 92
        width = 18 * len(text)
        rows.append(f'5\t1\t{block}\t{par}\t{line}\t{index}\t{left}\t{top}\t{width}\t30\t{conf}\t{text}')
    return '\n'.join(rows) + '\n'


PROSE = tsv([
    (1, 1, 1, 100, 100, 'Biên'), (1, 1, 1, 190, 100, 'bản'), (1, 1, 1, 260, 100, 'nghiệm'),
    (1, 1, 2, 100, 140, 'thu'), (1, 1, 2, 170, 140, 'thiết'), (1, 1, 2, 280, 140, 'bị'),
    (1, 2, 1, 100, 220, 'Hệ'), (1, 2, 1, 150, 220, 'thống'), (1, 2, 1, 260, 220, 'camera-'),
    (1, 2, 2, 100, 260, 'giám'), (1, 2, 2, 200, 260, 'sát'),
    (1, 2, 2, 400, 260, '|', 10),
])

# Bảng 3 cột; Tesseract tách mỗi cột thành một khối riêng (thường gặp với bảng scan).
TABLE = tsv([
    (1, 1, 1, 100, 500, 'Mã'), (1, 1, 2, 100, 560, 'CAM01'), (1, 1, 3, 102, 620, 'NVR01'),
    (2, 1, 1, 800, 502, 'Thiết'), (2, 1, 1, 900, 502, 'bị'),
    (2, 1, 2, 800, 561, 'Camera'), (2, 1, 2, 940, 561, '2MP'),
    (2, 1, 3, 801, 621, 'Đầu'), (2, 1, 3, 870, 621, 'ghi'),
    (3, 1, 1, 1600, 500, 'SL'), (3, 1, 2, 1600, 560, '16'), (3, 1, 3, 1601, 620, '1'),
])


# Cache trong bộ nhớ: trạng thái model Gemini (gemini_ok / gemini_slow) không ghi lên Redis thật của máy dev.
GEMINI_TEST_CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-tests'}}


@override_settings(CACHES=GEMINI_TEST_CACHES)
class OcrParsingTests(SimpleTestCase):
    def test_paragraphs_join_lines_and_hyphenation(self):
        lines = pdf_ocr.parse_tsv(PROSE)
        self.assertEqual(
            pdf_ocr.paragraphs(lines),
            ['Biên bản nghiệm thu thiết bị', 'Hệ thống cameragiám sát'],
        )

    def test_low_confidence_noise_dropped(self):
        words = [word[4] for line in pdf_ocr.parse_tsv(PROSE) for word in line['words']]
        self.assertNotIn('|', words)

    def test_table_rows_merge_blocks_and_align_columns(self):
        matrix = pdf_ocr.table_rows(pdf_ocr.parse_tsv(TABLE), 2480)
        self.assertEqual(matrix, [
            ['Mã', 'Thiết bị', 'SL'],
            ['CAM01', 'Camera 2MP', '16'],
            ['NVR01', 'Đầu ghi', '1'],
        ])

    def test_extracted_for_xlsx_table_vs_text(self):
        pages = [(1, pdf_ocr.parse_tsv(TABLE), 2480), (2, pdf_ocr.parse_tsv(PROSE), 2480)]
        extracted = pdf_ocr.extracted_for_xlsx(pages)
        self.assertEqual(len(extracted[0][1]), 1)
        self.assertEqual(extracted[0][2], [])
        self.assertEqual(extracted[1][1], [])
        self.assertEqual(extracted[1][2][0], 'Biên bản nghiệm')

    def test_resolve_lang_uses_installed_data(self):
        with patch.object(pdf_ocr, 'installed_langs', return_value=frozenset({'eng', 'osd'})):
            self.assertEqual([item['value'] for item in pdf_ocr.available_languages()], ['eng'])
            self.assertEqual(pdf_ocr.resolve_lang('vie+eng'), 'eng')
        with patch.object(pdf_ocr, 'installed_langs', return_value=frozenset()):
            with self.assertRaises(pdf_ocr.OcrError):
                pdf_ocr.resolve_lang('vie')


@override_settings(CACHES=GEMINI_TEST_CACHES)
class OcrApiTests(TempJobsMixin, TestCase):
    def setUp(self):
        super().setUp()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'ocr_{suffix}', email=f'ocr_{suffix}@test.com', password='test',
            full_name='Ocr Admin', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.patches = [
            patch.object(pdf_convert, 'start_worker', side_effect=pdf_convert.run_job),
            patch.object(pdf_ocr, 'installed_langs', return_value=frozenset({'vie', 'eng'})),
        ]
        for item in self.patches:
            item.start()

    def tearDown(self):
        for item in self.patches:
            item.stop()
        super().tearDown()

    def _post(self, data, **extra):
        upload = SimpleUploadedFile('scan.pdf', data, content_type='application/pdf')
        return self.client.post('/api/tools/pdf-convert/', {'file': upload, **extra}, format='multipart')

    def _status(self, created):
        self.assertEqual(created.status_code, 202, created.data)
        return self.client.get(f"/api/tools/pdf-convert/{created.data['job_id']}/").data

    def _download(self, job_id, name):
        response = self.client.get(f'/api/tools/pdf-convert/{job_id}/download/')
        path = self.jobs / name
        path.write_bytes(b''.join(response.streaming_content))
        return path

    def test_options_report_ocr(self):
        data = self.client.get('/api/tools/pdf-convert/options/').data
        self.assertTrue(data['ocr_ready'])
        self.assertEqual(data['ocr_languages'][0]['value'], 'vie+eng')

    def test_scanned_pdf_to_word_via_ocr(self):
        with patch.object(pdf_ocr, '_run_tesseract', return_value=PROSE) as run:
            status = self._status(self._post(make_scanned_pdf(), target='docx'))
        self.assertEqual(status['state'], 'done', status)
        self.assertTrue(status['ocr'])
        self.assertEqual(status['ocr_lang'], 'vie+eng')
        self.assertIn('OCR', status['warning'])
        self.assertEqual(run.call_args.args[1], 'vie+eng')
        with zipfile.ZipFile(self._download(status['job_id'], 'o.docx')) as archive:
            xml = archive.read('word/document.xml').decode('utf-8')
        self.assertIn('Biên bản nghiệm thu thiết bị', xml)
        # Ảnh trang đã xóa sau khi OCR
        self.assertEqual(sorted(p.name for p in (self.jobs / status['job_id']).iterdir()), ['output.docx', 'source.pdf', 'status.json'])

    def test_scanned_table_becomes_word_table(self):
        from docx import Document

        with patch.object(pdf_ocr, '_run_tesseract', return_value=TABLE):
            status = self._status(self._post(make_scanned_pdf(), target='docx'))
        doc = Document(str(self._download(status['job_id'], 't.docx')))
        self.assertEqual(len(doc.tables), 1)
        self.assertEqual([cell.text for cell in doc.tables[0].rows[1].cells], ['CAM01', 'Camera 2MP', '16'])

    def test_scanned_pdf_to_excel_table(self):
        from openpyxl import load_workbook

        with patch.object(pdf_ocr, '_run_tesseract', return_value=TABLE):
            status = self._status(self._post(make_scanned_pdf(), target='xlsx'))
        self.assertEqual(status['state'], 'done', status)
        rows = list(load_workbook(self._download(status['job_id'], 'o.xlsx')).active.iter_rows(values_only=True))
        self.assertEqual(rows[1], ('CAM01', 'Camera 2MP', 16))

    def test_force_ocr_on_text_pdf_and_off_rejects_scan(self):
        with patch.object(pdf_ocr, '_run_tesseract', return_value=PROSE):
            status = self._status(self._post(make_text_pdf(), target='docx', ocr_mode='force'))
        self.assertTrue(status['ocr'])
        off = self._post(make_scanned_pdf(), target='docx', ocr_mode='off')
        self.assertEqual(off.status_code, 400)
        self.assertIn('ảnh scan', off.data['detail'])

    def test_no_tesseract_or_too_many_pages(self):
        with patch.object(pdf_ocr, 'installed_langs', return_value=frozenset()):
            response = self._post(make_scanned_pdf(), target='docx')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Tesseract', response.data['detail'])
        with patch.object(pdf_ocr, 'MAX_OCR_PAGES', 0):
            response = self._post(make_scanned_pdf(), target='docx')
        self.assertIn('OCR tối đa', response.data['detail'])

    def test_blank_ocr_result_fails_job(self):
        with patch.object(pdf_ocr, '_run_tesseract', return_value=HEADER + '\n'):
            status = self._status(self._post(make_scanned_pdf(), target='docx'))
        self.assertEqual(status['state'], 'failed')
        self.assertIn('không nhận ra chữ', status['error'])
