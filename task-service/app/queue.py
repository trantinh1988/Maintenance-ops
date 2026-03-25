"""
Hàng đợi Redis (RQ). Không gửi Telegram trong request HTTP — chỉ enqueue.
"""
from __future__ import annotations

import logging

from redis import Redis
from rq import Queue
from rq.job import Retry

from app.config import settings

logger = logging.getLogger(__name__)


def _connection():
    return Redis.from_url(settings.redis_url)


def enqueue_send_telegram(task_id: int) -> None:
    """Đẩy job gửi Telegram; retry tối đa 3 lần, delay tăng dần (giây)."""
    from app.jobs import send_telegram_notification_job

    q = Queue("telegram", connection=_connection())
    job = q.enqueue(
        send_telegram_notification_job,
        task_id,
        job_timeout=300,
        retry=Retry(max=3, interval=[30, 120, 300]),
    )
    logger.info("enqueue_send_telegram: task_id=%s job_id=%s", task_id, job.id if job else None)


def enqueue_send_reminder(task_id: int) -> None:
    from app.jobs import send_task_reminder_job

    q = Queue("telegram", connection=_connection())
    q.enqueue(
        send_task_reminder_job,
        task_id,
        job_timeout=120,
        retry=Retry(max=2, interval=[15, 45]),
    )


def enqueue_daily_digest() -> None:
    from app.jobs import send_daily_digest_job

    q = Queue("telegram", connection=_connection())
    q.enqueue(send_daily_digest_job, job_timeout=180, retry=Retry(max=2, interval=[20, 60]))
