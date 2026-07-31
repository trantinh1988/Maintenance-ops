# Generated manually — contact fields for Hạng mục nhỏ → Công trình bảo hành

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0141_phase_item_weight_override'),
    ]

    operations = [
        migrations.AddField(
            model_name='constructionwork',
            name='address',
            field=models.CharField(
                blank=True,
                help_text='Địa chỉ công trình',
                max_length=500,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='constructionwork',
            name='contact_person',
            field=models.CharField(
                blank=True,
                help_text='Người liên hệ',
                max_length=255,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='constructionwork',
            name='contact_phone',
            field=models.CharField(
                blank=True,
                help_text='Số điện thoại liên hệ',
                max_length=50,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='warrantyproject',
            name='contact_person',
            field=models.CharField(
                blank=True,
                help_text='Người liên hệ',
                max_length=255,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='warrantyproject',
            name='contact_phone',
            field=models.CharField(
                blank=True,
                help_text='Số điện thoại liên hệ',
                max_length=50,
                null=True,
            ),
        ),
    ]
