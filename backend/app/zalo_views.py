"""Trang Hệ thống → Telegram, tab Zalo (thử nghiệm). Quyền module system_telegram: GET = Xem, còn lại = Sửa."""
import logging

from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasModulePermission, user_has_module_action
from .services import zalo_service as zs

logger = logging.getLogger(__name__)

NOT_READY = {'detail': 'Chưa có bảng dữ liệu Zalo — chạy migrate (docker compose run --rm migrator).'}


def _row_or_error():
    row = zs.get_settings()
    if row is None:
        return None, Response(NOT_READY, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    return row, None


def _payload(request, row):
    return zs.settings_payload(row, can_edit=user_has_module_action(request.user, 'system_telegram', 'edit'))


def _bad(exc):
    return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class ZaloSettingsView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        row = zs.get_settings()
        return Response(_payload(request, row))

    def put(self, request):
        row, error = _row_or_error()
        if error:
            return error
        data = request.data if isinstance(request.data, dict) else {}
        try:
            row = zs.apply_settings(row, data)
        except ValueError as exc:
            return _bad(exc)
        changed = [key for key in ('bot_token', 'is_active') if key in data]
        if changed:
            try:
                from .models import ActivityLog
                ActivityLog.log(action='update', module='system_telegram', object_name='Cài đặt bot Zalo',
                                object_id=1, description='Đổi: ' + ', '.join(changed))
            except Exception:
                logger.warning('zalo settings audit failed', exc_info=True)
        payload = _payload(request, row)
        payload['token_changed'] = bool(getattr(row, 'token_changed', False))
        return Response(payload)


class ZaloCheckView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        row, error = _row_or_error()
        if error:
            return error
        try:
            result = zs.check_bot(row)
        except zs.ZaloError as exc:
            return Response({'detail': str(exc), **_payload(request, zs.get_settings())},
                            status=status.HTTP_400_BAD_REQUEST)
        return Response({**_payload(request, row), 'me': result['me'], 'webhook': result['webhook'],
                         'ms': result['ms']})


class ZaloWebhookAdminView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        row, error = _row_or_error()
        if error:
            return error
        action = (request.data.get('action') or '').strip() if isinstance(request.data, dict) else ''
        handler = {'set': zs.set_webhook, 'delete': zs.delete_webhook, 'test': zs.test_webhook}.get(action)
        if handler is None:
            return _bad('action phải là set, delete hoặc test')
        try:
            result = handler(row)
        except zs.ZaloError as exc:
            return _bad(exc)
        return Response({**result, **_payload(request, row)})


class ZaloChatsView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        _, error = _row_or_error()
        if error:
            return error
        return Response({'results': zs.chats_payload()})


class ZaloPollView(APIView):
    """Lấy tin mới bằng tay (khi poller chưa chạy). Poller đang chạy thì không gọi song song."""

    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        _, error = _row_or_error()
        if error:
            return error
        if zs.poller_alive():
            return Response({'detail': 'Máy chủ đang tự nhận tin Zalo — không cần lấy tay.'},
                            status=status.HTTP_409_CONFLICT)
        result = zs.poll_once(timeout=1)
        if result.get('mode') in ('network', 'error'):
            return _bad(result.get('error'))
        return Response(result)


class ZaloTestSendView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        row, error = _row_or_error()
        if error:
            return error
        data = request.data if isinstance(request.data, dict) else {}
        try:
            result = zs.send_test(row, str(data.get('chat_id') or ''), str(data.get('kind') or ''),
                                  count=data.get('count'), url=str(data.get('url') or '').strip())
        except (ValueError, TypeError) as exc:
            return _bad(exc)
        return Response(result)


class ZaloLogView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        _, error = _row_or_error()
        if error:
            return error
        params = request.query_params
        try:
            limit = min(100, max(1, int(params.get('limit') or 50)))
            offset = max(0, int(params.get('offset') or 0))
        except (TypeError, ValueError):
            limit, offset = 50, 0
        return Response(zs.logs_payload(
            limit, offset, (params.get('chat_id') or '').strip()[:128],
            direction=(params.get('direction') or '').strip(),
            status=(params.get('status') or '').strip(),
            q=(params.get('q') or '').strip()[:100],
            day_from=parse_date(params.get('from') or ''),
            day_to=parse_date(params.get('to') or ''),
        ))


class ZaloWebhookView(APIView):
    """Zalo đẩy update về đây. Không JWT: chỉ tin header secret do setWebhook đặt."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def post(self, request):
        from . import webhook_guard

        ip = webhook_guard.client_ip(request)
        if webhook_guard.is_blocked('zalo', ip):
            return Response({'detail': 'Too many requests'}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        row = zs.get_settings()
        if row is None or not zs.verify_webhook_secret(row, request.headers.get('X-Bot-Api-Secret-Token')):
            if webhook_guard.record_failure('zalo', ip):
                logger.warning('zalo webhook rejected from %s', ip)
            return Response({'detail': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        update = request.data if isinstance(request.data, dict) else {}
        try:
            if row.is_active:
                # Có thể là một update hoặc {result: ...} — nhận cả hai.
                for item in zs._events(update.get('result') if 'result' in update else update):
                    zs.handle_update(row, item)
        except Exception:
            logger.exception('zalo webhook handling failed')
        return Response({'ok': True})
