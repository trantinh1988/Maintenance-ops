"""Bot Search APIs — offline index + live query (toàn DB, payload nhẹ)."""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.services.search_index_service import build_search_index
from app.services.search_live_service import live_search


class SearchIndexView(APIView):
    """GET /api/search-index/?since=ISO8601 — hot snapshot / delta (capped, nhẹ)."""

    permission_classes = [IsAuthenticated]
    throttle_classes = []

    def get(self, request):
        since = request.query_params.get('since') or None
        payload = build_search_index(request.user, since_raw=since)
        return Response(payload)


class SearchLiveView(APIView):
    """
    GET /api/search/?q=...&limit=30

    Tìm trên toàn bộ DB nhưng chỉ trả kết quả khớp (LIMIT).
    Dùng khi index local không đủ / dữ liệu cũ nhiều năm.
    """

    permission_classes = [IsAuthenticated]
    throttle_classes = []

    def get(self, request):
        q = request.query_params.get('q') or ''
        try:
            limit = min(max(1, int(request.query_params.get('limit', 30))), 50)
        except (TypeError, ValueError):
            limit = 30
        payload = live_search(request.user, q, limit=limit)
        return Response(payload)
