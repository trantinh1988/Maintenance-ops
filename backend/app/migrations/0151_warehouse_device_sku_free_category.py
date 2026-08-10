from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0150_warehouse_device_sku_slips'),
    ]

    operations = [
        migrations.AlterField(
            model_name='warehousedevicesku',
            name='category',
            field=models.CharField(db_index=True, default='other', max_length=100),
        ),
    ]
