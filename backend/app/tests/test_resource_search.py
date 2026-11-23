"""Tìm trong tài liệu Tài nguyên cho Trợ lý (services/resource_search.py + tool search_documents)."""
import time
from unittest import mock
from uuid import uuid4

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TransactionTestCase, override_settings

from app.models import ResourceBrand, ResourceDocChunk, ResourceDocIndex, ResourceFile, SystemType
from app.services import resource_search
from app.services.assistant import tools
from app.services.resource_search import EmbedError, query_tokens
from app.tests.test_assistant import TEST_CACHES, make_user, matrix, table_counts
from app.text_fold import fold_text


def vec(*head):
    """Vector DIM chiều, phần đầu = head (đã chuẩn hóa)."""
    values = list(head) + [0.0] * (resource_search.DIM - len(head))
    return resource_search.normalize(values)


def same_vectors(key, model, texts, *args, **kwargs):
    return [vec(1.0) for _ in texts]


class QueryTokenTests(SimpleTestCase):
    def test_drop_question_words_keep_codes(self):
        self.assertEqual(
            query_tokens('Cách reset báo động tủ báo cháy Hochiki như thế nào?'),
            ['reset', 'bao', 'dong', 'tu', 'chay', 'hochiki'],
        )
        self.assertEqual(query_tokens('Mã lỗi E05 của VM-3360 là gì'), ['ma', 'loi', 'e05', 'vm-3360', 'vm', '3360'])


@override_settings(CACHES=TEST_CACHES)
class ResourceSearchTests(TransactionTestCase):
    databases = {'default', 'readonly'}

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        resource_search.clear_cache()
        suffix = uuid4().hex[:6]
        self.fire = SystemType.objects.create(code=f'BC-{suffix}', name='Báo cháy')
        self.sound = SystemType.objects.create(code=f'AT-{suffix}', name='Âm thanh')
        self.hochiki = ResourceBrand.objects.create(system_type=self.fire, name='Hochiki')
        self.toa = ResourceBrand.objects.create(system_type=self.sound, name='TOA')
        self.hochiki_doc = self.doc('HDSD Hochiki RPP.pdf', 'system_info', self.fire, self.hochiki, [
            (1, 'Power on: đèn chỉ thị nguồn AC. Silence: tắt tiếng còi báo động.'),
            (2, 'Để reset tủ sau khi hết báo cháy, nhấn nút RESET và giữ 3 giây.'),
        ])
        self.toa_doc = self.doc('Manual VM-3360.pdf', 'operation', self.sound, self.toa, [
            (5, 'Emergency broadcast: press the EMG key to start evacuation message.'),
            (6, 'Error code E05 means the amplifier is overheated. Check the fan.'),
        ])
        self.project_doc = self.doc('Ho so.pdf', 'technical', self.fire, None, [(1, 'reset bí mật của công trình')])

    def doc(self, name, category, system, brand, pages):
        resource_file = ResourceFile.objects.create(
            category=category, system_type=system, brand=brand, name=name,
            file=SimpleUploadedFile(name, b'%PDF-1.4'), file_size=8,
        )
        ResourceDocIndex.objects.create(resource_file=resource_file, status=ResourceDocIndex.STATUS_READY)
        for seq, (page, text) in enumerate(pages):
            ResourceDocChunk.objects.create(
                resource_file=resource_file, category=category, seq=seq, page=page, text=text, folded=fold_text(text),
            )
        return resource_file

    def search(self, query, categories=('operation', 'system_info'), **kwargs):
        with mock.patch.object(resource_search, 'query_vector', return_value=None):
            return resource_search.search(query, list(categories), **kwargs)

    def embed_patches(self, model='emb-test', side_effect=same_vectors):
        return (
            mock.patch.object(resource_search, '_key', return_value='k'),
            mock.patch.object(resource_search, 'embedding_model', return_value=model),
            mock.patch.object(resource_search, 'embed_texts', side_effect=side_effect),
        )

    def embed(self, char_budget=resource_search.EMBED_CHARS_PER_RUN, **kwargs):
        key, model, texts = self.embed_patches(**kwargs)
        with key, model, texts as fake:
            result = resource_search.embed_pending(time.monotonic() + 30, char_budget=char_budget)
        return result, fake

    def test_keyword_finds_right_page_and_ignores_project_files(self):
        results, info = self.search('cách reset tủ báo cháy Hochiki')
        self.assertFalse(info['semantic'])
        first = results[0]['chunk']
        self.assertEqual((first['resource_file_id'], first['page']), (self.hochiki_doc.id, 2))
        self.assertNotIn(self.project_doc.id, {r['chunk']['resource_file_id'] for r in results})

    def test_filters_and_categories(self):
        results, _ = self.search('E05 error', brand='TOA')
        self.assertEqual(results[0]['chunk']['page'], 6)
        results, _ = self.search('E05 error', categories=['system_info'])
        self.assertNotIn(self.toa_doc.id, {r['chunk']['resource_file_id'] for r in results})
        _, info = self.search('reset', brand='Không có hãng này')
        self.assertEqual(info['candidates'], 0)

    def test_model_code_in_question_limits_to_that_document(self):
        """Từ tiếng Việt chung chung (tủ, nút…) không kéo tài liệu khác lên khi câu hỏi đã nêu mã model."""
        results, info = self.search('VM-3360 nút tủ reset báo cháy')
        self.assertEqual(info['auto_documents'], 1)
        self.assertEqual({r['chunk']['resource_file_id'] for r in results}, {self.toa_doc.id})
        _, info = self.search('mã lỗi E05')
        self.assertNotIn('auto_documents', info)

    def test_meaning_finds_chunk_without_shared_words(self):
        """Hỏi tiếng Việt, tài liệu tiếng Anh: không trùng từ nào nhưng vector gần nhau."""
        for chunk in ResourceDocChunk.objects.all():
            head = (1.0, 0.0) if chunk.page == 5 else (0.0, 1.0)
            chunk.embedding = resource_search.pack(vec(*head))
            chunk.embed_model = 'emb-test'
            chunk.save()
        resource_search.clear_cache()
        with mock.patch.object(resource_search, 'query_vector', return_value=('emb-test', vec(0.9, 0.1))):
            results, info = resource_search.search('phát thông báo sơ tán khẩn cấp', ['operation', 'system_info'])
        self.assertTrue(info['semantic'])
        self.assertEqual(results[0]['chunk']['page'], 5)
        self.assertEqual(results[0]['by'], 'meaning')

    def test_embed_pending_batches_and_pauses_on_daily_quota(self):
        result, fake = self.embed()
        # 4 đoạn của tài liệu đã đọc; Hồ sơ công trình không tính
        self.assertEqual((result['embedded'], result['pending']), (4, 0))
        args, kwargs = fake.call_args_list[0]
        self.assertEqual(args[3], 'RETRIEVAL_DOCUMENT')
        self.assertIn('HDSD Hochiki RPP.pdf', kwargs['titles'])
        self.assertEqual(resource_search.embed_status()['embedded'], 4)

        ResourceDocChunk.objects.update(embedding=None)
        quota = EmbedError('hết lượt', kind='quota_day')
        result, _ = self.embed(side_effect=quota)
        self.assertEqual(result['stopped'], 'quota_day')
        self.assertTrue(resource_search.paused())
        with mock.patch.object(resource_search, '_key', return_value='k'):
            self.assertEqual(resource_search.embed_pending(time.monotonic() + 30)['stopped'], 'quota_day')

    def test_new_model_reembeds(self):
        ResourceDocChunk.objects.update(embedding=resource_search.pack(vec(1.0)), embed_model='old-model')
        result, _ = self.embed(model='new-model')
        self.assertEqual(result['embedded'], 4)

    def test_char_budget_limits_one_run(self):
        result, _ = self.embed(char_budget=70)
        self.assertEqual(result['embedded'], 1)
        self.assertEqual(result['pending'], 3)

    def test_daily_budget_keeps_quota_for_questions(self):
        with mock.patch.object(resource_search, 'EMBED_DAILY_BUDGET', 3):
            result, fake = self.embed()
            self.assertEqual((result['embedded'], result['stopped']), (3, 'daily_budget'))
            self.assertEqual(resource_search.used_today(), 3)
            result, _ = self.embed()
            self.assertEqual((result['embedded'], result['stopped']), (0, 'daily_budget'))
            # Câu hỏi vẫn được tính vector (chỉ dừng khi Google báo hết lượt ngày)
            key, model, texts = self.embed_patches()
            with key, model, texts:
                self.assertIsNotNone(resource_search.query_vector('reset tủ'))
            self.assertEqual(resource_search.used_today(), 4)

    def test_no_key_means_keyword_only(self):
        with mock.patch.object(resource_search, '_key', return_value=''):
            self.assertEqual(resource_search.embed_pending(time.monotonic() + 30)['stopped'], 'no_key')
            self.assertIsNone(resource_search.query_vector('reset'))

    # ---------- Hàm của Trợ lý ----------

    def run_tool(self, user, args):
        before = table_counts()
        with mock.patch.object(resource_search, 'query_vector', return_value=None):
            outcome = tools.run(user, 'search_documents', args)
        self.assertEqual(outcome['blocked'], 0, outcome)
        self.assertEqual(table_counts(), before)
        return outcome

    def test_tool_returns_passages_with_sources_and_links(self):
        admin = make_user('admin')
        outcome = self.run_tool(admin, {'query': 'reset tủ báo cháy Hochiki'})
        self.assertEqual(outcome['error'], '', outcome['payload'])
        first = outcome['payload']['passages'][0]
        self.assertEqual(first['source'], 'HDSD Hochiki RPP.pdf, tr. 2')
        self.assertIn('RESET', first['text'])
        row = outcome['table'].rows[0]
        self.assertEqual(row['link'], f'/resources/system-info?doc={self.hochiki_doc.id}&page=2')
        self.assertNotIn('link', outcome['payload']['rows'][0])
        # Bảng nguồn không hiện dưới câu trả lời, chỉ dùng để trích dẫn trong câu trả lời bấm được
        self.assertTrue(outcome['table'].hidden)

    def test_passage_includes_next_chunk_and_page_range(self):
        """Quy trình kéo sang trang sau: đoạn trích gửi Gemini nối thêm đoạn liền sau, nguồn ghi tr. 5–6."""
        outcome = self.run_tool(make_user('admin'), {'query': 'EMG evacuation broadcast', 'source': 'operation'})
        first = outcome['payload']['passages'][0]
        self.assertEqual(first['source'], 'Manual VM-3360.pdf, tr. 5–6')
        self.assertIn('EMG key', first['text'])
        self.assertIn('E05', first['text'])
        # Đoạn liền sau đã nằm trong đoạn trích → không gửi lại thành đoạn riêng
        self.assertEqual(sum('E05' in p['text'] for p in outcome['payload']['passages']), 1)

    def test_source_tables_of_several_searches_merge_into_one(self):
        from app.services.assistant import engine

        admin = make_user('admin')
        first = self.run_tool(admin, {'query': 'reset tủ báo cháy'})['table']
        second = self.run_tool(admin, {'query': 'E05 error code'})['table']
        again = self.run_tool(admin, {'query': 'reset tủ báo cháy'})['table']
        merged = engine._dedupe_tables([first, second, again])
        self.assertEqual(len(merged), 1)
        links = [row['link'] for row in merged[0].rows]
        self.assertEqual(len(links), len(set(links)))
        self.assertEqual(merged[0].headline[0]['value'], len(links))

    def test_tool_respects_page_permissions(self):
        operation_only = make_user('office', matrix(data_assistant='V', resources_operation='V'))
        outcome = self.run_tool(operation_only, {'query': 'E05 error code'})
        ids = {row['link'].split('doc=')[1].split('&')[0] for row in outcome['table'].rows}
        self.assertEqual(ids, {str(self.toa_doc.id)})
        denied = self.run_tool(operation_only, {'query': 'reset', 'source': 'system_info'})
        self.assertEqual(denied['error'], 'forbidden')

        nothing = make_user('sale', matrix(data_assistant='V'))
        self.assertEqual(self.run_tool(nothing, {'query': 'reset'})['error'], 'forbidden')
        self.assertNotIn('search_documents', {d['name'] for d in tools.declarations(nothing)})

    def test_tool_query_embedding_inside_read_only_layer(self):
        """Lấy vector câu hỏi (đọc cài đặt Gemini + gọi API) trong lớp chỉ đọc không ghi gì."""
        admin = make_user('admin')
        key, model, texts = self.embed_patches()
        with key, model, texts:
            outcome = tools.run(admin, 'search_documents', {'query': 'E05', 'brand': 'TOA'})
        self.assertEqual(outcome['error'], '', outcome['payload'])
        self.assertEqual(outcome['blocked'], 0)
