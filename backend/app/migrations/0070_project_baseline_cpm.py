# Sprint 6 — Baseline + Critical Path (CPM)

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0069_project_version'),
    ]

    operations = [
        migrations.CreateModel(
            name='ProjectBaseline',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(db_index=True, max_length=200)),
                ('description', models.TextField(blank=True, default='')),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('created_by', models.ForeignKey(
                    blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                    related_name='created_project_baselines', to='app.user',
                )),
                ('project', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='baselines', to='app.project',
                )),
            ],
            options={
                'db_table': 'project_baselines',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddField(
            model_name='project',
            name='active_baseline',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='active_for_projects', to='app.projectbaseline',
                help_text='Baseline đang so sánh trên Workspace/Gantt',
            ),
        ),
        migrations.CreateModel(
            name='ProjectBaselineItem',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('entity_type', models.CharField(
                    choices=[
                        ('project', 'Dự án'), ('phase', 'Giai đoạn'),
                        ('item', 'Hạng mục'), ('task', 'Công việc'),
                    ],
                    max_length=20,
                )),
                ('entity_id', models.PositiveBigIntegerField()),
                ('start_date', models.DateField(blank=True, null=True)),
                ('finish_date', models.DateField(blank=True, null=True)),
                ('duration_days', models.IntegerField(blank=True, null=True)),
                ('progress_percent', models.IntegerField(default=0)),
                ('baseline', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='items', to='app.projectbaseline',
                )),
            ],
            options={
                'db_table': 'project_baseline_items',
            },
        ),
        migrations.AddField(
            model_name='projecttask',
            name='is_critical',
            field=models.BooleanField(
                db_index=True, default=False,
                help_text='Thuộc đường găng (CPM) — cập nhật bởi critical-path engine',
            ),
        ),
        migrations.AddIndex(
            model_name='projectbaseline',
            index=models.Index(fields=['project_id', 'created_at'], name='proj_baseline_proj_dt_idx'),
        ),
        migrations.AddIndex(
            model_name='projectbaselineitem',
            index=models.Index(
                fields=['baseline_id', 'entity_type', 'entity_id'],
                name='proj_baseline_item_ent_idx',
            ),
        ),
        migrations.AddConstraint(
            model_name='projectbaselineitem',
            constraint=models.UniqueConstraint(
                fields=('baseline', 'entity_type', 'entity_id'),
                name='uniq_baseline_entity',
            ),
        ),
    ]
