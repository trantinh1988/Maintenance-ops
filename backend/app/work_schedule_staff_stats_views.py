"""API Thống kê Phân công Nhân sự (tab Lịch công tác)."""
import logging

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.permissions import user_has_module_action

from app.services.staff_assignment_stats_service import (
    StaffAssignmentStatsService,
    parse_stats_query,
)

logger = logging.getLogger(__name__)


class CanViewWorkSchedule(IsAuthenticated):
    """Thống kê KPI nhân sự: quyền xem Lịch công tác (hr_schedule.view)."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        return user_has_module_action(request.user, 'hr_schedule', 'view')


class StaffAssignmentStatsView(APIView):
    """GET /api/work-schedule/staff-assignment-stats/ — metrics + bảng NV."""

    permission_classes = [CanViewWorkSchedule]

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


class KpiStaffGroupsView(APIView):
    """
    GET /api/work-schedule/staff-assignment-stats/groups/ — danh sách Quản lý (không chấm KPI).
    PUT {manager_ids: [...]} — thay danh sách; cần quyền Sửa Nhân viên (hr_employees.edit).
    """

    permission_classes = [CanViewWorkSchedule]

    def get(self, request):
        from app.services import kpi_groups

        return Response({
            'items': kpi_groups.list_groups(),
            'can_edit': user_has_module_action(request.user, 'hr_employees', 'edit'),
            'ready': kpi_groups.table_ready(),
        })

    def put(self, request):
        from app.services import kpi_groups

        if not user_has_module_action(request.user, 'hr_employees', 'edit'):
            return Response(
                {'detail': 'Cần quyền Sửa Nhân viên để đổi nhóm quản lý.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        raw = request.data.get('manager_ids')
        if not isinstance(raw, list):
            return Response({'detail': 'manager_ids phải là danh sách id.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            ids = [int(x) for x in raw]
        except (TypeError, ValueError):
            return Response({'detail': 'manager_ids phải là danh sách id.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            items = kpi_groups.set_managers(ids, actor=request.user)
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({'items': items, 'can_edit': True, 'ready': True})


class StaffAssignmentStatsDetailsView(APIView):
    """GET /api/work-schedule/staff-assignment-stats/details/ — drill-down list."""

    permission_classes = [CanViewWorkSchedule]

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
