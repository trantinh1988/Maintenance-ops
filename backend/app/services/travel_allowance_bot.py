"""Gửi phiếu công tác phí qua bot (Telegram / Zalo) cho từng nhân viên (người dùng chốt 2026-12-17).

- Tin = ẢNH phiếu của chính người đó (Pillow, cùng font Báo cáo tổng hợp `work_report_image`): bảng xoay dòng = mục
  (Sáng, Chiều, Km, Tiền xăng, …) / cột = ngày, mỗi khối ≤ 7 ngày (phiếu tháng = nhiều khối xếp dọc), dòng không có
  số nào bị bỏ (trừ Sáng / Chiều / Km), cuối ảnh = Tổng tiền. Chữ ô = `cell_text` (mirror `travelModel.cellText`).
  Chú thích ảnh = kỳ + họ tên + tổng tiền. Không dựng / gửi được ảnh → tin chữ tóm tắt.
- Người nhận = hồ sơ nhân viên của phiếu hoặc tài khoản liên kết (`invite_telegram.chat_user`), theo kênh của họ:
  Telegram = sendPhoto (`announce_share.send_photo`); Zalo = link ảnh có chữ ký (`signed_media.work_report_url`,
  ảnh nằm trong cache 7 ngày) → `zalo_service.send_photo`.
- Gửi tay (`queue_send`, nút trên từng phiếu / «Gửi tất cả», quyền Sửa Công tác phí): luồng nền như thiệp mời
  (`RUN_INLINE` cho test). Nhật ký TelegramMessageLog source_type `travel_allowance`, source_id = hồ sơ,
  work_date = ngày đầu kỳ.
- Tự gửi (`run_due` trong `telegram_tick`): cài đặt `TravelAllowanceBotSettings` — vào thứ `weekday` lúc `send_time`,
  phiếu tuần trước (T2 → CN) của đội Kỹ thuật (+ Đội ngoài khi `include_external`); mỗi người một lần / tuần
  (source_type `travel_allowance_week`), lỡ ngày gửi bù ≤ `CATCH_UP_DAYS`, lỗi thử tối đa `MAX_FAILS` lần.
"""
from __future__ import annotations

import io
import logging
import threading
from datetime import date, datetime, timedelta

from django.core.cache import cache
from django.db import close_old_connections, connection
from django.utils import timezone

logger = logging.getLogger(__name__)

RUN_INLINE = False
SOURCE_MANUAL = 'travel_allowance'
SOURCE_WEEK = 'travel_allowance_week'
CATCH_UP_DAYS = 2
MAX_FAILS = 3
LOCK_KEY = 'travel_allowance_bot:run'
WEEKDAY_LABELS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']
DAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

ROWS = [
    ('morning', 'Sáng'), ('afternoon', 'Chiều'), ('km', 'Km'), ('fuel', 'Tiền xăng'),
    ('ot_weekday', 'Ngoài giờ NT'), ('ot_rest', 'Ngoài giờ CN'), ('travel', 'Di chuyển (quy đổi)'),
    ('site_pc', 'PC công trình'), ('lunch', 'PC cơm trưa'), ('night_pc', 'PC tăng ca đêm'),
    ('night_meal', 'Cơm tối'), ('province', 'CT tỉnh'),
]
ALWAYS_ROWS = {'morning', 'afternoon', 'km'}


def tables_ready():
    from app.models import TravelAllowanceBotSettings

    try:
        return TravelAllowanceBotSettings._meta.db_table in connection.introspection.table_names()
    except Exception:  # noqa: BLE001
        return False


def get_settings():
    from app.models import TravelAllowanceBotSettings

    if not tables_ready():
        return None
    row, created = TravelAllowanceBotSettings.objects.get_or_create(pk=1)
    if created:
        row.refresh_from_db()
    return row


def _moment(row, day):
    t = row.send_time if not isinstance(row.send_time, str) else datetime.strptime(row.send_time[:5], '%H:%M').time()
    return timezone.make_aware(datetime.combine(day, t))


def next_run(row, now=None):
    if row is None or not row.weekly_enabled:
        return None
    now = now or timezone.now()
    today = timezone.localdate(now)
    for add in range(0, 8):
        day = today + timedelta(days=add)
        if day.weekday() == row.weekday and _moment(row, day) > now:
            return _moment(row, day)
    return None


def serialize(row):
    if row is None:
        return {'ready': False}
    nxt = next_run(row)
    return {
        'ready': True,
        'weekly_enabled': row.weekly_enabled,
        'weekday': row.weekday,
        'send_time': (row.send_time.strftime('%H:%M') if hasattr(row.send_time, 'strftime') else str(row.send_time)[:5]),
        'include_external': row.include_external,
        'next_run': timezone.localtime(nxt).isoformat() if nxt else None,
        'updated_at': row.updated_at.isoformat() if row.updated_at else None,
    }


def apply(row, data, user):
    if 'weekly_enabled' in data:
        row.weekly_enabled = bool(data['weekly_enabled'])
    if 'include_external' in data:
        row.include_external = bool(data['include_external'])
    if 'weekday' in data:
        try:
            wd = int(data['weekday'])
        except (TypeError, ValueError):
            raise ValueError('Sai thứ gửi')
        if not 0 <= wd <= 6:
            raise ValueError('Sai thứ gửi')
        row.weekday = wd
    if 'send_time' in data:
        try:
            row.send_time = datetime.strptime(str(data['send_time'])[:5], '%H:%M').time()
        except ValueError:
            raise ValueError('Sai giờ gửi (HH:mm)')
    row.updated_by = user if getattr(user, 'pk', None) else None
    row.save()
    return row


# ---------------------------------------------------------------- chữ ô (mirror travelModel.cellText)

def _num(v):
    v = float(v or 0)
    text = f'{v:,.1f}'.rstrip('0').rstrip('.') if v % 1 else f'{int(round(v)):,}'
    return text.replace(',', '#').replace('.', ',').replace('#', '.')


def _hours(v):
    if not v:
        return ''
    v = round(float(v), 2)
    text = f'{v:.2f}'.rstrip('0').rstrip('.').replace('.', ',')
    return f'{text} giờ'


def money(v):
    return f'{_num(round(float(v or 0)))}đ'


def cell_text(key, day):
    if key == 'morning':
        return ', '.join(day['morning']) or day.get('am_label') or ''
    if key == 'afternoon':
        base = ', '.join(day['afternoon']) or day.get('pm_label') or ''
        ot = f"Tăng ca: {', '.join(day['ot_only'])}" if day['ot_only'] else ''
        pending = (f"Tăng ca chờ duyệt (chưa tính km): {', '.join(day['ot_pending'])}"
                   if day.get('ot_pending') else '')
        return ' · '.join(x for x in (base, ot, pending) if x)
    if key == 'km':
        if day['province']:
            if (day.get('override') or {}).get('mode') == 'province':
                return 'Công tác tỉnh'
            return 'CN nghỉ tại tỉnh' if day.get('province_rest') else 'Công tác tỉnh'
        if day['km'] is not None:
            return _num(day['km'])
        return 'Thiếu km' if day['missing'] else ''
    if key == 'fuel':
        return _num(day['fuel']) if day['fuel'] else ''
    if key == 'ot_weekday':
        return _hours(day['ot_weekday'])
    if key == 'ot_rest':
        return _hours(day['ot_rest'])
    if key == 'travel':
        return _hours(day['travel_equiv'])
    if key == 'province':
        return _num(day['province_amount']) if day['province_amount'] else ''
    value = day.get(key)
    return _num(value) if value else ''


def total_text(key, totals):
    if key == 'km':
        return f"{_num(totals['km'])} km"
    if key in ('ot_weekday', 'ot_rest'):
        return _hours(totals[key])
    if key == 'travel':
        return _hours(totals['travel_equiv'])
    if key in ('fuel', 'site_pc', 'lunch', 'night_pc', 'night_meal', 'province'):
        return money(totals[key]) if totals[key] else ''
    return ''


def _rows_for(person, labels=None):
    out = []
    for key, label in ROWS:
        label = (labels or {}).get(key, label)
        if key in ALWAYS_ROWS or any(cell_text(key, d) for d in person['days']):
            out.append((key, label))
    return out


# ---------------------------------------------------------------- ảnh

def _wrap(draw, text, font, width):
    lines = []
    for part in str(text or '').split('\n'):
        words = part.split(' ')
        cur = ''
        for w in words:
            trial = f'{cur} {w}'.strip()
            if not cur or draw.textlength(trial, font=font) <= width:
                cur = trial
            else:
                lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
    return lines


def render(person, d_from, d_to) -> bytes:
    """JPEG phiếu công tác của một người."""
    from PIL import Image, ImageDraw

    from app.services.work_report_image import BOLD, INK, LINE, MUTED, REGULAR, TITLE_BG, HEAD_BG, _font

    s = 2
    W = 1400
    LABEL_W, TOTAL_W, PAD = 200, 150, 30
    from app.services.travel_allowance import item_labels

    rows = _rows_for(person, item_labels())
    days = person['days']
    quiet = ('', 'Ngày nghỉ', 'Nghỉ lễ')
    chunks = [days[i:i + 7] for i in range(0, len(days), 7)]
    # Phiếu tháng: bỏ tuần không có gì (tuần chưa tới) — cột Tổng cộng nằm ở khối cuối còn lại
    chunks = [c for c in chunks if any(cell_text(k, d) not in quiet for k, _l in rows for d in c)] or chunks[:1]
    cell_font, label_font, head_font = _font(REGULAR, 19), _font(BOLD, 19), _font(BOLD, 19)
    line_h = 26
    probe = ImageDraw.Draw(Image.new('RGB', (10, 10)))

    blocks = []
    for ci, chunk in enumerate(chunks):
        last = ci == len(chunks) - 1
        day_w = (W - 2 * PAD - LABEL_W - TOTAL_W) / 7
        table = []
        for key, label in rows:
            cells = [_wrap(probe, cell_text(key, d), cell_font, (day_w - 16) * s) for d in chunk]
            total = total_text(key, person['totals']) if last else ''
            label_lines = _wrap(probe, label, label_font, (LABEL_W - 16) * s)
            height = max([len(c) for c in cells] + [len(label_lines), 1]) * line_h + 20
            table.append((key, label_lines, cells, total, height))
        blocks.append((chunk, day_w, table, last))

    title_h, head_h, foot_h = 130, 50, 110
    # Dòng đầu luôn có: phiếu chỉ gồm công tác phí (người dùng chốt 2026-12-17).
    notes = ['Chưa bao gồm chi phí thi công ngoài giờ']
    if person['totals'].get('missing_days'):
        notes.append(f"Còn {person['totals']['missing_days']} ngày thiếu km (chưa cộng tiền xăng)")
    if person['totals'].get('ot_pending_days'):
        notes.append(f"{person['totals']['ot_pending_days']} ngày Tăng ca chờ duyệt — chưa tính km")
    foot_h += max(0, len(notes) - 1) * 30
    height = title_h + sum(head_h + sum(r[4] for r in t) + 24 for _c, _w, t, _l in blocks) + foot_h
    img = Image.new('RGB', (W * s, int(height * s)), (255, 255, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W * s, title_h * s], fill=TITLE_BG)
    name = person['full_name'] + (f" · {person['employee_code']}" if person.get('employee_code') else '')
    d.text((PAD * s, 24 * s), f'Phiếu công tác · {name}', font=_font(BOLD, 38), fill=(255, 255, 255))
    d.text((PAD * s, 82 * s), f'{d_from:%d/%m/%Y} – {d_to:%d/%m/%Y}', font=_font(REGULAR, 24), fill=(219, 234, 254))

    y = title_h
    for chunk, day_w, table, last in blocks:
        d.rectangle([0, y * s, W * s, (y + head_h) * s], fill=HEAD_BG)
        for i, day in enumerate(chunk):
            dd = date.fromisoformat(day['date'])
            x = PAD + LABEL_W + day_w * i + 8
            color = (220, 38, 38) if dd.weekday() == 6 or day.get('day_kind') == 'holiday' else MUTED
            d.text((x * s, (y + 14) * s), f'{DAY_SHORT[dd.weekday()]} {dd:%d/%m}', font=head_font, fill=color)
        if last:
            d.text(((W - PAD) * s, (y + 14) * s), 'Tổng cộng', font=head_font, fill=MUTED, anchor='ra')
        y += head_h
        for key, label_lines, cells, total, rh in table:
            if key == 'km':
                d.rectangle([0, y * s, W * s, (y + rh) * s], fill=(248, 250, 252))
            for li, text in enumerate(label_lines):
                d.text((PAD * s, (y + 10 + li * line_h) * s), text, font=label_font, fill=INK)
            for i, lines in enumerate(cells):
                x = PAD + LABEL_W + day_w * i + 8
                for li, text in enumerate(lines):
                    color = (217, 119, 6) if text in ('Thiếu km',) else (
                        MUTED if text in ('Ở công ty', 'Ngày nghỉ', 'Nghỉ lễ') else INK)
                    d.text((x * s, (y + 10 + li * line_h) * s), text, font=cell_font, fill=color)
            if total:
                d.text(((W - PAD) * s, (y + 10) * s), total, font=label_font, fill=INK, anchor='ra')
            y += rh
            d.line([(PAD * s, y * s), ((W - PAD) * s, y * s)], fill=LINE, width=s)
        y += 24

    d.text((PAD * s, (y + 20) * s), 'Tổng tiền công tác phí', font=_font(BOLD, 28), fill=INK)
    d.text(((W - PAD) * s, (y + 14) * s), money(person['totals']['amount']), font=_font(BOLD, 40),
           fill=TITLE_BG, anchor='ra')
    for i, note in enumerate(notes):
        d.text((PAD * s, (y + 62 + i * 30) * s), note, font=_font(REGULAR, 20),
               fill=MUTED if i == 0 else (217, 119, 6))
    out = img.resize((W, int(height)), Image.LANCZOS)
    buf = io.BytesIO()
    out.save(buf, 'JPEG', quality=90, optimize=True)
    return buf.getvalue()


# ---------------------------------------------------------------- gửi

def _caption(person, d_from, d_to):
    import html
    return (f'🧾 <b>Phiếu công tác {d_from:%d/%m} – {d_to:%d/%m/%Y}</b>\n'
            f"{html.escape(person['full_name'])} · Tổng: <b>{money(person['totals']['amount'])}</b>")


def _text(person, d_from, d_to):
    t = person['totals']
    lines = [_caption(person, d_from, d_to), f"Km: {_num(t['km'])} · Tiền xăng: {money(t['fuel'])}"]
    from app.services.travel_allowance import item_labels

    names = {**item_labels(), 'province': 'CT tỉnh'}
    for key in ('site_pc', 'lunch', 'night_pc', 'night_meal', 'province'):
        label = names[key]
        if t[key]:
            lines.append(f'{label}: {money(t[key])}')
    return '\n'.join(lines)


def _deliver(target, person, d_from, d_to):
    from app.services import messaging, signed_media
    from app.services.announce_share import send_photo, zalo_caption

    try:
        image = render(person, d_from, d_to)
    except Exception:  # noqa: BLE001
        logger.warning('travel allowance image failed', exc_info=True)
        image = b''
    channel = messaging.channel_of(target)
    caption = _caption(person, d_from, d_to)
    if image and channel == messaging.CHANNEL_ZALO:
        url = signed_media.work_report_url(image)
        chat = messaging.zalo_chat_of(target) if url else None
        if url and chat is not None:
            from app.services import zalo_service

            zrow = zalo_service.get_settings()
            result = zalo_service.send_photo(zrow, chat.chat_id, url, zalo_caption(caption)[:1000]) if zrow else {'ok': False}
            if result.get('ok'):
                return
    elif image and channel == messaging.CHANNEL_TELEGRAM and target.telegram_chat_id:
        from app.services.telegram_service import bot_token, get_settings as tg_settings

        send_photo(bot_token(tg_settings()), target.telegram_chat_id, image, caption, filename='phieu-cong-tac.jpg')
        return
    messaging.send_to(target, _text(person, d_from, d_to), kind='work')


def _log(user, status, detail, source_type, profile_id, d_from):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_SCHEDULED, status=status, detail=detail,
               source_type=source_type, source_id=profile_id, work_date=d_from)
    except Exception:  # noqa: BLE001
        logger.warning('travel allowance bot log failed', exc_info=True)


def targets(people):
    """{hồ sơ id: User nhận tin hoặc None}."""
    from app.models import User
    from app.services.invite_telegram import chat_user

    users = {u.id: u for u in User.objects.filter(pk__in=[p['user_id'] for p in people])}
    return {p['user_id']: chat_user(users.get(p['user_id'])) for p in people}


def send_person(person, d_from, d_to, source_type=SOURCE_MANUAL, target=None):
    """Gửi phiếu của một người. Trả (ok, lỗi)."""
    if target is None:
        target = targets([person]).get(person['user_id'])
    label = f"Phiếu công tác {d_from:%d/%m} – {d_to:%d/%m/%Y} · {person['full_name']}"
    if target is None:
        _log(None, 'skipped', f'{label}: chưa liên kết Telegram / Zalo', source_type, person['user_id'], d_from)
        return False, 'Chưa liên kết Telegram / Zalo.'
    try:
        _deliver(target, person, d_from, d_to)
    except Exception as exc:  # noqa: BLE001
        _log(target, 'failed', f'{label}: {exc}', source_type, person['user_id'], d_from)
        return False, str(exc)
    _log(target, 'sent', label, source_type, person['user_id'], d_from)
    return True, ''


def plan_send(d_from, d_to, team='tech', user_ids=None):
    """(sheet, people có thể gửi, tên chưa liên kết)."""
    from app.services.travel_allowance import build_sheet

    sheet = build_sheet(date_from=d_from, date_to=d_to, team=team, user_ids=user_ids)
    tg = targets(sheet['people'])
    ready = [p for p in sheet['people'] if tg.get(p['user_id'])]
    missing = [p['full_name'] for p in sheet['people'] if not tg.get(p['user_id'])]
    return sheet, ready, missing, tg


def _send_all(people, tg, d_from, d_to, source_type):
    sent = failed = 0
    for p in people:
        ok, _err = send_person(p, d_from, d_to, source_type, target=tg.get(p['user_id']))
        sent += int(ok)
        failed += int(not ok)
    return {'sent': sent, 'failed': failed}


def _thread_run(people, tg, d_from, d_to):
    try:
        _send_all(people, tg, d_from, d_to, SOURCE_MANUAL)
    except Exception:  # noqa: BLE001
        logger.exception('travel allowance send thread failed')
    finally:
        close_old_connections()
        connection.close()


def queue_send(d_from, d_to, team='tech', user_ids=None):
    """Gửi tay: trả {queued, missing} ngay, gửi ở luồng nền."""
    _sheet, ready, missing, tg = plan_send(d_from, d_to, team, user_ids)
    if ready:
        if RUN_INLINE:
            _send_all(ready, tg, d_from, d_to, SOURCE_MANUAL)
        else:
            threading.Thread(target=_thread_run, args=(ready, tg, d_from, d_to), daemon=False,
                             name='travel-allowance-send').start()
    return {'queued': len(ready), 'names': [p['full_name'] for p in ready], 'missing': missing}


# ---------------------------------------------------------------- tự gửi hằng tuần

def last_week(day):
    monday = day - timedelta(days=day.weekday())
    start = monday - timedelta(days=7)
    return start, start + timedelta(days=6)


def _already(profile_id, d_from):
    from app.models import TelegramMessageLog

    qs = TelegramMessageLog.objects.filter(source_type=SOURCE_WEEK, source_id=profile_id, work_date=d_from)
    if qs.filter(status='sent').exists():
        return True
    return qs.filter(status__in=('failed', 'skipped')).count() >= MAX_FAILS


def run_due(now=None):
    from app.services.invite_telegram import can_deliver

    row = get_settings()
    if row is None or not row.weekly_enabled:
        return {}
    if not can_deliver():
        return {'off': True}
    now = now or timezone.now()
    today = timezone.localdate(now)
    send_day = None
    for back in range(0, CATCH_UP_DAYS + 1):
        day = today - timedelta(days=back)
        if day.weekday() == row.weekday and now >= _moment(row, day):
            send_day = day
            break
    if send_day is None:
        return {}
    d_from, d_to = last_week(send_day)
    done_key = f'{LOCK_KEY}:done:{d_from.isoformat()}'
    if cache.get(done_key) or not cache.add(LOCK_KEY, 1, 900):
        return {}
    result = {'sent': 0, 'failed': 0}
    try:
        for team in ['tech'] + (['external'] if row.include_external else []):
            _sheet, _ready, _missing, tg = plan_send(d_from, d_to, team)
            todo = [p for p in _sheet['people'] if not _already(p['user_id'], d_from)]
            r = _send_all(todo, tg, d_from, d_to, SOURCE_WEEK)
            result['sent'] += r['sent']
            result['failed'] += r['failed']
        if not result['failed']:
            cache.set(done_key, 1, (CATCH_UP_DAYS + 2) * 86400)  # đã gửi hết: khỏi dựng lại phiếu mỗi phút
    finally:
        cache.delete(LOCK_KEY)
    return result
