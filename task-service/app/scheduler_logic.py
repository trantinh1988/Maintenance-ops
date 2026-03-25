"""
Đọc cấu hình từ Django, gửi nhắc trước hạn & báo cáo hằng ngày (enqueue job Telegram).
Chạy trong process worker (APScheduler mỗi 60s).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from apscheduler.schedulers.background import BackgroundScheduler
from redis import Redis
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.config import settings
from app.database import SessionLocal
from app.models import Task
from app.queue import enqueue_daily_digest, enqueue_send_reminder

logger = logging.getLogger(__name__)

_scheduler: Optional[BackgroundScheduler] = None


def _fetch_django_config() -> Optional[dict[str, Any]]:
    secret = (settings.task_worker_secret or "").strip()
    base = (settings.django_internal_base_url or "").strip().rstrip("/")
    if not secret or not base:
        return None
    url = f"{base}/internal/task-scheduler-config/"
    try:
        with httpx.Client(timeout=12.0) as client:
            r = client.get(url, headers={"X-Task-Worker-Secret": secret})
        if r.status_code != 200:
            logger.warning("scheduler: Django config HTTP %s", r.status_code)
            return None
        return r.json()
    except Exception as exc:  # noqa: BLE001
        logger.warning("scheduler: không đọc được Django config: %s", exc)
        return None


def _local_now(tz_name: str):
    try:
        tz = ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        tz = timezone.utc
    return datetime.now(tz)


def _digest_time_parts(cfg: dict) -> Optional[tuple[int, int]]:
    raw = cfg.get("daily_digest_time")
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    parts = s.split(":")
    try:
        h = int(parts[0]) % 24
        m = int(parts[1]) % 60 if len(parts) > 1 else 0
        return h, m
    except (ValueError, IndexError):
        return None


def _run_reminder_pass(cfg: dict) -> None:
    if not cfg.get("reminder_enabled"):
        return
    hours = int(cfg.get("reminder_hours_before_due") or 24)
    tz_name = cfg.get("timezone") or "Asia/Ho_Chi_Minh"
    now_local = _local_now(tz_name)
    now_utc = now_local.astimezone(timezone.utc)
    window_end = now_utc + timedelta(hours=hours)

    r = Redis.from_url(settings.redis_url)
    db = SessionLocal()
    try:
        q = (
            db.query(Task)
            .filter(
                Task.due_time.isnot(None),
                Task.status.in_(("pending", "in_progress")),
                Task.reminder_sent_at.is_(None),
                Task.due_time > now_utc,
                Task.due_time <= window_end,
            )
            .limit(50)
        )
        for row in q.all():
            try:
                if not r.set(f"mo:reminder_q:{row.id}", "1", nx=True, ex=7200):
                    continue
                enqueue_send_reminder(row.id)
                logger.info("scheduler: enqueue reminder task_id=%s", row.id)
            except Exception as exc:  # noqa: BLE001
                logger.warning("scheduler: enqueue reminder fail id=%s: %s", row.id, exc)
    finally:
        db.close()


def _run_digest_pass(cfg: dict) -> None:
    if not cfg.get("daily_digest_enabled"):
        return
    tp = _digest_time_parts(cfg)
    if not tp:
        return
    h, m = tp
    tz_name = cfg.get("timezone") or "Asia/Ho_Chi_Minh"
    now_local = _local_now(tz_name)
    if now_local.hour != h or now_local.minute != m:
        return

    r = Redis.from_url(settings.redis_url)
    day_key = f"task_digest_sent:{now_local.date().isoformat()}"
    try:
        if not r.set(day_key, "1", nx=True, ex=86400):
            return
    except Exception as exc:  # noqa: BLE001
        logger.warning("scheduler: redis digest lock %s", exc)
        return

    try:
        enqueue_daily_digest()
        logger.info("scheduler: enqueue daily digest")
    except Exception as exc:  # noqa: BLE001
        logger.warning("scheduler: enqueue digest fail: %s", exc)


def run_scheduler_tick() -> None:
    cfg = _fetch_django_config()
    if not cfg:
        return
    try:
        _run_reminder_pass(cfg)
    except Exception:  # noqa: BLE001
        logger.exception("scheduler: reminder pass")
    try:
        _run_digest_pass(cfg)
    except Exception:  # noqa: BLE001
        logger.exception("scheduler: digest pass")


def start_background_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        return
    if not (settings.task_worker_secret or "").strip():
        logger.warning("scheduler: tắt — chưa có TASK_WORKER_INTERNAL_SECRET")
        return
    _scheduler = BackgroundScheduler()
    _scheduler.add_job(
        run_scheduler_tick,
        "interval",
        seconds=60,
        id="mo_task_scheduler_tick",
        max_instances=1,
        coalesce=True,
    )
    _scheduler.start()
    logger.info("scheduler: APScheduler đã chạy (mỗi 60s)")


def stop_background_scheduler() -> None:
    global _scheduler
    if _scheduler:
        _scheduler.shutdown(wait=False)
        _scheduler = None
