# Migration: Thêm Địa chỉ, Số điện thoại, Nơi sửa chữa (Sửa tại công ty / Sửa tại công trình)

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0047_maintenancereport_system_type_ids'),
    ]

    operations = [
        migrations.AddField(
            model_name='repair',
            name='address',
            field=models.CharField(blank=True, help_text='Địa chỉ (công trình/khách hàng)', max_length=500, null=True),
        ),
        migrations.AddField(
            model_name='repair',
            name='phone',
            field=models.CharField(blank=True, help_text='Số điện thoại liên hệ', max_length=50, null=True),
        ),
        migrations.AddField(
            model_name='repair',
            name='repair_location',
            field=models.CharField(
                blank=True,
                choices=[('at_company', 'Sửa tại công ty'), ('at_site', 'Sửa tại công trình')],
                help_text='Nơi sửa chữa: tại công ty hoặc tại công trình',
                max_length=50,
                null=True,
            ),
        ),
    ]
