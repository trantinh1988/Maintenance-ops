from django.db import migrations, models

from app.db_migration_utils import ensure_projects_warranty_index


class Migration(migrations.Migration):

    dependencies = [
        (
            'app',
            '0092_rename_projects_converted_warranty_idx_projects_convert_215bcd_idx',
        ),
    ]

    operations = [
        # 0092 có thể đã được ghi nhận với operations rỗng trên DB cũ.
        # Chạy lại bước chuẩn hóa index trước khi thêm cột — idempotent, không RenameIndex.
        migrations.RunPython(ensure_projects_warranty_index, migrations.RunPython.noop),
        migrations.AddField(
            model_name='projecttask',
            name='excluded_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Ngày tạm ngưng trên Lịch công tác (không đồng bộ Tab Phân công)',
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='excluded_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD)',
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='overtime_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Ngày ghi nhận ngoài giờ trên Lịch công tác',
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='overtime_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD)',
            ),
        ),
    ]
