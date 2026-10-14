# Sao chép người phụ trách và người thực hiện từ hạng mục nhỏ đã chuyển bảo hành.

from django.db import migrations


def _append_user_id(ids, seen, raw):
    if isinstance(raw, dict):
        raw = raw.get('id')
    try:
        uid = int(raw)
    except (TypeError, ValueError):
        return
    if uid <= 0 or uid in seen:
        return
    seen.add(uid)
    ids.append(uid)


def backfill_warranty_people(apps, schema_editor):
    WarrantyProject = apps.get_model('app', 'WarrantyProject')
    ConstructionWork = apps.get_model('app', 'ConstructionWork')
    Assignment = apps.get_model('app', 'ConstructionWorkAssignment')

    warranties = list(
        WarrantyProject.objects.exclude(source_construction_work_id=None).only(
            'id', 'source_construction_work_id', 'leader_id', 'executor_ids',
        )
    )
    work_ids = [row.source_construction_work_id for row in warranties if row.source_construction_work_id]
    if not work_ids:
        return

    works = {
        work.id: work
        for work in ConstructionWork.objects.filter(id__in=work_ids).only(
            'id', 'leader_id', 'employee_id', 'employee_ids',
        )
    }
    assignments = {}
    for work_id, user_id in Assignment.objects.filter(
        construction_work_id__in=work_ids,
    ).values_list('construction_work_id', 'user_id'):
        assignments.setdefault(work_id, []).append(user_id)

    to_update = []
    for warranty in warranties:
        work = works.get(warranty.source_construction_work_id)
        if work is None:
            continue
        changed = False
        if not warranty.leader_id and work.leader_id:
            warranty.leader_id = work.leader_id
            changed = True
        if not warranty.executor_ids:
            ids = []
            seen = set()
            for raw in work.employee_ids or []:
                _append_user_id(ids, seen, raw)
            _append_user_id(ids, seen, work.employee_id)
            for user_id in assignments.get(work.id, []):
                _append_user_id(ids, seen, user_id)
            if ids:
                warranty.executor_ids = ids
                changed = True
        if changed:
            to_update.append(warranty)

    if to_update:
        WarrantyProject.objects.bulk_update(to_update, ['leader_id', 'executor_ids'])


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0169_warranty_project_leader_executors'),
    ]

    operations = [
        migrations.RunPython(backfill_warranty_people, migrations.RunPython.noop),
    ]
