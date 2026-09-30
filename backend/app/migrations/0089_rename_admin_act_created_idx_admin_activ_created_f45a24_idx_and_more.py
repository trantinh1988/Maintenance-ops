# Đồng bộ tên index AdminActivityEvent với models.py.
# RenameIndex thuần sẽ ValueError nếu index cũ không còn trên DB (đã đổi tên / chưa tạo).

from django.db import migrations

from app.db_migration_utils import rename_mysql_index_if_exists


def _rename_admin_activity_indexes(apps, schema_editor):
    rename_mysql_index_if_exists(
        schema_editor,
        table='admin_activity_events',
        old_name='admin_act_created_idx',
        new_name='admin_activ_created_f45a24_idx',
        create_columns=('created_at',),
    )
    rename_mysql_index_if_exists(
        schema_editor,
        table='admin_activity_events',
        old_name='admin_act_type_created_idx',
        new_name='admin_activ_event_t_8e5363_idx',
        create_columns=('event_type', 'created_at'),
    )


def _reverse_admin_activity_indexes(apps, schema_editor):
    rename_mysql_index_if_exists(
        schema_editor,
        table='admin_activity_events',
        old_name='admin_activ_created_f45a24_idx',
        new_name='admin_act_created_idx',
    )
    rename_mysql_index_if_exists(
        schema_editor,
        table='admin_activity_events',
        old_name='admin_activ_event_t_8e5363_idx',
        new_name='admin_act_type_created_idx',
    )


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0088_saturday_business_day'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.RenameIndex(
                    model_name='adminactivityevent',
                    new_name='admin_activ_created_f45a24_idx',
                    old_name='admin_act_created_idx',
                ),
                migrations.RenameIndex(
                    model_name='adminactivityevent',
                    new_name='admin_activ_event_t_8e5363_idx',
                    old_name='admin_act_type_created_idx',
                ),
            ],
            database_operations=[
                migrations.RunPython(
                    _rename_admin_activity_indexes,
                    _reverse_admin_activity_indexes,
                ),
            ],
        ),
    ]
