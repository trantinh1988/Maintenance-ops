# PowerShell script để chạy migration với SQLite
$env:DJANGO_SETTINGS_MODULE="maintenance_ops.settings_portable"
python manage.py makemigrations
python manage.py migrate
