# Merge parallel 0066 migrations into a single head.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0066_rename_proj_task_doc_task_idx_project_tas_task_id_80d901_idx_and_more'),
        ('app', '0066_project_progress_effort_fields'),
    ]

    operations = []
