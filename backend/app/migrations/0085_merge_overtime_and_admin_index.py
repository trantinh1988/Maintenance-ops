# Gộp hai nhánh migration song song sau 0082:
# - overtime_dates (0083 -> 0084)
# - admin activity index rename (0083_rename)

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0084_seed_saturday_overtime'),
        ('app', '0083_rename_admin_act_created_idx_admin_activ_created_f45a24_idx_and_more'),
    ]

    operations = []
