"""Sprint 2: SS/FF/SF dependency types + date constraints on phase/item/task."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0146_project_task_daily_staffing_shift'),
    ]

    operations = [
        migrations.AlterField(
            model_name='projectscheduledependency',
            name='dependency_type',
            field=models.CharField(
                choices=[
                    ('FS', 'Finish-to-Start'),
                    ('SS', 'Start-to-Start'),
                    ('FF', 'Finish-to-Finish'),
                    ('SF', 'Start-to-Finish'),
                ],
                default='FS',
                max_length=4,
            ),
        ),
        migrations.AlterField(
            model_name='projectscheduledependency',
            name='lag_days',
            field=models.IntegerField(
                default=0,
                help_text='Lag (+) / Lead (−) theo ngày lịch. FS: ngày sau finish + lag.',
            ),
        ),
        migrations.AddField(
            model_name='projectphase',
            name='constraint_type',
            field=models.CharField(
                choices=[
                    ('ASAP', 'As Soon As Possible'),
                    ('ALAP', 'As Late As Possible'),
                    ('MSO', 'Must Start On'),
                    ('MFO', 'Must Finish On'),
                    ('SNET', 'Start No Earlier Than'),
                    ('SNLT', 'Start No Later Than'),
                    ('FNET', 'Finish No Earlier Than'),
                    ('FNLT', 'Finish No Later Than'),
                ],
                db_index=True,
                default='ASAP',
                help_text='Ràng buộc lịch (Sprint 2) — ASAP mặc định',
                max_length=8,
            ),
        ),
        migrations.AddField(
            model_name='projectphase',
            name='constraint_date',
            field=models.DateField(
                blank=True,
                db_index=True,
                help_text='Ngày ràng buộc (bắt buộc với MSO/MFO/SNET/SNLT/FNET/FNLT)',
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='projectitem',
            name='constraint_type',
            field=models.CharField(
                choices=[
                    ('ASAP', 'As Soon As Possible'),
                    ('ALAP', 'As Late As Possible'),
                    ('MSO', 'Must Start On'),
                    ('MFO', 'Must Finish On'),
                    ('SNET', 'Start No Earlier Than'),
                    ('SNLT', 'Start No Later Than'),
                    ('FNET', 'Finish No Earlier Than'),
                    ('FNLT', 'Finish No Later Than'),
                ],
                db_index=True,
                default='ASAP',
                help_text='Ràng buộc lịch (Sprint 2) — ASAP mặc định',
                max_length=8,
            ),
        ),
        migrations.AddField(
            model_name='projectitem',
            name='constraint_date',
            field=models.DateField(
                blank=True,
                db_index=True,
                help_text='Ngày ràng buộc (bắt buộc với MSO/MFO/SNET/SNLT/FNET/FNLT)',
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='constraint_type',
            field=models.CharField(
                choices=[
                    ('ASAP', 'As Soon As Possible'),
                    ('ALAP', 'As Late As Possible'),
                    ('MSO', 'Must Start On'),
                    ('MFO', 'Must Finish On'),
                    ('SNET', 'Start No Earlier Than'),
                    ('SNLT', 'Start No Later Than'),
                    ('FNET', 'Finish No Earlier Than'),
                    ('FNLT', 'Finish No Later Than'),
                ],
                db_index=True,
                default='ASAP',
                help_text='Ràng buộc lịch (Sprint 2) — ASAP mặc định',
                max_length=8,
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='constraint_date',
            field=models.DateField(
                blank=True,
                db_index=True,
                help_text='Ngày ràng buộc (bắt buộc với MSO/MFO/SNET/SNLT/FNET/FNLT)',
                null=True,
            ),
        ),
    ]
