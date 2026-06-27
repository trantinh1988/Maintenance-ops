# Generated for Sprint 2 — Schedule Engine

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0067_merge_0066_migrations'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='rollup_strategy',
            field=models.CharField(
                db_index=True, default='default',
                help_text='Progress rollup strategy config key', max_length=32,
            ),
        ),
        migrations.AddField(
            model_name='project',
            name='schedule_mode',
            field=models.CharField(
                choices=[('manual', 'Lịch thủ công'), ('auto', 'Lịch tự động')],
                db_index=True, default='manual',
                help_text='Manual: không cascade; Auto: FS auto shift', max_length=20,
            ),
        ),
        migrations.CreateModel(
            name='ProjectScheduleDependency',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('predecessor_type', models.CharField(
                    choices=[('project', 'Dự án'), ('phase', 'Giai đoạn'), ('item', 'Hạng mục'), ('task', 'Công việc')],
                    max_length=20,
                )),
                ('predecessor_id', models.PositiveBigIntegerField()),
                ('successor_type', models.CharField(
                    choices=[('project', 'Dự án'), ('phase', 'Giai đoạn'), ('item', 'Hạng mục'), ('task', 'Công việc')],
                    max_length=20,
                )),
                ('successor_id', models.PositiveBigIntegerField()),
                ('dependency_type', models.CharField(
                    choices=[('FS', 'Finish-to-Start')], default='FS', max_length=4,
                )),
                ('lag_days', models.IntegerField(default=0, help_text='Số ngày nghỉ sau predecessor finish')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('project', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='schedule_dependencies', to='app.project',
                )),
            ],
            options={
                'db_table': 'project_schedule_dependencies',
            },
        ),
        migrations.CreateModel(
            name='ProjectScheduleLog',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('action', models.CharField(
                    choices=[
                        ('preview', 'Xem trước'), ('apply', 'Áp dụng'), ('manual_date_change', 'Sửa ngày thủ công'),
                    ],
                    db_index=True, max_length=30,
                )),
                ('trigger_entity_type', models.CharField(blank=True, default='', max_length=20)),
                ('trigger_entity_id', models.PositiveBigIntegerField(blank=True, null=True)),
                ('trigger_field', models.CharField(blank=True, default='', max_length=50)),
                ('changes_json', models.JSONField(blank=True, default=list)),
                ('impact_summary_json', models.JSONField(blank=True, default=dict)),
                ('committed', models.BooleanField(db_index=True, default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('project', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='schedule_logs', to='app.project',
                )),
                ('triggered_by', models.ForeignKey(
                    blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                    related_name='project_schedule_logs', to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'project_schedule_logs',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='projectscheduledependency',
            index=models.Index(fields=['project_id'], name='proj_sched_dep_proj_idx'),
        ),
        migrations.AddIndex(
            model_name='projectscheduledependency',
            index=models.Index(fields=['predecessor_type', 'predecessor_id'], name='proj_sched_dep_pred_idx'),
        ),
        migrations.AddIndex(
            model_name='projectscheduledependency',
            index=models.Index(fields=['successor_type', 'successor_id'], name='proj_sched_dep_succ_idx'),
        ),
        migrations.AddConstraint(
            model_name='projectscheduledependency',
            constraint=models.UniqueConstraint(
                fields=('project_id', 'predecessor_type', 'predecessor_id', 'successor_type', 'successor_id'),
                name='uniq_project_schedule_dependency',
            ),
        ),
        migrations.AddIndex(
            model_name='projectschedulelog',
            index=models.Index(fields=['project_id', 'created_at'], name='proj_sched_log_proj_dt_idx'),
        ),
        migrations.AddIndex(
            model_name='projectschedulelog',
            index=models.Index(fields=['project_id', 'committed'], name='proj_sched_log_comm_idx'),
        ),
    ]
