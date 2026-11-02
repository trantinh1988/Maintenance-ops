"""Ô Tăng ca trên lưới phân công (đặc tả OT mục 6) — dùng chung cho lưới của 5 loại việc.

GET  ot-plan/?source_type=&source_id=&project_task_id=&from=&to=  → ô Tăng ca + giờ nhanh + quyền sửa
POST ot-plan/            {source_type, source_id, project_task_id, changes: [...]}  → lưu từng ô (tạo / sửa / hủy phiếu A)
POST ot-plan/template/   {…, user_ids, date_from, date_to, weekdays, planned_start, planned_end, note, only_assigned}
Quyền: xem = xem được phiếu; sửa = Sửa module của lưới (services.ot_plan.can_edit_plan).
"""
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .services import ot_plan, ot_policy
from .services import overtime_sessions as ot
from .services.overtime_settings import get_ot_settings
from .services.staff_task_service import SOURCE_LABELS, user_can_see_source


def _source(data):
    source_type = (data.get('source_type') or '').strip()
    try:
        source_id = int(data.get('source_id') or 0)
        project_task_id = int(data.get('project_task_id') or 0) or None
    except (TypeError, ValueError):
        return None
    if source_type not in SOURCE_LABELS or not source_id:
        return None
    return source_type, source_id, project_task_id


def _bad(text, code=status.HTTP_400_BAD_REQUEST):
    return Response({'detail': text}, status=code)


class OvertimePlanView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        source = _source(request.query_params)
        if source is None:
            return _bad('Thiếu phiếu nguồn.')
        source_type, source_id, project_task_id = source
        if not user_can_see_source(request.user, source_type, source_id):
            return _bad('Không tìm thấy phiếu.', status.HTTP_404_NOT_FOUND)
        enabled = bool(get_ot_settings().enabled) and ot_plan.table_ready()
        policy = ot_policy.policy_for(timezone.localdate())
        return Response({
            'enabled': enabled,
            'can_edit': enabled and ot_plan.can_edit_plan(request.user, source_type, source_id),
            'today': timezone.localdate().isoformat(),
            'quick_hours': policy.quick_hours or [],
            'cells': ot_plan.cells_for(
                source_type, source_id, project_task_id,
                parse_date(request.query_params.get('from') or ''), parse_date(request.query_params.get('to') or ''),
            ) if enabled else [],
        })

    def post(self, request):
        source = _source(request.data)
        if source is None:
            return _bad('Thiếu phiếu nguồn.')
        if not get_ot_settings().enabled:
            return _bad('Ghi nhận OT chưa bật (Chấm công → Ngoài giờ → Cài đặt).')
        source_type, source_id, project_task_id = source
        try:
            cells = ot_plan.save_cells(
                request.user, source_type=source_type, source_id=source_id, project_task_id=project_task_id,
                changes=request.data.get('changes') or [],
            )
        except ot.OvertimeError as exc:
            return _bad(exc.message)
        return Response({'cells': cells})


class OvertimePlanTemplateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        source = _source(request.data)
        if source is None:
            return _bad('Thiếu phiếu nguồn.')
        if not get_ot_settings().enabled:
            return _bad('Ghi nhận OT chưa bật (Chấm công → Ngoài giờ → Cài đặt).')
        source_type, source_id, project_task_id = source
        data = request.data
        try:
            count, cells = ot_plan.apply_template(
                request.user, source_type=source_type, source_id=source_id, project_task_id=project_task_id,
                user_ids=data.get('user_ids') or [], date_from=data.get('date_from'), date_to=data.get('date_to'),
                weekdays=data.get('weekdays') or [], planned_start=data.get('planned_start'),
                planned_end=data.get('planned_end'), note=data.get('note') or '',
                only_assigned=data.get('only_assigned', True) not in (False, 'false', '0', 0),
            )
        except ot.OvertimeError as exc:
            return _bad(exc.message)
        return Response({'applied': count, 'cells': cells})
