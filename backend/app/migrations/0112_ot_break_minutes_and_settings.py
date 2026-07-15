# Migration 0112 – OT break (flexible rest) + WorkScheduleSettings defaults

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0111_userprojectpin'),
    ]

    operations = [
        migrations.AddField(
            model_name='overtimerecord',
            name='gross_hours',
            field=models.DecimalField(
                decimal_places=2,
                default=0,
                help_text='Số giờ gộp (time_to − time_from), chưa trừ nghỉ',
                max_digits=4,
            ),
        ),
        migrations.AddField(
            model_name='overtimerecord',
            name='break_minutes',
            field=models.PositiveSmallIntegerField(
                default=0,
                help_text='Phút nghỉ trong khoảng OT (không tính vào ot_hours)',
            ),
        ),
        migrations.AlterField(
            model_name='overtimerecord',
            name='ot_hours',
            field=models.DecimalField(
                decimal_places=2,
                default=0,
                help_text='Số giờ OT thực tế (đã trừ nghỉ)',
                max_digits=4,
            ),
        ),
        migrations.AddField(
            model_name='workschedulesettings',
            name='default_lunch_break_minutes',
            field=models.PositiveSmallIntegerField(
                default=90,
                help_text='Phút nghỉ mặc định trừ khỏi OT khi break_mode=auto (vd. nghỉ trưa CN full ca).',
            ),
        ),
        migrations.AddField(
            model_name='workschedulesettings',
            name='auto_break_min_ot_minutes',
            field=models.PositiveSmallIntegerField(
                default=360,
                help_text='Chỉ auto-trừ nghỉ khi OT (ngày nghỉ) dài tối thiểu số phút này, hoặc bao phủ full khung HC.',
            ),
        ),
    ]
