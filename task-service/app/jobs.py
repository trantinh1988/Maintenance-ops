"""Job RQ: gửi Telegram (retry do Retry trên enqueue + raise khi fail)."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from app.config import settings
from app.database import SessionLocal
from app.metrics_redis import incr_dlq_entries, incr_telegram_failed, incr_telegram_sent_ok
from app.models import FailedNotification, Task, TaskSystem
from app.services.telegram_service import send_plain_text_message, send_task_notification

logger = logging.getLogger(__name__)

# 1 lần chạy đầu + 3 retry RQ = 4 lần tối đa
MAX_TELEGRAM_ATTEMPTS = 4


def _append_dlq(db, task_id: int, message: str) -> None:
    exists = (
        db.query(FailedNotification)
        .filter(FailedNotification.task_id == task_id, FailedNotification.resolved.is_(False))
        .first()
    )
    if exists:
        return
    db.add(
        FailedNotification(
            task_id=task_id,
            error_message=message[:500],
            resolved=False,
        )
    )
    incr_dlq_entries()


def send_telegram_notification_job(task_id: int) -> None:
    db = SessionLocal()
    try:
        row = db.get(Task, task_id)
        if not row:
            logger.warning("send_telegram_notification_job: task id=%s không tồn tại", task_id)
            return

        if not row.telegram_chat_id:
            # User chưa liên kết Telegram -> không enqueue retry/DLQ.
            row.telegram_last_error = "missing_chat_id"
            db.commit()
            return

        row.telegram_try_count = int(row.telegram_try_count or 0) + 1
        db.commit()
        db.refresh(row)

        if row.telegram_try_count > MAX_TELEGRAM_ATTEMPTS:
            logger.error("telegram job: vượt giới hạn lần thử task_id=%s", task_id)
            _append_dlq(db, task_id, "exceeded_max_attempts")
            db.commit()
            return

        ok = send_task_notification(
            {
                "title": row.title,
                "id": row.id,
                "task_type": row.task_type,
                "building_id": row.building_id,
                "system_type_id": row.system_type_id,
                "start_time": row.start_time,
                "end_time": row.end_time,
                "assignee_id": row.assignee_id,
                "building_display": row.building_display,
                "assignee_display": row.assignee_display,
                "system_type_display": row.system_type_display,
                "due_time": row.due_time,
                "systems": [
                    {"system_id": s.system_id, "system_name": s.system_name}
                    for s in db.query(TaskSystem).filter(TaskSystem.task_id == row.id).all()
                ],
            },
            settings.telegram_bot_token,
            row.telegram_chat_id,
        )
        now = datetime.now(timezone.utc)
        if ok:
            row.telegram_sent_at = now
            row.telegram_last_error = None
            row.telegram_try_count = 0
            incr_telegram_sent_ok()
            db.commit()
            return

        err = "Telegram API lỗi hoặc không phản hồi 200"
        row.telegram_last_error = err
        incr_telegram_failed()
        db.commit()

        if row.telegram_try_count >= MAX_TELEGRAM_ATTEMPTS:
            _append_dlq(db, task_id, err)
            db.commit()
            return

        raise RuntimeError("telegram_send_failed")
    finally:
        db.close()


def send_task_reminder_job(task_id: int) -> None:
    """Một lần nhắc trước hạn; đánh dấu reminder_sent_at."""
    db = SessionLocal()
    try:
        row = db.get(Task, task_id)
        if not row or row.reminder_sent_at:
            return
        due_dt = row.end_time or row.due_time
        due = due_dt.isoformat() if due_dt else "-"
        b = row.building_display or (f"ID {row.building_id}" if row.building_id is not None else "-")
        msg = (
            f"⏰ Nhắc: Task sắp đến hạn\n"
            f"📌 {row.title}\n"
            f"🏢 {b}\n"
            f"⏰ Deadline: {due}\n"
            f"🔗 Trạng thái: {row.status}"
        )
        ok, err = send_plain_text_message(msg, settings.telegram_bot_token, settings.telegram_chat_id)
        if ok:
            row.reminder_sent_at = datetime.now(timezone.utc)
            db.commit()
            return
        logger.warning("reminder job fail task_id=%s: %s", task_id, err)
        raise RuntimeError("reminder_send_failed")
    finally:
        db.close()


def send_daily_digest_job() -> None:
    """Báo cáo tóm tắt task đang mở (một tin Telegram)."""
    db = SessionLocal()
    try:
        rows = (
            db.query(Task)
            .filter(Task.status.in_(("pending", "in_progress")))
            .order_by(Task.id.desc())
            .limit(40)
            .all()
        )
        lines = ["📋 Báo cáo Task (Maintenance-Ops)", f"Tổng đang mở: {len(rows)}", "—" * 20]
        for r in rows[:25]:
            due_dt = r.end_time or r.due_time
            due = due_dt.strftime("%d/%m %H:%M") if due_dt else "—"
            lines.append(f"#{r.id} · {r.status} · hạn {due} · {r.title[:55]}")
        if len(rows) > 25:
            lines.append(f"… và {len(rows) - 25} dòng khác (xem hệ thống)")
        text = "\n".join(lines)[:3900]
        ok, err = send_plain_text_message(text, settings.telegram_bot_token, settings.telegram_chat_id)
        if not ok:
            logger.warning("digest job: %s", err)
            raise RuntimeError(err or "digest_send_failed")
    finally:
        db.close()
