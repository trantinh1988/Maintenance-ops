"""
SQLite: bổ sung cột/index cho DB đã tồn tại (create_all không ALTER bảng cũ).
Idempotent — bỏ qua lỗi không nghiêm trọng.
"""
from __future__ import annotations

import logging

from sqlalchemy import inspect, text

from app.config import settings
from app.database import engine

logger = logging.getLogger(__name__)


def ensure_sqlite_schema() -> None:
    if not settings.database_url.startswith("sqlite"):
        return

    insp = inspect(engine)
    tables = set(insp.get_table_names() or [])
    stmts: list[str] = []

    cols = {c["name"] for c in insp.get_columns("tasks")} if "tasks" in tables else set()
    if "tasks" in tables:
        if "assignee_display" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN assignee_display VARCHAR(255)")
        if "building_display" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN building_display VARCHAR(255)")
        if "system_type_id" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN system_type_id INTEGER")
        if "system_type_display" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN system_type_display VARCHAR(255)")
        if "telegram_chat_id" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN telegram_chat_id INTEGER")
        if "telegram_try_count" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN telegram_try_count INTEGER NOT NULL DEFAULT 0")
        if "reminder_sent_at" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN reminder_sent_at DATETIME")
        if "start_time" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN start_time DATETIME")
        if "end_time" not in cols:
            stmts.append("ALTER TABLE tasks ADD COLUMN end_time DATETIME")

    idx_names = {i["name"] for i in insp.get_indexes("tasks")} if "tasks" in tables else set()
    if "tasks" in tables and "ux_task_natural_key" not in idx_names:
        stmts.append(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_task_natural_key "
            "ON tasks (source, task_type, source_id) WHERE source_id IS NOT NULL"
        )

    if not stmts:
        return

    with engine.begin() as conn:
        for raw in stmts:
            try:
                conn.execute(text(raw))
            except Exception as exc:  # noqa: BLE001
                logger.warning("schema_migrate: %s — %s", raw[:100], exc)

    # TaskSystem table: create_all sẽ tạo mới theo metadata khi chưa tồn tại.
