from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0059_alter_building_options_alter_incident_options_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='backupschedule',
            name='days_of_week',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Các ngày trong tuần chạy backup [0=Th2 … 6=CN]. Ưu tiên hơn day_of_week.',
            ),
        ),
    ]
