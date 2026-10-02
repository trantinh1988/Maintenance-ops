from django.db import migrations, models
import django.db.models.deletion


RESOURCE_MODULES = (
    'resources_operation',
    'resources_technical',
    'resources_system',
)
RESOURCE_ACTIONS = ('view', 'create', 'edit', 'delete')


def _actions(enabled):
    return {action: action in enabled for action in RESOURCE_ACTIONS}


def _grants_for_role(code):
    if code in ('admin', 'manager'):
        enabled = set(RESOURCE_ACTIONS)
    elif code in ('office', 'sale'):
        enabled = {'view'}
    elif code == 'project_manager':
        enabled = {'view', 'create', 'edit'}
    else:
        enabled = set()
    return {module: _actions(enabled) for module in RESOURCE_MODULES}


def _merge(perms, code):
    if not isinstance(perms, dict) or not perms:
        return perms, False
    grants = _grants_for_role(code)
    merged = dict(perms)
    changed = False
    for module, actions in grants.items():
        if module not in merged:
            merged[module] = actions
            changed = True
    return merged, changed


def seed_resource_permissions(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')
    for role in Role.objects.all():
        merged, changed = _merge(role.permissions, role.code)
        if not changed:
            continue
        role.permissions = merged
        role.save(update_fields=['permissions'])
    for user in User.objects.all().only('id', 'role', 'permissions'):
        merged, changed = _merge(user.permissions, user.role)
        if not changed:
            continue
        user.permissions = merged
        user.save(update_fields=['permissions'])


def unseed_resource_permissions(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    def strip(perms):
        if not isinstance(perms, dict) or not perms:
            return perms, False
        merged = dict(perms)
        changed = False
        for module in RESOURCE_MODULES:
            if module in merged:
                merged.pop(module, None)
                changed = True
        return merged, changed

    for role in Role.objects.all():
        merged, changed = strip(role.permissions)
        if changed:
            role.permissions = merged
            role.save(update_fields=['permissions'])
    for user in User.objects.all().only('id', 'permissions'):
        merged, changed = strip(user.permissions)
        if changed:
            user.permissions = merged
            user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0154_activity_log_construction_module'),
    ]

    operations = [
        migrations.CreateModel(
            name='ResourceFile',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('category', models.CharField(
                    choices=[
                        ('operation', 'Hướng dẫn vận hành'),
                        ('technical', 'Tài liệu kỹ thuật'),
                        ('system_info', 'Thông tin hệ thống'),
                    ],
                    db_index=True,
                    max_length=20,
                )),
                ('name', models.CharField(help_text='Tên tài liệu', max_length=255)),
                ('file', models.FileField(max_length=500, upload_to='resource_files/%Y/%m/')),
                ('file_size', models.PositiveIntegerField(default=0)),
                ('notes', models.TextField(blank=True, default='')),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('building', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='resource_files',
                    to='app.building',
                )),
                ('system_type', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='resource_files',
                    to='app.systemtype',
                )),
                ('uploaded_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='uploaded_resource_files',
                    to='app.user',
                )),
            ],
            options={
                'db_table': 'resource_files',
                'ordering': ['-created_at'],
                'indexes': [
                    models.Index(fields=['category', 'building'], name='res_file_cat_bldg_idx'),
                ],
            },
        ),
        migrations.AlterField(
            model_name='activitylog',
            name='module',
            field=models.CharField(
                choices=[
                    ('auth', 'Xác thực'),
                    ('projects', 'Dự án'),
                    ('maintenance', 'Bảo trì'),
                    ('warranty', 'Bảo hành'),
                    ('repair', 'Sửa chữa'),
                    ('incident', 'Sự cố'),
                    ('equipment', 'Thiết bị'),
                    ('users', 'Người dùng'),
                    ('buildings', 'Công trình'),
                    ('assignments', 'Phân công'),
                    ('hr', 'Nhân sự'),
                    ('materials', 'Vật tư'),
                    ('construction', 'Hạng mục nhỏ'),
                    ('resources', 'Tài nguyên'),
                ],
                db_index=True,
                max_length=50,
            ),
        ),
        migrations.RunPython(seed_resource_permissions, unseed_resource_permissions),
    ]
