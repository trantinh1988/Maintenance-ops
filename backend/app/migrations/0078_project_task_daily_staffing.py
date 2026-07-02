from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0077_seed_system_roles'),
    ]

    operations = [
        migrations.CreateModel(
            name='ProjectTaskDailyStaffing',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('work_date', models.DateField(db_index=True, help_text='Ngày làm việc trên công việc')),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                (
                    'created_by',
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name='created_task_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    'task',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='daily_staffing',
                        to='app.projecttask',
                    ),
                ),
                (
                    'user',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='project_task_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                'db_table': 'project_task_daily_staffing',
                'ordering': ['work_date', 'user_id'],
            },
        ),
        migrations.AddIndex(
            model_name='projecttaskdailystaffing',
            index=models.Index(fields=['task_id', 'work_date'], name='project_tas_task_id_8a1f2d_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttaskdailystaffing',
            index=models.Index(fields=['user_id', 'work_date'], name='project_tas_user_id_4c9e81_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttaskdailystaffing',
            index=models.Index(fields=['task_id', 'user_id'], name='project_tas_task_id_2b7f04_idx'),
        ),
        migrations.AlterUniqueTogether(
            name='projecttaskdailystaffing',
            unique_together={('task', 'user', 'work_date')},
        ),
    ]
