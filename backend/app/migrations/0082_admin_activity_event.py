# Generated manually for admin activity feed

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0081_project_file'),
    ]

    operations = [
        migrations.CreateModel(
            name='AdminActivityEvent',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('event_type', models.CharField(
                    choices=[
                        ('project_created', 'Tạo dự án'),
                        ('project_status_changed', 'Đổi trạng thái dự án'),
                        ('project_phase_status_changed', 'Đổi trạng thái giai đoạn'),
                        ('project_item_status_changed', 'Đổi trạng thái hạng mục'),
                        ('project_task_status_changed', 'Đổi trạng thái task dự án'),
                        ('maintenance_created', 'Tạo công việc định kỳ'),
                        ('maintenance_status_changed', 'Đổi trạng thái công việc định kỳ'),
                        ('incident_created', 'Tạo công việc đột xuất'),
                        ('incident_status_changed', 'Đổi trạng thái công việc đột xuất'),
                        ('construction_created', 'Tạo công việc thi công'),
                        ('construction_status_changed', 'Đổi trạng thái công việc thi công'),
                        ('user_login', 'Đăng nhập hệ thống'),
                    ],
                    db_index=True,
                    max_length=64,
                )),
                ('actor_name', models.CharField(blank=True, default='', max_length=255)),
                ('entity_type', models.CharField(blank=True, default='', max_length=64)),
                ('entity_id', models.IntegerField(blank=True, db_index=True, null=True)),
                ('entity_label', models.CharField(blank=True, default='', max_length=512)),
                ('project_id', models.IntegerField(blank=True, db_index=True, null=True)),
                ('metadata', models.JSONField(blank=True, default=dict)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('actor', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='admin_activity_events',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'admin_activity_events',
                'ordering': ['id'],
            },
        ),
        migrations.AddIndex(
            model_name='adminactivityevent',
            index=models.Index(fields=['created_at'], name='admin_act_created_idx'),
        ),
        migrations.AddIndex(
            model_name='adminactivityevent',
            index=models.Index(fields=['event_type', 'created_at'], name='admin_act_type_created_idx'),
        ),
    ]
