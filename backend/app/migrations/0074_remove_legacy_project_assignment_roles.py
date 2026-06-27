from django.db import migrations


def remap_legacy_roles(apps, schema_editor):
    ProjectAssignment = apps.get_model('app', 'ProjectAssignment')
    ProjectAssignment.objects.filter(role='coordinator').update(role='deputy_commander')
    ProjectAssignment.objects.filter(role='observer').update(role='technician')


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0073_projecttask_parent_task_index'),
    ]

    operations = [
        migrations.RunPython(remap_legacy_roles, migrations.RunPython.noop),
    ]
