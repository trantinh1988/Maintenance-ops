from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0176_warehouse_repair_allocation'),
    ]

    operations = [
        migrations.AddField(
            model_name='telegramsettings',
            name='notify_warehouse',
            field=models.BooleanField(default=True, help_text='Gửi tin xác nhận mượn / trả / chuyển vật tư'),
        ),
    ]
