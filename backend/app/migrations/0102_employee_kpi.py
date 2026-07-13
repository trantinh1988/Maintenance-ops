"""
Migration 0102 – HR Module: Bảng KPI nhân viên (employee_kpis).

Bảng tổng hợp chỉ số hiệu suất theo tháng cho mỗi kỹ thuật viên.
Dữ liệu được tính toán (re-calculate) từ:
  - PersonnelTask  → maintenance_count
  - ConstructionWork → construction_count
  - Repair         → repair_count
  - ProjectTask    → project_task_count
  - OvertimeRecord → total_ot_hours, sunday_work_count
  - Timesheet      → workday_count, leave_days

performance_score (0–100) sẽ được tính bởi KPIScoringService (Bước 2).
score_breakdown lưu chi tiết điểm thành phần dạng JSON:
  {"volume": 35, "ot": 15, "attendance": 30, "projects": 20}
"""

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0101_timesheet_leave_request'),
    ]

    operations = [
        migrations.CreateModel(
            name='EmployeeKPI',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('year',  models.PositiveSmallIntegerField()),
                ('month', models.PositiveSmallIntegerField()),

                # Số lượng công việc
                ('maintenance_count',  models.PositiveIntegerField(default=0, help_text='Số phiếu bảo trì')),
                ('construction_count', models.PositiveIntegerField(default=0, help_text='Số công tác thi công')),
                ('repair_count',       models.PositiveIntegerField(default=0, help_text='Số lần sửa chữa')),
                ('project_task_count', models.PositiveIntegerField(default=0, help_text='Số công việc dự án')),

                # Thời gian
                ('total_ot_hours',    models.DecimalField(max_digits=6, decimal_places=2, default=0, help_text='Tổng giờ OT')),
                ('sunday_work_count', models.PositiveIntegerField(default=0, help_text='Số CN đi làm')),
                ('workday_count',     models.PositiveIntegerField(default=0, help_text='Ngày công thực tế')),
                ('leave_days',        models.DecimalField(max_digits=4, decimal_places=1, default=0, help_text='Số ngày nghỉ phép')),

                # Điểm KPI
                ('performance_score', models.DecimalField(
                    max_digits=5, decimal_places=2, null=True, blank=True,
                    help_text='Điểm KPI tổng hợp (0–100)',
                )),
                ('score_breakdown', models.JSONField(
                    default=dict, blank=True,
                    help_text='Chi tiết điểm: {"volume":35,"ot":15,"attendance":30,"projects":20}',
                )),
                ('last_calculated_at', models.DateTimeField(auto_now=True)),

                ('employee', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='kpis',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'employee_kpis',
                'ordering': ['-year', '-month', 'employee_id'],
            },
        ),
        migrations.AddConstraint(
            model_name='employeekpi',
            constraint=models.UniqueConstraint(
                fields=['employee', 'year', 'month'],
                name='employee_kpis_unique_emp_ym',
            ),
        ),
        migrations.AddIndex(
            model_name='employeekpi',
            index=models.Index(fields=['year', 'month'],       name='employee_kpis_year_month_idx'),
        ),
        migrations.AddIndex(
            model_name='employeekpi',
            index=models.Index(fields=['employee_id', 'year'], name='employee_kpis_emp_year_idx'),
        ),
    ]
