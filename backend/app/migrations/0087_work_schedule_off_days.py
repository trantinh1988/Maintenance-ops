from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0086_work_schedule_settings'),
    ]

    operations = [
        migrations.AddField(
            model_name='workschedulesettings',
            name='saturday_off',
            field=models.BooleanField(default=False, help_text='Thứ Bảy là ngày nghỉ (ngoài giờ). Mặc định: Thứ Bảy là ngày hành chính.'),
        ),
        migrations.AddField(
            model_name='workschedulesettings',
            name='sunday_off',
            field=models.BooleanField(default=True, help_text='Chủ nhật là ngày nghỉ (ngoài giờ)'),
        ),
    ]
