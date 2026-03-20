# Generated manually

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0005_maintenanceplan'),
    ]

    operations = [
        migrations.AddField(
            model_name='personneltask',
            name='end_date',
            field=models.DateField(blank=True, db_index=True, help_text='Ngày kết thúc', null=True),
        ),
        migrations.AddField(
            model_name='personneltask',
            name='so_thu_tu_dot',
            field=models.IntegerField(blank=True, db_index=True, help_text='Số thứ tự đợt (chỉ dùng cho bảo trì)', null=True),
        ),
        migrations.AddIndex(
            model_name='personneltask',
            index=models.Index(fields=['end_date'], name='app_personn_end_dat_idx'),
        ),
        migrations.AddIndex(
            model_name='personneltask',
            index=models.Index(fields=['so_thu_tu_dot'], name='app_personn_so_thu_idx'),
        ),
    ]
