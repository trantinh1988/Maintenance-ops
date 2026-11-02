"""
Tìm nhanh + tổng hợp công trình (chỉ đọc):
  GET /api/quick-search/?q=                     — services/quick_search.py (Ctrl+K)
  GET /api/buildings/<id>/activity/?year=       — services/building_activity.py (trang tổng hợp công trình)
"""
import logging

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from app.permissions import HasModulePermission

logger = logging.getLogger(__name__)


class QuickSearchView(APIView):
    """Mỗi nhóm kết quả tự kiểm quyền module nguồn và phạm vi, nên chỉ cần đăng nhập."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from app.services.quick_search import quick_search

        try:
            return Response(quick_search(request.user, request.query_params.get('q') or ''))
        except Exception:
            logger.exception('[QuickSearchView.get]')
            return Response({'detail': 'Không tìm được, thử lại sau'}, status=500)


class BuildingActivityView(APIView):
    """Việc của một công trình: đang mở + dòng thời gian trong năm. Cần quyền Xem Công trình bảo trì."""

    permission_classes = [HasModulePermission]
    module_key = 'buildings'

    def get(self, request, building_id):
        from app.models import Building
        from app.services.building_activity import building_activity

        building = get_object_or_404(Building, pk=building_id)
        try:
            year = int(request.query_params.get('year') or timezone.localdate().year)
        except ValueError:
            return Response({'detail': 'year không hợp lệ'}, status=400)
        if not 2000 <= year <= 2100:
            return Response({'detail': 'year không hợp lệ'}, status=400)
        return Response(building_activity(request.user, building, year))
