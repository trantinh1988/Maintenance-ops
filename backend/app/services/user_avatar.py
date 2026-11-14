"""Ảnh đại diện tài khoản (Thông tin cá nhân → ảnh đại diện).

- Mỗi tài khoản đăng nhập tự đổi / gỡ ảnh của chính mình (`users/me/avatar/`).
- Nhận PNG / JPEG / WEBP ≤ 5 MB, cắt vuông giữa ảnh, thu ≤ 256 px, lưu WEBP trong CSDL (nằm trong backup).
  Không nhận SVG (có thể chứa script).
- Ảnh phục vụ ở `public/avatar/<user_id>/<version>/` không cần JWT (thẻ <img> không gửi header);
  `version` là mã băm 16 ký tự chỉ lộ qua API đã đăng nhập, sai mã = 404.
- Chưa migrate (bảng chưa có) → coi như chưa có ảnh, không lỗi.
"""
import hashlib
import io
import logging

logger = logging.getLogger(__name__)

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_SOURCE_PIXELS = 40_000_000
AVATAR_SIDE = 256
ALLOWED_FORMATS = {'PNG', 'JPEG', 'WEBP'}
AVATAR_PATH = '/api/public/avatar/{user_id}/{version}/'


class AvatarError(ValueError):
    pass


def table_ready():
    from django.db import connection
    from app.models import UserAvatar

    try:
        return UserAvatar._meta.db_table in connection.introspection.table_names()
    except Exception:
        logger.exception('avatar table check failed')
        return False


def avatar_url(user_id, version):
    if not user_id or not version:
        return None
    return AVATAR_PATH.format(user_id=user_id, version=version)


def versions_for(user_ids=None):
    """{user_id: version}; không đọc cột ảnh. Bảng chưa có → {}."""
    from app.models import UserAvatar

    if not table_ready():
        return {}
    qs = UserAvatar.objects.all()
    if user_ids is not None:
        qs = qs.filter(user_id__in=list(user_ids))
    return dict(qs.values_list('user_id', 'version'))


def normalize(raw):
    """Ảnh tải lên → WEBP vuông ≤ 256 px. Lỗi = AvatarError (thông báo tiếng Việt)."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    if not raw:
        raise AvatarError('Chưa chọn ảnh.')
    if len(raw) > MAX_UPLOAD_BYTES:
        raise AvatarError('Ảnh tối đa 5 MB.')
    try:
        probe = Image.open(io.BytesIO(raw))
        fmt = probe.format
        width, height = probe.size
        probe.verify()
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise AvatarError('File không phải ảnh PNG / JPG / WEBP hợp lệ.')
    if fmt not in ALLOWED_FORMATS:
        raise AvatarError('Chỉ nhận ảnh PNG, JPG hoặc WEBP.')
    if width * height > MAX_SOURCE_PIXELS:
        raise AvatarError('Ảnh quá lớn (tối đa 40 megapixel).')

    image = Image.open(io.BytesIO(raw))
    image.load()
    image = ImageOps.exif_transpose(image)  # ảnh chụp điện thoại: xoay đúng chiều
    has_alpha = image.mode in ('RGBA', 'LA', 'PA') or (image.mode == 'P' and 'transparency' in image.info)
    image = image.convert('RGBA' if has_alpha else 'RGB')
    image = ImageOps.fit(image, (min(AVATAR_SIDE, *image.size),) * 2, Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, format='WEBP', quality=85, method=6)
    return out.getvalue()


def set_avatar(user, raw):
    from app.models import UserAvatar

    if not table_ready():
        raise AvatarError('Máy chủ chưa cập nhật CSDL cho ảnh đại diện. Báo quản trị viên chạy migrate.')
    data = normalize(raw)
    version = hashlib.sha256(data + str(user.pk).encode()).hexdigest()[:16]
    UserAvatar.objects.update_or_create(user=user, defaults={'image': data, 'version': version})
    return avatar_url(user.pk, version)


def clear_avatar(user):
    from app.models import UserAvatar

    if table_ready():
        UserAvatar.objects.filter(user=user).delete()


def avatar_bytes(user_id, version):
    """bytes ảnh khi đúng user + version, không thì None."""
    from app.models import UserAvatar

    if not version or not table_ready():
        return None
    row = UserAvatar.objects.filter(user_id=user_id, version=version).only('image').first()
    return bytes(row.image) if row is not None else None


def urls_for(user_ids):
    """{user_id: avatar_url} cho các id hỏi (bỏ người chưa có ảnh).

    Hồ sơ nhân viên (không đăng nhập) lấy ảnh của tài khoản đăng nhập trỏ tới nó (`staff_profile`) —
    cùng luật `UserSerializer.avatar_url`. Dùng cho cột Phụ trách / nhân viên của các danh sách.
    """
    from app.models import User

    ids = {int(i) for i in user_ids if i}
    if not ids or not table_ready():
        return {}
    accounts = dict(
        User.objects.filter(staff_profile_id__in=ids).values_list('staff_profile_id', 'id')
    )
    versions = versions_for(ids | set(accounts.values()))
    out = {}
    for uid in ids:
        if uid in versions:
            out[uid] = avatar_url(uid, versions[uid])
        elif accounts.get(uid) in versions:
            out[uid] = avatar_url(accounts[uid], versions[accounts[uid]])
    return out
