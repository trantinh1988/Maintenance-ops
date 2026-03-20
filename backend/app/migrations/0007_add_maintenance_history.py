# Generated manually
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0006_add_personneltask_fields'),
    ]

    operations = [
        migrations.CreateModel(
            name='MaintenanceHistory',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('so_thu_tu_dot', models.IntegerField(db_index=True, help_text='Số thứ tự đợt')),
                ('chu_ky_thang', models.IntegerField(help_text='Chu kỳ tháng')),
                ('ngay_du_kien', models.DateField(db_index=True, help_text='Ngày dự kiến (snapshot)')),
                ('ngay_thuc_hien', models.DateField(db_index=True, help_text='Ngày thực hiện thực tế')),
                ('thoi_gian_tre', models.IntegerField(default=0, help_text='Thời gian trễ (ngày), âm nếu sớm')),
                ('trang_thai', models.CharField(choices=[('on_time', 'Đúng hạn'), ('late', 'Trễ'), ('early', 'Sớm')], db_index=True, help_text='Trạng thái: đúng hạn/trễ/sớm', max_length=50)),
                ('personnel_task_id', models.IntegerField(blank=True, db_index=True, help_text='ID của PersonnelTask', null=True)),
                ('leader_id', models.IntegerField(blank=True, db_index=True, help_text='ID người phụ trách', null=True)),
                ('leader_name', models.CharField(blank=True, help_text='Tên người phụ trách', max_length=255, null=True)),
                ('personnel_list', models.JSONField(blank=True, default=list, help_text='Danh sách nhân sự: [{"user_id": 1, "user_name": "...", "role": "..."}]')),
                ('checklist', models.JSONField(blank=True, default=list, help_text='Checklist: [{"item": "...", "checked": true}]')),
                ('ghi_chu', models.TextField(blank=True, help_text='Ghi chú từ plan_item', null=True)),
                ('work_description', models.TextField(blank=True, help_text='Mô tả công việc thực hiện', null=True)),
                ('building_id', models.IntegerField(db_index=True, help_text='ID công trình')),
                ('building_name', models.CharField(help_text='Tên công trình', max_length=255)),
                ('zone_name', models.CharField(blank=True, help_text='Tên khu vực', max_length=255, null=True)),
                ('system_type_id', models.IntegerField(db_index=True, help_text='ID hệ thống')),
                ('system_type_name', models.CharField(help_text='Tên hệ thống', max_length=255)),
                ('files', models.JSONField(blank=True, default=list, help_text='Danh sách file đính kèm')),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_maintenance_histories', to='app.user')),
                ('plan_item', models.OneToOneField(help_text='Đợt bảo trì đã hoàn thành', on_delete=django.db.models.deletion.CASCADE, related_name='history', to='app.maintenanceplanitem')),
            ],
            options={
                'db_table': 'maintenance_history',
                'ordering': ['-ngay_thuc_hien', '-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['plan_item_id'], name='maintenance_plan_item_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['so_thu_tu_dot'], name='maintenance_so_thu_tu_dot_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['ngay_thuc_hien'], name='maintenance_ngay_thuc_hien_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['trang_thai'], name='maintenance_hist_trang_thai_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['building_id'], name='maintenance_building_id_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['system_type_id'], name='maintenance_system_type_id_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['leader_id'], name='maintenance_leader_id_idx'),
        ),
        migrations.AddIndex(
            model_name='maintenancehistory',
            index=models.Index(fields=['created_at'], name='maintenance_created_at_idx'),
        ),
    ]
