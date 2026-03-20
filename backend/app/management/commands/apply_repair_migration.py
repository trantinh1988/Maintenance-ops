"""
Django management command to apply Repair migration
Tự động detect database và apply migration, có thể fallback sang SQLite
Run: python manage.py apply_repair_migration
"""
from django.core.management.base import BaseCommand
from django.core.management import call_command
from django.conf import settings
from django.db import connection
import os


class Command(BaseCommand):
    help = 'Apply Repair migration with automatic database detection and SQLite fallback'

    def add_arguments(self, parser):
        parser.add_argument(
            '--use-sqlite',
            action='store_true',
            help='Force use SQLite for testing (temporary)',
        )
        parser.add_argument(
            '--mysql-host',
            type=str,
            help='MySQL host (default: localhost)',
        )
        parser.add_argument(
            '--mysql-user',
            type=str,
            help='MySQL user (default: root)',
        )
        parser.add_argument(
            '--mysql-password',
            type=str,
            help='MySQL password',
        )
        parser.add_argument(
            '--mysql-db',
            type=str,
            help='MySQL database name (default: maintenance_ops)',
        )

    def handle(self, *args, **options):
        self.stdout.write(self.style.SUCCESS('=' * 60))
        self.stdout.write(self.style.SUCCESS('Apply Repair Migration'))
        self.stdout.write(self.style.SUCCESS('=' * 60))
        self.stdout.write('')

        # Check if migration file exists
        migration_file = 'app/migrations/0013_repair.py'
        if not os.path.exists(migration_file):
            self.stdout.write(
                self.style.ERROR('❌ Migration file 0013_repair.py không tồn tại!')
            )
            self.stdout.write('   Chạy: python manage.py makemigrations')
            return

        self.stdout.write(self.style.SUCCESS('✅ Migration file 0013_repair.py đã tồn tại'))
        self.stdout.write('')

        # Option 1: Force use SQLite
        if options['use_sqlite']:
            self.stdout.write(self.style.WARNING('⚠️  Chuyển sang SQLite để test...'))
            self._switch_to_sqlite()
            self._apply_migration()
            return

        # Option 2: Try MySQL with provided credentials
        if options['mysql_host'] or options['mysql_user'] or options['mysql_password']:
            self.stdout.write('Đang cấu hình MySQL với credentials được cung cấp...')
            self._configure_mysql(
                options.get('mysql_host', 'localhost'),
                options.get('mysql_user', 'root'),
                options.get('mysql_password', ''),
                options.get('mysql_db', 'maintenance_ops')
            )

        # Try to connect to current database
        self.stdout.write('Đang kiểm tra kết nối database...')
        if self._test_database_connection():
            self.stdout.write(self.style.SUCCESS('✅ Kết nối database thành công'))
            self.stdout.write('')
            self._apply_migration()
        else:
            self.stdout.write(self.style.WARNING('⚠️  Không thể kết nối MySQL'))
            self.stdout.write('')
            self.stdout.write('Bạn có các lựa chọn:')
            self.stdout.write('  1. Tạm thời dùng SQLite: --use-sqlite')
            self.stdout.write('  2. Cung cấp MySQL credentials: --mysql-host HOST --mysql-user USER --mysql-password PASSWORD')
            self.stdout.write('  3. Sửa trực tiếp trong settings.py')
            self.stdout.write('')
            
            response = input('Bạn có muốn tạm thời dùng SQLite để test không? (y/n): ')
            if response.lower() == 'y':
                self._switch_to_sqlite()
                self._apply_migration()
            else:
                self.stdout.write(self.style.ERROR('❌ Migration chưa được apply'))
                self.stdout.write('   Vui lòng sửa MySQL credentials và chạy lại: python manage.py migrate')

    def _test_database_connection(self):
        """Test database connection"""
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                return True
        except Exception as e:
            self.stdout.write(self.style.ERROR(f'   Lỗi: {str(e)}'))
            return False

    def _configure_mysql(self, host, user, password, database):
        """Temporarily configure MySQL settings"""
        settings.DATABASES['default']['HOST'] = host
        settings.DATABASES['default']['USER'] = user
        settings.DATABASES['default']['PASSWORD'] = password
        settings.DATABASES['default']['NAME'] = database
        
        # Close existing connections
        connection.close()

    def _switch_to_sqlite(self):
        """Temporarily switch to SQLite"""
        self.stdout.write('Đang chuyển sang SQLite (tạm thời cho testing)...')
        settings.DATABASES['default'] = {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': os.path.join(settings.BASE_DIR, 'db.sqlite3'),
        }
        # Close existing connections
        connection.close()
        self.stdout.write(self.style.SUCCESS('✅ Đã chuyển sang SQLite'))

    def _apply_migration(self):
        """Apply migration"""
        self.stdout.write('')
        self.stdout.write('Đang apply migration...')
        try:
            call_command('migrate', 'app', verbosity=1, interactive=False)
            self.stdout.write('')
            self.stdout.write(self.style.SUCCESS('=' * 60))
            self.stdout.write(self.style.SUCCESS('✅ MIGRATION THÀNH CÔNG!'))
            self.stdout.write(self.style.SUCCESS('=' * 60))
            self.stdout.write('')
            self.stdout.write('Bạn có thể:')
            self.stdout.write('  - Khởi động server: python manage.py runserver')
            self.stdout.write('  - Kiểm tra API: http://localhost:8000/api/repairs/')
            self.stdout.write('  - Truy cập trang "Danh sách sửa chữa" trong frontend')
            self.stdout.write('')
            
            # Check if repairs table exists
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='repairs'")
                    if cursor.fetchone():
                        self.stdout.write(self.style.SUCCESS('✅ Bảng repairs đã được tạo'))
            except:
                try:
                    with connection.cursor() as cursor:
                        cursor.execute("SHOW TABLES LIKE 'repairs'")
                        if cursor.fetchone():
                            self.stdout.write(self.style.SUCCESS('✅ Bảng repairs đã được tạo'))
                except:
                    pass
                    
        except Exception as e:
            self.stdout.write('')
            self.stdout.write(self.style.ERROR('❌ Migration thất bại!'))
            self.stdout.write(self.style.ERROR(f'   Lỗi: {str(e)}'))
            self.stdout.write('')
            self.stdout.write('Vui lòng kiểm tra:')
            self.stdout.write('  1. Database credentials')
            self.stdout.write('  2. Database đã được tạo chưa')
            self.stdout.write('  3. User có quyền truy cập database')
