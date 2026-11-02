"""Quyền của người hỏi — dùng đúng hàm của ứng dụng (ma trận vai trò + phạm vi dữ liệu).

Người dùng luôn lấy từ request (không bao giờ từ tham số Gemini sinh ra). Mỗi tool kiểm quyền module
nguồn và lọc theo phạm vi giống trang tương ứng: vai trò giới hạn (SCOPED_ROLES) chỉ thấy việc mình
phụ trách / được phân công; xem việc của người khác cần quyền xem toàn bộ (Bảng công việc «Xem tất cả»
hoặc Lịch công tác).
"""
from app.permissions import is_scoped_role, user_has_module_action

MODULE = 'data_assistant'


def can(user, module, action='view'):
    return user_has_module_action(user, module, action)


def can_any(user, *modules):
    return any(can(user, module) for module in modules)


def sees_everyone(user):
    """Xem được việc / lịch của mọi người (không chỉ của mình)."""
    from app.services.staff_task_service import user_oversees_tasks

    if is_scoped_role(user):
        return False
    return user_oversees_tasks(user) or can(user, 'hr_schedule')


def subject_ids(user):
    """Tài khoản đăng nhập + hồ sơ nhân viên đã liên kết = một người."""
    from app.services.staff_task_service import task_subject_ids

    return set(task_subject_ids(user))


def person_ids(person_id):
    """Mọi id của cùng một người: hồ sơ nhân viên + tài khoản đăng nhập trỏ tới hồ sơ đó."""
    from app.models import User

    ids = {int(person_id)}
    profile = User.objects.filter(pk=person_id).values_list('staff_profile_id', flat=True).first()
    if profile:
        ids.add(profile)
    root = profile or int(person_id)
    ids.update(User.objects.filter(staff_profile_id=root).values_list('id', flat=True))
    return ids
