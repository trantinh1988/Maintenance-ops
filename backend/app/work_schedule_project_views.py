"""API Lịch công tác — nguồn dữ liệu dự án (Tab Phân công)."""
import logging
from datetime import date

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.services.project_schema import schema_error_detail
from app.services.work_schedule_project import build_work_schedule_project_entries

logger = logging.getLogger(__name__)


class WorkScheduleProjectEntriesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        date_from = date_to = None
        raw_from = request.query_params.get('from') or request.query_params.get('date_from')
        raw_to = request.query_params.get('to') or request.query_params.get('date_to')
        if raw_from:
            try:
                date_from = date.fromisoformat(raw_from[:10])
            except ValueError:
                return Response(
                    {'detail': 'from must be ISO date YYYY-MM-DD'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        if raw_to:
            try:
                date_to = date.fromisoformat(raw_to[:10])
            except ValueError:
                return Response(
                    {'detail': 'to must be ISO date YYYY-MM-DD'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        user_id = building_id = project_id = None
        raw_user = request.query_params.get('user_id')
        raw_building = request.query_params.get('building') or request.query_params.get('building_id')
        raw_project = request.query_params.get('project_id')
        try:
            if raw_user:
                user_id = int(raw_user)
            if raw_building:
                building_id = int(raw_building)
            if raw_project:
                project_id = int(raw_project)
        except (TypeError, ValueError):
            return Response(
                {'detail': 'user_id, building, project_id must be integers'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            data = build_work_schedule_project_entries(
                user=request.user,
                date_from=date_from,
                date_to=date_to,
                user_id=user_id,
                building_id=building_id,
                project_id=project_id,
            )
            return Response(data)
        except Exception as exc:
            logger.exception('[WorkScheduleProjectEntriesView.get]')
            return Response(schema_error_detail(exc), status=status.HTTP_500_INTERNAL_SERVER_ERROR)
