"""
Application Configuration
Centralized configuration values
"""
import os
from django.conf import settings


class AppConfig:
    """Application configuration constants"""
    
    # Default user passwords (should be changed in production)
    DEFAULT_ADMIN_PASSWORD = os.getenv('DEFAULT_ADMIN_PASSWORD', '')  # trống = khởi tạo ở trang Đăng nhập
    DEFAULT_MANAGER_PASSWORD = os.getenv('DEFAULT_MANAGER_PASSWORD', 'manager123')
    DEFAULT_TECHNICIAN_PASSWORD = os.getenv('DEFAULT_TECHNICIAN_PASSWORD', 'tech123')
    
    # API Configuration
    API_BASE_URL = os.getenv('API_BASE_URL', 'http://localhost:8000/api')
    FRONTEND_URL = os.getenv('FRONTEND_URL', 'http://localhost:3000')
    
    # Pagination
    DEFAULT_PAGE_SIZE = int(os.getenv('DEFAULT_PAGE_SIZE', '20'))
    MAX_PAGE_SIZE = int(os.getenv('MAX_PAGE_SIZE', '100'))
    
    # File Upload
    MAX_UPLOAD_SIZE = int(os.getenv('MAX_UPLOAD_SIZE', '10485760'))  # 10MB in bytes
    ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp']
    
    # Maintenance
    DEFAULT_MAINTENANCE_CYCLE_MONTHS = int(os.getenv('DEFAULT_MAINTENANCE_CYCLE_MONTHS', '3'))
    WARNING_DAYS_BEFORE_MAINTENANCE = int(os.getenv('WARNING_DAYS_BEFORE_MAINTENANCE', '7'))
    
    @classmethod
    def get_cors_allowed_origins(cls):
        """Get CORS allowed origins from settings or environment"""
        return getattr(
            settings,
            'CORS_ALLOWED_ORIGINS',
            [cls.FRONTEND_URL]
        )
