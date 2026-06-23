"""
Đảm bảo tài khoản quản trị mặc định luôn tồn tại sau mỗi lần deploy.
Username: admin | Password: Admin123 (hoặc DEFAULT_ADMIN_PASSWORD)
"""
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model

from app.constants import UserRole, Status
from app.config import AppConfig

User = get_user_model()

DEFAULT_USERNAME = 'admin'
DEFAULT_EMAIL = 'admin@example.com'
DEFAULT_FULL_NAME = 'Administrator'


class Command(BaseCommand):
    help = 'Ensure default admin user exists with known credentials (idempotent)'

    def handle(self, *args, **options):
        password = AppConfig.DEFAULT_ADMIN_PASSWORD
        user, created = User.objects.get_or_create(
            username=DEFAULT_USERNAME,
            defaults={
                'email': DEFAULT_EMAIL,
                'full_name': DEFAULT_FULL_NAME,
                'role': UserRole.ADMIN,
                'status': Status.ACTIVE,
            },
        )

        user.email = DEFAULT_EMAIL
        user.full_name = DEFAULT_FULL_NAME
        user.role = UserRole.ADMIN
        user.status = Status.ACTIVE
        user.set_password(password)
        user.save()

        if created:
            self.stdout.write(
                self.style.SUCCESS(
                    f'Created default admin user "{DEFAULT_USERNAME}" (password from DEFAULT_ADMIN_PASSWORD)'
                )
            )
        else:
            self.stdout.write(
                self.style.SUCCESS(
                    f'Updated default admin user "{DEFAULT_USERNAME}" credentials'
                )
            )
