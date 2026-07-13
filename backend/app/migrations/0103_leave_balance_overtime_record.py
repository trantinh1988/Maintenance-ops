"""
Migration 0103 – HR Module: Số dư phép (leave_balances) và bản ghi OT (overtime_records).

leave_balances:
  Theo dõi quota phép của từng nhân viên theo năm và loại phép.
  used_days được tự động cập nhật khi LeaveRequest được APPROVED.
  remaining_days = total_days + adjusted_days - used_days (computed property).

overtime_records:
  Pre-computed OT từ Lịch công tác — tránh tính toán real-time khi render Tab OT.
  unique_together (employee, source_type, source_id) → upsert an toàn khi re-sync.
  Được populate bởi OTSyncService (Bước 2) chạy qua API hoặc Celery task.
"""

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0102_employee_kpi'),
    ]

    operations = [
        # ── Số dư ngày phép ───────────────────────────────────────────────
        migrations.CreateModel(
            name='LeaveBalance',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('year', models.PositiveSmallIntegerField()),
                ('leave_category', models.CharField(
                    max_length=20,
                    default='ANNUAL',
                    choices=[
                        ('ANNUAL',   'Phép năm'),
                        ('SICK',     'Nghỉ bệnh'),
                        ('PERSONAL', 'Phép cá nhân'),
                        ('COMP_OFF', 'Nghỉ bù'),
                    ],
                )),
                ('total_days',    models.DecimalField(max_digits=4, decimal_places=1, default=12, help_text='Tổng ngày phép được cấp')),
                ('used_days',     models.DecimalField(max_digits=4, decimal_places=1, default=0,  help_text='Số ngày đã sử dụng')),
                ('adjusted_days', models.DecimalField(max_digits=4, decimal_places=1, default=0,  help_text='Điều chỉnh thủ công (+/-)')),
                ('note',       models.TextField(blank=True, null=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('employee', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='leave_balances',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'leave_balances',
                'ordering': ['-year', 'employee_id'],
            },
        ),
        migrations.AddConstraint(
            model_name='leavebalance',
            constraint=models.UniqueConstraint(
                fields=['employee', 'year', 'leave_category'],
                name='leave_balances_unique_emp_yr_cat',
            ),
        ),
        migrations.AddIndex(
            model_name='leavebalance',
            index=models.Index(fields=['employee_id', 'year'], name='leave_balances_emp_year_idx'),
        ),
        migrations.AddIndex(
            model_name='leavebalance',
            index=models.Index(fields=['year'],                name='leave_balances_year_idx'),
        ),

        # ── Bản ghi OT pre-computed ───────────────────────────────────────
        migrations.CreateModel(
            name='OvertimeRecord',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('source_type', models.CharField(
                    max_length=20,
                    db_index=True,
                    choices=[
                        ('MAINTENANCE',  'Bảo trì'),
                        ('CONSTRUCTION', 'Thi công'),
                        ('REPAIR',       'Sửa chữa'),
                        ('PROJECT_TASK', 'Công việc dự án'),
                    ],
                )),
                ('source_id',   models.PositiveIntegerField(help_text='ID bản ghi nguồn')),
                ('source_code', models.CharField(max_length=100, blank=True, default='', help_text='Mã phiếu/công trình')),
                ('work_date',      models.DateField(db_index=True, help_text='Ngày làm OT')),
                ('ot_start_time',  models.TimeField(null=True, blank=True, help_text='Giờ bắt đầu OT')),
                ('ot_end_time',    models.TimeField(null=True, blank=True, help_text='Giờ kết thúc OT')),
                ('ot_hours',       models.DecimalField(max_digits=4, decimal_places=2, default=0, help_text='Số giờ OT thực tế')),
                ('is_sunday',      models.BooleanField(default=False, db_index=True, help_text='Rơi vào Chủ Nhật')),
                ('is_after_hours', models.BooleanField(default=False, help_text='Sau giờ hành chính')),
                ('note',       models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('employee', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='overtime_records',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'overtime_records',
                'ordering': ['-work_date', 'employee_id'],
            },
        ),
        migrations.AddConstraint(
            model_name='overtimerecord',
            constraint=models.UniqueConstraint(
                fields=['employee', 'source_type', 'source_id'],
                name='overtime_records_unique_emp_src',
            ),
        ),
        migrations.AddIndex(
            model_name='overtimerecord',
            index=models.Index(fields=['employee_id', 'work_date'], name='overtime_records_emp_date_idx'),
        ),
        migrations.AddIndex(
            model_name='overtimerecord',
            index=models.Index(fields=['work_date'],                name='overtime_records_date_idx'),
        ),
        migrations.AddIndex(
            model_name='overtimerecord',
            index=models.Index(fields=['source_type', 'source_id'], name='overtime_records_source_idx'),
        ),
    ]
