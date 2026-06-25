# Phase 1: planned_effort, weight, planned_progress fields for PM rollup engine.

from django.db import migrations, models, connection


def _column_exists(table, column):
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT 1 FROM information_schema.COLUMNS "
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND COLUMN_NAME = %s LIMIT 1",
            [table, column],
        )
        return cursor.fetchone() is not None


def apply_progress_fields(apps, schema_editor):
    alters = []

    if not _column_exists('projects', 'planned_progress'):
        alters.append(
            "ALTER TABLE projects ADD COLUMN planned_progress INT NOT NULL DEFAULT 0"
        )
    if not _column_exists('project_phases', 'planned_progress'):
        alters.append(
            "ALTER TABLE project_phases ADD COLUMN planned_progress INT NOT NULL DEFAULT 0"
        )
    if not _column_exists('project_items', 'planned_progress'):
        alters.append(
            "ALTER TABLE project_items ADD COLUMN planned_progress INT NOT NULL DEFAULT 0"
        )

    task_cols = [
        ("planned_progress", "INT NOT NULL DEFAULT 0"),
        ("planned_effort", "DECIMAL(10,2) NULL"),
        ("weight", "INT NOT NULL DEFAULT 0"),
        ("weight_override", "TINYINT(1) NOT NULL DEFAULT 0"),
        ("duration_days", "INT NULL"),
    ]
    for col, typedef in task_cols:
        if not _column_exists('project_tasks', col):
            alters.append(
                f"ALTER TABLE project_tasks ADD COLUMN {col} {typedef}"
            )

    with connection.cursor() as cursor:
        for sql in alters:
            cursor.execute(sql)


def recalculate_all_projects(apps, schema_editor):
    try:
        from app.services.project_rollup import recalculate_project
        Project = apps.get_model('app', 'Project')
        for project in Project.objects.all().iterator():
            try:
                recalculate_project(project.id)
            except Exception:
                pass
    except Exception:
        pass


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('app', '0065_project_subtask_documents'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.AddField(
                    model_name='project',
                    name='planned_progress',
                    field=models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)'),
                ),
                migrations.AddField(
                    model_name='projectphase',
                    name='planned_progress',
                    field=models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)'),
                ),
                migrations.AddField(
                    model_name='projectitem',
                    name='planned_progress',
                    field=models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)'),
                ),
                migrations.AddField(
                    model_name='projecttask',
                    name='planned_progress',
                    field=models.IntegerField(default=0, help_text='Tiến độ kế hoạch theo thời gian (%)'),
                ),
                migrations.AddField(
                    model_name='projecttask',
                    name='planned_effort',
                    field=models.DecimalField(
                        blank=True, decimal_places=2, max_digits=10, null=True,
                        help_text='Giờ công kế hoạch (nguồn gốc tính weight)',
                    ),
                ),
                migrations.AddField(
                    model_name='projecttask',
                    name='weight',
                    field=models.IntegerField(default=0, help_text='Trọng số % (tự tính từ planned_effort, có thể override)'),
                ),
                migrations.AddField(
                    model_name='projecttask',
                    name='weight_override',
                    field=models.BooleanField(default=False, help_text='PM đã sửa weight thủ công'),
                ),
                migrations.AddField(
                    model_name='projecttask',
                    name='duration_days',
                    field=models.IntegerField(blank=True, help_text='Số ngày (cache từ dates)', null=True),
                ),
            ],
            database_operations=[
                migrations.RunPython(apply_progress_fields, reverse_noop),
            ],
        ),
        migrations.RunPython(recalculate_all_projects, reverse_noop),
    ]
