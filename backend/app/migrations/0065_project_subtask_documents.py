# Generated manually — additive project module extensions

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0064_add_composite_indexes_schedules_plans'),
    ]

    operations = [
        migrations.AddField(
            model_name='projecttask',
            name='parent_task',
            field=models.ForeignKey(
                blank=True,
                help_text='Nhiệm vụ cha (subtask)',
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='subtasks',
                to='app.projecttask',
            ),
        ),
        migrations.AddIndex(
            model_name='projecttask',
            index=models.Index(fields=['parent_task_id'], name='project_tasks_parent_idx'),
        ),
        migrations.CreateModel(
            name='ProjectTaskDocument',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('doc_type', models.CharField(
                    choices=[('file', 'Tập tin'), ('link', 'Liên kết'), ('meeting_minutes', 'Biên bản họp')],
                    db_index=True, default='link', max_length=50,
                )),
                ('name', models.CharField(help_text='Tên tài liệu', max_length=255)),
                ('url', models.TextField(blank=True, help_text='URL liên kết hoặc đường dẫn file', null=True)),
                ('file', models.FileField(blank=True, null=True, upload_to='project_tasks/%Y/%m/')),
                ('notes', models.TextField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True, db_index=True)),
                ('task', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='documents',
                    to='app.projecttask',
                )),
                ('uploaded_by', models.ForeignKey(
                    blank=True, null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='uploaded_project_task_documents',
                    to=settings.AUTH_USER_MODEL,
                )),
            ],
            options={
                'db_table': 'project_task_documents',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='projecttaskdocument',
            index=models.Index(fields=['task_id'], name='proj_task_doc_task_idx'),
        ),
        migrations.AddIndex(
            model_name='projecttaskdocument',
            index=models.Index(fields=['doc_type'], name='proj_task_doc_type_idx'),
        ),
    ]
