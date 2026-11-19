"""Luật lọc khi đồng bộ OT từ Lịch công tác (OTSyncService) — áp dụng từ 2026-10-30.

Lỗi cũ: OT lấy theo danh sách người trên phiếu × cả khoảng ngày phiếu, nên một người đứng tên nhiều phiếu
sửa chữa có Chủ nhật trong khoảng được cộng 7,5 giờ cho MỖI phiếu dù hôm đó không làm (vd. 22,5 giờ / ngày).

Luật mới (một dòng OT của Lịch công tác chỉ được ghi khi qua đủ các bước):
1. Lưới phân công: phiếu đã có lưới theo ngày thì người đó phải có tên trên lưới đúng ngày đó.
   Phiếu chưa từng có lưới (dữ liệu cũ) giữ cách tính cũ.
2. Phiên OT là nguồn chính: người đã có phiên OT (không hủy, không bị từ chối) trong ngày → bỏ OT tự tính của
   ngày đó. Việc do phiên quản lý (Cài đặt OT bật, từ ngày sessions_from, người phụ trách thuộc danh sách áp dụng)
   → không tự tính từ lịch nữa, chỉ phiên đã duyệt mới vào Bảng OT.
3. Một người một ngày không cộng chồng: khoảng giờ đã ghi cho việc khác trong ngày được trừ ra; trùng hết thì
   không ghi dòng mới (thứ tự đồng bộ: Sự cố → Bảo trì → Hạng mục nhỏ → Sửa chữa → Dự án).

SyncRules dựng một lần mỗi lần sync_all (đọc lưới của tháng), OTSyncService._upsert hỏi qua allow().
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta

DAY_MINUTES = 24 * 60

# Loại bản ghi OT → loại nguồn của Bảng công việc / phiên OT.
RECORD_KIND = {
    'MAINTENANCE': 'maintenance',
    'INCIDENT': 'incident',
    'CONSTRUCTION': 'construction',
    'REPAIR': 'repair',
    'PROJECT_TASK': 'project',
}


def _minutes(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        value = value.time()
    if isinstance(value, time):
        return value.hour * 60 + value.minute
    return None


def interval(row_start, row_end):
    """[đầu, cuối) theo phút trong ngày; qua đêm thì cuối + 1440. None nếu thiếu giờ."""
    start, end = _minutes(row_start), _minutes(row_end)
    if start is None or end is None:
        return None
    if end <= start:
        end += DAY_MINUTES
    return start, end


def uncovered(span, taken):
    """Số phút của span chưa nằm trong các khoảng taken."""
    start, end = span
    pieces = [(start, end)]
    for a, b in taken:
        next_pieces = []
        for x, y in pieces:
            if b <= x or a >= y:
                next_pieces.append((x, y))
                continue
            if a > x:
                next_pieces.append((x, a))
            if b < y:
                next_pieces.append((b, y))
        pieces = next_pieces
    return sum(y - x for x, y in pieces)


def managed_scope():
    """Phạm vi «phiếu OT quản lý» (Cài đặt OT → Bật & phạm vi). Dùng chung cho đồng bộ Bảng OT, Lịch công tác
    và Bảng OT (ẩn nút / ô nhập giờ cũ).

    start  = ngày bắt đầu dùng phiếu OT (None = chưa bật → mọi giờ OT vẫn lấy từ Lịch công tác như cũ);
    all    = áp dụng cho mọi việc (danh sách người áp dụng trống);
    sources = {(loại, id phiếu)} của việc do người được áp dụng phụ trách (khi all = False).
    Từ ngày start, việc thuộc phạm vi không còn tự tính OT từ Lịch công tác: chỉ phiếu OT đã duyệt vào Bảng OT."""
    from types import SimpleNamespace

    from app.models import StaffTask, User
    from app.services.overtime_settings import get_ot_settings
    from app.services.staff_task_service import task_subject_ids

    values = get_ot_settings()
    if not values.enabled or not values.sessions_from:
        return SimpleNamespace(start=None, all=False, sources=set())
    if not values.pilot_lead_ids:
        return SimpleNamespace(start=values.sessions_from, all=True, sources=set())
    pilots = set()
    for person in User.objects.filter(pk__in=values.pilot_lead_ids):
        pilots |= task_subject_ids(person)
    sources = set(StaffTask.objects.filter(assignee_id__in=pilots).values_list('source_type', 'source_id'))
    return SimpleNamespace(start=values.sessions_from, all=False, sources=sources)


def scope_covers(scope, refs, day):
    """Việc (refs = {(loại StaffTask, id)}: dự án theo id dự án, bảo trì theo từng PersonnelTask) ngày day
    do phiếu OT quản lý?"""
    if scope.start is None or day < scope.start:
        return False
    if scope.all:
        return True
    return any(ref in scope.sources for ref in refs)


def month_fully_managed(scope, year, month):
    """Cả tháng do phiếu OT quản lý (mọi việc, từ ngày đầu tháng) → đồng bộ từ Lịch công tác không thêm giờ nào."""
    return bool(scope.start and scope.all and scope.start <= date(year, month, 1))


class SyncRules:
    def __init__(self, year=None, month=None):
        self.year, self.month = year, month
        self.first, self.last = self._bounds(year, month)
        self.grid, self.grid_sources = self._load_grid()
        self.session_days = self._load_session_days()
        self.task_project = {}
        self.managed_from, self.managed_sources, self.manage_all = self._load_managed()
        self.taken = {}
        self._remember_kept()

    def _remember_kept(self):
        """Dòng chỉnh tay / từ phiên được giữ nguyên nên chiếm sẵn khoảng giờ của người đó trong ngày."""
        from app.models import OvertimeRecord

        rows = OvertimeRecord.objects.filter(manual_override=True)
        if self.first:
            rows = rows.filter(work_date__gte=self.first, work_date__lte=self.last)
        for employee_id, day, start, end in rows.values_list('employee_id', 'work_date', 'ot_start_time', 'ot_end_time'):
            self.remember(employee_id, day, start, end)

    @staticmethod
    def _bounds(year, month):
        if not year:
            return None, None
        if month:
            first = date(year, month, 1)
            last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
            return first, last
        return date(year, 1, 1), date(year, 12, 31)

    def _days(self, qs):
        if self.first:
            qs = qs.filter(work_date__gte=self.first, work_date__lte=self.last)
        return qs

    def _load_grid(self):
        from app.models import (
            ConstructionWorkDailyStaffing,
            PersonnelTask,
            PersonnelTaskDailyStaffing,
            ProjectTaskDailyStaffing,
            RepairDailyStaffing,
        )

        grid, sources = set(), set()

        def add(kind, source_id, user_id, day):
            grid.add((kind, source_id, user_id, day))
            sources.add((kind, source_id))

        incident_of = dict(
            PersonnelTask.objects.filter(work_type='incident', incident_id__isnull=False).values_list('id', 'incident_id')
        )
        for task_id, user_id, day in self._days(PersonnelTaskDailyStaffing.objects.all()).values_list(
            'personnel_task_id', 'user_id', 'work_date',
        ):
            if task_id in incident_of:
                add('INCIDENT', incident_of[task_id], user_id, day)
            else:
                add('MAINTENANCE', task_id, user_id, day)
        for source_id, user_id, day in self._days(ConstructionWorkDailyStaffing.objects.all()).values_list(
            'construction_work_id', 'user_id', 'work_date',
        ):
            add('CONSTRUCTION', source_id, user_id, day)
        for source_id, user_id, day in self._days(RepairDailyStaffing.objects.all()).values_list(
            'repair_id', 'user_id', 'work_date',
        ):
            add('REPAIR', source_id, user_id, day)
        for source_id, user_id, day in self._days(ProjectTaskDailyStaffing.objects.all()).values_list(
            'task_id', 'user_id', 'work_date',
        ):
            add('PROJECT_TASK', source_id, user_id, day)
        # Phiếu có lưới ở tháng khác vẫn tính là "đã có lưới" (không quay về cách tính cũ).
        if self.first:
            sources |= self._sources_with_any_grid()
        return grid, sources

    @staticmethod
    def _sources_with_any_grid():
        from app.models import (
            ConstructionWorkDailyStaffing,
            PersonnelTask,
            PersonnelTaskDailyStaffing,
            ProjectTaskDailyStaffing,
            RepairDailyStaffing,
        )

        incident_of = dict(
            PersonnelTask.objects.filter(work_type='incident', incident_id__isnull=False).values_list('id', 'incident_id')
        )
        found = set()
        for task_id in PersonnelTaskDailyStaffing.objects.values_list('personnel_task_id', flat=True).distinct():
            found.add(('INCIDENT', incident_of[task_id]) if task_id in incident_of else ('MAINTENANCE', task_id))
        found.update(('CONSTRUCTION', pk) for pk in ConstructionWorkDailyStaffing.objects.values_list('construction_work_id', flat=True).distinct())
        found.update(('REPAIR', pk) for pk in RepairDailyStaffing.objects.values_list('repair_id', flat=True).distinct())
        found.update(('PROJECT_TASK', pk) for pk in ProjectTaskDailyStaffing.objects.values_list('task_id', flat=True).distinct())
        return found

    def _load_session_days(self):
        from app.models import OvertimeSession, OvertimeSessionMember

        rows = OvertimeSessionMember.objects.exclude(session__status=OvertimeSession.STATUS_CANCELLED).exclude(
            review_status=OvertimeSessionMember.REVIEW_REJECTED,
        ).exclude(session__ot_source__in=(OvertimeSession.SOURCE_TRAVEL_OUT, OvertimeSession.SOURCE_TRAVEL_BACK))
        if self.first:
            rows = rows.filter(session__work_date__gte=self.first, session__work_date__lte=self.last)
        return set(rows.values_list('user_id', 'session__work_date'))

    def _load_managed(self):
        scope = managed_scope()
        return scope.start, scope.sources, scope.all

    def _managed(self, record_type, source_id, day):
        if self.managed_from is None or day < self.managed_from:
            return False
        if self.manage_all:
            return True
        kind = RECORD_KIND.get(record_type)
        if record_type == 'PROJECT_TASK':
            if source_id not in self.task_project:
                from app.models import ProjectTask
                self.task_project[source_id] = ProjectTask.objects.filter(pk=source_id).values_list('project_id', flat=True).first()
            source_id = self.task_project[source_id]
        return (kind, source_id) in self.managed_sources

    def remember(self, employee_id, day, row_start, row_end):
        """Dòng giữ nguyên (chỉnh tay / từ phiên) vẫn chiếm giờ trong ngày của người đó."""
        span = interval(row_start, row_end)
        if span:
            self.taken.setdefault((employee_id, day), []).append(span)

    def allow(self, *, employee_id, record_type, source_id, day, row_start, row_end):
        """(được ghi?, số phút còn lại khi trùng một phần hoặc None = giữ nguyên số giờ đã tính)."""
        if (record_type, source_id) in self.grid_sources and (record_type, source_id, employee_id, day) not in self.grid:
            return False, None
        if (employee_id, day) in self.session_days:
            return False, None
        if self._managed(record_type, source_id, day):
            return False, None
        span = interval(row_start, row_end)
        if span is None:
            return True, None
        taken = self.taken.setdefault((employee_id, day), [])
        free = uncovered(span, taken)
        if free <= 0:
            return False, None
        taken.append(span)
        return True, (None if free == span[1] - span[0] else free)
