# Migration 0107 – OvertimeRecord.building_name (Công trình từ Lịch công tác)

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0106_overtimerecord_unique_with_work_date'),
    ]

    operations = [
        migrations.AddField(
            model_name='overtimerecord',
            name='building_name',
            field=models.CharField(
                blank=True,
                default='',
                help_text='Tên công trình (từ Lịch công tác)',
                max_length=255,
            ),
        ),
        migrations.AlterField(
            model_name='overtimerecord',
            name='source_code',
            field=models.CharField(
                blank=True,
                default='',
                help_text='Mã phiếu nguồn (nội bộ)',
                max_length=100,
            ),
        ),
    ]
