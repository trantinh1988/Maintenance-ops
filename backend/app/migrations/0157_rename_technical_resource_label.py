from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0156_resource_brands'),
    ]

    operations = [
        migrations.AlterField(
            model_name='resourcefile',
            name='category',
            field=models.CharField(
                choices=[
                    ('operation', 'Hướng dẫn vận hành'),
                    ('technical', 'Tài liệu theo công trình'),
                    ('system_info', 'Tài liệu hệ thống'),
                ],
                db_index=True,
                max_length=20,
            ),
        ),
    ]
