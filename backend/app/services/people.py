"""Một người = một hồ sơ nhân viên — nguồn duy nhất để phân biệt hồ sơ và tài khoản đăng nhập (2026-11-13).

Hai loại bản ghi `User`:
- **Hồ sơ nhân viên**: vai trò `technician` + có mã NV (`employee_code`) + không trỏ tới hồ sơ khác. Đây là
  «người làm việc»: được phân công, chấm công, nghỉ phép, OT, KPI, mượn vật tư, phụ trách phiếu.
- **Tài khoản đăng nhập**: chỉ để đăng nhập / phân quyền. Tài khoản của một nhân viên trỏ tới hồ sơ qua
  `User.staff_profile`. Tài khoản kỹ thuật thường cũng mang vai trò `technician` và phòng «Kỹ thuật» (ma trận
  quyền), nên **không bao giờ** lọc nhân viên chỉ theo vai trò / phòng ban.

Luật:
1. Liệt kê nhân viên → `staff_profiles()` (không tự viết `User.objects.filter(role=UserRole.TECHNICIAN)`;
   test `test_people.test_no_ad_hoc_technician_queries` quét mã nguồn).
2. Trước khi lưu «người làm» (lưới phân công, người phụ trách, danh sách người làm, chấm công, phép, OT…)
   → `person_id` / `person_ids` quy tài khoản về hồ sơ.
3. Đọc dữ liệu của «tôi» (người đang đăng nhập) → `same_person_ids(user)` = hồ sơ + mọi tài khoản của người đó.
Dữ liệu cũ ghi nhầm vào tài khoản: `python manage.py merge_account_records [--apply]`.
"""
from __future__ import annotations

from typing import Iterable

from django.db.models import Q

from app.constants import UserRole


def profile_q(prefix: str = '') -> Q:
    """Điều kiện «là hồ sơ nhân viên» (dùng được qua quan hệ, vd. prefix='user__')."""
    return (
        Q(**{f'{prefix}role': UserRole.TECHNICIAN})
        & Q(**{f'{prefix}employee_code__isnull': False})
        & ~Q(**{f'{prefix}employee_code': ''})
        & Q(**{f'{prefix}staff_profile__isnull': True})
    )


def staff_profiles(*, active: bool | None = True, departments: Iterable[str] | None = None):
    """Hồ sơ nhân viên. active=True: đang làm (status active, chưa nghỉ việc); None: mọi hồ sơ.

    departments: tên phòng ban (không phân biệt hoa thường / khoảng trắng) — lọc ở Python vì tên nhập tay.
    Trả QuerySet khi không lọc phòng ban, list khi có.
    """
    from app.models import User

    qs = User.objects.filter(profile_q())
    if active:
        qs = qs.filter(status='active', is_terminated=False)
    qs = qs.order_by('full_name', 'id')
    if departments is None:
        return qs
    wanted = {' '.join(str(d).split()).casefold() for d in departments}
    return [u for u in qs if ' '.join((u.department or '').split()).casefold() in wanted]


def is_profile(user) -> bool:
    return bool(
        user is not None
        and getattr(user, 'role', None) == UserRole.TECHNICIAN
        and (getattr(user, 'employee_code', None) or '').strip()
        and not getattr(user, 'staff_profile_id', None)
    )


def person_ids(ids: Iterable) -> dict:
    """{id gửi vào: id hồ sơ} — tài khoản liên kết → hồ sơ; id khác giữ nguyên. Bỏ giá trị không phải số."""
    from app.models import User

    clean = set()
    for value in ids or ():
        try:
            clean.add(int(value))
        except (TypeError, ValueError):
            continue
    if not clean:
        return {}
    links = dict(User.objects.filter(id__in=clean, staff_profile__isnull=False).values_list('id', 'staff_profile_id'))
    return {uid: links.get(uid, uid) for uid in clean}


def person_id(value):
    """Một id (hoặc User) → id hồ sơ. None giữ None."""
    if value is None:
        return None
    if hasattr(value, 'pk'):
        return getattr(value, 'staff_profile_id', None) or value.pk
    return person_ids([value]).get(int(value), int(value)) if str(value).lstrip('-').isdigit() else value


def to_person_list(ids: Iterable) -> list:
    """Danh sách id (JSON người làm…) → id hồ sơ, giữ thứ tự, bỏ trùng sau khi quy đổi."""
    mapping = person_ids(ids)
    out = []
    for value in ids or ():
        try:
            pid = mapping.get(int(value), int(value))
        except (TypeError, ValueError):
            continue
        if pid not in out:
            out.append(pid)
    return out


def same_person_ids(user) -> set:
    """Mọi id của cùng một người: hồ sơ + các tài khoản trỏ tới hồ sơ đó (hoặc chỉ chính user nếu không liên kết)."""
    from app.models import User

    if user is None:
        return set()
    ids = {user.pk}
    profile = getattr(user, 'staff_profile_id', None) or (user.pk if is_profile(user) else None)
    if profile:
        ids.add(profile)
        ids.update(User.objects.filter(staff_profile_id=profile).values_list('id', flat=True))
    return ids


def person_assignments(rows):
    """[(user_id, shift), …] của một ngày lưới → id hồ sơ, bỏ trùng (giữ ca đầu tiên) — dùng trong
    `_parse_day_assignments` của 4 hàm lưu lưới phân công."""
    rows = list(rows or [])
    mapping = person_ids(uid for uid, _shift in rows)
    out, seen = [], set()
    for uid, shift in rows:
        pid = mapping.get(int(uid), int(uid))
        if pid in seen:
            continue
        seen.add(pid)
        out.append((pid, shift))
    return out


# Trường «danh sách người làm» (JSON id) và khóa «một người» — quy về hồ sơ khi lưu (signals.py).
PERSON_LIST_FIELDS = {
    'Incident': ('assigned_user_ids',),
    'Repair': ('assigned_to_ids',),
    'ConstructionWork': ('employee_ids',),
    'WarrantyProject': ('executor_ids',),
}
# Bảng chấm công không có ở đây: (người, ngày) là khóa duy nhất — đổi id có thể đụng ô của hồ sơ; chỉ cần
# không tạo ô cho tài khoản (TimesheetInitService dùng profile_q) và dọn dữ liệu cũ bằng merge_account_records.
PERSON_FK_FIELDS = {
    'StaffTask': ('assignee',),
    'OvertimePlanCell': ('user',),
    'OvertimeSessionMember': ('user',),
    'LeaveRequest': ('employee',),
    'OvertimeRecord': ('employee',),
    'PersonnelTaskDailyStaffing': ('user',),
    'RepairDailyStaffing': ('user',),
    'ConstructionWorkDailyStaffing': ('user',),
    'ProjectTaskDailyStaffing': ('user',),
}
