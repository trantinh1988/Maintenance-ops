"""Tổng quan «Sự cố & Sửa chữa» — GET /api/incidents-repairs-overview/?year=&month="""
from datetime import date

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action


class IncidentsRepairsOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .maintenance_overview_views import _parse_year_month
        from .services.incidents_repairs_overview import build_incidents_repairs_overview

        user = request.user
        # Mỗi khối chỉ có khi được xem module nguồn (cùng luật với trang danh sách)
        can_incidents = user_has_module_action(user, 'incidents', 'view')
        can_repairs = user_has_module_action(user, 'repairs', 'view')
        can_revenue = user_has_module_action(user, 'repairs_revenue', 'view')
        if not (can_incidents or can_repairs or can_revenue):
            return Response(
                {'detail': 'Bạn chưa có quyền xem Sự cố, Sửa chữa hoặc Doanh thu sửa chữa.'},
                status=403,
            )
        year, month = _parse_year_month(request.query_params)
        payload = build_incidents_repairs_overview(
            user,
            year=year or date.today().year,
            month=month,
            can_incidents=can_incidents,
            can_repairs=can_repairs,
            can_revenue=can_revenue,
        )
        return Response(payload)
