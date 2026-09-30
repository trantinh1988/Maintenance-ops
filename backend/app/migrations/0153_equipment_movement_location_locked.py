from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0152_remove_warehouse_devices'),
    ]

    operations = [
        migrations.AddField(
            model_name='equipmentmovement',
            name='location_locked',
            field=models.BooleanField(
                default=False,
                help_text='Cố định tại công trình trên phiếu; không đi theo người giữ sang công trình khác',
            ),
        ),
    ]
