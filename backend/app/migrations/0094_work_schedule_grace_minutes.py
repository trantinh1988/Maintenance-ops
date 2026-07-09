from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0093_project_task_work_schedule_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='workschedulesettings',
            name='after_hours_grace_minutes',
            field=models.PositiveSmallIntegerField(
                default=60,
                help_text='Ngưỡng phút sau giờ kết thúc HC để tự tính ngoài giờ (ví dụ: 30/45/60).',
            ),
        ),
    ]
