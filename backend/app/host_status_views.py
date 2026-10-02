"""API đọc cấu hình máy chủ và dung lượng theo menu. Chỉ admin/manager."""
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import IsAdminOrManager
from .services.host_status import build_host_status


class HostStatusView(APIView):
    permission_classes = [IsAdminOrManager]

    def get(self, request):
        force = str(request.query_params.get('refresh') or '').lower() in ('1', 'true', 'yes')
        return Response(build_host_status(force=force))
