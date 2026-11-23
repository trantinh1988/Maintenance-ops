"""Đọc nội dung tài liệu Tài nguyên cho Trợ lý tra cứu (services/resource_index.py)."""
import io
import shutil
import tempfile
from datetime import timedelta
from unittest import mock
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import ResourceDocChunk, ResourceDocIndex, ResourceFile, SystemType
from app.services import resource_index
from app.tests.test_role_matrix_access import matrix, role_user

LOCMEM = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache', 'LOCATION': 'residx'}}


def make_pdf(pages):
    """pages: list chữ của từng trang ('' = trang trắng, giống trang scan). Font Helvetica: chỉ chữ không dấu."""
    import fitz

    doc = fitz.open()
    for text in pages:
        page = doc.new_page()
        if text:
            page.insert_textbox(fitz.Rect(50, 50, 550, 800), text, fontsize=10)
    data = doc.tobytes()
    doc.close()
    return data


def make_docx():
    import docx

    document = docx.Document()
    document.add_paragraph('Giới thiệu chung về tủ báo cháy.')
    document.add_heading('Reset alarm', level=1)
    document.add_paragraph('Press the RESET key for 3 seconds to clear the alarm.')
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = 'Code'
    table.cell(0, 1).text = 'Meaning'
    table.cell(1, 0).text = 'E05'
    table.cell(1, 1).text = 'Loop open circuit'
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def make_xlsx():
    import openpyxl

    workbook = openpyxl.Workbook()
    sheet = workbook.active
    sheet.title = 'Mã lỗi'
    sheet.append(['Mã', 'Mô tả', 'Cách xử lý'])
    sheet.append(['E01', 'Mất nguồn', 'Kiểm tra cầu chì'])
    sheet.append([12.0, None, 'Gọi hãng'])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@override_settings(CACHES=LOCMEM)
class ResourceIndexTestBase(TestCase):
    def setUp(self):
        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()
        suffix = uuid4().hex[:8]
        self.system = SystemType.objects.create(code=f'PCCC-{suffix}', name='PCCC')

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def doc(self, name, data, category='system_info'):
        return ResourceFile.objects.create(
            category=category, system_type=self.system, name=name,
            file=SimpleUploadedFile(name, data), file_size=len(data),
        )

    def index_of(self, resource_file):
        resource_index.ensure_rows()
        return ResourceDocIndex.objects.select_related('resource_file').get(resource_file=resource_file)

    def run_all(self):
        with mock.patch.object(resource_index, 'ocr_available', return_value=False):
            return resource_index.run(time_budget=30)


class SplitChunksTests(TestCase):
    def test_groups_paragraphs_and_repeats_prefix(self):
        paragraphs = ['a' * 400, 'b' * 400, 'c' * 400]
        chunks = resource_index.split_chunks(paragraphs, limit=1000, prefix='Sheet X: Mã | Mô tả')
        self.assertEqual(len(chunks), 2)
        self.assertTrue(all(chunk.startswith('Sheet X: Mã | Mô tả\n') for chunk in chunks))

    def test_long_paragraph_split_by_sentence(self):
        text = ' '.join(f'Câu số {i} nói về cách bảo trì thiết bị.' for i in range(80))
        chunks = resource_index.split_chunks([text])
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk) <= resource_index.MAX_CHUNK_CHARS for chunk in chunks))
        self.assertEqual(' '.join(chunks).count('Câu số'), 80)


class IndexFormatsTests(ResourceIndexTestBase):
    def test_pdf_pages_keep_page_numbers(self):
        doc = self.doc('hdsd.pdf', make_pdf(['Page one: how to reset the Hochiki fire panel. ' * 3, 'Page two: replace the backup battery. ' * 3]))
        self.run_all()
        index = self.index_of(doc)
        self.assertEqual(index.status, ResourceDocIndex.STATUS_READY)
        self.assertEqual(index.page_count, 2)
        chunks = list(ResourceDocChunk.objects.filter(resource_file=doc).order_by('seq'))
        self.assertEqual([c.page for c in chunks], [1, 2])
        self.assertIn('reset', chunks[0].text)
        self.assertIn('backup battery', chunks[1].folded)
        self.assertEqual(chunks[0].category, 'system_info')

    def test_pdf_read_in_steps_when_out_of_time(self):
        doc = self.doc('dai.pdf', make_pdf([f'Nội dung trang số {i} của tài liệu hướng dẫn.' for i in range(1, 4)]))
        index = self.index_of(doc)
        with mock.patch.object(resource_index, 'ocr_available', return_value=False):
            self.assertFalse(resource_index.process(index, deadline=0))
            index.refresh_from_db()
            self.assertEqual(index.status, ResourceDocIndex.STATUS_INDEXING)
            self.assertEqual(index.next_page, 2)
            self.assertEqual(resource_index.serialize_index(doc)['progress'], '1/3')
            resource_index.process(index, deadline=0)
            self.assertTrue(resource_index.process(index, deadline=0))
        index.refresh_from_db()
        self.assertEqual(index.status, ResourceDocIndex.STATUS_READY)
        self.assertEqual(
            list(ResourceDocChunk.objects.filter(resource_file=doc).values_list('page', flat=True)), [1, 2, 3],
        )

    def test_scanned_page_ocr(self):
        doc = self.doc('scan.pdf', make_pdf(['', 'Real text page, long enough to skip OCR.']))
        with mock.patch.object(resource_index, 'ocr_available', return_value=True), \
                mock.patch.object(resource_index, '_ocr_pdf_page', return_value=['Chữ đọc từ ảnh scan.']) as ocr:
            resource_index.run(time_budget=30)
        ocr.assert_called_once()
        index = self.index_of(doc)
        self.assertEqual(index.ocr_pages, 1)
        self.assertEqual(
            list(ResourceDocChunk.objects.filter(resource_file=doc).values_list('page', 'text')),
            [(1, 'Chữ đọc từ ảnh scan.'), (2, 'Real text page, long enough to skip OCR.')],
        )

    def test_scanned_pdf_without_ocr_is_empty_with_note(self):
        doc = self.doc('scan.pdf', make_pdf(['', '']))
        self.run_all()
        index = self.index_of(doc)
        self.assertEqual(index.status, ResourceDocIndex.STATUS_EMPTY)
        self.assertIn('2 trang scan', index.error)

    def test_docx_sections_and_tables(self):
        doc = self.doc('reset.docx', make_docx())
        self.run_all()
        chunks = list(ResourceDocChunk.objects.filter(resource_file=doc).order_by('seq'))
        self.assertEqual([c.section for c in chunks], ['', 'Reset alarm'])
        self.assertIsNone(chunks[1].page)
        self.assertIn('Reset alarm\nPress the RESET key', chunks[1].text)
        self.assertIn('E05 | Loop open circuit', chunks[1].text)

    def test_xlsx_rows_with_header(self):
        doc = self.doc('ma-loi.xlsx', make_xlsx())
        self.run_all()
        chunk = ResourceDocChunk.objects.get(resource_file=doc)
        self.assertEqual(chunk.section, 'Mã lỗi')
        self.assertEqual(chunk.text, 'Sheet Mã lỗi: Mã | Mô tả | Cách xử lý\nE01 | Mất nguồn | Kiểm tra cầu chì\n12 | Gọi hãng')

    def test_legacy_format_skipped(self):
        doc = self.doc('cu.doc', b'\xd0\xcf\x11\xe0' + b'0' * 100)
        self.run_all()
        index = self.index_of(doc)
        self.assertEqual(index.status, ResourceDocIndex.STATUS_SKIPPED)
        self.assertIn('.docx', index.error)

    def test_project_documents_not_indexed(self):
        doc = self.doc('ho-so.pdf', make_pdf(['Hồ sơ công trình bí mật.']), category='technical')
        self.run_all()
        self.assertFalse(ResourceDocIndex.objects.filter(resource_file=doc).exists())
        self.assertIsNone(resource_index.serialize_index(doc))

    def test_missing_file_retried_later_then_gives_up(self):
        doc = self.doc('mat.pdf', make_pdf(['abc']))
        doc.file.storage.delete(doc.file.name)
        self.run_all()
        index = self.index_of(doc)
        self.assertEqual((index.status, index.attempts), (ResourceDocIndex.STATUS_FAILED, 1))
        self.assertIsNone(resource_index.next_index())
        later = timezone.now() + resource_index.RETRY_AFTER + timedelta(minutes=1)
        self.assertEqual(resource_index.next_index(now=later).pk, index.pk)
        ResourceDocIndex.objects.filter(pk=index.pk).update(attempts=resource_index.MAX_ATTEMPTS)
        self.assertIsNone(resource_index.next_index(now=later))

    def test_reindex_replaces_chunks_and_delete_cascades(self):
        doc = self.doc('hdsd.pdf', make_pdf(['Nội dung tài liệu hướng dẫn vận hành.']))
        self.run_all()
        self.assertEqual(ResourceDocChunk.objects.filter(resource_file=doc).count(), 1)
        resource_index.request_reindex(doc)
        self.run_all()
        self.assertEqual(ResourceDocChunk.objects.filter(resource_file=doc).count(), 1)
        doc.delete()
        self.assertFalse(ResourceDocChunk.objects.exists())
        self.assertFalse(ResourceDocIndex.objects.exists())


class ResourceIndexApiTests(ResourceIndexTestBase):
    def client_for(self, **grants):
        client = APIClient()
        client.force_authenticate(role_user('office', matrix(**grants)))
        return client

    def test_list_shows_status_and_reindex_needs_edit(self):
        doc = self.doc('hdsd.pdf', make_pdf(['Nội dung tài liệu hướng dẫn vận hành.']))
        self.run_all()
        viewer = self.client_for(resources_system='V')
        rows = viewer.get('/api/resource-files/?category=system_info').data
        rows = rows.get('results', rows)
        self.assertEqual(rows[0]['doc_index']['status'], 'ready')
        self.assertEqual(rows[0]['doc_index']['chunks'], 1)
        self.assertEqual(viewer.post(f'/api/resource-files/{doc.id}/reindex/').status_code, 403)

        editor = self.client_for(resources_system='VE')
        response = editor.post(f'/api/resource-files/{doc.id}/reindex/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['status'], 'pending')

    def test_index_summary_per_category(self):
        self.doc('a.pdf', make_pdf(['Nội dung tài liệu hướng dẫn vận hành.']))
        self.doc('b.doc', b'\xd0\xcf\x11\xe0' + b'0' * 100)
        self.run_all()
        self.doc('c.pdf', make_pdf(['Mới tải lên, chưa đọc.']))
        client = self.client_for(resources_system='V')
        data = client.get('/api/resource-files/index-summary/?category=system_info').data
        self.assertTrue(data['enabled'])
        self.assertEqual(data['total'], 3)
        self.assertEqual(data['by_status'], {'ready': 1, 'skipped': 1, 'pending': 1})
        self.assertEqual(client.get('/api/resource-files/index-summary/?category=operation').status_code, 403)
        technical = self.client_for(resources_technical='V')
        self.assertFalse(technical.get('/api/resource-files/index-summary/?category=technical').data['enabled'])
