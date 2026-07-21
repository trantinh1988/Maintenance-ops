"""Lightweight bell feed API — poll by after_id, exclude self-created events."""
from django.db.models import Q
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.models import BellEvent
from app.serializers import BellEventSerializer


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

        qs = (
            BellEvent.objects.filter(id__gt=after_id)
            .filter(Q(actor_id__isnull=True) | ~Q(actor_id=request.user.id))
            .order_by('id')[:limit]
        )
        data = BellEventSerializer(qs, many=True).data
        return Response({'results': data})
