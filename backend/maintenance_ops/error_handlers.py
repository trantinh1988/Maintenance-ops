"""
Handler 404/500 khi DEBUG=False.

Không đưa exception message hay stack trace ra client.
Request /api/ nhận JSON; request khác nhận trang HTML ngắn.
"""
import logging

from django.http import HttpResponse, JsonResponse

logger = logging.getLogger(__name__)


def _wants_json(request):
    if request is None:
        return False
    path = getattr(request, 'path', '') or ''
    if path.startswith('/api/'):
        return True
    accept = request.META.get('HTTP_ACCEPT', '')
    return 'application/json' in accept


def handler404(request, exception):
    if _wants_json(request):
        return JsonResponse(
            {'detail': 'Không tìm thấy tài nguyên.', 'code': 'not_found'},
            status=404,
        )
    return HttpResponse(
        '<h1>404</h1><p>Không tìm thấy trang.</p>',
        status=404,
        content_type='text/html; charset=utf-8',
    )


def handler500(request):
    logger.error('Unhandled server error on %s', getattr(request, 'path', ''))
    if _wants_json(request):
        return JsonResponse(
            {
                'detail': 'Lỗi máy chủ nội bộ. Vui lòng thử lại sau.',
                'code': 'server_error',
            },
            status=500,
        )
    return HttpResponse(
        '<h1>500</h1><p>Lỗi máy chủ nội bộ. Vui lòng thử lại sau.</p>',
        status=500,
        content_type='text/html; charset=utf-8',
    )
