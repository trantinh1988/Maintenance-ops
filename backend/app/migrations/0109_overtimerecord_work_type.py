# Migration 0109 – OvertimeRecord.work_type (Loại từ Lịch công tác)

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0108_alter_overtimerecord_ot_end_time_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='overtimerecord',
            name='work_type',
            field=models.CharField(
                blank=True,
                db_index=True,
                default='',
                help_text='Loại trên Lịch công tác: maintenance/incident/construction/repair/project',
                max_length=20,
            ),
        ),
    ]
