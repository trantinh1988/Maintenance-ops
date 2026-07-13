# Migration 0106 – OvertimeRecord unique key includes work_date
# (1 OT row per employee / source / calendar day — khớp expand Lịch công tác)

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0105_public_holiday'),
    ]

    operations = [
        migrations.AlterUniqueTogether(
            name='overtimerecord',
            unique_together={('employee', 'source_type', 'source_id', 'work_date')},
        ),
    ]
