from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0157_rename_technical_resource_label'),
    ]

    operations = [
        migrations.AddField(
            model_name='resourcefile',
            name='site_name',
            field=models.CharField(
                blank=True,
                default='',
                help_text='Tên công trình khi chưa có trong cây danh mục (Dự án / Hạng mục nhỏ)',
                max_length=255,
            ),
        ),
    ]
