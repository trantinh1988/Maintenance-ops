# Đồng bộ tên index AdminActivityEvent với models.py (tránh makemigrations lặp trên VPS).

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0088_saturday_business_day'),
    ]

    operations = [
        migrations.RenameIndex(
            model_name='adminactivityevent',
            new_name='admin_activ_created_f45a24_idx',
            old_name='admin_act_created_idx',
        ),
        migrations.RenameIndex(
            model_name='adminactivityevent',
            new_name='admin_activ_event_t_8e5363_idx',
            old_name='admin_act_type_created_idx',
        ),
    ]
