# Backfill Incident workflow fields from linked PersonnelTask

from django.db import migrations
from django.db.models import Q


def forwards(apps, schema_editor):
    Incident = apps.get_model('app', 'Incident')
    PersonnelTask = apps.get_model('app', 'PersonnelTask')
    UserBuildingAssignment = apps.get_model('app', 'UserBuildingAssignment')
    Building = apps.get_model('app', 'Building')

    # Snapshot address from building
    for inc in Incident.objects.filter(Q(address__isnull=True) | Q(address='')).select_related('building').iterator():
        addr = getattr(inc.building, 'address', None) if inc.building_id else None
        if addr:
            Incident.objects.filter(pk=inc.pk).update(address=addr)

    # Copy leader / dates / pool from linked PT
    for task in (
        PersonnelTask.objects.filter(work_type='incident', incident_id__isnull=False)
        .exclude(status__in=['cancelled', 'deleted', 'inactive'])
        .order_by('-id')
        .iterator()
    ):
        inc = Incident.objects.filter(pk=task.incident_id).first()
        if not inc:
            continue
        updates = {}
        if task.leader_id and not inc.leader_id:
            updates['leader_id'] = task.leader_id
        if task.execution_date and not inc.execution_start:
            updates['execution_start'] = task.execution_date
        if task.end_date and not inc.execution_end:
            updates['execution_end'] = task.end_date
        pool = list(
            UserBuildingAssignment.objects.filter(
                personnel_task_id=task.id,
                status='active',
            ).values_list('user_id', flat=True)
        )
        if pool and not (inc.assigned_user_ids or []):
            seen = set()
            ordered = []
            if task.leader_id:
                ordered.append(task.leader_id)
                seen.add(task.leader_id)
            for uid in pool:
                if uid not in seen:
                    ordered.append(uid)
                    seen.add(uid)
            updates['assigned_user_ids'] = ordered
        if inc.status == 'open' and (task.leader_id or pool):
            updates['status'] = 'in_progress'
        if updates:
            Incident.objects.filter(pk=inc.pk).update(**updates)


def backwards(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0137_incident_workflow_fields'),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
