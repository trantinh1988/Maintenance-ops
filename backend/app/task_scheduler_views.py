"""
Cấu hình lịch nhắc / báo cáo Task (Telegram) — chỉ admin; worker đọc qua internal + secret.
"""
import logging
import os

import requests
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import TaskSchedulerConfig
from .permissions import IsAdminUser
from .serializers import TaskSchedulerConfigSerializer

logger = logging.getLogger(__name__)


class TaskSchedulerConfigView(APIView):
    """GET/PATCH singleton cấu hình — admin."""

    permission_classes = [IsAdminUser]

    def get(self, request):
        c = TaskSchedulerConfig.get_solo()
        return Response(TaskSchedulerConfigSerializer(c).data)

    def patch(self, request):
        c = TaskSchedulerConfig.get_solo()
        ser = TaskSchedulerConfigSerializer(c, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class TaskSchedulerTelegramTestView(APIView):
    """Gửi tin thử qua Task service — admin."""

    permission_classes = [IsAdminUser]

    def post(self, request):
        base = (os.getenv('TASK_SERVICE_BASE_URL') or '').strip().rstrip('/')
        key = (os.getenv('TASK_SERVICE_API_KEY') or '').strip()
        if not base or not key:
            return Response(
                {'detail': 'Chưa cấu hình TASK_SERVICE_BASE_URL hoặc TASK_SERVICE_API_KEY trên backend.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        url = f'{base}/telegram/test'
        try:
            r = requests.post(url, headers={'X-API-Key': key, 'Content-Type': 'application/json'}, timeout=20)
            try:
                body = r.json()
            except ValueError:
                body = {'raw': r.text[:500]}
            if r.status_code >= 400:
                return Response(
                    {'detail': body.get('detail', body), 'upstream_status': r.status_code},
                    status=status.HTTP_502_BAD_GATEWAY,
                )
            return Response(body, status=status.HTTP_200_OK)
        except requests.RequestException as exc:
            logger.warning('telegram-test: %s', exc, exc_info=True)
            return Response({'detail': str(exc)}, status=status.HTTP_502_BAD_GATEWAY)


class TaskSchedulerWorkerConfigView(APIView):
    """
    Worker Task service gọi GET kèm X-Task-Worker-Secret (không JWT).
    """

    permission_classes = [AllowAny]

    def get(self, request):
        expected = (os.getenv('TASK_WORKER_INTERNAL_SECRET') or '').strip()
        if not expected:
            return Response({'detail': 'worker secret not configured'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        got = (request.headers.get('X-Task-Worker-Secret') or '').strip()
        if got != expected:
            return Response({'detail': 'forbidden'}, status=status.HTTP_403_FORBIDDEN)
        c = TaskSchedulerConfig.get_solo()
        return Response(TaskSchedulerConfigSerializer(c).data)
