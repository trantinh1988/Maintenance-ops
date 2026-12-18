"""Trang Hệ thống → Telegram."""
import logging
from datetime import datetime

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import status

from django.utils.dateparse import parse_date

from .models import TelegramMessageLog
from .permissions import HasModulePermission, user_has_module_action
from .services.telegram_health import build_health, hint_for
from .services.telegram_service import (
    apply_settings,
    check_bot,
    get_settings,
    refresh_next_run,
    run_due_digest,
    settings_payload,
)

logger = logging.getLogger(__name__)

KIND_LABEL = dict(TelegramMessageLog.KIND_CHOICES)
STATUS_LABEL = dict(TelegramMessageLog.STATUS_CHOICES)


# Trường cài đặt ghi vào nhật ký khi đổi (không ghi giá trị token).
AUDIT_FIELDS = (
    'is_active', 'send_time', 'send_target', 'app_base_url',
    'notify_maintenance', 'notify_repair', 'notify_incident', 'notify_construction', 'notify_project',
    'notify_lead', 'notify_executor', 'incident_immediate', 'repair_immediate', 'construction_immediate',
    'maintenance_immediate', 'project_immediate', 'notify_on_change', 'notify_warehouse',
    'warehouse_reminder', 'alert_enabled', 'alert_user_ids', 'alert_disk_percent',
)


def _payload(request, row):
    return settings_payload(row, can_edit=user_has_module_action(request.user, 'system_telegram', 'edit'))


def _audit_settings(before, after, token_changed):
    changed = [key for key in AUDIT_FIELDS if before.get(key) != after.get(key)]
    if token_changed:
        changed.append('bot_token')
    if not changed:
        return
    try:
        from .models import ActivityLog
        ActivityLog.log(
            action='update',
            module='system_telegram',
            object_name='Cài đặt Telegram',
            object_id=1,
            description='Đổi: ' + ', '.join(changed),
        )
    except Exception:
        logger.warning('telegram settings audit failed', exc_info=True)


class TelegramSettingsView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        row = get_settings()
        if row.is_active and not row.next_run:
            refresh_next_run(row)
        return Response(_payload(request, row))

    def put(self, request):
        row = get_settings()
        data = request.data if isinstance(request.data, dict) else {}
        if 'send_time' in data and data.get('send_time'):
            try:
                datetime.strptime(str(data['send_time']).strip()[:5], '%H:%M')
            except ValueError:
                return Response({'detail': 'Giờ gửi phải là HH:mm'}, status=status.HTTP_400_BAD_REQUEST)
        before = settings_payload(row)
        try:
            row = apply_settings(row, data)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            logger.exception('telegram settings save failed')
            return Response({'detail': 'Không lưu được cài đặt Telegram'}, status=status.HTTP_400_BAD_REQUEST)
        payload = _payload(request, row)
        token_changed = bool(getattr(row, 'token_changed', False))
        _audit_settings(before, payload, token_changed)
        payload['token_changed'] = token_changed
        payload['token_cleared'] = bool(getattr(row, 'token_cleared', False))
        return Response(payload)


class TelegramCheckView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        row = get_settings()
        try:
            result = check_bot(row)
        except Exception as exc:
            row.bot_ok = False
            row.bot_checked_at = None
            row.save(update_fields=['bot_ok', 'bot_checked_at', 'updated_at'])
            return Response({'detail': str(exc), **_payload(request, get_settings())}, status=status.HTTP_400_BAD_REQUEST)
        payload = _payload(request, get_settings())
        payload['bot_name'] = result.get('first_name') or ''
        return Response(payload)


class TelegramSendNowView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        try:
            result = run_due_digest(force=True)
        except Exception as exc:
            logger.exception('telegram send now failed')
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


class TelegramLogView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        try:
            limit = min(100, max(1, int(request.query_params.get('limit') or 50)))
        except (TypeError, ValueError):
            limit = 50
        try:
            offset = max(0, int(request.query_params.get('offset') or 0))
        except (TypeError, ValueError):
            offset = 0
        qs = TelegramMessageLog.objects.all()
        params = request.query_params
        kind = (params.get('kind') or '').strip()
        if kind:
            qs = qs.filter(kind=kind)
        result = (params.get('status') or '').strip()
        if result in STATUS_LABEL:
            qs = qs.filter(status=result)
        source_type = (params.get('source_type') or '').strip()
        if source_type:
            qs = qs.filter(source_type=source_type)
        # Kênh: tin gửi qua Zalo ghi «[Zalo] …» trong detail (telegram_service._deliver, zalo_actions).
        channel = (params.get('channel') or '').strip()
        if channel == 'telegram':
            qs = qs.exclude(detail__startswith='[Zalo]')
        elif channel == 'zalo':
            qs = qs.filter(detail__startswith='[Zalo]')
        search = (params.get('q') or '').strip()[:100]
        if search:
            from django.db.models import Q
            qs = qs.filter(Q(recipient_name__icontains=search) | Q(detail__icontains=search))
        day_from = parse_date(params.get('from') or '')
        day_to = parse_date(params.get('to') or '')
        if day_from:
            qs = qs.filter(created_at__date__gte=day_from)
        if day_to:
            qs = qs.filter(created_at__date__lte=day_to)
        total = qs.count()
        rows = []
        for item in qs[offset:offset + limit]:
            rows.append({
                'id': item.id,
                'recipient_name': item.recipient_name,
                'source_type': item.source_type,
                'source_id': item.source_id,
                'work_date': item.work_date.isoformat() if item.work_date else None,
                'kind': item.kind,
                'kind_label': KIND_LABEL.get(item.kind, item.kind),
                'status': item.status,
                'status_label': STATUS_LABEL.get(item.status, item.status),
                'detail': item.detail,
                'hint': hint_for(item.detail) if item.status == TelegramMessageLog.STATUS_FAILED else '',
                'created_at': item.created_at.isoformat() if item.created_at else None,
            })
        return Response({'count': total, 'results': rows})


class TelegramAlertTestView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        from .services.system_alerts import send_test_alert

        try:
            return Response(send_test_alert())
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class TelegramHealthView(APIView):
    """Tab Giám sát: tình trạng nhận update, tin 7 ngày, lỗi gần đây, nhân viên chưa liên kết. Quyền Xem."""

    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        from .services.telegram_cleanup import summary as cleanup_summary

        payload = build_health()
        try:
            payload['cleanup'] = cleanup_summary()
        except Exception:
            logger.warning('telegram cleanup summary failed', exc_info=True)
            payload['cleanup'] = None
        return Response(payload)


class TelegramCleanupView(APIView):
    """Tự dọn tin khi việc hoàn thành (tab Gửi việc). GET = Xem, PUT = Sửa. None = chưa migrate."""

    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        from .services.telegram_cleanup import settings_payload as cleanup_payload

        return Response({'settings': cleanup_payload()})

    def put(self, request):
        from .services.telegram_cleanup import apply_settings as cleanup_apply, settings_payload as cleanup_payload

        data = request.data if isinstance(request.data, dict) else {}
        try:
            row = cleanup_apply(data)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        payload = cleanup_payload(row)
        try:
            from .models import ActivityLog
            ActivityLog.log(
                action='update', module='system_telegram', object_name='Tự dọn tin Telegram', object_id=1,
                description=f'Bật: {payload["is_active"]} · loại: {", ".join(payload["kinds"]) or "—"} · '
                            f'cách: {payload["mode"]} · xóa ảnh đã lưu: {payload["delete_user_media"]}',
            )
        except Exception:
            logger.warning('telegram cleanup audit failed', exc_info=True)
        return Response({'settings': payload})


class TelegramReminderView(APIView):
    """Nhắc việc qua bot (mục Gửi việc). GET = Xem, PUT = Sửa. settings None = chưa migrate."""

    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        from .services.telegram_reminders import settings_payload as reminder_payload

        return Response({'settings': reminder_payload()})

    def put(self, request):
        from .services.telegram_reminders import apply_settings as reminder_apply, settings_payload as reminder_payload

        data = request.data if isinstance(request.data, dict) else {}
        try:
            row = reminder_apply(data)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        payload = reminder_payload(row)
        try:
            from .models import ActivityLog
            ActivityLog.log(
                action='update', module='system_telegram', object_name='Nhắc việc qua bot', object_id=1,
                description=f'Nhắc bắt đầu: {payload["start_enabled"]} (+{payload["start_delay_minutes"]} phút) · '
                            f'báo quản lý: {payload["escalate_enabled"]} · cuối ngày: {payload["day_end_enabled"]} '
                            f'({payload["day_end_time"]}) · loại: {", ".join(payload["kinds"]) or "cả 5"}',
            )
        except Exception:
            logger.warning('telegram reminder audit failed', exc_info=True)
        return Response({'settings': payload})


class TelegramWatchersView(APIView):
    """Người nhận giám sát. GET = Xem, PUT = Sửa (thay toàn bộ danh sách)."""

    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        from .services.telegram_watch import watcher_payload

        return Response(watcher_payload(can_edit=user_has_module_action(request.user, 'system_telegram', 'edit')))

    def put(self, request):
        from .services.telegram_watch import save_watchers

        rows = request.data.get('watchers') if isinstance(request.data, dict) else None
        try:
            payload = save_watchers(rows if rows is not None else [])
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        try:
            from .models import ActivityLog
            ActivityLog.log(
                action='update', module='system_telegram', object_name='Người nhận giám sát', object_id=1,
                description=f'{len(payload["watchers"])} người giám sát',
            )
        except Exception:
            logger.warning('telegram watchers audit failed', exc_info=True)
        return Response(payload)


class TelegramWatcherTestView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def post(self, request):
        from .models import User
        from .services.telegram_watch import send_test

        user = User.objects.filter(pk=request.data.get('user_id') or 0).first()
        if user is None:
            return Response({'detail': 'Không tìm thấy người nhận'}, status=status.HTTP_404_NOT_FOUND)
        try:
            return Response(send_test(user))
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class TelegramWebhookAdminView(APIView):
    """Trạng thái / bật / tắt webhook. GET = Xem, POST = Sửa."""

    permission_classes = [HasModulePermission]
    module_key = 'system_telegram'

    def get(self, request):
        from .services.telegram_actions import webhook_info

        try:
            return Response(webhook_info(get_settings()))
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    def post(self, request):
        from .services.telegram_actions import delete_webhook, set_webhook

        action = (request.data.get('action') or '').strip() if isinstance(request.data, dict) else ''
        handler = {'set': set_webhook, 'delete': delete_webhook}.get(action)
        if handler is None:
            return Response({'detail': 'action phải là set hoặc delete'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            return Response(handler(get_settings()))
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class TelegramWebhookView(APIView):
    """Telegram đẩy update về đây. Không dùng JWT: chỉ tin header secret do setWebhook đặt."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def post(self, request):
        from . import webhook_guard
        from .services.telegram_actions import handle_update, verify_webhook_secret

        ip = webhook_guard.client_ip(request)
        if webhook_guard.is_blocked('telegram', ip):
            return Response({'detail': 'Too many requests'}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        row = get_settings()
        if not verify_webhook_secret(row, request.headers.get('X-Telegram-Bot-Api-Secret-Token')):
            if webhook_guard.record_failure('telegram', ip):
                logger.warning('telegram webhook rejected: bad secret from %s', ip)
            return Response({'detail': 'Forbidden'}, status=status.HTTP_403_FORBIDDEN)
        update = request.data if isinstance(request.data, dict) else {}
        # Luôn trả 200 khi đã xác thực, để Telegram không gửi lại; lỗi xử lý chỉ ghi log.
        handle_update(row, update)
        return Response({'ok': True})
