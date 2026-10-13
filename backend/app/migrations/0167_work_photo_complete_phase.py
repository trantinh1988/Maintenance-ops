from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0166_work_daily_note_done'),
    ]

    operations = [
        migrations.AlterField(
            model_name='workphoto',
            name='phase',
            field=models.CharField(
                choices=[
                    ('before', 'Trước'),
                    ('during', 'Đang làm'),
                    ('after', 'Sau'),
                    ('issue', 'Phát sinh'),
                    ('handover', 'Bàn giao'),
                    ('complete', 'Hoàn thành'),
                ],
                db_index=True,
                default='during',
                max_length=20,
            ),
        ),
    ]
