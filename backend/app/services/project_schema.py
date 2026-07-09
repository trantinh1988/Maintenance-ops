"""Schema readiness checks — tránh 500 khi migration PM chưa apply trên server."""
from __future__ import annotations

import logging
from typing import Optional, Set

from django.db import connection

logger = logging.getLogger(__name__)

_TABLE_COLUMNS: dict[str, Set[str]] = {}
_TABLE_EXISTS: dict[str, bool] = {}

WORK_SCHEDULE_TASK_FIELDS = (
    'excluded_dates',
    'excluded_date_notes',
    'overtime_dates',
    'overtime_date_notes',
)

MIGRATION_HINT = (
    'Database chưa đồng bộ — chạy trên server: '
    'python manage.py migrate --noinput && docker compose restart backend '
    '(cần tới 0078: project_task_daily_staffing, 0093: work schedule fields).'
)


def _table_exists(table_name: str) -> bool:
    if table_name not in _TABLE_EXISTS:
        try:
            names = set(connection.introspection.table_names())
            _TABLE_EXISTS[table_name] = table_name in names
        except Exception as exc:
            logger.warning('[project_schema] table check failed %s: %s', table_name, exc)
            _TABLE_EXISTS[table_name] = False
    return _TABLE_EXISTS[table_name]


def _table_columns(table_name: str) -> Set[str]:
    if table_name not in _TABLE_COLUMNS:
        try:
            with connection.cursor() as cursor:
                _TABLE_COLUMNS[table_name] = {
                    col.name
                    for col in connection.introspection.get_table_description(cursor, table_name)
                }
        except Exception as exc:
            logger.warning('[project_schema] column check failed %s: %s', table_name, exc)
            _TABLE_COLUMNS[table_name] = set()
    return _TABLE_COLUMNS[table_name]


def _missing_field_names(model) -> list[str]:
    table = model._meta.db_table
    if not _table_exists(table):
        return [f.name for f in model._meta.concrete_fields]
    db_cols = _table_columns(table)
    missing = []
    for field in model._meta.concrete_fields:
        column = getattr(field, 'column', None)
        if not column:
            continue
        if column not in db_cols:
            missing.append(field.name)
    return missing


def apply_model_schema_hints(qs):
    """Defer các field có cột DB chưa tồn tại — tránh SELECT lỗi Unknown column."""
    model = qs.model
    missing = _missing_field_names(model)
    return qs.defer(*missing) if missing else qs


def apply_project_task_schema_hints(qs):
    return apply_model_schema_hints(qs)


def project_task_related_defer_fields(prefix: str = 'task') -> tuple[str, ...]:
    from app.models import ProjectTask

    missing = _missing_field_names(ProjectTask)
    return tuple(f'{prefix}__{name}' for name in missing)


def project_task_work_schedule_fields_ready() -> bool:
    from app.models import ProjectTask

    table = ProjectTask._meta.db_table
    if not _table_exists(table):
        return False
    return 'excluded_dates' in _table_columns(table)


def project_daily_staffing_table_ready() -> bool:
    from app.models import ProjectTaskDailyStaffing

    return _table_exists(ProjectTaskDailyStaffing._meta.db_table)


def missing_project_pm_schema_parts() -> list[str]:
    missing = []
    if not project_daily_staffing_table_ready():
        missing.append('project_task_daily_staffing (0078)')
    if not project_task_work_schedule_fields_ready():
        missing.append('project_tasks work schedule fields (0093)')
    return missing


def project_pm_schema_ready() -> bool:
    return not missing_project_pm_schema_parts()


def schema_error_detail(exc: Optional[BaseException] = None) -> dict:
    missing = missing_project_pm_schema_parts()
    detail = MIGRATION_HINT
    if missing:
        detail = f'{MIGRATION_HINT} Thiếu: {", ".join(missing)}.'
    payload = {'detail': detail}
    if exc is not None:
        payload['error'] = str(exc)
    return payload


def clear_project_schema_cache() -> None:
    _TABLE_COLUMNS.clear()
    _TABLE_EXISTS.clear()
