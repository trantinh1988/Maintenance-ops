"""Kho thiết bị: SKU theo số lượng + phiếu mượn tạm / xuất công trình / trả."""

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models

WD_ACTIONS = ['view', 'create', 'edit', 'delete']
FULL_ACCESS_ROLES = frozenset({'admin', 'manager'})
WAREHOUSE_KEEPER = 'warehouse_keeper'


def inject_warehouse_devices_permissions(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all():
        perms = role.permissions if isinstance(role.permissions, dict) else {}
        perms = dict(perms)
        materials = perms.get('materials') if isinstance(perms.get('materials'), dict) else None
        if materials:
            perms['warehouse_devices'] = {
                action: bool(materials.get(action)) for action in WD_ACTIONS
            }
        elif role.code in FULL_ACCESS_ROLES or role.code == WAREHOUSE_KEEPER:
            perms['warehouse_devices'] = {action: True for action in WD_ACTIONS}
        else:
            perms['warehouse_devices'] = {action: False for action in WD_ACTIONS}
        role.permissions = perms
        role.save(update_fields=['permissions'])
        User.objects.filter(role=role.code).update(permissions=role.permissions or {})

    for user in User.objects.filter(role__in=list(FULL_ACCESS_ROLES) + [WAREHOUSE_KEEPER]):
        perms = user.permissions if isinstance(user.permissions, dict) else {}
        if isinstance(perms.get('warehouse_devices'), dict):
            continue
        perms = dict(perms)
        materials = perms.get('materials') if isinstance(perms.get('materials'), dict) else None
        if materials:
            perms['warehouse_devices'] = {
                action: bool(materials.get(action)) for action in WD_ACTIONS
            }
        else:
            perms['warehouse_devices'] = {action: True for action in WD_ACTIONS}
        user.permissions = perms
        user.save(update_fields=['permissions'])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0149_warrantyproject_custom_warranty_months'),
    ]

    operations = [
        migrations.CreateModel(
            name='WarehouseDeviceSku',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(help_text='VD: Camera IP 4MP', max_length=255)),
                ('code', models.CharField(db_index=True, help_text='Mã nhanh: CAM-IP', max_length=50, unique=True)),
                ('category', models.CharField(
                    choices=[
                        ('camera', 'Camera'),
                        ('switch', 'Switch'),
                        ('fire_alarm', 'Báo cháy'),
                        ('security', 'Báo động'),
                        ('audio', 'Âm thanh'),
                        ('other', 'Khác'),
                    ],
                    db_index=True,
                    default='other',
                    max_length=30,
                )),
                ('unit', models.CharField(default='cái', max_length=30)),
                ('qty_on_hand', models.PositiveIntegerField(default=0, help_text='Tồn khả dụng trong kho')),
                ('status', models.CharField(
                    choices=[('active', 'Đang dùng'), ('inactive', 'Ngưng')],
                    db_index=True,
                    default='active',
                    max_length=20,
                )),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='warehouse_device_skus_created',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'warehouse_device_skus',
                'ordering': ['category', 'name', 'code'],
            },
        ),
        migrations.CreateModel(
            name='WarehouseDeviceSlip',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('slip_code', models.CharField(db_index=True, max_length=50, unique=True)),
                ('issue_type', models.CharField(
                    choices=[('loan', 'Mượn tạm'), ('issue', 'Xuất công trình')],
                    db_index=True,
                    max_length=20,
                )),
                ('destination_type', models.CharField(
                    blank=True,
                    choices=[
                        ('project', 'Dự án'),
                        ('maintenance', 'Công trình bảo trì'),
                        ('construction', 'Công việc thi công'),
                        ('personal', 'Cá nhân'),
                    ],
                    max_length=20,
                    null=True,
                )),
                ('checkout_at', models.DateTimeField(db_index=True)),
                ('expected_return_at', models.DateTimeField(blank=True, db_index=True, null=True)),
                ('purpose_label', models.CharField(blank=True, max_length=255, null=True)),
                ('notes', models.TextField(blank=True, null=True)),
                ('status', models.CharField(
                    choices=[
                        ('open', 'Đang mang'),
                        ('partially_returned', 'Trả một phần'),
                        ('closed', 'Đã đóng'),
                        ('cancelled', 'Đã hủy'),
                    ],
                    db_index=True,
                    default='open',
                    max_length=30,
                )),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('borrower', models.ForeignKey(
                    on_delete=django.db.models.deletion.PROTECT,
                    related_name='warehouse_device_borrowed',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('building', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='warehouse_device_slips',
                    to='app.building',
                )),
                ('construction_work', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='warehouse_device_slips',
                    to='app.constructionwork',
                )),
                ('issued_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='warehouse_device_issued',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('project', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='warehouse_device_slips',
                    to='app.project',
                )),
            ],
            options={
                'db_table': 'warehouse_device_slips',
                'ordering': ['-checkout_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='WarehouseDeviceSlipLine',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('qty_out', models.PositiveIntegerField()),
                ('qty_returned', models.PositiveIntegerField(default=0)),
                ('notes', models.CharField(blank=True, max_length=255, null=True)),
                ('sku', models.ForeignKey(
                    on_delete=django.db.models.deletion.PROTECT,
                    related_name='slip_lines',
                    to='app.warehousedevicesku',
                )),
                ('slip', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='lines',
                    to='app.warehousedeviceslip',
                )),
            ],
            options={
                'db_table': 'warehouse_device_slip_lines',
                'ordering': ['id'],
            },
        ),
        migrations.CreateModel(
            name='WarehouseDeviceReturn',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('return_slip_code', models.CharField(db_index=True, max_length=50, unique=True)),
                ('returned_at', models.DateTimeField(db_index=True)),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('received_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='warehouse_device_received',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('slip', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='returns',
                    to='app.warehousedeviceslip',
                )),
            ],
            options={
                'db_table': 'warehouse_device_returns',
                'ordering': ['-returned_at', '-id'],
            },
        ),
        migrations.CreateModel(
            name='WarehouseDeviceReturnLine',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('qty_in', models.PositiveIntegerField()),
                ('return_header', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='lines',
                    to='app.warehousedevicereturn',
                )),
                ('slip_line', models.ForeignKey(
                    on_delete=django.db.models.deletion.PROTECT,
                    related_name='return_lines',
                    to='app.warehousedeviceslipline',
                )),
            ],
            options={
                'db_table': 'warehouse_device_return_lines',
                'ordering': ['id'],
            },
        ),
        migrations.AddIndex(
            model_name='warehousedevicesku',
            index=models.Index(fields=['category', 'status'], name='wd_sku_cat_status_idx'),
        ),
        migrations.AddIndex(
            model_name='warehousedeviceslip',
            index=models.Index(fields=['issue_type', 'status'], name='wd_slip_type_status_idx'),
        ),
        migrations.AddIndex(
            model_name='warehousedeviceslip',
            index=models.Index(fields=['status', 'expected_return_at'], name='wd_slip_status_due_idx'),
        ),
        migrations.AddIndex(
            model_name='warehousedeviceslip',
            index=models.Index(fields=['borrower', 'status'], name='wd_slip_borrower_st_idx'),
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
                    ('warehouse_devices', 'Kho thiết bị'),
                ],
                db_index=True,
                max_length=50,
            ),
        ),
        migrations.RunPython(inject_warehouse_devices_permissions, noop_reverse),
    ]
