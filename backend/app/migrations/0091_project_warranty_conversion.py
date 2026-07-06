from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0090_construction_repair_excluded_dates'),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='converted_to_warranty',
            field=models.BooleanField(db_index=True, default=False, help_text='Đã chuyển sang công trình bảo hành'),
        ),
        migrations.AddField(
            model_name='project',
            name='warranty_project_id',
            field=models.IntegerField(blank=True, db_index=True, help_text='ID của WarrantyProject sau khi chuyển đổi', null=True),
        ),
        migrations.AddField(
            model_name='warrantyproject',
            name='source_project_id',
            field=models.IntegerField(blank=True, db_index=True, help_text='ID dự án nguồn (nếu chuyển từ Quản lý dự án)', null=True),
        ),
        migrations.AddIndex(
            model_name='project',
            index=models.Index(fields=['converted_to_warranty'], name='projects_converted_warranty_idx'),
        ),
    ]
