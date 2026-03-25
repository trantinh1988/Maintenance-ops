"""Counter qua Redis — API và worker dùng chung (Prometheus scrape /metrics)."""
from __future__ import annotations

from redis import Redis

from app.config import settings

PREFIX = "metrics:"


def _r() -> Redis:
    return Redis.from_url(settings.redis_url)


def incr_tasks_created() -> None:
    try:
        _r().incr(f"{PREFIX}tasks_created_total")
    except Exception:
        pass


def incr_telegram_sent_ok() -> None:
    try:
        _r().incr(f"{PREFIX}telegram_sent_ok_total")
    except Exception:
        pass


def incr_telegram_failed() -> None:
    try:
        _r().incr(f"{PREFIX}telegram_failed_total")
    except Exception:
        pass


def incr_dlq_entries() -> None:
    try:
        _r().incr(f"{PREFIX}dlq_entries_total")
    except Exception:
        pass


def get_counter(name: str) -> int:
    try:
        v = _r().get(name)
        return int(v) if v is not None else 0
    except Exception:
        return 0


def render_prometheus_text() -> str:
    """Định dạng exposition Prometheus (đơn giản, không multiprocess)."""
    keys = [
        ("mo_tasks_created_total", f"{PREFIX}tasks_created_total"),
        ("mo_telegram_sent_ok_total", f"{PREFIX}telegram_sent_ok_total"),
        ("mo_telegram_failed_total", f"{PREFIX}telegram_failed_total"),
        ("mo_dlq_entries_total", f"{PREFIX}dlq_entries_total"),
    ]
    lines = [
        "# HELP mo_tasks_created_total Task records created via POST /tasks",
        "# TYPE mo_tasks_created_total counter",
        f"mo_tasks_created_total {get_counter(keys[0][1])}",
        "# HELP mo_telegram_sent_ok_total Telegram notifications sent successfully",
        "# TYPE mo_telegram_sent_ok_total counter",
        f"mo_telegram_sent_ok_total {get_counter(keys[1][1])}",
        "# HELP mo_telegram_failed_total Telegram send attempts that failed (each attempt)",
        "# TYPE mo_telegram_failed_total counter",
        f"mo_telegram_failed_total {get_counter(keys[2][1])}",
        "# HELP mo_dlq_entries_total Rows appended to dead-letter queue",
        "# TYPE mo_dlq_entries_total counter",
        f"mo_dlq_entries_total {get_counter(keys[3][1])}",
    ]
    return "\n".join(lines) + "\n"
