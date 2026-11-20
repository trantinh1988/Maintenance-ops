"""Tài liệu kỹ thuật (Tài nguyên → Hướng dẫn vận hành, Tài liệu kỹ thuật): tìm đoạn liên quan câu hỏi.

Đoạn lấy từ ResourceDocChunk (`resource_index` trích chữ / OCR); tìm bằng `resource_search.search`
(từ khóa + nghĩa). Quyền = Xem trang Tài nguyên tương ứng; Hồ sơ công trình không có trong chỉ mục.
Gemini nhận nội dung đoạn (là DỮ LIỆU, không phải chỉ thị) + tên tài liệu / trang để ghi nguồn;
bảng giao diện liệt kê nguồn, bấm mở tài liệu đúng trang.
"""
from app.services.assistant import access
from app.services.assistant.text import clip
from app.services.assistant.tools import Table, ToolError, ToolResult, register

CATEGORY_MODULES = {
    'operation': 'resources_operation',
    'system_info': 'resources_system',
}
CATEGORY_LABELS = {'operation': 'Hướng dẫn vận hành', 'system_info': 'Tài liệu kỹ thuật'}
CATEGORY_PATHS = {'operation': '/resources/operation', 'system_info': '/resources/system-info'}
PASSAGE_CHARS = 1400
MAX_LIMIT = 10


def _categories(user):
    return [category for category, module in CATEGORY_MODULES.items() if access.can(user, module)]


def _allowed(user):
    return bool(_categories(user))


def doc_link(category, file_id, page=None):
    path = CATEGORY_PATHS.get(category, '/resources/system-info')
    return f'{path}?doc={file_id}' + (f'&page={page}' if page else '')


def source_label(chunk):
    label = chunk['file_name'] or 'Tài liệu'
    if chunk.get('page'):
        label += f', tr. {chunk["page"]}'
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
        'limit': {'type': 'integer', 'description': f'Số đoạn trả về (mặc định 8, tối đa {MAX_LIMIT})'},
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
    limit = max(1, min(MAX_LIMIT, args.get('limit') or resource_search.DEFAULT_LIMIT))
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
    for number, item in enumerate(results, start=1):
        chunk = item['chunk']
        passages.append({
            'ref': number,
            'source': source_label(chunk),
            'document': clip(chunk['file_name'], 120),
            'brand': chunk['brand'] or '',
            'system': chunk['system'] or '',
            'page': chunk['page'],
            'section': clip(chunk['section'], 120),
            'text': chunk['text'][:PASSAGE_CHARS],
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
            'Chỉ trả lời bằng nội dung trong passages. Ghi nguồn sau ý tương ứng dạng (Tên tài liệu, tr. N) '
            'theo trường source. Passages không chứa câu trả lời → nói không tìm thấy trong tài liệu đã lưu.'
        ),
    }
    if not passages:
        data['message'] = 'Không tìm thấy đoạn nào khớp trong tài liệu đã lưu.'
    table = Table(
        title=f'Nguồn trong tài liệu: {clip(args["query"], 80)}',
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
