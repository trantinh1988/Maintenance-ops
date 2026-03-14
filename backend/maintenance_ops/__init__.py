# Cài đặt PyMySQL để dùng với Django
try:
    import pymysql
    pymysql.install_as_MySQLdb()
except ImportError:
    pass
