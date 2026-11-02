"""Tổng quan «Quản lý công trình» — GET /api/construction-overview/?year=&month="""
from datetime import date

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action


class ConstructionOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.construction_overview import build_construction_overview
        from .services.construction_overview_kpi import parse_year_month

        user = request.user
        can_projects = user_has_module_action(user, 'projects', 'view')
        can_construction = user_has_module_action(user, 'assignments_construction', 'view')
        # Mỗi khối chỉ hiện khi có quyền xem module nguồn (cùng luật với trang danh sách)
        if not (can_projects or can_construction):
            return Response(
                {'detail': 'Bạn chưa có quyền xem Dự án hoặc Hạng mục nhỏ.'},
                status=403,
            )

        year, month = parse_year_month(request.query_params)
        payload = build_construction_overview(
            user,
            year=year or date.today().year,
            month=month,
            can_view_projects=can_projects,
            can_view_construction=can_construction,
        )
        return Response(payload)
