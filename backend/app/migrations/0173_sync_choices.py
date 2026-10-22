"""Đồng bộ nhãn choices còn lệch giữa model và migration. Không đổi schema (SQL no-op)."""

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0172_job_runs_system_alerts'),
    ]

    operations = [
        migrations.AlterField(
            model_name='constructionwork',
            name='status',
            field=models.CharField(choices=[('pending', 'Chờ thực hiện'), ('in_progress', 'Đang làm'), ('completed', 'Hoàn thành'), ('cancelled', 'Đã hủy')], db_index=True, default='pending', max_length=50),
        ),
        migrations.AlterField(
            model_name='overtimerecord',
            name='source_type',
            field=models.CharField(choices=[('MAINTENANCE', 'Bảo trì'), ('INCIDENT', 'Sự cố'), ('CONSTRUCTION', 'Thi công'), ('REPAIR', 'Sửa chữa'), ('PROJECT_TASK', 'Công việc dự án')], db_index=True, max_length=20),
        ),
        migrations.AlterField(
            model_name='repair',
            name='status',
            field=models.CharField(choices=[('received', 'Chờ thực hiện'), ('in_progress', 'Đang làm'), ('completed', 'Hoàn thành'), ('returned', 'Đã trả'), ('cancelled', 'Đã hủy')], db_index=True, default='received', max_length=50),
        ),
    ]
