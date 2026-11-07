"""
Dashboard (trang chủ) — GET /api/dashboard/overview/

Một request thay cho ~9 API rời trước đây (KPI dự án, hạng mục, công trình, kế hoạch bảo trì,
nhân sự, sự cố ×2, sửa chữa…). Trả lời câu hỏi của người điều hành khi mở ứng dụng buổi sáng:
1. Năm nhóm công việc đang ra sao? (dự án, hạng mục nhỏ, bảo trì, sự cố, sửa chữa);
2. Sự cố / phiếu sửa chữa nào đang mở? (quá hạn lên đầu);
3. Hôm nay nhân sự ở đâu? (kỹ thuật và đội ngoài theo lưới phân công).

Mỗi khối chỉ có khi người dùng được xem module nguồn (cùng luật với Tổng quan của module đó) và
dùng đúng hàm đếm của module, nên bấm vào số luôn ra đúng danh sách đã lọc:
- Bảo trì: `maintenance_dispatch.build_dispatch_summary` (luật 3.5 của CLAUDE.md);
- Sự cố / Sửa chữa: `incidents_repairs_kpi` (`?attention=`);
- Dự án / Hạng mục nhỏ: `construction_overview` trong năm hiện tại (`?due=`, cùng kỳ mặc định của danh sách);
- Nhân sự: `HROverviewService.build_day` + `build_external_day` (hôm nay).

Một khối lỗi không làm hỏng cả trang: khối đó trả None và tên khối nằm trong `errors`.
"""
from __future__ import annotations

import logging
from datetime import date
from types import SimpleNamespace
from typing import Optional

from django.utils import timezone

logger = logging.getLogger(__name__)

OPEN_LIST_LIMIT = 8
LEAVE_LIST_LIMIT = 12
ONSITE_LIST_LIMIT = 8
EXTERNAL_SITE_LIMIT = 20


def dashboard_access(user) -> dict:
    """Khối nào người dùng được xem — cùng luật với API Tổng quan của từng module."""
    from app.hr_views import IsHROverviewAccess
    from app.permissions import user_has_module_action

    def can(module):
        return user_has_module_action(user, module, 'view')

    req = SimpleNamespace(user=user)
    return {
        'maintenance': can('assignments_maintenance') or any(
            can(m) for m in ('maintenance_plans', 'maintenance_overview', 'incidents_repairs_overview')
        ),
        'incidents': can('incidents'),
        'repairs': can('repairs'),
        'projects': can('projects'),
        'construction': can('assignments_construction'),
        'hr': IsHROverviewAccess().has_permission(req, None),
    }


# ---------------------------------------------------------------------------
# Từng khối
# ---------------------------------------------------------------------------

def _maintenance_block(user, today: date) -> dict:
    from app.services.maintenance_dispatch import build_dispatch_summary

    summary = build_dispatch_summary(user, today=today)
    return {
        'rounds': summary['rounds'],
        'tasks': summary['tasks'],
        'due_days': summary['due_days'],
    }


def _incident_block(user, now) -> dict:
    from app.models import Incident
    from app.services.incidents_repairs_kpi import REPEAT_WINDOW_DAYS, incident_attention_counts
    from app.services.incidents_repairs_overview import incident_open_list
    from app.services.technician_work_access import filter_led_queryset

    base = filter_led_queryset(Incident.objects.all(), user, 'leader_id')
    today_start = timezone.localtime(now).replace(hour=0, minute=0, second=0, microsecond=0)
    return {
        'attention': incident_attention_counts(base, now),
        'reported_today': base.filter(reported_at__gte=today_start).count(),
        'repeat_window_days': REPEAT_WINDOW_DAYS,
        'open_list': incident_open_list(base, now, OPEN_LIST_LIMIT),
    }


def _repair_block(user, now) -> dict:
    from app.models import Repair
    from app.services.incidents_repairs_kpi import repair_attention_counts
    from app.services.incidents_repairs_overview import repair_open_list
    from app.services.technician_work_access import filter_repairs_queryset_for_user

    base = filter_repairs_queryset_for_user(Repair.objects.all(), user)
    return {
        'attention': repair_attention_counts(base, now),
        'open_list': repair_open_list(base, now, OPEN_LIST_LIMIT),
    }


def _construction_blocks(user, today: date, can_projects: bool, can_construction: bool):
    """Dự án + Hạng mục nhỏ trong năm hiện tại (kỳ mặc định của hai danh sách)."""
    from app.models import ConstructionWork, Project
    from app.services.construction_overview import (
        _construction_block,
        _overdue_task_count,
        _project_block,
    )
    from app.services.construction_overview_kpi import construction_period_q, project_period_q
    from app.services.construction_work_access import filter_construction_works_queryset_for_user
    from app.services.project_access import filter_projects_queryset_for_user

    year = today.year
    proj = cw = None
    overdue_tasks = 0
    if can_projects:
        projects_qs = filter_projects_queryset_for_user(Project.objects.all(), user).filter(
            project_period_q(year)
        )
        proj = _project_block(projects_qs, today)
        overdue_tasks = _overdue_task_count(projects_qs, today)
        proj['overdue_tasks'] = overdue_tasks
    if can_construction:
        cw_qs = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), user).filter(
            construction_period_q(year)
        )
        cw = _construction_block(cw_qs, today)
    return proj, cw, year


def _site_rows(on_site_list: list, limit: int) -> list:
    return [
        {'building': row['building'], 'count': len(row.get('employees') or []), 'names': row['full_name']}
        for row in (on_site_list or [])[:limit]
    ]


TIMESHEET_LEAVE_TYPE = {'LEAVE': 'FULL_DAY', 'MORNING': 'MORNING', 'AFTERNOON': 'AFTERNOON',
                        'COMP': 'FULL_DAY', 'COMP_MORNING': 'MORNING', 'COMP_AFTERNOON': 'AFTERNOON'}


def _company_leave_list(today: date) -> list:
    """
    Ai nghỉ phép hôm nay trên toàn công ty — đọc đúng các ô bảng công (LEAVE / S / C) mà
    `attendance.leave*` đếm, nên số dòng = số "Nghỉ phép hôm nay". Đội ngoài, Giám đốc không chấm công.
    """
    from app.models import Timesheet
    from app.services.hr_overview_service import HROverviewService

    employees = {e['id']: e for e in HROverviewService._load_employees()}
    ts_ids = HROverviewService._timesheet_employee_ids(list(employees.values()))
    rows = Timesheet.objects.filter(
        year=today.year, month=today.month, day=today.day,
        employee_id__in=ts_ids, status__in=TIMESHEET_LEAVE_TYPE.keys(),
    ).values_list('employee_id', 'status')
    out = []
    for uid, status in rows:
        e = employees.get(uid) or {}
        out.append({
            'user_id': uid,
            'full_name': e.get('full_name') or e.get('username') or f'#{uid}',
            'department': (e.get('department') or '').strip() or 'Chưa phân phòng',
            'leave_type': TIMESHEET_LEAVE_TYPE[status],
        })
    out.sort(key=lambda r: (r['department'].casefold(), r['full_name'].casefold()))
    return out


def _hr_block(today: date) -> dict:
    from app.services.hr_overview_service import HROverviewService

    day = HROverviewService.build_day(today)
    kt = day.get('ky_thuat') or {}
    ext = HROverviewService.build_external_day(today)
    return {
        'attendance': day.get('attendance') or {},
        'workforce': day.get('workforce') or {},
        'ky_thuat': {
            k: kt.get(k)
            for k in ('total', 'on_site', 'on_leave', 'at_office', 'after_hours', 'business_hour_end')
        },
        'on_leave_list': (kt.get('on_leave_list') or [])[:LEAVE_LIST_LIMIT],
        # Danh sách nghỉ phép cả công ty (khớp số attendance.leave + leave_morning + leave_afternoon)
        'leave_list': _company_leave_list(today),
        'on_site_list': _site_rows(kt.get('on_site_list'), ONSITE_LIST_LIMIT),
        'on_site_buildings': len(kt.get('on_site_list') or []),
        # Tab "Đội ngoài": công trình có đội ngoài làm hôm nay
        'doi_ngoai': {
            'total': ext.get('total', 0),
            'on_site': ext.get('on_site', 0),
            'idle': ext.get('at_office', 0),
            'after_hours': ext.get('after_hours', False),
            'on_site_buildings': len(ext.get('on_site_list') or []),
            'on_site_list': _site_rows(ext.get('on_site_list'), EXTERNAL_SITE_LIMIT),
        },
    }


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

def build_dashboard_overview(user, today: Optional[date] = None, now=None) -> dict:
    now = now or timezone.now()
    today = today or timezone.localdate()
    access = dashboard_access(user)
    errors = []

    def safe(name, fn, *args):
        try:
            return fn(*args)
        except Exception:
            logger.exception('[dashboard.overview] block %s failed', name)
            errors.append(name)
            return None

    maint = safe('maintenance', _maintenance_block, user, today) if access['maintenance'] else None
    inc = safe('incidents', _incident_block, user, now) if access['incidents'] else None
    rep = safe('repairs', _repair_block, user, now) if access['repairs'] else None

    proj = cw = None
    period_year = today.year
    if access['projects'] or access['construction']:
        result = safe(
            'construction', _construction_blocks, user, today, access['projects'], access['construction']
        )
        if result:
            proj, cw, period_year = result

    hr = safe('hr', _hr_block, today) if access['hr'] else None

    return {
        'today': today.isoformat(),
        'generated_at': timezone.localtime(now).isoformat(),
        'can_view': access,
        'construction_year': period_year,
        'maintenance': maint,
        'incidents': inc,
        'repairs': rep,
        'projects': proj,
        'construction': cw,
        'hr': hr,
        'errors': errors,
    }
