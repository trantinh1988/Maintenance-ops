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
