from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0123_activity_log_hr_materials_modules'),
    ]

    operations = [
        migrations.AddField(
            model_name='constructionwork',
            name='converted_to_warranty',
            field=models.BooleanField(default=False, help_text='Đã chuyển sang công trình bảo hành'),
        ),
        migrations.AddField(
            model_name='constructionwork',
            name='warranty_project_id',
            field=models.IntegerField(
                blank=True,
                db_index=True,
                help_text='ID của WarrantyProject sau khi chuyển đổi',
                null=True,
            ),
        ),
        migrations.AddField(
            model_name='warrantyproject',
            name='source_construction_work_id',
            field=models.IntegerField(
                blank=True,
                db_index=True,
                help_text='ID công việc thi công nguồn (nếu chuyển từ Điều phối công việc)',
                null=True,
            ),
        ),
    ]
