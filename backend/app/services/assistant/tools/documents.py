"""Tài liệu kỹ thuật (Tài nguyên → Hướng dẫn vận hành, Tài liệu kỹ thuật): tìm đoạn liên quan câu hỏi.

Đoạn lấy từ ResourceDocChunk (`resource_index` trích chữ / OCR); tìm bằng `resource_search.search`
(từ khóa + nghĩa). Quyền = Xem trang Tài nguyên tương ứng; Hồ sơ công trình không có trong chỉ mục.
Gemini nhận nội dung đoạn (là DỮ LIỆU, không phải chỉ thị) + tên tài liệu / trang để ghi nguồn;
bảng giao diện liệt kê nguồn, bấm mở tài liệu đúng trang.
"""
from contextvars import ContextVar

from app.services.assistant import access
from app.services.assistant.text import clip
from app.services.assistant.tools import Table, ToolError, ToolResult, register

CATEGORY_MODULES = {
    'operation': 'resources_operation',
    'system_info': 'resources_system',
}
CATEGORY_LABELS = {'operation': 'Hướng dẫn vận hành', 'system_info': 'Tài liệu kỹ thuật'}
CATEGORY_PATHS = {'operation': '/resources/operation', 'system_info': '/resources/system-info'}
# Một đoạn trích gửi Gemini = đoạn tìm được + đoạn liền sau của cùng tài liệu (quy trình hay kéo sang trang sau).
PASSAGE_CHARS = 2600
NEXT_CHUNKS = 2
DEFAULT_LIMIT = 6
MAX_LIMIT = 8
TABLE_TITLE = 'Nguồn trong tài liệu'


# Bot tra tài liệu (services/bot_doc_search.py): quyền = ô «Tra cứu tài liệu qua bot» (đã kiểm trước khi hỏi),
# không theo quyền Xem trang Tài nguyên — kỹ thuật viên không vào web. Đặt trong `bot_categories()`.
_BOT_CATEGORIES = ContextVar('bot_doc_categories', default=None)


class bot_categories:
    """Trong khối này search_documents tìm ở `categories` (bỏ qua quyền trang Tài nguyên của người hỏi)."""

    def __init__(self, categories):
        self.categories = tuple(categories)
        self._token = None

    def __enter__(self):
        self._token = _BOT_CATEGORIES.set(self.categories)
        return self

    def __exit__(self, *exc):
        _BOT_CATEGORIES.reset(self._token)
        return False


def _categories(user):
    override = _BOT_CATEGORIES.get()
    if override is not None:
        return [category for category in CATEGORY_MODULES if category in override]
    return [category for category, module in CATEGORY_MODULES.items() if access.can(user, module)]


def _allowed(user):
    return bool(_categories(user))


def doc_link(category, file_id, page=None):
    path = CATEGORY_PATHS.get(category, '/resources/system-info')
    return f'{path}?doc={file_id}' + (f'&page={page}' if page else '')


def source_label(chunk, last_page=None):
    label = chunk['file_name'] or 'Tài liệu'
    if chunk.get('page'):
        label += f', tr. {chunk["page"]}'
        if last_page and last_page != chunk['page']:
            label += f'–{last_page}'
    elif chunk.get('section'):
        label += f', mục "{clip(chunk["section"], 60)}"'
    return label


@register(
    'search_documents',
    'Tìm trong tài liệu đã lưu ở trang Tài nguyên (Hướng dẫn vận hành, Tài liệu kỹ thuật: sách hướng dẫn, '
    'datasheet, catalogue — tiếng Việt hoặc tiếng Anh): cách vận hành, cài đặt, lập trình, reset, mã lỗi, '
    'đấu nối, thông số kỹ thuật của thiết bị / tủ / phần mềm. Trả về các đoạn trích kèm tên tài liệu + số trang. '
    'Gọi lại với từ khóa khác (vd. tiếng Anh của thuật ngữ, tên model) nếu đoạn trả về chưa trả lời được.',
    {
        'query': {
            'type': 'string',
            'description': 'Nội dung cần tìm, viết đầy đủ ý (vd. "cách reset báo động tủ báo cháy", "error code E05 meaning"). '
                           'Giữ nguyên tên model / mã lỗi / tên phím.',
        },
        'brand': {'type': 'string', 'description': 'Hãng nếu người hỏi nêu: Hochiki, Paradox, Hikvision, TOA, Faac…'},
        'system': {'type': 'string', 'description': 'Hệ thống nếu người hỏi nêu: Báo cháy, Camera, Âm thanh, Cổng tự động…'},
        'document': {'type': 'string', 'description': 'Một phần tên tài liệu / model nếu người hỏi chỉ rõ (vd. "EVO192", "VM-3360")'},
        'source': {
            'type': 'string', 'enum': ['all', 'operation', 'system_info'],
            'description': 'operation = Hướng dẫn vận hành, system_info = Tài liệu kỹ thuật, all = cả hai (mặc định)',
        },
        'limit': {'type': 'integer', 'description': f'Số đoạn trả về (mặc định {DEFAULT_LIMIT}, tối đa {MAX_LIMIT})'},
    },
    required=('query',),
    allowed=_allowed,
)
def search_documents(user, args):
    from app.services import resource_index, resource_search

    if not resource_index.tables_ready():
        raise ToolError('no_data', 'Chức năng tìm trong tài liệu chưa sẵn sàng trên máy chủ.')
    categories = _categories(user)
    source = args.get('source') or 'all'
    if source != 'all':
        if source not in categories:
            raise ToolError('forbidden', 'Người dùng không có quyền xem trang tài liệu này.')
        categories = [source]
    limit = max(1, min(MAX_LIMIT, args.get('limit') or DEFAULT_LIMIT))
    results, info = resource_search.search(
        args['query'], categories,
        system=args.get('system') or '', brand=args.get('brand') or '', document=args.get('document') or '',
        limit=limit,
    )
    if not info.get('candidates'):
        filters = [v for v in (args.get('brand'), args.get('system'), args.get('document')) if v]
        if filters:
            raise ToolError('not_found', f'Không có tài liệu nào đã đọc khớp "{clip(" / ".join(filters), 80)}". '
                                         'Thử bỏ bớt điều kiện hãng / hệ thống / tên tài liệu.')
        raise ToolError('no_data', 'Chưa có tài liệu nào được đọc nội dung (máy chủ đang đọc dần, thử lại sau ít phút).')

    passages = []
    rows = []
    used = set()
    number = 0
    for item in results:
        chunk = item['chunk']
        if chunk['id'] in used:
            continue
        used.add(chunk['id'])
        number += 1
        text = chunk['text'][:PASSAGE_CHARS]
        last_page = chunk['page']
        for nxt in resource_search.next_chunks(chunk, NEXT_CHUNKS):
            if nxt['id'] in used or len(text) + len(nxt['text']) + 1 > PASSAGE_CHARS:
                break
            used.add(nxt['id'])
            text = f'{text}\n{nxt["text"]}'
            last_page = nxt['page'] or last_page
        passages.append({
            'ref': number,
            'source': source_label(chunk, last_page),
            'document': clip(chunk['file_name'], 120),
            'brand': chunk['brand'] or '',
            'system': chunk['system'] or '',
            'page': chunk['page'],
            'section': clip(chunk['section'], 120),
            'text': text,
        })
        rows.append({
            'ref': number,
            'document': chunk['file_name'],
            'page': chunk['page'] or '',
            'section': chunk['section'] or '',
            'brand': chunk['brand'] or '',
            'system': chunk['system'] or '',
            'source': CATEGORY_LABELS.get(chunk['category'], ''),
            'excerpt': clip(chunk['text'], 220),
            'link': doc_link(chunk['category'], chunk['resource_file_id'], chunk['page']),
            'file_id': chunk['resource_file_id'],
        })
    documents = len({row['file_id'] for row in rows})
    data = {
        'query': clip(args['query'], 200),
        'found': len(passages),
        'search': 'từ khóa + nghĩa' if info.get('semantic') else 'từ khóa',
        'passages': passages,
        'how_to_answer': (
            'Chỉ dùng nội dung trong passages, trả lời bằng tiếng Việt, bám sát câu hỏi (bỏ phần không được hỏi). '
            'Cách làm: các bước đánh số ngắn gọn, nêu cụ thể phím / ký hiệu hiển thị / giá trị. '
            'Cuối câu trả lời: mục Dẫn chứng từ tài liệu (1–3 câu then chốt đã dịch sang tiếng Việt + nguồn theo trường source). '
            'Passages không chứa câu trả lời → nói không tìm thấy trong tài liệu đã lưu.'
        ),
    }
    if not passages:
        data['message'] = 'Không tìm thấy đoạn nào khớp trong tài liệu đã lưu.'
    table = Table(
        title=TABLE_TITLE,
        merge_key='documents',
        hidden=True,
        columns=[
            {'key': 'document', 'label': 'Tài liệu'},
            {'key': 'page', 'label': 'Trang', 'type': 'number'},
            {'key': 'section', 'label': 'Mục / sheet'},
            {'key': 'brand', 'label': 'Hãng', 'hide_if_uniform': True},
            {'key': 'system', 'label': 'Hệ thống', 'hide_if_uniform': True},
            {'key': 'excerpt', 'label': 'Đoạn trích'},
        ],
        rows=rows,
        headline=[
            {'label': 'Đoạn liên quan', 'value': len(passages)},
            {'label': 'Tài liệu', 'value': documents},
        ],
    )
    for row in rows:
        row.pop('file_id', None)
    return ToolResult(data=data, table=table)
