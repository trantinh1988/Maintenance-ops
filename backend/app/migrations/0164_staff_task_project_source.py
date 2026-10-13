from django.db import migrations, models


SOURCE_CHOICES = [
    ('construction', 'Hạng mục nhỏ'),
    ('maintenance', 'Bảo trì'),
    ('incident', 'Sự cố'),
    ('repair', 'Sửa chữa'),
    ('project', 'Dự án'),
]


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0163_staff_task_and_work_photo'),
    ]

    operations = [
        migrations.AlterField(
            model_name='stafftask',
            name='source_type',
            field=models.CharField(choices=SOURCE_CHOICES, db_index=True, max_length=20),
        ),
        migrations.AlterField(
            model_name='workphoto',
            name='source_type',
            field=models.CharField(choices=SOURCE_CHOICES, db_index=True, max_length=20),
        ),
    ]
