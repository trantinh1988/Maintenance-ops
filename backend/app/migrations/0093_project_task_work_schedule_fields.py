from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        (
            'app',
            '0092_rename_projects_converted_warranty_idx_projects_convert_215bcd_idx',
        ),
    ]

    operations = [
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
