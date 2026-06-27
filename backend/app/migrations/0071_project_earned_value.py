# Sprint 7 — Earned Value (actual effort) + project BAC

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0070_project_baseline_cpm'),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='budget_at_completion',
            field=models.DecimalField(
                blank=True, decimal_places=2, max_digits=15, null=True,
                help_text='Ngân sách BAC (giờ công hoặc VND) — tự tính từ effort nếu trống',
            ),
        ),
        migrations.AddField(
            model_name='projecttask',
            name='actual_effort',
            field=models.DecimalField(
                blank=True, decimal_places=2, max_digits=10, null=True,
                help_text='Giờ công thực tế (AC) — dùng cho Earned Value',
            ),
        ),
    ]
