"""
URL configuration for maintenance_ops project.
"""
from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from django.views.static import serve
from django.views.decorators.csrf import csrf_exempt
from django.http import Http404, FileResponse, HttpResponse
from urllib.parse import unquote
import os
import mimetypes

@csrf_exempt
def serve_media_unicode(request, path):
    """
    Custom view to serve media files with proper Unicode filename handling.
    Works correctly on Windows with Unicode filenames.
    """
    import logging
    logger = logging.getLogger(__name__)
    
    try:
        logger.info(f"serve_media_unicode called with path: {path}")
        
        # Decode URL-encoded path (handles %C4%90%E1%BB%A3t_7.pdf -> Đợt_7.pdf)
        decoded_path = unquote(path)
        logger.info(f"Decoded path: {decoded_path}")
        
        # Build full file path
        media_root = str(settings.MEDIA_ROOT)
        logger.info(f"MEDIA_ROOT: {media_root}")
        
        # Use os.path.join to handle path separators correctly
        file_path = os.path.join(media_root, decoded_path)
        logger.info(f"File path before normpath: {file_path}")
        
        # Normalize path (handles .. and . correctly)
        file_path = os.path.normpath(file_path)
        media_root_norm = os.path.normpath(media_root)
        logger.info(f"File path after normpath: {file_path}")
        logger.info(f"Media root norm: {media_root_norm}")
        
        # Security check: ensure file is within MEDIA_ROOT
        if not file_path.startswith(media_root_norm):
            logger.warning(f"Security check failed: {file_path} does not start with {media_root_norm}")
            raise Http404("File not found")
        
        # Check if file exists (works with Unicode filenames on Windows)
        if not os.path.exists(file_path):
            logger.warning(f"File does not exist: {file_path}")
            # Try to list directory to see what files are there
            dir_path = os.path.dirname(file_path)
            if os.path.exists(dir_path):
                try:
                    files = os.listdir(dir_path)
                    logger.info(f"Files in directory {dir_path}: {files}")
                except Exception as e:
                    logger.error(f"Error listing directory: {e}")
            raise Http404("File not found")
        
        if not os.path.isfile(file_path):
            logger.warning(f"Path is not a file: {file_path}")
            raise Http404("File not found")
        
        logger.info(f"File found: {file_path}")
        
        # Determine content type
        content_type, encoding = mimetypes.guess_type(file_path)
        if content_type is None:
            content_type = 'application/octet-stream'
        
        # Open file in binary mode
        file_handle = open(file_path, 'rb')
        
        # Create response
        response = FileResponse(file_handle, content_type=content_type)
        
        # Set Content-Disposition header
        filename = os.path.basename(file_path)
        # Encode filename for Content-Disposition header (RFC 5987)
        from urllib.parse import quote as url_quote
        filename_encoded = url_quote(filename.encode('utf-8'))
        disposition_type = 'inline' if (content_type.startswith('application/pdf') or content_type.startswith('image/')) else 'attachment'
        response['Content-Disposition'] = f'{disposition_type}; filename="{filename}"; filename*=UTF-8\'\'{filename_encoded}'
        
        # Add CORS headers
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
        
        return response
        
    except Http404:
        raise
    except Exception as e:
        import logging
        logger = logging.getLogger(__name__)
        logger.error(f"Error serving media file {path}: {e}", exc_info=True)
        raise Http404("File not found")

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/', include('app.urls')),
]

# Serve media files
# Use custom view to handle Unicode filenames correctly on Windows
media_root = getattr(settings, 'MEDIA_ROOT', None)
if media_root:
    urlpatterns += [
        re_path(
            r'^media/(?P<path>.*)$',
            serve_media_unicode,
            name='media'
        ),
    ]