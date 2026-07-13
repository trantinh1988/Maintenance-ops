"""
Migration 0101 – HR Module: Bảng chấm công (timesheets) và đơn nghỉ phép (leave_requests).

Thiết kế:
- Timesheet: 1 bản ghi = 1 nhân viên × 1 ngày.
  Unique constraint (employee, year, month, day) đảm bảo không trùng lặp.
  Source field theo dõi nguồn gốc thay đổi để audit.

- LeaveRequest: đơn nghỉ phép hỗ trợ nửa buổi và nhiều ngày.
  Đồng bộ 2 chiều với Timesheet qua signals (sẽ implement ở Bước 2).
"""

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0100_user_hr_fields'),
    ]

    operations = [
        # ── Bảng Chấm Công ────────────────────────────────────────────────
        migrations.CreateModel(
            name='Timesheet',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('year',  models.PositiveSmallIntegerField(help_text='Năm (VD: 2026)')),
                ('month', models.PositiveSmallIntegerField(help_text='Tháng (1-12)')),
                ('day',   models.PositiveSmallIntegerField(help_text='Ngày (1-31)')),
                ('status', models.CharField(
                    max_length=20,
                    default='FULL',
                    choices=[
                        ('FULL',      'V – Cả ngày'),
                        ('MORNING',   'S – Nửa buổi sáng'),
                        ('AFTERNOON', 'C – Nửa buổi chiều'),
                        ('LEAVE',     'P – Nghỉ phép'),
                        ('ABSENT',    'X – Vắng không phép'),
                        ('HOLIDAY',   'H – Ngày lễ/Nghỉ bù'),
                    ],
                )),
                ('source', models.CharField(
                    max_length=20,
                    default='AUTO',
                    choices=[
                        ('AUTO',       'Khởi tạo tự động'),
                        ('MANUAL',     'Admin sửa tay'),
                        ('LEAVE_SYNC', 'Đồng bộ từ đơn nghỉ phép'),
                    ],
                )),
                ('note', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('employee', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='timesheets',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('created_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='timesheets_created',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'timesheets',
                'ordering': ['year', 'month', 'day', 'employee_id'],
            },
        ),
        migrations.AddConstraint(
            model_name='timesheet',
            constraint=models.UniqueConstraint(
                fields=['employee', 'year', 'month', 'day'],
                name='timesheets_unique_emp_day',
            ),
        ),
        migrations.AddIndex(
            model_name='timesheet',
            index=models.Index(fields=['year', 'month'],                name='timesheets_year_month_idx'),
        ),
        migrations.AddIndex(
            model_name='timesheet',
            index=models.Index(fields=['employee_id', 'year', 'month'], name='timesheets_emp_ym_idx'),
        ),
        migrations.AddIndex(
            model_name='timesheet',
            index=models.Index(fields=['status'],                       name='timesheets_status_idx'),
        ),

        # ── Bảng Đơn Nghỉ Phép ───────────────────────────────────────────
        migrations.CreateModel(
            name='LeaveRequest',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('start_date',  models.DateField()),
                ('end_date',    models.DateField()),
                ('leave_type',  models.CharField(
                    max_length=20,
                    choices=[
                        ('MORNING',   'Nửa buổi sáng'),
                        ('AFTERNOON', 'Nửa buổi chiều'),
                        ('FULL_DAY',  'Cả ngày'),
                        ('MULTI_DAY', 'Nhiều ngày'),
                    ],
                )),
                ('reason', models.TextField(blank=True, default='')),
                ('status', models.CharField(
                    max_length=20,
                    default='PENDING',
                    db_index=True,
                    choices=[
                        ('PENDING',   'Chờ duyệt'),
                        ('APPROVED',  'Đã duyệt'),
                        ('REJECTED',  'Từ chối'),
                        ('CANCELLED', 'Đã hủy'),
                    ],
                )),
                ('source', models.CharField(
                    max_length=20,
                    default='MANUAL',
                    choices=[
                        ('MANUAL',         'Nhân viên/Admin tạo'),
                        ('TIMESHEET_SYNC', 'Đồng bộ từ bảng công'),
                    ],
                )),
                ('approved_at',     models.DateTimeField(blank=True, null=True)),
                ('rejected_reason', models.TextField(blank=True, null=True)),
                ('created_at',      models.DateTimeField(auto_now_add=True)),
                ('updated_at',      models.DateTimeField(auto_now=True)),
                ('employee', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='leave_requests',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('approved_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='approved_leave_requests',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'leave_requests',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='leaverequest',
            index=models.Index(fields=['employee_id', 'start_date'], name='leave_requests_emp_start_idx'),
        ),
        migrations.AddIndex(
            model_name='leaverequest',
            index=models.Index(fields=['status'],                    name='leave_requests_status_idx'),
        ),
        migrations.AddIndex(
            model_name='leaverequest',
            index=models.Index(fields=['start_date', 'end_date'],   name='leave_requests_date_range_idx'),
        ),
    ]
