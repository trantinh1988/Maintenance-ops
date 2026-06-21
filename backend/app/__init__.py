"""
PyMySQL on Windows only — production Docker uses mysqlclient via maintenance_ops.db_driver.
"""
try:
    import pymysql
    pymysql.version_info = (2, 2, 1, "final", 0)
except ImportError:
    pass

default_app_config = 'app.apps.MaintenanceOpsAppConfig'
