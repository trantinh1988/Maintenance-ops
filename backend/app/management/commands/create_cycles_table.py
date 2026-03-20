"""
Django management command to create maintenance_cycles table
Run: python manage.py create_cycles_table
"""
from django.core.management.base import BaseCommand
from django.db import connection


class Command(BaseCommand):
    help = 'Creates maintenance_cycles table if it does not exist'

    def handle(self, *args, **options):
        self.stdout.write('Creating maintenance_cycles table...')
        
        with connection.cursor() as cursor:
            try:
                # Check if table exists
                cursor.execute("""
                    SELECT COUNT(*) 
                    FROM information_schema.tables 
                    WHERE table_schema = DATABASE() 
                    AND table_name = 'maintenance_cycles'
                """)
                
                table_exists = cursor.fetchone()[0] > 0
                
                if table_exists:
                    self.stdout.write(
                        self.style.WARNING('Table maintenance_cycles already exists.')
                    )
                    # Check if data exists
                    cursor.execute("SELECT COUNT(*) FROM maintenance_cycles")
                    count = cursor.fetchone()[0]
                    if count == 0:
                        self.stdout.write('Inserting default cycles...')
                        self._insert_default_cycles(cursor)
                        self.stdout.write(
                            self.style.SUCCESS(f'Successfully inserted {count} default cycles.')
                        )
                    else:
                        self.stdout.write(
                            self.style.SUCCESS(f'Table already has {count} records.')
                        )
                else:
                    # Create table
                    self.stdout.write('Creating table...')
                    cursor.execute("""
                        CREATE TABLE `maintenance_cycles` (
                            `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
                            `ten_chu_ky` VARCHAR(255) NOT NULL,
                            `so_thang_moi_dot` INT NOT NULL,
                            `so_dot_trong_nam` INT NOT NULL,
                            `mo_ta_chi_tiet` TEXT NULL,
                            `trang_thai` VARCHAR(50) NOT NULL DEFAULT 'active',
                            `created_at` DATETIME(6) NOT NULL,
                            `updated_at` DATETIME(6) NOT NULL,
                            INDEX `app_mainten_so_than_idx` (`so_thang_moi_dot`),
                            INDEX `app_mainten_trang_t_idx` (`trang_thai`)
                        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                    """)
                    
                    self.stdout.write('Inserting default cycles...')
                    self._insert_default_cycles(cursor)
                    
                    self.stdout.write(
                        self.style.SUCCESS('Successfully created maintenance_cycles table with default data!')
                    )
                    
            except Exception as e:
                self.stdout.write(
                    self.style.ERROR(f'Error: {str(e)}')
                )
                raise

    def _insert_default_cycles(self, cursor):
        """Insert default maintenance cycles"""
        cursor.execute("""
            INSERT INTO `maintenance_cycles` 
            (`ten_chu_ky`, `so_thang_moi_dot`, `so_dot_trong_nam`, `mo_ta_chi_tiet`, `trang_thai`, `created_at`, `updated_at`) 
            VALUES
            ('Chu kỳ 3 tháng', 3, 4, 'Mỗi 3 tháng bảo trì 1 lần, 1 năm có 4 đợt, mỗi đợt cách nhau 3 tháng', 'active', NOW(), NOW()),
            ('Chu kỳ 4 tháng', 4, 3, 'Mỗi 4 tháng bảo trì 1 lần, 1 năm có 3 đợt, mỗi đợt cách nhau 4 tháng', 'active', NOW(), NOW()),
            ('Chu kỳ 6 tháng', 6, 2, 'Mỗi 6 tháng bảo trì 1 lần, 1 năm có 2 đợt, mỗi đợt cách nhau 6 tháng', 'active', NOW(), NOW())
        """)
