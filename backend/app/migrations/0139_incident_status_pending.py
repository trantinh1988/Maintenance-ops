# Add Incident.status choice value "pending" (Chờ thực hiện)

from django.db import migrations, models


def forwards_map_transferred_to_pending(apps, schema_editor):
    Incident = apps.get_model('app', 'Incident')
    Incident.objects.filter(status='transferred').update(status='pending')


def backwards_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0138_backfill_incident_workflow'),
    ]

    operations = [
        migrations.AlterField(
            model_name='incident',
            name='status',
            field=models.CharField(
                choices=[
                    ('open', 'Open'),
                    ('pending', 'Pending'),
                    ('in_progress', 'In Progress'),
                    ('resolved', 'Resolved'),
                    ('closed', 'Closed'),
                    ('transferred', 'Transferred'),
                ],
                db_index=True,
                default='open',
                max_length=50,
            ),
        ),
        migrations.RunPython(forwards_map_transferred_to_pending, backwards_noop),
    ]
