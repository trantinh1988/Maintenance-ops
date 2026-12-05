"""Nút bấm trên tin Telegram: người phụ trách cập nhật việc của Bảng công việc ngay trong chat.

Dự án có cơ chế riêng (tiến độ Công việc, Đã làm hôm nay, Chờ nghiệm thu): telegram_project_actions.

Trình tự giống thẻ việc trên Bảng công việc:
    Chờ thực hiện --[▶️ Đang làm]--> Đang làm --[✅ Hoàn thành → Xác nhận]--> Hoàn thành

Server là nguồn sự thật. Mỗi lần bấm đọc lại StaffTask (khóa dòng), kiểm tra đúng người được
giao và đúng bước, nên nút cũ, bấm lặp, hai máy bấm cùng lúc hay callback_data bị sửa tay đều
không đổi được dữ liệu ngoài bước hợp lệ tiếp theo. Việc đã Hoàn thành không bao giờ bị đổi lại.

Telegram có thể gửi lại cùng một update (webhook trả lỗi / timeout): update_id được ghi vào
cache, lần sau bỏ qua.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import re
import urllib.error
import urllib.request
from datetime import datetime
from typing import NamedTuple

from django.conf import settings as django_settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from app.models import StaffTask, TelegramMessageLog, User

logger = logging.getLogger(__name__)

WEBHOOK_PATH = '/api/telegram/webhook/'
ALLOWED_UPDATES = ['message', 'callback_query']
UPDATE_SEEN_TTL = 2 * 24 * 3600

ACT_START = 's'
ACT_DONE = 'd'
ACT_CONFIRM = 'c'
ACT_BACK = 'b'
ACT_INFO = 'i'
ACT_PHOTO = 'p'
ACT_NOTE = 'g'
ACT_DAY = 'w'
# <loại>:<thao tác>:<id>:<số thứ tự trong tin> — tối đa ~20 byte (Telegram cho 64).
# st = StaffTask (4 loại phiếu) · pt = tiến độ Công việc dự án · pw = Đã làm hôm nay · pj = Chờ nghiệm thu.
# ph = phiên gửi ảnh / ghi chú (ph:x = Xong). Thao tác p / g trên st / pt = mở phiên ảnh / ghi chú
# (telegram_photos); w trên st = Đã làm hôm nay. ot = phiên làm ngoài giờ (telegram_overtime).
# Chữ hoa chỉ dùng cho ot: (hết chữ thường) — ot:E, ot:C, ot:A.
# tv = phiếu di chuyển (telegram_travel, lệnh /dichuyen) — xử lý trước luồng ảnh nên không vướng chữ p / g.
CALLBACK_RE = re.compile(r'^(st|pt|pw|pj|ph|ot|tv|bd):([a-zA-Z]):(\d{1,10}):(\d{1,3})$')
# Thao tác có thể ghi dữ liệu (ghi nhật ký kind=action).
WRITE_ACTIONS = {'s', 'c', 'h', 't', 'w'}

NOT_YOURS = 'Bạn không được giao việc này.'
NOT_STARTED = 'Việc chưa bắt đầu. Bấm «Đang làm» trước, sau đó mới Hoàn thành.'
NOT_STARTED_DAY = 'Việc chưa bắt đầu. Bấm «Đang làm» trước, sau đó mới xác nhận ngày làm.'


# ---------------------------------------------------------------- webhook

def webhook_secret(row):
    """Secret gửi kèm setWebhook. Suy ra từ SECRET_KEY + token nên không cần lưu, đổi token là đổi secret."""
    from app.services.telegram_service import bot_token

    token = bot_token(row)
    if not token:
        return ''
    key = (django_settings.SECRET_KEY or '').encode('utf-8')
    return hmac.new(key, f'telegram-webhook:{token}'.encode('utf-8'), hashlib.sha256).hexdigest()


def verify_webhook_secret(row, header_value):
    expected = webhook_secret(row)
    if not expected or not header_value:
        return False
    return hmac.compare_digest(expected.encode('utf-8'), str(header_value).encode('utf-8'))


def webhook_url(row):
    from app.services.telegram_service import app_base_url

    base = app_base_url(row)
    return f'{base}{WEBHOOK_PATH}' if base else ''


def webhook_info(row):
    from app.services.telegram_service import bot_token, telegram_api

    expected = webhook_url(row)
    token = bot_token(row)
    info = {}
    if token:
        info = telegram_api(token, 'getWebhookInfo').get('result') or {}
    current = info.get('url') or ''
    last_error_at = info.get('last_error_date')
    return {
        'url': current,
        'expected_url': expected,
        'active': bool(current) and current == expected,
        'mode': 'webhook' if current else 'polling',
        'pending_update_count': int(info.get('pending_update_count') or 0),
        'last_error_message': info.get('last_error_message') or '',
        'last_error_at': (
            datetime.fromtimestamp(last_error_at, tz=timezone.get_current_timezone()).isoformat()
            if last_error_at else None
        ),
    }


def probe_webhook(url, timeout=10):
    """Gọi thử địa chỉ webhook không kèm secret: bản có webhook trả 403.

    Địa chỉ trỏ sang máy chạy bản cũ (404) hay không tới được thì Telegram cũng không giao update,
    trong khi getUpdates đã bị tắt — nên chặn trước khi setWebhook.
    """
    request = urllib.request.Request(url, data=b'{}', headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=timeout):
            code = 200
    except urllib.error.HTTPError as exc:
        code = exc.code
    except Exception as exc:
        raise RuntimeError(f'Không gọi được {url}: {exc}') from exc
    if code == 403:
        return
    if code == 404:
        raise RuntimeError(f'{url} trả 404: máy chủ ở địa chỉ này chưa chạy bản có webhook. Kiểm tra «Địa chỉ ứng dụng trong tin» hoặc deploy bản mới.')
    raise RuntimeError(f'{url} trả mã {code}, không phải endpoint webhook của ứng dụng.')


def set_webhook(row):
    from app.services.telegram_service import bot_token, telegram_api

    token = bot_token(row)
    if not token:
        raise RuntimeError('Chưa có token bot')
    url = webhook_url(row)
    if not url.startswith('https://'):
        raise RuntimeError('Telegram chỉ gọi webhook qua HTTPS. Nhập «Địa chỉ ứng dụng trong tin» dạng https://… rồi Lưu.')
    from app import webhook_guard
    webhook_guard.reset('telegram')  # bỏ lệnh chặn gửi sai secret cũ (gồm cả lượt thử của chính máy chủ)
    probe_webhook(url)
    telegram_api(token, 'setWebhook', {
        'url': url,
        'secret_token': webhook_secret(row),
        'allowed_updates': ALLOWED_UPDATES,
        'max_connections': 10,
        'drop_pending_updates': False,
    })
    return webhook_info(row)


def delete_webhook(row):
    from app.services.telegram_service import bot_token, telegram_api

    token = bot_token(row)
    if not token:
        raise RuntimeError('Chưa có token bot')
    # Giữ update đang chờ để poll_once nhận tiếp (không mất lượt bấm).
    telegram_api(token, 'deleteWebhook', {'drop_pending_updates': False})
    return webhook_info(row)


def claim_update(update_id):
    """True nếu update này chưa xử lý. Dùng cache.add (nguyên tử trên Redis)."""
    if update_id is None:
        return True
    try:
        return bool(cache.add(f'tg:update:{int(update_id)}', 1, UPDATE_SEEN_TTL))
    except Exception:
        logger.warning('telegram update dedupe cache unavailable', exc_info=True)
        return True


def handle_update(row, update):
    """Một update từ webhook hoặc getUpdates. Không raise: lỗi chỉ ghi log."""
    if not isinstance(update, dict) or not claim_update(update.get('update_id')):
        return False
    from app.services.telegram_health import mark_update_received
    mark_update_received()
    try:
        if update.get('callback_query'):
            handle_callback(row, update['callback_query'])
            return True
        if update.get('message'):
            from app.services.telegram_photos import (
                handle_note_message,
                handle_photo_message,
                is_note_message,
                is_photo_message,
            )
            from app.services.telegram_service import handle_start_message
            if is_photo_message(update['message']):
                from app.services.telegram_overtime import handle_photo_message as handle_overtime_photo
                handled = handle_overtime_photo(row, update['message'])
                if handled is not None:
                    return handled
                return handle_photo_message(row, update['message'])
            if (update['message'].get('text') or '') and not update['message']['text'].startswith('/'):
                from app.services.telegram_overtime import handle_text_message as handle_overtime_text
                handled = handle_overtime_text(row, update['message'])
                if handled is not None:
                    return handled
            from app.services.telegram_travel import handle_command as handle_travel_command, is_command
            if is_command(update['message'].get('text')):
                return handle_travel_command(row, update['message'])
            from app.services import bot_doc_search
            if (bot_doc_search.is_telegram_command(update['message'].get('text'))
                    or bot_doc_search.takes_telegram_text(update['message'])):
                return bot_doc_search.handle_telegram(row, update['message'])
            if is_note_message(update['message']):
                return handle_note_message(row, update['message'])
            return handle_start_message(row, update['message'])
    except Exception:
        logger.exception('telegram update failed id=%s', update.get('update_id'))
    return False


# ---------------------------------------------------------------- bàn phím

def _label(n, text):
    return f'{n}. {text}' if n else text


def day_state(task):
    """Ngày hôm nay của việc trên lịch phân công: none (không có lịch) · todo · done (đã xác nhận) · last (ngày cuối)."""
    from app.models import WorkDailyNote
    from app.services.staff_task_service import work_dates_for_tasks

    today = timezone.localdate()
    scheduled = work_dates_for_tasks([task]).get((task.source_type, task.source_id), [])
    if today.isoformat() not in scheduled:
        return 'none'
    if today.isoformat() == scheduled[-1]:
        return 'last'
    done = WorkDailyNote.objects.filter(
        source_type=task.source_type, source_id=task.source_id, work_date=today, done_at__isnull=False,
    ).exists()
    return 'done' if done else 'todo'


def _task_rows(task, n, *, confirming=False, day=None):
    """Hai tầng + dòng OT: nút chính rộng · nút phụ ngắn (Hoàn thành / Ghi chú / Ảnh) · ⏱ Làm ngoài giờ."""
    rows = _work_rows(task, n, confirming=confirming, day=day)
    if rows and not confirming:
        from app.services.telegram_overtime import task_button
        overtime = task_button(task, n)
        if overtime:
            rows.append([overtime])
    return rows


def _work_rows(task, n, *, confirming=False, day=None):
    data = lambda act: f'st:{act}:{task.id}:{n}'  # noqa: E731
    button = lambda text, act: {'text': text, 'callback_data': data(act)}  # noqa: E731
    photo = button('📷 Ảnh', ACT_PHOTO)
    note = button('📝 Ghi chú', ACT_NOTE)
    if task.status == StaffTask.STATUS_ASSIGNED:
        return [[button(_label(n, '▶️ Bắt đầu làm'), ACT_START)], [note, photo]]
    if task.status == StaffTask.STATUS_IN_PROGRESS:
        if confirming:
            late = late_plan_end(task)
            if late is None:
                return [[
                    button(_label(n, '✔️ Xác nhận hoàn thành'), ACT_CONFIRM),
                    button('↩️ Để sau', ACT_BACK),
                ]]
            # Bấm sau giờ kết thúc kế hoạch (2026-11-13): bot không nhận giờ / người làm — xong đúng giờ kế hoạch
            # thì chốt tại đây, làm muộn hơn thì mở web (hộp Xác nhận hoàn thành) để nhập giờ thực tế.
            rows = [[button(_label(n, f'✔️ Xong đúng giờ kế hoạch {late:%H:%M %d/%m}'), ACT_CONFIRM)]]
            later = _complete_later_url(task)
            second = [{'text': '⏱ Xong muộn hơn → mở web', 'url': later}] if later else []
            rows.append(second + [button('↩️ Để sau', ACT_BACK)])
            return rows
        finish = button('✅ Hoàn thành', ACT_DONE)
        if day == 'todo':
            return [[button(_label(n, '🗓️ Đã làm hôm nay'), ACT_DAY)], [finish, note, photo]]
        if day == 'done':
            return [[button(_label(n, '☑️ Hôm nay đã làm'), ACT_INFO)], [finish, note, photo]]
        return [[button(_label(n, '✅ Hoàn thành'), ACT_DONE)], [note, photo]]
    if task.status == StaffTask.STATUS_DONE:
        from app.services.telegram_photos import within_grace
        done = button(_label(n, '☑️ Đã hoàn thành'), ACT_INFO)
        # Vừa hoàn thành: còn 120 phút để gửi ảnh giai đoạn Hoàn thành.
        return [[done], [photo]] if within_grace(task.completed_at) else [[done]]
    return []


def late_plan_end(task, now=None):
    """Giờ kết thúc kế hoạch (giờ địa phương) nếu đã qua — xác nhận lúc này dùng giờ kế hoạch (services/work_completion)."""
    from app.services import work_completion as wc

    try:
        obj = wc.get_source(task.source_type, task.source_id)
        planned = wc.planned_end_of(task.source_type, obj)
    except Exception:
        return None
    if not planned:
        return None
    if timezone.is_naive(planned):
        planned = timezone.make_aware(planned, timezone.get_current_timezone())
    if planned >= (now or timezone.now()):
        return None
    return timezone.localtime(planned)


def _complete_later_url(task):
    """Bảng công việc mở sẵn hộp Xác nhận hoàn thành — chỉ khi địa chỉ ứng dụng là https (Telegram yêu cầu)."""
    from urllib.parse import urlencode

    from app.services.telegram_service import app_base_url, get_settings

    base = app_base_url(get_settings())
    if not base.startswith('https://'):
        return ''
    query = urlencode({'source_type': task.source_type, 'source_id': task.source_id, 'complete': 1})
    return f'{base}/tasks?{query}'


def _render(user, entries, *, confirming=None):
    """entries [(loại, id, số thứ tự)] → inline_keyboard theo trạng thái hiện tại trong DB."""
    from app.services.telegram_project_actions import Renderer

    st_ids = [obj_id for prefix, obj_id, _n in entries if prefix == 'st']
    tasks = StaffTask.objects.in_bulk(st_ids) if st_ids else {}
    project_rows = Renderer(user, entries, confirming)
    rows = []
    for prefix, obj_id, n in entries:
        is_confirming = confirming == (prefix, obj_id)
        if prefix == 'st':
            task = tasks.get(obj_id)
            if task is not None:
                day = day_state(task) if task.status == StaffTask.STATUS_IN_PROGRESS else None
                rows.extend(_task_rows(task, n, confirming=is_confirming, day=day))
        else:
            rows.extend(project_rows.rows(prefix, obj_id, n, is_confirming))
    rows.extend(project_rows.tail())
    return {'inline_keyboard': rows}


def _actionable(task):
    return task is not None and task.source_type != StaffTask.SOURCE_PROJECT and task.status in StaffTask.OPEN_STATUSES


def _open_task(user, kind, source_id):
    from app.services.staff_task_service import sync_source, task_subject_ids

    if kind == StaffTask.SOURCE_PROJECT:
        return None
    subjects = task_subject_ids(user)
    lookup = StaffTask.objects.filter(
        source_type=kind, source_id=source_id, assignee_id__in=subjects, status__in=StaffTask.OPEN_STATUSES,
    )
    task = lookup.order_by('-id').first()
    if task is None:
        # Bảng công việc tạo StaffTask khi đồng bộ; tin có thể đi trước lần đồng bộ đó.
        sync_source(kind, source_id)
        task = lookup.order_by('-id').first()
    return task


def keyboard_for_items(user, items, *, numbered=True):
    """reply_markup cho các việc người nhận cập nhật được. None nếu không có nút nào."""
    from app.services.telegram_project_actions import entries_for_item

    from app.services.messaging import reachable

    if user is None or not reachable(user):
        return None
    entries = []
    for index, item in enumerate(items, 1):
        n = index if numbered else 0
        kind = item.get('kind')
        role = item.get('role')
        try:
            if kind == StaffTask.SOURCE_PROJECT:
                entries.extend(entries_for_item(user, int(item.get('source_id')), role, n))
                continue
            if role not in ('lead', 'both'):
                continue
            task = _open_task(user, kind, int(item.get('source_id')))
        except Exception:
            logger.warning('telegram keyboard lookup failed item=%s', item, exc_info=True)
            continue
        if _actionable(task):
            entries.append(('st', task.id, n))
    if not entries:
        return None
    markup = _render(user, entries)
    return markup if markup['inline_keyboard'] else None


def _entries_from_message(message):
    """Các nút đang có trên tin (giữ đúng thứ tự, số thứ tự cũ)."""
    markup = (message or {}).get('reply_markup') or {}
    order = []
    seen = set()
    for row in markup.get('inline_keyboard') or []:
        for button in row or []:
            match = CALLBACK_RE.match(str(button.get('callback_data') or ''))
            # Nút OT dựng lại từ việc (st / pt), không phải một mục riêng.
            if not match or match.group(1) == 'ot':
                continue
            key = (match.group(1), int(match.group(3)))
            if key in seen:
                continue
            seen.add(key)
            order.append((key[0], key[1], int(match.group(4))))
    return order


# ---------------------------------------------------------------- xử lý bấm nút

def _active_user(chat_id):
    if chat_id is None:
        return None
    from app.services import zalo_bridge
    if zalo_bridge.is_ref(chat_id):
        # Chat ảo Zalo: người đã liên kết với đúng chat Zalo đó (zalo_service._linked_user cùng luật).
        from app.services import zalo_service
        if not zalo_service.tables_ready():
            return None
        from app.models import ZaloChat
        record = ZaloChat.objects.select_related('user').filter(chat_id=zalo_bridge.zalo_id(chat_id)).first()
        return zalo_service._linked_user(record) if record is not None else None
    try:
        int(chat_id)
    except (TypeError, ValueError):
        return None
    user = User.objects.filter(telegram_chat_id=chat_id).first()
    if user is None or getattr(user, 'is_terminated', False) or (user.status or '') != 'active':
        return None
    return user


def _done_text(task):
    when = timezone.localtime(task.completed_at).strftime('%H:%M %d/%m/%Y') if task.completed_at else ''
    suffix = f' lúc {when}' if when else ''
    return f'Việc đã hoàn thành{suffix}. Không thay đổi gì thêm.'


class Outcome(NamedTuple):
    text: str
    alert: bool = False
    task: StaffTask | None = None
    confirming: bool = False
    changed: bool = False
    # Dự án: không có StaffTask, nên nói rõ đã tìm thấy đối tượng / đã ở trạng thái cuối.
    found: bool = False
    final: bool = False
    open_photo_session: bool = False
    source_type: str = ''
    source_id: int | None = None


def apply_action(user, task_id, action):
    """Áp một lần bấm và trả Outcome. Chỉ đổi dữ liệu khi đúng người và đúng bước kế tiếp."""
    from app.services.staff_task_service import (
        StaffTaskError,
        set_task_status,
        sync_source,
        task_subject_ids,
    )

    subjects = task_subject_ids(user)
    peek = StaffTask.objects.filter(pk=task_id).only('id', 'source_type', 'source_id', 'assignee_id').first()
    # Không nói việc có tồn tại hay không với người không được giao.
    if peek is None or peek.assignee_id not in subjects:
        return Outcome(NOT_YOURS, True)
    if peek.source_type == StaffTask.SOURCE_PROJECT:
        return Outcome('Dự án cập nhật trạng thái trên ứng dụng.', True)
    if action in (ACT_START, ACT_CONFIRM):
        # Phiếu nguồn có thể đã đóng / đổi người phụ trách trên web: đồng bộ trước khi đổi trạng thái,
        # để không mở lại sự cố đã xử lý xong hay ghi đè việc của người khác.
        sync_source(peek.source_type, peek.source_id)

    with transaction.atomic():
        task = StaffTask.objects.select_for_update().filter(pk=task_id).first()
        if task is None or task.assignee_id not in subjects:
            return Outcome(NOT_YOURS, True)
        status = task.status
        if status == StaffTask.STATUS_DONE:
            return Outcome(_done_text(task), action != ACT_INFO, task)
        if status == StaffTask.STATUS_HANDED_OVER:
            return Outcome('Việc đã bàn giao cho người khác.', True, task)
        if status == StaffTask.STATUS_CANCELLED:
            return Outcome('Việc đã hủy hoặc bạn không còn phụ trách phiếu này.', True, task)

        if action == ACT_DAY:
            return _mark_today(user, task)

        if action == ACT_START:
            if status == StaffTask.STATUS_IN_PROGRESS:
                return Outcome('Việc đang ở trạng thái Đang làm.', False, task)
            try:
                task = set_task_status(task, StaffTask.STATUS_IN_PROGRESS, actor=user)
            except StaffTaskError as exc:
                return Outcome(exc.message, True, task)
            return Outcome('Đã chuyển sang Đang làm.', False, task, changed=True)

        if action in (ACT_DONE, ACT_CONFIRM) and status != StaffTask.STATUS_IN_PROGRESS:
            return Outcome(NOT_STARTED, True, task)

        if action == ACT_DONE:
            late = late_plan_end(task)
            if late is not None:
                return Outcome(
                    f'Đã qua giờ kết thúc kế hoạch ({late:%H:%M %d/%m}). Xong đúng giờ đó → bấm «Xong đúng giờ '
                    'kế hoạch». Làm muộn hơn → mở web để nhập giờ hoàn thành và người làm.',
                    False, task, confirming=True,
                )
            return Outcome('Bấm «Xác nhận hoàn thành» để đóng phiếu ở trang nguồn.', False, task, confirming=True)

        if action == ACT_CONFIRM:
            try:
                task = set_task_status(task, StaffTask.STATUS_DONE, actor=user)
            except StaffTaskError as exc:
                return Outcome(exc.message, True, task)
            return Outcome('Đã hoàn thành. Phiếu nguồn đã cập nhật.', False, task, changed=True)

        if action == ACT_BACK:
            return Outcome('Chưa hoàn thành, việc vẫn Đang làm.', False, task)
        return Outcome(task.get_status_display(), False, task)


FALLBACK_TTL = 600


def _mark_today(user, task):
    """🗓️ Đã làm hôm nay = «Đã làm ngày này» của Bảng công việc. Ngày cuối phải bấm Hoàn thành."""
    from app.services.staff_task_service import StaffTaskError, mark_work_day

    if task.status != StaffTask.STATUS_IN_PROGRESS:
        return Outcome(NOT_STARTED_DAY, True, task)
    state = day_state(task)
    if state == 'last':
        return Outcome('Hôm nay là ngày làm cuối: bấm ✅ Hoàn thành để chốt phiếu.', True, task)
    if state == 'done':
        return Outcome('Hôm nay đã xác nhận đã làm. Không thay đổi gì thêm.', False, task)
    if state != 'todo':
        return Outcome('Hôm nay không có trong lịch phân công của việc.', True, task)
    today = timezone.localdate()
    try:
        mark_work_day(user, source_type=task.source_type, source_id=task.source_id, work_date=today, done=True)
    except StaffTaskError as exc:
        return Outcome(exc.message, True, task)
    return Outcome(f'Đã xác nhận đã làm hôm nay ({today.strftime("%d/%m")}).', False, task, changed=True)


def _answer(token, callback_id, text, alert, *, chat_id=None, fallback_key=''):
    from app.services.telegram_service import telegram_api

    try:
        telegram_api(token, 'answerCallbackQuery', {
            'callback_query_id': callback_id,
            'text': (text or '')[:190],
            'show_alert': bool(alert),
        }, timeout=10)
        return
    except Exception as exc:
        logger.warning('telegram answerCallbackQuery failed: %s', exc)
    # Lượt bấm quá hạn trả lời (nhận trễ): báo kết quả bằng tin thường, mỗi nội dung một lần.
    if not chat_id or not text:
        return
    try:
        first = cache.add(f'tg:fallback:{chat_id}:{fallback_key}:{hashlib.sha1(text.encode()).hexdigest()[:12]}',
                          1, FALLBACK_TTL)
    except Exception:
        first = True
    if first:
        try:
            body = telegram_api(token, 'sendMessage', {'chat_id': chat_id, 'text': text[:4000]}, timeout=10)
        except Exception:
            logger.warning('telegram callback fallback message failed', exc_info=True)
            return
        # Tin thay cho câu trả lời lượt bấm: tin tạm, tự xóa sau 1 phút.
        from app.services.telegram_cleanup import message_id_of, schedule_junk
        schedule_junk(chat_id, message_id_of(body))


def _refresh_keyboard(token, message, user, *, confirming=None):
    from app.services.telegram_service import telegram_api

    chat_id = ((message or {}).get('chat') or {}).get('id')
    message_id = (message or {}).get('message_id')
    if not chat_id or not message_id:
        return
    try:
        telegram_api(token, 'editMessageReplyMarkup', {
            'chat_id': chat_id,
            'message_id': message_id,
            'reply_markup': _render(user, _entries_from_message(message), confirming=confirming),
        }, timeout=10)
    except RuntimeError as exc:
        if 'not modified' not in str(exc):
            logger.warning('telegram editMessageReplyMarkup failed: %s', exc)


def _photo_callback(token, callback_id, user, chat, message, prefix, obj_id, action=ACT_PHOTO):
    """📷 Ảnh = mở phiên gửi ảnh cho việc; ✔️ Xong = chốt phiên. Không đổi trạng thái việc."""
    from app.services import telegram_photos

    chat_id = chat.get('id')
    try:
        if prefix == 'ph':
            text, alert = telegram_photos.close_session(token, chat_id, message.get('message_id')), False
        else:
            mode = 'note' if action == ACT_NOTE else 'photo'
            text, alert = telegram_photos.open_session(
                token, user, chat_id, prefix, obj_id, message.get('message_id'), mode=mode,
            )
    except Exception:
        logger.exception('telegram photo session failed %s#%s', prefix, obj_id)
        text, alert = 'Không mở được phiên gửi ảnh. Thử lại.', True
    _answer(token, callback_id, text, alert, chat_id=chat_id if alert else None, fallback_key=f'photo{obj_id}')


def handle_callback(row, callback):
    """Một lượt bấm nút. Zalo (services/zalo_bridge.py) gọi với row=None, chat ảo `zl:<id>` ở from / chat / id."""
    from app.services import zalo_bridge
    from app.services.telegram_service import _log, bot_token

    sender = callback.get('from') or {}
    if zalo_bridge.is_ref(sender.get('id')):
        if callback.get('id') != sender.get('id'):
            return
        from app.services.messaging import zalo_ready
        token = zalo_bridge.TOKEN if zalo_ready() else ''
    else:
        token = bot_token(row) if row is not None else ''
    if not token:
        return
    callback_id = callback.get('id')
    message = callback.get('message') or {}
    chat = message.get('chat') or {}
    match = CALLBACK_RE.match(str(callback.get('data') or ''))
    if not match:
        _answer(token, callback_id, 'Nút không hợp lệ.', True)
        return
    prefix, action, obj_id = match.group(1), match.group(2), int(match.group(3))
    # Tin việc chỉ gửi vào chat riêng: chat phải là chính người bấm.
    if chat.get('type') != 'private' or chat.get('id') != sender.get('id'):
        _answer(token, callback_id, 'Chỉ cập nhật việc trong chat riêng với bot.', True)
        return
    user = _active_user(sender.get('id'))
    if user is None:
        _answer(token, callback_id, 'Telegram này chưa liên kết với nhân viên đang làm việc. Liên kết lại ở trang Nhân viên.', True)
        _log(None, kind=TelegramMessageLog.KIND_ACTION, status=TelegramMessageLog.STATUS_FAILED,
             detail=f'Từ chối: chat {sender.get("id")} chưa liên kết ({prefix}#{obj_id})',
             source_type='', source_id=None)
        return

    from app.services.telegram_project_actions import HANDLERS

    if prefix == 'bd':
        # Ảnh trang tài liệu dưới câu trả lời tra cứu (services/bot_doc_search.py): obj_id = tài liệu, nhóm 4 = trang.
        from app.services.bot_doc_search import handle_page_callback
        handle_page_callback(token, callback_id, user, chat, obj_id, int(match.group(4)))
        return
    if prefix == 'tv':
        from app.services.telegram_travel import handle_callback as handle_travel
        handle_travel(token, callback_id, user, chat, message, action, obj_id)
        return
    if action in (ACT_PHOTO, ACT_NOTE) or prefix == 'ph':
        _photo_callback(token, callback_id, user, chat, message, prefix, obj_id, action)
        return
    if prefix == 'ot':
        from app.services.telegram_overtime import handle_callback as handle_overtime
        handle_overtime(token, callback_id, user, chat, message, action, obj_id, n=int(match.group(4)))
        return

    from app.middleware.current_user import get_current_user, set_current_user

    from app.services.telegram_cleanup import via_telegram

    handler = apply_action if prefix == 'st' else HANDLERS[prefix]
    previous_user = get_current_user()
    set_current_user(user)
    try:
        # Việc xong bằng nút Telegram: chờ 1 phút rồi mới dọn tin (người bấm kịp thấy kết quả).
        with via_telegram():
            outcome = handler(user, obj_id, action)
    except Exception:
        logger.exception('telegram task action failed %s#%s', prefix, obj_id)
        _answer(token, callback_id, 'Không cập nhật được việc. Thử lại hoặc mở Bảng công việc.', True)
        return
    finally:
        set_current_user(previous_user)
    task = outcome.task
    found = task is not None or outcome.found
    finished = outcome.final or (task is not None and task.status == StaffTask.STATUS_DONE)
    # Tin thay thế chỉ khi việc vừa đổi, hoặc bấm sai bước; bấm lặp / nút Đã hoàn thành thì không.
    worth_message = outcome.changed or (outcome.alert and action != ACT_INFO and not finished)
    _answer(
        token, callback_id, outcome.text, outcome.alert,
        chat_id=chat.get('id') if worth_message else None,
        fallback_key=f'{prefix}{obj_id}',
    )
    if action in WRITE_ACTIONS or not found:
        _log(
            user,
            kind=TelegramMessageLog.KIND_ACTION,
            status=TelegramMessageLog.STATUS_SENT if outcome.changed else TelegramMessageLog.STATUS_SKIPPED,
            detail=f'{"Cập nhật" if outcome.changed else "Không đổi"} {prefix}#{obj_id}: {outcome.text}',
            source_type=outcome.source_type or getattr(task, 'source_type', '') or '',
            source_id=outcome.source_id if outcome.source_id is not None else getattr(task, 'source_id', None),
        )
    if found and message:
        _refresh_keyboard(token, message, user, confirming=(prefix, obj_id) if outcome.confirming else None)
