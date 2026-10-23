"""Đẩy bản backup lên Google Drive (Shared Drive của Google Workspace) bằng service account.

Không dùng thư viện Google: ký JWT bằng `cryptography` (đã có trong requirements) và gọi
Drive REST v3 qua urllib, giống cách telegram_service gọi Bot API.

Luồng:
1. Admin dán khóa JSON của service account + ID thư mục trong Shared Drive → `check_connection`.
2. Worker backup-cron chạy `sync_backups_to_drive` mỗi phút → `sync()` đẩy bản mới,
   thử lại tối đa MAX_ATTEMPTS lần (cách nhau RETRY_AFTER), rồi dọn bớt bản cũ trên Drive.
3. Khôi phục: liệt kê bản trên Drive → `download_to_server` tải về media/backups,
   sau đó dùng chức năng Khôi phục sẵn có của trang Backup.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from app.models import Backup, BackupDriveSettings
from app.secret_box import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

TOKEN_URL = 'https://oauth2.googleapis.com/token'
API_URL = 'https://www.googleapis.com/drive/v3'
UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
SCOPE = 'https://www.googleapis.com/auth/drive'
FOLDER_MIME = 'application/vnd.google-apps.folder'
# Đánh dấu file do ứng dụng tạo để chỉ dọn đúng file của mình trong thư mục.
APP_PROPERTY = 'maintenance_ops_backup'
CHUNK_SIZE = 8 * 1024 * 1024  # bội số của 256 KB theo yêu cầu upload resumable
MAX_ATTEMPTS = 3
RETRY_AFTER = timedelta(minutes=30)
SAFE_NAME = re.compile(r'^backup_[\w.-]+\.zip$')


class DriveError(RuntimeError):
    """Lỗi gọi Google Drive, message đã dịch sang tiếng Việt khi có thể."""


# --------------------------------------------------------------------- cài đặt

def get_settings():
    row, _created = BackupDriveSettings.objects.get_or_create(pk=1)
    return row


def parse_credentials(text):
    """Kiểm tra nội dung file khóa JSON của service account."""
    try:
        data = json.loads(text)
    except (TypeError, ValueError) as exc:
        raise ValueError('File khóa không phải JSON hợp lệ') from exc
    if not isinstance(data, dict) or data.get('type') != 'service_account':
        raise ValueError('Cần file khóa JSON của service account (type = service_account)')
    for key in ('client_email', 'private_key'):
        if not str(data.get(key) or '').strip():
            raise ValueError(f'File khóa thiếu trường {key}')
    return data


def credentials(row):
    raw = decrypt_secret(row.credentials)
    if not raw:
        return None
    try:
        return parse_credentials(raw)
    except ValueError:
        return None


def is_configured(row):
    return bool(row.folder_id and credentials(row))


def settings_payload(row):
    last = Backup.objects.filter(drive_status=Backup.DRIVE_UPLOADED).order_by('-drive_uploaded_at').first()
    pending = Backup.objects.filter(status='completed', drive_status__in=['', Backup.DRIVE_PENDING]).count()
    failed = Backup.objects.filter(status='completed', drive_status=Backup.DRIVE_FAILED).count()
    return {
        'is_active': row.is_active,
        'credentials_set': bool(credentials(row)),
        'service_account_email': row.service_account_email,
        'folder_id': row.folder_id,
        'folder_name': row.folder_name,
        'drive_id': row.drive_id,
        'keep_count': row.keep_count,
        'last_check_at': row.last_check_at.isoformat() if row.last_check_at else None,
        'last_check_ok': row.last_check_ok,
        'last_error': row.last_error,
        'last_uploaded_at': last.drive_uploaded_at.isoformat() if last and last.drive_uploaded_at else None,
        'pending_count': pending,
        'failed_count': failed,
    }


def apply_settings(row, data):
    """Lưu cài đặt. Đổi khóa hoặc thư mục thì kiểm tra lại kết nối trước khi cho bật."""
    changed_target = False
    text = data.get('credentials_json')
    if text is not None and str(text).strip():
        parsed = parse_credentials(str(text))
        row.credentials = encrypt_secret(json.dumps(parsed))
        row.service_account_email = parsed['client_email'][:255]
        changed_target = True
    if 'folder_id' in data:
        folder_id = _clean_folder_id(data.get('folder_id'))
        if folder_id != row.folder_id:
            row.folder_id = folder_id
            row.folder_name = ''
            row.drive_id = ''
            changed_target = True
    if 'keep_count' in data and data['keep_count'] not in (None, ''):
        keep = int(data['keep_count'])
        if not 3 <= keep <= 365:
            raise ValueError('Số bản giữ trên Drive phải từ 3 đến 365')
        row.keep_count = keep
    if changed_target:
        row.last_check_ok = False
        row.last_check_at = None
        _reset_token_cache()
    if 'is_active' in data:
        row.is_active = bool(data['is_active'])
    row.save()
    if row.is_active and (changed_target or not row.last_check_ok):
        check_connection(row)
    return row


def _clean_folder_id(value):
    """Nhận ID hoặc cả đường dẫn https://drive.google.com/drive/folders/<id>."""
    text = str(value or '').strip()
    match = re.search(r'/folders/([A-Za-z0-9_-]+)', text)
    if match:
        text = match.group(1)
    text = text.split('?')[0].strip()
    if text and not re.fullmatch(r'[A-Za-z0-9_-]{10,128}', text):
        raise ValueError('ID thư mục không hợp lệ')
    return text


# ------------------------------------------------------------------ xác thực

_token_lock = threading.Lock()
_token_cache = {'email': '', 'token': '', 'expires': 0.0}


def _reset_token_cache():
    with _token_lock:
        _token_cache.update(email='', token='', expires=0.0)


def _b64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode('ascii')


def _signed_assertion(creds):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding

    now = int(time.time())
    header = {'alg': 'RS256', 'typ': 'JWT'}
    claims = {
        'iss': creds['client_email'],
        'scope': SCOPE,
        'aud': creds.get('token_uri') or TOKEN_URL,
        'iat': now,
        'exp': now + 3600,
    }
    signing_input = (
        _b64url(json.dumps(header, separators=(',', ':')).encode())
        + '.'
        + _b64url(json.dumps(claims, separators=(',', ':')).encode())
    )
    try:
        key = serialization.load_pem_private_key(creds['private_key'].encode(), password=None)
    except (ValueError, TypeError) as exc:
        raise DriveError('Khóa riêng trong file JSON không đọc được') from exc
    signature = key.sign(signing_input.encode(), padding.PKCS1v15(), hashes.SHA256())
    return f'{signing_input}.{_b64url(signature)}'


def access_token(creds):
    with _token_lock:
        if (
            _token_cache['email'] == creds['client_email']
            and _token_cache['token']
            and _token_cache['expires'] > time.time() + 60
        ):
            return _token_cache['token']
    body = urllib.parse.urlencode({
        'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        'assertion': _signed_assertion(creds),
    }).encode()
    request = urllib.request.Request(
        creds.get('token_uri') or TOKEN_URL,
        data=body,
        headers={'Content-Type': 'application/x-www-form-urlencoded'},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            data = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode('utf-8', 'replace')
        raise DriveError(f'Google từ chối khóa service account: {_error_message(detail)}') from exc
    except urllib.error.URLError as exc:
        raise DriveError(f'Không kết nối được Google: {exc.reason}') from exc
    token = data.get('access_token') or ''
    if not token:
        raise DriveError('Google không trả access token')
    with _token_lock:
        _token_cache.update(
            email=creds['client_email'],
            token=token,
            expires=time.time() + int(data.get('expires_in') or 3600),
        )
    return token


# ----------------------------------------------------------------- gọi API

def _error_message(raw):
    try:
        data = json.loads(raw)
    except (TypeError, ValueError):
        return (raw or '')[:300]
    error = data.get('error')
    if isinstance(error, dict):
        return str(error.get('message') or error)[:300]
    return str(data.get('error_description') or error or raw)[:300]


def _friendly(status, message):
    if status == 404:
        return 'Không tìm thấy thư mục/file trên Drive, hoặc service account chưa được thêm vào Shared Drive'
    if status == 403 and 'storage quota' in message.lower():
        return ('Service account không có dung lượng riêng. Thư mục phải nằm trong Shared Drive, '
                'không phải My Drive')
    if status == 403:
        return f'Service account không đủ quyền: {message}'
    if status == 401:
        return 'Phiên đăng nhập Google hết hạn, thử lại'
    return f'Google Drive báo lỗi {status}: {message}'


def _call(method, url, token, *, body=None, headers=None, timeout=60, raw=False):
    all_headers = {'Authorization': f'Bearer {token}'}
    if headers:
        all_headers.update(headers)
    data = body
    if isinstance(body, (dict, list)):
        data = json.dumps(body).encode('utf-8')
        all_headers.setdefault('Content-Type', 'application/json; charset=UTF-8')
    request = urllib.request.Request(url, data=data, headers=all_headers, method=method)
    try:
        response = urllib.request.urlopen(request, timeout=timeout)
    except urllib.error.HTTPError as exc:
        if exc.code == 308:  # upload resumable: Google đã nhận một phần
            return exc
        detail = exc.read().decode('utf-8', 'replace')
        if exc.code == 401:
            _reset_token_cache()
        raise DriveError(_friendly(exc.code, _error_message(detail))) from exc
    except urllib.error.URLError as exc:
        raise DriveError(f'Không kết nối được Google Drive: {exc.reason}') from exc
    if raw:
        return response
    with response:
        payload = response.read().decode('utf-8')
    return json.loads(payload) if payload else {}


def _session(row):
    creds = credentials(row)
    if not creds:
        raise DriveError('Chưa có khóa service account')
    if not row.folder_id:
        raise DriveError('Chưa nhập ID thư mục Drive')
    return access_token(creds)


def _q(params):
    base = {'supportsAllDrives': 'true'}
    base.update(params or {})
    return urllib.parse.urlencode(base)


# ---------------------------------------------------------------- thao tác

def check_connection(row=None):
    row = row or get_settings()
    row.last_check_at = timezone.now()
    try:
        token = _session(row)
        meta = _call('GET', f'{API_URL}/files/{row.folder_id}?' + _q({
            'fields': 'id,name,mimeType,driveId,trashed,capabilities(canAddChildren,canTrashChildren)',
        }), token)
        if meta.get('mimeType') != FOLDER_MIME:
            raise DriveError('ID này không phải một thư mục')
        if meta.get('trashed'):
            raise DriveError('Thư mục đang nằm trong thùng rác')
        if not meta.get('driveId'):
            raise DriveError(
                'Thư mục nằm trong My Drive. Service account không có dung lượng riêng, '
                'hãy tạo thư mục trong Shared Drive và thêm service account làm Content manager'
            )
        capabilities = meta.get('capabilities') or {}
        if not capabilities.get('canAddChildren'):
            raise DriveError('Service account chỉ có quyền xem. Cần vai trò Content manager trên Shared Drive')
    except DriveError as exc:
        row.last_check_ok = False
        row.last_error = str(exc)[:1000]
        row.save(update_fields=['last_check_at', 'last_check_ok', 'last_error', 'updated_at'])
        raise
    row.folder_name = (meta.get('name') or '')[:255]
    row.drive_id = (meta.get('driveId') or '')[:128]
    row.last_check_ok = True
    row.last_error = ''
    row.save(update_fields=[
        'folder_name', 'drive_id', 'last_check_at', 'last_check_ok', 'last_error', 'updated_at',
    ])
    return row


def upload_file(row, path, name, *, description=''):
    """Upload resumable từng khúc CHUNK_SIZE. Trả về file id trên Drive."""
    token = _session(row)
    size = os.path.getsize(path)
    start = _call(
        'POST',
        f'{UPLOAD_URL}?' + _q({'uploadType': 'resumable', 'fields': 'id'}),
        token,
        body={
            'name': name,
            'parents': [row.folder_id],
            'description': description[:500],
            'appProperties': {APP_PROPERTY: '1'},
        },
        headers={'X-Upload-Content-Type': 'application/zip', 'X-Upload-Content-Length': str(size)},
        raw=True,
    )
    session_url = start.headers.get('Location')
    start.close()
    if not session_url:
        raise DriveError('Google không mở phiên upload')

    offset = 0
    with open(path, 'rb') as handle:
        while True:
            chunk = handle.read(CHUNK_SIZE)
            end = offset + len(chunk) - 1
            headers = {'Content-Length': str(len(chunk))}
            if size:
                headers['Content-Range'] = f'bytes {offset}-{end}/{size}'
            result = _call('PUT', session_url, token, body=chunk, headers=headers, timeout=300, raw=True)
            if getattr(result, 'code', None) == 308 or getattr(result, 'status', None) == 308:
                received = result.headers.get('Range') or ''
                offset = int(received.split('-')[-1]) + 1 if received else offset + len(chunk)
                handle.seek(offset)
                continue
            with result:
                payload = json.loads(result.read().decode('utf-8') or '{}')
            file_id = payload.get('id')
            if not file_id:
                raise DriveError('Upload xong nhưng Google không trả id file')
            return file_id


def list_backups(row=None):
    row = row or get_settings()
    token = _session(row)
    query = (
        f"'{row.folder_id}' in parents and trashed = false "
        f"and appProperties has {{ key='{APP_PROPERTY}' and value='1' }}"
    )
    files = []
    page_token = None
    while True:
        params = {
            'q': query,
            'fields': 'nextPageToken,files(id,name,size,createdTime,md5Checksum)',
            'orderBy': 'createdTime desc',
            'pageSize': '200',
            'includeItemsFromAllDrives': 'true',
        }
        if row.drive_id:
            params.update(corpora='drive', driveId=row.drive_id)
        if page_token:
            params['pageToken'] = page_token
        data = _call('GET', f'{API_URL}/files?' + _q(params), token)
        files.extend(data.get('files') or [])
        page_token = data.get('nextPageToken')
        if not page_token:
            return files


def trash_file(row, file_id):
    """Chuyển vào thùng rác của Shared Drive (Google tự xóa hẳn sau 30 ngày)."""
    token = _session(row)
    _call('PATCH', f'{API_URL}/files/{file_id}?' + _q({'fields': 'id'}), token, body={'trashed': True})


def prune(row):
    """Giữ `keep_count` bản mới nhất do ứng dụng tạo, phần còn lại vào thùng rác."""
    files = list_backups(row)
    removed = []
    for item in files[row.keep_count:]:
        trash_file(row, item['id'])
        removed.append(item['id'])
    if removed:
        Backup.objects.filter(drive_file_id__in=removed).update(drive_status=Backup.DRIVE_REMOVED)
    return removed


def _due_for_upload(now):
    retry_before = now - RETRY_AFTER
    return (
        Backup.objects.filter(status='completed')
        .filter(
            Q(drive_status__in=['', Backup.DRIVE_PENDING])
            | Q(
                drive_status=Backup.DRIVE_FAILED,
                drive_attempts__lt=MAX_ATTEMPTS,
                drive_last_attempt_at__lt=retry_before,
            )
        )
        .order_by('-created_at')
    )


def _upload_backup(row, backup, now):
    backup.drive_attempts += 1
    backup.drive_last_attempt_at = now
    if not backup.file_path or not os.path.isfile(backup.file_path):
        backup.drive_status = Backup.DRIVE_FAILED
        backup.drive_attempts = MAX_ATTEMPTS
        backup.drive_error = 'File không còn trên máy chủ'
        backup.save(update_fields=['drive_status', 'drive_attempts', 'drive_last_attempt_at', 'drive_error'])
        return False
    name = backup.filename or os.path.basename(backup.file_path)
    try:
        file_id = upload_file(row, backup.file_path, name, description=backup.description or '')
    except Exception as exc:
        backup.drive_status = Backup.DRIVE_FAILED
        backup.drive_error = str(exc)[:1000]
        backup.save(update_fields=['drive_status', 'drive_attempts', 'drive_last_attempt_at', 'drive_error'])
        logger.warning('[DRIVE] Upload #%s lỗi: %s', backup.id, exc)
        return False
    backup.drive_status = Backup.DRIVE_UPLOADED
    backup.drive_file_id = file_id
    backup.drive_uploaded_at = timezone.now()
    backup.drive_error = ''
    backup.save(update_fields=[
        'drive_status', 'drive_file_id', 'drive_uploaded_at', 'drive_attempts',
        'drive_last_attempt_at', 'drive_error',
    ])
    logger.info('[DRIVE] Đã đẩy #%s lên Drive (%s)', backup.id, file_id)
    return True


def sync(now=None):
    """Đẩy mọi bản chưa có trên Drive, rồi dọn bản cũ. Dùng trong worker và nút Đồng bộ."""
    now = now or timezone.now()
    row = get_settings()
    if not row.is_active:
        return {'skipped': 'inactive', 'uploaded': 0, 'failed': 0, 'errors': []}
    if not is_configured(row):
        return {'skipped': 'not_configured', 'uploaded': 0, 'failed': 0, 'errors': []}
    uploaded = 0
    failed = 0
    errors = []
    for backup in _due_for_upload(now):
        if _upload_backup(row, backup, now):
            uploaded += 1
        else:
            failed += 1
            errors.append(f'{backup.filename or backup.id}: {backup.drive_error}')
    removed = []
    if uploaded:
        try:
            removed = prune(row)
        except DriveError as exc:
            errors.append(f'Dọn bản cũ: {exc}')
    return {'uploaded': uploaded, 'failed': failed, 'removed': len(removed), 'errors': errors}


def queue_upload(backup):
    """Nút "Đẩy lên Drive" của một bản: xếp lại hàng chờ, cho phép thử lại từ đầu."""
    if backup.status != 'completed':
        raise ValueError('Chỉ đẩy được bản backup đã hoàn thành')
    if not backup.file_path or not os.path.isfile(backup.file_path):
        raise ValueError('File backup không còn trên máy chủ')
    backup.drive_status = Backup.DRIVE_PENDING
    backup.drive_attempts = 0
    backup.drive_error = ''
    backup.save(update_fields=['drive_status', 'drive_attempts', 'drive_error'])
    return backup


def download_to_server(file_id):
    """Tải một bản từ Drive về media/backups và đăng ký bản ghi để khôi phục bằng chức năng sẵn có."""
    row = get_settings()
    token = _session(row)
    meta = _call('GET', f'{API_URL}/files/{file_id}?' + _q({
        'fields': 'id,name,size,parents,appProperties,trashed',
    }), token)
    name = os.path.basename(meta.get('name') or '')
    if not SAFE_NAME.match(name):
        raise DriveError('Tên file trên Drive không phải bản backup của hệ thống')
    if row.folder_id not in (meta.get('parents') or []):
        raise DriveError('File không nằm trong thư mục backup đã cấu hình')

    backup_dir = os.path.join(str(settings.MEDIA_ROOT), 'backups')
    os.makedirs(backup_dir, exist_ok=True)
    target = os.path.join(backup_dir, name)
    existing = Backup.objects.filter(filename=name, status='completed').first()
    if existing and existing.file_path and os.path.isfile(existing.file_path):
        return existing, False

    temp_path = f'{target}.part'
    response = _call('GET', f'{API_URL}/files/{file_id}?' + _q({'alt': 'media'}), token, timeout=300, raw=True)
    try:
        with response, open(temp_path, 'wb') as handle:
            while True:
                block = response.read(1024 * 1024)
                if not block:
                    break
                handle.write(block)
        os.replace(temp_path, target)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)

    backup = existing or Backup(filename=name)
    backup.file_path = target
    backup.file_size = os.path.getsize(target)
    backup.status = 'completed'
    backup.description = backup.description or 'Tải về từ Google Drive'
    backup.drive_status = Backup.DRIVE_UPLOADED
    backup.drive_file_id = file_id
    backup.save()
    return backup, True
