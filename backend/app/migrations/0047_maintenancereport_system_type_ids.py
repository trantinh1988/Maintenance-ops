# Migration: Cho phép biên bản gắn với 1 hoặc nhiều hệ thống (hiển thị dạng Tag).

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0046_maintenanceschedule_operating_year'),
    ]

    operations = [
        migrations.AddField(
            model_name='maintenancereport',
            name='system_type_ids',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ID hệ thống (1 hoặc nhiều) để hiển thị dạng Tag. Rỗng thì lấy từ plan_item.',
            ),
        ),
    ]
