# Đổi tên index activity_logs. Bỏ qua nếu tên cũ không còn trên DB.

from django.db import migrations

from app.db_migration_utils import rename_mysql_index_if_exists


def _forwards(apps, schema_editor):
    rename_mysql_index_if_exists(
        schema_editor,
        table='activity_logs',
        old_name='activity_logs_timestamp_idx',
        new_name='activity_lo_timesta_ef2c57_idx',
        create_columns=('timestamp',),
    )
    rename_mysql_index_if_exists(
        schema_editor,
        table='activity_logs',
        old_name='activity_logs_module_action_idx',
        new_name='activity_lo_module_9e6d2a_idx',
        create_columns=('module', 'action'),
    )
    rename_mysql_index_if_exists(
        schema_editor,
        table='activity_logs',
        old_name='activity_logs_user_ts_idx',
        new_name='activity_lo_user_id_e40ffe_idx',
        create_columns=('user_id', 'timestamp'),
    )


def _backwards(apps, schema_editor):
    rename_mysql_index_if_exists(
        schema_editor,
        table='activity_logs',
        old_name='activity_lo_timesta_ef2c57_idx',
        new_name='activity_logs_timestamp_idx',
    )
    rename_mysql_index_if_exists(
        schema_editor,
        table='activity_logs',
        old_name='activity_lo_module_9e6d2a_idx',
        new_name='activity_logs_module_action_idx',
    )
    rename_mysql_index_if_exists(
        schema_editor,
        table='activity_logs',
        old_name='activity_lo_user_id_e40ffe_idx',
        new_name='activity_logs_user_ts_idx',
    )


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0098_activity_log'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.RenameIndex(
                    model_name='activitylog',
                    new_name='activity_lo_timesta_ef2c57_idx',
                    old_name='activity_logs_timestamp_idx',
                ),
                migrations.RenameIndex(
                    model_name='activitylog',
                    new_name='activity_lo_module_9e6d2a_idx',
                    old_name='activity_logs_module_action_idx',
                ),
                migrations.RenameIndex(
                    model_name='activitylog',
                    new_name='activity_lo_user_id_e40ffe_idx',
                    old_name='activity_logs_user_ts_idx',
                ),
            ],
            database_operations=[
                migrations.RunPython(_forwards, _backwards),
            ],
        ),
    ]
