# Migration: Ngày bắt đầu / Ngày kết thúc / Ngày hoàn thành có thêm giờ:phút (DateTimeField)

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0048_repair_address_phone_repair_location'),
    ]

    operations = [
        migrations.AlterField(
            model_name='repair',
            name='receive_date',
            field=models.DateTimeField(db_index=True, help_text='Ngày giờ bắt đầu'),
        ),
        migrations.AlterField(
            model_name='repair',
            name='expected_return_date',
            field=models.DateTimeField(blank=True, db_index=True, help_text='Ngày giờ dự kiến kết thúc', null=True),
        ),
        migrations.AlterField(
            model_name='repair',
            name='actual_return_date',
            field=models.DateTimeField(blank=True, db_index=True, help_text='Ngày giờ hoàn thành', null=True),
        ),
    ]
