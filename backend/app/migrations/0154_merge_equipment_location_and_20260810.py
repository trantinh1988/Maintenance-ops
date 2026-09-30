# Gộp hai nhánh lá cùng số 0153:
# - 0153_equipment_movement_location_locked (thêm location_locked)
# - 0153_merge_20260810_1004 (merge có sẵn trên VPS)
# Không có operations. Chỉ để migrate hết "multiple leaf nodes".

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0153_equipment_movement_location_locked'),
        ('app', '0153_merge_20260810_1004'),
    ]

    operations = [
    ]
