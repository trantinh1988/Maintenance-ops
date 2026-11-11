"""Thông báo đẩy (Web Push) cho chuông — gửi tới trình duyệt / ứng dụng cài từ trình duyệt.

- Cùng sự kiện và luật quyền với chuông (`filter_bell_queryset_for_user`), bỏ sự kiện do chính
  người đó tạo. Mỗi thiết bị chọn nhóm nhận (`WebPushSubscription.categories`):
  `mine` = việc giao cho tôi, `new` = phiếu mới / giao việc trong module được xem (5 loại: sự cố,
  sửa chữa, bảo trì, hạng mục nhỏ, dự án), `done` = phiếu chuyển sang hoàn thành (5 loại),
  `updates` = ảnh / đã làm ngày của người phụ trách.
- Theo vai trò (`allowed_categories`): vai trò giới hạn (kỹ thuật viên, QL dự án) và vai trò không có
  «Xem tất cả» của Bảng công việc chỉ nhận `mine` — việc giao cho chính người đó.
- Mã hóa nội dung theo RFC 8291 (aes128gcm) + xác thực VAPID (RFC 8292) bằng `cryptography`,
  gửi bằng `urllib` (như Telegram / Google Drive) — không thêm thư viện.
- Khóa VAPID suy ra từ SECRET_KEY (không lưu DB). Đổi SECRET_KEY → khóa đổi → các thiết bị
  tự đăng ký lại khi mở app (FE so khóa công khai).
- Gửi sau khi transaction commit, qua hàng đợi nền (tối đa `WORKERS` luồng / tiến trình); lỗi gửi không bao giờ làm hỏng thao tác gốc.
  404 / 410 từ dịch vụ push = thiết bị đã hủy → xóa đăng ký.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import queue
import struct
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

# Test đặt True để gửi ngay trong luồng hiện tại.
RUN_INLINE = False

TTL_SECONDS = 24 * 3600
REQUEST_TIMEOUT = 10
MAX_FAILURES = 5
MAX_DEVICES_PER_USER = 10
MAX_BODY_CHARS = 240

# Chỉ gửi tới dịch vụ push của trình duyệt — endpoint do trình duyệt cấp, máy chủ không được
# POST tới địa chỉ tùy ý (SSRF).
PUSH_HOSTS = (
    'fcm.googleapis.com',
    'android.googleapis.com',
    'push.services.mozilla.com',
    'push.apple.com',
    'notify.windows.com',
)

ASSIGNED_TYPES = frozenset({
    'incident_assigned', 'repair_assigned', 'project_assigned',
    'construction_work_assigned', 'maintenance_assigned', 'maintenance_created',
})

COMPLETED_TYPES = frozenset({
    'incident_completed', 'repair_completed', 'project_completed',
    'construction_work_completed', 'maintenance_completed',
})


# ---------------------------------------------------------------- base64url

def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def b64u_decode(text: str) -> bytes:
    text = str(text or '').strip()
    return base64.urlsafe_b64decode(text + '=' * (-len(text) % 4))


# ---------------------------------------------------------------- khóa VAPID

_key_cache: dict = {}


def _vapid_key():
    from cryptography.hazmat.primitives.asymmetric import ec

    secret = str(settings.SECRET_KEY)
    cached = _key_cache.get(secret)
    if cached is not None:
        return cached
    seed = hmac.new(secret.encode('utf-8'), b'maintenance-ops/web-push/vapid', hashlib.sha256).digest()
    # n của P-256; đưa về khoảng [1, n-1].
    order = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
    scalar = int.from_bytes(seed, 'big') % (order - 1) + 1
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    _key_cache.clear()
    _key_cache[secret] = key
    return key


def _public_bytes(public_key) -> bytes:
    from cryptography.hazmat.primitives import serialization

    return public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint,
    )


def public_key_b64() -> str:
    """Khóa công khai VAPID (applicationServerKey của trình duyệt)."""
    return b64u(_public_bytes(_vapid_key().public_key()))


def _subject() -> str:
    row = get_settings()
    contact = (row.contact if row is not None else '').strip()
    if contact and '@' in contact and not contact.startswith(('mailto:', 'https://')):
        contact = f'mailto:{contact}'
    value = contact or (getattr(settings, 'WEB_PUSH_SUBJECT', '') or os.environ.get('WEB_PUSH_SUBJECT', '')).strip()
    if value.startswith(('mailto:', 'https://')):
        return value
    try:
        from app.models import TelegramSettings

        base = (TelegramSettings.objects.filter(pk=1).values_list('app_base_url', flat=True).first() or '')
        if base.startswith('https://'):
            return base.rstrip('/')
    except Exception:
        pass
    return 'mailto:admin@maintenance-ops.local'


def vapid_authorization(endpoint: str, now: int | None = None) -> str:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

    parts = urlsplit(endpoint)
    claims = {
        'aud': f'{parts.scheme}://{parts.netloc}',
        'exp': int(now or time.time()) + 12 * 3600,
        'sub': _subject(),
    }
    header = b64u(json.dumps({'typ': 'JWT', 'alg': 'ES256'}, separators=(',', ':')).encode())
    body = b64u(json.dumps(claims, separators=(',', ':')).encode())
    signing_input = f'{header}.{body}'.encode('ascii')
    der = _vapid_key().sign(signing_input, ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(der)
    signature = b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))
    return f'vapid t={header}.{body}.{signature}, k={public_key_b64()}'


# ---------------------------------------------------------------- mã hóa RFC 8291

def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    return hmac.new(prk, info + b'\x01', hashlib.sha256).digest()[:length]


def encrypt_payload(plaintext: bytes, p256dh_b64: str, auth_b64: str, *, _server_key=None, _salt=None) -> bytes:
    """Thân request aes128gcm (một bản ghi). `_server_key`, `_salt` chỉ dùng cho test."""
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    ua_public = b64u_decode(p256dh_b64)
    auth_secret = b64u_decode(auth_b64)
    if len(ua_public) != 65 or len(auth_secret) < 16:
        raise ValueError('Khóa thiết bị không hợp lệ')
    ua_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)

    as_private = _server_key or ec.generate_private_key(ec.SECP256R1())
    as_public = _public_bytes(as_private.public_key())
    shared = as_private.exchange(ec.ECDH(), ua_key)

    ikm = _hkdf(auth_secret, shared, b'WebPush: info\x00' + ua_public + as_public, 32)
    salt = _salt or os.urandom(16)
    cek = _hkdf(salt, ikm, b'Content-Encoding: aes128gcm\x00', 16)
    nonce = _hkdf(salt, ikm, b'Content-Encoding: nonce\x00', 12)

    ciphertext = AESGCM(cek).encrypt(nonce, plaintext + b'\x02', None)
    record_size = 4096
    return salt + struct.pack('!I', record_size) + bytes([len(as_public)]) + as_public + ciphertext


# ---------------------------------------------------------------- endpoint

def endpoint_allowed(endpoint: str) -> bool:
    try:
        parts = urlsplit(str(endpoint or ''))
    except ValueError:
        return False
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password:
        return False
    host = parts.hostname.lower()
    return any(host == base or host.endswith('.' + base) for base in PUSH_HOSTS)


def endpoint_hash(endpoint: str) -> str:
    return hashlib.sha256(str(endpoint).encode('utf-8')).hexdigest()


# ---------------------------------------------------------------- gửi

class PushResult:
    def __init__(self, ok: bool, status: int = 0, error: str = '', gone: bool = False):
        self.ok, self.status, self.error, self.gone = ok, status, error, gone


def _post(endpoint: str, body: bytes, headers: dict) -> PushResult:
    request = urllib.request.Request(endpoint, data=body, headers=headers, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT) as response:
            return PushResult(True, response.status)
    except urllib.error.HTTPError as exc:
        detail = ''
        try:
            detail = exc.read(300).decode('utf-8', 'replace')
        except Exception:
            pass
        return PushResult(False, exc.code, f'HTTP {exc.code} {detail}'.strip()[:250], gone=exc.code in (404, 410))
    except Exception as exc:  # mạng, timeout
        return PushResult(False, 0, f'{type(exc).__name__}: {exc}'[:250])


def send_to_subscription(sub, payload: dict, *, urgency: str = 'normal') -> PushResult:
    """Gửi một thông báo tới một thiết bị; cập nhật trạng thái đăng ký (xóa nếu đã hủy)."""
    try:
        body = encrypt_payload(
            json.dumps(payload, ensure_ascii=False).encode('utf-8'), sub.p256dh, sub.auth,
        )
        headers = {
            'Authorization': vapid_authorization(sub.endpoint),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            'TTL': str(TTL_SECONDS),
            'Urgency': urgency,
        }
        result = _post(sub.endpoint, body, headers)
    except Exception as exc:
        logger.exception('[web_push] build failed sub=%s', getattr(sub, 'id', None))
        result = PushResult(False, 0, f'{type(exc).__name__}: {exc}'[:250])

    try:
        if result.gone or (not result.ok and sub.failures + 1 >= MAX_FAILURES and result.status):
            sub.delete()
        elif result.ok:
            type(sub).objects.filter(pk=sub.pk).update(
                failures=0, last_error='', last_sent_at=timezone.now(),
            )
        else:
            type(sub).objects.filter(pk=sub.pk).update(
                failures=sub.failures + 1, last_error=result.error,
            )
    except Exception:
        logger.exception('[web_push] status update failed sub=%s', getattr(sub, 'id', None))
    return result


# ---------------------------------------------------------------- nội dung (mirror FE utils/bellMessages.js)

KIND_LABELS = {
    'incident': 'sự cố', 'repair': 'sửa chữa', 'maintenance': 'bảo trì',
    'construction': 'hạng mục nhỏ', 'project': 'dự án', 'work': 'công việc',
}

EVENT_TYPES = {
    'incident_created': ('incident', 'created'),
    'repair_created': ('repair', 'created'),
    'project_created': ('project', 'created'),
    'construction_work_created': ('construction', 'created'),
    'maintenance_created': ('maintenance', 'created'),
    'incident_assigned': ('incident', 'assigned'),
    'repair_assigned': ('repair', 'assigned'),
    'project_assigned': ('project', 'assigned'),
    'construction_work_assigned': ('construction', 'assigned'),
    'maintenance_assigned': ('maintenance', 'assigned'),
    'incident_completed': ('incident', 'completed'),
    'repair_completed': ('repair', 'completed'),
    'project_completed': ('project', 'completed'),
    'construction_work_completed': ('construction', 'completed'),
    'maintenance_completed': ('maintenance', 'completed'),
    'work_photo_uploaded': ('work', 'photo'),
    'work_day_done': ('work', 'day_done'),
    'work_completed': ('work', 'completed'),
}

WORK_TITLES = {
    'photo': 'Đã tải ảnh hiện trường',
    'day_done': 'Đã làm ngày này',
    'completed': 'Đã xác nhận hoàn thành',
}

SOURCE_PATHS = {
    'incident': '/incidents',
    'repair': '/repairs',
    'maintenance': '/assignments/add',
    'construction': '/assignments/construction',
}


def _query(path: str, params: dict) -> str:
    from urllib.parse import urlencode

    clean = {k: v for k, v in params.items() if v not in (None, '')}
    return f'{path}?{urlencode(clean)}' if clean else path


def _path_for(kind: str, ev) -> str:
    meta = ev.metadata or {}
    if kind == 'work':
        return _query('/tasks', {
            'source_type': meta.get('source_type'),
            'source_id': ev.entity_id,
            'task': meta.get('task_id'),
            'day': meta.get('work_date'),
            'status': 'assigned,in_progress,done,handed_over',
        })
    if kind == 'project':
        return f'/projects/{ev.entity_id}' if ev.entity_id else '/projects'
    return _query(SOURCE_PATHS[kind], {'id': ev.entity_id, 'search': ev.entity_label})


def is_mine(ev, subject_ids) -> bool:
    leader_id = (ev.metadata or {}).get('leader_id')
    return ev.event_type in ASSIGNED_TYPES and bool(leader_id) and leader_id in subject_ids


def category_of(ev, subject_ids) -> str:
    from app.models import WebPushSubscription as Sub
    from app.services.bell_events import WORK_EVENT_TYPES

    if is_mine(ev, subject_ids):
        return Sub.CATEGORY_MINE
    if ev.event_type in COMPLETED_TYPES:
        return Sub.CATEGORY_DONE
    if ev.event_type in WORK_EVENT_TYPES:
        return Sub.CATEGORY_UPDATES
    return Sub.CATEGORY_NEW


def describe_event(ev, subject_ids) -> dict:
    """{title, body, url, tag} — cùng chữ với chuông trên web."""
    kind, action = EVENT_TYPES.get(ev.event_type, ('work', ''))
    meta = ev.metadata or {}
    label = ev.entity_label or ''
    kind_label = KIND_LABELS.get(kind, 'việc')

    if kind != 'work' and is_mine(ev, subject_ids):
        title = f'Bạn được giao {kind_label}'
    elif kind != 'work' and action == 'completed':
        title = f'{kind_label.capitalize()} đã hoàn thành'
    elif action == 'created':
        title = f'{kind_label.capitalize()} mới'
    elif action == 'assigned':
        if meta.get('leader_name'):
            title = f'Giao {kind_label} cho {meta["leader_name"]}'
        else:
            title = f'Đã giao {kind_label}'
    else:
        title = WORK_TITLES.get(action, 'Thông báo mới')

    if kind != 'work':
        building = meta.get('building_name') or ''
        body = f'{label} · {building}' if building and label and building.lower() not in label.lower() else label
    else:
        source = meta.get('source_label') or ''
        parts = [p for p in ('' if source and source.lower() in label.lower() else source, label) if p]
        day = f' — ngày {meta["work_date_label"]}' if meta.get('work_date_label') and action != 'completed' else ''
        body = f'{": ".join(parts) or "Công việc"}{day}'
    if ev.actor_name:
        body = f'{body}\n{ev.actor_name}' if body else ev.actor_name
    if len(body) > MAX_BODY_CHARS:
        body = body[:MAX_BODY_CHARS - 1] + '…'

    return {
        'title': title,
        'body': body,
        'url': _path_for(kind, ev) if action else '/',
        'tag': f'bell-{ev.id}',
        'id': ev.id,
    }


# ---------------------------------------------------------------- phát sự kiện chuông

_tables_checked = {'ok': False, 'at': 0.0}


def _tables_ready() -> bool:
    now = time.monotonic()
    if _tables_checked['ok'] or now - _tables_checked['at'] < 60:
        return _tables_checked['ok']
    _tables_checked['at'] = now
    try:
        names = set(connection.introspection.table_names())
        _tables_checked['ok'] = {'web_push_subscriptions', 'web_push_settings'} <= names
    except Exception:
        return False
    return _tables_checked['ok']


# Module trên ma trận Vai trò: ô «Thông báo đẩy» → Xem = được bật / nhận trên thiết bị của mình.
PUSH_MODULE = 'web_push'


def get_settings():
    """Cài đặt singleton; None khi bảng chưa migrate."""
    if not _tables_ready():
        return None
    from app.models import WebPushSettings, WebPushSubscription

    row, _ = WebPushSettings.objects.get_or_create(
        pk=1, defaults={'default_categories': list(WebPushSubscription.DEFAULT_CATEGORIES)},
    )
    return row


def default_categories() -> list:
    row = get_settings()
    values = row.default_categories if row is not None else None
    return normalize_categories(values if values else None)


def push_enabled() -> bool:
    row = get_settings()
    return bool(row and row.enabled)


def user_can_receive(user) -> bool:
    from app.permissions import user_has_module_action

    return bool(user and user.is_active) and user_has_module_action(user, PUSH_MODULE, 'view')


def allowed_categories(user) -> list:
    """Nhóm tin vai trò này được nhận.

    Vai trò giới hạn (kỹ thuật viên, QL dự án) và vai trò không có «Xem tất cả» của Bảng công việc
    (`tasks.view_all`, vd. Đội ngoài, kỹ thuật phụ trách) = chỉ việc giao cho chính mình. Còn lại theo
    quyền Xem module của chuông; `updates` vẫn cần «Xem tất cả» như chuông.
    """
    from app.models import WebPushSubscription as Sub
    from app.permissions import is_scoped_role
    from app.services.staff_task_service import user_oversees_tasks

    if is_scoped_role(user) or not user_oversees_tasks(user):
        return [Sub.CATEGORY_MINE]
    return [key for key, _ in Sub.CATEGORY_CHOICES]


def dispatch_bell_event(event_id: int) -> int:
    """Gửi một sự kiện chuông tới mọi thiết bị được nghe. Trả số thiết bị đã gửi được."""
    if not _tables_ready():
        return 0
    from app.models import BellEvent, WebPushSubscription
    from app.services.bell_events import filter_bell_queryset_for_user
    from app.services.staff_task_service import task_subject_ids

    if not push_enabled():
        return 0
    ev = BellEvent.objects.filter(pk=event_id).first()
    if ev is None:
        return 0
    subs_by_user: dict = {}
    for sub in WebPushSubscription.objects.select_related('user').exclude(user_id=ev.actor_id):
        subs_by_user.setdefault(sub.user_id, []).append(sub)

    sent = 0
    for subs in subs_by_user.values():
        user = subs[0].user
        if not user.is_active:
            WebPushSubscription.objects.filter(user=user).delete()
            continue
        # Vai trò không còn ô «Thông báo đẩy»: bỏ qua, giữ đăng ký (cấp lại thì nhận tiếp).
        if not user_can_receive(user):
            continue
        if not filter_bell_queryset_for_user(BellEvent.objects.filter(pk=ev.pk), user).exists():
            continue
        subject_ids = task_subject_ids(user)
        category = category_of(ev, subject_ids)
        if category not in allowed_categories(user):
            continue
        targets = [s for s in subs if category in (s.categories or [])]
        if not targets:
            continue
        payload = describe_event(ev, subject_ids)
        urgency = 'high' if category == WebPushSubscription.CATEGORY_MINE else 'normal'
        for sub in targets:
            if send_to_subscription(sub, payload, urgency=urgency).ok:
                sent += 1
    return sent


# Hàng đợi gửi trong mỗi tiến trình: tối đa WORKERS luồng (mỗi luồng một kết nối DB), dù có bao
# nhiêu sự kiện cùng lúc. Luồng tự thoát sau IDLE_SECONDS rảnh — lệnh quản lý (telegram_tick…)
# chờ gửi xong rồi thoát (luồng không phải daemon), gunicorn không giữ luồng thừa.
WORKERS = 2
IDLE_SECONDS = 5.0
QUEUE_MAX = 500

_queue: queue.Queue = queue.Queue(maxsize=QUEUE_MAX)
_workers_lock = threading.Lock()
_workers: list = []


def _worker() -> None:
    me = threading.current_thread()
    try:
        while True:
            try:
                event_id = _queue.get(timeout=IDLE_SECONDS)
            except queue.Empty:
                # Kiểm lại dưới khóa: sự kiện vừa vào hàng lúc hết giờ chờ không bị bỏ sót.
                with _workers_lock:
                    if _queue.empty():
                        _workers.remove(me)
                        return
                continue
            try:
                dispatch_bell_event(event_id)
            except Exception:
                logger.exception('[web_push] dispatch failed event=%s', event_id)
            finally:
                _queue.task_done()
    finally:
        with _workers_lock:
            if me in _workers:
                _workers.remove(me)
        connection.close()


def _enqueue(event_id: int) -> None:
    with _workers_lock:
        try:
            _queue.put_nowait(event_id)
        except queue.Full:
            logger.warning('[web_push] queue full, drop event=%s', event_id)
            return
        if len(_workers) < WORKERS:
            thread = threading.Thread(target=_worker, name=f'web-push-{len(_workers) + 1}')
            _workers.append(thread)
            thread.start()


def queue_bell_event(event_id: int) -> None:
    """Gọi từ record_bell_event: gửi sau khi transaction commit, qua hàng đợi nền."""
    def start():
        try:
            from app.models import WebPushSubscription

            # Chưa ai bật thông báo (hoặc bảng chưa migrate) → không làm gì.
            if not _tables_ready() or not WebPushSubscription.objects.exists():
                return
            if RUN_INLINE:
                dispatch_bell_event(event_id)
            else:
                _enqueue(event_id)
        except Exception:
            logger.exception('[web_push] queue failed event=%s', event_id)

    try:
        transaction.on_commit(start)
    except Exception:
        logger.exception('[web_push] on_commit failed event=%s', event_id)


# ---------------------------------------------------------------- đăng ký thiết bị

def normalize_categories(values) -> list:
    from app.models import WebPushSubscription as Sub

    allowed = [key for key, _ in Sub.CATEGORY_CHOICES]
    if values is None:
        values = Sub.DEFAULT_CATEGORIES
    picked = {str(v) for v in values if str(v) in allowed}
    return [key for key in allowed if key in picked]


def save_subscription(user, *, endpoint, p256dh, auth, categories=None, label='') -> object:
    """Thêm / cập nhật thiết bị. Endpoint đã thuộc người khác (đổi người đăng nhập) → chuyển sang
    người hiện tại. Mỗi người tối đa MAX_DEVICES_PER_USER thiết bị (bỏ cái cũ nhất)."""
    from app.models import WebPushSubscription

    if not push_enabled():
        raise PermissionError('Quản trị viên đang tắt thông báo đẩy cho toàn hệ thống')
    if not user_can_receive(user):
        raise PermissionError('Vai trò của bạn chưa được cấp nhận thông báo đẩy (tab Vai trò → Thông báo đẩy)')
    if not endpoint_allowed(endpoint):
        raise ValueError('Địa chỉ nhận thông báo không phải của dịch vụ push trình duyệt')
    ua_public = b64u_decode(p256dh)
    if len(ua_public) != 65 or len(b64u_decode(auth)) < 16:
        raise ValueError('Khóa thiết bị không hợp lệ')

    sub, _ = WebPushSubscription.objects.update_or_create(
        endpoint_hash=endpoint_hash(endpoint),
        defaults={
            'user': user,
            'endpoint': endpoint,
            'p256dh': p256dh,
            'auth': auth,
            'categories': normalize_categories(categories) if categories is not None else default_categories(),
            'label': str(label or '')[:200],
            'failures': 0,
            'last_error': '',
        },
    )
    extra = list(
        WebPushSubscription.objects.filter(user=user).order_by('-updated_at')
        .values_list('id', flat=True)[MAX_DEVICES_PER_USER:]
    )
    if extra:
        WebPushSubscription.objects.filter(id__in=extra).delete()
    return sub


def find_subscription(user, endpoint):
    from app.models import WebPushSubscription

    if not endpoint:
        return None
    return WebPushSubscription.objects.filter(user=user, endpoint_hash=endpoint_hash(endpoint)).first()


# ---------------------------------------------------------------- trang Hệ thống → Cài đặt

def settings_payload() -> dict:
    from app.models import Role, WebPushSubscription
    from app.permissions import SCOPED_ROLES
    from app.services.role_permissions import get_role_permissions_by_code

    row = get_settings()
    if row is None:
        return {'available': False}
    devices = []
    users = set()
    for sub in WebPushSubscription.objects.select_related('user').order_by('user__full_name', '-updated_at'):
        users.add(sub.user_id)
        devices.append({
            'id': sub.id,
            'user_id': sub.user_id,
            'user_name': sub.user.full_name or sub.user.username,
            'role': sub.user.role,
            'label': sub.label,
            'categories': sub.categories or [],
            'can_receive': user_can_receive(sub.user),
            'created_at': sub.created_at,
            'last_sent_at': sub.last_sent_at,
            'last_error': sub.last_error,
        })
    roles = []
    for role in Role.objects.order_by('name'):
        perms = get_role_permissions_by_code(role.code) or {}
        tasks_perm = perms.get('tasks') or {}
        roles.append({
            'code': role.code,
            'name': role.name,
            'allowed': bool((perms.get(PUSH_MODULE) or {}).get('view')),
            # Cùng luật allowed_categories: chỉ nhận việc giao cho chính mình.
            'only_mine': role.code in SCOPED_ROLES
            or not (tasks_perm.get('view') and tasks_perm.get('view_all')),
        })
    return {
        'available': True,
        'enabled': row.enabled,
        'default_categories': default_categories(),
        'contact': row.contact,
        'categories': [{'key': k, 'label': v} for k, v in WebPushSubscription.CATEGORY_CHOICES],
        'updated_by': row.updated_by,
        'updated_at': row.updated_at,
        'devices': devices,
        'device_count': len(devices),
        'user_count': len(users),
        'roles': roles,
    }


def apply_settings(data: dict, actor) -> None:
    row = get_settings()
    if row is None:
        raise RuntimeError('not_migrated')
    if 'enabled' in data:
        row.enabled = bool(data.get('enabled'))
    if 'default_categories' in data:
        values = data.get('default_categories')
        if not isinstance(values, list):
            raise ValueError('Nhóm tin mặc định phải là danh sách')
        row.default_categories = normalize_categories(values)
    if 'contact' in data:
        contact = str(data.get('contact') or '').strip()[:200]
        if contact and not ('@' in contact or contact.startswith('https://')):
            raise ValueError('Liên hệ phải là email hoặc địa chỉ https://')
        row.contact = contact
    row.updated_by = getattr(actor, 'username', '') or ''
    row.save()
