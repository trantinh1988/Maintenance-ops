# Generated manually

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0004_maintenancecycle'),
    ]

    operations = [
        migrations.CreateModel(
            name='MaintenancePlan',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('start_date', models.DateField(db_index=True, help_text='Ngày bắt đầu hợp đồng')),
                ('end_date', models.DateField(db_index=True, help_text='Ngày hết hạn hợp đồng')),
                ('status', models.CharField(db_index=True, default='active', max_length=50)),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('schedule', models.OneToOneField(help_text='Liên kết với lịch bảo trì (hợp đồng)', on_delete=django.db.models.deletion.CASCADE, related_name='plan', to='app.maintenanceschedule')),
            ],
            options={
                'db_table': 'maintenance_plans',
            },
        ),
        migrations.CreateModel(
            name='MaintenancePlanItem',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('so_thu_tu_dot', models.IntegerField(db_index=True, help_text='Số thứ tự đợt (1, 2, 3...)')),
                ('chu_ky_thang', models.IntegerField(help_text='Chu kỳ tháng (3, 4, 6)')),
                ('ngay_du_kien', models.DateField(db_index=True, help_text='Ngày dự kiến (tự động tính)')),
                ('ngay_thuc_hien', models.DateField(blank=True, db_index=True, help_text='Ngày thực hiện thực tế', null=True)),
                ('trang_thai', models.CharField(choices=[('planned', 'Planned'), ('in_progress', 'In Progress'), ('done', 'Done')], db_index=True, default='planned', max_length=50)),
                ('ghi_chu', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('plan', models.ForeignKey(help_text='Kế hoạch bảo trì', on_delete=django.db.models.deletion.CASCADE, related_name='items', to='app.maintenanceplan')),
            ],
            options={
                'db_table': 'maintenance_plan_items',
                'ordering': ['plan', 'so_thu_tu_dot'],
            },
        ),
        migrations.AddIndex(
            model_name='maintenanceplan',
            index=models.Index(fields=['schedule_id'], name='maintenance_schedule_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenanceplan',
            index=models.Index(fields=['status'], name='maintenance_status_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenanceplan',
            index=models.Index(fields=['start_date', 'end_date'], name='maintenance_dates_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenanceplanitem',
            index=models.Index(fields=['plan_id'], name='maintenance_plan_id_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenanceplanitem',
            index=models.Index(fields=['so_thu_tu_dot'], name='maintenance_so_thu_tu_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenanceplanitem',
            index=models.Index(fields=['trang_thai'], name='maintenance_trang_thai_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenanceplanitem',
            index=models.Index(fields=['ngay_du_kien'], name='maintenance_ngay_du_kien_idx'),
        ),
        migrations.AlterUniqueTogether(
            name='maintenanceplanitem',
            unique_together={('plan', 'so_thu_tu_dot')},
        ),
    ]
