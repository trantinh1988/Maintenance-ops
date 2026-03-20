# Generated manually for Project Module enhancement

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0008_rename_app_mainten_so_than_idx_maintenance_so_than_315923_idx_and_more'),
    ]

    operations = [
        # Alter existing Project model
        # Add code field as nullable first, then populate and make unique
        migrations.AddField(
            model_name='project',
            name='code',
            field=models.CharField(db_index=True, help_text='Mã dự án', max_length=50, null=True, blank=True),
        ),
        migrations.AddField(
            model_name='project',
            name='overall_progress',
            field=models.IntegerField(default=0, help_text='Tiến độ tổng thể (%)'),
        ),
        # planned_end_date will be created by renaming end_date below
        migrations.AddField(
            model_name='project',
            name='actual_end_date',
            field=models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc thực tế', null=True),
        ),
        migrations.AddField(
            model_name='project',
            name='acceptance_date',
            field=models.DateField(blank=True, help_text='Ngày nghiệm thu', null=True),
        ),
        migrations.AddField(
            model_name='project',
            name='acceptance_notes',
            field=models.TextField(blank=True, help_text='Ghi chú nghiệm thu', null=True),
        ),
        migrations.AddField(
            model_name='project',
            name='closed_date',
            field=models.DateField(blank=True, help_text='Ngày đóng dự án', null=True),
        ),
        migrations.AddField(
            model_name='project',
            name='closed_notes',
            field=models.TextField(blank=True, help_text='Ghi chú đóng dự án', null=True),
        ),
        migrations.AddField(
            model_name='project',
            name='converted_to_maintenance',
            field=models.BooleanField(db_index=True, default=False, help_text='Đã chuyển sang hợp đồng bảo trì'),
        ),
        migrations.AddField(
            model_name='project',
            name='maintenance_schedule_id',
            field=models.IntegerField(blank=True, db_index=True, help_text='ID của MaintenanceSchedule sau khi chuyển đổi', null=True),
        ),
        migrations.AlterField(
            model_name='project',
            name='status',
            field=models.CharField(choices=[('planning', 'Lập kế hoạch'), ('in_progress', 'Đang thực hiện'), ('pending_acceptance', 'Chờ nghiệm thu'), ('accepted', 'Đã nghiệm thu'), ('closed', 'Đã đóng'), ('cancelled', 'Đã hủy')], db_index=True, default='planning', max_length=50),
        ),
        migrations.AlterField(
            model_name='project',
            name='building',
            field=models.ForeignKey(blank=True, help_text='Công trình liên quan (nếu có)', null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='projects', to='app.building'),
        ),
        migrations.AddField(
            model_name='project',
            name='created_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_projects', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='project',
            name='project_manager',
            field=models.ForeignKey(blank=True, help_text='Người quản lý dự án', null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='managed_projects', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='project',
            name='accepted_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='accepted_projects', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='project',
            name='closed_by',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='closed_projects', to=settings.AUTH_USER_MODEL),
        ),
        # Rename existing end_date to planned_end_date for clarity
        migrations.RenameField(
            model_name='project',
            old_name='end_date',
            new_name='planned_end_date',
        ),
        # Update the field to have proper help_text
        migrations.AlterField(
            model_name='project',
            name='planned_end_date',
            field=models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc dự kiến', null=True),
        ),
        
        # Create ProjectPhase model
        migrations.CreateModel(
            name='ProjectPhase',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(db_index=True, help_text='Tên giai đoạn', max_length=255)),
                ('description', models.TextField(blank=True, help_text='Mô tả giai đoạn', null=True)),
                ('order', models.IntegerField(db_index=True, default=0, help_text='Thứ tự giai đoạn')),
                ('weight', models.IntegerField(default=0, help_text='Trọng số (%) để tính tiến độ tổng thể')),
                ('start_date', models.DateField(blank=True, db_index=True, help_text='Ngày bắt đầu', null=True)),
                ('planned_end_date', models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc dự kiến', null=True)),
                ('actual_end_date', models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc thực tế', null=True)),
                ('progress_percent', models.IntegerField(default=0, help_text='Tiến độ giai đoạn (%)')),
                ('status', models.CharField(db_index=True, default='pending', help_text='Trạng thái: pending, in_progress, completed', max_length=50)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('project', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='phases', to='app.project')),
            ],
            options={
                'db_table': 'project_phases',
                'ordering': ['project', 'order'],
            },
        ),
        
        # Create ProjectItem model
        migrations.CreateModel(
            name='ProjectItem',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(db_index=True, help_text='Tên hạng mục', max_length=255)),
                ('description', models.TextField(blank=True, help_text='Mô tả hạng mục', null=True)),
                ('order', models.IntegerField(db_index=True, default=0, help_text='Thứ tự hạng mục')),
                ('weight', models.IntegerField(default=0, help_text='Trọng số (%) để tính tiến độ giai đoạn')),
                ('start_date', models.DateField(blank=True, db_index=True, help_text='Ngày bắt đầu', null=True)),
                ('planned_end_date', models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc dự kiến', null=True)),
                ('actual_end_date', models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc thực tế', null=True)),
                ('progress_percent', models.IntegerField(default=0, help_text='Tiến độ hạng mục (%)')),
                ('status', models.CharField(choices=[('pending', 'Chưa bắt đầu'), ('in_progress', 'Đang thực hiện'), ('completed', 'Hoàn thành'), ('on_hold', 'Tạm dừng')], db_index=True, default='pending', max_length=50)),
                ('notes', models.TextField(blank=True, help_text='Ghi chú', null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('phase', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='items', to='app.projectphase')),
            ],
            options={
                'db_table': 'project_items',
                'ordering': ['phase', 'order'],
            },
        ),
        
        # Create ProjectTask model (replacing old Task model for projects)
        migrations.CreateModel(
            name='ProjectTask',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(db_index=True, help_text='Tên công việc', max_length=255)),
                ('description', models.TextField(blank=True, help_text='Mô tả công việc', null=True)),
                ('priority', models.CharField(choices=[('low', 'Thấp'), ('medium', 'Trung bình'), ('high', 'Cao'), ('urgent', 'Khẩn cấp')], db_index=True, default='medium', max_length=50)),
                ('start_date', models.DateField(blank=True, db_index=True, help_text='Ngày bắt đầu', null=True)),
                ('due_date', models.DateField(blank=True, db_index=True, help_text='Hạn hoàn thành', null=True)),
                ('completed_date', models.DateField(blank=True, db_index=True, help_text='Ngày hoàn thành', null=True)),
                ('progress_percent', models.IntegerField(default=0, help_text='Tiến độ (%)')),
                ('status', models.CharField(choices=[('pending', 'Chưa bắt đầu'), ('in_progress', 'Đang thực hiện'), ('completed', 'Hoàn thành'), ('overdue', 'Quá hạn'), ('on_hold', 'Tạm dừng')], db_index=True, default='pending', max_length=50)),
                ('notes', models.TextField(blank=True, help_text='Ghi chú', null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='created_project_tasks', to=settings.AUTH_USER_MODEL)),
                ('item', models.ForeignKey(blank=True, help_text='Hạng mục liên quan', null=True, on_delete=django.db.models.deletion.CASCADE, related_name='tasks', to='app.projectitem')),
                ('phase', models.ForeignKey(blank=True, help_text='Giai đoạn liên quan', null=True, on_delete=django.db.models.deletion.CASCADE, related_name='tasks', to='app.projectphase')),
                ('project', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='tasks', to='app.project')),
            ],
            options={
                'db_table': 'project_tasks',
            },
        ),
        
        # Create ProjectTaskAssignment model
        migrations.CreateModel(
            name='ProjectTaskAssignment',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('status', models.CharField(choices=[('assigned', 'Đã phân công'), ('in_progress', 'Đang thực hiện'), ('completed', 'Hoàn thành')], db_index=True, default='assigned', max_length=50)),
                ('assigned_at', models.DateTimeField(auto_now_add=True)),
                ('started_at', models.DateTimeField(blank=True, help_text='Thời gian bắt đầu thực hiện', null=True)),
                ('completed_at', models.DateTimeField(blank=True, help_text='Thời gian hoàn thành', null=True)),
                ('notes', models.TextField(blank=True, help_text='Ghi chú từ người thực hiện', null=True)),
                ('task', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='assignments', to='app.projecttask')),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='project_task_assignments', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'db_table': 'project_task_assignments',
                'unique_together': {('task', 'user')},
            },
        ),
        
        # Create ProjectAcceptance model
        migrations.CreateModel(
            name='ProjectAcceptance',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('acceptance_date', models.DateField(db_index=True, help_text='Ngày nghiệm thu')),
                ('checklist', models.JSONField(blank=True, default=list, help_text='Danh sách checklist: [{"item": "...", "checked": true, "notes": "..."}]')),
                ('quality_score', models.IntegerField(blank=True, help_text='Điểm chất lượng (1-10)', null=True)),
                ('completion_score', models.IntegerField(blank=True, help_text='Điểm hoàn thành (1-10)', null=True)),
                ('overall_score', models.FloatField(blank=True, help_text='Điểm tổng thể', null=True)),
                ('notes', models.TextField(blank=True, help_text='Ghi chú nghiệm thu', null=True)),
                ('issues', models.TextField(blank=True, help_text='Vấn đề cần xử lý', null=True)),
                ('files', models.JSONField(blank=True, default=list, help_text='Danh sách file: [{"name": "...", "url": "...", "uploaded_at": "..."}]')),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('accepted_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='accepted_projects_list', to=settings.AUTH_USER_MODEL)),
                ('project', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name='acceptance', to='app.project')),
            ],
            options={
                'db_table': 'project_acceptances',
            },
        ),
        
        # Update ProjectAssignment model
        migrations.AddField(
            model_name='projectassignment',
            name='status',
            field=models.CharField(db_index=True, default='active', help_text='Trạng thái: active, inactive', max_length=50),
        ),
        migrations.AlterField(
            model_name='projectassignment',
            name='role',
            field=models.CharField(blank=True, choices=[('manager', 'Quản lý dự án'), ('supervisor', 'Giám sát'), ('technician', 'Kỹ thuật viên'), ('coordinator', 'Điều phối')], help_text='Vai trò trong dự án', max_length=100, null=True),
        ),
        
        # Add indexes
        migrations.AddIndex(
            model_name='project',
            index=models.Index(fields=['code'], name='projects_code_idx'),
        ),
        migrations.AddIndex(
            model_name='project',
            index=models.Index(fields=['converted_to_maintenance'], name='projects_conver_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectphase',
            index=models.Index(fields=['project_id'], name='project_pha_project_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectphase',
            index=models.Index(fields=['order'], name='project_pha_order_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectphase',
            index=models.Index(fields=['status'], name='project_pha_status_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectitem',
            index=models.Index(fields=['phase_id'], name='project_ite_phase_i_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectitem',
            index=models.Index(fields=['order'], name='project_ite_order_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectitem',
            index=models.Index(fields=['status'], name='project_ite_status_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['project_id'], name='project_tas_project_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['phase_id'], name='project_tas_phase_i_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['item_id'], name='project_tas_item_i_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['status'], name='project_tas_status_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['priority'], name='project_tas_priority_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['due_date'], name='project_tas_due_dat_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttaskassignment',
            index=models.Index(fields=['task_id'], name='project_tas_task_i_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttaskassignment',
            index=models.Index(fields=['user_id'], name='project_tas_user_i_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttaskassignment',
            index=models.Index(fields=['status'], name='project_tas_ass_status_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectacceptance',
            index=models.Index(fields=['project_id'], name='project_acc_project_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectacceptance',
            index=models.Index(fields=['acceptance_date'], name='project_acc_accepta_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectassignment',
            index=models.Index(fields=['project_id'], name='project_ass_project_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectassignment',
            index=models.Index(fields=['user_id'], name='project_ass_user_id_123abc_idx'),
        ),
        migrations.AddIndex(
            model_name='projectassignment',
            index=models.Index(fields=['status'], name='project_ass_status_123abc_idx'),
        ),
        
        # Populate code field for existing projects
        migrations.RunPython(
            code=lambda apps, schema_editor: _populate_project_codes(apps, schema_editor),
            reverse_code=migrations.RunPython.noop,
        ),
        
        # Make code field unique and non-nullable after population
        migrations.AlterField(
            model_name='project',
            name='code',
            field=models.CharField(db_index=True, help_text='Mã dự án', max_length=50, unique=True),
        ),
    ]


def _populate_project_codes(apps, schema_editor):
    """Populate code field for existing projects"""
    Project = apps.get_model('app', 'Project')
    from django.utils import timezone
    
    for project in Project.objects.filter(code__isnull=True):
        # Generate code: PRJ-YYYYMMDD-HHMMSS-ID
        timestamp = timezone.now().strftime('%Y%m%d-%H%M%S')
        project.code = f'PRJ-{timestamp}-{project.id}'
        project.save(update_fields=['code'])
