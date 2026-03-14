from django.core.management.base import BaseCommand
from django.db import connection
from django.apps import apps
from django.db.migrations.executor import MigrationExecutor

class Command(BaseCommand):
    help = 'Check database structure consistency'

    def handle(self, *args, **options):
        self.stdout.write('Checking database structure...')
        
        # 1. Check migrations status
        try:
            executor = MigrationExecutor(connection)
            targets = executor.loader.graph.leaf_nodes()
            plan = executor.migration_plan(targets)
            if plan:
                self.stdout.write(self.style.WARNING(f'Warning: {len(plan)} unapplied migrations found!'))
                for migration, backwards in plan:
                    self.stdout.write(f'  - {migration.app_label}.{migration.name}')
            else:
                self.stdout.write(self.style.SUCCESS('Migrations: OK (All applied)'))
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'Error checking migrations: {str(e)}'))

        # 2. Check actual tables vs Models
        try:
            with connection.cursor() as cursor:
                existing_tables = connection.introspection.table_names(cursor)
            
            models = apps.get_models()
            missing_tables = []
            checked_count = 0
            
            for model in models:
                if model._meta.managed and not model._meta.proxy:
                    table_name = model._meta.db_table
                    checked_count += 1
                    if table_name not in existing_tables:
                        missing_tables.append(f"{model.__name__} ({table_name})")
            
            if missing_tables:
                self.stdout.write(self.style.ERROR(f'CRITICAL: Found {len(missing_tables)} missing tables!'))
                for table in missing_tables:
                    self.stdout.write(f'  - {table}')
            else:
                self.stdout.write(self.style.SUCCESS(f'Structure: OK (Checked {checked_count} models, all tables exist)'))
                
        except Exception as e:
             self.stdout.write(self.style.ERROR(f'Error checking structure: {str(e)}'))

        self.stdout.write('Done.')
