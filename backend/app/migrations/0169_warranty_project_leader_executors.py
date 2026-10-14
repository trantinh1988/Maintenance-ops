# Người phụ trách + người thực hiện trên công trình bảo hành.

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0168_lead_work_bell_popup_log'),
    ]

    operations = [
        migrations.AddField(
            model_name='warrantyproject',
            name='leader',
            field=models.ForeignKey(
                blank=True,
                help_text='Người phụ trách',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='led_warranty_projects',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='warrantyproject',
            name='executor_ids',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Danh sách ID người thực hiện',
            ),
        ),
        migrations.AddIndex(
            model_name='warrantyproject',
            index=models.Index(fields=['leader_id'], name='warranty_leader_idx'),
        ),
    ]
