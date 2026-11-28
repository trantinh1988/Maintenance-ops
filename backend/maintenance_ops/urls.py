"""
URL configuration for maintenance_ops project.
"""
from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.views.decorators.csrf import csrf_exempt
from django.http import Http404, FileResponse
from urllib.parse import unquote, quote as url_quote
import os
import logging

logger = logging.getLogger(__name__)


@csrf_exempt
def serve_media_unicode(request, path):
    """
    Fallback view for media files when nginx cannot resolve the path (Unicode edge cases).
    Production should serve /media/ directly from nginx; this route is rarely hit.
    """
    if request.method == 'OPTIONS':
        response = FileResponse(b'')
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
        response['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
        return response

    try:
        decoded_path = unquote(path)
        media_root = str(settings.MEDIA_ROOT)
        file_path = os.path.normpath(os.path.join(media_root, decoded_path))
        media_root_norm = os.path.normpath(media_root)

        if not file_path.startswith(media_root_norm + os.sep):
            raise Http404("File not found")

        # Backup DB chỉ tải qua API admin (backup_views) — không phục vụ qua /media/
        relative = os.path.relpath(file_path, media_root_norm).replace(os.sep, '/')
        if relative == 'backups' or relative.startswith('backups/'):
            raise Http404("File not found")

        if not os.path.isfile(file_path):
            logger.warning("Media file not found: %s", file_path)
            raise Http404("File not found")

        # SVG / HTML / XML chạy được script → octet-stream + tải xuống (app/project_document_utils.py)
        from app.project_document_utils import INLINE_SAFE_TYPES, safe_content_type

        content_type = safe_content_type(file_path)
        response = FileResponse(open(file_path, 'rb'), content_type=content_type)
        response['X-Content-Type-Options'] = 'nosniff'

        filename = os.path.basename(file_path)
        filename_encoded = url_quote(filename)
        disposition_type = 'inline' if content_type in INLINE_SAFE_TYPES else 'attachment'
        response['Content-Disposition'] = (
            f'{disposition_type}; filename="{filename}"; filename*=UTF-8\'\'{filename_encoded}'
        )
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'

        return response

    except Http404:
        raise
    except Exception as e:
        logger.error("Error serving media file %s: %s", path, e, exc_info=True)
        raise Http404("File not found")


urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('app.urls')),
]

handler404 = 'maintenance_ops.error_handlers.handler404'
handler500 = 'maintenance_ops.error_handlers.handler500'

media_root = getattr(settings, 'MEDIA_ROOT', None)
if media_root:
    urlpatterns += [
        re_path(
            r'^media/(?P<path>.*)$',
            serve_media_unicode,
            name='media',
        ),
    ]
