# Generated migration for PersonnelTask.from_execution_plan

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0050_constructionwork_start_end_datetime'),
    ]

    operations = [
        migrations.AddField(
            model_name='personneltask',
            name='from_execution_plan',
            field=models.BooleanField(db_index=True, default=False, help_text='True nếu tạo từ trang Kế hoạch thực hiện; không hiển thị trên Lịch công tác'),
        ),
    ]
