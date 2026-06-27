"""Add optimistic-lock version field on projects."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0068_project_schedule_engine'),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='version',
            field=models.PositiveIntegerField(
                default=1,
                help_text='Optimistic lock — tăng sau mỗi lần cập nhật dữ liệu PM',
            ),
        ),
    ]
