from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0122_reseed_warehouse_keeper_permissions'),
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
                ],
                db_index=True,
                max_length=50,
            ),
        ),
    ]
