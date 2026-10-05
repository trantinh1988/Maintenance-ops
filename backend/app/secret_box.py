"""Mã hóa mật khẩu cấu hình thiết bị. Khóa lấy từ SECRET_KEY của máy chủ."""
import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


def _fernet():
    digest = hashlib.sha256(str(settings.SECRET_KEY).encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(value):
    text = str(value or '')
    if text == '':
        return ''
    return _fernet().encrypt(text.encode('utf-8')).decode('ascii')


def decrypt_secret(value):
    token = str(value or '').strip()
    if not token:
        return ''
    try:
        return _fernet().decrypt(token.encode('ascii')).decode('utf-8')
    except (InvalidToken, ValueError, TypeError):
        return ''
