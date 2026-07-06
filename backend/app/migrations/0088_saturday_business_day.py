from django.db import migrations, models


def saturday_as_business_day(apps, schema_editor):
    WorkScheduleSettings = apps.get_model('app', 'WorkScheduleSettings')
    WorkScheduleSettings.objects.filter(pk=1).update(saturday_off=False)


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0087_work_schedule_off_days'),
    ]

    operations = [
        migrations.AlterField(
            model_name='workschedulesettings',
            name='saturday_off',
            field=models.BooleanField(
                default=False,
                help_text='Thứ Bảy là ngày nghỉ (ngoài giờ). Mặc định: Thứ Bảy là ngày hành chính.',
            ),
        ),
        migrations.RunPython(saturday_as_business_day, migrations.RunPython.noop),
    ]
