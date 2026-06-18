from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0060_backupschedule_days_of_week'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='building',
            index=models.Index(fields=['parent_id', 'building_type'], name='buildings_parent_type_idx'),
        ),
        migrations.AddIndex(
            model_name='incident',
            index=models.Index(fields=['status', 'reported_at'], name='incidents_status_reported_idx'),
        ),
        migrations.AddIndex(
            model_name='incident',
            index=models.Index(fields=['building_id', 'status'], name='incidents_building_status_idx'),
        ),
        migrations.AddIndex(
            model_name='incident',
            index=models.Index(fields=['system_type_id', 'status'], name='incidents_system_status_idx'),
        ),
        migrations.AddIndex(
            model_name='repair',
            index=models.Index(fields=['status', 'receive_date'], name='repairs_status_receive_idx'),
        ),
        migrations.AddIndex(
            model_name='constructionwork',
            index=models.Index(fields=['status', 'start_date'], name='constr_work_status_start_idx'),
        ),
        migrations.AddIndex(
            model_name='constructionwork',
            index=models.Index(fields=['building_name'], name='constr_work_building_idx'),
        ),
        migrations.AddIndex(
            model_name='personneltask',
            index=models.Index(fields=['incident_id', 'work_type'], name='personnel_incident_work_idx'),
        ),
    ]
