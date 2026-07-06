"""API cài đặt khung giờ hành chính / ngoài giờ cho Lịch công tác."""
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import WorkScheduleSettings
from .serializers import WorkScheduleSettingsSerializer
from .overtime_utils import assert_can_manage_overtime


class WorkScheduleSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        settings_obj = WorkScheduleSettings.get_singleton()
        return Response(WorkScheduleSettingsSerializer(settings_obj).data)

    def put(self, request):
        assert_can_manage_overtime(request.user)
        settings_obj = WorkScheduleSettings.get_singleton()
        serializer = WorkScheduleSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return Response(serializer.data)
