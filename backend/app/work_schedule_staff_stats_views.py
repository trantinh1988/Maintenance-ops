"""API Thống kê Phân công Nhân sự (tab Lịch công tác)."""
import logging

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.services.staff_assignment_stats_service import (
    StaffAssignmentStatsService,
    parse_stats_query,
)

logger = logging.getLogger(__name__)


class StaffAssignmentStatsView(APIView):
    """GET /api/work-schedule/staff-assignment-stats/ — metrics + bảng NV."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            parsed = parse_stats_query(request.query_params)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            data = StaffAssignmentStatsService.build_summary(**parsed)
            return Response(data)
        except Exception:
            logger.exception('[StaffAssignmentStatsView.get]')
            return Response(
                {'detail': 'Failed to build staff assignment stats'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class StaffAssignmentStatsDetailsView(APIView):
    """GET /api/work-schedule/staff-assignment-stats/details/ — drill-down list."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            parsed = parse_stats_query(request.query_params)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            data = StaffAssignmentStatsService.build_details(**parsed)
            return Response(data)
        except Exception:
            logger.exception('[StaffAssignmentStatsDetailsView.get]')
            return Response(
                {'detail': 'Failed to build staff assignment details'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
