# Allow arbitrary warranty_months (1–120) instead of fixed choices.

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0148_task_cpm_float_fields'),
    ]

    operations = [
        migrations.AlterField(
            model_name='warrantyproject',
            name='warranty_months',
            field=models.PositiveIntegerField(
                help_text='Thời gian bảo hành (tháng)',
                validators=[
                    MinValueValidator(1),
                    MaxValueValidator(120),
                ],
            ),
        ),
    ]
