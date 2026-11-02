"""Trang Hệ thống → Cài đặt (Gemini API key, model theo việc, Trợ lý tra cứu).
Logic ở services/gemini_translate.py và services/assistant/config.py."""
import logging

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import HasModulePermission
from .services import gemini_translate

logger = logging.getLogger(__name__)

NOT_MIGRATED = 'Máy chủ chưa cập nhật CSDL cho trang Cài đặt. Báo quản trị viên chạy migrate.'


def _payload():
    from .services.assistant import config as assistant_config

    row = gemini_translate.get_settings()
    return {'gemini': gemini_translate.settings_payload(row), 'assistant': assistant_config.payload(row)}


class SystemSettingsView(APIView):
    """GET = Xem (không bao giờ trả key, chỉ bản che); PUT = Sửa."""

    permission_classes = [HasModulePermission]
    module_key = 'system_settings'

    def get(self, request):
        return Response(_payload())

    def put(self, request):
        row = gemini_translate.get_settings()
        if row is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        from django.db import transaction

        from .services.assistant import config as assistant_config

        data = request.data if isinstance(request.data, dict) else {}
        try:
            with transaction.atomic():
                gemini_translate.apply_settings(row, data, request.user)
                assistant_config.apply(row, data)
        except gemini_translate.GeminiError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(_payload())


class GeminiCheckView(APIView):
    permission_classes = [HasModulePermission]
    module_key = 'system_settings'

    def post(self, request):
        row = gemini_translate.get_settings()
        if row is None:
            return Response({'detail': NOT_MIGRATED}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        try:
            result = gemini_translate.check_key(row)
        except gemini_translate.GeminiError as exc:
            return Response({'detail': str(exc), **_payload()}, status=status.HTTP_400_BAD_REQUEST)
        return Response({**_payload(), 'check': result})
