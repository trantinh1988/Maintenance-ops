"""Lightweight bell feed API — poll by after_id, exclude self-created events."""
from django.db.models import Q
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import BellEvent
from app.serializers import BellEventSerializer
from app.services.bell_events import filter_bell_queryset_for_user


class BellFeedView(APIView):
    permission_classes = [IsAuthenticated]
    # Poll nhẹ — không chiếm UserRateThrottle toàn cục.
    throttle_classes = []

    def get(self, request):
        if request.query_params.get('bootstrap') == '1':
            latest_id = (
                BellEvent.objects.order_by('-id').values_list('id', flat=True).first() or 0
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

        base = BellEvent.objects.filter(id__gt=after_id).filter(
            Q(actor_id__isnull=True) | ~Q(actor_id=request.user.id)
        )
        visible = list(filter_bell_queryset_for_user(base, request.user).order_by('id')[:limit])
        # Hết trang kết quả thì nhảy mốc qua sự kiện không thuộc mình,
        # để phiếu giao sau đó vẫn phát chuông mới.
        if len(visible) < limit:
            cursor_id = (
                BellEvent.objects.filter(id__gt=after_id)
                .order_by('-id')
                .values_list('id', flat=True)
                .first()
            ) or after_id
        else:
            cursor_id = visible[-1].id
        data = BellEventSerializer(visible, many=True).data
        return Response({'results': data, 'cursor_id': cursor_id})
