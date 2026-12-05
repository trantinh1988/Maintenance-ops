"""Sự kiện & Thiệp mời — một nguồn luật cho trang quản trị (`invite_event_views.py`) và thiệp công khai.

Thiệp công khai
- Link chung: `<INVITE_PUBLIC_BASE_URL>/<slug>` (QR poster) — xem được, không RSVP.
- Link riêng: `<INVITE_PUBLIC_BASE_URL>/<code>` — chào theo tên, RSVP, QR check-in.
- Sự kiện tắt (`is_active=False`) hoặc mã sai = 404 (không phân biệt hai trường hợp).
- Trạng thái theo thời gian: trước `valid_from` = upcoming (chỉ tiêu đề + giờ mở), sau `valid_to` = ended
  (trang cảm ơn), còn lại = open. Admin xem thử mọi trạng thái bằng `preview_token` (ký bằng SECRET_KEY, 2 giờ).
- Payload công khai chỉ chứa dữ liệu của chính sự kiện / chính khách đó; không bao giờ trả danh sách khách.

Nội dung (`InviteEvent.content`) chỉ nhận các khóa trong `CONTENT_SPEC`; chuỗi cắt theo giới hạn,
danh sách giới hạn số dòng — `clean_content`. Trang thiệp dựng HTML bằng textContent (không chèn HTML).
"""
import re
import secrets

from django.conf import settings
from django.core import signing
from django.db.models import Count, Q, Sum
from django.utils import timezone

CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
CODE_LENGTH = 10
SLUG_RE = re.compile(r'^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$')
PREVIEW_SALT = 'invite-preview'
PREVIEW_MAX_AGE = 2 * 3600

LAYOUT_PALETTES = {
    # Tất niên
    'led': ['amber', 'tet', 'ice', 'warm'],
    'boarding': ['midnight', 'plum', 'silver'],
    'fireworks': ['night', 'royal', 'crimson'],
    'flipclock': ['classic', 'green', 'orange'],
    'redcarpet': ['ruby', 'champagne', 'emerald'],
    'goldfoil': ['noir', 'navy', 'emerald'],
    'champagne': ['blush', 'midnight', 'ivory'],
    'clock': ['classic', 'sapphire', 'wine'],
    'lantern': ['tet', 'night', 'ivory'],
    'skyline': ['night', 'dusk', 'teal'],
    # Team building
    'pass': ['teal', 'navy', 'carbon'],
    'treasure': ['parchment', 'sea', 'night'],
    'passport': ['green', 'navy', 'maroon'],
    'game': ['arcade', 'retro', 'neon'],
    'postcard': ['beach', 'sunset', 'tropical'],
    'radar': ['green', 'amber', 'blue'],
    'mountain': ['dawn', 'forest', 'snow'],
    'camping': ['forest', 'blue', 'dusk'],
    'tropical': ['lime', 'sunset', 'cream'],
    'sail': ['navy', 'teal', 'white'],
    # Sinh nhật công ty
    'iot': ['cyan', 'violet', 'green'],
    'cake': ['pastel', 'chocolate', 'mint'],
    'circuit': ['pcb', 'blue', 'black'],
    'polaroid': ['cork', 'linen', 'night'],
    'newspaper': ['classic', 'sepia', 'night'],
    'medal': ['gold', 'silver', 'bronze'],
    'balloons': ['rosegold', 'gold', 'silver'],
    'ribbon': ['ruby', 'navy', 'ivory'],
    'starry': ['deep', 'violet', 'teal'],
    'laurel': ['gold', 'green', 'ivory'],
    # Gala & tiệc khác
    'classic': ['noir', 'wine', 'ivory'],
    'mini': ['pink', 'mint', 'grape'],
    'artdeco': ['noir', 'teal', 'burgundy'],
    'marble': ['white', 'grey', 'black'],
    'floral': ['cream', 'blush', 'night'],
    'velvet': ['burgundy', 'navy', 'emerald'],
    'opening': ['red', 'gold', 'white'],
    'jazz': ['smoky', 'blue', 'plum'],
    'garden': ['evening', 'dusk', 'day'],
    'minimal': ['white', 'black', 'sand'],
}
# Nội dung mặc định theo loại sự kiện (sinh từ frontend/invite/src/palettes.js)
LAYOUT_CATEGORY = {
    'led': 'year_end',
    'boarding': 'year_end',
    'fireworks': 'year_end',
    'flipclock': 'year_end',
    'redcarpet': 'year_end',
    'goldfoil': 'year_end',
    'champagne': 'year_end',
    'clock': 'year_end',
    'lantern': 'year_end',
    'skyline': 'year_end',
    'pass': 'team',
    'treasure': 'team',
    'passport': 'team',
    'game': 'team',
    'postcard': 'team',
    'radar': 'team',
    'mountain': 'team',
    'camping': 'team',
    'tropical': 'team',
    'sail': 'team',
    'iot': 'birthday',
    'cake': 'birthday',
    'circuit': 'birthday',
    'polaroid': 'birthday',
    'newspaper': 'birthday',
    'medal': 'birthday',
    'balloons': 'birthday',
    'ribbon': 'birthday',
    'starry': 'birthday',
    'laurel': 'birthday',
    'classic': 'classic',
    'mini': 'mini',
    'artdeco': 'classic',
    'marble': 'classic',
    'floral': 'classic',
    'velvet': 'classic',
    'opening': 'classic',
    'jazz': 'classic',
    'garden': 'classic',
    'minimal': 'classic',
}
GROUPS = ('internal', 'customer', 'partner', 'vip')
SALUTATIONS = ('', 'Anh', 'Chị', 'Ông', 'Bà', 'Bạn', 'Em', 'Anh/Chị', 'Quý khách')
SIZES = ('S', 'M', 'L', 'XL', 'XXL', 'XXXL')
FOODS = ('normal', 'veg')

TEXT_LIMITS = {
    'eyebrow': 80, 'headline': 40, 'marquee': 200, 'tagline': 200, 'intro': 1500, 'contact': 200,
    'team_label': 60, 'seat_label': 40, 'album_url': 500, 'thanks_title': 120, 'thanks_message': 1500, 'upcoming_message': 300,
}
# Cỡ logo công ty trên thiệp, % so với cỡ chuẩn (logo nằm giữa, trên tên công ty).
LOGO_SIZE_DEFAULT, LOGO_SIZE_MIN, LOGO_SIZE_MAX = 100, 50, 200
SHOW_KEYS = ('seat', 'qr', 'countdown', 'program', 'itinerary', 'checklist', 'milestones', 'stats', 'map', 'calendar')
MAX_PROGRAM = 30
MAX_DAYS = 7
MAX_CHECKLIST = 30
MAX_MILESTONES = 20
MAX_STATS = 8
MAX_PLUS = 5


class InviteError(ValueError):
    pass


def public_base_url():
    base = (getattr(settings, 'INVITE_PUBLIC_BASE_URL', '') or 'https://sukien.giabaosecurity.vn').strip()
    return base.rstrip('/')


def guest_url(guest):
    return f'{public_base_url()}/{guest.code}'


def event_url(event):
    return f'{public_base_url()}/{event.slug}'


# ---------------------------------------------------------------- nội dung
def default_content(layout):
    base = {
        'eyebrow': '', 'headline': '', 'marquee': '', 'tagline': '', 'intro': '', 'contact': '', 'team_label': '', 'seat_label': 'Bàn số', 'album_url': '',
        'thanks_title': 'Cảm ơn bạn đã đồng hành',
        'thanks_message': 'Sự kiện đã khép lại. Cảm ơn bạn đã dành thời gian cho chúng tôi.',
        'upcoming_message': 'Thiệp mời sẽ mở trong ít ngày tới.',
        'program': [], 'itinerary': [], 'checklist': [], 'milestones': [], 'stats': [],
        'show': {key: True for key in SHOW_KEYS},
        'rsvp': {'enabled': True, 'plus': 2, 'food': True, 'size': False, 'pickup': False, 'pickup_options': []},
        'years': 10,
        'logo_size': LOGO_SIZE_DEFAULT,
    }
    category = LAYOUT_CATEGORY.get(layout, 'year_end')
    if category == 'year_end':
        base.update({
            'eyebrow': 'GBC · Year end party', 'headline': 'TẤT NIÊN',
            'marquee': '2026 → 2027 · CẢM ƠN MỘT NĂM ĐỒNG HÀNH',
            'tagline': 'Cảm ơn một năm cùng nhau thắp sáng mọi công trình',
            'program': [
                {'time': '17:30', 'title': 'Đón khách, chụp ảnh check-in', 'note': ''},
                {'time': '18:15', 'title': 'Khai mạc', 'note': ''},
                {'time': '18:30', 'title': 'Tổng kết năm', 'note': 'Ban giám đốc'},
                {'time': '19:00', 'title': 'Tiệc và văn nghệ', 'note': ''},
                {'time': '20:30', 'title': 'Bốc thăm may mắn', 'note': ''},
            ],
            'stats': [
                {'value': '', 'label': 'lượt bảo trì hệ thống', 'source': 'maintenance_rounds'},
                {'value': '', 'label': 'dự án bàn giao', 'source': 'projects_done'},
                {'value': '', 'label': 'sự cố xử lý kịp thời', 'source': 'incidents_on_time'},
            ],
        })
    elif category == 'team':
        base.update({
            'eyebrow': 'Mission brief · Team building', 'headline': 'Hành trình vượt sóng', 'team_label': '',
            'seat_label': 'Xe · phòng',
            'itinerary': [
                {'day': 'Ngày 1', 'items': [{'time': '05:30', 'title': 'Tập trung tại văn phòng', 'note': ''}]},
                {'day': 'Ngày 2', 'items': [{'time': '12:00', 'title': 'Trả phòng, ăn trưa', 'note': ''}]},
            ],
            'checklist': ['CCCD / giấy tờ tùy thân', 'Đồ bơi, kem chống nắng', 'Giày thể thao', 'Sạc dự phòng'],
            'rsvp': {'enabled': True, 'plus': 3, 'food': True, 'size': True, 'pickup': True,
                     'pickup_options': ['Văn phòng công ty', 'Tự đi']},
        })
    elif category == 'birthday':
        base.update({
            'eyebrow': 'Sinh nhật công ty', 'headline': 'kết nối',
            'milestones': [{'year': '', 'title': 'Thành lập công ty', 'note': ''}],
        })
    elif category == 'classic':
        base.update({'eyebrow': 'Trân trọng kính mời', 'headline': 'Đêm Gala Tri ân Khách hàng'})
    elif category == 'mini':
        base.update({'eyebrow': 'Tiệc mini', 'headline': 'Liên hoan cuối tuần',
                     'rsvp': {'enabled': True, 'plus': 0, 'food': False, 'size': False, 'pickup': False,
                              'pickup_options': []}})
        base['show'].update({'seat': False, 'qr': False})
    return base


def _text(value, limit):
    if value is None:
        return ''
    if not isinstance(value, (str, int, float)):
        raise InviteError('Nội dung không đúng định dạng chữ.')
    text = str(value).replace('\r\n', '\n').strip()
    return text[:limit]


def _row(item, fields):
    if not isinstance(item, dict):
        raise InviteError('Một dòng nội dung không đúng định dạng.')
    return {key: _text(item.get(key), limit) for key, limit in fields.items()}


def _rows(value, fields, max_rows, label):
    if value in (None, ''):
        return []
    if not isinstance(value, list):
        raise InviteError(f'{label} phải là danh sách.')
    if len(value) > max_rows:
        raise InviteError(f'{label} tối đa {max_rows} dòng.')
    rows = [_row(item, fields) for item in value]
    first = next(iter(fields))
    return [r for r in rows if any(r.values()) and (r.get('title') or r.get(first) or r.get('label'))]


PROGRAM_FIELDS = {'time': 10, 'end': 10, 'title': 150, 'note': 200}


def clean_content(raw, layout):
    """Nội dung hợp lệ (đủ khóa, đúng kiểu). Khóa lạ bị bỏ; khóa thiếu lấy mặc định của khung."""
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise InviteError('Nội dung thiệp không đúng định dạng.')
    base = default_content(layout)
    out = {}
    for key, limit in TEXT_LIMITS.items():
        out[key] = _text(raw.get(key, base[key]), limit)
    if out['album_url'] and not re.match(r'^https?://[^\s]+$', out['album_url'], re.IGNORECASE):
        raise InviteError('Link album phải bắt đầu bằng http:// hoặc https://')
    out['program'] = _rows(raw.get('program', base['program']), PROGRAM_FIELDS, MAX_PROGRAM, 'Chương trình')

    days = raw.get('itinerary', base['itinerary'])
    if days in (None, ''):
        days = []
    if not isinstance(days, list) or len(days) > MAX_DAYS:
        raise InviteError(f'Hành trình tối đa {MAX_DAYS} ngày.')
    out['itinerary'] = []
    for day in days:
        if not isinstance(day, dict):
            raise InviteError('Hành trình không đúng định dạng.')
        items = _rows(day.get('items'), PROGRAM_FIELDS, MAX_PROGRAM, 'Lịch trình một ngày')
        label = _text(day.get('day'), 60)
        if label or items:
            out['itinerary'].append({'day': label, 'items': items})

    checklist = raw.get('checklist', base['checklist'])
    if checklist in (None, ''):
        checklist = []
    if not isinstance(checklist, list) or len(checklist) > MAX_CHECKLIST:
        raise InviteError(f'Đồ cần mang tối đa {MAX_CHECKLIST} mục.')
    out['checklist'] = [t for t in (_text(item, 80) for item in checklist) if t]

    out['milestones'] = _rows(
        raw.get('milestones', base['milestones']), {'year': 10, 'title': 120, 'note': 200}, MAX_MILESTONES, 'Các mốc',
    )
    from app.services.invite_stats import KEYS as STAT_KEYS
    stats = _rows(raw.get('stats', base['stats']), {'value': 20, 'label': 80, 'source': 40}, MAX_STATS, 'Số liệu')
    for row in stats:
        if row['source'] not in STAT_KEYS:
            row['source'] = ''
    out['stats'] = stats
    year = raw.get('stats_year', base.get('stats_year'))
    try:
        year = int(year) if year not in (None, '') else None
    except (TypeError, ValueError):
        raise InviteError('Năm số liệu phải là số.')
    if year is not None and not 2000 <= year <= 2100:
        raise InviteError('Năm số liệu không hợp lệ.')
    out['stats_year'] = year

    show_raw = raw.get('show', base['show'])
    show_raw = show_raw if isinstance(show_raw, dict) else {}
    out['show'] = {key: bool(show_raw.get(key, base['show'][key])) for key in SHOW_KEYS}

    rsvp_raw = raw.get('rsvp', base['rsvp'])
    rsvp_raw = rsvp_raw if isinstance(rsvp_raw, dict) else {}
    try:
        plus = int(rsvp_raw.get('plus', base['rsvp']['plus']) or 0)
    except (TypeError, ValueError):
        raise InviteError('Số người đi cùng tối đa phải là số.')
    options = rsvp_raw.get('pickup_options', base['rsvp']['pickup_options']) or []
    if not isinstance(options, list) or len(options) > 8:
        raise InviteError('Điểm đón tối đa 8 lựa chọn.')
    out['rsvp'] = {
        'enabled': bool(rsvp_raw.get('enabled', True)),
        'plus': max(0, min(MAX_PLUS, plus)),
        'food': bool(rsvp_raw.get('food', base['rsvp']['food'])),
        'size': bool(rsvp_raw.get('size', base['rsvp']['size'])),
        'pickup': bool(rsvp_raw.get('pickup', base['rsvp']['pickup'])),
        'pickup_options': [t for t in (_text(o, 60) for o in options) if t],
    }
    try:
        years = int(raw.get('years', base['years']) or 0)
    except (TypeError, ValueError):
        years = base['years']
    out['years'] = max(1, min(200, years))
    try:
        logo = int(raw.get('logo_size', base['logo_size']) or LOGO_SIZE_DEFAULT)
    except (TypeError, ValueError):
        logo = LOGO_SIZE_DEFAULT
    out['logo_size'] = max(LOGO_SIZE_MIN, min(LOGO_SIZE_MAX, logo))
    return out


def clean_layout(layout, palette):
    layout = (layout or 'led').strip()
    if layout not in LAYOUT_PALETTES:
        raise InviteError('Mẫu thiệp không hợp lệ.')
    palette = (palette or '').strip()
    if palette not in LAYOUT_PALETTES[layout]:
        palette = LAYOUT_PALETTES[layout][0]
    return layout, palette


def clean_slug(value, exclude_id=None):
    from app.models import InviteEvent, InviteGuest

    slug = (value or '').strip().lower()
    if not SLUG_RE.match(slug):
        raise InviteError('Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang (3–60 ký tự).')
    qs = InviteEvent.objects.filter(slug=slug)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    if qs.exists() or InviteGuest.objects.filter(code=slug).exists():
        raise InviteError('Đường dẫn này đã được dùng cho sự kiện khác.')
    return slug


def new_code():
    from app.models import InviteEvent, InviteGuest

    for _ in range(20):
        code = ''.join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
        if not InviteGuest.objects.filter(code=code).exists() and not InviteEvent.objects.filter(slug=code).exists():
            return code
    raise RuntimeError('Không tạo được mã khách mời')


# ---------------------------------------------------------------- trạng thái + xem thử
def event_state(event, now=None):
    now = now or timezone.now()
    if event.valid_from and now < event.valid_from:
        return 'upcoming'
    if event.valid_to and now > event.valid_to:
        return 'ended'
    return 'open'


def rsvp_open(event, now=None):
    now = now or timezone.now()
    content = event.content or {}
    if not (content.get('rsvp') or {}).get('enabled', True):
        return False
    if event_state(event, now) != 'open':
        return False
    return not (event.rsvp_deadline and now > event.rsvp_deadline)


def preview_token(event):
    return signing.dumps({'e': event.pk}, salt=PREVIEW_SALT, compress=True)


def preview_event_id(token):
    if not token:
        return None
    try:
        data = signing.loads(token, salt=PREVIEW_SALT, max_age=PREVIEW_MAX_AGE)
    except signing.BadSignature:
        return None
    return data.get('e') if isinstance(data, dict) else None


def resolve(code, preview=None):
    """(event, guest) theo mã trong link, hoặc (None, None). Sự kiện tắt chỉ mở được bằng token xem thử."""
    from app.models import InviteEvent, InviteGuest

    code = (code or '').strip()
    if not code or len(code) > 60:
        return None, None
    guest = InviteGuest.objects.select_related('event').defer('event__background').filter(code=code.lower()).first()
    event = guest.event if guest else InviteEvent.objects.defer('background').filter(slug=code.lower()).first()
    if event is None:
        return None, None
    if not event.is_active and preview_event_id(preview) != event.pk:
        return None, None
    return event, guest


# ---------------------------------------------------------------- payload công khai
def _iso(value):
    return timezone.localtime(value).isoformat() if value else None


def _company():
    from app.services import company_profile as cp

    payload = cp.public_payload()
    return {'name': payload.get('name') or '', 'short': payload.get('app_short') or '', 'logo_url': payload.get('logo_url')}


def public_payload(event, guest=None, *, state=None, preview=False, preview_token=None):
    from app.services import invite_media

    state = state or event_state(event)
    content = clean_content(event.content, event.layout)
    code = guest.code if guest is not None else event.slug
    token = preview_token if preview else None
    base = {
        'state': state,
        'preview': bool(preview),
        'event': {
            'title': event.title, 'layout': event.layout, 'palette': event.palette or LAYOUT_PALETTES[event.layout][0],
            'effects': event.effects, 'start_at': _iso(event.start_at), 'end_at': _iso(event.end_at),
            'valid_from': _iso(event.valid_from),
            'background_url': invite_media.background_url(event, code, token),
            'background_dim': event.background_dim,
            'logo_size': content['logo_size'],
        },
        'company': _company(),
        'server_now': _iso(timezone.now()),
    }
    if state == 'upcoming':
        base['message'] = content['upcoming_message']
        return base
    if state == 'ended':
        base['thanks'] = {
            'title': content['thanks_title'], 'message': content['thanks_message'], 'album_url': content['album_url'],
            'album': invite_media.album_payload(event, code, token),
        }
        if guest is not None:
            base['guest'] = {'salutation': guest.salutation, 'name': guest.name, 'checked_in': bool(guest.checkin_at)}
        return base

    from app.services.invite_stats import fill_stats
    fill_stats(content, event)
    show = content['show']
    if not show['seat']:
        content.pop('team_label', None)
    base['event'].update({
        'venue': event.venue, 'address': event.address, 'map_url': event.map_url, 'dress_code': event.dress_code,
        'rsvp_deadline': _iso(event.rsvp_deadline), 'content': content,
        'event_url': event_url(event),
    })
    base['rsvp_open'] = guest is not None and rsvp_open(event)
    if guest is not None:
        base['guest'] = {
            'salutation': guest.salutation, 'name': guest.name, 'title': guest.title, 'company': guest.company,
            'table_no': guest.table_no if show['seat'] else '',
            'code': guest.code, 'url': guest_url(guest),
            'rsvp': guest.rsvp, 'rsvp_answers': guest.rsvp_answers or {}, 'rsvp_note': guest.rsvp_note,
        }
    return base


def record_view(guest):
    from django.db.models import F
    from app.models import InviteGuest

    now = timezone.now()
    InviteGuest.objects.filter(pk=guest.pk, first_viewed_at__isnull=True).update(first_viewed_at=now)
    InviteGuest.objects.filter(pk=guest.pk).update(last_viewed_at=now, view_count=F('view_count') + 1)


def clean_rsvp(event, data):
    if not isinstance(data, dict):
        raise InviteError('Phản hồi không hợp lệ.')
    attend = data.get('attend')
    if attend not in (True, False, 'yes', 'no'):
        raise InviteError('Vui lòng chọn tham dự hoặc không.')
    attend = attend in (True, 'yes')
    cfg = clean_content(event.content, event.layout)['rsvp']
    answers = {}
    if attend:
        if cfg['plus']:
            try:
                plus = int(data.get('plus') or 0)
            except (TypeError, ValueError):
                raise InviteError('Số người đi cùng không hợp lệ.')
            if plus < 0 or plus > cfg['plus']:
                raise InviteError(f'Số người đi cùng tối đa {cfg["plus"]}.')
            answers['plus'] = plus
        if cfg['food']:
            food = data.get('food') or 'normal'
            if food not in FOODS:
                raise InviteError('Món ăn không hợp lệ.')
            answers['food'] = food
        if cfg['size']:
            size = data.get('size') or ''
            if size and size not in SIZES:
                raise InviteError('Size áo không hợp lệ.')
            answers['size'] = size
        if cfg['pickup'] and cfg['pickup_options']:
            pickup = data.get('pickup') or ''
            if pickup and pickup not in cfg['pickup_options']:
                raise InviteError('Điểm đón không hợp lệ.')
            answers['pickup'] = pickup
    note = _text(data.get('note'), 500)
    return ('yes' if attend else 'no'), answers, note


def save_rsvp(guest, data):
    event = guest.event
    if not rsvp_open(event):
        raise InviteError('Đã hết hạn xác nhận tham dự.')
    rsvp, answers, note = clean_rsvp(event, data)
    guest.rsvp = rsvp
    guest.rsvp_answers = answers
    guest.rsvp_note = note
    guest.rsvp_at = timezone.now()
    guest.save(update_fields=['rsvp', 'rsvp_answers', 'rsvp_note', 'rsvp_at'])
    return guest


# ---------------------------------------------------------------- quản trị
def guest_stats(event_ids=None):
    """{event_id: {...}} số liệu thẻ của trang quản trị."""
    from app.models import InviteGuest

    qs = InviteGuest.objects.all()
    if event_ids is not None:
        qs = qs.filter(event_id__in=list(event_ids))
    rows = qs.values('event_id').annotate(
        total=Count('id'),
        viewed=Count('id', filter=Q(first_viewed_at__isnull=False)),
        yes=Count('id', filter=Q(rsvp='yes')),
        no=Count('id', filter=Q(rsvp='no')),
        pending=Count('id', filter=Q(rsvp='pending')),
        checked=Count('id', filter=Q(checkin_at__isnull=False)),
    )
    stats = {r['event_id']: {k: r[k] for k in ('total', 'viewed', 'yes', 'no', 'pending', 'checked')} for r in rows}
    for event_id, s in stats.items():
        plus = 0
        for answers in InviteGuest.objects.filter(event_id=event_id, rsvp='yes').values_list('rsvp_answers', flat=True):
            try:
                plus += int((answers or {}).get('plus') or 0)
            except (TypeError, ValueError):
                pass
        s['people'] = s['yes'] + plus
    return stats


EMPTY_STATS = {'total': 0, 'viewed': 0, 'yes': 0, 'no': 0, 'pending': 0, 'checked': 0, 'people': 0}


def add_staff_guests(event, staff_ids=None, departments=None, all_staff=False):
    """Thêm hồ sơ nhân viên đang làm vào danh sách khách (bỏ người đã có). Trả số người thêm."""
    from app.models import InviteGuest
    from app.services.people import staff_profiles

    if all_staff:
        people = list(staff_profiles(active=True))
    elif departments:
        people = staff_profiles(active=True, departments=departments)
    else:
        ids = {int(i) for i in (staff_ids or []) if str(i).isdigit()}
        people = [u for u in staff_profiles(active=True) if u.id in ids]
    existing = set(InviteGuest.objects.filter(event=event, staff__isnull=False).values_list('staff_id', flat=True))
    created = 0
    for person in people:
        if person.id in existing:
            continue
        InviteGuest.objects.create(
            event=event, code=new_code(), name=person.full_name or person.username, title=person.department or '',
            phone=person.phone or '', group='internal', staff=person,
        )
        created += 1
    return created
