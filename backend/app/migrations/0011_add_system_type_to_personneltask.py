# Generated manually

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0010_remove_task_project_remove_taskassignment_task_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='personneltask',
            name='system_type',
            field=models.ForeignKey(
                blank=True,
                help_text='Hệ thống (chỉ dùng cho bảo trì)',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='personnel_tasks',
                to='app.systemtype'
            ),
        ),
        migrations.AddIndex(
            model_name='personneltask',
            index=models.Index(fields=['system_type_id'], name='app_personn_system__idx'),
        ),
    ]
