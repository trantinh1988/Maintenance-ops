import io
import shutil
import tempfile
import zipfile
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from app.models import User
from app.services import pdf_convert


def make_text_pdf(with_table=True):
    """PDF dạng văn bản: một đoạn chữ và (tùy chọn) bảng 3 x 3 có kẻ ô."""
    import fitz

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), 'Bao cao thiet bi cong trinh', fontsize=14)
    page.insert_text((72, 96), 'Danh sach camera va dau ghi lap dat thang 10.', fontsize=11)
    if with_table:
        rows = [['Ma', 'Thiet bi', 'So luong'], ['CAM01', 'Camera 2MP', '16'], ['NVR01', 'Dau ghi 32 kenh', '1']]
        x0, y0, cw, rh = 72, 140, 150, 24
        for r in range(len(rows) + 1):
            page.draw_line((x0, y0 + r * rh), (x0 + cw * 3, y0 + r * rh))
        for c in range(4):
            page.draw_line((x0 + c * cw, y0), (x0 + c * cw, y0 + rh * len(rows)))
        for r, row in enumerate(rows):
            for c, text in enumerate(row):
                page.insert_text((x0 + c * cw + 6, y0 + r * rh + 16), text, fontsize=10)
    data = doc.tobytes()
    doc.close()
    return data


def make_scanned_pdf():
    """PDF chỉ có hình, không có lớp chữ (giống bản scan)."""
    import fitz

    doc = fitz.open()
    page = doc.new_page()
    page.draw_rect(fitz.Rect(72, 72, 400, 300), color=(0, 0, 0), fill=(0.8, 0.8, 0.8))
    data = doc.tobytes()
    doc.close()
    return data


def make_locked_pdf():
    import fitz

    doc = fitz.open('pdf', make_text_pdf(with_table=False))
    data = doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, user_pw='secret', owner_pw='owner')
    doc.close()
    return data


# Cache trong bộ nhớ: trạng thái model Gemini (gemini_ok / gemini_slow) không ghi lên Redis thật của máy dev.
GEMINI_TEST_CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'gemini-tests'}}


class TempJobsMixin:
    def setUp(self):
        super().setUp()
        self.jobs = Path(tempfile.mkdtemp())
        self.root_patch = patch.object(pdf_convert, 'jobs_root', return_value=self.jobs)
        self.root_patch.start()

    def tearDown(self):
        self.root_patch.stop()
        shutil.rmtree(self.jobs, ignore_errors=True)
        super().tearDown()


@override_settings(CACHES=GEMINI_TEST_CACHES)
class PdfConvertServiceTests(TempJobsMixin, SimpleTestCase):
    def _source(self, data):
        path = self.jobs / f'{uuid4().hex}.pdf'
        path.write_bytes(data)
        return path

    def test_docx_contains_text(self):
        target = self.jobs / 'out.docx'
        pdf_convert.convert_to_docx(self._source(make_text_pdf()), target)
        with zipfile.ZipFile(target) as archive:
            xml = archive.read('word/document.xml').decode('utf-8')
        self.assertIn('Bao cao thiet bi', xml)

    def test_xlsx_extracts_table_and_numbers(self):
        from openpyxl import load_workbook

        target = self.jobs / 'out.xlsx'
        warning = pdf_convert.convert_to_xlsx(self._source(make_text_pdf()), target, 'per_page')
        self.assertEqual(warning, '')
        ws = load_workbook(target).active
        values = [cell for row in ws.iter_rows(values_only=True) for cell in row if cell is not None]
        self.assertIn('Camera 2MP', values)
        self.assertIn(16, values)

    def test_xlsx_without_table_falls_back_to_text_lines(self):
        from openpyxl import load_workbook

        target = self.jobs / 'out.xlsx'
        warning = pdf_convert.convert_to_xlsx(self._source(make_text_pdf(with_table=False)), target, 'per_page')
        self.assertIn('Không tìm thấy bảng', warning)
        values = [row[0] for row in load_workbook(target).active.iter_rows(values_only=True)]
        self.assertTrue(any('Bao cao thiet bi' in str(value) for value in values))

    def test_inspect_rejects_scanned_and_locked(self):
        with self.assertRaisesMessage(pdf_convert.ConvertError, 'ảnh scan'):
            pdf_convert.inspect_pdf(self._source(make_scanned_pdf()))
        with self.assertRaisesMessage(pdf_convert.ConvertError, 'mật khẩu'):
            pdf_convert.inspect_pdf(self._source(make_locked_pdf()))

    def test_cell_value_keeps_codes_and_ambiguous_numbers_as_text(self):
        self.assertEqual(pdf_convert._cell_value('16'), 16)
        self.assertEqual(pdf_convert._cell_value('0123'), '0123')
        self.assertEqual(pdf_convert._cell_value('1.234'), '1.234')
        self.assertIsNone(pdf_convert._cell_value('  '))


@override_settings(CACHES=GEMINI_TEST_CACHES)
class PdfConvertApiTests(TempJobsMixin, TestCase):
    def setUp(self):
        super().setUp()
        suffix = uuid4().hex[:8]
        self.user = User.objects.create_user(
            username=f'pdf_{suffix}', email=f'pdf_{suffix}@test.com', password='test',
            full_name='Pdf Admin', role='admin',
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        # Chạy luôn trong luồng test thay vì luồng nền.
        self.worker_patch = patch.object(pdf_convert, 'start_worker', side_effect=pdf_convert.run_job)
        self.worker_patch.start()

    def tearDown(self):
        self.worker_patch.stop()
        super().tearDown()

    def _post(self, data, target='docx', name='bao-cao.pdf'):
        upload = SimpleUploadedFile(name, data, content_type='application/pdf')
        return self.client.post('/api/tools/pdf-convert/', {'file': upload, 'target': target}, format='multipart')

    def test_convert_poll_and_download(self):
        created = self._post(make_text_pdf(), target='xlsx')
        self.assertEqual(created.status_code, 202, created.data)
        job_id = created.data['job_id']
        self.assertEqual(created.data['pages'], 1)

        status = self.client.get(f'/api/tools/pdf-convert/{job_id}/')
        self.assertEqual(status.data['state'], 'done', status.data)
        self.assertEqual(status.data['output_name'], 'bao-cao.xlsx')

        download = self.client.get(f'/api/tools/pdf-convert/{job_id}/download/')
        self.assertEqual(download.status_code, 200)
        content = b''.join(download.streaming_content)
        self.assertTrue(content.startswith(b'PK'))
        # File gốc giữ lại (tới khi hết hạn) để chạy lại với tùy chọn khác không phải tải lên lại.
        self.assertTrue((self.jobs / job_id / 'source.pdf').exists())

    def test_rejects_non_pdf_and_scanned(self):
        self.assertEqual(self._post(b'hello world', name='a.pdf').status_code, 400)
        with patch('app.services.pdf_ocr.installed_langs', return_value=frozenset()):
            scanned = self._post(make_scanned_pdf())
        self.assertEqual(scanned.status_code, 400)
        self.assertIn('ảnh scan', scanned.data['detail'])
        self.assertEqual(list(self.jobs.iterdir()), [])

    def test_other_user_cannot_read_job(self):
        job_id = self._post(make_text_pdf()).data['job_id']
        other = User.objects.create_user(
            username=f'pdf2_{uuid4().hex[:8]}', email=f'pdf2_{uuid4().hex[:8]}@test.com', password='test',
            full_name='Other', role='admin',
        )
        client = APIClient()
        client.force_authenticate(user=other)
        self.assertEqual(client.get(f'/api/tools/pdf-convert/{job_id}/').status_code, 404)
        self.assertEqual(client.get(f'/api/tools/pdf-convert/{job_id}/download/').status_code, 404)

    def test_stale_running_job_reported_failed(self):
        data = {'job_id': 'x', 'state': 'running', 'created': 0, 'updated': 0}
        self.assertEqual(pdf_convert.public_status(data, now=pdf_convert.STALE_RUNNING_SECONDS + 10)['state'], 'failed')
