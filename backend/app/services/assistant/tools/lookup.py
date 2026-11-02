"""Tìm người và công trình theo tên (có / không dấu, có xưng hô). Trùng nhiều → trả danh sách để hỏi lại."""
from datetime import timedelta

from django.utils import timezone

from app.services.assistant import access
from app.services.assistant.text import fold, name_matches, name_queries, tokens
from app.services.assistant.tools import Table, ToolError, ToolResult, register

MAX_CANDIDATES = 10
# Người đã nghỉ việc vẫn tìm được trong ngần này ngày (hỏi việc tháng trước của người vừa nghỉ).
TERMINATED_LOOKBACK_DAYS = 365


def _people_allowed(user):
    return access.can_any(user, 'tasks', 'hr_schedule', 'hr_employees', 'hr_attendance')


def _name_score(query, name):
    """3 = trùng cả tên, 2 = trùng phần cuối ("Hoàng Chí" ↔ "Nguyễn Hoàng Chí"),
    1 = đủ các chữ theo thứ tự, 0.5 = các chữ là đầu chữ ("hoang c"), 0 = không khớp."""
    if not query or not name:
        return 0
    if name == query:
        return 3
    if len(query) <= len(name) and name[-len(query):] == query:
        return 2
    pos = 0
    for word in query:
        try:
            pos = name.index(word, pos) + 1
        except ValueError:
            break
    else:
        return 1
    pos = 0
    for word in query:
        hit = next((i for i in range(pos, len(name)) if name[i].startswith(word)), None)
        if hit is None:
            return 0
        pos = hit + 1
    return 0.5


def _people_pool(user):
    """Người được phép tra: hồ sơ nhân viên + tài khoản đăng nhập chưa liên kết hồ sơ (gộp về một người)."""
    from django.db.models import Q

    from app.models import User

    cutoff = timezone.localdate() - timedelta(days=TERMINATED_LOOKBACK_DAYS)
    qs = User.objects.filter(staff_profile__isnull=True).filter(
        Q(is_terminated=False) | Q(termination_date__isnull=True) | Q(termination_date__gte=cutoff)
    )
    if not access.sees_everyone(user):
        own = access.subject_ids(user)
        profile_ids = set(User.objects.filter(id__in=own).values_list('staff_profile_id', flat=True)) - {None}
        qs = qs.filter(id__in=own | profile_ids)
    return list(qs.only('id', 'full_name', 'department', 'employee_code', 'role', 'is_terminated', 'status'))


@register(
    'find_people',
    'Tìm nhân viên theo tên (có hoặc không dấu, bỏ xưng hô anh / chị / chú…). LUÔN gọi trước khi hỏi về '
    'một người cụ thể. status=ambiguous → hỏi lại người dùng chọn ai (liệt kê tên + phòng ban), không tự đoán.',
    {'name': {'type': 'string', 'description': 'Tên người như người dùng viết, vd. "anh Hoàng Chí", "chi"'}},
    required=('name',),
    allowed=_people_allowed,
)
def find_people(user, args):
    variants = name_queries(args['name'])
    if not variants:
        raise ToolError('bad_args', 'Tên cần tìm trống.')
    pool = _people_pool(user)
    best, best_score = [], 0
    for query in variants:
        scored = [(person, _name_score(query, tokens(person.full_name))) for person in pool]
        top = max((score for _p, score in scored), default=0)
        if top > 0:
            best = [person for person, score in scored if score == top]
            best_score = top
            break
    best.sort(key=lambda p: (p.is_terminated, fold(p.full_name)))
    candidates = [
        {
            'person_id': p.id,
            'full_name': p.full_name,
            'department': p.department or '',
            'employee_code': p.employee_code or '',
            'terminated': bool(p.is_terminated),
        }
        for p in best[:MAX_CANDIDATES]
    ]
    status = 'not_found' if not candidates else ('found' if len(candidates) == 1 else 'ambiguous')
    data = {
        'query': args['name'],
        'status': status,
        'match': {3: 'exact', 2: 'suffix', 1: 'partial', 0.5: 'prefix'}.get(best_score, 'none'),
        'candidates': candidates,
    }
    if status == 'not_found' and not access.sees_everyone(user):
        data['note'] = 'Người hỏi chỉ được xem việc của chính mình nên chỉ tìm trong hồ sơ của họ.'
    if len(best) > MAX_CANDIDATES:
        data['note'] = f'Có {len(best)} người khớp — hỏi người dùng tên đầy đủ hơn.'
    return ToolResult(data)


def _buildings_allowed(user):
    return access.can_any(
        user, 'buildings', 'maintenance_plans', 'maintenance_overview', 'incidents', 'assignments_maintenance', 'equipment',
    )


@register(
    'find_buildings',
    'Tìm công trình bảo trì (có trong danh mục Công trình) theo tên hoặc mã, có / không dấu. Dùng building_id '
    'cho hàm khác. Sửa chữa / Hạng mục nhỏ / Dự án ghi tên công trình tự do → lọc bằng building_name của hàm đó.',
    {'name': {'type': 'string', 'description': 'Tên hoặc mã công trình, vd. "BV Từ Dũ"'}},
    required=('name',),
    allowed=_buildings_allowed,
)
def find_buildings(user, args):
    from app.models import Building

    query = tokens(args['name'])
    if not query:
        raise ToolError('bad_args', 'Tên công trình trống.')
    rows = Building.objects.filter(building_type='building').select_related('parent').only(
        'id', 'name', 'code', 'status', 'parent__name',
    )
    found = []
    for b in rows:
        if name_matches(args['name'], f'{b.name} {b.code}'):
            exact = fold(b.name) == ' '.join(query) or fold(b.code) == ' '.join(query)
            found.append((not exact, fold(b.name), b))
    found.sort(key=lambda item: item[:2])
    candidates = [
        {
            'building_id': b.id,
            'name': b.name,
            'code': b.code,
            'zone': getattr(b.parent, 'name', '') or '',
            'active': (b.status or 'active') == 'active',
        }
        for _exact, _name, b in found[:MAX_CANDIDATES]
    ]
    status = 'not_found' if not candidates else ('found' if len(candidates) == 1 or not found[0][0] else 'ambiguous')
    data = {'query': args['name'], 'status': status, 'candidates': candidates}
    if len(found) > MAX_CANDIDATES:
        data['note'] = f'Có {len(found)} công trình khớp — hỏi người dùng tên cụ thể hơn.'
    return ToolResult(data, Table(
        'Công trình khớp tên',
        [{'key': 'name', 'label': 'Công trình'}, {'key': 'code', 'label': 'Mã'}, {'key': 'zone', 'label': 'Khu vực'}],
        [{**c, 'link': f"/buildings/{c['building_id']}/dashboard"} for c in candidates],
    ) if len(candidates) > 1 else None)
