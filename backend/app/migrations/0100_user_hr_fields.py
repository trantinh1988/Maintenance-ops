"""
Migration 0100 – HR Module: thêm các trường nhân sự vào bảng users.

Nhóm 1 – Nghỉ việc: is_terminated, termination_date, termination_reason
Nhóm 2 – Hợp đồng:  employee_code, contract_type, contract_start/end_date, probation_end_date
Nhóm 3 – Cá nhân:   date_of_birth, id_card_number, emergency_contact
"""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0099_rename_activity_logs_timestamp_idx_activity_lo_timesta_ef2c57_idx_and_more'),
    ]

    operations = [
        # ── Nhóm 1: Nghỉ việc ────────────────────────────────────────────
        migrations.AddField(
            model_name='user',
            name='is_terminated',
            field=models.BooleanField(
                default=False,
                db_index=True,
                help_text='Đã nghỉ việc',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='termination_date',
            field=models.DateField(
                null=True,
                blank=True,
                help_text='Ngày nghỉ việc chính thức',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='termination_reason',
            field=models.TextField(
                null=True,
                blank=True,
                help_text='Lý do nghỉ việc',
            ),
        ),

        # ── Nhóm 2: Hợp đồng lao động ────────────────────────────────────
        migrations.AddField(
            model_name='user',
            name='employee_code',
            field=models.CharField(
                max_length=20,
                unique=True,
                null=True,
                blank=True,
                db_index=True,
                help_text='Mã nhân viên (VD: NV001)',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='contract_type',
            field=models.CharField(
                max_length=20,
                null=True,
                blank=True,
                choices=[
                    ('FULL_TIME',  'Nhân viên chính thức'),
                    ('PART_TIME',  'Bán thời gian'),
                    ('PROBATION',  'Thử việc'),
                    ('CONTRACTOR', 'Hợp đồng thời vụ'),
                ],
                help_text='Loại hợp đồng lao động',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='contract_start_date',
            field=models.DateField(
                null=True,
                blank=True,
                help_text='Ngày bắt đầu hợp đồng',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='contract_end_date',
            field=models.DateField(
                null=True,
                blank=True,
                help_text='Ngày hết hạn hợp đồng (cảnh báo trước 30 ngày)',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='probation_end_date',
            field=models.DateField(
                null=True,
                blank=True,
                help_text='Ngày kết thúc thử việc',
            ),
        ),

        # ── Nhóm 3: Thông tin cá nhân ────────────────────────────────────
        migrations.AddField(
            model_name='user',
            name='date_of_birth',
            field=models.DateField(
                null=True,
                blank=True,
                help_text='Ngày sinh',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='id_card_number',
            field=models.CharField(
                max_length=20,
                null=True,
                blank=True,
                help_text='Số CCCD/CMND',
            ),
        ),
        migrations.AddField(
            model_name='user',
            name='emergency_contact',
            field=models.JSONField(
                default=dict,
                blank=True,
                help_text='Liên hệ khẩn cấp {"name":"...", "phone":"...", "relation":"..."}',
            ),
        ),

        # ── Index bổ sung ────────────────────────────────────────────────
        migrations.AddIndex(
            model_name='user',
            index=models.Index(fields=['is_terminated'], name='users_is_terminated_idx'),
        ),
        migrations.AddIndex(
            model_name='user',
            index=models.Index(fields=['contract_end_date'], name='users_contract_end_idx'),
        ),
    ]
