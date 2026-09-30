# Index rename do makemigrations tự sinh: projects_converted_warranty_idx (32 ký tự)
# không tồn tại trong migration state của 0091 (index thật là projects_conv_warranty_idx).
# RenameIndex trên tên đó ném ValueError: No index named projects_converted_warranty_idx
# và chặn 0093. Chỉ đổi tên trên DB khi index cũ còn đó.

from django.db import migrations

from app.db_migration_utils import ensure_projects_warranty_index


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0091_project_warranty_conversion'),
    ]

    operations = [
        migrations.RunPython(ensure_projects_warranty_index, migrations.RunPython.noop),
    ]
