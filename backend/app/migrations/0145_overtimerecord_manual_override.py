from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0144_incident_overtime_fields'),
    ]

    operations = [
        migrations.AddField(
            model_name='overtimerecord',
            name='manual_override',
            field=models.BooleanField(
                db_index=True,
                default=False,
                help_text='Đã chỉnh tay trên Tab Ngoài giờ — sync từ Lịch công tác không ghi đè.',
            ),
        ),
    ]
