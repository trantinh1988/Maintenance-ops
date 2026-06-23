# Safe/idempotent migration — skips DB changes already applied manually or partially.

from django.conf import settings
from django.db import migrations, models, connection
import django.db.models.deletion


def _column_exists(table, column):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM information_schema.COLUMNS "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND COLUMN_NAME = %s LIMIT 1",
            [table, column],
        )
        return cursor.fetchone() is not None


def _table_exists(table):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM information_schema.TABLES "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s LIMIT 1",
            [table],
        )
        return cursor.fetchone() is not None


def apply_project_extensions(apps, schema_editor):
    ProjectTask = apps.get_model('app', 'ProjectTask')

    if not _column_exists('project_tasks', 'parent_task_id'):
        parent_task_field = models.ForeignKey(
            'app.ProjectTask',
            on_delete=django.db.models.deletion.CASCADE,
            null=True,
            blank=True,
            related_name='subtasks',
            help_text='Nhiệm vụ cha (subtask)',
        )
        parent_task_field.set_attributes_from_name('parent_task')
        schema_editor.add_field(ProjectTask, parent_task_field)

    if not _table_exists('project_task_documents'):
        ProjectTaskDocument = apps.get_model('app', 'ProjectTaskDocument')
        schema_editor.create_model(ProjectTaskDocument)


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0064_add_composite_indexes_schedules_plans'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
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
            ],
            database_operations=[
                migrations.RunPython(apply_project_extensions, reverse_noop),
            ],
        ),
    ]
