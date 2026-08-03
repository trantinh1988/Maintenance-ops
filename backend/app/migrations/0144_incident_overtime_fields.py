from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0143_project_building_contact_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='incident',
            name='excluded_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú tạm ngưng theo ngày (key YYYY-MM-DD)',
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='excluded_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Ngày tạm ngưng trên Lịch công tác, ví dụ: ["2026-08-02"]',
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='overtime_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text/object Khoản OT)',
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='overtime_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Ngày ghi nhận ngoài giờ trên Lịch công tác, ví dụ: ["2026-08-01"]',
            ),
        ),
    ]
