"""
Django settings for maintenance_ops project.
"""
import os
from pathlib import Path
from datetime import timedelta

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent

try:
    from dotenv import load_dotenv
    load_dotenv(BASE_DIR / '.env')
except ImportError:
    pass

from .db_driver import configure_mysql_driver

DB_DRIVER = configure_mysql_driver()

# SECURITY WARNING: keep the secret key used in production secret!
_DEFAULT_SECRET_KEYS = {
    '',
    'your-secret-key-change-in-production',
    'change-me-to-a-long-random-string',
}
SECRET_KEY = os.getenv('SECRET_KEY', 'your-secret-key-change-in-production')

# SECURITY WARNING: don't run with debug turned on in production!
# Đặt DJANGO_DEBUG=true trong .env local nếu cần debug. Mặc định False (production)
DEBUG = os.getenv('DJANGO_DEBUG', 'False').lower() == 'true'

if not DEBUG and SECRET_KEY in _DEFAULT_SECRET_KEYS:
    # Key mặc định công khai trong repo → ai cũng ký được JWT admin. Bắt buộc đặt SECRET_KEY trong .env.
    import warnings
    warnings.warn(
        'SECRET_KEY đang dùng giá trị mặc định. Đặt SECRET_KEY ngẫu nhiên trong .env trước khi chạy production.',
        RuntimeWarning,
        stacklevel=1,
    )

# Allow domain nội bộ và localhost. Production: ALLOWED_HOSTS=host1,host2 trong .env
_allowed_hosts = os.getenv('ALLOWED_HOSTS', '*')
ALLOWED_HOSTS = [host.strip() for host in _allowed_hosts.split(',') if host.strip()]

# Application definition
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'rest_framework_simplejwt',
    # Thu hồi refresh token (đăng xuất, token đã xoay vòng) — services/auth_sessions.py
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
    'django_filters',
    'app',
]

MIDDLEWARE = [
    'django.middleware.gzip.GZipMiddleware',  # Nén tất cả API response (577KB → ~80KB)
    'django.middleware.security.SecurityMiddleware',
    # Phải đặt sớm — đóng stale DB socket trước mọi view (gthread + pymysql)
    'app.middleware.db_connection.DatabaseConnectionMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',  # Serve static files nhanh từ gunicorn
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'app.middleware.current_user.CurrentUserMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

WHITENOISE_COMPRESSION_QUALITY = 80  # Nén static files (CSS/JS) khi collectstatic

ROOT_URLCONF = 'maintenance_ops.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'maintenance_ops.wsgi.application'

# Database Configuration
# ============================================
# Mặc định dùng MySQL
# Có thể dùng SQLite bằng cách set biến môi trường USE_SQLITE=true
# ============================================

USE_SQLITE_FOR_TESTING = os.getenv('USE_SQLITE', 'False').lower() == 'true'  # Mặc định dùng MySQL, chỉ dùng SQLite khi set USE_SQLITE=true

if USE_SQLITE_FOR_TESTING:
    # SQLite (Testing)
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }
else:
    # MySQL (Production/Development)
    # Ứng dụng dùng user hạn chế (GRANT trên MYSQL_DATABASE), không dùng root.
    # MYSQL_ROOT_PASSWORD chỉ còn để tương thích file .env cũ — không phải mật khẩu mặc định.
    MYSQL_HOST = os.getenv('MYSQL_HOST', 'localhost')
    MYSQL_PORT = os.getenv('MYSQL_PORT', '3306')
    MYSQL_DATABASE = os.getenv('MYSQL_DATABASE', 'maintenance_ops')
    MYSQL_USER = os.getenv('MYSQL_USER', 'maintenance_user')
    MYSQL_PASSWORD = os.getenv('MYSQL_PASSWORD')
    if MYSQL_PASSWORD is None:
        MYSQL_PASSWORD = os.getenv('MYSQL_ROOT_PASSWORD', '')

    if MYSQL_USER == 'root':
        import warnings
        warnings.warn(
            'MYSQL_USER=root. Production phải dùng user chỉ có quyền trên database '
            f'{MYSQL_DATABASE} (xem docker/mysql/init/01-restrict-app-user.sh).',
            RuntimeWarning,
            stacklevel=1,
        )

    DATABASES = {
        'default': {
            'ENGINE': 'maintenance_ops.db_backends.mysql_retry',
            'NAME': MYSQL_DATABASE,
            'USER': MYSQL_USER,
            'PASSWORD': MYSQL_PASSWORD,
            'HOST': MYSQL_HOST,
            'PORT': MYSQL_PORT,
            'OPTIONS': {
                'charset': 'utf8mb4',
                'init_command': "SET sql_mode='STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'",
                'use_unicode': True,
                # Timeouts để tránh request bị treo quá lâu khi DB chậm/mất kết nối
                'connect_timeout': int(os.getenv('MYSQL_CONNECT_TIMEOUT', '10')),
                'read_timeout': int(os.getenv('MYSQL_READ_TIMEOUT', '120')),
                'write_timeout': int(os.getenv('MYSQL_WRITE_TIMEOUT', '120')),
            },
            # CONN_MAX_AGE=0: mỗi request dùng connection mới, đóng ngay sau khi xong.
            # Tắt persistent connections để tránh stale-connection hang khi MySQL restart/blip.
            # pymysql.ping() (dùng bởi CONN_HEALTH_CHECKS) có thể block vô hạn trên broken socket
            # → toàn bộ Gunicorn workers bị treo → 504 toàn hệ thống.
            'CONN_MAX_AGE': 0,
            'CONN_HEALTH_CHECKS': False,
        }
    }

# Kết nối CHỈ ĐỌC cho Trợ lý tra cứu (app/services/assistant/readonly.py).
# Production: user MySQL chỉ có quyền SELECT (MYSQL_RO_USER / MYSQL_RO_PASSWORD,
# xem docker/mysql/init/02-assistant-readonly-user.sh). Chưa khai báo thì dùng user của app
# nhưng phiên vẫn ở chế độ transaction_read_only — MySQL từ chối mọi lệnh ghi.
# Chạy test: mirror của default (không tạo DB test riêng). Router chỉ đổi kết nối khi trợ lý đang chạy.
_readonly_db = dict(DATABASES['default'])
_readonly_db['OPTIONS'] = dict(_readonly_db.get('OPTIONS') or {})
if not USE_SQLITE_FOR_TESTING:
    _ro_user = os.getenv('MYSQL_RO_USER', '').strip()
    if _ro_user:
        _readonly_db['USER'] = _ro_user
        _readonly_db['PASSWORD'] = os.getenv('MYSQL_RO_PASSWORD', '')
    _readonly_db['OPTIONS']['init_command'] = (
        "SET sql_mode='STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION', "
        "SESSION transaction_read_only=1"
    )
    _readonly_db['OPTIONS']['read_timeout'] = int(os.getenv('ASSISTANT_DB_READ_TIMEOUT', '30'))
_readonly_db['TEST'] = {'MIRROR': 'default'}
DATABASES['readonly'] = _readonly_db
DATABASE_ROUTERS = ['app.services.assistant.readonly.AssistantReadOnlyRouter']

# Cache (optional)
# - Nếu set REDIS_URL => dùng Redis cache backend
# - Không set => dùng LocMemCache (không đổi logic, chỉ không có cache chia sẻ giữa processes)
REDIS_URL = os.getenv('REDIS_URL', '').strip()
if REDIS_URL:
    CACHES = {
        'default': {
            'BACKEND': 'django_redis.cache.RedisCache',
            'LOCATION': REDIS_URL,
            'OPTIONS': {
                'CLIENT_CLASS': 'django_redis.client.DefaultClient',
                'SOCKET_CONNECT_TIMEOUT': int(os.getenv('REDIS_CONNECT_TIMEOUT', '5')),
                'SOCKET_TIMEOUT': int(os.getenv('REDIS_SOCKET_TIMEOUT', '5')),
                # Không để lỗi Redis làm sập API (fallback cache-miss behavior)
                'IGNORE_EXCEPTIONS': True,
            },
            'KEY_PREFIX': os.getenv('CACHE_KEY_PREFIX', 'maintenance_ops'),
            'TIMEOUT': int(os.getenv('CACHE_DEFAULT_TTL', '60')),
        }
    }
else:
    CACHES = {
        'default': {
            'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
            'LOCATION': 'maintenance-ops-locmem',
            'TIMEOUT': int(os.getenv('CACHE_DEFAULT_TTL', '60')),
        }
    }

# Password validation
AUTHENTICATION_BACKENDS = [
    'django.contrib.auth.backends.ModelBackend',
    # Mật khẩu tạm của «Quên mật khẩu» (chỉ thử khi mật khẩu thường sai)
    'app.authentication.TempPasswordBackend',
]

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

# Internationalization
LANGUAGE_CODE = 'vi'
TIME_ZONE = 'Asia/Ho_Chi_Minh'
USE_I18N = True
USE_TZ = True

# Static files (CSS, JavaScript, Images)
STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Media files (Uploaded files)
MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Chrome chặn tải blob: trên HTTP. File Excel được gửi tạm lên API rồi tải bằng URL thật.
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024

# Default primary key field type
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# Custom User Model
AUTH_USER_MODEL = 'app.User'

# REST Framework
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        # JWT + chặn API khi phải đổi mật khẩu (claim pwd_change)
        'app.authentication.AppJWTAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': (
        'rest_framework.permissions.IsAuthenticated',
    ),
    # Dùng class tùy chỉnh để bắt buộc giới hạn max_page_size toàn cục.
    # ViewSet nào cần page_size lớn hơn phải khai báo pagination_class riêng.
    'DEFAULT_PAGINATION_CLASS': 'app.pagination.StandardResultsPagination',
    'PAGE_SIZE': 20,
    'DEFAULT_FILTER_BACKENDS': (
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ),
    'EXCEPTION_HANDLER': 'app.api_exceptions.api_exception_handler',
    # Số proxy tin cậy trước gunicorn: throttle lấy IP thứ NUM_PROXIES tính từ cuối X-Forwarded-For, thay vì cả
    # chuỗi (khách tự thêm X-Forwarded-For giả là có khóa throttle mới — 2026-11-28). Production: proxy HTTPS host
    # + nginx Docker = 2 (docker-compose.yml). Trống = như cũ (chạy Django trực tiếp khi dev).
    'NUM_PROXIES': int(os.getenv('NUM_PROXIES')) if (os.getenv('NUM_PROXIES') or '').strip().isdigit() else None,
    # Throttling: giới hạn tần suất gọi API để tránh spam
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.UserRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        # 5000/hour: đủ cho UI nặng (Reports/Assignments + nhiều tab), vẫn chặn spam.
        # Không thay thế giới hạn concurrent phía frontend (MAX_CONCURRENT_REQUESTS=4).
        'user': '5000/hour',
        # Giới hạn riêng cho backup endpoint: tối đa 20 request/phút/user
        # Tránh trường hợp spam list backup gây quá tải DB
        'backup': '20/minute',
        # Đăng nhập: chặn dò mật khẩu theo IP (ScopedRateThrottle trên /api/auth/login/)
        'login': os.getenv('LOGIN_THROTTLE_RATE', '20/minute'),
        # Quên mật khẩu: theo IP (giới hạn theo số điện thoại nằm trong services/password_reset.py)
        'password_reset': os.getenv('PASSWORD_RESET_THROTTLE_RATE', '5/hour'),
        # Khởi tạo quản trị lần đầu: chặn dò mã khởi tạo theo IP
        'first_setup': os.getenv('FIRST_SETUP_THROTTLE_RATE', '10/hour'),
        # Trợ lý tra cứu: mỗi câu tốn 2–4 request Gemini (Flash-Lite miễn phí 15 / phút cho cả công ty)
        'assistant': os.getenv('ASSISTANT_THROTTLE_RATE', '6/minute'),
        # Thiệp mời công khai (thiepmoi.…): xem theo IP, xác nhận tham dự chặt hơn
        'invite_view': os.getenv('INVITE_VIEW_THROTTLE_RATE', '120/minute'),
        'invite_rsvp': os.getenv('INVITE_RSVP_THROTTLE_RATE', '30/hour'),
    },
}

# Session Settings
# Phiên sẽ hết hạn ngay khi đóng trình duyệt (không lưu cookie session lâu dài).
# Áp dụng cho Django admin session (nếu dùng) - không ảnh hưởng JWT token.
SESSION_EXPIRE_AT_BROWSER_CLOSE = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = not DEBUG  # True trên production (HTTPS), False trên dev (HTTP)

# Chạy sau proxy HTTPS (proxy ngoài VPS → nginx → gunicorn): request.is_secure() / build_absolute_uri
# theo header X-Forwarded-Proto do nginx chuyền vào (nginx/default.conf, map $mo_forwarded_proto).
# Thiếu dòng này thì link file / ảnh ra http:// trong trang https → trình duyệt báo «Not secure».
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

# JWT Settings
# ACCESS_TOKEN: 8h - đủ cho một ca làm việc, nếu token bị lộ vẫn hết hạn nhanh.
# REFRESH_TOKEN: 1 ngày - frontend dùng sessionStorage nên token mất khi đóng browser anyway.
# Thời hạn phiên (Duy trì đăng nhập 30 / 90 ngày, admin 7 ngày, không tích 8 / 24 giờ) đặt trong
# app/services/auth_sessions.py; REFRESH_TOKEN_LIFETIME ở đây chỉ là mặc định của thư viện.
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=int(os.getenv('JWT_ACCESS_MINUTES', '60'))),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=1),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    # Token mang hash mật khẩu: đổi / cấp lại mật khẩu = mọi phiên cũ hết hiệu lực.
    'CHECK_REVOKE_TOKEN': True,
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': SECRET_KEY,
    'AUTH_HEADER_TYPES': ('Bearer',),
}

# CORS Settings
CORS_ALLOW_CREDENTIALS = True
# Production: CORS_ALLOWED_ORIGINS=https://app.example.com,... — để trống = cho mọi origin (tương thích cũ).
CORS_ALLOWED_ORIGINS = [
    origin.strip() for origin in os.getenv('CORS_ALLOWED_ORIGINS', '').split(',') if origin.strip()
]
CORS_ALLOW_ALL_ORIGINS = not CORS_ALLOWED_ORIGINS
CORS_ALLOW_METHODS = [
    'DELETE',
    'GET',
    'OPTIONS',
    'PATCH',
    'POST',
    'PUT',
]
CORS_ALLOW_HEADERS = [
    'accept',
    'accept-encoding',
    'authorization',
    'content-type',
    'dnt',
    'origin',
    'user-agent',
    'x-csrftoken',
    'x-requested-with',
    'x-staffing-reason',  # nguyên nhân rút người khỏi lưới phân công
]

# Logging Configuration
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {process:d} {thread:d} {message}',
            'style': '{',
        },
        'simple': {
            'format': '{levelname} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'file': {
            'level': 'INFO',
            'class': 'logging.FileHandler',
            'filename': BASE_DIR / 'logs' / 'django.log',
            'formatter': 'verbose',
        },
        'console': {
            'level': 'DEBUG' if DEBUG else 'INFO',
            'class': 'logging.StreamHandler',
            'formatter': 'simple',
        },
    },
    'root': {
        'handlers': ['console', 'file'],
        'level': 'INFO',
    },
    'loggers': {
        'django': {
            'handlers': ['console', 'file'],
            'level': 'INFO',
            'propagate': False,
        },
        'app': {
            'handlers': ['console', 'file'],
            'level': 'DEBUG' if DEBUG else 'INFO',
            'propagate': False,
        },
    },
}

# Create logs directory if it doesn't exist
LOGS_DIR = BASE_DIR / 'logs'
LOGS_DIR.mkdir(exist_ok=True)

# --- PM Module (Project Management) ---
PM_RECALC_SYNC_MAX_TASKS = int(os.getenv('PM_RECALC_SYNC_MAX_TASKS', '500'))
# none | celery — async queue not wired yet; architecture-ready
PM_RECALC_ASYNC_BACKEND = os.getenv('PM_RECALC_ASYNC_BACKEND', 'none')
# --- Thiệp mời: địa chỉ tên miền thiệp công khai (link + QR khách mời) ---
INVITE_PUBLIC_BASE_URL = os.getenv('INVITE_PUBLIC_BASE_URL', 'https://thiepmoi.giabaosecurity.vn')
