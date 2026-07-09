"""
Đồng bộ django_migrations với schema thực tế khi DB đã có cột/bảng nhưng migration chưa được ghi nhận.

Chạy:
  python manage.py reconcile_migrations
"""
from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.db.utils import OperationalError


class Command(BaseCommand):
    help = 'Apply pending migrations; fake when schema change already exists (duplicate column/table).'

    def handle(self, *args, **options):
        max_rounds = 60
        for round_num in range(1, max_rounds + 1):
            pending = self._pending_app_migrations()
            if not pending:
                self.stdout.write(self.style.SUCCESS('All app migrations are applied.'))
                call_command('migrate', verbosity=1)
                return

            name = pending[0]
            self.stdout.write(f'[{round_num}] Applying app.{name} ...')
            try:
                call_command('migrate', 'app', name, verbosity=0)
                self.stdout.write(self.style.SUCCESS(f'  Applied app.{name}'))
            except OperationalError as exc:
                message = str(exc)
                if self._is_duplicate_schema_error(message):
                    self.stdout.write(self.style.WARNING(
                        f'  Schema already has change for app.{name}, marking as faked.'
                    ))
                    call_command('migrate', 'app', name, fake=True, verbosity=0)
                elif (
                    'Unknown key' in message
                    or '1091' in message
                    or '1176' in message
                    or "doesn't exist" in message.lower()
                    or 'check that it exists' in message.lower()
                ):
                    self.stdout.write(self.style.WARNING(
                        f'  Index/key missing for app.{name}, marking as faked (already normalized).'
                    ))
                    call_command('migrate', 'app', name, fake=True, verbosity=0)
                else:
                    raise

        self.stdout.write(self.style.ERROR('Stopped: too many reconciliation rounds.'))

    def _pending_app_migrations(self):
        executor = MigrationExecutor(connection)
        app_leaves = [node for node in executor.loader.graph.leaf_nodes() if node[0] == 'app']
        if not app_leaves:
            return []

        plan = executor.migration_plan(app_leaves)
        applied = executor.loader.applied_migrations
        return [
            migration.name
            for migration, backwards in plan
            if migration.app_label == 'app'
            and not backwards
            and (migration.app_label, migration.name) not in applied
        ]

    @staticmethod
    def _is_duplicate_schema_error(message):
        markers = (
            'Duplicate column name',
            '1060',
            'already exists',
            '1050',
            'Duplicate key name',
            '1061',
        )
        return any(marker in message for marker in markers)
