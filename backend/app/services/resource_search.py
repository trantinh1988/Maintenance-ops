"""Tìm đoạn tài liệu liên quan câu hỏi — từ khóa (BM25, không dấu) + nghĩa (embedding Gemini), gộp bằng RRF.

Dữ liệu: ResourceDocChunk do `resource_index` trích (Hướng dẫn vận hành + Tài liệu kỹ thuật).

**Embedding** (`embed_pending`, chạy cuối mỗi vòng job `resource_index`):
- Model: dò từ danh sách model của key (phương thức embedContent), ưu tiên `PREFERRED_MODELS`; không lấy được
  danh sách thì dùng `FALLBACK_MODEL`. Vector `DIM` chiều, chuẩn hóa độ dài 1, lưu float32 trong `embedding`.
  Đổi model → đoạn có `embed_model` khác được tính lại dần.
- `RETRIEVAL_DOCUMENT` kèm `title` = tên tài liệu; câu hỏi dùng `RETRIEVAL_QUERY` (cache 1 ngày theo câu đã bỏ dấu).
- Mỗi vòng ≤ `EMBED_CHARS_PER_RUN` ký tự (~25k token — hạn mức token / phút gói miễn phí), lô ≤ `EMBED_BATCH`.
  429 theo phút → dừng vòng này; hết lượt ngày → nghỉ tới giờ đặt lại (`PAUSE_KEY`); key sai / chưa có key → bỏ qua.
- Không có embedding (chưa có key, model lỗi, đoạn chưa tính xong) thì tìm theo từ khóa vẫn chạy.

**Tìm** (`search`): lọc theo trang được xem + hệ thống / hãng / tên tài liệu, chấm điểm từ khóa (BM25 trên chữ
bỏ dấu của đoạn + tên tài liệu / hãng / hệ thống) và cosine với câu hỏi, gộp thứ hạng (RRF, k=60), tối đa
`PER_FILE` đoạn / tài liệu. Chỉ đọc DB (chạy được trong lớp chỉ đọc của Trợ lý); chỉ mục từ khóa + ma trận
vector nhớ trong tiến trình, tính lại khi dữ liệu đổi (`_signature`).
"""
from __future__ import annotations

import json
import logging
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
from collections import Counter

from django.core.cache import cache
from django.db.models import Count, F, Max, Q

from app.text_fold import fold_text

logger = logging.getLogger(__name__)

PREFERRED_MODELS = ('gemini-embedding-001', 'gemini-embedding-002', 'text-embedding-005')
FALLBACK_MODEL = 'gemini-embedding-001'
DIM = 768
EMBED_BATCH = 40
EMBED_CHARS_PER_RUN = 80_000
EMBED_TIMEOUT = 60
QUERY_TIMEOUT = 15
EMBED_TEXT_CHARS = 2000
MODELS_CACHE_SECONDS = 6 * 60 * 60
QUERY_CACHE_SECONDS = 24 * 60 * 60
PAUSE_KEY = 'resource_embed:paused_until'
# Gói miễn phí: ~1.000 lượt embedding / ngày và MỖI đoạn trong batchEmbedContents tính một lượt
# (VPS 2026-11-20: hết lượt sau 975 đoạn). Job nền chỉ dùng tới ngần này / ngày, phần còn lại để
# tính vector cho câu hỏi của người dùng. Ngày theo giờ Thái Bình Dương (gemini_models.quota_day).
EMBED_DAILY_BUDGET = 850
USED_KEY = 'resource_embed:used:{day}'
RRF_K = 60
PER_FILE = 3
DEFAULT_LIMIT = 8
CANDIDATES = 40
BM25_K1 = 1.2
BM25_B = 0.75
META_WEIGHT = 0.6
# Từ có chữ số (mã model: 844R, A-2240H, EVO192) trùng tên tài liệu / hãng gần như chỉ đúng tài liệu đó.
META_CODE_WEIGHT = 3.0
# Đoạn chỉ vào danh sách "theo nghĩa" khi cosine ≥ cosine cao nhất − ngần này (bỏ đoạn xa nghĩa).
MEANING_MARGIN = 0.15
# Câu hỏi có mã model (chữ + số) khớp tên ≤ ngần này tài liệu → chỉ tìm trong các tài liệu đó.
AUTO_DOC_MAX = 5

# Chữ hỏi thường gặp, không mang nội dung (đã bỏ dấu).
STOPWORDS = frozenset('''
la gi nao cach lam the sao nhu co khong cua va cho toi minh voi de o trong khi thi neu duoc
phai can muon hay hoi xin giup biet huong dan nhieu nay kia
nhung cac roi da se dang vi nen cung rat qua hon theo bang ai
a an and are as at be by for from how i in is it of on or the to what when where which who why with
can do does my me please
'''.split())

_TOKEN_RE = re.compile(r'[0-9a-z]+(?:[-.][0-9a-z]+)*')
_lock = threading.Lock()
_STATE = {'signature': None, 'index': None}


class EmbedError(Exception):
    def __init__(self, message, kind='other', retry_after=None):
        super().__init__(message)
        self.kind = kind
        self.retry_after = retry_after


# ---------- Chữ ----------

def query_tokens(text):
    tokens = []
    for token in _TOKEN_RE.findall(fold_text(text)):
        if token in STOPWORDS:
            continue
        if len(token) < 2 and not token.isdigit():
            continue
        tokens.append(token)
        if '-' in token or '.' in token:
            tokens.extend(part for part in re.split(r'[-.]', token) if len(part) >= 2)
    return list(dict.fromkeys(tokens))


def text_tokens(text):
    out = []
    for token in _TOKEN_RE.findall(text or ''):
        out.append(token)
        if '-' in token or '.' in token:
            out.extend(part for part in re.split(r'[-.]', token) if part)
    return out


# ---------- Vector ----------

def _np():
    try:
        import numpy
        return numpy
    except ImportError:  # pragma: no cover - numpy có sẵn trong image
        return None


def normalize(values):
    norm = math.sqrt(sum(v * v for v in values)) or 1.0
    return [v / norm for v in values]


def pack(values):
    import array

    return array.array('f', values).tobytes()


def unpack(blob):
    import array

    data = array.array('f')
    data.frombytes(bytes(blob))
    return data


# ---------- Gọi Gemini ----------

def _key():
    from app.services import gemini_translate as gt

    try:
        return gt.api_key(gt.get_settings())
    except Exception:
        return ''


def _post(url, key, payload, timeout):
    from app.services import gemini_translate as gt

    data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    request = urllib.request.Request(url, data=data, method='POST')
    request.add_header('x-goog-api-key', key)
    request.add_header('Content-Type', 'application/json; charset=utf-8')
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        error = gt._error_from_http(exc)
        raise EmbedError(str(error), kind=error.kind, retry_after=error.retry_after) from None
    except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as exc:
        raise EmbedError(f'Không kết nối được Gemini: {exc.__class__.__name__}', kind='network') from None
    except ValueError:
        raise EmbedError('Gemini trả về dữ liệu không đọc được.') from None


def embedding_model(key):
    """Model embedding key dùng được (cache 6 giờ)."""
    from app.services import gemini_translate as gt

    cache_key = f'resource_embed:model:{hash(key) & 0xffffffff:x}'
    try:
        cached = cache.get(cache_key)
    except Exception:
        cached = None
    if cached:
        return cached
    names = []
    try:
        body = gt._request('GET', f'{gt.API_ROOT}/models?pageSize=1000', key)
        for item in body.get('models') or []:
            methods = item.get('supportedGenerationMethods') or []
            if 'embedContent' in methods or 'batchEmbedContents' in methods:
                names.append(str(item.get('name') or '').replace('models/', '', 1))
    except Exception as exc:
        logger.info('resource embed: không lấy được danh sách model (%s)', exc)
        return FALLBACK_MODEL
    model = next((name for name in PREFERRED_MODELS if name in names), '')
    if not model:
        model = next((name for name in names if 'embedding' in name), FALLBACK_MODEL)
    try:
        cache.set(cache_key, model, MODELS_CACHE_SECONDS)
    except Exception:
        pass
    return model


def embed_texts(key, model, texts, task_type, titles=None, timeout=EMBED_TIMEOUT):
    from app.services import gemini_translate as gt

    requests = []
    for index, text in enumerate(texts):
        item = {
            'model': f'models/{model}',
            'content': {'parts': [{'text': text[:EMBED_TEXT_CHARS]}]},
            'taskType': task_type,
            'outputDimensionality': DIM,
        }
        if titles and titles[index] and task_type == 'RETRIEVAL_DOCUMENT':
            item['title'] = titles[index][:200]
        requests.append(item)
    body = _post(f'{gt.API_ROOT}/models/{model}:batchEmbedContents', key, {'requests': requests}, timeout)
    vectors = [list((item or {}).get('values') or []) for item in body.get('embeddings') or []]
    if len(vectors) != len(texts) or any(not vector for vector in vectors):
        raise EmbedError('Gemini trả về thiếu vector.')
    return [normalize(vector) for vector in vectors]


def _used_key():
    from app.services import gemini_models as gm

    return USED_KEY.format(day=gm.quota_day())


def used_today():
    try:
        return int(cache.get(_used_key()) or 0)
    except Exception:
        return 0


def _count_used(n):
    key = _used_key()
    try:
        if not cache.add(key, n, 2 * 24 * 60 * 60):
            cache.incr(key, n)
    except Exception:
        pass


def paused():
    try:
        until = cache.get(PAUSE_KEY)
    except Exception:
        return False
    return bool(until and until > time.time())


def _pause_for_day():
    from app.services import gemini_models as gm

    try:
        cache.set(PAUSE_KEY, time.time() + gm.seconds_until_reset(), int(gm.seconds_until_reset()) + 60)
    except Exception:
        pass


# ---------- Tính vector cho đoạn ----------

def _pending_qs(model):
    from app.models import ResourceDocChunk, ResourceDocIndex
    from app.services.resource_index import INDEXED_CATEGORIES

    return (
        ResourceDocChunk.objects.filter(
            category__in=INDEXED_CATEGORIES,
            resource_file__doc_index__status=ResourceDocIndex.STATUS_READY,
        )
        .filter(Q(embedding__isnull=True) | ~Q(embed_model=model))
    )


def embed_pending(deadline, char_budget=EMBED_CHARS_PER_RUN):
    """Tính vector cho đoạn chưa có (tài liệu đã đọc xong). Trả {'embedded', 'pending', 'stopped'?}."""
    from app.models import ResourceDocChunk

    key = _key()
    if not key:
        return {'embedded': 0, 'stopped': 'no_key'}
    if paused():
        return {'embedded': 0, 'stopped': 'quota_day'}
    model = embedding_model(key)
    done = 0
    used = 0
    stopped = ''
    while time.monotonic() < deadline and used < char_budget:
        left = EMBED_DAILY_BUDGET - used_today()
        if left <= 0:
            stopped = 'daily_budget'
            break
        rows = list(
            _pending_qs(model).select_related('resource_file')
            .only('id', 'text', 'resource_file__name').order_by('id')[:min(EMBED_BATCH, left)]
        )
        if not rows:
            break
        batch = []
        size = 0
        for row in rows:
            length = min(len(row.text), EMBED_TEXT_CHARS)
            # Luôn tính ít nhất một đoạn mỗi vòng (đoạn dài hơn cả ngân sách vẫn đi qua được).
            if (batch or used) and used + size + length > char_budget:
                break
            batch.append(row)
            size += length
        if not batch:
            break
        try:
            vectors = embed_texts(
                key, model, [row.text for row in batch], 'RETRIEVAL_DOCUMENT',
                titles=[row.resource_file.name for row in batch],
            )
        except EmbedError as exc:
            stopped = exc.kind
            if exc.kind == 'quota_day':
                _pause_for_day()
            elif exc.kind not in ('quota', 'network'):
                logger.warning('resource embed failed: %s', exc)
            break
        _count_used(len(batch))
        for row, vector in zip(batch, vectors):
            row.embedding = pack(vector)
            row.embed_model = model
        ResourceDocChunk.objects.bulk_update(batch, ['embedding', 'embed_model'])
        done += len(batch)
        used += size
    result = {'embedded': done, 'pending': _pending_qs(model).count(), 'model': model}
    if stopped:
        result['stopped'] = stopped
    return result


def embed_status():
    """Số đoạn đã / chưa có vector (cho trang Tài nguyên)."""
    from app.models import ResourceDocChunk
    from app.services.resource_index import INDEXED_CATEGORIES

    qs = ResourceDocChunk.objects.filter(category__in=INDEXED_CATEGORIES)
    total = qs.count()
    done = qs.filter(embedding__isnull=False).count()
    return {
        'chunks': total, 'embedded': done, 'paused': paused(),
        'used_today': used_today(), 'daily_budget': EMBED_DAILY_BUDGET,
    }


def query_vector(text):
    """Vector câu hỏi (None khi không có key / lỗi / hết lượt — tìm theo từ khóa)."""
    folded = fold_text(text)[:500]
    if not folded:
        return None
    key = _key()
    if not key or paused():
        return None
    model = embedding_model(key)
    cache_key = f'resource_embed:q:{model}:{abs(hash(folded)):x}'
    try:
        cached = cache.get(cache_key)
    except Exception:
        cached = None
    if cached and cached.get('q') == folded:
        return model, cached['v']
    try:
        vector = embed_texts(key, model, [text[:EMBED_TEXT_CHARS]], 'RETRIEVAL_QUERY', timeout=QUERY_TIMEOUT)[0]
        _count_used(1)
    except EmbedError as exc:
        if exc.kind == 'quota_day':
            _pause_for_day()
        logger.info('resource query embed failed: %s', exc)
        return None
    try:
        cache.set(cache_key, {'q': folded, 'v': vector}, QUERY_CACHE_SECONDS)
    except Exception:
        pass
    return model, vector


# ---------- Chỉ mục trong tiến trình ----------

def _signature():
    from app.models import ResourceDocChunk
    from app.services.resource_index import INDEXED_CATEGORIES

    qs = ResourceDocChunk.objects.filter(category__in=INDEXED_CATEGORIES)
    agg = qs.aggregate(n=Count('id'), last=Max('id'), vec=Count('embedding'))
    return (agg['n'], agg['last'], agg['vec'])


class _Index:
    def __init__(self, rows):
        np = _np()
        self.rows = []
        self.position = {}
        self.tf = []
        self.meta_tf = []
        df = Counter()
        lengths = []
        vectors = []
        self.vector_rows = []
        self.vector_models = []
        for row in rows:
            tokens = text_tokens(row['folded'])
            counts = Counter(tokens)
            title = os.path.splitext(row['file_name'] or '')[0].replace('_', ' ')
            meta = Counter(text_tokens(fold_text(' '.join(
                filter(None, [title, row['brand'], row['system'], row['section']]),
            ))))
            self.position[(row['resource_file_id'], row['seq'])] = len(self.rows)
            self.rows.append(row)
            self.tf.append(counts)
            self.meta_tf.append(meta)
            lengths.append(len(tokens) or 1)
            df.update(set(counts) | set(meta))
            if row['embedding']:
                vector = unpack(row['embedding'])
                if len(vector) == DIM:
                    vectors.append(vector)
                    self.vector_rows.append(len(self.rows) - 1)
                    self.vector_models.append(row['embed_model'])
            row['embedding'] = None
        self.df = df
        self.n = len(self.rows)
        self.avg_len = (sum(lengths) / len(lengths)) if lengths else 1.0
        self.lengths = lengths
        if np is not None and vectors:
            self.matrix = np.array([list(v) for v in vectors], dtype=np.float32)
        else:
            self.matrix = [list(v) for v in vectors]

    def keyword_scores(self, tokens, allowed):
        """{i: (điểm BM25, độ phủ)} — độ phủ = phần idf của các từ hỏi có trong đoạn / tên tài liệu (0–1)."""
        scores = {}
        if not tokens:
            return scores
        idf = {
            token: math.log(1 + (self.n - self.df.get(token, 0) + 0.5) / (self.df.get(token, 0) + 0.5))
            for token in tokens
        }
        total_idf = sum(idf.values()) or 1.0
        for i in allowed:
            counts = self.tf[i]
            meta = self.meta_tf[i]
            score = 0.0
            covered = 0.0
            norm = BM25_K1 * (1 - BM25_B + BM25_B * self.lengths[i] / self.avg_len)
            for token in tokens:
                freq = counts.get(token, 0)
                if freq:
                    score += idf[token] * freq * (BM25_K1 + 1) / (freq + norm)
                if meta.get(token):
                    weight = META_CODE_WEIGHT if any(ch.isdigit() for ch in token) else META_WEIGHT
                    score += idf[token] * weight
                if freq or meta.get(token):
                    covered += idf[token]
            if score > 0:
                scores[i] = (score, covered / total_idf)
        return scores

    def vector_scores(self, vector, model, allowed):
        np = _np()
        if not len(self.vector_rows):
            return {}
        if np is not None and not isinstance(self.matrix, list):
            sims = self.matrix @ np.array(vector, dtype=np.float32)
            sims = sims.tolist()
        else:
            sims = [sum(a * b for a, b in zip(row, vector)) for row in self.matrix]
        out = {}
        for pos, i in enumerate(self.vector_rows):
            if i in allowed and self.vector_models[pos] == model:
                out[i] = sims[pos]
        if out:
            floor = max(out.values()) - MEANING_MARGIN
            out = {i: sim for i, sim in out.items() if sim >= floor}
        return out


def _load_index():
    from app.models import ResourceDocChunk
    from app.services.resource_index import INDEXED_CATEGORIES

    signature = _signature()
    with _lock:
        if _STATE['signature'] == signature and _STATE['index'] is not None:
            return _STATE['index']
    rows = list(
        ResourceDocChunk.objects.filter(category__in=INDEXED_CATEGORIES)
        .order_by('resource_file_id', 'seq')
        .values(
            'id', 'resource_file_id', 'seq', 'category', 'page', 'section', 'text', 'folded', 'embedding', 'embed_model',
            file_name=F('resource_file__name'),
            brand=F('resource_file__brand__name'),
            system=F('resource_file__system_type__name'),
            system_id=F('resource_file__system_type_id'),
        )
    )
    index = _Index(rows)
    with _lock:
        _STATE['signature'] = signature
        _STATE['index'] = index
    return index


def clear_cache():
    with _lock:
        _STATE['signature'] = None
        _STATE['index'] = None


# ---------- Tìm ----------

def _rank(scores):
    ordered = sorted(scores.items(), key=lambda kv: -kv[1])[:CANDIDATES]
    return {i: pos for pos, (i, _score) in enumerate(ordered)}


def fuse(keyword, meaning):
    """RRF: từ khóa nhân độ phủ (đoạn chỉ trùng một từ chung chung không lấn đoạn đúng nghĩa)."""
    keyword_rank = _rank({i: score for i, (score, _cover) in keyword.items()})
    meaning_rank = _rank(meaning)
    fused = {}
    for i, pos in keyword_rank.items():
        fused[i] = keyword[i][1] / (RRF_K + pos + 1)
    for i, pos in meaning_rank.items():
        fused[i] = fused.get(i, 0.0) + 1.0 / (RRF_K + pos + 1)
    return fused, keyword_rank, meaning_rank


def search(query, categories, *, system='', brand='', document='', limit=DEFAULT_LIMIT, use_vectors=True):
    """[{chunk, score, by}] các đoạn liên quan nhất; `by` = 'keyword' / 'meaning' / 'both'. Kèm `info` về cách tìm."""
    from app.services.assistant.text import name_matches

    categories = [c for c in categories if c]
    info = {'semantic': False, 'keyword_tokens': query_tokens(query), 'vectors': 0}
    if not categories:
        return [], info
    index = _load_index()
    allowed = set()
    for i, row in enumerate(index.rows):
        if row['category'] not in categories:
            continue
        if system and not name_matches(system, row['system'] or ''):
            continue
        if brand and not name_matches(brand, row['brand'] or ''):
            continue
        if document and not name_matches(document, row['file_name'] or ''):
            continue
        allowed.add(i)
    info['candidates'] = len(allowed)
    if not allowed:
        return [], info
    codes = [t for t in info['keyword_tokens'] if len(t) >= 3 and any(ch.isdigit() for ch in t)
             and any(ch.isalpha() for ch in t)]
    if codes and not document:
        files = {index.rows[i]['resource_file_id'] for i in allowed if any(index.meta_tf[i].get(t) for t in codes)}
        if 1 <= len(files) <= AUTO_DOC_MAX:
            allowed = {i for i in allowed if index.rows[i]['resource_file_id'] in files}
            info['auto_documents'] = len(files)
    keyword = index.keyword_scores(info['keyword_tokens'], allowed)
    meaning = {}
    if use_vectors and index.vector_rows:
        found = query_vector(query)
        if found:
            model, vector = found
            meaning = index.vector_scores(vector, model, allowed)
            info['semantic'] = bool(meaning)
            info['vectors'] = len(meaning)
    fused, keyword_rank, meaning_rank = fuse(keyword, meaning)
    ordered = sorted(fused.items(), key=lambda kv: -kv[1])
    results = []
    per_file = Counter()
    # Đã khoanh một / vài tài liệu (tên tài liệu, mã model) → lấy nhiều đoạn của tài liệu đó.
    file_cap = limit if (document or info.get('auto_documents')) else PER_FILE
    for i, score in ordered:
        row = index.rows[i]
        if per_file[row['resource_file_id']] >= file_cap:
            continue
        per_file[row['resource_file_id']] += 1
        by = 'both' if (i in keyword_rank and i in meaning_rank) else ('keyword' if i in keyword_rank else 'meaning')
        results.append({'chunk': row, 'score': round(score, 5), 'by': by})
        if len(results) >= limit:
            break
    return results, info


def next_chunks(chunk, count=1):
    """Đoạn liền sau của cùng tài liệu (quy trình thường kéo sang trang sau). Gọi sau `search` (cùng chỉ mục)."""
    index = _STATE['index']
    if index is None:
        return []
    out = []
    seq = chunk['seq']
    for _step in range(count):
        seq += 1
        pos = index.position.get((chunk['resource_file_id'], seq))
        if pos is None:
            break
        out.append(index.rows[pos])
    return out
