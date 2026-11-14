"""Xác nhận hoàn thành — API cho hộp «Xác nhận hoàn thành» (services/work_completion.py).

GET  /api/work-completion/<kind>/<id>/?completed_at=   xem trước: giờ mặc định, lưới sẽ đổi ra sao, ai xác nhận
POST /api/work-completion/<kind>/<id>/finalize/        sau khi phiếu đã xong: ghi chú + người làm phần kéo dài
GET  /api/work-completion/info/?kind=&ids=1,2          dòng xác nhận của nhiều phiếu (chi tiết / danh sách)
GET  /api/work-completion/stats/?from=&to=&kind=       xác nhận trễ / xác nhận thay theo người phụ trách

Bản thân việc chuyển trạng thái vẫn đi qua API cũ của từng loại (giữ đồng bộ kho, kế hoạch bảo trì, chuông…),
kèm giờ «Hoàn thành lúc» trong trường giờ kết thúc (hoặc `completed_at` của Bảng công việc).
"""
from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .services import work_completion as wc


def _error(message, status=400):
    return Response({'detail': str(message)}, status=status)


def _can_view(user, kind, obj):
    from .permissions import is_scoped_role, user_has_module_action
    from .services.staff_task_service import user_oversees_tasks

    if wc.is_self(user, obj):
        return True
    if is_scoped_role(user):
        return False
    if any(user_has_module_action(user, m, 'view') for m in wc.KINDS[kind]['modules']):
        return True
    return bool(user_oversees_tasks(user))


class WorkCompletionPreviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, kind, pk):
        try:
            obj = wc.get_source(kind, pk)
        except wc.CompletionError as exc:
            return _error(exc, 404)
        if not _can_view(request.user, kind, obj):
            return _error('Bạn không có quyền xem việc này.', 403)
        try:
            completed_at = wc.parse_completed_at(request.query_params.get('completed_at'))
        except wc.CompletionError as exc:
            return _error(exc)
        data = wc.preview(kind, obj, request.user, completed_at)
        # Kế hoạch gốc (services/work_plan.py): hộp xác nhận hỏi lý do khi xong trễ so mốc gốc
        from app.services import work_plan

        data['plan'] = work_plan.info(kind, [obj.pk]).get(obj.pk)
        data['plan_can_edit'] = work_plan.can_edit(request.user, kind)
        data['delay_reasons'] = [{'value': k, 'label': v} for k, v in work_plan.REASON_LABELS.items()]
        return Response(data)


class WorkCompletionFinalizeView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, kind, pk):
        try:
            obj = wc.get_source(kind, pk)
        except wc.CompletionError as exc:
            return _error(exc, 404)
        rows = request.data.get('rows') or []
        if not isinstance(rows, list):
            return _error('rows phải là danh sách.')
        note = request.data.get('note')
        try:
            with transaction.atomic():
                result = wc.finalize(kind, obj, request.user, note=note, rows=rows)
        except wc.CompletionError as exc:
            return _error(exc, 403 if 'quyền' in str(exc) else 400)
        except DRFValidationError as exc:
            detail = exc.detail
            if isinstance(detail, dict):
                detail = next(iter(detail.values()), detail)
            if isinstance(detail, list):
                detail = detail[0] if detail else ''
            return _error(detail)
        return Response(result)


class WorkCompletionInfoView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        kind = request.query_params.get('kind') or ''
        if kind not in wc.KINDS:
            return _error('kind không hợp lệ.')
        try:
            ids = [int(x) for x in str(request.query_params.get('ids') or '').split(',') if x.strip()][:200]
        except ValueError:
            return _error('ids không hợp lệ.')
        model = wc.model_for(kind)
        visible = [obj.pk for obj in model.objects.filter(pk__in=ids) if _can_view(request.user, kind, obj)]
        return Response({'records': wc.records_for(kind, visible), 'late_minutes': wc.LATE_CONFIRM_MINUTES})


class WorkCompletionStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .permissions import is_scoped_role
        from .services.staff_task_service import user_oversees_tasks

        if is_scoped_role(request.user) or not user_oversees_tasks(request.user):
            return _error('Cần quyền Xem tất cả của Bảng công việc.', 403)
        today = timezone.localdate()
        try:
            date_from = date.fromisoformat(request.query_params.get('from') or (today - timedelta(days=29)).isoformat())
            date_to = date.fromisoformat(request.query_params.get('to') or today.isoformat())
        except ValueError:
            return _error('from / to phải là YYYY-MM-DD.')
        if date_to < date_from:
            return _error('Khoảng ngày không hợp lệ.')
        if (date_to - date_from).days > 366:
            return _error('Tối đa 1 năm mỗi lần.')
        data = wc.stats(request.user, date_from, date_to, request.query_params.get('kind') or None)
        return Response({**data, 'from': date_from.isoformat(), 'to': date_to.isoformat()})
