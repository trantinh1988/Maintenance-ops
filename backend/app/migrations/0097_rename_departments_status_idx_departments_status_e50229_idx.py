# Đổi tên index departments.status. Bỏ qua nếu tên cũ không còn trên DB.

from django.db import migrations

from app.db_migration_utils import rename_mysql_index_if_exists


def _forwards(apps, schema_editor):
    rename_mysql_index_if_exists(
        schema_editor,
        table='departments',
        old_name='departments_status_idx',
        new_name='departments_status_e50229_idx',
        create_columns=('status',),
    )


def _backwards(apps, schema_editor):
    rename_mysql_index_if_exists(
        schema_editor,
        table='departments',
        old_name='departments_status_e50229_idx',
        new_name='departments_status_idx',
    )


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0096_merge_20260711_1228'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.RenameIndex(
                    model_name='department',
                    new_name='departments_status_e50229_idx',
                    old_name='departments_status_idx',
                ),
            ],
            database_operations=[
                migrations.RunPython(_forwards, _backwards),
            ],
        ),
    ]
