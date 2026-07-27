# Generated manually for Incident 3-step workflow fields

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        # Nối sau HR menu grant — tránh 2 leaf song song từ 0136
        ('app', '0137_grant_hr_role_full_hr_menu'),
    ]

    operations = [
        migrations.AddField(
            model_name='incident',
            name='address',
            field=models.CharField(
                blank=True,
                help_text='Địa chỉ (snapshot từ công trình)',
                max_length=500,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='contact_person',
            field=models.CharField(
                blank=True,
                help_text='Người liên hệ',
                max_length=255,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='contact_phone',
            field=models.CharField(
                blank=True,
                help_text='Số điện thoại liên hệ',
                max_length=50,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='leader',
            field=models.ForeignKey(
                blank=True,
                help_text='Người phụ trách',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='led_incidents',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='execution_start',
            field=models.DateTimeField(
                blank=True,
                db_index=True,
                help_text='Thời gian bắt đầu thực hiện',
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='execution_end',
            field=models.DateTimeField(
                blank=True,
                db_index=True,
                help_text='Thời gian kết thúc thực hiện',
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='assigned_user_ids',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Pool nhân viên được phân công (id), phục vụ lưới ngày / list',
            ),
        ),
        migrations.AddField(
            model_name='incident',
            name='customer_confirmation_pdf',
            field=models.FileField(
                blank=True,
                help_text='PDF khách hàng xác nhận (optional)',
                null=True,
                upload_to='incidents/confirmations/',
            ),
        ),
        migrations.AddIndex(
            model_name='incident',
            index=models.Index(fields=['leader_id'], name='incidents_leader_idx'),
        ),
        migrations.AddIndex(
            model_name='incident',
            index=models.Index(fields=['execution_start'], name='incidents_exec_start_idx'),
        ),
        migrations.AddIndex(
            model_name='incident',
            index=models.Index(fields=['status', 'execution_start'], name='incidents_status_exec_idx'),
        ),
    ]
