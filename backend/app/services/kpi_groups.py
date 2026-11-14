"""
Nhóm KPI của nhân viên (tab Thống kê KPI của Lịch công tác) — người dùng chốt 2026-11-14.

Hồ sơ nhân viên không có trường chức vụ, nên quản lý (vd. Trưởng phòng kỹ thuật) được đánh dấu
ở bảng riêng `KpiStaffGroup` (không thêm cột vào `users` — worker nền đọc bảng đó).

Nhóm 'manager' = Quản lý: vẫn hiện số việc / ngày / công trên bảng nhưng KHÔNG chấm điểm, không
xếp loại, không tính vào KPI trung bình / số người A–D, xếp cuối bảng. Việc họ phụ trách vẫn là
"việc có người phụ trách" của người khác (không đổi điểm của ai).

Sửa = quyền Sửa Nhân viên (`hr_employees.edit`). Mọi đọc / ghi qua `table_ready()` để code mới chạy
trước migrate không lỗi.
"""
from __future__ import annotations

import logging

logger = logging.getLogger(__name__)

MANAGER = 'manager'
GROUP_LABELS = {MANAGER: 'Quản lý — không chấm KPI'}


def table_ready() -> bool:
    from django.db import connection
    from app.models import KpiStaffGroup

    try:
        return KpiStaffGroup._meta.db_table in connection.introspection.table_names()
    except Exception:
        logger.exception('kpi group table check failed')
        return False


def manager_ids() -> set[int]:
    """Id hồ sơ nhân viên thuộc nhóm Quản lý (gồm cả tài khoản đăng nhập trỏ tới hồ sơ đó)."""
    if not table_ready():
        return set()
    from app.models import KpiStaffGroup, User

    ids = set(KpiStaffGroup.objects.filter(group=MANAGER).values_list('user_id', flat=True))
    if ids:
        ids |= set(User.objects.filter(staff_profile_id__in=ids).values_list('id', flat=True))
    return ids


def list_groups() -> list[dict]:
    if not table_ready():
        return []
    from app.models import KpiStaffGroup

    return [
        {
            'user_id': row.user_id,
            'full_name': getattr(row.user, 'full_name', '') or '',
            'employee_code': getattr(row.user, 'employee_code', '') or '',
            'group': row.group,
            'group_label': GROUP_LABELS.get(row.group, row.group),
            'updated_at': row.updated_at,
        }
        for row in KpiStaffGroup.objects.select_related('user').order_by('user__full_name')
    ]


def set_managers(user_ids, actor=None) -> list[dict]:
    """Thay toàn bộ danh sách Quản lý bằng `user_ids` (tài khoản đăng nhập quy về hồ sơ)."""
    if not table_ready():
        raise RuntimeError('Bảng nhóm KPI chưa sẵn sàng — cần chạy migrate.')
    from django.db import transaction
    from app.models import KpiStaffGroup, User

    wanted: set[int] = set()
    for uid, profile_id in User.objects.filter(id__in=[int(u) for u in user_ids or []]).values_list(
        'id', 'staff_profile_id',
    ):
        wanted.add(profile_id or uid)
    with transaction.atomic():
        KpiStaffGroup.objects.filter(group=MANAGER).exclude(user_id__in=wanted).delete()
        for uid in wanted:
            KpiStaffGroup.objects.update_or_create(
                user_id=uid, defaults={'group': MANAGER, 'updated_by': actor},
            )
    return list_groups()
