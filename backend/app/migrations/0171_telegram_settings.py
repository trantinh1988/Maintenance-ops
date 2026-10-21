"""Cài đặt Telegram, liên kết nhân viên, và quyền trang Hệ thống."""

from django.db import migrations, models
import django.db.models.deletion


def _grant(code):
    allowed = code in ('admin', 'manager')
    return {'view': allowed, 'edit': allowed}


def add_system_telegram(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or not role.permissions:
            continue
        perms = dict(role.permissions)
        perms['system_telegram'] = _grant(role.code)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or not user.permissions:
            continue
        if 'system_telegram' in user.permissions:
            continue
        perms = dict(user.permissions)
        perms['system_telegram'] = _grant(user.role)
        user.permissions = perms
        user.save(update_fields=['permissions'])


def _exec_ignore_exists(cursor, sql):
    try:
        cursor.execute(sql)
    except Exception as exc:
        code = exc.args[0] if getattr(exc, 'args', None) else None
        if code in (1060, 1061, 1826):
            return
        raise


def add_user_telegram_columns(apps, schema_editor):
    """users.telegram_chat_id có thể đã tồn tại từ bản cũ."""
    with schema_editor.connection.cursor() as cursor:
        description = schema_editor.connection.introspection.get_table_description(cursor, 'users')
        existing = {col.name for col in description}
        if 'telegram_chat_id' not in existing:
            _exec_ignore_exists(cursor, 'ALTER TABLE users ADD COLUMN telegram_chat_id bigint NULL')
        if 'telegram_username' not in existing:
            _exec_ignore_exists(
                cursor,
                "ALTER TABLE users ADD COLUMN telegram_username varchar(64) NOT NULL DEFAULT ''",
            )
        if 'telegram_chat_id' not in existing:
            _exec_ignore_exists(cursor, 'CREATE INDEX users_telegram_chat_id_idx ON users (telegram_chat_id)')
        if 'telegram_link_code' not in existing:
            _exec_ignore_exists(cursor, 'ALTER TABLE users ADD COLUMN telegram_link_code varchar(32) NULL')
            _exec_ignore_exists(cursor, 'CREATE UNIQUE INDEX users_telegram_link_code_uniq ON users (telegram_link_code)')


def remove_user_telegram_columns(apps, schema_editor):
    with schema_editor.connection.cursor() as cursor:
        for column in ('telegram_username', 'telegram_link_code'):
            try:
                cursor.execute(f'ALTER TABLE users DROP COLUMN {column}')
            except Exception:
                pass


def remove_system_telegram(apps, schema_editor):
    Role = apps.get_model('app', 'Role')
    User = apps.get_model('app', 'User')

    for role in Role.objects.all().iterator():
        if not isinstance(role.permissions, dict) or 'system_telegram' not in role.permissions:
            continue
        perms = dict(role.permissions)
        perms.pop('system_telegram', None)
        role.permissions = perms
        role.save(update_fields=['permissions'])

    for user in User.objects.all().iterator():
        if not isinstance(user.permissions, dict) or 'system_telegram' not in user.permissions:
            continue
        perms = dict(user.permissions)
        perms.pop('system_telegram', None)
        user.permissions = perms
        user.save(update_fields=['permissions'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0170_backfill_warranty_people_from_construction'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.AddField(
                    model_name='user',
                    name='telegram_chat_id',
                    field=models.BigIntegerField(blank=True, db_index=True, help_text='Chat Telegram sau khi nhân viên bấm Start với bot', null=True),
                ),
                migrations.AddField(
                    model_name='user',
                    name='telegram_link_code',
                    field=models.CharField(blank=True, help_text='Mã /start để gắn nhân viên với bot', max_length=32, null=True, unique=True),
                ),
                migrations.AddField(
                    model_name='user',
                    name='telegram_username',
                    field=models.CharField(blank=True, default='', help_text='Username Telegram', max_length=64),
                ),
            ],
            database_operations=[
                migrations.RunPython(add_user_telegram_columns, remove_user_telegram_columns),
            ],
        ),
        migrations.CreateModel(
            name='TelegramSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('is_active', models.BooleanField(default=False, help_text='Bật gửi tin Telegram')),
                ('bot_token', models.CharField(blank=True, default='', max_length=128)),
                ('bot_username', models.CharField(blank=True, default='', max_length=64)),
                ('app_base_url', models.CharField(blank=True, default='', help_text='Địa chỉ UI gắn vào tin', max_length=255)),
                ('send_time', models.TimeField(default='06:30:00', help_text='Giờ gửi việc trong ngày')),
                ('send_target', models.CharField(choices=[('today', 'Hôm nay'), ('tomorrow', 'Ngày mai')], default='today', max_length=16)),
                ('notify_maintenance', models.BooleanField(default=True)),
                ('notify_repair', models.BooleanField(default=True)),
                ('notify_incident', models.BooleanField(default=True)),
                ('notify_construction', models.BooleanField(default=True)),
                ('notify_project', models.BooleanField(default=True)),
                ('notify_lead', models.BooleanField(default=True)),
                ('notify_executor', models.BooleanField(default=True)),
                ('incident_immediate', models.BooleanField(default=True, help_text='Sự cố gửi ngay khi lưu lưới')),
                ('notify_on_change', models.BooleanField(default=True, help_text='Gửi khi rút khỏi lưới hoặc đổi ca')),
                ('last_run', models.DateTimeField(blank=True, null=True)),
                ('next_run', models.DateTimeField(blank=True, null=True)),
                ('update_offset', models.BigIntegerField(default=0, help_text='Offset getUpdates của bot')),
                ('bot_ok', models.BooleanField(default=False)),
                ('bot_checked_at', models.DateTimeField(blank=True, null=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'telegram_settings',
            },
        ),
        migrations.CreateModel(
            name='TelegramDigestStamp',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('work_date', models.DateField(db_index=True)),
                ('fingerprint', models.CharField(max_length=64)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='telegram_digest_stamps', to='app.user')),
            ],
            options={
                'db_table': 'telegram_digest_stamps',
                'unique_together': {('user', 'work_date')},
            },
        ),
        migrations.CreateModel(
            name='TelegramMessageLog',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('recipient_name', models.CharField(blank=True, default='', max_length=255)),
                ('source_type', models.CharField(blank=True, default='', max_length=20)),
                ('source_id', models.PositiveIntegerField(blank=True, null=True)),
                ('work_date', models.DateField(blank=True, null=True)),
                ('kind', models.CharField(choices=[('scheduled', 'Theo giờ'), ('immediate', 'Gửi ngay'), ('change', 'Đổi lịch'), ('removal', 'Rút phân công'), ('test', 'Tin thử')], db_index=True, default='scheduled', max_length=20)),
                ('status', models.CharField(choices=[('sent', 'Đã gửi'), ('skipped', 'Bỏ qua'), ('failed', 'Lỗi')], db_index=True, default='sent', max_length=20)),
                ('detail', models.TextField(blank=True, default='')),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('user', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='telegram_message_logs', to='app.user')),
            ],
            options={
                'db_table': 'telegram_message_logs',
                'ordering': ['-created_at', '-id'],
            },
        ),
        migrations.RunPython(add_system_telegram, remove_system_telegram),
    ]
