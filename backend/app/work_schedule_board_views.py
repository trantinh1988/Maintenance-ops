"""API Lịch công tác: GET /api/work-schedule/board/ (services/work_schedule_board.py)."""
import logging
from datetime import date

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from app.permissions import is_scoped_role
from app.services.staff_assignment_stats_service import VALID_SOURCES
from app.services.work_schedule_board import build_board
from app.work_schedule_staff_stats_views import CanViewWorkSchedule

logger = logging.getLogger(__name__)


def _id_list(raw):
    out = []
    for part in str(raw or '').split(','):
        part = part.strip()
        if part.isdigit():
            out.append(int(part))
    return out


class WorkScheduleBoardView(APIView):
    """?from=&to=&team=tech|external&user_id=1,2&sources=maintenance,incident,…"""

    permission_classes = [CanViewWorkSchedule]

    def get(self, request):
        params = request.query_params
        try:
            date_from = date.fromisoformat(params.get('from') or '')
            date_to = date.fromisoformat(params.get('to') or params.get('from') or '')
        except ValueError:
            return Response({'detail': 'Cần from, to dạng YYYY-MM-DD'}, status=status.HTTP_400_BAD_REQUEST)
        sources = {s for s in str(params.get('sources') or '').split(',') if s in VALID_SOURCES} or None
        scope = None
        if is_scoped_role(request.user):
            from app.services.staff_task_service import task_subject_ids

            scope = set(task_subject_ids(request.user))
        try:
            data = build_board(
                date_from=date_from,
                date_to=date_to,
                team=params.get('team') or 'tech',
                user_ids=_id_list(params.get('user_id')),
                sources=sources,
                scope_user_ids=scope,
            )
        except Exception:
            logger.exception('[WorkScheduleBoardView.get]')
            return Response({'detail': 'Không tạo được Lịch công tác'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        return Response(data)


class WorkScheduleDayEditView(APIView):
    """Sửa ca + Tăng ca hôm nay từ thẻ «Đội kỹ thuật hôm nay» (services/timeline_edit.py).

    GET  ?kind=&ids=1,2       → các phiếu của việc + ca / ô Tăng ca hôm nay từng người, quyền sửa
    POST {kind, record_id, people: [{user_id, shift?, ot?: {start, end} | null}]}
    Xem = Lịch công tác; ghi = Sửa lưới của phiếu (kiểm trong service).
    """

    permission_classes = [CanViewWorkSchedule]

    def get(self, request):
        from app.services import timeline_edit

        ids = _id_list(request.query_params.get('ids'))
        if not ids:
            return Response({'detail': 'Thiếu phiếu.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            return Response(timeline_edit.state(request.user, request.query_params.get('kind'), ids))
        except timeline_edit.EditError as exc:
            return Response({'detail': exc.message}, status=exc.status)

    def post(self, request):
        from app.services import timeline_edit

        data = request.data
        try:
            result = timeline_edit.apply(
                request.user, data.get('kind'), data.get('record_id'), data.get('people') or [],
            )
        except timeline_edit.EditError as exc:
            return Response({'detail': exc.message}, status=exc.status)
        return Response(result)
