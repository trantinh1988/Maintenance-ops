# Safe/idempotent migration — skips DB changes already applied manually or partially.

from django.conf import settings
from django.db import migrations, models, connection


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
    # RunPython inside SeparateDatabaseAndState receives from_state.apps, so
    # ProjectTaskDocument is not available via apps.get_model(). Use raw SQL
    # (same pattern as 0036_add_storage_path_to_backup_schedule).
    if not _column_exists('project_tasks', 'parent_task_id'):
        with connection.cursor() as cursor:
            cursor.execute(
                "ALTER TABLE project_tasks "
                "ADD COLUMN parent_task_id BIGINT NULL, "
                "ADD CONSTRAINT project_tasks_parent_task_id_fk "
                "FOREIGN KEY (parent_task_id) REFERENCES project_tasks(id) ON DELETE CASCADE"
            )

    if not _table_exists('project_task_documents'):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                CREATE TABLE project_task_documents (
                    id BIGINT AUTO_INCREMENT NOT NULL PRIMARY KEY,
                    doc_type VARCHAR(50) NOT NULL DEFAULT 'link',
                    name VARCHAR(255) NOT NULL,
                    url LONGTEXT NULL,
                    file VARCHAR(100) NULL,
                    notes LONGTEXT NULL,
                    created_at DATETIME(6) NOT NULL,
                    task_id BIGINT NOT NULL,
                    uploaded_by_id BIGINT NULL,
                    CONSTRAINT project_task_documents_task_id_fk
                        FOREIGN KEY (task_id) REFERENCES project_tasks(id) ON DELETE CASCADE,
                    CONSTRAINT project_task_documents_uploaded_by_id_fk
                        FOREIGN KEY (uploaded_by_id) REFERENCES users(id) ON DELETE SET NULL
                )
                """
            )
            cursor.execute(
                "CREATE INDEX proj_task_doc_task_idx ON project_task_documents (task_id)"
            )
            cursor.execute(
                "CREATE INDEX proj_task_doc_type_idx ON project_task_documents (doc_type)"
            )
            cursor.execute(
                "CREATE INDEX project_task_documents_created_at_idx "
                "ON project_task_documents (created_at)"
            )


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
                        on_delete=models.deletion.CASCADE,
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
                            on_delete=models.deletion.CASCADE,
                            related_name='documents',
                            to='app.projecttask',
                        )),
                        ('uploaded_by', models.ForeignKey(
                            blank=True, null=True,
                            on_delete=models.deletion.SET_NULL,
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
