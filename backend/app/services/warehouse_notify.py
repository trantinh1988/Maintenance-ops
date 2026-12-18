"""
Tin Telegram xác nhận mượn / trả / chuyển công cụ - dụng cụ cho nhân viên.

Bật / tắt bằng TelegramSettings.notify_warehouse. Gửi sau khi giao dịch kho đã commit; mọi lỗi chỉ ghi vào TelegramMessageLog,
không bao giờ làm hỏng thao tác xuất / trả (cùng nguyên tắc với tin phân công).
"""
from __future__ import annotations

import logging
from collections import OrderedDict

from django.db import transaction
from django.utils import timezone

from app.models import EquipmentMovement, TelegramMessageLog, User
from app.services import telegram_service as tg

logger = logging.getLogger(__name__)

SOURCE_TYPE = 'warehouse'
CONDITION_LABEL = {'good': 'Tốt', 'fair': 'Khá', 'damaged': 'Hư hỏng'}
DEST_LABEL = {
    EquipmentMovement.DEST_PROJECT: 'Dự án',
    EquipmentMovement.DEST_MAINTENANCE: 'Bảo trì',
    EquipmentMovement.DEST_INCIDENT: 'Sự cố',
    EquipmentMovement.DEST_CONSTRUCTION: 'Thi công',
    EquipmentMovement.DEST_REPAIR: 'Sửa chữa',
    EquipmentMovement.DEST_PERSONAL: 'Cá nhân',
}
# Danh sách «còn đang mượn» trong tin trả: hiện tối đa bấy nhiêu dòng
REMAINING_LIMIT = 10

_RELATED = (
    'asset', 'borrower', 'issued_by', 'received_by', 'project', 'building',
    'construction_work', 'target_repair', 'linked_repair',
)


def _queue(fn, *args):
    def _run():
        try:
            fn(*args)
        except Exception:
            logger.exception('telegram warehouse notify failed: %s', fn.__name__)

    transaction.on_commit(_run)


def queue_checkout_notice(movement_ids):
    if movement_ids:
        _queue(send_checkout_notice, list(movement_ids))


def queue_checkin_notice(movement_ids):
    if movement_ids:
        _queue(send_checkin_notice, list(movement_ids))


def queue_transfer_notice(movement_id, previous_holder_id):
    if movement_id:
        _queue(send_transfer_notice, movement_id, previous_holder_id)


def queue_extend_notice(movement_ids):
    if movement_ids:
        _queue(send_extend_notice, list(movement_ids))


def queue_work_done_notice(movement_ids):
    if movement_ids:
        _queue(send_work_done_notice, list(movement_ids))


def _settings():
    row = tg.get_settings()
    if not row.is_active or not row.notify_warehouse or not tg._any_channel(row):
        return None
    return row


def _recipient(user):
    """Chính nhân viên, hoặc tài khoản / hồ sơ đã liên kết có Telegram (liên kết tường minh)."""
    if user is None:
        return None
    linked_id = tg._resolve_lead_recipient(user)
    if linked_id and linked_id != user.id:
        return User.objects.filter(pk=linked_id).first() or user
    return user


def _dt(value):
    return timezone.localtime(value).strftime('%d/%m/%Y %H:%M') if value else ''


def _name(user):
    return (getattr(user, 'full_name', None) or getattr(user, 'username', None) or '').strip()


def _place(movement):
    from app.services.warehouse_service import resolve_movement_building_name

    place = resolve_movement_building_name(movement)
    if not place and movement.project_id and movement.project:
        place = movement.project.name
    if movement.destination_type == EquipmentMovement.DEST_PERSONAL:
        return 'Cá nhân'
    label = DEST_LABEL.get(movement.destination_type, '')
    place = place or movement.purpose_label or ''
    return f'{label} · {place}' if label and place else (place or label or '—')


def _asset_text(movement):
    asset = movement.asset
    code = getattr(asset, 'asset_code', '') or ''
    name = getattr(asset, 'name', '') or ''
    return f'{tg._h(code)} — {tg._h(name)}' if code else tg._h(name)


def _group_by_borrower(movements):
    grouped = OrderedDict()
    for movement in movements:
        grouped.setdefault(movement.borrower_id, []).append(movement)
    return grouped


def _load(ids):
    return list(
        EquipmentMovement.objects.filter(pk__in=ids).select_related(*_RELATED).order_by('id')
    )


def _deliver(row, user, text, source_id):
    return tg._deliver(
        row, _recipient(user), text,
        kind=TelegramMessageLog.KIND_WAREHOUSE,
        source_type=SOURCE_TYPE,
        source_id=source_id,
    )


def checkout_message(movements):
    first = movements[0]
    dues = {m.expected_return_at for m in movements}
    lines = [
        '📦 <b>Xác nhận mượn công cụ - dụng cụ</b>',
        f'🧾 Phiếu mượn: {tg._h(first.slip_code or first.code)}',
        f'📍 Nơi dùng: {tg._h(_place(first))}',
        f'📅 Ngày mượn: {_dt(first.checkout_at)}',
    ]
    if len(dues) == 1 and first.expected_return_at:
        lines.append(f'⏰ Hạn trả: {_dt(first.expected_return_at)}')
    if first.issued_by_id:
        lines.append(f'👷 Người xuất kho: {tg._h(_name(first.issued_by))}')
    lines += ['', f'<b>Thiết bị ({len(movements)}):</b>']
    for m in movements:
        extra = []
        if m.condition_out and m.condition_out != 'good':
            extra.append(CONDITION_LABEL.get(m.condition_out, m.condition_out))
        if len(dues) > 1 and m.expected_return_at:
            extra.append(f'hạn {_dt(m.expected_return_at)}')
        suffix = f' ({tg._h(", ".join(extra))})' if extra else ''
        lines.append(f'• {_asset_text(m)}{suffix}')
    note = (first.handover_notes_out or '').strip()
    if note:
        lines.append(f'📝 Ghi chú: {tg._h(tg._clip(note, 300))}')
    lines += ['', 'Kiểm tra đủ thiết bị; nếu sai hãy báo ngay cho thủ kho.']
    return '\n'.join(lines)


def _return_outcome(movement):
    if movement.replace_flag:
        return 'Hỏng, chờ thay thế'
    if movement.damage_flag:
        if movement.linked_repair_id:
            return f'Hư hỏng, đã lập phiếu sửa chữa #{movement.linked_repair_id}'
        return 'Hư hỏng'
    return CONDITION_LABEL.get(movement.condition_in or 'good', movement.condition_in or '')


def _remaining_lines(borrower_id):
    open_rows = list(
        EquipmentMovement.objects
        .filter(borrower_id=borrower_id, status=EquipmentMovement.STATUS_OPEN, asset__status='active')
        .select_related('asset')
        .order_by('expected_return_at', 'id')
    )
    if not open_rows:
        return ['', 'Không còn công cụ - dụng cụ nào đang mượn.']
    now = timezone.now()
    lines = ['', f'<b>Còn đang mượn ({len(open_rows)}):</b>']
    for m in open_rows[:REMAINING_LIMIT]:
        due = ''
        if m.expected_return_at:
            due = f' · hạn {_dt(m.expected_return_at)}'
            if m.expected_return_at < now:
                due += ' ⚠️ quá hạn'
        lines.append(f'• {_asset_text(m)}{due}')
    if len(open_rows) > REMAINING_LIMIT:
        lines.append(f'… và {len(open_rows) - REMAINING_LIMIT} thiết bị khác')
    return lines


def checkin_message(movements):
    first = movements[0]
    lines = [
        '✅ <b>Xác nhận trả công cụ - dụng cụ</b>',
        f'🧾 Phiếu trả: {tg._h(first.return_slip_code or first.code)}',
        f'📅 Ngày trả: {_dt(first.actual_return_at)}',
    ]
    if first.received_by_id:
        lines.append(f'👷 Người nhận kho: {tg._h(_name(first.received_by))}')
    lines += ['', f'<b>Đã nhận lại ({len(movements)}):</b>']
    for m in movements:
        lines.append(f'• {_asset_text(m)} ({tg._h(_return_outcome(m))})')
    lines += _remaining_lines(first.borrower_id)
    return '\n'.join(lines)


def send_checkout_notice(movement_ids):
    row = _settings()
    if row is None:
        return 0
    sent = 0
    for _borrower_id, rows in _group_by_borrower(_load(movement_ids)).items():
        if _deliver(row, rows[0].borrower, checkout_message(rows), rows[0].id):
            sent += 1
    return sent


def send_checkin_notice(movement_ids):
    row = _settings()
    if row is None:
        return 0
    sent = 0
    for _borrower_id, rows in _group_by_borrower(_load(movement_ids)).items():
        if _deliver(row, rows[0].borrower, checkin_message(rows), rows[0].id):
            sent += 1
    return sent


def transfer_messages(movement, previous_holder):
    """(tin cho người giữ mới, tin cho người giữ cũ hoặc None)."""
    holder_changed = previous_holder is not None and previous_holder.id != movement.borrower_id
    head = [
        f'📦 Thiết bị: {_asset_text(movement)}',
        f'📍 Nơi dùng: {tg._h(_place(movement))}',
    ]
    if movement.expected_return_at:
        head.append(f'⏰ Hạn trả: {_dt(movement.expected_return_at)}')
    if holder_changed:
        to_new = [
            '🔁 <b>Nhận bàn giao công cụ - dụng cụ</b>',
            f'👤 Từ: {tg._h(_name(previous_holder))}',
            *head,
            '',
            'Thiết bị đã chuyển sang tên bạn; khi xong việc hãy trả lại kho.',
        ]
        to_old = [
            '🔁 <b>Đã chuyển công cụ - dụng cụ</b>',
            f'📦 Thiết bị: {_asset_text(movement)}',
            f'👤 Người giữ mới: {tg._h(_name(movement.borrower))}',
            '',
            'Bạn không còn phải trả thiết bị này.',
        ]
        return '\n'.join(to_new), '\n'.join(to_old)
    return '\n'.join(['📍 <b>Đổi nơi dùng công cụ - dụng cụ</b>', *head]), None


def send_transfer_notice(movement_id, previous_holder_id):
    row = _settings()
    if row is None:
        return 0
    movement = EquipmentMovement.objects.filter(pk=movement_id).select_related(*_RELATED).first()
    if movement is None:
        return 0
    previous = User.objects.filter(pk=previous_holder_id).first() if previous_holder_id else None
    to_new, to_old = transfer_messages(movement, previous)
    sent = int(bool(_deliver(row, movement.borrower, to_new, movement.id)))
    if to_old:
        sent += int(bool(_deliver(row, previous, to_old, movement.id)))
    return sent


def extend_message(movements):
    first = movements[0]
    lines = [
        '⏰ <b>Gia hạn trả công cụ - dụng cụ</b>',
        f'⏰ Hạn trả mới: {_dt(first.expected_return_at)}',
        f'📍 Nơi dùng: {tg._h(_place(first))}',
        '',
        f'<b>Thiết bị ({len(movements)}):</b>',
        *[f'• {_asset_text(m)}' for m in movements],
    ]
    return '\n'.join(lines)


def work_done_message(movements):
    first = movements[0]
    lines = [
        '📦 <b>Việc đã xong — nhớ trả công cụ - dụng cụ</b>',
        f'📍 {tg._h(_place(first))}',
        '',
        f'<b>Bạn đang giữ ({len(movements)}):</b>',
        *[f'• {_asset_text(m)}' for m in movements],
        '',
        'Hãy trả về kho, hoặc báo thủ kho chuyển sang việc tiếp theo nếu còn dùng.',
    ]
    return '\n'.join(lines)


def _send_grouped(movement_ids, build):
    row = _settings()
    if row is None:
        return 0
    sent = 0
    for _borrower_id, rows in _group_by_borrower(_load(movement_ids)).items():
        if _deliver(row, rows[0].borrower, build(rows), rows[0].id):
            sent += 1
    return sent


def send_extend_notice(movement_ids):
    return _send_grouped(movement_ids, extend_message)


def send_work_done_notice(movement_ids):
    rows = [m for m in _load(movement_ids) if m.status == EquipmentMovement.STATUS_OPEN]
    return _send_grouped([m.id for m in rows], work_done_message)


# ---------- Nhắc trả hằng ngày ----------
REMINDER_SOURCE = 'warehouse_reminder'


def warehouse_settings():
    """Dòng cài đặt kho, hoặc None khi CSDL chưa có bảng (worker chạy code mới trước khi migrate)."""
    from django.db import connection
    from app.models import WarehouseSettings

    try:
        if WarehouseSettings._meta.db_table not in connection.introspection.table_names():
            return None
        row, _created = WarehouseSettings.objects.get_or_create(pk=1)
        return row
    except Exception:
        logger.exception('warehouse settings unavailable')
        return None


def reminder_enabled():
    row = warehouse_settings()
    return bool(row and row.reminder_enabled)


def reminder_message(items, holding_count):
    from app.services.warehouse_attention import ATTENTION_LABELS, ATTENTION_OVERDUE

    lines = [
        '🔔 <b>Nhắc trả công cụ - dụng cụ</b>',
        f'Bạn đang giữ {holding_count} thiết bị, trong đó {len(items)} cần trả hoặc báo thủ kho:',
        '',
    ]
    for m, codes in items[:REMAINING_LIMIT]:
        reason = (
            f'quá hạn {_dt(m.expected_return_at)}' if ATTENTION_OVERDUE in codes
            else ', '.join(ATTENTION_LABELS[c].lower() for c in codes)
        )
        lines.append(f'• {_asset_text(m)} · {tg._h(_place(m))} · {tg._h(reason)}')
    if len(items) > REMAINING_LIMIT:
        lines.append(f'… và {len(items) - REMAINING_LIMIT} thiết bị khác')
    lines += ['', 'Nếu còn cần dùng, hãy báo thủ kho gia hạn hoặc chuyển phiếu.']
    return '\n'.join(lines)


def run_due_reminders(now=None):
    """
    Gọi mỗi phút trong telegram_tick. Từ giờ gửi việc trở đi, mỗi người mượn có thiết bị
    quá hạn / việc đã xong nhận tối đa một tin mỗi ngày. Mặc định tắt (WarehouseSettings).
    """
    from app.services.warehouse_attention import (
        ATTENTION_HOLDER_INACTIVE, attention_codes, incident_statuses, open_movements_qs,
    )

    now = now or timezone.now()
    row = _settings()
    if row is None or not reminder_enabled():
        return {'sent': 0, 'reason': 'off'}
    local = timezone.localtime(now)
    send_at = row.send_time
    if send_at and (local.hour, local.minute) < (send_at.hour, send_at.minute):
        return {'sent': 0, 'reason': 'waiting'}
    today = local.date()
    reminded = set(
        TelegramMessageLog.objects.filter(source_type=REMINDER_SOURCE, work_date=today)
        .values_list('user_id', flat=True)
    )
    rows = list(open_movements_qs())
    incidents = incident_statuses(rows)
    by_borrower = OrderedDict()
    for m in rows:
        by_borrower.setdefault(m.borrower_id, []).append(m)
    sent = 0
    for _borrower_id, movements in by_borrower.items():
        flagged = []
        for m in movements:
            codes = [
                c for c in attention_codes(m, now=now, incident_status=incidents.get(m.work_context_id))
                if c != ATTENTION_HOLDER_INACTIVE
            ]
            if codes:
                flagged.append((m, codes))
        if not flagged:
            continue
        recipient = _recipient(movements[0].borrower)
        if recipient is None or recipient.id in reminded:
            continue
        reminded.add(recipient.id)
        if tg._deliver(
            row, recipient, reminder_message(flagged, len(movements)),
            kind=TelegramMessageLog.KIND_WAREHOUSE,
            source_type=REMINDER_SOURCE,
            source_id=flagged[0][0].id,
            work_date=today,
        ):
            sent += 1
    return {'sent': sent, 'reason': 'done'}
