"""Tác vụ nền, cảnh báo hệ thống qua Telegram, mã hóa token bot."""
from django.db import migrations, models


def encrypt_existing_token(apps, schema_editor):
    from app.secret_box import decrypt_secret, encrypt_secret

    TelegramSettings = apps.get_model('app', 'TelegramSettings')
    for row in TelegramSettings.objects.all():
        raw = (row.bot_token or '').strip()
        if not raw or decrypt_secret(raw):
            continue
        row.bot_token = encrypt_secret(raw)
        row.save(update_fields=['bot_token'])


def decrypt_existing_token(apps, schema_editor):
    from app.secret_box import decrypt_secret

    TelegramSettings = apps.get_model('app', 'TelegramSettings')
    for row in TelegramSettings.objects.all():
        plain = decrypt_secret(row.bot_token)
        if plain:
            row.bot_token = plain[:128]
            row.save(update_fields=['bot_token'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0171_telegram_settings'),
    ]

    operations = [
        migrations.AlterField(
            model_name='telegramsettings',
            name='bot_token',
            field=models.CharField(blank=True, default='', help_text='Token bot đã mã hóa (secret_box)', max_length=255),
        ),
        migrations.AddField(
            model_name='telegramsettings',
            name='alert_enabled',
            field=models.BooleanField(default=False, help_text='Gửi cảnh báo hệ thống qua Telegram'),
        ),
        migrations.AddField(
            model_name='telegramsettings',
            name='alert_user_ids',
            field=models.JSONField(blank=True, default=list, help_text='Người nhận cảnh báo hệ thống (user id)'),
        ),
        migrations.AddField(
            model_name='telegramsettings',
            name='alert_disk_percent',
            field=models.PositiveSmallIntegerField(default=85, help_text='Cảnh báo khi ổ đĩa vượt mức %'),
        ),
        migrations.AlterField(
            model_name='telegrammessagelog',
            name='kind',
            field=models.CharField(
                choices=[
                    ('scheduled', 'Theo giờ'),
                    ('immediate', 'Gửi ngay'),
                    ('change', 'Đổi lịch'),
                    ('removal', 'Rút phân công'),
                    ('test', 'Tin thử'),
                    ('alert', 'Cảnh báo hệ thống'),
                ],
                db_index=True,
                default='scheduled',
                max_length=20,
            ),
        ),
        migrations.CreateModel(
            name='JobRun',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('job', models.CharField(db_index=True, max_length=40)),
                ('status', models.CharField(
                    choices=[('running', 'Đang chạy'), ('ok', 'Thành công'), ('failed', 'Lỗi')],
                    db_index=True, default='running', max_length=20,
                )),
                ('trigger', models.CharField(
                    choices=[('schedule', 'Theo lịch'), ('manual', 'Chạy tay')],
                    default='schedule', max_length=20,
                )),
                ('started_at', models.DateTimeField(db_index=True)),
                ('finished_at', models.DateTimeField(blank=True, null=True)),
                ('duration_ms', models.PositiveIntegerField(blank=True, null=True)),
                ('detail', models.TextField(blank=True, default='')),
            ],
            options={
                'db_table': 'job_runs',
                'ordering': ['-started_at', '-id'],
                'indexes': [models.Index(fields=['job', '-started_at'], name='job_runs_job_started_idx')],
            },
        ),
        migrations.CreateModel(
            name='SystemAlertState',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('key', models.CharField(max_length=80, unique=True)),
                ('active', models.BooleanField(db_index=True, default=False)),
                ('message', models.TextField(blank=True, default='')),
                ('first_seen_at', models.DateTimeField(blank=True, null=True)),
                ('last_sent_at', models.DateTimeField(blank=True, null=True)),
                ('resolved_at', models.DateTimeField(blank=True, null=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'system_alert_states',
                'ordering': ['key'],
            },
        ),
        migrations.RunPython(encrypt_existing_token, decrypt_existing_token),
    ]
