# F/S/C shift trên Phân công Dự án — đồng bộ cách tính ngày công với Hạng mục nhỏ

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0145_overtimerecord_manual_override'),
    ]

    operations = [
        migrations.AddField(
            model_name='projecttaskdailystaffing',
            name='shift',
            field=models.CharField(
                choices=[('full', 'Full'), ('am', 'Sáng'), ('pm', 'Chiều')],
                db_index=True,
                default='full',
                help_text='Ca làm: full=1.0, am/pm=0.5',
                max_length=8,
            ),
        ),
    ]
