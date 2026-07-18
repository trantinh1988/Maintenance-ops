# Generated manually for personal checkout destination

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0128_add_incidents_repairs_overview_permission'),
    ]

    operations = [
        migrations.AlterField(
            model_name='equipmentasset',
            name='lifecycle_status',
            field=models.CharField(
                choices=[
                    ('in_stock', 'Trong kho'),
                    ('allocated_project', 'Đang cấp dự án'),
                    ('allocated_maintenance', 'Đang cấp bảo trì'),
                    ('allocated_incident', 'Đang cấp sự cố'),
                    ('allocated_construction', 'Đang cấp thi công'),
                    ('allocated_personal', 'Đang cấp cá nhân'),
                    ('under_repair', 'Đang sửa chữa'),
                    ('pending_replacement', 'Chờ thay thế'),
                ],
                db_index=True,
                default='in_stock',
                max_length=40,
            ),
        ),
        migrations.AlterField(
            model_name='equipmentmovement',
            name='destination_type',
            field=models.CharField(
                blank=True,
                choices=[
                    ('project', 'Dự án'),
                    ('maintenance', 'Công trình bảo trì'),
                    ('incident', 'Công việc sự cố'),
                    ('construction', 'Công việc thi công'),
                    ('repair', 'Sửa chữa'),
                    ('personal', 'Cá nhân'),
                ],
                max_length=20,
                null=True,
            ),
        ),
    ]
