# Generated manually for daily staffing shift (am/pm/full)

from datetime import date, datetime, time

from django.db import migrations, models
from django.utils import timezone


SHIFT_NOON_MINUTES = 13 * 60


def _to_local_dt(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            return timezone.localtime(value).replace(tzinfo=None)
        return value
    if isinstance(value, date) and not isinstance(value, datetime):
        return datetime.combine(value, time.min)
    return None


def _clip(range_start, range_end, work_date):
    day_start = datetime.combine(work_date, time.min)
    day_end = datetime.combine(work_date, time(23, 59, 59))
    start = range_start if range_start is not None and range_start.date() == work_date else day_start
    end = range_end if range_end is not None and range_end.date() == work_date else day_end
    if end < start:
        end = start
    return start, end


def _infer_shift(range_start, range_end, work_date):
    start, end = _clip(range_start, range_end, work_date)
    start_mins = start.hour * 60 + start.minute
    end_mins = end.hour * 60 + end.minute
    if start_mins < SHIFT_NOON_MINUTES and end_mins > SHIFT_NOON_MINUTES:
        return 'full'
    if end_mins <= SHIFT_NOON_MINUTES:
        return 'am'
    if start_mins >= SHIFT_NOON_MINUTES:
        return 'pm'
    return 'full'


def backfill_shifts(apps, schema_editor):
    PersonnelTask = apps.get_model('app', 'PersonnelTask')
    PersonnelTaskDailyStaffing = apps.get_model('app', 'PersonnelTaskDailyStaffing')
    ConstructionWork = apps.get_model('app', 'ConstructionWork')
    ConstructionWorkDailyStaffing = apps.get_model('app', 'ConstructionWorkDailyStaffing')

    task_cache = {}
    for row in PersonnelTaskDailyStaffing.objects.all().iterator(chunk_size=500):
        task = task_cache.get(row.personnel_task_id)
        if task is None:
            task = PersonnelTask.objects.filter(pk=row.personnel_task_id).only(
                'id', 'execution_date', 'end_date'
            ).first()
            task_cache[row.personnel_task_id] = task
        if not task:
            continue
        rs = _to_local_dt(task.execution_date)
        re = _to_local_dt(task.end_date) or rs
        shift = _infer_shift(rs, re, row.work_date)
        if row.shift != shift:
            PersonnelTaskDailyStaffing.objects.filter(pk=row.pk).update(shift=shift)

    work_cache = {}
    for row in ConstructionWorkDailyStaffing.objects.all().iterator(chunk_size=500):
        work = work_cache.get(row.construction_work_id)
        if work is None:
            work = ConstructionWork.objects.filter(pk=row.construction_work_id).only(
                'id', 'start_date', 'end_date'
            ).first()
            work_cache[row.construction_work_id] = work
        if not work:
            continue
        rs = _to_local_dt(work.start_date)
        re = _to_local_dt(work.end_date) or rs
        shift = _infer_shift(rs, re, row.work_date)
        if row.shift != shift:
            ConstructionWorkDailyStaffing.objects.filter(pk=row.pk).update(shift=shift)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0135_bell_event'),
    ]

    operations = [
        migrations.AddField(
            model_name='personneltaskdailystaffing',
            name='shift',
            field=models.CharField(
                choices=[('full', 'Full'), ('am', 'Sáng'), ('pm', 'Chiều')],
                db_index=True,
                default='full',
                help_text='Ca làm: full=1.0, am/pm=0.5',
                max_length=8,
            ),
        ),
        migrations.AddField(
            model_name='constructionworkdailystaffing',
            name='shift',
            field=models.CharField(
                choices=[('full', 'Full'), ('am', 'Sáng'), ('pm', 'Chiều')],
                db_index=True,
                default='full',
                help_text='Ca làm: full=1.0, am/pm=0.5',
                max_length=8,
            ),
        ),
        migrations.RunPython(backfill_shifts, noop_reverse),
    ]
