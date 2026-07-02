from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0078_project_task_daily_staffing'),
    ]

    operations = [
        migrations.AlterField(
            model_name='projectassignment',
            name='role',
            field=models.CharField(
                blank=True,
                choices=[
                    ('manager', 'Quản lý dự án'),
                    ('chief_commander', 'Chỉ huy trưởng'),
                    ('deputy_commander', 'Chỉ huy phó'),
                    ('supervisor', 'Giám sát'),
                    ('technician', 'Kỹ thuật công trình'),
                ],
                help_text='Vai trò trong dự án',
                max_length=100,
                null=True,
            ),
        ),
    ]
