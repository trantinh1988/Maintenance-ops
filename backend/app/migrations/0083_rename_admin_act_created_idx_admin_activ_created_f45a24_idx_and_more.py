# Nhánh song song từ 0082 — tự sinh trên một số môi trường (VPS) khi makemigrations
# chạy trước khi deploy migration overtime. Giữ operations rỗng để tránh RenameIndex trùng
# trên DB đã có index từ 0082; nội dung index khớp models.py hiện tại.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0082_admin_activity_event'),
    ]

    operations = []
