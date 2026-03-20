# Generated manually for MaintenanceCycle model

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0003_personneltask_worklog_and_more'),
    ]

    operations = [
        migrations.CreateModel(
            name='MaintenanceCycle',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('ten_chu_ky', models.CharField(db_index=True, max_length=255)),
                ('so_thang_moi_dot', models.IntegerField(db_index=True)),
                ('so_dot_trong_nam', models.IntegerField(db_index=True)),
                ('mo_ta_chi_tiet', models.TextField(blank=True, null=True)),
                ('trang_thai', models.CharField(choices=[('active', 'Active'), ('inactive', 'Inactive')], db_index=True, default='active', max_length=50)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'maintenance_cycles',
            },
        ),
        migrations.AddIndex(
            model_name='maintenancecycle',
            index=models.Index(fields=['so_thang_moi_dot'], name='app_mainten_so_than_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancecycle',
            index=models.Index(fields=['trang_thai'], name='app_mainten_trang_t_idx'),
        ),
    ]
