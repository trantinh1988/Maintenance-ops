"""OCR layout bằng Gemini cho PDF scan — mock API, không gọi Google thật."""
import base64
import json
import zipfile
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.models import GeminiSettings, User
from app.secret_box import encrypt_secret
from app.services import gemini_ocr, gemini_translate, pdf_convert, pdf_ocr
from app.tests.test_pdf_convert import TempJobsMixin, make_scanned_pdf


SAMPLE_BLOCKS = {
    'blocks': [
        {'type': 'paragraph', 'text': 'Biên bản nghiệm thu thiết bị'},
        {
            'type': 'table',
            'rows': [
                ['Mã', 'Thiết bị', 'SL'],
                ['CAM01', 'Camera 2MP', '16'],
                ['NVR01', 'Đầu ghi', '1'],
            ],
        },
    ],
}


# Cache trong bộ nhớ: trạng thái model Gemini (gemini_ok / gemini_slow) không ghi lên Redis thật của máy dev.
GEMINI_TEST_CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-tests'}}


@override_settings(CACHES=GEMINI_TEST_CACHES)
class NormalizeBlocksTests(SimpleTestCase):
    def test_normalizes_table_and_paragraph(self):
        blocks = gemini_ocr._normalize_blocks(SAMPLE_BLOCKS)
        self.assertEqual(blocks[0], {'type': 'paragraph', 'text': 'Biên bản nghiệm thu thiết bị', 'align': 'left', 'bold': False})
        self.assertEqual(blocks[1]['rows'][1], ['CAM01', 'Camera 2MP', '16'])

    def test_pads_short_rows(self):
        blocks = gemini_ocr._normalize_blocks({
            'blocks': [{'type': 'table', 'rows': [['A', 'B', 'C'], ['1', '2']]}],
        })
        self.assertEqual(blocks[0]['rows'][1], ['1', '2', ''])

    def test_write_docx_and_xlsx_structure(self):
        import tempfile
        from pathlib import Path

        from docx import Document

        pages = [(1, gemini_ocr._normalize_blocks(SAMPLE_BLOCKS))]
        with tempfile.TemporaryDirectory() as tmp:
            docx_path = Path(tmp) / 'a.docx'
            gemini_ocr.write_docx(pages, docx_path)
            doc = Document(str(docx_path))
            self.assertIn('Biên bản nghiệm thu thiết bị', doc.paragraphs[0].text)
            self.assertEqual(len(doc.tables), 1)
            self.assertEqual([c.text for c in doc.tables[0].rows[1].cells], ['CAM01', 'Camera 2MP', '16'])
            extracted = gemini_ocr.extracted_for_xlsx(pages)
            self.assertEqual(extracted[0][1][0]['rows'][1], ['CAM01', 'Camera 2MP', '16'])
            self.assertEqual(extracted[0][2], ['Biên bản nghiệm thu thiết bị'])


@override_settings(CACHES=GEMINI_TEST_CACHES)
class GeminiOcrApiTests(TempJobsMixin, TestCase):
    def setUp(self):
        super().setUp()
        cache.clear()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'gocr_{suffix}', email=f'gocr_{suffix}@test.com', password='test',
            full_name='Gemini Ocr', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        row, _ = GeminiSettings.objects.get_or_create(pk=1)
        row.api_key = encrypt_secret('A' * 39)
        row.model = 'gemini-3.8-flash'
        row.key_ok = True
        row.save()
        self.patches = [
            patch.object(pdf_convert, 'start_worker', side_effect=pdf_convert.run_job),
            patch.object(pdf_ocr, 'installed_langs', return_value=frozenset()),
        ]
        for item in self.patches:
            item.start()

    def tearDown(self):
        for item in self.patches:
            item.stop()
        super().tearDown()

    def _post(self, **extra):
        upload = SimpleUploadedFile('scan.pdf', make_scanned_pdf(), content_type='application/pdf')
        return self.client.post('/api/tools/pdf-convert/', {'file': upload, **extra}, format='multipart')

    def _fake_gemini(self, method, url, key, payload=None, **_kwargs):
        if payload is None:
            return {'models': [{'name': 'models/gemini-3.8-flash', 'supportedGenerationMethods': ['generateContent']}]}
        parts = (payload.get('contents') or [{}])[0].get('parts') or []
        self.assertTrue(any('inlineData' in part for part in parts))
        inline = next(part['inlineData'] for part in parts if 'inlineData' in part)
        self.assertEqual(inline['mimeType'], 'image/jpeg')
        base64.b64decode(inline['data'])
        return {
            'candidates': [{
                'content': {'parts': [{'text': json.dumps(SAMPLE_BLOCKS, ensure_ascii=False)}]},
            }],
        }

    def test_options_list_engines(self):
        data = self.client.get('/api/tools/pdf-convert/options/').data
        self.assertTrue(data['ocr_gemini_ready'])
        self.assertFalse(data['ocr_tesseract_ready'])
        self.assertEqual(data['ocr_default_engine'], 'gemini')
        values = [item['value'] for item in data['ocr_engines']]
        self.assertEqual(values, ['tesseract', 'gemini'])

    def test_scanned_pdf_via_gemini_to_word(self):
        with patch.object(gemini_translate, '_request', side_effect=self._fake_gemini):
            created = self._post(target='docx', ocr_engine='gemini')
        self.assertEqual(created.status_code, 202, created.data)
        status = self.client.get(f"/api/tools/pdf-convert/{created.data['job_id']}/").data
        self.assertEqual(status['state'], 'done', status)
        self.assertTrue(status['ocr'])
        self.assertEqual(status['ocr_engine'], 'gemini')
        self.assertIn('Gemini', status['warning'])
        response = self.client.get(f"/api/tools/pdf-convert/{status['job_id']}/download/")
        path = self.jobs / 'g.docx'
        path.write_bytes(b''.join(response.streaming_content))
        with zipfile.ZipFile(path) as archive:
            xml = archive.read('word/document.xml').decode('utf-8')
        self.assertIn('Biên bản nghiệm thu thiết bị', xml)
        self.assertIn('CAM01', xml)

    def test_scanned_pdf_via_gemini_to_excel(self):
        from openpyxl import load_workbook

        with patch.object(gemini_translate, '_request', side_effect=self._fake_gemini):
            created = self._post(target='xlsx', ocr_engine='gemini')
        status = self.client.get(f"/api/tools/pdf-convert/{created.data['job_id']}/").data
        self.assertEqual(status['state'], 'done', status)
        response = self.client.get(f"/api/tools/pdf-convert/{status['job_id']}/download/")
        path = self.jobs / 'g.xlsx'
        path.write_bytes(b''.join(response.streaming_content))
        rows = list(load_workbook(path).active.iter_rows(values_only=True))
        # convert_to_xlsx ghi nhãn trang rồi bảng; tìm hàng CAM01
        self.assertTrue(any(row and row[0] == 'CAM01' for row in rows), rows)

    def test_gemini_engine_requires_key(self):
        GeminiSettings.objects.filter(pk=1).update(api_key='')
        response = self._post(target='docx', ocr_engine='gemini')
        self.assertEqual(response.status_code, 400)
        self.assertIn('API key', response.data['detail'])

    def test_gemini_page_limit(self):
        with patch.object(gemini_ocr, 'MAX_OCR_PAGES', 0):
            response = self._post(target='docx', ocr_engine='gemini')
        self.assertEqual(response.status_code, 400)
        self.assertIn('OCR Gemini tối đa', response.data['detail'])
