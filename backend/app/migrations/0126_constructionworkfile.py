from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0125_add_construction_overview_permission'),
    ]

    operations = [
        migrations.CreateModel(
            name='ConstructionWorkFile',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(help_text='Tên file', max_length=255)),
                ('file', models.FileField(max_length=500, upload_to='construction_work_files/%Y/%m/')),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('construction_work', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='files',
                    to='app.constructionwork',
                )),
                ('uploaded_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='uploaded_construction_work_files',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'construction_work_files',
                'ordering': ['-created_at'],
                'indexes': [
                    models.Index(fields=['construction_work_id'], name='cw_file_work_idx'),
                ],
            },
        ),
    ]
