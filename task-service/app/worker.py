"""
Worker process: rq worker -- lắng nghe queue 'telegram'.

Chạy: python -m app.worker
"""
from __future__ import annotations

import logging
import logging.config
import os

from redis import Redis
from rq import Connection, Worker

from app.config import settings
from app.scheduler_logic import start_background_scheduler

LOG_PATH = os.getenv("TASK_WORKER_LOG_PATH", "/var/log/task-service/worker.log")


def setup_logging() -> None:
    os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {
                "json": {
                    "()": "pythonjsonlogger.jsonlogger.JsonFormatter",
                    "fmt": "%(asctime)s %(name)s %(levelname)s %(message)s",
                },
                "simple": {"format": "%(levelname)s %(message)s"},
            },
            "handlers": {
                "file": {
                    "class": "logging.FileHandler",
                    "filename": LOG_PATH,
                    "formatter": "json",
                    "level": "INFO",
                },
                "console": {"class": "logging.StreamHandler", "formatter": "simple", "level": "INFO"},
            },
            "root": {"handlers": ["console", "file"], "level": "INFO"},
            "loggers": {
                "rq.worker": {"level": "INFO"},
                "app": {"level": "INFO"},
            },
        }
    )


def main() -> None:
    setup_logging()
    log = logging.getLogger(__name__)
    redis_conn = Redis.from_url(settings.redis_url)
    log.info("worker starting, redis=%s queue=telegram", settings.redis_url)
    start_background_scheduler()
    with Connection(redis_conn):
        w = Worker(["telegram"])
        w.work(with_scheduler=False)


if __name__ == "__main__":
    main()
