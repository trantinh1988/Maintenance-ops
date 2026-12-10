"""Báo cáo tổng hợp tự gửi qua bot Telegram / Zalo (GĐ3, chủ app yêu cầu 2026-12-10).

Luật (một nguồn):
- Cài đặt singleton `WorkReportBotSettings` (bảng riêng, đọc qua `tables_ready()`): báo cáo **tuần** (kỳ = tuần
  trước, Thứ Hai → Chủ nhật; gửi vào thứ `weekly_weekday`, 0 = Thứ Hai) và / hoặc báo cáo **tháng** (kỳ = tháng
  trước; gửi ngày `monthly_day` 1–28), lúc `send_time`; `kinds` trống = mọi loại việc.
- Người nhận = tài khoản đăng nhập trong `recipient_ids` còn hoạt động và **có quyền Xem Báo cáo tổng hợp lúc gửi**.
  Mỗi người nhận một báo cáo dựng theo quyền của chính họ (`build_work_report(user)` — khối không có quyền bị bỏ,
  doanh thu chỉ khi có `repairs_revenue`). Kênh = kênh bot của người đó hoặc hồ sơ / tài khoản liên kết
  (`invite_telegram.chat_user` → `messaging.send_to`).
- Tin = chỉ số liệu (không file; chủ app chốt 2026-12-10): Telegram = bảng chữ đều cột <pre> (dòng = loại việc,
  cột Tổng · Xong · Chưa · Trễ · ĐH); Zalo (không có chữ đều cột) = một dòng / loại việc; cuối tin link mở đúng kỳ
  trên trang /work-report. Không có Nhận xét, việc cần chú ý, chú thích.
- Chạy trong `telegram_tick` (`run_due`): đúng ngày + đã qua giờ gửi → gửi; chống gửi trùng bằng
  TelegramMessageLog(source_type `work_report_week|month`, work_date = ngày đầu kỳ, user = người nhận, đã gửi).
  Máy chủ tắt đúng ngày gửi → gửi bù trong `CATCH_UP_DAYS` ngày sau. Lỗi gửi thử lại tối đa `MAX_FAILS` lần / kỳ.
- «Gửi thử cho tôi» (`send_test`) gửi ngay báo cáo kỳ gần nhất cho chính người bấm, không ghi mốc đã gửi.
"""
import html
import logging
from datetime import date, datetime, timedelta

from django.core.cache import cache
from django.db import connection
from django.utils import timezone

logger = logging.getLogger(__name__)

FREQUENCIES = ('day', 'week', 'month')
FREQ_LABELS = {'day': 'ngày', 'week': 'tuần', 'month': 'tháng'}
SOURCE_TYPES = {'day': 'work_report_day', 'week': 'work_report_week', 'month': 'work_report_month'}
WEEKDAY_LABELS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']
MAX_RECIPIENTS = 30
CATCH_UP_DAYS = 2
MAX_FAILS = 3
LOCK_KEY = 'work_report_bot:run'


class BotSettingsError(ValueError):
    pass


def tables_ready():
    from app.models import WorkReportBotSettings

    try:
        return WorkReportBotSettings._meta.db_table in connection.introspection.table_names()
    except Exception:
        return False


def get_settings():
    from app.models import WorkReportBotSettings

    if not tables_ready():
        return None
    row, created = WorkReportBotSettings.objects.get_or_create(pk=1)
    if created:
        row.refresh_from_db()  # send_time mặc định là chuỗi tới khi đọc lại
    return row


# ---------------------------------------------------------------- kỳ báo cáo

def period_for(freq, day: date):
    """Kỳ báo cáo gửi vào ngày `day`: hôm nay (báo cáo ngày), tuần trước (T2 → CN) hoặc tháng trước."""
    if freq == 'day':
        return day, day
    if freq == 'week':
        monday = day - timedelta(days=day.weekday())
        start = monday - timedelta(days=7)
        return start, start + timedelta(days=6)
    first = day.replace(day=1)
    end = first - timedelta(days=1)
    return end.replace(day=1), end


def send_day(row, freq, day: date) -> bool:
    if freq == 'day':
        return row.daily_enabled and not (row.daily_skip_sunday and day.weekday() == 6)
    if freq == 'week':
        return row.weekly_enabled and day.weekday() == row.weekly_weekday
    return row.monthly_enabled and day.day == row.monthly_day


def _moment(row, day: date, freq: str = 'week'):
    return timezone.make_aware(datetime.combine(day, row.daily_time if freq == 'day' else row.send_time))


def _enabled(row, freq) -> bool:
    return {'day': row.daily_enabled, 'week': row.weekly_enabled, 'month': row.monthly_enabled}[freq]


def next_run(row, freq, now=None):
    """Lần gửi kế tiếp (datetime có múi giờ) hoặc None khi tắt."""
    now = now or timezone.now()
    if not _enabled(row, freq):
        return None
    day = timezone.localdate(now)
    for offset in range(0, 62):
        d = day + timedelta(days=offset)
        if send_day(row, freq, d) and _moment(row, d, freq) > now:
            return _moment(row, d, freq)
    return None


# ---------------------------------------------------------------- cài đặt

def _recipient_ok(user):
    from app.permissions import user_has_module_action

    return (user is not None and user.status == 'active' and not user.is_terminated
            and user_has_module_action(user, 'work_report', 'view'))


def recipient_options():
    """Tài khoản đăng nhập có quyền Xem Báo cáo tổng hợp, kèm kênh bot (Telegram / Zalo / chưa liên kết)."""
    from app.models import User
    from app.services.invite_telegram import chat_user
    from app.services.messaging import channel_of
    from app.services.people import profile_q

    rows = []
    for u in User.objects.filter(status='active', is_terminated=False).exclude(profile_q()).order_by('full_name'):
        if not _recipient_ok(u):
            continue
        target = chat_user(u)
        rows.append({'id': u.id, 'name': u.full_name or u.username, 'role': u.role,
                     'linked': target is not None,
                     'channel': channel_of(target) if target is not None else None})
    return rows


def serialize(row, now=None):
    nxt = {f: next_run(row, f, now) for f in FREQUENCIES}
    return {
        'weekly_enabled': row.weekly_enabled,
        'weekly_weekday': row.weekly_weekday,
        'monthly_enabled': row.monthly_enabled,
        'monthly_day': row.monthly_day,
        'send_time': row.send_time.strftime('%H:%M'),
        'daily_enabled': row.daily_enabled,
        'daily_time': row.daily_time.strftime('%H:%M'),
        'daily_skip_sunday': row.daily_skip_sunday,
        'next_day': timezone.localtime(nxt['day']).isoformat() if nxt['day'] else None,
        'kinds': list(row.kinds or []),
        'recipient_ids': list(row.recipient_ids or []),
        'next_week': timezone.localtime(nxt['week']).isoformat() if nxt['week'] else None,
        'next_month': timezone.localtime(nxt['month']).isoformat() if nxt['month'] else None,
        'updated_at': row.updated_at.isoformat() if row.updated_at else None,
        'updated_by_name': (row.updated_by.full_name or row.updated_by.username) if row.updated_by_id else None,
    }


def _int(value, lo, hi, label):
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise BotSettingsError(f'{label} không hợp lệ.')
    if not lo <= n <= hi:
        raise BotSettingsError(f'{label} phải từ {lo} đến {hi}.')
    return n


def apply(row, data, user):
    from app.models import User
    from app.services.work_report import KINDS

    if 'weekly_enabled' in data:
        row.weekly_enabled = bool(data['weekly_enabled'])
    if 'weekly_weekday' in data:
        row.weekly_weekday = _int(data['weekly_weekday'], 0, 6, 'Thứ gửi báo cáo tuần')
    if 'monthly_enabled' in data:
        row.monthly_enabled = bool(data['monthly_enabled'])
    if 'monthly_day' in data:
        row.monthly_day = _int(data['monthly_day'], 1, 28, 'Ngày gửi báo cáo tháng')
    if 'send_time' in data:
        try:
            row.send_time = datetime.strptime(str(data['send_time'])[:5], '%H:%M').time()
        except ValueError:
            raise BotSettingsError('Giờ gửi không hợp lệ (HH:mm).')
    if 'daily_enabled' in data:
        row.daily_enabled = bool(data['daily_enabled'])
    if 'daily_skip_sunday' in data:
        row.daily_skip_sunday = bool(data['daily_skip_sunday'])
    if 'daily_time' in data:
        try:
            row.daily_time = datetime.strptime(str(data['daily_time'])[:5], '%H:%M').time()
        except ValueError:
            raise BotSettingsError('Giờ gửi báo cáo ngày không hợp lệ (HH:mm).')
    if 'kinds' in data:
        kinds = data['kinds'] or []
        if not isinstance(kinds, list) or any(k not in KINDS for k in kinds):
            raise BotSettingsError('Loại việc không hợp lệ.')
        row.kinds = [k for k in KINDS if k in kinds]
    if 'recipient_ids' in data:
        ids = data['recipient_ids'] or []
        if not isinstance(ids, list) or len(ids) > MAX_RECIPIENTS:
            raise BotSettingsError(f'Người nhận tối đa {MAX_RECIPIENTS} người.')
        try:
            ids = [int(v) for v in ids]
        except (TypeError, ValueError):
            raise BotSettingsError('Người nhận không hợp lệ.')
        users = {u.id: u for u in User.objects.filter(pk__in=ids)}
        bad = [users[i].full_name or users[i].username for i in ids if i in users and not _recipient_ok(users[i])]
        if bad:
            raise BotSettingsError('Chưa có quyền Xem Báo cáo tổng hợp: ' + ', '.join(bad[:5]) + '.')
        row.recipient_ids = [i for i in dict.fromkeys(ids) if i in users]
    if (row.daily_enabled or row.weekly_enabled or row.monthly_enabled) and not row.recipient_ids:
        raise BotSettingsError('Chọn ít nhất một người nhận trước khi bật gửi tự động.')
    row.updated_by = user if getattr(user, 'pk', None) else None
    row.save()
    return row


# ---------------------------------------------------------------- soạn tin

def _num(n) -> str:
    return f'{int(round(n or 0)):,}'.replace(',', '.')


def _delta(cur, prev, *, suffix='') -> str:
    if prev is None or cur is None or cur == prev:
        return ''
    diff = cur - prev
    arrow = '↑' if diff > 0 else '↓'
    return f' ({arrow}{_num(abs(diff))}{suffix})'


def _period_label(freq, d_from, d_to):
    if freq == 'day':
        return f'ngày {d_from:%d/%m/%Y}'
    if freq == 'month':
        return f'tháng {d_from.month:02d}/{d_from.year}'
    return f'tuần {d_from:%d/%m} – {d_to:%d/%m/%Y}'


def _money(n) -> str:
    """Doanh thu gọn: 1,4 tr · 850 nghìn · 2,35 tỷ."""
    n = float(n or 0)
    if n >= 1e9:
        val, unit = n / 1e9, 'tỷ'
    elif n >= 1e6:
        val, unit = n / 1e6, 'tr'
    else:
        return f'{_num(n / 1000)} nghìn' if n >= 1000 else f'{_num(n)} đ'
    text = f'{val:.2f}'.rstrip('0').rstrip('.').replace('.', ',')
    return f'{text} {unit}'


# Bảng chữ đều cột <pre> — chỉ dùng khi không dựng được ảnh bảng (services/work_report_image.py). Tên loại 8 ký tự
# + 6 cột số rộng 4 → 38 ký tự. Cột không chồng nhau, tại cuối kỳ: Tổng = Lịch + Làm + Xong + Trễ (quá hạn).
TABLE_NAMES = {'incident': 'Sự cố', 'repair': 'Sửa chữa', 'maintenance': 'Bảo trì',
               'construction': 'HM nhỏ', 'project': 'Dự án'}
TABLE_COLS = ('Tổng', 'Lịch', 'Làm', 'Xong', 'Trễ', 'ĐH')
TABLE_COPY_PAD = 4


def _table_lines(report: dict, freq: str) -> list:
    """Bảng số liệu (dòng = loại việc, cột = Tổng · Xong · Chưa xong · Quá hạn · Đúng hạn). Chủ app chốt 2026-12-10:
    chỉ bảng, không chú thích / so kỳ / doanh thu."""
    esc = lambda s: html.escape(str(s or ''), quote=False)  # noqa: E731
    head = f"{'':<8}" + ''.join(f' {c:>4}' for c in TABLE_COLS)
    rows = []
    for kind in report['kinds']:
        block = report['blocks'].get(kind)
        if not block:
            continue
        s = block['summary']
        st = s['status']
        rate = s.get('on_time_rate')
        cells = (st['total'], st['pending'], st['doing'], st['done'], st['overdue'],
                 '—' if rate is None else f'{rate}%')
        rows.append(f"{TABLE_NAMES[kind]:<8}" + ''.join(f' {str(c):>4}' for c in cells))
    if not rows:
        return ['Không có loại việc nào bạn được xem.']
    # Dòng tiêu đề thêm khoảng trắng cuối: nút «Sao chép» của Telegram nằm góc trên-phải khung, không che cột ĐH.
    table = [head + ' ' * TABLE_COPY_PAD, '─' * len(head), *rows]
    return ['<pre>' + esc(chr(10).join(table)) + '</pre>']


def compose(report: dict, freq: str, base_url: str = '', table: bool = False) -> str:
    """Tin HTML gọn (Telegram; Zalo tự đổi qua messaging.to_zalo_html). Chủ app chốt 2026-12-10: chỉ số liệu
    mỗi loại + link «Xem báo cáo đầy đủ» (bỏ Nhận xét, việc cần chú ý, chú thích).
    table=True (người nhận Telegram, chủ app chốt 2026-12-10): phần tóm tắt là bảng chữ đều cột <pre>;
    Zalo không có chữ đều cột nên giữ mỗi loại một dòng."""
    from app.services.work_report import KIND_LABELS

    esc = lambda s: html.escape(str(s or ''), quote=False)  # noqa: E731
    d_from = date.fromisoformat(report['from'])
    d_to = date.fromisoformat(report['to'])
    prev = ((report.get('previous') or {}).get('summary')) or {}
    head = f'📊 <b>Báo cáo {_period_label(freq, d_from, d_to)}</b>'
    if report.get('previous') and not table:  # bảng Telegram không có số so kỳ trước
        head += f' <i>(so với {FREQ_LABELS[freq]} trước)</i>'
    lines = [head]
    shown = 0
    if table:
        lines += _table_lines(report, freq)
        shown = -1  # bảng tự báo khi không có loại nào
    for kind in ([] if table else report['kinds']):
        block = report['blocks'].get(kind)
        if not block:
            continue
        shown += 1
        s = block['summary']
        st = s['status']  # tại cuối kỳ, không chồng nhau: tổng = xong + đang làm + lên lịch + quá hạn
        p = prev.get(kind) or {}
        unit = ' CT' if kind == 'maintenance' else ''
        parts = [f"{st['total']}{unit}" + (f" (gồm {st['carried']} từ trước)" if st.get('carried') else ''),
                 f"xong {st['done']}"]
        if st['doing']:
            parts.append(f"đang làm {st['doing']}")
        if st['pending']:
            parts.append(f"lên lịch {st['pending']}")
        if st['overdue']:
            parts.append(f"⚠️ quá hạn {st['overdue']}")
        if s.get('on_time_rate') is not None:
            parts.append(f"đúng hạn {s['on_time_rate']}%" + _delta(s['on_time_rate'], p.get('on_time_rate')))
        if kind == 'repair' and block.get('revenue') and block['revenue'].get('total'):
            parts.append(f"DT {_money(block['revenue']['total'])}")
        if kind == 'project' and block.get('avg_percent') is not None:
            plan = block.get('avg_planned')
            parts.append(f"tiến độ {block['avg_percent']}%" + (f' (KH {plan}%)' if plan is not None else ''))
        lines.append(f'<b>{esc(KIND_LABELS[kind])}</b>: ' + ' · '.join(parts))
    if not shown:
        lines.append('Không có loại việc nào bạn được xem.')
    if base_url:
        url = f"{base_url}/work-report?from={report['from']}&to={report['to']}&kinds={','.join(report['kinds'])}"
        lines += ['', f'<a href="{html.escape(url)}">Xem báo cáo đầy đủ</a>']
    return '\n'.join(lines)


def build_for(user, freq, d_from, d_to, kinds, today=None, now=None):
    from app.services.work_report import KINDS, build_work_report

    return build_work_report(user, d_from=d_from, d_to=d_to, kinds=list(kinds or KINDS),
                             today=today, now=now, compare=True)


def _base_url():
    from app.services.telegram_service import app_base_url, get_settings as tg_settings

    try:
        return app_base_url(tg_settings())
    except Exception:
        return ''


def _log(user, status, detail, freq, d_from, test=False):
    from app.models import TelegramMessageLog
    from app.services.telegram_service import _log as tg_log

    try:
        tg_log(user, kind=TelegramMessageLog.KIND_TEST if test else TelegramMessageLog.KIND_SCHEDULED,
               status=status, detail=detail, source_type='' if test else SOURCE_TYPES[freq],
               work_date=None if test else d_from)
    except Exception:
        logger.warning('work report bot log failed', exc_info=True)


def report_url(report, base_url):
    if not base_url:
        return ''
    return f"{base_url}/work-report?from={report['from']}&to={report['to']}&kinds={','.join(report['kinds'])}"


def _caption(report, freq, d_from, d_to, base_url, channel='telegram'):
    """Chú thích ảnh (chủ app chốt 2026-12-10): Telegram = tiêu đề, link đặt ở NÚT bấm dưới ảnh (`_link_button`);
    Zalo (caption chữ thường, không có nút) = tiêu đề + «Xem báo cáo đầy đủ: <đường link>» để bấm được."""
    title = f'Báo cáo {_period_label(freq, d_from, d_to)}'
    url = report_url(report, base_url)
    if channel == 'zalo':
        return f'📊 {title}' + (f'{chr(10)}Xem báo cáo đầy đủ: {url}' if url else '')
    return f'📊 <b>{html.escape(title)}</b>'


def _link_button(report, base_url):
    url = report_url(report, base_url)
    # Telegram chỉ nhận nút link http(s) công khai (localhost / IP nội bộ bị từ chối) → chỉ gắn khi https
    if not url.lower().startswith('https://'):
        return None
    return {'inline_keyboard': [[{'text': '📄 Xem báo cáo đầy đủ', 'url': url}]]}


def _image(report, freq, d_from, d_to):
    from app.services import work_report_image

    try:
        label = _period_label(freq, d_from, d_to)
        if d_from == d_to:  # báo cáo ngày: việc tính tới lúc gửi
            subtitle = f'Tính đến {timezone.localtime():%H:%M} · gồm việc từ trước chưa xong'
        else:
            subtitle = f'{d_from:%d/%m/%Y} – {d_to:%d/%m/%Y}'
        return work_report_image.render(report, f'Báo cáo {label}', subtitle)
    except Exception:
        logger.warning('work report image failed', exc_info=True)
        return b''


def _deliver(target, report, freq, d_from, d_to):
    """Gửi ảnh bảng số liệu + chú thích (tiêu đề, link) theo kênh của người nhận (chủ app chốt 2026-12-10: bảng
    dạng ảnh cho rõ). Không dựng / gửi được ảnh → tin chữ (`compose`). Lỗi → exception."""
    from app.services import messaging, signed_media
    from app.services.announce_share import send_photo, zalo_caption

    base_url = _base_url()
    image = _image(report, freq, d_from, d_to)
    channel = messaging.channel_of(target)
    if image and channel == messaging.CHANNEL_ZALO:
        url = signed_media.work_report_url(image)
        chat = messaging.zalo_chat_of(target) if url else None
        if url and chat is not None:
            from app.services import zalo_service

            zrow = zalo_service.get_settings()
            text = zalo_caption(_caption(report, freq, d_from, d_to, base_url, channel='zalo'))[:1000]
            result = zalo_service.send_photo(zrow, chat.chat_id, url, text) if zrow else {'ok': False}
            if result.get('ok'):
                return
    elif image and channel == messaging.CHANNEL_TELEGRAM and target.telegram_chat_id:
        from app.services.telegram_service import bot_token, get_settings as tg_settings

        send_photo(bot_token(tg_settings()), target.telegram_chat_id, image,
                   _caption(report, freq, d_from, d_to, base_url), filename='bao-cao.jpg',
                   reply_markup=_link_button(report, base_url))
        return
    messaging.send_to(target, compose(report, freq, base_url, table=channel == messaging.CHANNEL_TELEGRAM),
                      kind='work')


def send_report(user, freq, d_from, d_to, kinds, *, test=False, today=None, now=None):
    """Dựng + gửi báo cáo cho một tài khoản. Trả (ok, lỗi)."""
    from app.services.invite_telegram import chat_user

    target = chat_user(user)
    if target is None:
        _log(user, 'skipped', 'Báo cáo tổng hợp: chưa liên kết Telegram / Zalo', freq, d_from, test)
        return False, 'Chưa liên kết Telegram / Zalo.'
    report = build_for(user, freq, d_from, d_to, kinds, today=today, now=now)
    label = f'Báo cáo tổng hợp {_period_label(freq, d_from, d_to)}'
    try:
        _deliver(target, report, freq, d_from, d_to)
    except Exception as exc:
        _log(user, 'failed', f'{label}: {exc}', freq, d_from, test)
        return False, str(exc)
    _log(user, 'sent', label, freq, d_from, test)
    return True, ''


def send_test(user, freq, now=None):
    row = get_settings()
    now = now or timezone.now()
    d_from, d_to = period_for(freq, timezone.localdate(now))
    kinds = list(row.kinds or []) if row else []
    return send_report(user, freq, d_from, d_to, kinds, test=True, now=now)


# ---------------------------------------------------------------- vòng định kỳ

def _already(user_id, freq, d_from):
    from app.models import TelegramMessageLog

    qs = TelegramMessageLog.objects.filter(user_id=user_id, source_type=SOURCE_TYPES[freq], work_date=d_from)
    if qs.filter(status='sent').exists():
        return True
    return qs.filter(status__in=('failed', 'skipped')).count() >= MAX_FAILS


def run_due(now=None):
    """Vòng mỗi phút (telegram_tick): tới ngày + giờ gửi → gửi báo cáo kỳ vừa xong cho từng người nhận."""
    from app.models import User
    from app.services.invite_telegram import can_deliver

    row = get_settings()
    if row is None or not (row.daily_enabled or row.weekly_enabled or row.monthly_enabled) or not row.recipient_ids:
        return {}
    if not can_deliver():
        return {'off': True}
    now = now or timezone.now()
    today = timezone.localdate(now)
    jobs = []
    for freq in FREQUENCIES:
        # Báo cáo ngày chỉ gửi trong ngày đó (không gửi bù «hôm qua» vào hôm sau)
        for back in range(0, (0 if freq == 'day' else CATCH_UP_DAYS) + 1):
            day = today - timedelta(days=back)
            if send_day(row, freq, day) and now >= _moment(row, day, freq):
                d_from, d_to = period_for(freq, day)
                jobs.append((freq, d_from, d_to))
                break
    if not jobs or not cache.add(LOCK_KEY, 1, 600):
        return {}
    sent = failed = 0
    try:
        users = {u.id: u for u in User.objects.filter(pk__in=row.recipient_ids)}
        for freq, d_from, d_to in jobs:
            for uid in row.recipient_ids:
                user = users.get(uid)
                if not _recipient_ok(user) or _already(uid, freq, d_from):
                    continue
                ok, _ = send_report(user, freq, d_from, d_to, row.kinds, today=today, now=now)
                sent += int(ok)
                failed += int(not ok)
    finally:
        cache.delete(LOCK_KEY)
    return {'sent': sent, 'failed': failed}
