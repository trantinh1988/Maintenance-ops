"""Phân bổ dung lượng theo menu — không cần đo máy thật."""
from django.test import SimpleTestCase

from app.services.host_status import allocate_ints, build_storage_report


class AllocateIntsTests(SimpleTestCase):
    def test_splits_exact_total(self):
        parts = allocate_ints(100, [('a', 1), ('b', 1), ('c', 2)])
        self.assertEqual(sum(parts.values()), 100)
        self.assertEqual(parts['c'], 50)

    def test_zero_weights_go_to_first_bucket(self):
        parts = allocate_ints(10, [('a', 0), ('b', 0)])
        self.assertEqual(parts, {'a': 10, 'b': 0})


class StorageReportTests(SimpleTestCase):
    def test_tables_are_not_double_counted(self):
        report = build_storage_report(
            {
                'projects': {'rows': 2, 'data_bytes': 100, 'index_bytes': 20},
                'resource_files': {'rows': 10, 'data_bytes': 50, 'index_bytes': 10},
                'django_session': {'rows': 4, 'data_bytes': 30, 'index_bytes': 0},
                'mystery': {'rows': 1, 'data_bytes': 5, 'index_bytes': 0},
            },
            {
                'project_files': 200,
                'resource_files': 90,
                'backups': 40,
                'orphan': 7,
            },
            [
                ('resources_operation', 1),
                ('resources_technical', 2),
                ('resources_system', 0),
            ],
        )
        by_key = {row['key']: row for row in report['modules']}
        self.assertEqual(by_key['projects']['db_bytes'], 120)
        self.assertEqual(by_key['projects']['file_bytes'], 200)
        self.assertEqual(by_key['projects']['records'], 2)
        self.assertEqual(by_key['system_backup']['file_bytes'], 40)
        resource_db = (
            by_key['resources_operation']['db_bytes']
            + by_key['resources_technical']['db_bytes']
            + by_key['resources_system']['db_bytes']
        )
        self.assertEqual(resource_db, 60)
        resource_files = (
            by_key['resources_operation']['file_bytes']
            + by_key['resources_technical']['file_bytes']
            + by_key['resources_system']['file_bytes']
        )
        self.assertEqual(resource_files, 90)
        self.assertEqual(by_key['framework']['db_bytes'], 30)
        self.assertEqual(by_key['unmapped']['db_bytes'], 5)
        self.assertEqual(by_key['unmapped']['file_bytes'], 7)
        self.assertEqual(
            report['totals']['total_bytes'],
            sum(row['total_bytes'] for row in report['modules']),
        )


class StorageDetailTests(SimpleTestCase):
    def test_every_app_model_table_belongs_to_a_menu(self):
        """Thêm model mới mà quên gán menu → bảng rơi vào "chưa gán menu"."""
        from django.apps import apps

        from app.services.host_status import MODULE_SPECS, SHARED_TABLES

        mapped = {table for spec in MODULE_SPECS for table in spec['tables']} | set(SHARED_TABLES)
        missing = []
        for model in apps.get_app_config('app').get_models(include_auto_created=True):
            table = model._meta.db_table.lower()
            if table not in mapped:
                missing.append(table)
        self.assertEqual(missing, [], 'Gán các bảng này vào MODULE_SPECS (services/host_status.py)')

    def test_work_photos_split_by_source_and_files_by_path(self):
        report = build_storage_report(
            {
                'work_photos': {'rows': 4, 'data_bytes': 400, 'index_bytes': 0},
                'staff_tasks': {'rows': 3, 'data_bytes': 30, 'index_bytes': 6, 'free_bytes': 9},
            },
            table_weights={'work_photos': [
                ('incidents', 3), ('repairs', 1), ('assignments_maintenance', 0),
                ('assignments_construction', 0), ('projects', 0),
            ]},
            media_entries=[
                {'folder': 'work_photos/2026', 'bytes': 500, 'files': 2, 'module': 'repairs'},
                {'folder': 'work_photos/2026', 'bytes': 80, 'files': 4, 'split': 'work_photos', 'orphan': True},
                {'folder': 'tmp/mnt_pdf_convert', 'bytes': 70, 'files': 1, 'module': 'resources_tools'},
                {'folder': 'lạ', 'bytes': 5, 'files': 1},
            ],
            table_labels={'staff_tasks': 'Việc nhân viên'},
        )
        by_key = {row['key']: row for row in report['modules']}
        self.assertEqual(by_key['incidents']['db_bytes'], 300)
        self.assertEqual(by_key['incidents']['records'], 3)
        self.assertEqual(by_key['repairs']['db_bytes'], 100)
        self.assertEqual(by_key['repairs']['file_bytes'], 500 + 20)
        self.assertEqual(by_key['incidents']['file_bytes'], 60)
        self.assertEqual(by_key['incidents']['files'], 3)
        orphan = [f for f in by_key['incidents']['folders'] if f['orphan']]
        self.assertEqual(orphan[0]['shared'], 75.0)
        tasks = by_key['tasks']
        self.assertEqual(tasks['tables'][0]['label'], 'Việc nhân viên')
        self.assertEqual(tasks['free_bytes'], 9)
        self.assertEqual(tasks['db_bytes'], 36)
        self.assertEqual(by_key['resources_tools']['file_bytes'], 70)
        self.assertEqual(by_key['unmapped']['file_bytes'], 5)
        self.assertEqual(report['totals']['total_bytes'], 400 + 36 + 500 + 80 + 70 + 5)
        self.assertEqual(report['totals']['free_bytes'], 9)
