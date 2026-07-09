# Index rename do makemigrations tự sinh trên VPS khi 0091 vừa db_index vừa AddIndex.
# Trên DB thực tế index có thể đã mang tên auto (projects_convert_* ) hoặc chưa tồn tại
# tên cũ projects_converted_warranty_idx (32 ký tự, vượt giới hạn 30) — RenameIndex sẽ lỗi 1176.
# Giữ operations rỗng; index hiện có trên projects.converted_to_warranty là đủ.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0091_project_warranty_conversion'),
    ]

    operations = []
