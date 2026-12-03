"""API bỏ / gộp đợt bảo trì trễ (services/round_waivers.py, lộ trình D2)."""
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.permissions import user_has_module_action
from app.services import round_waivers as rw


def _error(exc: rw.WaiverError):
    return Response({'detail': str(exc), 'code': exc.code}, status=exc.status)


def _not_ready():
    return Response({'detail': 'Chức năng chưa sẵn sàng (chưa chạy migrate).'},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE)


class RoundWaiverListView(APIView):
    """GET /api/maintenance-round-waivers/?status=pending|approved|rejected|all · POST = đề xuất."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not user_has_module_action(request.user, rw.MODULE, 'view'):
            return Response({'detail': 'Không có quyền xem Kế hoạch bảo trì.'}, status=status.HTTP_403_FORBIDDEN)
        payload = {
            'results': [],
            'can_propose': rw.can_propose(request.user),
            'can_approve': rw.can_approve(request.user),
            'ready': rw.table_ready(),
            'kinds': [{'value': k, 'label': v} for k, v in rw.KIND_LABELS.items()],
        }
        if not payload['ready']:
            return Response(payload)
        from app.models import MaintenanceRoundWaiver

        qs = MaintenanceRoundWaiver.objects.select_related(
            'schedule__building', 'schedule__system_type', 'requested_by', 'reviewed_by',
        ).order_by('-requested_at')
        st = (request.query_params.get('status') or 'pending').strip()
        if st != 'all':
            qs = qs.filter(status=st)
        sid = request.query_params.get('schedule_id')
        if sid:
            qs = qs.filter(schedule_id=sid)
        payload['results'] = [rw.serialize(w, request.user) for w in qs[:300]]
        return Response(payload)

    def post(self, request):
        if not rw.table_ready():
            return _not_ready()
        data = request.data
        try:
            w = rw.propose(request.user, data.get('schedule_id'), data.get('dot'),
                           (data.get('kind') or 'skip').strip(), data.get('reason'))
        except rw.WaiverError as exc:
            return _error(exc)
        return Response(rw.serialize(w, request.user), status=status.HTTP_201_CREATED)


class RoundWaiverDetailView(APIView):
    """DELETE /api/maintenance-round-waivers/<id>/ = hủy đề xuất / bỏ duyệt."""

    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        if not rw.table_ready():
            return _not_ready()
        from app.models import MaintenanceRoundWaiver

        w = MaintenanceRoundWaiver.objects.filter(pk=pk).first()
        if not w:
            return Response({'detail': 'Không tìm thấy đề xuất.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            rw.cancel(request.user, w)
        except rw.WaiverError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class RoundWaiverReviewView(APIView):
    """POST /api/maintenance-round-waivers/<id>/review/ {approve: bool, note}."""

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        if not rw.table_ready():
            return _not_ready()
        from app.models import MaintenanceRoundWaiver

        w = MaintenanceRoundWaiver.objects.select_related(
            'schedule__building', 'schedule__system_type', 'requested_by',
        ).filter(pk=pk).first()
        if not w:
            return Response({'detail': 'Không tìm thấy đề xuất.'}, status=status.HTTP_404_NOT_FOUND)
        approve = str(request.data.get('approve')).lower() in ('1', 'true', 'yes')
        try:
            rw.review(request.user, w, approve, request.data.get('note'))
        except rw.WaiverError as exc:
            return _error(exc)
        return Response(rw.serialize(w, request.user))
