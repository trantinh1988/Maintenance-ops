"""Đẩy bản backup lên Google Drive.

Hai cách xác thực, lưu chung trường `credentials` (mã hóa secret_box):
- service account (`type = service_account`): ký JWT bằng `cryptography`; thư mục bắt buộc ở Shared Drive.
- tài khoản Google qua OAuth (`type = authorized_user`: client_id, client_secret, refresh_token) — dùng khi
  tổ chức chặn tạo khóa service account (`iam.disableServiceAccountKeyCreation`). OAuth client loại
  "Desktop app", redirect về loopback (`OAUTH_REDIRECT`): người dùng dán lại địa chỉ trình duyệt sau khi
  đồng ý, nên máy chủ không cần HTTPS hay callback công khai. Thư mục được phép nằm trong My Drive.

Không dùng thư viện Google: gọi OAuth và Drive REST v3 qua urllib, giống cách telegram_service gọi Bot API.

Luồng:
1. Admin dán khóa service account (hoặc kết nối tài khoản Google) + ID thư mục → `check_connection`.
2. Worker backup-cron chạy `sync_backups_to_drive` mỗi phút → `sync()` đẩy bản mới,
   thử lại tối đa MAX_ATTEMPTS lần (cách nhau RETRY_AFTER), rồi dọn bớt bản cũ trên Drive.
3. Khôi phục: liệt kê bản trên Drive → `download_to_server` tải về media/backups,
   sau đó dùng chức năng Khôi phục sẵn có của trang Backup.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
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
from django.core import signing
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
AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
OAUTH_REDIRECT = 'http://127.0.0.1'
OAUTH_STATE_SALT = 'gdrive-backup-oauth'
OAUTH_STATE_MAX_AGE = 30 * 60
SERVICE_ACCOUNT = 'service_account'
AUTHORIZED_USER = 'authorized_user'


class DriveError(RuntimeError):
    """Lỗi gọi Google Drive, message đã dịch sang tiếng Việt khi có thể."""


# --------------------------------------------------------------------- cài đặt

def get_settings():
    row, _created = BackupDriveSettings.objects.get_or_create(pk=1)
    return row


def parse_credentials(text):
    """Kiểm tra khóa JSON của service account, hoặc thông tin OAuth đã lưu (authorized_user)."""
    try:
        data = json.loads(text)
    except (TypeError, ValueError) as exc:
        raise ValueError('File khóa không phải JSON hợp lệ') from exc
    kind = data.get('type') if isinstance(data, dict) else None
    if kind == SERVICE_ACCOUNT:
        required = ('client_email', 'private_key')
    elif kind == AUTHORIZED_USER:
        required = ('client_id', 'client_secret', 'refresh_token')
    else:
        raise ValueError('Cần file khóa JSON của service account (type = service_account)')
    for key in required:
        if not str(data.get(key) or '').strip():
            raise ValueError(f'File khóa thiếu trường {key}')
    return data


def auth_type(creds):
    return (creds or {}).get('type') or ''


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
    creds = credentials(row)
    return {
        'is_active': row.is_active,
        'credentials_set': bool(creds),
        'auth_type': auth_type(creds),
        # service account: email của service account; OAuth: email tài khoản Google đã kết nối.
        'account_email': row.service_account_email,
        'service_account_email': row.service_account_email,
        'oauth_redirect': OAUTH_REDIRECT,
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
        if auth_type(parsed) != SERVICE_ACCOUNT:
            raise ValueError('Cần file khóa JSON của service account (type = service_account)')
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
_token_cache = {'identity': '', 'token': '', 'expires': 0.0}


def _reset_token_cache():
    with _token_lock:
        _token_cache.update(identity='', token='', expires=0.0)


def _identity(creds):
    if auth_type(creds) == AUTHORIZED_USER:
        digest = hashlib.sha256(creds['refresh_token'].encode()).hexdigest()[:16]
        return f"{creds['client_id']}:{digest}"
    return creds['client_email']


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


def _token_request(fields, *, url=TOKEN_URL):
    """POST tới endpoint token của Google. HTTPError để nơi gọi tự dịch lỗi."""
    request = urllib.request.Request(
        url,
        data=urllib.parse.urlencode(fields).encode(),
        headers={'Content-Type': 'application/x-www-form-urlencoded'},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError:
        raise
    except urllib.error.URLError as exc:
        raise DriveError(f'Không kết nối được Google: {exc.reason}') from exc


def _oauth_error_code(detail):
    try:
        return str((json.loads(detail) or {}).get('error') or '')
    except (TypeError, ValueError, AttributeError):
        return ''


def _oauth_refused(detail):
    code = _oauth_error_code(detail)
    if code == 'invalid_grant':
        return ('Quyền truy cập Google Drive đã bị thu hồi hoặc hết hạn. '
                'Bấm "Kết nối tài khoản Google" để kết nối lại')
    if code in ('invalid_client', 'unauthorized_client'):
        return 'Client ID / Client Secret không đúng hoặc OAuth client đã bị xóa'
    return f'Google từ chối đăng nhập: {_error_message(detail)}'


def _remember_token(identity, data):
    with _token_lock:
        _token_cache.update(
            identity=identity,
            token=data['access_token'],
            expires=time.time() + int(data.get('expires_in') or 3600),
        )


def access_token(creds):
    identity = _identity(creds)
    with _token_lock:
        if (
            _token_cache['identity'] == identity
            and _token_cache['token']
            and _token_cache['expires'] > time.time() + 60
        ):
            return _token_cache['token']
    oauth = auth_type(creds) == AUTHORIZED_USER
    if oauth:
        fields = {
            'grant_type': 'refresh_token',
            'client_id': creds['client_id'],
            'client_secret': creds['client_secret'],
            'refresh_token': creds['refresh_token'],
        }
    else:
        fields = {
            'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            'assertion': _signed_assertion(creds),
        }
    try:
        data = _token_request(fields, url=creds.get('token_uri') or TOKEN_URL)
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode('utf-8', 'replace')
        if oauth:
            raise DriveError(_oauth_refused(detail)) from exc
        raise DriveError(f'Google từ chối khóa service account: {_error_message(detail)}') from exc
    if not data.get('access_token'):
        raise DriveError('Google không trả access token')
    _remember_token(identity, data)
    return data['access_token']


# ------------------------------------------------- kết nối tài khoản Google (OAuth)

def _clean_client(client_id, client_secret):
    """Nhận Client ID + Secret, hoặc cả nội dung file JSON tải từ Google Cloud (khối "installed")."""
    text = str(client_id or '').strip()
    secret = str(client_secret or '').strip()
    if text.startswith('{'):
        try:
            data = json.loads(text)
        except ValueError as exc:
            raise ValueError('File OAuth client không phải JSON hợp lệ') from exc
        if isinstance(data, dict) and 'web' in data and 'installed' not in data:
            raise ValueError('OAuth client phải là loại "Desktop app", không phải "Web application"')
        block = data.get('installed') if isinstance(data, dict) else None
        if not isinstance(block, dict):
            raise ValueError('File JSON không phải OAuth client loại "Desktop app"')
        text = str(block.get('client_id') or '').strip()
        secret = str(block.get('client_secret') or '').strip()
    if not re.fullmatch(r'[\w.-]+\.apps\.googleusercontent\.com', text):
        raise ValueError('Client ID không hợp lệ (dạng ...apps.googleusercontent.com)')
    if not secret or len(secret) > 200:
        raise ValueError('Thiếu Client Secret')
    return text, secret


def _code_verifier(nonce):
    """PKCE verifier suy ra từ nonce + SECRET_KEY: không lưu ở đâu, không lộ trong URL."""
    key = str(settings.SECRET_KEY).encode()
    return hmac.new(key, f'gdrive-pkce:{nonce}'.encode(), hashlib.sha256).hexdigest()


def oauth_start(client_id, client_secret):
    """Bước 1: địa chỉ đăng nhập Google. `state` ký bằng SECRET_KEY, hết hạn sau 30 phút, không cần cache."""
    client_id, client_secret = _clean_client(client_id, client_secret)
    nonce = _b64url(os.urandom(18))
    state = signing.dumps({'n': nonce, 'c': client_id}, salt=OAUTH_STATE_SALT, compress=True)
    challenge = _b64url(hashlib.sha256(_code_verifier(nonce).encode()).digest())
    params = {
        'client_id': client_id,
        'redirect_uri': OAUTH_REDIRECT,
        'response_type': 'code',
        'scope': SCOPE,
        'access_type': 'offline',
        'prompt': 'consent',  # luôn trả refresh_token, kể cả khi kết nối lại
        'state': state,
        'code_challenge': challenge,
        'code_challenge_method': 'S256',
    }
    return {'auth_url': f'{AUTH_URL}?{urllib.parse.urlencode(params)}', 'client_id': client_id}


def _parse_redirect(text):
    """Địa chỉ trình duyệt sau khi đồng ý: http://127.0.0.1/?state=...&code=...&scope=..."""
    raw = str(text or '').strip()
    query = urllib.parse.urlparse(raw).query if '://' in raw else raw.lstrip('?')
    params = urllib.parse.parse_qs(query)
    error = (params.get('error') or [''])[0]
    if error == 'access_denied':
        raise ValueError('Bạn đã bấm Hủy hoặc không cấp quyền trên trang Google')
    if error:
        raise ValueError(f'Google trả lỗi: {error}')
    code = (params.get('code') or [''])[0]
    state = (params.get('state') or [''])[0]
    if not code or not state:
        raise ValueError(
            'Không thấy mã xác nhận. Hãy dán cả địa chỉ trên thanh trình duyệt (bắt đầu bằng http://127.0.0.1)'
        )
    return code, state


def oauth_finish(row, client_id, client_secret, redirect_url):
    """Bước 2: đổi mã lấy refresh_token, lưu (mã hóa), kiểm tra lại thư mục nếu đã có."""
    client_id, client_secret = _clean_client(client_id, client_secret)
    code, state = _parse_redirect(redirect_url)
    try:
        payload = signing.loads(state, salt=OAUTH_STATE_SALT, max_age=OAUTH_STATE_MAX_AGE)
    except signing.SignatureExpired as exc:
        raise ValueError('Đã quá 30 phút kể từ lúc mở trang đăng nhập, hãy làm lại') from exc
    except signing.BadSignature as exc:
        raise ValueError('Địa chỉ dán vào không khớp lần kết nối này, hãy làm lại') from exc
    if payload.get('c') != client_id:
        raise ValueError('Client ID khác với lúc mở trang đăng nhập')
    try:
        data = _token_request({
            'grant_type': 'authorization_code',
            'code': code,
            'client_id': client_id,
            'client_secret': client_secret,
            'redirect_uri': OAUTH_REDIRECT,
            'code_verifier': _code_verifier(payload.get('n') or ''),
        })
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode('utf-8', 'replace')
        if _oauth_error_code(detail) == 'invalid_grant':
            raise DriveError('Mã xác nhận đã dùng hoặc hết hạn, hãy mở trang đăng nhập Google lại') from exc
        raise DriveError(_oauth_refused(detail)) from exc
    refresh = data.get('refresh_token') or ''
    if not refresh or not data.get('access_token'):
        raise DriveError('Google không trả refresh token, hãy mở trang đăng nhập Google lại')
    granted = set(str(data.get('scope') or '').split())
    if granted and SCOPE not in granted:
        raise DriveError('Chưa cấp quyền Google Drive. Khi đồng ý hãy đánh dấu ô quyền xem, sửa, xóa file Drive')
    creds = {
        'type': AUTHORIZED_USER,
        'client_id': client_id,
        'client_secret': client_secret,
        'refresh_token': refresh,
    }
    try:
        about = _call('GET', f'{API_URL}/about?fields=user(emailAddress)', data['access_token'])
        email = str((about.get('user') or {}).get('emailAddress') or '')[:255]
    except DriveError:
        email = ''
    row.credentials = encrypt_secret(json.dumps(creds))
    row.service_account_email = email
    row.last_check_ok = False
    row.last_check_at = None
    row.last_error = ''
    row.save()
    _remember_token(_identity(creds), data)
    if row.folder_id:
        try:
            check_connection(row)
        except DriveError:
            pass  # đã ghi vào last_error, giao diện hiện ra
    return row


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
        return ('Không tìm thấy thư mục/file trên Drive, hoặc tài khoản đang dùng chưa có quyền với thư mục '
                '(service account phải được thêm vào Shared Drive)')
    if status == 403 and 'storage quota' in message.lower():
        return ('Service account không có dung lượng riêng. Thư mục phải nằm trong Shared Drive, '
                'không phải My Drive')
    if status == 403:
        return f'Không đủ quyền trên Google Drive: {message}'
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
        raise DriveError('Chưa có khóa service account hoặc chưa kết nối tài khoản Google')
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
    oauth = auth_type(credentials(row)) == AUTHORIZED_USER
    try:
        token = _session(row)
        meta = _call('GET', f'{API_URL}/files/{row.folder_id}?' + _q({
            'fields': 'id,name,mimeType,driveId,trashed,capabilities(canAddChildren,canTrashChildren)',
        }), token)
        if meta.get('mimeType') != FOLDER_MIME:
            raise DriveError('ID này không phải một thư mục')
        if meta.get('trashed'):
            raise DriveError('Thư mục đang nằm trong thùng rác')
        # Tài khoản Google có dung lượng My Drive riêng; chỉ service account bắt buộc Shared Drive.
        if not meta.get('driveId') and not oauth:
            raise DriveError(
                'Thư mục nằm trong My Drive. Service account không có dung lượng riêng, '
                'hãy tạo thư mục trong Shared Drive và thêm service account làm Content manager'
            )
        capabilities = meta.get('capabilities') or {}
        if not capabilities.get('canAddChildren'):
            if oauth:
                raise DriveError('Tài khoản Google đã kết nối chỉ có quyền xem thư mục này, cần quyền Người chỉnh sửa')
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


def upload_file(row, path, name, *, description='', parent=None, mime='application/zip', app_properties=None,
                token=None):
    """Upload resumable từng khúc CHUNK_SIZE. Trả về file id trên Drive.

    Mặc định = bản backup (.zip) vào thư mục backup, đánh dấu APP_PROPERTY. Sao lưu media
    (services/gdrive_media) truyền thư mục con, kiểu file và dấu riêng.
    """
    token = token or _session(row)
    size = os.path.getsize(path)
    start = _call(
        'POST',
        f'{UPLOAD_URL}?' + _q({'uploadType': 'resumable', 'fields': 'id'}),
        token,
        body={
            'name': name,
            'parents': [parent or row.folder_id],
            'description': description[:500],
            'appProperties': app_properties or {APP_PROPERTY: '1'},
        },
        headers={'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': str(size)},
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
    """Chuyển vào thùng rác (Google tự xóa hẳn sau 30 ngày)."""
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
