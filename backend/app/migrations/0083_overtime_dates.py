# Generated manually for Sunday overtime (ngoài giờ) support

from django.db import migrations, models
from django.utils import timezone


def _merge_sunday_overtime(existing, sundays):
    merged = list(existing or [])
    seen = set(merged)
    for d in sundays:
        if d not in seen:
            merged.append(d)
            seen.add(d)
    return merged


def seed_sunday_overtime(apps, schema_editor):
    PersonnelTask = apps.get_model('app', 'PersonnelTask')
    ConstructionWork = apps.get_model('app', 'ConstructionWork')
    Repair = apps.get_model('app', 'Repair')

    for task in PersonnelTask.objects.filter(work_type='incident').iterator():
        start = task.execution_date
        end = task.end_date or task.execution_date
        if not start:
            continue
        sundays = _merge_sunday_overtime([], _sunday_dates(start, end))
        if sundays:
            task.overtime_dates = _merge_sunday_overtime(task.overtime_dates, sundays)
            task.save(update_fields=['overtime_dates'])

    for cw in ConstructionWork.objects.iterator():
        start = cw.start_date
        end = cw.end_date or cw.start_date
        if not start:
            continue
        sundays = _sunday_dates(start, end)
        if sundays:
            cw.overtime_dates = _merge_sunday_overtime(cw.overtime_dates, sundays)
            cw.save(update_fields=['overtime_dates'])

    for repair in Repair.objects.filter(repair_location='at_site').iterator():
        start = repair.receive_date
        end = repair.actual_return_date or repair.receive_date
        if not start:
            continue
        sundays = _sunday_dates(start, end)
        if sundays:
            repair.overtime_dates = _merge_sunday_overtime(repair.overtime_dates, sundays)
            repair.save(update_fields=['overtime_dates'])


def _sunday_dates(start_dt, end_dt):
    from datetime import timedelta

    if timezone.is_aware(start_dt):
        start = timezone.localtime(start_dt).date()
    else:
        start = start_dt.date() if hasattr(start_dt, 'date') else start_dt

    if end_dt:
        if timezone.is_aware(end_dt):
            end = timezone.localtime(end_dt).date()
        else:
            end = end_dt.date() if hasattr(end_dt, 'date') else end_dt
    else:
        end = start

    if end < start:
        end = start

    out = []
    current = start
    while current <= end:
        if current.weekday() == 6:
            out.append(current.isoformat())
        current += timedelta(days=1)
    return out


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0082_admin_activity_event'),
    ]

    operations = [
        migrations.AddField(
            model_name='personneltask',
            name='overtime_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ngày Chủ nhật làm việc ngoài giờ, ví dụ: ["2026-07-05"]',
            ),
        ),
        migrations.AddField(
            model_name='personneltask',
            name='overtime_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text)',
            ),
        ),
        migrations.AddField(
            model_name='constructionwork',
            name='overtime_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ngày Chủ nhật làm việc ngoài giờ, ví dụ: ["2026-07-05"]',
            ),
        ),
        migrations.AddField(
            model_name='constructionwork',
            name='overtime_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text)',
            ),
        ),
        migrations.AddField(
            model_name='repair',
            name='overtime_dates',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ngày Chủ nhật làm việc ngoài giờ (sửa tại công trình), ví dụ: ["2026-07-05"]',
            ),
        ),
        migrations.AddField(
            model_name='repair',
            name='overtime_date_notes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Ghi chú ngoài giờ theo ngày (key YYYY-MM-DD, value text)',
            ),
        ),
        migrations.RunPython(seed_sunday_overtime, migrations.RunPython.noop),
    ]
