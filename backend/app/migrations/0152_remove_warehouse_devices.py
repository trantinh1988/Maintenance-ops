"""Gỡ module Kho thiết bị: bảng + quyền warehouse_devices."""

from django.db import migrations, models


def strip_warehouse_devices_permissions(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all():
        perms = role.permissions if isinstance(role.permissions, dict) else {}
        if 'warehouse_devices' not in perms:
            continue
        perms = dict(perms)
        perms.pop('warehouse_devices', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all():
        perms = user.permissions if isinstance(user.permissions, dict) else {}
        if 'warehouse_devices' not in perms:
            continue
        perms = dict(perms)
        perms.pop('warehouse_devices', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0151_warehouse_device_sku_free_category'),
    ]

    operations = [
        migrations.DeleteModel(name='WarehouseDeviceReturnLine'),
        migrations.DeleteModel(name='WarehouseDeviceReturn'),
        migrations.DeleteModel(name='WarehouseDeviceSlipLine'),
        migrations.DeleteModel(name='WarehouseDeviceSlip'),
        migrations.DeleteModel(name='WarehouseDeviceSku'),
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
                ],
                db_index=True,
                max_length=50,
            ),
        ),
        migrations.RunPython(strip_warehouse_devices_permissions, noop_reverse),
    ]
