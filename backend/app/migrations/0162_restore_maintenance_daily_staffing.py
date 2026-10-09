"""Bổ sung lịch ngày công cho đợt bảo trì có nhân sự nhưng chưa có phân công theo ngày."""

from django.db import migrations


def restore_missing_workdays(apps, schema_editor):
    from django.core.management import call_command
    call_command('restore_maintenance_daily_staffing', '--quiet')


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0161_system_device_config_note'),
    ]

    operations = [
        migrations.RunPython(restore_missing_workdays, migrations.RunPython.noop),
    ]
