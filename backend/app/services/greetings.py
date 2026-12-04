"""Thiệp chúc mừng cá nhân (người dùng chốt 2026-12-04) — tab «Thiệp chúc mừng» trong trang Sự kiện.

- 4 loại: sinh nhật (`date_of_birth`), kỷ niệm năm làm việc + chào mừng nhân viên mới (`contract_start_date` =
  ngày vào làm — hồ sơ chưa có trường ngày vào làm riêng), tuyên dương / khen thưởng (người quản lý lập).
- Người nhận = hồ sơ nhân viên đang làm (`people.staff_profiles`); **chỉ gửi riêng cho chính người đó** qua kênh
  bot của họ (Telegram / Zalo, `messaging.channel_of`). Không gửi nhóm, không cần duyệt (người dùng chốt).
- Mỗi loại: bật / tắt, giờ gửi riêng (`send_time`), mẫu (`template` = mã mẫu hoặc 'random'), lời chúc mặc định
  (chèn {ten}, {ten_goi}, {so_nam}, {cong_ty}). Mặc định mọi loại tự động TẮT — bật ở tab Cài đặt.
- Thiệp tự động là «ảo» (`upcoming`) tới khi: tới giờ gửi (`run_due` tạo dòng rồi gửi) hoặc người quản lý sửa /
  bỏ qua trước (`save_override` tạo dòng). `auto_key` = loại:hồ sơ:ngày → một dịp một thiệp. Chỉ gửi trong
  đúng ngày dịp (máy chủ tắt cả ngày thì bỏ qua, không gửi bù hôm sau). 29/2 → 28/2 năm không nhuận.
- Thiệp tuyên dương: `send_at` cụ thể (bỏ trống = gửi ngay ở vòng kế tiếp).
- Ảnh dựng lúc gửi (`greeting_render`), lưu trong CSDL. Telegram = sendPhoto multipart; Zalo = link ảnh có chữ ký
  (`signed_media.greeting_url`) + chú thích chữ thường, không gửi được ảnh thì gửi chữ.
- **Riêng tư ngày sinh**: thiệp sinh nhật (lịch sắp gửi, lịch sử) chỉ hiện cho người xem được trường hồ sơ riêng
  tư (`can_see_birthdays`: admin / Xem Nhân viên / Xem Chấm công — như UserSerializer.HR_PRIVATE_FIELDS).
- `run_due` chạy trong `telegram_tick` (mỗi phút). Nhận việc bằng update scheduled → sending (không gửi trùng).
"""
import hashlib
import logging
import random
import re
from datetime import date, datetime, time as dtime, timedelta

from django.db import connection, transaction
from django.utils import timezone

from . import greeting_render as gr

logger = logging.getLogger(__name__)

KINDS = ('birthday', 'anniversary', 'welcome', 'commend')
AUTO_KINDS = ('birthday', 'anniversary', 'welcome')
KIND_LABELS = {
    'birthday': 'Sinh nhật', 'anniversary': 'Kỷ niệm năm làm việc',
    'welcome': 'Chào mừng nhân viên mới', 'commend': 'Tuyên dương / khen thưởng',
}
KIND_ICONS = {'birthday': '🎂', 'anniversary': '🏅', 'welcome': '👋', 'commend': '🏆'}
DEFAULT_TYPES = {
    'birthday': {
        'enabled': False, 'send_time': '08:00', 'template': 'random',
        'eyebrow': 'Thân gửi', 'headline': 'Chúc mừng sinh nhật',
        'message': 'Chúc {ten_goi} tuổi mới thật nhiều sức khỏe, niềm vui và thành công. '
                   'Cảm ơn bạn đã luôn đồng hành cùng {cong_ty}!',
    },
    'anniversary': {
        'enabled': False, 'send_time': '09:00', 'template': 'random',
        'eyebrow': 'Kỷ niệm', 'headline': 'đồng hành cùng {cong_ty}',
        'message': 'Cảm ơn {ten_goi} vì {so_nam} năm tận tâm và bền bỉ. '
                   'Chúc bạn luôn vững vàng trên chặng đường tiếp theo!',
    },
    'welcome': {
        'enabled': False, 'send_time': '08:00', 'template': 'random',
        'eyebrow': 'Chào mừng', 'headline': 'Thành viên mới của {cong_ty}',
        'message': 'Rất vui được chào đón {ten_goi}! Chúc bạn những ngày đầu thật thuận lợi '
                   'và nhiều trải nghiệm thú vị.',
    },
    'commend': {
        'enabled': True, 'send_time': '09:00', 'template': 'random',
        'eyebrow': 'Tuyên dương', 'headline': '',
        'message': 'Ghi nhận tinh thần trách nhiệm và những đóng góp của {ten_goi}. Xin cảm ơn và chúc mừng!',
    },
}
LIMITS = {'eyebrow': 60, 'headline': 120, 'message': 400}
TIME_RE = re.compile(r'^([01]\d|2[0-3]):([0-5]\d)$')
UPCOMING_MAX_DAYS = 92
RUN_INLINE = False


class GreetingError(ValueError):
    pass


def tables_ready():
    from app.models import GreetingCard

    try:
        return GreetingCard._meta.db_table in connection.introspection.table_names()
    except Exception:
        return False


# ---------------------------------------------------------------- cài đặt

def get_settings():
    from app.models import GreetingSettings

    row, _ = GreetingSettings.objects.get_or_create(pk=1)
    return row


def type_config(row, kind):
    cfg = dict(DEFAULT_TYPES[kind])
    saved = (row.types or {}).get(kind) if row is not None else None
    if isinstance(saved, dict):
        for key in cfg:
            if key in saved:
                cfg[key] = saved[key]
    return cfg


def _clean_time(value):
    value = str(value or '').strip()
    if not TIME_RE.match(value):
        raise GreetingError('Giờ gửi phải dạng HH:MM (vd. 08:00).')
    return value


def _clean_template(kind, value):
    value = str(value or 'random').strip()
    if value != 'random' and value not in gr.templates_for(kind):
        raise GreetingError('Mẫu thiệp không hợp lệ.')
    return value


def _clean_text(value, field):
    value = str(value or '').replace('\r', '').strip()
    return value[:LIMITS[field]]


def save_settings(row, data, user):
    if 'show_company' in data:
        row.show_company = bool(data['show_company'])
    if 'show_logo' in data:
        row.show_logo = bool(data['show_logo'])
    if 'company_label' in data:
        row.company_label = str(data.get('company_label') or '').strip()[:80]
    types = dict(row.types or {})
    for kind, cfg in (data.get('types') or {}).items():
        if kind not in KINDS or not isinstance(cfg, dict):
            continue
        merged = type_config(row, kind)
        if 'enabled' in cfg:
            merged['enabled'] = bool(cfg['enabled'])
        if 'send_time' in cfg:
            merged['send_time'] = _clean_time(cfg['send_time'])
        if 'template' in cfg:
            merged['template'] = _clean_template(kind, cfg['template'])
        for field in ('eyebrow', 'headline', 'message'):
            if field in cfg:
                merged[field] = _clean_text(cfg[field], field)
        types[kind] = merged
    row.types = types
    row.updated_by = user if getattr(user, 'pk', None) else None
    row.save()
    return row


def settings_payload(row):
    return {
        'show_company': row.show_company,
        'show_logo': row.show_logo,
        'company_label': row.company_label,
        'company_default': _company_short(None),
        'types': {kind: type_config(row, kind) for kind in KINDS},
        'kinds': [{'key': k, 'label': KIND_LABELS[k], 'auto': k in AUTO_KINDS} for k in KINDS],
        'templates': [{'key': k, 'name': v['name'], 'kind': v['kind']} for k, v in gr.TEMPLATES.items()],
    }


# ---------------------------------------------------------------- ai, khi nào

def can_see_birthdays(user):
    from app.permissions import user_has_module_action

    return bool(
        getattr(user, 'role', None) == 'admin'
        or user_has_module_action(user, 'hr_employees', 'view')
        or user_has_module_action(user, 'hr_attendance', 'view')
    )


def _in_year(d, year):
    try:
        return d.replace(year=year)
    except ValueError:  # 29/2 năm không nhuận
        return date(year, 2, 28)


def occasions_for(person, day):
    """Các dịp tự động của một hồ sơ rơi vào ngày `day`: [(kind, years)]."""
    out = []
    dob = person.date_of_birth
    if dob and _in_year(dob, day.year) == day and dob <= day:
        out.append(('birthday', None))
    start = person.contract_start_date
    if start:
        if start == day:
            out.append(('welcome', 0))
        elif start < day and _in_year(start, day.year) == day:
            out.append(('anniversary', day.year - start.year))
    return out


def auto_key(kind, person_id, day):
    return f'{kind}:{person_id}:{day.isoformat()}'


def send_moment(row, card_kind, day, send_at=None):
    if send_at:
        return send_at
    hh, mm = type_config(row, card_kind)['send_time'].split(':')
    return timezone.make_aware(datetime.combine(day, dtime(int(hh), int(mm))))


def _first_name(full_name):
    parts = (full_name or '').split()
    return parts[-1] if parts else ''


def _company_short(row):
    if row is not None and (row.company_label or '').strip():
        return row.company_label.strip()
    from app.services.company_profile import get_profile, _value

    profile = get_profile()
    return _value(profile, 'app_short') if profile is not None else 'GBC'


def fill(text, person, years, row):
    values = {
        'ten': (person.full_name or '').strip(),
        'ten_goi': _first_name(person.full_name),
        'so_nam': str(years or ''),
        'cong_ty': _company_short(row),
    }
    return re.sub(r'\{(ten|ten_goi|so_nam|cong_ty)\}', lambda m: values[m.group(1)], text or '')


def pick_template(kind, chosen, seed):
    if chosen and chosen != 'random' and chosen in gr.TEMPLATES:
        return chosen
    options = gr.templates_for(kind)
    return random.Random(seed).choice(options) if options else ''


# ---------------------------------------------------------------- dựng ảnh

def render_data(row, *, kind, person, years, day, template, eyebrow, headline, message):
    from app.services.company_profile import get_profile, _value

    cfg = type_config(row, kind)
    profile = get_profile()
    data = {
        'kind': kind,
        'template': pick_template(kind, template or cfg['template'], f'{kind}:{person.pk}:{day}'),
        'eyebrow': fill(eyebrow if eyebrow is not None else cfg['eyebrow'], person, years, row),
        'headline': fill(headline if headline is not None else cfg['headline'], person, years, row),
        'name': (person.full_name or '').strip(),
        'message': fill(message if message is not None else cfg['message'], person, years, row),
        'footer': day.strftime('%d/%m/%Y'),
        'company': _value(profile, 'name') if (row.show_company and profile is not None) else '',
        'logo': bytes(profile.logo) if (row.show_logo and profile is not None and profile.logo) else None,
    }
    if kind == 'anniversary' and years:
        data['big'] = f'{years} năm'
    return data


def card_data(row, card):
    return render_data(row, kind=card.kind, person=card.person, years=card.years, day=card.occasion_date,
                       template=card.template, eyebrow=card.eyebrow if card.eyebrow else None,
                       headline=card.headline if card.headline else None,
                       message=card.message if card.message else None)


def caption(data, kind):
    """Chú thích gửi kèm ảnh (HTML cho Telegram, ≤ 1000 ký tự)."""
    from html import escape

    icon = KIND_ICONS.get(kind, '🎉')
    title = ' '.join(x for x in (data.get('big'), data.get('headline')) if x)
    lines = [f'{icon} <b>{escape(title)}</b>', escape(data.get('name') or '')]
    if data.get('message'):
        lines += ['', f'<i>{escape(data["message"])}</i>']
    text = '\n'.join(lines)
    return text[:1000]


# ---------------------------------------------------------------- lịch sắp gửi

def upcoming(start, days, *, viewer=None):
    """Thiệp trong [start, start + days): thiệp tự động (ảo hoặc đã có dòng) + thiệp tuyên dương.
    Bỏ thiệp sinh nhật nếu người xem không được xem ngày sinh (trả số đã ẩn)."""
    from app.models import GreetingCard
    from app.services.invite_telegram import chat_user
    from app.services.messaging import channel_of
    from app.services.people import staff_profiles

    days = max(1, min(int(days), UPCOMING_MAX_DAYS))
    end = start + timedelta(days=days)
    row = get_settings()
    show_bday = viewer is None or can_see_birthdays(viewer)
    rows = {c.auto_key: c for c in GreetingCard.objects.select_related('person').defer('image').filter(
        occasion_date__gte=start, occasion_date__lt=end, auto_key__isnull=False)}
    items, hidden = [], 0
    channel_cache = {}

    def channel(person):
        if person.pk not in channel_cache:
            target = chat_user(person)
            channel_cache[person.pk] = channel_of(target) if target is not None else None
        return channel_cache[person.pk]

    people = list(staff_profiles(active=True).only(
        'id', 'full_name', 'department', 'date_of_birth', 'contract_start_date', 'telegram_chat_id',
        'staff_profile_id'))
    for offset in range(days):
        day = start + timedelta(days=offset)
        for person in people:
            for kind, years in occasions_for(person, day):
                if kind == 'birthday' and not show_bday:
                    hidden += 1
                    continue
                cfg = type_config(row, kind)
                card = rows.get(auto_key(kind, person.pk, day))
                item = _item(row, card, kind=kind, person=person, day=day, years=years, enabled=cfg['enabled'])
                item['channel'] = channel(person)
                items.append(item)
    for card in GreetingCard.objects.select_related('person').defer('image').filter(
            auto_key__isnull=True, occasion_date__gte=start, occasion_date__lt=end).exclude(status='sent'):
        item = _item(row, card, kind=card.kind, person=card.person, day=card.occasion_date, years=card.years,
                     enabled=True)
        item['channel'] = channel(card.person)
        items.append(item)
    items.sort(key=lambda it: (it['send_at'] or '', it['person_name']))
    return {'items': items, 'hidden_birthdays': hidden, 'enabled': {k: type_config(row, k)['enabled'] for k in KINDS}}


def _item(row, card, *, kind, person, day, years, enabled):
    when = send_moment(row, kind, day, card.send_at if card is not None else None)
    status = card.status if card is not None else ('planned' if enabled else 'off')
    return {
        'id': card.pk if card is not None else None,
        'kind': kind,
        'kind_label': KIND_LABELS[kind],
        'person_id': person.pk,
        'person_name': person.full_name,
        'department': person.department or '',
        'occasion_date': day.isoformat(),
        'years': years,
        'send_at': timezone.localtime(when).isoformat() if when else None,
        'custom_time': bool(card is not None and card.send_at),
        'status': status,
        'error': card.error if card is not None else '',
        'template': (card.template if card is not None else '') or '',
        'eyebrow': card.eyebrow if card is not None else '',
        'headline': card.headline if card is not None else '',
        'message': card.message if card is not None else '',
        'sent_at': card.sent_at.isoformat() if card is not None and card.sent_at else None,
        'has_image': bool(card is not None and card.image_version),
        'auto': card is None or bool(card.auto_key),
    }


def history(*, year=None, viewer=None, limit=500):
    from app.models import GreetingCard

    qs = GreetingCard.objects.select_related('person', 'created_by').defer('image').filter(
        status__in=('sent', 'failed', 'skipped'))
    if year:
        qs = qs.filter(occasion_date__year=year)
    if viewer is not None and not can_see_birthdays(viewer):
        qs = qs.exclude(kind='birthday')
    row = get_settings()
    out = []
    for card in qs.order_by('-occasion_date', '-id')[:limit]:
        item = _item(row, card, kind=card.kind, person=card.person, day=card.occasion_date, years=card.years,
                     enabled=True)
        item['channel'] = card.channel
        item['created_by'] = card.created_by.full_name if card.created_by else ''
        out.append(item)
    return out


# ---------------------------------------------------------------- sửa / bỏ qua / tuyên dương

def _person(person_id):
    from app.services.people import staff_profiles

    person = staff_profiles(active=True).filter(pk=person_id).first()
    if person is None:
        raise GreetingError('Không tìm thấy nhân viên (hoặc đã nghỉ việc).')
    return person


def _parse_dt(value):
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except ValueError as exc:
        raise GreetingError('Giờ gửi không hợp lệ.') from exc
    return timezone.make_aware(dt) if timezone.is_naive(dt) else dt


def _apply_fields(card, data):
    if 'template' in data:
        card.template = '' if data['template'] in (None, '', 'random') else _clean_template(card.kind, data['template'])
    for field in ('eyebrow', 'headline', 'message'):
        if field in data:
            setattr(card, field, _clean_text(data[field], field))
    if 'send_at' in data:
        card.send_at = _parse_dt(data['send_at'])


def save_override(data, user):
    """Sửa / bỏ qua một thiệp tự động trước giờ gửi: tạo (hoặc cập nhật) dòng theo auto_key."""
    from app.models import GreetingCard

    kind = data.get('kind')
    if kind not in AUTO_KINDS:
        raise GreetingError('Loại thiệp không hợp lệ.')
    person = _person(data.get('person_id'))
    try:
        day = date.fromisoformat(str(data.get('occasion_date')))
    except ValueError as exc:
        raise GreetingError('Ngày dịp không hợp lệ.') from exc
    match = [y for k, y in occasions_for(person, day) if k == kind]
    if not match:
        raise GreetingError('Ngày này không phải dịp của nhân viên.')
    with transaction.atomic():
        card, _ = GreetingCard.objects.select_for_update().get_or_create(
            auto_key=auto_key(kind, person.pk, day),
            defaults={'kind': kind, 'person': person, 'occasion_date': day, 'years': match[0], 'created_by': user},
        )
        if card.status in ('sent', 'sending'):
            raise GreetingError('Thiệp đã gửi, không sửa được.')
        _apply_fields(card, data)
        if 'skip' in data:
            card.status = 'skipped' if data['skip'] else 'scheduled'
        card.save()
    return card


def create_commend(data, user):
    from app.models import GreetingCard

    person = _person(data.get('person_id'))
    headline = _clean_text(data.get('headline'), 'headline')
    if not headline:
        raise GreetingError('Nhập nội dung tuyên dương (tiêu đề thiệp).')
    send_at = _parse_dt(data.get('send_at')) or timezone.now()
    card = GreetingCard(kind='commend', person=person, occasion_date=timezone.localtime(send_at).date(),
                        send_at=send_at, created_by=user)
    _apply_fields(card, {**data, 'headline': headline})
    card.send_at = send_at
    card.occasion_date = timezone.localtime(send_at).date()
    card.save()
    return card


def update_card(card, data):
    if card.status in ('sent', 'sending'):
        raise GreetingError('Thiệp đã gửi, không sửa được.')
    _apply_fields(card, data)
    if card.kind == 'commend' and 'headline' in data and not card.headline:
        raise GreetingError('Nhập nội dung tuyên dương (tiêu đề thiệp).')
    if card.kind == 'commend' and card.send_at:
        card.occasion_date = timezone.localtime(card.send_at).date()
    if 'skip' in data:
        card.status = 'skipped' if data['skip'] else 'scheduled'
    elif card.status == 'failed':
        card.status = 'scheduled'
        card.error = ''
    card.save()
    return card


# ---------------------------------------------------------------- gửi

def _log(user, status, detail, card):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_EVENT, status=status, detail=detail,
               source_type='greeting', source_id=card.pk)
    except Exception:
        logger.warning('greeting log failed', exc_info=True)


def _deliver(target, image, data, card):
    """Gửi ảnh + chú thích theo kênh của người nhận. Trả kênh. Lỗi → RuntimeError."""
    from app.services import messaging, signed_media
    from app.services.announce_share import send_photo, zalo_caption
    from app.services.telegram_service import bot_token, get_settings as tg_settings

    text = caption(data, card.kind)
    if messaging.channel_of(target) == messaging.CHANNEL_ZALO:
        url = signed_media.greeting_url(card)
        chat = messaging.zalo_chat_of(target) if url else None
        if url and chat is not None:
            from app.services import zalo_service

            zrow = zalo_service.get_settings()
            result = zalo_service.send_photo(zrow, chat.chat_id, url, zalo_caption(text)) if zrow else {'ok': False}
            if result.get('ok'):
                return messaging.CHANNEL_ZALO
        messaging.send_to(target, text, kind='event')
        return messaging.CHANNEL_ZALO
    if not target.telegram_chat_id or not messaging.telegram_enabled():
        raise RuntimeError('Chưa liên kết Telegram / Zalo hoặc kênh đang tắt')
    send_photo(bot_token(tg_settings()), target.telegram_chat_id, image, text)
    return messaging.CHANNEL_TELEGRAM


def send_card(card_id):
    """Dựng ảnh + gửi một thiệp đang 'scheduled' (nhận việc bằng update → 'sending'). Trả True nếu đã gửi."""
    from app.models import GreetingCard
    from app.services.invite_telegram import chat_user

    if not GreetingCard.objects.filter(pk=card_id, status='scheduled').update(status='sending', error=''):
        return False
    card = GreetingCard.objects.select_related('person').get(pk=card_id)
    row = get_settings()
    target = chat_user(card.person)
    if target is None:
        GreetingCard.objects.filter(pk=card_id).update(status='failed', error='Chưa liên kết Telegram / Zalo')
        _log(card.person, 'skipped', f'Thiệp {KIND_LABELS[card.kind]}: chưa liên kết bot', card)
        return False
    try:
        data = card_data(row, card)
        image = gr.render(data)
        version = hashlib.sha256(image).hexdigest()[:16]
        GreetingCard.objects.filter(pk=card_id).update(image=image, image_version=version, template=data['template'])
        card.image, card.image_version = image, version
        channel = _deliver(target, image, data, card)
    except Exception as exc:
        msg = str(exc)[:200] or 'Lỗi gửi'
        GreetingCard.objects.filter(pk=card_id).update(status='failed', error=msg)
        _log(target, 'failed', f'Thiệp {KIND_LABELS[card.kind]}: {msg}', card)
        return False
    GreetingCard.objects.filter(pk=card_id).update(status='sent', sent_at=timezone.now(), channel=channel, error='')
    _log(target, 'sent', f'Thiệp {KIND_LABELS[card.kind]}' + (' (Zalo)' if channel == 'zalo' else ''), card)
    return True


def send_test(viewer, data):
    """Gửi thử một thiệp (đang soạn) cho chính người bấm. Không lưu dòng nào."""
    from types import SimpleNamespace

    from app.services.invite_telegram import chat_user

    target = chat_user(viewer)
    if target is None:
        raise GreetingError('Bạn chưa liên kết Telegram / Zalo nên chưa nhận được tin thử.')
    person, kind, day, years, preview = preview_data(data)
    image = gr.render(preview)
    fake = SimpleNamespace(pk=None, kind=kind, image_version='')
    try:
        from app.services import messaging
        if messaging.channel_of(target) == messaging.CHANNEL_ZALO:
            messaging.send_to(target, '🧪 Tin thử — thiệp chúc mừng (Zalo chỉ nhận ảnh khi thiệp gửi thật):\n'
                              + caption(preview, kind), kind='event')
        else:
            _deliver(target, image, preview, fake)
    except Exception as exc:
        raise GreetingError(f'Gửi thử lỗi: {exc}') from exc
    return True


def preview_data(data):
    """(person, kind, day, years, render data) cho xem trước / gửi thử theo dữ liệu đang soạn."""
    row = get_settings()
    kind = data.get('kind')
    if kind not in KINDS:
        raise GreetingError('Loại thiệp không hợp lệ.')
    person = _person(data.get('person_id')) if data.get('person_id') else _sample_person()
    try:
        day = date.fromisoformat(str(data.get('occasion_date'))) if data.get('occasion_date') else timezone.localdate()
    except ValueError:
        day = timezone.localdate()
    years = data.get('years')
    if kind == 'anniversary' and not years:
        start = getattr(person, 'contract_start_date', None)
        years = (day.year - start.year) if start and start < day else 5
    template = data.get('template') or None
    fields = {f: (_clean_text(data[f], f) if data.get(f) not in (None, '') else None)
              for f in ('eyebrow', 'headline', 'message')}
    preview = render_data(row, kind=kind, person=person, years=years, day=day, template=template, **fields)
    if kind == 'commend' and not preview['headline']:
        preview['headline'] = 'Nội dung tuyên dương'
    return person, kind, day, years, preview


def _sample_person():
    from types import SimpleNamespace

    return SimpleNamespace(pk=0, full_name='Nguyễn Văn An', contract_start_date=None)


def run_due(now=None):
    """Vòng mỗi phút (telegram_tick): tạo + gửi thiệp tự động hôm nay đã tới giờ, gửi thiệp đã hẹn."""
    from app.models import GreetingCard
    from app.services.people import staff_profiles

    if not tables_ready():
        return {}
    from app.services.invite_telegram import can_deliver

    if not can_deliver():  # công tắc «Bật bot gửi tin» tắt / chưa có bot nào → không tạo, không gửi
        return {'off': True}
    now = now or timezone.now()
    today = timezone.localdate(now)
    row = get_settings()
    created = 0
    due_kinds = [k for k in AUTO_KINDS if type_config(row, k)['enabled']
                 and now >= send_moment(row, k, today)]
    if due_kinds:
        for person in staff_profiles(active=True).only('id', 'date_of_birth', 'contract_start_date'):
            for kind, years in occasions_for(person, today):
                if kind not in due_kinds:
                    continue
                _, made = GreetingCard.objects.get_or_create(
                    auto_key=auto_key(kind, person.pk, today),
                    defaults={'kind': kind, 'person_id': person.pk, 'occasion_date': today, 'years': years},
                )
                created += int(made)
    sent = 0
    candidates = GreetingCard.objects.filter(status='scheduled', occasion_date=today).values_list(
        'pk', 'kind', 'send_at')
    for pk, kind, send_at in list(candidates):
        if kind in AUTO_KINDS and not type_config(row, kind)['enabled'] and not send_at:
            continue
        if now >= send_moment(row, kind, today, send_at):
            sent += int(send_card(pk))
    # Thiệp tuyên dương hẹn ngày cũ mà chưa gửi được (máy chủ tắt) — vẫn gửi; thiệp tự động ngày cũ thì thôi.
    for pk in list(GreetingCard.objects.filter(status='scheduled', kind='commend', send_at__lte=now,
                                               occasion_date__lt=today).values_list('pk', flat=True)):
        sent += int(send_card(pk))
    return {'created': created, 'sent': sent}
