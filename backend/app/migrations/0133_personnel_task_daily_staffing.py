from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0132_backfill_incident_codes'),
    ]

    operations = [
        migrations.CreateModel(
            name='PersonnelTaskDailyStaffing',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('work_date', models.DateField(db_index=True, help_text='Ngày làm việc trên công việc Điều phối')),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                (
                    'created_by',
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name='created_personnel_task_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    'personnel_task',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='daily_staffing',
                        to='app.personneltask',
                    ),
                ),
                (
                    'user',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='personnel_task_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                'db_table': 'personnel_task_daily_staffing',
                'ordering': ['work_date', 'user_id'],
            },
        ),
        migrations.AddIndex(
            model_name='personneltaskdailystaffing',
            index=models.Index(fields=['personnel_task_id', 'work_date'], name='pt_daily_task_date_idx'),
        ),
        migrations.AddIndex(
            model_name='personneltaskdailystaffing',
            index=models.Index(fields=['user_id', 'work_date'], name='pt_daily_user_date_idx'),
        ),
        migrations.AddIndex(
            model_name='personneltaskdailystaffing',
            index=models.Index(fields=['personnel_task_id', 'user_id'], name='pt_daily_task_user_idx'),
        ),
        migrations.AlterUniqueTogether(
            name='personneltaskdailystaffing',
            unique_together={('personnel_task', 'user', 'work_date')},
        ),
    ]
