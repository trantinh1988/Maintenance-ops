"""Helpers for resolving project task document file paths and public URLs."""
import logging
import mimetypes
import os
from urllib.parse import urlparse

from django.conf import settings

logger = logging.getLogger(__name__)


def _media_root() -> str:
    return str(settings.MEDIA_ROOT)


def _normalize_media_relative_path(value: str) -> str | None:
    """Strip /media/ prefix and return a safe relative path under MEDIA_ROOT."""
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
    if not rel or '..' in rel.split('/'):
        return None
    return rel


def _find_file_by_basename(basename: str) -> str | None:
    if not basename or basename in ('.', '..'):
        return None
    media_root = _media_root()
    if not os.path.isdir(media_root):
        return None

    preferred_roots = [
        os.path.join(media_root, 'project_files'),
        os.path.join(media_root, 'project_tasks'),
        os.path.join(media_root, 'construction_work_files'),
        media_root,
    ]
    seen = set()
    for search_root in preferred_roots:
        if not os.path.isdir(search_root) or search_root in seen:
            continue
        seen.add(search_root)
        for root, _, files in os.walk(search_root):
            if basename in files:
                return os.path.join(root, basename)
    return None


def resolve_project_document_path(doc) -> str | None:
    """Return absolute filesystem path to the document file, or None."""
    media_root = _media_root()

    if doc.file:
        try:
            path = doc.file.path
            if path and os.path.isfile(path):
                return path
        except (ValueError, AttributeError):
            pass
        if doc.file.name:
            path = os.path.normpath(os.path.join(media_root, doc.file.name))
            if os.path.isfile(path):
                return path

    url = (doc.url or '').strip()
    if url.startswith(('http://', 'https://')):
        return None

    rel = _normalize_media_relative_path(url)
    if rel:
        path = os.path.normpath(os.path.join(media_root, rel))
        if os.path.isfile(path):
            return path

    for candidate in (doc.name, url):
        if not candidate:
            continue
        basename = os.path.basename(str(candidate).strip())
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


def build_document_download_response(doc, inline: bool = False):
    """Return a FileResponse for the document, or None if file not found."""
    from django.http import FileResponse, Http404
    from urllib.parse import quote as url_quote

    path = resolve_project_document_path(doc)
    if not path or not os.path.isfile(path):
        raise Http404('File not found')

    content_type, _ = mimetypes.guess_type(path)
    if content_type is None:
        content_type = 'application/octet-stream'

    filename = os.path.basename(path)
    filename_encoded = url_quote(filename)
    disposition = 'inline' if inline else 'attachment'
    if inline and not (
        content_type.startswith('application/pdf') or content_type.startswith('image/')
    ):
        disposition = 'attachment'

    response = FileResponse(open(path, 'rb'), content_type=content_type)
    response['Content-Disposition'] = (
        f'{disposition}; filename="{filename}"; filename*=UTF-8\'\'{filename_encoded}'
    )
    return response
