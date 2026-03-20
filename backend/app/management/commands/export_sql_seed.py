"""
Django management command to export all database data to SQL file for seed data
Usage:
  python manage.py export_sql_seed --output seed_data.sql
  python manage.py export_sql_seed --output seed_data.sql --include-structure
"""
import os
import subprocess
import tempfile
from django.core.management.base import BaseCommand
from django.conf import settings


class Command(BaseCommand):
    help = 'Export all database data to SQL file for seed data'

    def add_arguments(self, parser):
        parser.add_argument(
            '--output',
            type=str,
            default='seed_data.sql',
            help='Output SQL file path (default: seed_data.sql)'
        )
        parser.add_argument(
            '--include-structure',
            action='store_true',
            help='Include CREATE TABLE statements (default: data only)'
        )
        parser.add_argument(
            '--no-data',
            action='store_true',
            help='Export structure only, no data'
        )

    def handle(self, *args, **options):
        output_file = options['output']
        include_structure = options['include_structure']
        no_data = options['no_data']

        self.stdout.write(f'Exporting database to: {output_file}')

        db_config = settings.DATABASES['default']
        db_engine = db_config['ENGINE']

        if db_engine == 'django.db.backends.mysql':
            self.export_mysql(db_config, output_file, include_structure, no_data)
        elif db_engine == 'django.db.backends.sqlite3':
            self.export_sqlite(db_config, output_file, include_structure, no_data)
        else:
            self.stdout.write(
                self.style.ERROR(f'Unsupported database engine: {db_engine}')
            )

    def export_mysql(self, db_config, output_file, include_structure, no_data):
        """Export MySQL database to SQL file"""
        db_name = db_config['NAME']
        db_user = db_config['USER']
        db_password = db_config['PASSWORD']
        db_host = db_config.get('HOST', 'localhost')
        db_port = db_config.get('PORT', '3306')

        # Build mysqldump command
        mysqldump_cmd = [
            'mysqldump',
            f'--host={db_host}',
            f'--port={db_port}',
            f'--user={db_user}',
            f'--password={db_password}',
            '--single-transaction',
            '--routines',
            '--triggers',
            '--events',
            '--default-character-set=utf8mb4',
        ]

        if include_structure:
            mysqldump_cmd.append('--add-drop-table')
        else:
            mysqldump_cmd.append('--no-create-info')

        if no_data:
            mysqldump_cmd.append('--no-data')
        else:
            mysqldump_cmd.extend([
                '--complete-insert',
                '--extended-insert',
            ])

        mysqldump_cmd.append(db_name)

        try:
            # Check if running in Docker
            is_docker = os.path.exists('/.dockerenv')
            
            # Check if mysqldump is available locally
            try:
                subprocess.run(['mysqldump', '--version'], 
                             capture_output=True, check=True)
                mysqldump_available = True
            except (FileNotFoundError, subprocess.CalledProcessError):
                mysqldump_available = False
            
            # If running in Docker backend container or mysqldump not available, use MySQL container
            if is_docker or not mysqldump_available:
                # Try to use MySQL container via docker exec
                container_name = 'maintenance_ops_mysql'
                
                # Check if we can access docker (from host) or if we're in backend container
                if is_docker:
                    # Running in backend container - need to write to mounted volume
                    # Output file should be in /app (mounted volume)
                    if not output_file.startswith('/'):
                        output_file = f'/app/{output_file}'
                    
                    self.stdout.write('Running in backend container, using MySQL container for mysqldump...')
                    self.stdout.write(f'Output will be saved to: {output_file}')
                    
                    # Build command to exec into MySQL container
                    # Since we're in backend container, we need to use host's docker
                    # But backend container doesn't have docker socket mounted
                    # So we'll try to connect directly to MySQL from backend container
                    # But backend container doesn't have mysqldump...
                    # Best solution: write to mounted volume and let host handle it
                    # OR: use Python to connect and dump data
                    
                    # Alternative: Use pymysql to dump data
                    self.stdout.write(self.style.WARNING(
                        'mysqldump not available in backend container. '
                        'Please run export from host machine or use MySQL container directly.'
                    ))
                    self.stdout.write('Suggested command:')
                    self.stdout.write(f'  docker exec maintenance_ops_mysql mysqldump -u root -proot123 --single-transaction maintenance_ops > {os.path.basename(output_file)}')
                    return
                else:
                    # Running on host - use docker exec to MySQL container
                    self.stdout.write('mysqldump not found locally, using MySQL container...')
                    
                    # Check if container exists
                    check_cmd = ['docker', 'ps', '-a', '--filter', f'name={container_name}', '--format', '{{.Names}}']
                    check_result = subprocess.run(check_cmd, capture_output=True, text=True)
                    
                    if container_name not in check_result.stdout:
                        self.stdout.write(
                            self.style.ERROR(f'MySQL container "{container_name}" not found')
                        )
                        self.stdout.write('Please ensure MySQL container is running or install mysqldump')
                        return
                    
                    # Export via Docker exec - connect to localhost from container
                    # Remove host/port from command since we're execing into MySQL container
                    docker_mysqldump_cmd = [
                        'docker', 'exec', container_name,
                        'mysqldump',
                        '-u', db_user,
                        f'-p{db_password}',
                        '--single-transaction',
                        '--routines',
                        '--triggers',
                        '--events',
                        '--default-character-set=utf8mb4',
                    ]
                    
                    if include_structure:
                        docker_mysqldump_cmd.append('--add-drop-table')
                    else:
                        docker_mysqldump_cmd.append('--no-create-info')
                    
                    if no_data:
                        docker_mysqldump_cmd.append('--no-data')
                    else:
                        docker_mysqldump_cmd.extend([
                            '--complete-insert',
                            '--extended-insert',
                        ])
                    
                    docker_mysqldump_cmd.append(db_name)
                    
                    with open(output_file, 'w', encoding='utf-8') as sql_file:
                        result = subprocess.run(
                            docker_mysqldump_cmd,
                            stdout=sql_file,
                            stderr=subprocess.PIPE,
                            text=True
                        )
            else:
                # Running on host machine with mysqldump available
                # Try direct mysqldump
                with open(output_file, 'w', encoding='utf-8') as sql_file:
                    result = subprocess.run(
                        mysqldump_cmd,
                        stdout=sql_file,
                        stderr=subprocess.PIPE,
                        text=True,
                        env={**os.environ, 'MYSQL_PWD': db_password}
                    )

            if result.returncode == 0:
                file_size = os.path.getsize(output_file)
                self.stdout.write(
                    self.style.SUCCESS(
                        f'✓ Successfully exported to {output_file} ({file_size:,} bytes)'
                    )
                )
            else:
                self.stdout.write(
                    self.style.ERROR(f'Export failed: {result.stderr}')
                )
        except Exception as e:
            self.stdout.write(
                self.style.ERROR(f'Error exporting MySQL: {str(e)}')
            )

    def export_sqlite(self, db_config, output_file, include_structure, no_data):
        """Export SQLite database to SQL file"""
        db_path = db_config['NAME']
        
        if not os.path.exists(db_path):
            self.stdout.write(
                self.style.ERROR(f'SQLite database not found: {db_path}')
            )
            return

        try:
            import sqlite3
            
            conn = sqlite3.connect(db_path)
            conn.row_factory = sqlite3.Row
            
            with open(output_file, 'w', encoding='utf-8') as sql_file:
                # Write header
                sql_file.write('-- SQLite Database Export\n')
                sql_file.write(f'-- Generated from: {db_path}\n\n')
                sql_file.write('BEGIN TRANSACTION;\n\n')
                
                if include_structure or not no_data:
                    # Export schema
                    cursor = conn.cursor()
                    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
                    tables = [row[0] for row in cursor.fetchall()]
                    
                    for table in tables:
                        if include_structure:
                            cursor.execute(f"SELECT sql FROM sqlite_master WHERE type='table' AND name='{table}'")
                            create_sql = cursor.fetchone()[0]
                            sql_file.write(f'-- Table: {table}\n')
                            sql_file.write(f'{create_sql};\n\n')
                        
                        if not no_data:
                            # Export data
                            cursor.execute(f"SELECT * FROM {table}")
                            rows = cursor.fetchall()
                            
                            if rows:
                                columns = [description[0] for description in cursor.description]
                                sql_file.write(f'-- Data for table: {table}\n')
                                
                                for row in rows:
                                    values = []
                                    for value in row:
                                        if value is None:
                                            values.append('NULL')
                                        elif isinstance(value, str):
                                            # Escape single quotes
                                            escaped = value.replace("'", "''")
                                            values.append(f"'{escaped}'")
                                        elif isinstance(value, bytes):
                                            # Convert bytes to hex string
                                            values.append(f"X'{value.hex()}'")
                                        else:
                                            values.append(str(value))
                                    
                                    columns_str = ', '.join(columns)
                                    values_str = ', '.join(values)
                                    sql_file.write(f"INSERT INTO {table} ({columns_str}) VALUES ({values_str});\n")
                                
                                sql_file.write('\n')
                
                sql_file.write('COMMIT;\n')
            
            conn.close()
            
            file_size = os.path.getsize(output_file)
            self.stdout.write(
                self.style.SUCCESS(
                    f'✓ Successfully exported SQLite to {output_file} ({file_size:,} bytes)'
                )
            )
        except Exception as e:
            self.stdout.write(
                self.style.ERROR(f'Error exporting SQLite: {str(e)}')
            )
