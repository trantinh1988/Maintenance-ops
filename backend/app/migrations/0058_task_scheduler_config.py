# Generated manually for TaskSchedulerConfig

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0057_backup_schedule_fk'),
    ]

    operations = [
        migrations.CreateModel(
            name='TaskSchedulerConfig',
            fields=[
                ('id', models.PositiveSmallIntegerField(default=1, editable=False, primary_key=True, serialize=False)),
                ('reminder_enabled', models.BooleanField(default=True, help_text='Bật nhắc trước deadline')),
                (
                    'reminder_hours_before_due',
                    models.PositiveIntegerField(
                        default=24,
                        help_text='Số giờ trước hạn để gửi nhắc (task chưa done/pending)',
                    ),
                ),
                ('daily_digest_enabled', models.BooleanField(default=False, help_text='Bật báo cáo tóm tắt hằng ngày')),
                (
                    'daily_digest_time',
                    models.TimeField(
                        blank=True,
                        help_text='Giờ gửi báo cáo (theo timezone bên dưới), ví dụ 08:00',
                        null=True,
                    ),
                ),
                (
                    'timezone',
                    models.CharField(
                        default='Asia/Ho_Chi_Minh',
                        help_text='Múi giờ cho digest & nhắc',
                        max_length=64,
                    ),
                ),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'verbose_name': 'Cấu hình lịch Task / Telegram',
                'db_table': 'task_scheduler_config',
            },
        ),
    ]
