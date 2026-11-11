"""Thông báo đẩy (Web Push) — đăng ký thiết bị của chính người dùng.

- `GET  /api/push/config/`                 khóa công khai VAPID + các nhóm nhận.
- `GET  /api/push/subscription/?endpoint=` thiết bị này đã đăng ký chưa, nhóm đang nhận.
- `POST /api/push/subscription/`           {endpoint, keys: {p256dh, auth}, categories, label}.
- `DELETE /api/push/subscription/`         {endpoint} — tắt trên thiết bị này (cũng gọi khi đăng xuất).
- `POST /api/push/test/`                   {endpoint} — gửi thử tới thiết bị này.
- `GET / PUT /api/system/push/`            Hệ thống → Cài đặt (module `system_settings`): bật / tắt,
  nhóm tin mặc định, liên hệ, danh sách thiết bị. `DELETE /api/system/push/devices/<id>/` gỡ một thiết bị.

Ai được nhận = ô «Thông báo đẩy» (module `web_push`) trên ma trận Vai trò.

Chỉ chạm thiết bị của chính mình; gửi theo luật quyền của chuông (services/web_push.py).
"""
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import WebPushSubscription
from app.permissions import HasModulePermission
from app.services import web_push

NOT_MIGRATED = 'Máy chủ chưa cập nhật CSDL cho thông báo đẩy. Báo quản trị viên chạy migrate.'


def _endpoint(request):
    value = request.data.get('endpoint') if request.method != 'GET' else request.query_params.get('endpoint')
    return str(value or '').strip()


def _serialize(sub):
    if sub is None:
        return {'subscribed': False, 'categories': web_push.default_categories()}
    return {
        'subscribed': True,
        'categories': sub.categories or [],
        'label': sub.label,
        'last_sent_at': sub.last_sent_at,
        'last_error': sub.last_error,
    }


class PushConfigView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        available = web_push.get_settings() is not None
        enabled = web_push.push_enabled()
        allowed = web_push.user_can_receive(request.user)
        # Chỉ hiện nhóm tin vai trò này được nhận (kỹ thuật viên… = chỉ «Việc giao cho tôi»).
        keys = web_push.allowed_categories(request.user)
        defaults = [key for key in web_push.default_categories() if key in keys] or keys[:1]
        return Response({
            'available': available,
            'enabled': enabled,
            'allowed': allowed,
            'public_key': web_push.public_key_b64(),
            'categories': [
                {'key': key, 'label': label}
                for key, label in WebPushSubscription.CATEGORY_CHOICES
                if key in keys
            ],
            'only_mine': keys == [WebPushSubscription.CATEGORY_MINE],
            'defaults': defaults,
            'devices': WebPushSubscription.objects.filter(user=request.user).count() if available else 0,
        })


class PushSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if web_push.get_settings() is None:
            return Response(_serialize(None))
        return Response(_serialize(web_push.find_subscription(request.user, _endpoint(request))))

    def post(self, request):
        keys = request.data.get('keys') or {}
        categories = request.data.get('categories')
        if categories is not None and not isinstance(categories, list):
            return Response({'detail': 'categories phải là danh sách'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            sub = web_push.save_subscription(
                request.user,
                endpoint=_endpoint(request),
                p256dh=str(keys.get('p256dh') or ''),
                auth=str(keys.get('auth') or ''),
                categories=categories,
                label=request.data.get('label') or '',
            )
        except PermissionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except (ValueError, TypeError) as exc:
            return Response({'detail': str(exc) or 'Dữ liệu không hợp lệ'}, status=status.HTTP_400_BAD_REQUEST)
        return Response(_serialize(sub))

    def delete(self, request):
        # Luôn cho tắt, kể cả khi đã bị thu quyền.
        if web_push.get_settings() is None:
            return Response(_serialize(None))
        sub = web_push.find_subscription(request.user, _endpoint(request))
        if sub is not None:
            sub.delete()
        return Response(_serialize(None))


class PushTestView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not web_push.push_enabled() or not web_push.user_can_receive(request.user):
            return Response({'detail': 'Bạn chưa được nhận thông báo đẩy'}, status=status.HTTP_403_FORBIDDEN)
        sub = web_push.find_subscription(request.user, _endpoint(request))
        if sub is None:
            return Response({'detail': 'Thiết bị này chưa bật thông báo'}, status=status.HTTP_404_NOT_FOUND)
        result = web_push.send_to_subscription(sub, {
            'title': 'Thông báo thử',
            'body': 'Thiết bị này đã nhận được thông báo từ hệ thống bảo trì.',
            'url': '/',
            'tag': 'push-test',
        }, urgency='high')
        if result.ok:
            return Response({'ok': True})
        return Response(
            {'ok': False, 'detail': result.error or 'Gửi không thành công', 'gone': result.gone},
            status=status.HTTP_502_BAD_GATEWAY,
        )


class SystemPushSettingsView(APIView):
    """Hệ thống → Cài đặt → Thông báo đẩy. GET = Xem, PUT = Sửa (module system_settings)."""

    permission_classes = [HasModulePermission]
    module_key = 'system_settings'
    module_method_actions = {'PUT': 'edit'}

    def get(self, request):
        return Response(web_push.settings_payload())

    def put(self, request):
        if web_push.get_settings() is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        data = request.data if isinstance(request.data, dict) else {}
        try:
            web_push.apply_settings(data, request.user)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        from app.models import ActivityLog

        try:
            ActivityLog.log(
                action='update', module='system_settings', object_name='Thông báo đẩy',
                description='Cập nhật ' + ', '.join(sorted(k for k in data if k in ('enabled', 'default_categories', 'contact'))),
                user=request.user,
            )
        except Exception:
            pass
        return Response(web_push.settings_payload())


class SystemPushDeviceView(APIView):
    """Gỡ thiết bị của một người (máy mất, nghỉ việc…). Cần Sửa Cài đặt."""

    permission_classes = [HasModulePermission]
    module_key = 'system_settings'
    module_method_actions = {'DELETE': 'edit'}

    def delete(self, request, device_id):
        if web_push.get_settings() is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        WebPushSubscription.objects.filter(pk=device_id).delete()
        return Response(web_push.settings_payload())
