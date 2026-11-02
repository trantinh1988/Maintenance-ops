"""
Vòng đời dự án: chuyển trạng thái hợp lệ + tự ghi mốc nghiệm thu / đóng.

Trước đây PATCH `status` nhận mọi giá trị (vd. Lập kế hoạch → Đã đóng) và không ghi
ngày nghiệm thu / ngày đóng, nên báo cáo và chuyển bảo hành thiếu dữ liệu.
Serializer gọi `apply_status_change` để mọi đường sửa (form, đổi nhanh trên danh sách)
theo cùng một luật với action `accept` / `close`.
"""
from __future__ import annotations

from datetime import date
from typing import Optional

PROJECT_ACTIVE_STATUSES = ('planning', 'in_progress', 'pending_acceptance')
# Dự án đang thi công thật — còn mở dù đã qua ngày kết thúc dự kiến
PROJECT_RUNNING_STATUSES = ('in_progress', 'pending_acceptance')
PROJECT_FINISHED_STATUSES = ('accepted', 'closed')

# Trạng thái được phép khi tạo mới
PROJECT_INITIAL_STATUSES = ('planning', 'in_progress')

PROJECT_STATUS_TRANSITIONS = {
    'planning': ('in_progress', 'cancelled'),
    'in_progress': ('planning', 'pending_acceptance', 'accepted', 'cancelled'),
    'pending_acceptance': ('in_progress', 'accepted', 'cancelled'),
    # Mở lại nghiệm thu (khi chưa chuyển bảo hành) hoặc đóng dự án
    'accepted': ('pending_acceptance', 'closed'),
    # Mở lại dự án đã đóng
    'closed': ('accepted',),
    'cancelled': ('planning',),
}

STATUS_LABELS = {
    'planning': 'Lập kế hoạch',
    'in_progress': 'Đang thực hiện',
    'pending_acceptance': 'Chờ nghiệm thu',
    'accepted': 'Đã nghiệm thu',
    'closed': 'Đã đóng',
    'cancelled': 'Đã hủy',
}


def allowed_next_statuses(current: Optional[str]) -> tuple:
    return PROJECT_STATUS_TRANSITIONS.get(current or 'planning', ())


def status_change_error(project, new_status: str) -> Optional[str]:
    """Trả về câu báo lỗi (tiếng Việt) nếu không được chuyển sang `new_status`."""
    current = getattr(project, 'status', None) if project is not None else None
    if project is None:
        if new_status not in PROJECT_INITIAL_STATUSES:
            return 'Dự án mới chỉ được ở trạng thái Lập kế hoạch hoặc Đang thực hiện.'
        return None
    if new_status == current:
        return None
    if new_status not in allowed_next_statuses(current):
        return (
            f'Không thể chuyển từ "{STATUS_LABELS.get(current, current)}" '
            f'sang "{STATUS_LABELS.get(new_status, new_status)}".'
        )
    if (
        current == 'accepted'
        and new_status == 'pending_acceptance'
        and getattr(project, 'converted_to_warranty', False)
    ):
        return 'Dự án đã chuyển bảo hành — không thể mở lại nghiệm thu.'
    return None


def apply_status_change(project, attrs: dict, user=None, today: Optional[date] = None) -> dict:
    """
    Bổ sung các trường đi kèm khi đổi trạng thái (gọi sau khi đã kiểm tra hợp lệ).
    `project` = None khi tạo mới. Trả về `attrs` đã bổ sung.
    """
    new_status = attrs.get('status')
    if not new_status:
        return attrs
    current = getattr(project, 'status', None) if project is not None else None
    if new_status == current:
        return attrs
    today = today or date.today()
    actor = user if getattr(user, 'is_authenticated', False) else None

    def current_value(field):
        if field in attrs:
            return attrs[field]
        return getattr(project, field, None) if project is not None else None

    if new_status == 'in_progress' and not current_value('start_date'):
        attrs['start_date'] = today

    if new_status == 'accepted':
        if current == 'closed':
            # Mở lại dự án đã đóng: bỏ mốc đóng
            attrs['closed_date'] = None
            attrs['closed_by'] = None
            if project is not None and project.actual_end_date == project.closed_date:
                attrs['actual_end_date'] = None
        else:
            if not current_value('acceptance_date'):
                attrs['acceptance_date'] = today
            attrs['accepted_by'] = actor

    if new_status == 'closed':
        closed = current_value('closed_date') or today
        attrs['closed_date'] = closed
        attrs['closed_by'] = actor
        if not current_value('actual_end_date'):
            attrs['actual_end_date'] = closed

    if current == 'accepted' and new_status == 'pending_acceptance':
        attrs['acceptance_date'] = None
        attrs['accepted_by'] = None

    return attrs
