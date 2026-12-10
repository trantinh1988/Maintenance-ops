"""Thông báo GĐ3: gửi nhân viên qua bot (Telegram / Zalo), link công khai cho khách, nhắc HR trước dịp lễ (2026-11-27).

Người dùng chốt: khách nhận ảnh / link do người dùng tự đăng (không Zalo OA); nhân viên nhận qua bot theo kênh của
từng người (`messaging.channel_of`). Zalo (2026-12-04): ảnh bản nhân viên qua link có chữ ký, có hạn
(services/signed_media.py) + chú thích chữ thường; `AnnouncementSend.channel` ghi kênh đã gửi.

- **Ảnh poster** do trình duyệt dựng (SVG → JPEG 1080 × 1350, cùng bộ mẫu với trang) rồi tải lên
  `announcements/<id>/publish/` → `image_staff` (gửi Telegram) + `image_cust` (link công khai), lưu trong CSDL.
  Trang tự tải lại ảnh sau mỗi lần Lưu khi thông báo đã đăng link / đã gửi, nên ảnh luôn theo nội dung mới nhất.
- **Gửi Telegram** (`plan_send` → `queue_send` → luồng nền `process_queue`, như gửi thiệp mời): người nhận =
  hồ sơ nhân viên đang làm (`people.staff_profiles`), chat = chính hồ sơ hoặc tài khoản đăng nhập trỏ tới nó
  (`invite_telegram.chat_user`). Mỗi người một dòng `AnnouncementSend` (queued → sending → sent / failed), nhận
  việc bằng update queued → sending nên luồng gửi và `telegram_tick` không gửi trùng. Tin = ảnh (`sendPhoto`,
  multipart) + chú thích HTML (ngày nghỉ, đi làm lại, người trực, lời chúc). Không có ảnh = gửi chữ.
- **Link công khai** `<INVITE_PUBLIC_BASE_URL>/tb/<mã>` (frontend nginx 8081 chuyển vào
  `api/public/invite/tb/<mã>/`, nên tên miền thiệp không cần cấu hình thêm): trang HTML tĩnh do backend dựng
  (không JS, thẻ og:image cho Zalo / Facebook) + `poster.jpg`. Tắt / mã sai / chưa có ảnh = 404 như nhau.
- **Nhắc HR** (`run_due`, gọi trong `telegram_tick`, 08:00–20:00): dịp có ngày nghỉ trong `REMIND_STAGES` ngày tới
  mà chưa có thông báo «Đã chốt» → tin cho tài khoản có quyền Tạo thông báo (đã liên kết Telegram). Mỗi mốc
  một lần / người, chống gửi trùng bằng TelegramMessageLog(source_type='announce_remind', work_date=ngày dịp).
"""
import io
import json
import logging
import secrets
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import time as dtime
from html import escape

from django.db import close_old_connections, connection
from django.utils import timezone

from . import announcements as an

logger = logging.getLogger(__name__)

RUN_INLINE = False  # test: gửi ngay trong request
SEND_GAP_SECONDS = 0.06
MAX_IMAGE_BYTES = 5 * 1024 * 1024
CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
CODE_LENGTH = 10
REMIND_STAGES = (14, 5)  # nhắc khi còn ≤ 14 ngày, nhắc lại khi còn ≤ 5 ngày
REMIND_FROM = dtime(8, 0)
REMIND_UNTIL = dtime(20, 0)
MAX_REMIND_USERS = 20


class ShareError(ValueError):
    pass


def tables_ready():
    from app.models import AnnouncementSend

    try:
        return AnnouncementSend._meta.db_table in connection.introspection.table_names()
    except Exception:
        return False


# ---------------------------------------------------------------- ảnh poster + link công khai

def _jpeg(raw, label):
    from PIL import Image, UnidentifiedImageError

    if not raw:
        raise ShareError(f'Thiếu ảnh {label}.')
    if len(raw) > MAX_IMAGE_BYTES:
        raise ShareError(f'Ảnh {label} quá lớn (tối đa 5 MB).')
    try:
        img = Image.open(io.BytesIO(raw))
        fmt = img.format
        size = img.size
        img.verify()
    except (UnidentifiedImageError, OSError, ValueError):
        raise ShareError(f'Ảnh {label} không đọc được.')
    if fmt != 'JPEG' or max(size) > 2400:
        raise ShareError(f'Ảnh {label} phải là JPEG ≤ 2400 px.')
    return raw


def set_images(row, staff_raw, cust_raw):
    import hashlib

    row.image_staff = _jpeg(staff_raw, 'bản nhân viên')
    row.image_cust = _jpeg(cust_raw, 'bản khách hàng')
    row.image_version = hashlib.sha256(row.image_staff + row.image_cust).hexdigest()[:16]
    row.save(update_fields=['image_staff', 'image_cust', 'image_version'])


def ensure_code(row):
    from app.models import Announcement

    if row.public_code:
        return row.public_code
    for _ in range(20):
        code = ''.join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
        if not Announcement.objects.filter(public_code=code).exists():
            row.public_code = code
            row.save(update_fields=['public_code'])
            return code
    raise ShareError('Không tạo được mã link, thử lại.')


def public_url(row):
    from app.services.invite_events import public_base_url

    return f'{public_base_url()}/tb/{row.public_code}' if row.public_code else ''


def public_row(code):
    """Thông báo đang đăng link công khai theo mã (None = không có / đã tắt / chưa có ảnh)."""
    from app.models import Announcement

    code = (code or '').strip().lower()
    if not code or len(code) > 16:
        return None
    row = (Announcement.objects.defer('background', 'image_staff', 'image_cust')
           .filter(public_code=code, is_public=True).first())
    if row is None or not row.image_version:
        return None
    return row


def _day(label):
    return f"{label['dow']}, {label['full']}" if label else ''


def _span_text(row):
    if not row.start_date:
        return ''
    start = an.date_label(row.start_date)
    end = an.date_label(row.end_date or row.start_date)
    if start['iso'] == end['iso']:
        return f'Nghỉ ngày {_day(start)}'
    return f'Nghỉ từ {_day(start)} đến hết {_day(end)}'


def customer_text(row, link=''):
    """Lời nhắn gửi khách (Zalo / email) — chữ thường, không HTML."""
    from app.services.company_profile import get_profile

    c = row.content or {}
    company = getattr(get_profile(), 'name', '') or ''
    lines = [c.get('greet_cust') or an.GREET_CUST, '']
    lines.append(f'{company} xin thông báo: {row.title}.' if company else f'Thông báo: {row.title}.')
    span = _span_text(row)
    if span:
        lines.append(span + '.')
    if c.get('hotline'):
        lines.append(f'Hotline trực sự cố 24/7: {c["hotline"]}.')
    if c.get('note_cust'):
        lines.append(c['note_cust'])
    wish = ' '.join(w for w in (c.get('wish_cust') or []) if w)
    if wish:
        lines += ['', wish]
    if link:
        lines += ['', f'Xem thông báo: {link}']
    return '\n'.join(lines)


def public_page(row):
    """Trang công khai (HTML tĩnh, không JS): ảnh poster bản khách hàng + chữ để đọc / chép + tải ảnh."""
    from app.services.company_profile import get_profile

    c = row.content or {}
    company = getattr(get_profile(), 'name', '') or ''
    url = public_url(row)
    poster = f'{url}/poster.jpg?v={row.image_version}'
    span = _span_text(row)
    ret = an.date_label(row.return_date)
    hotline = c.get('hotline') or ''
    desc = ' · '.join(x for x in (span, f'Hotline 24/7: {hotline}' if hotline else '') if x) or row.title
    wish = ' '.join(w for w in (c.get('wish_cust') or []) if w)
    tel = ''.join(ch for ch in hotline if ch.isdigit() or ch == '+')
    facts = ''.join(f'<li>{escape(x)}</li>' for x in (
        span, f'Làm việc lại: {_day(ret)}' if ret and span else '', c.get('note_cust') or '',
    ) if x)
    hotline_html = f'<a class="hot" href="tel:{escape(tel)}">Hotline trực sự cố 24/7: <b>{escape(hotline)}</b></a>' if hotline else ''
    return f'''<!doctype html>
<html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(row.title)}</title>
<meta name="robots" content="noindex, nofollow">
<meta name="description" content="{escape(desc)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{escape(row.title)}">
<meta property="og:description" content="{escape(desc)}">
<meta property="og:image" content="{escape(poster)}">
<meta property="og:image:width" content="1080"><meta property="og:image:height" content="1350">
<meta property="og:url" content="{escape(url)}">
<style>
:root{{color-scheme:light}}*{{box-sizing:border-box}}
body{{margin:0;background:#f3f1ec;color:#1f2328;font:16px/1.55 -apple-system,"Segoe UI",Roboto,Arial,sans-serif}}
main{{max-width:560px;margin:0 auto;padding:16px 16px 40px}}
img{{display:block;width:100%;height:auto;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.12);background:#fff}}
h1{{font-size:20px;line-height:1.3;margin:20px 0 8px}}
ul{{margin:0 0 12px;padding-left:20px}}li{{margin:2px 0}}
.hot{{display:block;margin:12px 0;padding:12px 14px;border-radius:10px;background:#fff;color:#b3121b;text-decoration:none;border:1px solid #ead9d0}}
.wish{{font-style:italic;color:#5b5348}}
.dl{{display:inline-block;margin-top:12px;padding:10px 16px;border-radius:8px;background:#1f2328;color:#fff;text-decoration:none}}
footer{{margin-top:24px;font-size:13px;color:#7a746b}}
</style></head>
<body><main>
<img src="{escape(poster)}" alt="{escape(row.title)}" width="1080" height="1350">
<h1>{escape(row.title)}</h1>
<ul>{facts}</ul>
{hotline_html}
{f'<p class="wish">{escape(wish)}</p>' if wish else ''}
<a class="dl" href="{escape(poster)}" download="thong-bao.jpg">Tải ảnh thông báo</a>
<footer>{escape(company)}</footer>
</main></body></html>'''


# ---------------------------------------------------------------- gửi Telegram

def recipients(*, departments=None, person_ids=None):
    """Hồ sơ nhân viên đang làm, lọc theo phòng ban hoặc danh sách id."""
    from app.services.people import staff_profiles

    if person_ids is not None:
        return list(staff_profiles(active=True).filter(pk__in=list(person_ids)))
    if departments:
        return list(staff_profiles(active=True, departments=departments))
    return list(staff_profiles(active=True))


def chat_user(person):
    from app.services.invite_telegram import chat_user as resolve

    return resolve(person)


def plan_send(row, *, departments=None, person_ids=None, resend=False):
    """Phân loại cho hộp «Gửi qua bot»: gửi được / đã gửi / chưa liên kết Telegram lẫn Zalo."""
    from app.models import AnnouncementSend

    done = set(AnnouncementSend.objects.filter(announcement=row, status='sent').values_list('person_id', flat=True))
    send, already, missing = [], [], []
    for person in recipients(departments=departments, person_ids=person_ids):
        if chat_user(person) is None:
            missing.append(person)
        elif person.pk in done and not resend:
            already.append(person)
        else:
            send.append(person)
    return send, already, missing


def queue_send(row, people):
    from app.models import AnnouncementSend

    ids = []
    for person in people:
        obj, _ = AnnouncementSend.objects.get_or_create(announcement=row, person=person)
        AnnouncementSend.objects.filter(pk=obj.pk).update(status='queued', error='')
        ids.append(obj.pk)
    if not ids:
        return 0
    if RUN_INLINE:
        process_queue(ids)
    else:
        threading.Thread(target=_thread_run, args=(ids,), daemon=False, name='announce-send').start()
    return len(ids)


def _thread_run(ids):
    try:
        process_queue(ids)
    except Exception:
        logger.exception('announcement send thread failed')
    finally:
        close_old_connections()
        connection.close()


def _settings():
    from app.services.invite_telegram import _settings as invite_settings

    return invite_settings()


def _log(user, status, detail, row=None, source_type='announcement', work_date=None):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_EVENT, status=status, detail=detail,
               source_type=source_type, source_id=getattr(row, 'pk', None), work_date=work_date)
    except Exception:
        logger.warning('announcement telegram log failed', exc_info=True)


def caption(row):
    """Chú thích ảnh gửi nhân viên (HTML, ≤ 1024 ký tự theo giới hạn sendPhoto)."""
    c = row.content or {}
    lines = [f'📢 <b>{escape(row.title)}</b>']
    span = _span_text(row)
    if span:
        lines.append(escape(span))
    elif row.theme in an.THEMES:
        occ = an.date_label(an.occurrence(row.theme, row.year))
        if occ:
            lines.append(escape(_day(occ)))
    if row.return_date and span:
        lines.append(f'Đi làm lại: <b>{escape(_day(an.date_label(row.return_date)))}</b>')
    duty = [' · '.join(x for x in (d.get('name'), d.get('phone')) if x) for d in (c.get('duty') or [])]
    if duty:
        lines.append('Trực sự cố: ' + escape('; '.join(duty)))
    if c.get('note_staff'):
        lines.append(escape(c['note_staff']))
    wish = ' '.join(w for w in (c.get('wish_staff') or []) if w)
    if wish:
        lines += ['', f'<i>{escape(wish)}</i>']
    text = '\n'.join(lines)
    return text if len(text) <= 1000 else text[:990].rsplit('\n', 1)[0]


def send_photo(token, chat_id, image, text, *, filename='thong-bao.jpg', reply_markup=None):
    """sendPhoto multipart (Bot API) — urllib như telegram_service.telegram_api. `reply_markup` = dict nút bấm."""
    from app.services.telegram_service import TelegramNetworkError

    boundary = uuid.uuid4().hex
    parts = []
    fields = [('chat_id', str(chat_id)), ('caption', text), ('parse_mode', 'HTML')]
    if reply_markup:
        fields.append(('reply_markup', json.dumps(reply_markup, ensure_ascii=False)))
    for name, value in fields:
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode('utf-8'))
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="{filename}"\r\n'
        f'Content-Type: image/jpeg\r\n\r\n'.encode('utf-8') + bytes(image) + b'\r\n'
    )
    parts.append(f'--{boundary}--\r\n'.encode('utf-8'))
    request = urllib.request.Request(
        f'https://api.telegram.org/bot{token}/sendPhoto', data=b''.join(parts),
        headers={'Content-Type': f'multipart/form-data; boundary={boundary}'},
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            body = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode('utf-8', 'replace')
        try:
            detail = json.loads(raw).get('description') or raw
        except json.JSONDecodeError:
            detail = raw
        raise RuntimeError(detail[:400]) from exc
    except (urllib.error.URLError, OSError, ValueError) as exc:
        raise TelegramNetworkError(f'Không kết nối được Telegram (sendPhoto): {getattr(exc, "reason", exc)}'[:400]) from exc
    if not body.get('ok'):
        raise RuntimeError(body.get('description') or 'Telegram từ chối yêu cầu')
    return body


def zalo_caption(text):
    """Chú thích HTML (kiểu Telegram) → chữ thường cho caption ảnh Zalo (caption Zalo không đọc thẻ HTML)."""
    import re
    from html import unescape

    return unescape(re.sub(r'<[^>]+>', '', text or '')).strip()


def _deliver(row, settings_row, user):
    """Gửi theo kênh của người nhận. Trả kênh đã gửi ('telegram' | 'zalo').

    - Telegram: ảnh poster bản nhân viên (sendPhoto multipart) + chú thích HTML.
    - Zalo: sendPhoto chỉ nhận link https công khai → link ảnh có chữ ký, có hạn theo thông báo
      (services/signed_media.py) + chú thích chữ thường. Tên miền sự kiện không phải https / gửi ảnh lỗi
      → gửi chú thích dạng tin chữ (đủ ngày nghỉ, đi làm lại, người trực, lời chúc)."""
    from app.services import messaging, signed_media
    from app.services.telegram_service import bot_token

    text = caption(row)
    if messaging.channel_of(user) == messaging.CHANNEL_ZALO:
        url = signed_media.photo_url(row) if row.image_staff else ''
        chat = messaging.zalo_chat_of(user) if url else None
        if url and chat is not None:
            from app.services import zalo_service

            zrow = zalo_service.get_settings()
            result = zalo_service.send_photo(zrow, chat.chat_id, url, zalo_caption(text)[:1000]) if zrow else {'ok': False}
            if result.get('ok'):
                return messaging.CHANNEL_ZALO
            logger.info('announcement zalo photo failed, sending text: %s', result.get('error'))
        messaging.send_to(user, text, kind='event')
        return messaging.CHANNEL_ZALO
    if row.image_staff:
        send_photo(bot_token(settings_row), user.telegram_chat_id, row.image_staff, text)
    else:
        messaging.send_to(user, text, kind='event')
    return messaging.CHANNEL_TELEGRAM


def process_queue(ids=None):
    from app.models import Announcement, AnnouncementSend

    settings_row = _settings()
    qs = AnnouncementSend.objects.filter(status='queued')
    if ids is not None:
        qs = qs.filter(pk__in=ids)
    sent = 0
    cache = {}
    for send_id in list(qs.values_list('pk', flat=True)):
        if not AnnouncementSend.objects.filter(pk=send_id, status='queued').update(status='sending'):
            continue
        item = AnnouncementSend.objects.select_related('person').get(pk=send_id)
        if item.announcement_id not in cache:
            cache[item.announcement_id] = Announcement.objects.defer('background', 'image_cust').get(pk=item.announcement_id)
        row = cache[item.announcement_id]
        target = chat_user(item.person)
        if settings_row is None or target is None:
            reason = 'Bot nhắn tin đang tắt' if settings_row is None else 'Chưa liên kết Telegram / Zalo'
            AnnouncementSend.objects.filter(pk=send_id).update(status='failed', error=reason)
            _log(target or item.person, 'skipped', f'Thông báo {row.title}: {reason}', row)
            continue
        try:
            channel = _deliver(row, settings_row, target)
        except Exception as exc:
            msg = str(exc)[:200] or 'Lỗi gửi'
            AnnouncementSend.objects.filter(pk=send_id).update(status='failed', error=msg)
            _log(target, 'failed', f'Thông báo {row.title}: {msg}', row)
            continue
        AnnouncementSend.objects.filter(pk=send_id).update(
            status='sent', error='', sent_at=timezone.now(), send_count=item.send_count + 1, channel=channel,
        )
        _log(target, 'sent', f'Thông báo {row.title}' + (' (Zalo)' if channel == 'zalo' else ''), row)
        sent += 1
        if SEND_GAP_SECONDS and not RUN_INLINE:
            time.sleep(SEND_GAP_SECONDS)
    return sent


def send_stats(row):
    from django.db.models import Count

    from app.models import AnnouncementSend

    out = {'sent': 0, 'failed': 0, 'queued': 0}
    for item in AnnouncementSend.objects.filter(announcement=row).values('status').annotate(n=Count('id')):
        key = 'queued' if item['status'] in ('queued', 'sending') else item['status']
        out[key] = out.get(key, 0) + item['n']
    return out


# ---------------------------------------------------------------- nhắc HR trước dịp lễ

def remind_targets():
    """Tài khoản đăng nhập có quyền Tạo thông báo, còn làm, liên kết Telegram (qua chính nó hoặc hồ sơ)."""
    from app.models import User
    from app.permissions import user_has_module_action

    out = []
    for user in User.objects.filter(status='active', is_terminated=False):
        if not user.has_usable_password():
            continue
        try:
            allowed = user_has_module_action(user, 'announcements', 'create')
        except Exception:
            allowed = False
        if not allowed:
            continue
        target = chat_user(user)
        if target is not None and target.pk not in {t.pk for t in out}:
            out.append(target)
        if len(out) >= MAX_REMIND_USERS:
            break
    return out


def due_reminders(today):
    """[(theme, năm, ngày dịp, kỳ nghỉ, số ngày còn, mốc)] cần nhắc hôm nay."""
    from app.models import Announcement

    out = []
    for year in (today.year, today.year + 1):
        for key in an.DATED_THEMES:
            occ = an.occurrence(key, year)
            days = (occ - today).days
            if days < 0 or days > REMIND_STAGES[0]:
                continue
            span = an.holiday_span(key, year)
            if not span['start']:
                continue  # dịp không có ngày nghỉ (27/7, 24/11 chưa khai báo) không nhắc
            if Announcement.objects.filter(theme=key, year=year, status='ready').exists():
                continue
            stage = min(s for s in REMIND_STAGES if days <= s)
            out.append((key, year, occ, span, days, stage))
    return out


def reminder_text(key, year, occ, span, days, link):
    theme = an.THEMES[key]
    lines = [f'🗓️ <b>Sắp tới {escape(theme["name"])}</b> — còn {days} ngày ({escape(_day(an.date_label(occ)))})']
    start, end = an.date_label(span['start']), an.date_label(span['end'])
    lines.append(escape(f'Kỳ nghỉ dự kiến: {start["dm"]} → {end["dm"]}' if start['iso'] != end['iso'] else f'Nghỉ ngày {start["dm"]}'))
    if span['source'] == 'law':
        lines.append('⚠️ Mục Ngày lễ ở Chấm công chưa khai báo — đang tính theo Điều 112.')
    lines.append('Chưa có thông báo «Đã chốt» gửi nhân viên và khách hàng.')
    if link:
        lines.append(f'Tạo thông báo: {escape(link)}')
    return '\n'.join(lines)


def run_due(now=None):
    """Gọi mỗi phút từ telegram_tick: gửi nốt lượt gửi đang chờ + nhắc HR (08:00–20:00)."""
    from app.models import AnnouncementSend, TelegramMessageLog
    from app.services.messaging import send_to

    if not tables_ready():
        return {'reason': 'not_migrated'}
    out = {'queued': 0, 'remind': 0}
    if AnnouncementSend.objects.filter(status='queued').exists():
        out['queued'] = process_queue()
    settings_row = _settings()
    if settings_row is None:
        return out
    local = timezone.localtime(now or timezone.now())
    if not (REMIND_FROM <= local.time() < REMIND_UNTIL):
        return out
    due = due_reminders(local.date())
    if not due:
        return out
    base = (getattr(settings_row, 'app_base_url', '') or '').rstrip('/')
    targets = remind_targets()
    for key, year, occ, span, days, stage in due:
        source = f'announce_remind_{stage}'
        link = f'{base}/announcements?year={year}' if base else ''
        text = reminder_text(key, year, occ, span, days, link)
        for user in targets:
            if TelegramMessageLog.objects.filter(source_type=source, work_date=occ, user=user).exists():
                continue
            try:
                send_to(user, text, kind='event')
            except Exception as exc:
                _log(user, 'failed', f'Nhắc thông báo {an.THEMES[key]["name"]}: {exc}'[:300], source_type=source, work_date=occ)
                continue
            _log(user, 'sent', f'Nhắc thông báo {an.THEMES[key]["name"]} {year}', source_type=source, work_date=occ)
            out['remind'] += 1
    return out


def default_departments():
    """Phòng ban của hồ sơ nhân viên đang làm (cho hộp chọn)."""
    names = {}
    for person in recipients():
        dept = ' '.join((person.department or '').split())
        if dept:
            names[dept.casefold()] = dept
    return sorted(names.values(), key=str.casefold)

