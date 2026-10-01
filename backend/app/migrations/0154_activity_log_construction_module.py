from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0153_equipment_movement_location_locked'),
    ]

    operations = [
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
                ],
                db_index=True,
                max_length=50,
            ),
        ),
    ]
