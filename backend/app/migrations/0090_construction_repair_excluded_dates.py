from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0089_rename_admin_act_created_idx_admin_activ_created_f45a24_idx_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='constructionwork',
            name='excluded_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ngày tạm ngưng (không hiển thị Lịch công tác), ví dụ: ["2026-07-06"]',
            ),
        ),
        migrations.AddField(
            model_name='constructionwork',
            name='excluded_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD, value text)',
            ),
        ),
        migrations.AddField(
            model_name='repair',
            name='excluded_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ngày tạm ngưng (không hiển thị Lịch công tác), ví dụ: ["2026-07-06"]',
            ),
        ),
        migrations.AddField(
            model_name='repair',
            name='excluded_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD, value text)',
            ),
        ),
    ]
