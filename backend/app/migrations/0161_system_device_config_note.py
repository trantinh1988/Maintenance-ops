from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0160_system_device_configs'),
    ]

    operations = [
        migrations.AddField(
            model_name='systemdeviceconfig',
            name='note',
            field=models.TextField(blank=True, default=''),
        ),
    ]
