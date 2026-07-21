# Generated manually for bell notification feed

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0134_construction_work_daily_staffing'),
    ]

    operations = [
        migrations.CreateModel(
            name='BellEvent',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('event_type', models.CharField(
                    choices=[
                        ('incident_created', 'Tạo sự cố'),
                        ('repair_created', 'Tạo sửa chữa'),
                        ('project_created', 'Tạo dự án'),
                        ('construction_work_created', 'Tạo hạng mục nhỏ'),
                    ],
                    db_index=True,
                    max_length=64,
                )),
                ('actor_name', models.CharField(blank=True, default='', max_length=255)),
                ('entity_type', models.CharField(blank=True, default='', max_length=64)),
                ('entity_id', models.IntegerField(blank=True, db_index=True, null=True)),
                ('entity_label', models.CharField(blank=True, default='', max_length=512)),
                ('metadata', models.JSONField(blank=True, default=dict)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('actor', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='bell_events',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'bell_events',
                'ordering': ['id'],
            },
        ),
        migrations.AddIndex(
            model_name='bellevent',
            index=models.Index(fields=['created_at'], name='bell_events_created_idx'),
        ),
        migrations.AddIndex(
            model_name='bellevent',
            index=models.Index(fields=['event_type', 'created_at'], name='bell_events_type_created_idx'),
        ),
    ]
