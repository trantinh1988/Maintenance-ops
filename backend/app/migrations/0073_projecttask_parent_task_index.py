from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0072_project_task_document_file_max_length'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['parent_task_id'], name='project_tas_parent__idx'),
        ),
    ]
