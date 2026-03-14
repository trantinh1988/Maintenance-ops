"""
Django management command to restore data from backup or recreate initial data
Usage: 
  python manage.py restore_data --from-backup <backup_file_path>
  python manage.py restore_data --recreate
"""
import os
import zipfile
import json
import tempfile
from django.core.management.base import BaseCommand
from django.core.management import call_command
from django.conf import settings
from app.models import Organization, User, Building, SystemType
from app.constants import UserRole, Status
from app.config import AppConfig


class Command(BaseCommand):
    help = 'Restore data from backup or recreate initial data'

    def add_arguments(self, parser):
        parser.add_argument(
            '--from-backup',
            type=str,
            help='Path to backup file (.zip)'
        )
        parser.add_argument(
            '--recreate',
            action='store_true',
            help='Recreate initial data (users, buildings, etc.)'
        )
        parser.add_argument(
            '--force',
            action='store_true',
            help='Force recreate even if data exists'
        )

    def handle(self, *args, **options):
        if options['from_backup']:
            self.restore_from_backup(options['from_backup'])
        elif options['recreate']:
            self.recreate_data(options.get('force', False))
        else:
            self.stdout.write(self.style.ERROR('Please specify --from-backup or --recreate'))

    def restore_from_backup(self, backup_path):
        """Restore data from backup file"""
        if not os.path.exists(backup_path):
            self.stdout.write(self.style.ERROR(f'Backup file not found: {backup_path}'))
            return

        self.stdout.write(f'Restoring from backup: {backup_path}')
        
        temp_dir = tempfile.mkdtemp()
        try:
            with zipfile.ZipFile(backup_path, 'r') as zipf:
                # Restore SQLite database if exists
                if 'database.sqlite3' in zipf.namelist():
                    db_path = settings.DATABASES['default']['NAME']
                    if settings.DATABASES['default']['ENGINE'] == 'django.db.backends.sqlite3':
                        self.stdout.write('Restoring SQLite database...')
                        with zipf.open('database.sqlite3') as source, open(db_path, 'wb') as target:
                            target.write(source.read())
                        self.stdout.write(self.style.SUCCESS('✓ SQLite database restored'))
                        return
                
                # Restore JSON data
                json_files = [f for f in zipf.namelist() if f.endswith('.json')]
                self.stdout.write(f'Found {len(json_files)} JSON files to restore')
                
                for json_file in json_files:
                    try:
                        zipf.extract(json_file, temp_dir)
                        json_path = os.path.join(temp_dir, json_file)
                        call_command('loaddata', json_path, verbosity=0)
                        self.stdout.write(self.style.SUCCESS(f'✓ Restored {json_file}'))
                    except Exception as e:
                        self.stdout.write(self.style.WARNING(f'⚠ Could not restore {json_file}: {e}'))
        finally:
            import shutil
            shutil.rmtree(temp_dir, ignore_errors=True)

    def recreate_data(self, force=False):
        """Recreate initial data"""
        # Check if data exists
        if not force and Organization.objects.exists():
            self.stdout.write(self.style.WARNING('Data already exists. Use --force to recreate.'))
            return

        if force:
            self.stdout.write(self.style.WARNING('Force mode: Deleting existing data...'))
            User.objects.exclude(username='admin').delete()
            Building.objects.all().delete()
            SystemType.objects.all().delete()
            Organization.objects.all().delete()

        self.stdout.write('Creating organizations...')
        org = Organization.objects.get_or_create(
            code="COOPMART",
            defaults={
                'name': "Công Ty Gia Bảo",
                'description': "Công Ty Gia Bảo",
                'status': Status.ACTIVE
            }
        )[0]

        self.stdout.write('Creating system types...')
        system_types_data = [
            {"code": "camera", "name": "Camera", "description": "Hệ thống camera giám sát"},
            {"code": "alarm", "name": "Báo động", "description": "Hệ thống báo động"},
            {"code": "fire_alarm", "name": "Báo cháy", "description": "Hệ thống báo cháy"},
            {"code": "audio", "name": "Âm thanh", "description": "Hệ thống âm thanh"},
            {"code": "gate", "name": "Cổng an ninh", "description": "Hệ thống cổng an ninh"},
            {"code": "pccc", "name": "PCCC", "description": "Hệ thống phòng cháy chữa cháy"},
            {"code": "access_control", "name": "Access Control", "description": "Hệ thống kiểm soát ra vào"},
            {"code": "car_parking", "name": "Car Parking", "description": "Hệ thống bãi đỗ xe"},
        ]
        for st_data in system_types_data:
            SystemType.objects.get_or_create(code=st_data['code'], defaults=st_data)

        self.stdout.write('Creating users...')
        users_data = [
            {
                'username': 'admin',
                'email': 'admin@example.com',
                'password': AppConfig.DEFAULT_ADMIN_PASSWORD if hasattr(AppConfig, 'DEFAULT_ADMIN_PASSWORD') else 'admin123',
                'full_name': 'Administrator',
                'role': UserRole.ADMIN,
                'status': Status.ACTIVE
            },
            {
                'username': 'manager',
                'email': 'manager@example.com',
                'password': AppConfig.DEFAULT_MANAGER_PASSWORD if hasattr(AppConfig, 'DEFAULT_MANAGER_PASSWORD') else 'manager123',
                'full_name': 'Quản lý',
                'role': UserRole.MANAGER,
                'department': 'Quản lý',
                'status': Status.ACTIVE
            },
            {
                'username': 'tech1',
                'email': 'tech1@example.com',
                'password': AppConfig.DEFAULT_TECHNICIAN_PASSWORD if hasattr(AppConfig, 'DEFAULT_TECHNICIAN_PASSWORD') else 'tech123',
                'full_name': 'Nhân viên kỹ thuật 1',
                'role': UserRole.TECHNICIAN,
                'department': 'Kỹ thuật',
                'status': Status.ACTIVE
            },
            {
                'username': 'tech2',
                'email': 'tech2@example.com',
                'password': AppConfig.DEFAULT_TECHNICIAN_PASSWORD if hasattr(AppConfig, 'DEFAULT_TECHNICIAN_PASSWORD') else 'tech123',
                'full_name': 'Nhân viên kỹ thuật 2',
                'role': UserRole.TECHNICIAN,
                'department': 'Kỹ thuật',
                'status': Status.ACTIVE
            },
        ]
        
        for user_data in users_data:
            password = user_data.pop('password')
            user, created = User.objects.get_or_create(
                username=user_data['username'],
                defaults=user_data
            )
            if created or force:
                user.set_password(password)
                user.save()
                self.stdout.write(self.style.SUCCESS(f'✓ {"Created" if created else "Updated"} user: {user.username}'))

        self.stdout.write('Creating buildings structure...')
        # Create root category
        coopmart_root, _ = Building.objects.get_or_create(
            code="COOPMART_ROOT",
            defaults={
                'organization': org,
                'parent': None,
                'name': "Siêu thị Coopmart",
                'building_type': "category",
                'status': "active"
            }
        )

        # Create zones
        zones_data = [
            {"name": "Khu Hồ Chí Minh", "region": "HCM", "code": "ZONE_HCM"},
            {"name": "Khu Vực Miền Tây", "region": "Miền Tây", "code": "ZONE_MIEN_TAY"},
            {"name": "Khu Vực Đông Nam Bộ", "region": "Đông Nam Bộ", "code": "ZONE_DONG_NAM_BO"},
            {"name": "Khu Vực Miền Trung", "region": "Miền Trung", "code": "ZONE_MIEN_TRUNG"},
            {"name": "Khu Vực Miền Bắc", "region": "Miền Bắc", "code": "ZONE_MIEN_BAC"},
        ]
        
        for zone_data in zones_data:
            Building.objects.get_or_create(
                code=zone_data['code'],
                defaults={
                    'organization': org,
                    'parent': coopmart_root,
                    'name': zone_data['name'],
                    'address': f"Khu vực {zone_data['name']}",
                    'region': zone_data['region'],
                    'building_type': "zone",
                    'status': "active"
                }
            )

        # Create "Công Trình khác"
        other_root, _ = Building.objects.get_or_create(
            code="OTHER_ROOT",
            defaults={
                'organization': org,
                'parent': None,
                'name': "Công Trình khác",
                'building_type': "category",
                'status': "active"
            }
        )

        Building.objects.get_or_create(
            code="OFFICE001",
            defaults={
                'organization': org,
                'parent': other_root,
                'name': "Văn phòng chính",
                'address': "100 Đường ABC, Q.XYZ",
                'region': "HCM",
                'building_type': "building",
                'status': "active"
            }
        )

        self.stdout.write(self.style.SUCCESS('✓ Data recreation completed!'))
