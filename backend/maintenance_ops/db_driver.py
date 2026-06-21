"""
Chọn driver MySQL: mysqlclient (production/Linux) hoặc PyMySQL (Windows dev).

PyMySQL có thể block vô hạn trên socket stale → treo Gunicorn worker.
mysqlclient (libmysqlclient C) xử lý timeout đúng cách.
"""
import os
import sys


def configure_mysql_driver():
    use_pymysql = os.getenv('USE_PYMYSQL', '').lower() in ('1', 'true', 'yes')
    if not use_pymysql and sys.platform == 'win32':
        use_pymysql = True

    if use_pymysql:
        import pymysql
        pymysql.version_info = (2, 2, 1, 'final', 0)
        pymysql.install_as_MySQLdb()
        try:
            import MySQLdb
            MySQLdb.__version__ = '2.2.1'
            MySQLdb.version_info = (2, 2, 1, 'final', 0)
        except ImportError:
            pass
        return 'pymysql'

    # Production Docker/Linux: mysqlclient (requirements.txt)
    try:
        import MySQLdb  # noqa: F401
        return 'mysqlclient'
    except ImportError:
        import pymysql
        pymysql.install_as_MySQLdb()
        return 'pymysql-fallback'
