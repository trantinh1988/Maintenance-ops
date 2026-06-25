# Resolves parallel 0066 branches after 0065 (index rename was auto-generated on some
# environments; model index names are now explicit in models.py to match 0065).

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0065_project_subtask_documents'),
    ]

    operations = []
