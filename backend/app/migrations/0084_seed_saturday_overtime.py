# Seed Saturday overtime for existing records (extend 0083 Sunday-only seed)

from datetime import timedelta

from django.db import migrations
from django.utils import timezone


def _off_day_dates(start_dt, end_dt):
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
        if current.weekday() in (5, 6):  # Sat, Sun
            out.append(current.isoformat())
        current += timedelta(days=1)
    return out


def _merge(existing, additions):
    merged = list(existing or [])
    seen = set(merged)
    for d in additions:
        if d not in seen:
            merged.append(d)
            seen.add(d)
    return merged


def seed_saturday_overtime(apps, schema_editor):
    PersonnelTask = apps.get_model('app', 'PersonnelTask')
    ConstructionWork = apps.get_model('app', 'ConstructionWork')
    Repair = apps.get_model('app', 'Repair')

    for task in PersonnelTask.objects.filter(work_type='incident').iterator():
        start = task.execution_date
        end = task.end_date or task.execution_date
        if not start:
            continue
        saturdays = [d for d in _off_day_dates(start, end) if d and _is_saturday(d)]
        if saturdays:
            task.overtime_dates = _merge(task.overtime_dates, saturdays)
            task.save(update_fields=['overtime_dates'])

    for cw in ConstructionWork.objects.iterator():
        start = cw.start_date
        end = cw.end_date or cw.start_date
        if not start:
            continue
        saturdays = [d for d in _off_day_dates(start, end) if _is_saturday(d)]
        if saturdays:
            cw.overtime_dates = _merge(cw.overtime_dates, saturdays)
            cw.save(update_fields=['overtime_dates'])

    for repair in Repair.objects.filter(repair_location='at_site').iterator():
        start = repair.receive_date
        end = repair.actual_return_date or repair.receive_date
        if not start:
            continue
        saturdays = [d for d in _off_day_dates(start, end) if _is_saturday(d)]
        if saturdays:
            repair.overtime_dates = _merge(repair.overtime_dates, saturdays)
            repair.save(update_fields=['overtime_dates'])


def _is_saturday(iso_date_str):
    from datetime import date
    d = date.fromisoformat(iso_date_str)
    return d.weekday() == 5


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0083_overtime_dates'),
    ]

    operations = [
        migrations.RunPython(seed_saturday_overtime, migrations.RunPython.noop),
    ]
