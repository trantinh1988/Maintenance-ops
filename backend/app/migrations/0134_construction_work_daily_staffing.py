from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0133_personnel_task_daily_staffing'),
    ]

    operations = [
        migrations.CreateModel(
            name='ConstructionWorkDailyStaffing',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('work_date', models.DateField(db_index=True, help_text='Ngày làm việc trên hạng mục nhỏ')),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                (
                    'construction_work',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='daily_staffing',
                        to='app.constructionwork',
                    ),
                ),
                (
                    'created_by',
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name='created_construction_work_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    'user',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='construction_work_daily_staffing',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                'db_table': 'construction_work_daily_staffing',
                'ordering': ['work_date', 'user_id'],
            },
        ),
        migrations.AddIndex(
            model_name='constructionworkdailystaffing',
            index=models.Index(fields=['construction_work_id', 'work_date'], name='cw_daily_work_date_idx'),
        ),
        migrations.AddIndex(
            model_name='constructionworkdailystaffing',
            index=models.Index(fields=['user_id', 'work_date'], name='cw_daily_user_date_idx'),
        ),
        migrations.AddIndex(
            model_name='constructionworkdailystaffing',
            index=models.Index(fields=['construction_work_id', 'user_id'], name='cw_daily_work_user_idx'),
        ),
        migrations.AlterUniqueTogether(
            name='constructionworkdailystaffing',
            unique_together={('construction_work', 'user', 'work_date')},
        ),
    ]
