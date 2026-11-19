"""API kế hoạch gốc của việc (services/work_plan.py): xem, gia hạn, lý do trễ."""
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.services import work_plan


class WorkPlanInfoView(APIView):
    """GET /api/work-plan/info/?kind=&ids=1,2 → {records: {id: …}, can_edit, reasons}."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        kind = (request.query_params.get('kind') or '').strip()
        if kind not in work_plan.KIND_MODULES:
            return Response({'detail': 'Loại việc không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not work_plan.can_view(request.user, kind):
            return Response({'detail': 'Không có quyền xem.'}, status=status.HTTP_403_FORBIDDEN)
        ids = [x for x in (request.query_params.get('ids') or '').split(',') if x.strip()]
        return Response({
            'records': work_plan.info(kind, ids[:200]),
            'can_edit': work_plan.can_edit(request.user, kind),
            'ready': work_plan.table_ready(),
            'reasons': [{'value': k, 'label': v} for k, v in work_plan.REASON_LABELS.items()],
        })


class WorkPlanDaysView(APIView):
    """GET /api/work-plan/days/?kind=&id= → «Số ngày thực hiện» đã lưu của phiếu + đã chốt chưa (form Sửa)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        kind = (request.query_params.get('kind') or '').strip()
        if kind not in work_plan.KIND_MODULES:
            return Response({'detail': 'Loại việc không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not work_plan.can_view(request.user, kind):
            return Response({'detail': 'Không có quyền xem.'}, status=status.HTTP_403_FORBIDDEN)
        try:
            source_id = int(request.query_params.get('id') or 0)
        except ValueError:
            source_id = 0
        return Response(work_plan.days_info(kind, source_id))


class _WorkPlanAction(APIView):
    permission_classes = [IsAuthenticated]

    def run(self, request, kind, source_id):
        raise NotImplementedError

    def post(self, request, kind, source_id):
        if kind not in work_plan.KIND_MODULES:
            return Response({'detail': 'Loại việc không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        if not work_plan.can_edit(request.user, kind):
            return Response(
                {'detail': f'Cần quyền Sửa {work_plan.KIND_LABELS.get(kind, kind)}.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            row = self.run(request, kind, source_id)
        except work_plan.PlanError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(work_plan.info(kind, [row.source_id]).get(row.source_id) or work_plan.serialize(row))


class WorkPlanExtendView(_WorkPlanAction):
    """POST /api/work-plan/<kind>/<id>/extend/ {planned_end, reason}."""

    def run(self, request, kind, source_id):
        return work_plan.extend(
            kind, source_id, request.user, request.data.get('planned_end'), request.data.get('reason'),
            planned_days=request.data.get('planned_days'),
        )


class WorkPlanDelayView(_WorkPlanAction):
    """POST /api/work-plan/<kind>/<id>/delay/ {reason, note} — reason '' = bỏ."""

    def run(self, request, kind, source_id):
        return work_plan.set_delay(
            kind, source_id, request.user, request.data.get('reason'), request.data.get('note', ''),
        )


class WorkPlanHolidaysView(APIView):
    """GET /api/work-plan/holidays/?from=&to= — ngày lễ + giờ ca theo Cài đặt OT để ô «Số ngày thực hiện»
    và lưới phân công đếm / ràng buộc ca như máy chủ (chỉ đọc)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from datetime import date, timedelta

        try:
            d0 = date.fromisoformat(request.query_params.get('from') or '')
            d1 = date.fromisoformat(request.query_params.get('to') or '')
        except ValueError:
            return Response({'detail': 'from / to phải dạng YYYY-MM-DD.'}, status=status.HTTP_400_BAD_REQUEST)
        if d1 < d0 or (d1 - d0) > timedelta(days=800):
            return Response({'detail': 'Khoảng ngày không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        return Response(work_plan.work_calendar(d0, d1))
