"""Helpers for resolving project task document file paths and public URLs."""
import logging
import mimetypes
import os
from urllib.parse import urlparse

from django.conf import settings

logger = logging.getLogger(__name__)


def _media_root() -> str:
    return str(settings.MEDIA_ROOT)


# Thư mục tài liệu được phép mở qua API download (đúng `upload_to` của ProjectTaskDocument, ProjectFile,
# ConstructionWorkFile, ResourceFile). 2026-11-28: trước đây `url` / tên tài liệu do người dùng nhập được ghép thẳng
# vào MEDIA_ROOT và tìm theo tên khắp MEDIA_ROOT → tạo tài liệu «Liên kết» tên `backup_<ngày giờ>.zip` là tải được
# bản backup CSDL trong media/backups/.
DOCUMENT_DIRS = ('project_tasks', 'project_files', 'construction_work_files', 'resource_files')


def _inside_document_dirs(path: str) -> bool:
    """`path` (tuyệt đối) nằm trong một thư mục tài liệu cho phép, kể cả sau khi giải symlink."""
    root = os.path.realpath(_media_root())
    real = os.path.realpath(path)
    for folder in DOCUMENT_DIRS:
        base = os.path.join(root, folder)
        if real.startswith(base + os.sep):
            return True
    return False


def _normalize_media_relative_path(value: str) -> str | None:
    """Bỏ tiền tố /media/ và trả đường dẫn tương đối an toàn trong một thư mục tài liệu, không thì None."""
    if not value:
        return None
    rel = value.strip().replace('\\', '/')
    if rel.startswith('http://') or rel.startswith('https://'):
        parsed = urlparse(rel)
        rel = parsed.path or ''
    if rel.startswith('/media/'):
        rel = rel[len('/media/'):]
    elif rel.startswith('media/'):
        rel = rel[len('media/'):]
    rel = rel.lstrip('/')
    parts = rel.split('/')
    if not rel or '\x00' in rel or any(part in ('', '.', '..') for part in parts):
        return None
    if parts[0] not in DOCUMENT_DIRS:
        return None
    return rel


def _find_file_by_basename(basename: str) -> str | None:
    """Dữ liệu cũ (file chuyển chỗ): tìm theo tên trong các thư mục tài liệu — không tìm khắp MEDIA_ROOT."""
    if not basename or basename in ('.', '..'):
        return None
    media_root = _media_root()
    if not os.path.isdir(media_root):
        return None

    for folder in DOCUMENT_DIRS:
        search_root = os.path.join(media_root, folder)
        if not os.path.isdir(search_root):
            continue
        for root, _, files in os.walk(search_root):
            if basename in files:
                found = os.path.join(root, basename)
                if _inside_document_dirs(found):
                    return found
    return None


def resolve_project_document_path(doc) -> str | None:
    """Đường dẫn tuyệt đối tới file của tài liệu, hoặc None. Chỉ trả file nằm trong DOCUMENT_DIRS."""
    media_root = _media_root()

    file_field = getattr(doc, 'file', None)
    if file_field:
        try:
            path = file_field.path
            if path and os.path.isfile(path) and _inside_document_dirs(path):
                return path
        except (ValueError, AttributeError):
            pass
        if file_field.name:
            path = os.path.normpath(os.path.join(media_root, file_field.name))
            if os.path.isfile(path) and _inside_document_dirs(path):
                return path

    url = (getattr(doc, 'url', '') or '').strip()
    if url.startswith(('http://', 'https://')):
        return None

    rel = _normalize_media_relative_path(url)
    if rel:
        path = os.path.normpath(os.path.join(media_root, rel))
        if os.path.isfile(path) and _inside_document_dirs(path):
            return path

    for candidate in (getattr(doc, 'name', ''), url):
        if not candidate:
            continue
        basename = os.path.basename(str(candidate).strip().replace('\\', '/'))
        found = _find_file_by_basename(basename)
        if found:
            return found

    return None


def build_document_public_url(request, doc) -> str | None:
    """Build an absolute or root-relative URL for opening a document in the browser."""
    path = resolve_project_document_path(doc)
    if path:
        rel_path = os.path.relpath(path, _media_root()).replace('\\', '/')
        media_url = f'/media/{rel_path}'
        if request:
            absolute = request.build_absolute_uri(media_url)
            parsed = urlparse(absolute)
            if not parsed.scheme:
                scheme = 'https' if request.is_secure() else 'http'
                return f'{scheme}://{parsed.netloc or request.get_host()}{parsed.path}'
            return absolute
        return media_url

    url = (doc.url or '').strip()
    if not url:
        return None
    if url.startswith(('http://', 'https://')):
        return url

    rel = _normalize_media_relative_path(url)
    if rel:
        path = os.path.normpath(os.path.join(_media_root(), rel))
        if os.path.isfile(path):
            media_url = f'/media/{rel.replace(os.sep, "/")}'
            if request:
                return request.build_absolute_uri(media_url)
            return media_url

    # Bare filename or missing file — do not expose as href.
    return None


# Loại file trình duyệt được mở ngay (xem trước). SVG / HTML / XML chạy được script → luôn tải xuống
# và gửi dạng application/octet-stream để FE không dựng blob text/html (XSS cùng tên miền, 2026-11-28).
INLINE_SAFE_TYPES = {'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'}
ACTIVE_TYPES = {
    'text/html', 'application/xhtml+xml', 'image/svg+xml', 'text/xml', 'application/xml',
    'text/javascript', 'application/javascript', 'application/x-javascript', 'text/xsl',
}


def safe_content_type(path: str) -> str:
    """Content-Type để trả file: loại chạy được script → application/octet-stream."""
    content_type, _ = mimetypes.guess_type(path)
    if not content_type or content_type in ACTIVE_TYPES:
        return 'application/octet-stream'
    return content_type


def build_document_download_response(doc, inline: bool = False):
    """Return a FileResponse for the document, or None if file not found."""
    from django.http import FileResponse, Http404
    from urllib.parse import quote as url_quote

    path = resolve_project_document_path(doc)
    if not path or not os.path.isfile(path):
        raise Http404('File not found')

    content_type = safe_content_type(path)
    filename = os.path.basename(path)
    filename_encoded = url_quote(filename)
    disposition = 'inline' if inline and content_type in INLINE_SAFE_TYPES else 'attachment'

    response = FileResponse(open(path, 'rb'), content_type=content_type)
    response['Content-Disposition'] = (
        f"{disposition}; filename=\"{filename}\"; filename*=UTF-8''{filename_encoded}"
    )
    response['X-Content-Type-Options'] = 'nosniff'
    return response
