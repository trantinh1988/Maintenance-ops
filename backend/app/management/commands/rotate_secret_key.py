"""Mã hóa lại dữ liệu secret_box khi đổi SECRET_KEY.

secret_box lấy khóa từ SECRET_KEY: đổi khóa mà không chạy lệnh này thì mật khẩu Tài khoản thiết bị, token bot
Telegram, Gemini API key, khóa Google Drive đều không giải mã được nữa.

Cách dùng (container đã chạy với SECRET_KEY MỚI, khóa cũ truyền qua biến môi trường):
    OLD_SECRET_KEY='<khóa cũ>' python manage.py rotate_secret_key          # chạy thử, không ghi
    OLD_SECRET_KEY='<khóa cũ>' python manage.py rotate_secret_key --apply  # ghi (một transaction)
"""
import base64
import hashlib
import os

from cryptography.fernet import Fernet, InvalidToken
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from app.models import BackupDriveSettings, GeminiSettings, SystemDeviceConfig, TelegramSettings, ZaloSettings
from app.secret_box import decrypt_secret, encrypt_secret

FIELDS = [
    (SystemDeviceConfig, 'password_encrypted', 'Tài khoản thiết bị'),
    (TelegramSettings, 'bot_token', 'Token bot Telegram'),
    (ZaloSettings, 'bot_token', 'Token bot Zalo'),
    (GeminiSettings, 'api_key', 'Gemini API key'),
    (BackupDriveSettings, 'credentials', 'Khóa Google Drive'),
]


def _old_fernet(key):
    digest = hashlib.sha256(str(key).encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


class Command(BaseCommand):
    help = 'Mã hóa lại mật khẩu / token đã lưu từ SECRET_KEY cũ (OLD_SECRET_KEY) sang SECRET_KEY hiện tại'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi vào DB (mặc định chỉ chạy thử)')

    def handle(self, *args, **options):
        old_key = os.environ.get('OLD_SECRET_KEY', '')
        if not old_key:
            raise CommandError('Thiếu biến môi trường OLD_SECRET_KEY (SECRET_KEY trước khi đổi).')
        old = _old_fernet(old_key)
        counts = {'rotated': 0, 'already_new': 0, 'unreadable': 0}
        with transaction.atomic():
            for model, field, label in FIELDS:
                if model._meta.db_table not in connection.introspection.table_names():
                    continue
                for row in model.objects.exclude(**{field: ''}).only('pk', field):
                    value = (getattr(row, field) or '').strip()
                    try:
                        plain = old.decrypt(value.encode('ascii')).decode('utf-8')
                    except (InvalidToken, ValueError, TypeError):
                        plain = None
                    if plain is None:
                        if decrypt_secret(value):
                            counts['already_new'] += 1
                        else:
                            counts['unreadable'] += 1
                            self.stdout.write(f'  ! {label} #{row.pk}: không giải mã được bằng khóa cũ lẫn khóa mới — giữ nguyên')
                        continue
                    counts['rotated'] += 1
                    if options['apply']:
                        model.objects.filter(pk=row.pk).update(**{field: encrypt_secret(plain)})
            if not options['apply']:
                transaction.set_rollback(True)
        mode = 'Đã ghi' if options['apply'] else 'Chạy thử (chưa ghi, thêm --apply để ghi)'
        self.stdout.write(
            f"{mode}: mã hóa lại {counts['rotated']} · đã dùng khóa mới {counts['already_new']} · "
            f"không đọc được {counts['unreadable']}"
        )
