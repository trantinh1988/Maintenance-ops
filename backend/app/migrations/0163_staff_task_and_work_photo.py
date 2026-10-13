"""Task nhân viên + nhật ký ảnh theo ngày, và quyền module tasks."""

from django.db import migrations, models
import django.db.models.deletion


SOURCE_EDIT_MODULES = (
    'assignments_construction',
    'assignments_maintenance',
    'incidents',
    'repairs',
)
SKIP_ROLE_CODES = ('technician', 'warehouse_keeper')


def _tasks_perm(perms, code):
    if code in ('admin', 'manager'):
        return {'view': True, 'edit': True}
    if code in SKIP_ROLE_CODES:
        return {'view': False, 'edit': False}
    if not isinstance(perms, dict) or not perms:
        return None
    any_view = False
    source_edit = False
    for key, actions in perms.items():
        if not isinstance(actions, dict):
            continue
        if actions.get('view') is True:
            any_view = True
        if key in SOURCE_EDIT_MODULES and actions.get('edit') is True:
            source_edit = True
    if not any_view and not source_edit:
        return {'view': False, 'edit': False}
    return {'view': True, 'edit': source_edit}


def grant_tasks(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        perms = dict(role.permissions) if isinstance(role.permissions, dict) else {}
        grant = _tasks_perm(perms, role.code)
        if grant is None:
            continue
        perms['tasks'] = grant
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or not user.permissions:
            continue
        if 'tasks' in user.permissions:
            continue
        perms = dict(user.permissions)
        grant = _tasks_perm(perms, user.role)
        if grant is None:
            continue
        perms['tasks'] = grant
        user.permissions = perms
        user.save(update_fields=['permissions'])


def revoke_tasks(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')
    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or 'tasks' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('tasks', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])
    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or 'tasks' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('tasks', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0162_restore_maintenance_daily_staffing'),
    ]

    operations = [
        migrations.CreateModel(
            name='StaffTask',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('source_type', models.CharField(choices=[('construction', 'Hạng mục nhỏ'), ('maintenance', 'Bảo trì'), ('incident', 'Sự cố'), ('repair', 'Sửa chữa')], db_index=True, max_length=20)),
                ('source_id', models.PositiveIntegerField(db_index=True)),
                ('role', models.CharField(choices=[('lead', 'Phụ trách'), ('worker', 'Thực hiện'), ('both', 'Phụ trách + Thực hiện')], db_index=True, default='worker', max_length=20)),
                ('status', models.CharField(choices=[('assigned', 'Chờ thực hiện'), ('in_progress', 'Đang làm'), ('done', 'Hoàn thành'), ('handed_over', 'Đã bàn giao'), ('cancelled', 'Đã hủy')], db_index=True, default='assigned', max_length=20)),
                ('title', models.CharField(blank=True, default='', max_length=255)),
                ('site_name', models.CharField(blank=True, default='', max_length=255)),
                ('summary', models.TextField(blank=True, default='')),
                ('start_at', models.DateTimeField(blank=True, db_index=True, null=True)),
                ('due_at', models.DateTimeField(blank=True, db_index=True, null=True)),
                ('progress_note', models.TextField(blank=True, default='')),
                ('handover_reason', models.TextField(blank=True, default='')),
                ('handover_note', models.TextField(blank=True, default='')),
                ('handed_over_at', models.DateTimeField(blank=True, null=True)),
                ('completed_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('assignee', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='staff_tasks', to='app.user')),
                ('handed_over_to', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='staff_tasks_received', to='app.user')),
                ('parent_task', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='handoff_children', to='app.stafftask')),
            ],
            options={
                'db_table': 'staff_tasks',
                'ordering': ['due_at', 'start_at', '-id'],
            },
        ),
        migrations.AddIndex(
            model_name='stafftask',
            index=models.Index(fields=['assignee', 'status'], name='staff_task_user_status_idx'),
        ),
        migrations.AddIndex(
            model_name='stafftask',
            index=models.Index(fields=['source_type', 'source_id'], name='staff_task_source_idx'),
        ),
        migrations.AddIndex(
            model_name='stafftask',
            index=models.Index(fields=['status', 'due_at'], name='staff_task_status_due_idx'),
        ),
        migrations.CreateModel(
            name='WorkPhoto',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('source_type', models.CharField(choices=[('construction', 'Hạng mục nhỏ'), ('maintenance', 'Bảo trì'), ('incident', 'Sự cố'), ('repair', 'Sửa chữa')], db_index=True, max_length=20)),
                ('source_id', models.PositiveIntegerField(db_index=True)),
                ('work_date', models.DateField(db_index=True)),
                ('phase', models.CharField(choices=[('before', 'Trước'), ('during', 'Đang làm'), ('after', 'Sau'), ('issue', 'Phát sinh'), ('handover', 'Bàn giao')], db_index=True, default='during', max_length=20)),
                ('file', models.ImageField(max_length=500, upload_to='work_photos/%Y/%m/')),
                ('thumb', models.ImageField(blank=True, max_length=500, upload_to='work_photos/thumbs/%Y/%m/')),
                ('caption', models.CharField(blank=True, default='', max_length=300)),
                ('taken_at', models.DateTimeField(blank=True, null=True)),
                ('checksum', models.CharField(blank=True, db_index=True, default='', max_length=64)),
                ('width', models.PositiveIntegerField(default=0)),
                ('height', models.PositiveIntegerField(default=0)),
                ('file_size', models.PositiveIntegerField(default=0)),
                ('deleted_at', models.DateTimeField(blank=True, db_index=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('staff_task', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='photos', to='app.stafftask')),
                ('uploaded_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='work_photos', to='app.user')),
            ],
            options={
                'db_table': 'work_photos',
                'ordering': ['-work_date', '-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='workphoto',
            index=models.Index(fields=['source_type', 'source_id', 'work_date'], name='work_photo_source_date_idx'),
        ),
        migrations.AddIndex(
            model_name='workphoto',
            index=models.Index(fields=['uploaded_by', 'work_date'], name='work_photo_user_date_idx'),
        ),
        migrations.RunPython(grant_tasks, revoke_tasks),
    ]
