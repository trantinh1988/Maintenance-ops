"""Disk backup listing, SQL dump checks, and login DB error masking."""
import importlib
import os
import tempfile
from unittest.mock import patch

from django.db import migrations as django_migrations
from django.db.utils import OperationalError
from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory

from app.auth_views import CustomTokenObtainPairView, TokenObtainPairView
from app.backup_views import (
    SqlDumpRejected,
    _iter_disk_backup_files,
    _serialize_disk_only,
    _validate_sql_dump,
)
from app.db_migration_utils import rename_mysql_index_if_exists
from maintenance_ops.db_backends.mysql_retry.base import is_transient_connect_error

migration_0092 = importlib.import_module(
    'app.migrations.0092_rename_projects_converted_warranty_idx_projects_convert_215bcd_idx'
)
migration_0093 = importlib.import_module(
    'app.migrations.0093_project_task_work_schedule_fields'
)


class MysqlRetryClassificationTests(SimpleTestCase):
    def test_connection_refused_is_retried(self):
        self.assertTrue(is_transient_connect_error(OperationalError(2003, "Can't connect")))

    def test_access_denied_is_not_retried(self):
        self.assertFalse(is_transient_connect_error(OperationalError(1045, 'Access denied for user')))

    def test_unknown_database_is_not_retried(self):
        self.assertFalse(is_transient_connect_error(OperationalError(1049, 'Unknown database')))


class BackupDiskAndSqlTests(SimpleTestCase):
    def test_scan_zip_and_sql_ignores_other_files(self):
        with tempfile.TemporaryDirectory() as folder:
            zip_path = os.path.join(folder, 'backup_a.zip')
            sql_path = os.path.join(folder, 'backup_b.sql')
            with open(zip_path, 'wb') as handle:
                handle.write(b'PK')
            with open(sql_path, 'w', encoding='utf-8') as handle:
                handle.write('-- MySQL dump\nCREATE TABLE t (id INT);\n')
            with open(os.path.join(folder, 'notes.txt'), 'w', encoding='utf-8') as handle:
                handle.write('nope')
            os.makedirs(os.path.join(folder, 'pre_restore'))
            with open(os.path.join(folder, 'pre_restore', 'old.sql'), 'w', encoding='utf-8') as handle:
                handle.write('CREATE TABLE hidden (id INT);\n')

            found = _iter_disk_backup_files(folder)
            names = {item['filename'] for item in found}
            self.assertEqual(names, {'backup_a.zip', 'backup_b.sql'})
            self.assertGreater(next(item['file_size'] for item in found if item['filename'] == 'backup_b.sql'), 0)

            rows = _serialize_disk_only(found)
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[0]['status'], 'completed')
            self.assertTrue(rows[0]['file_size'])

    def test_validate_sql_accepts_dump_and_rejects_outfile(self):
        with tempfile.TemporaryDirectory() as folder:
            ok_path = os.path.join(folder, 'ok.sql')
            with open(ok_path, 'w', encoding='utf-8') as handle:
                handle.write('-- MySQL dump\nCREATE TABLE backups (id INT);\n')
            _validate_sql_dump(ok_path)

            bad_path = os.path.join(folder, 'bad.sql')
            with open(bad_path, 'w', encoding='utf-8') as handle:
                handle.write("CREATE TABLE t (id INT);\nSELECT * FROM t INTO OUTFILE '/tmp/x';\n")
            with self.assertRaises(SqlDumpRejected):
                _validate_sql_dump(bad_path)

            empty_path = os.path.join(folder, 'empty.sql')
            with open(empty_path, 'w', encoding='utf-8') as handle:
                handle.write('   \n')
            with self.assertRaises(ValueError):
                _validate_sql_dump(empty_path)


class _FakeCursor:
    def __init__(self, store):
        self.store = store

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, sql):
        self.store['sql'].append(sql)

    def fetchall(self):
        return [('projects', 0, name) for name in self.store['names']]


class _FakeConnection:
    vendor = 'mysql'

    def __init__(self, store):
        self.store = store

    def cursor(self):
        return _FakeCursor(self.store)


class _FakeSchemaEditor:
    def __init__(self, names):
        self.connection = _FakeConnection({'names': set(names), 'sql': []})


class WarrantyIndexMigrationTests(SimpleTestCase):
    def test_0092_and_0093_do_not_call_rename_index(self):
        for module in (migration_0092, migration_0093):
            for operation in module.Migration.operations:
                self.assertNotIsInstance(operation, django_migrations.RenameIndex)

    def test_missing_old_index_creates_canonical_name_without_value_error(self):
        editor = _FakeSchemaEditor(names=[])
        result = rename_mysql_index_if_exists(
            editor,
            table='projects',
            old_name='projects_converted_warranty_idx',
            new_name='projects_conv_warranty_idx',
            create_columns=('converted_to_warranty',),
        )
        self.assertEqual(result, 'created')
        joined = '\n'.join(editor.connection.store['sql'])
        self.assertIn('CREATE INDEX `projects_conv_warranty_idx`', joined)
        self.assertNotIn('RENAME INDEX `projects_converted_warranty_idx`', joined)

    def test_existing_old_index_is_renamed(self):
        editor = _FakeSchemaEditor(names=['projects_converted_warranty_idx'])
        result = rename_mysql_index_if_exists(
            editor,
            table='projects',
            old_name='projects_converted_warranty_idx',
            new_name='projects_conv_warranty_idx',
        )
        self.assertEqual(result, 'renamed')
        joined = '\n'.join(editor.connection.store['sql'])
        self.assertIn(
            'RENAME INDEX `projects_converted_warranty_idx` TO `projects_conv_warranty_idx`',
            joined,
        )


class LoginDatabaseErrorTests(SimpleTestCase):
    def test_login_hides_database_details(self):
        factory = APIRequestFactory()
        request = factory.post(
            '/api/auth/login/',
            {'username': 'admin', 'password': 'secret'},
            format='json',
        )
        view = CustomTokenObtainPairView.as_view()
        db_error = OperationalError(2003, "Can't connect to MySQL server on 'mysql.internal' (1045)")
        with patch.object(TokenObtainPairView, 'post', side_effect=db_error):
            response = view(request)
        self.assertEqual(response.status_code, 503)
        payload = str(response.data)
        self.assertIn('database_unavailable', payload)
        self.assertNotIn('mysql.internal', payload)
        self.assertNotIn('1045', payload)
        self.assertNotIn('OperationalError', payload)
