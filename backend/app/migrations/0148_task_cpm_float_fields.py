"""Sprint 4: persist CPM total_float / free_float on project tasks."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0147_schedule_dependency_types_constraints'),
    ]

    operations = [
        migrations.AddField(
            model_name='projecttask',
            name='total_float',
            field=models.IntegerField(
                blank=True,
                db_index=True,
                help_text='Total float (ngày) — CPM Sprint 4',
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='free_float',
            field=models.IntegerField(
                blank=True,
                db_index=True,
                help_text='Free float (ngày) — CPM Sprint 4',
                null=True,
            ),
        ),
    ]
