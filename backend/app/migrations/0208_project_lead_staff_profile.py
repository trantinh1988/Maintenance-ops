"""Phụ trách dự án = hồ sơ nhân viên (2026-11-12): dự án đang trỏ tới tài khoản đăng nhập có liên kết
hồ sơ (`User.staff_profile`) → trỏ tới hồ sơ, như người phụ trách các loại việc khác.
Chỉ đổi dữ liệu; cập nhật hàng loạt nên không phát chuông / Telegram «đổi người phụ trách».
Phạm vi quyền so theo `task_subject_ids` (tài khoản ↔ hồ sơ) nên người dùng không mất quyền."""
from django.db import migrations


def forwards(apps, schema_editor):
    Project = apps.get_model('app', 'Project')
    User = apps.get_model('app', 'User')
    links = dict(
        User.objects.filter(staff_profile__isnull=False).values_list('id', 'staff_profile_id')
    )
    if not links:
        return
    for account_id, profile_id in links.items():
        Project.objects.filter(project_manager_id=account_id).update(project_manager_id=profile_id)


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0207_company_branding'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
