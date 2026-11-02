"""Luồng hoạt động quản trị — quyền xem Log (system_log)."""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import AdminActivityEvent
from app.permissions import CanViewSystemLog
from app.serializers import AdminActivityEventSerializer


class AdminActivityFeedView(APIView):
    permission_classes = [IsAuthenticated, CanViewSystemLog]
    # Poll nhẹ mỗi 10s — không tính vào UserRateThrottle toàn cục (tránh chiếm ~360 req/giờ).
    throttle_classes = []

    def get(self, request):
        if request.query_params.get('bootstrap') == '1':
            latest_id = (
                AdminActivityEvent.objects.order_by('-id').values_list('id', flat=True).first() or 0
            )
            return Response({'latest_id': latest_id, 'results': []})

        try:
            after_id = max(0, int(request.query_params.get('after_id', 0)))
        except (TypeError, ValueError):
            after_id = 0
        try:
            limit = min(max(1, int(request.query_params.get('limit', 20))), 50)
        except (TypeError, ValueError):
            limit = 20

        qs = AdminActivityEvent.objects.filter(id__gt=after_id).order_by('id')[:limit]
        data = AdminActivityEventSerializer(qs, many=True).data
        return Response({'results': data})
