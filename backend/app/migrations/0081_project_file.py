from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0079_projectassignment_role_choices'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='ProjectFile',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(help_text='Tên file', max_length=255)),
                ('file', models.FileField(max_length=500, upload_to='project_files/%Y/%m/')),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('project', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='files', to='app.project')),
                ('uploaded_by', models.ForeignKey(
                    blank=True,
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='uploaded_project_files',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'project_files',
                'ordering': ['-created_at'],
                'indexes': [
                    models.Index(fields=['project_id'], name='project_file_project_idx'),
                ],
            },
        ),
    ]
