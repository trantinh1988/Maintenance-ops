"""Trang Hệ thống → Telegram."""
import logging
from datetime import datetime

from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework import status

from .models import TelegramMessageLog
from .permissions import IsAdminOrManager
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


class TelegramSettingsView(APIView):
    permission_classes = [IsAdminOrManager]

    def get(self, request):
        row = get_settings()
        if row.is_active and not row.next_run:
            refresh_next_run(row)
        return Response(settings_payload(row))

    def put(self, request):
        row = get_settings()
        data = request.data if isinstance(request.data, dict) else {}
        if 'send_time' in data and data.get('send_time'):
            try:
                datetime.strptime(str(data['send_time']).strip()[:5], '%H:%M')
            except ValueError:
                return Response({'detail': 'Giờ gửi phải là HH:mm'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            row = apply_settings(row, data)
        except Exception as exc:
            logger.exception('telegram settings save failed')
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(settings_payload(row))


class TelegramCheckView(APIView):
    permission_classes = [IsAdminOrManager]

    def post(self, request):
        row = get_settings()
        try:
            result = check_bot(row)
        except Exception as exc:
            row.bot_ok = False
            row.bot_checked_at = None
            row.save(update_fields=['bot_ok', 'bot_checked_at', 'updated_at'])
            return Response({'detail': str(exc), **settings_payload(get_settings())}, status=status.HTTP_400_BAD_REQUEST)
        payload = settings_payload(get_settings())
        payload['bot_name'] = result.get('first_name') or ''
        return Response(payload)


class TelegramSendNowView(APIView):
    permission_classes = [IsAdminOrManager]

    def post(self, request):
        try:
            result = run_due_digest(force=True)
        except Exception as exc:
            logger.exception('telegram send now failed')
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)


class TelegramLogView(APIView):
    permission_classes = [IsAdminOrManager]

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
        kind = (request.query_params.get('kind') or '').strip()
        if kind:
            qs = qs.filter(kind=kind)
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
                'created_at': item.created_at.isoformat() if item.created_at else None,
            })
        return Response({'count': total, 'results': rows})


class TelegramAlertTestView(APIView):
    permission_classes = [IsAdminOrManager]

    def post(self, request):
        from .services.system_alerts import send_test_alert

        try:
            return Response(send_test_alert())
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
