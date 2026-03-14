"""
PyMySQL Configuration for Windows Compatibility
This allows Django to use PyMySQL instead of mysqlclient on Windows
"""

# Use PyMySQL instead of MySQLdb for Windows compatibility
try:
    import pymysql
    # Monkey patch version to satisfy Django 6.0 requirement (mysqlclient 2.2.1+)
    pymysql.version_info = (2, 2, 1, "final", 0)
    pymysql.install_as_MySQLdb()
    # After install_as_MySQLdb, patch the MySQLdb module's version
    import MySQLdb
    MySQLdb.__version__ = "2.2.1"
    MySQLdb.version_info = (2, 2, 1, "final", 0)
except ImportError:
    # If PyMySQL is not installed, use mysqlclient instead (Linux/Mac)
    pass

# Đăng ký AppConfig rõ ràng để tránh lỗi issubclass khi Django load INSTALLED_APPS
default_app_config = 'app.apps.MaintenanceOpsAppConfig'
