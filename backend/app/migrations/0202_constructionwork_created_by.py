import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0201_ot_source_label_ngoai_gio'),
    ]

    operations = [
        migrations.AddField(
            model_name='constructionwork',
            name='created_by',
            field=models.ForeignKey(
                blank=True,
                help_text='Người tạo hạng mục',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='created_construction_works',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
    ]
