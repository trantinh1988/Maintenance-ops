from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0097_rename_departments_status_idx_departments_status_e50229_idx'),
    ]

    operations = [
        migrations.CreateModel(
            name='ActivityLog',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('timestamp', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('user_display', models.CharField(blank=True, default='', max_length=255)),
                ('action', models.CharField(
                    choices=[
                        ('login', 'Đăng nhập'),
                        ('logout', 'Đăng xuất'),
                        ('create', 'Tạo mới'),
                        ('update', 'Cập nhật'),
                        ('delete', 'Xóa'),
                    ],
                    db_index=True,
                    max_length=20,
                )),
                ('module', models.CharField(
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
                    ],
                    db_index=True,
                    max_length=50,
                )),
                ('module_display', models.CharField(blank=True, default='', max_length=100)),
                ('object_id', models.CharField(blank=True, default='', max_length=50)),
                ('object_name', models.CharField(blank=True, default='', max_length=500)),
                ('description', models.TextField(blank=True, default='')),
                ('ip_address', models.GenericIPAddressField(blank=True, null=True)),
                ('user', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='activity_logs',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'activity_logs',
                'ordering': ['-timestamp'],
                'indexes': [
                    models.Index(fields=['timestamp'], name='activity_logs_timestamp_idx'),
                    models.Index(fields=['module', 'action'], name='activity_logs_module_action_idx'),
                    models.Index(fields=['user_id', 'timestamp'], name='activity_logs_user_ts_idx'),
                ],
            },
        ),
    ]
