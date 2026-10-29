"""Tổng quan «Quản lý bảo trì» — GET /api/maintenance-overview/?year=&month="""
from datetime import date

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action


def _parse_year_month(params):
    try:
        year = int(params.get('year') or date.today().year)
    except (TypeError, ValueError):
        year = date.today().year
    try:
        month = int(params.get('month')) if params.get('month') else None
    except (TypeError, ValueError):
        month = None
    if month is not None and not 1 <= month <= 12:
        month = None
    return year, month


class MaintenanceOverviewView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.maintenance_overview import build_maintenance_overview

        user = request.user
        can_buildings = user_has_module_action(user, 'buildings', 'view')
        can_plans = user_has_module_action(user, 'maintenance_plans', 'view')
        can_overview = user_has_module_action(user, 'maintenance_overview', 'view')
        if not (can_overview or can_buildings or can_plans):
            return Response({'detail': 'Bạn chưa có quyền xem Quản lý bảo trì.'}, status=403)

        from .views import (
            _cache_get_safe,
            _cache_set_safe,
            _cache_ttl_from_request,
            _get_from_schedules_cache_version,
        )

        year, month = _parse_year_month(request.query_params)
        full = can_plans or can_overview
        # Đợt đổi → version from_schedules tăng → key mới. Biên bản không bump version nên TTL ngắn.
        key = (
            f'mo:maint_overview:v{_get_from_schedules_cache_version()}:{date.today().isoformat()}'
            f':{year}:{month or 0}:{int(full)}'
        )
        ttl = _cache_ttl_from_request(request, 60)
        payload = _cache_get_safe(key) if ttl > 0 else None
        if payload is None:
            payload = build_maintenance_overview(
                year=year,
                month=month,
                can_view_buildings=can_buildings or can_overview,
                can_view_plans=full,
            )
            if ttl > 0:
                _cache_set_safe(key, payload, timeout=ttl)
        payload = dict(payload, can_view={'buildings': can_buildings, 'plans': can_plans})
        return Response(payload)


def _cached_buildings_health(request):
    """Tình trạng mọi công trình (cache 60 giây theo version đợt + ngày) — dùng chung cho danh sách và chi tiết."""
    from .services.maintenance_overview import build_buildings_health
    from .views import (
        _cache_get_safe,
        _cache_set_safe,
        _cache_ttl_from_request,
        _get_from_schedules_cache_version,
    )

    key = f'mo:buildings_health:v{_get_from_schedules_cache_version()}:{date.today().isoformat()}'
    ttl = _cache_ttl_from_request(request, 60)
    payload = _cache_get_safe(key) if ttl > 0 else None
    if payload is None:
        payload = build_buildings_health()
        if ttl > 0:
            _cache_set_safe(key, payload, timeout=ttl)
    return payload


class MaintenanceBuildingsHealthView(APIView):
    """
    GET /api/maintenance-overview/buildings/ — tình trạng bảo trì từng công trình (trang Công trình bảo trì).
    Tình trạng bảo trì là thông tin của chính công trình nên chỉ cần quyền xem Công trình.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not user_has_module_action(request.user, 'buildings', 'view'):
            return Response({'detail': 'Bạn chưa có quyền xem Công trình bảo trì.'}, status=403)
        return Response(_cached_buildings_health(request))


class MaintenanceBuildingDetailView(APIView):
    """
    GET /api/maintenance-overview/buildings/<id>/?system_type_id=&schedule_id=
    Dashboard công trình và Chi tiết hệ thống (services/maintenance_overview.build_building_detail).
    """

    permission_classes = [IsAuthenticated]

    def get(self, request, building_id):
        from .services.maintenance_overview import build_building_detail

        if not user_has_module_action(request.user, 'buildings', 'view'):
            return Response({'detail': 'Bạn chưa có quyền xem Công trình bảo trì.'}, status=403)

        def _id(name):
            try:
                return int(request.query_params.get(name)) if request.query_params.get(name) else None
            except (TypeError, ValueError):
                return None

        health = _cached_buildings_health(request)
        rows = health.get('buildings') or {}
        row = rows.get(building_id) or rows.get(str(building_id))
        payload = build_building_detail(
            building_id, row, system_type_id=_id('system_type_id'), schedule_id=_id('schedule_id'),
        )
        if payload is None:
            return Response({'detail': 'Không tìm thấy công trình.'}, status=404)
        return Response(payload)


class MaintenanceRoundStatesView(APIView):
    """
    GET /api/maintenance-overview/states/ — trạng thái từng công trình + hệ thống theo khung đợt
    (tab Tới hạn / Quá hạn của trang Kế hoạch). Cùng hàm với Tổng quan nên số luôn khớp.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.maintenance_overview import build_round_states
        from .views import (
            _cache_get_safe,
            _cache_set_safe,
            _cache_ttl_from_request,
            _get_from_schedules_cache_version,
        )

        user = request.user
        if not (
            user_has_module_action(user, 'maintenance_plans', 'view')
            or user_has_module_action(user, 'maintenance_overview', 'view')
        ):
            return Response({'detail': 'Bạn chưa có quyền xem Kế hoạch bảo trì.'}, status=403)
        key = f'mo:round_states:v{_get_from_schedules_cache_version()}:{date.today().isoformat()}'
        ttl = _cache_ttl_from_request(request, 60)
        payload = _cache_get_safe(key) if ttl > 0 else None
        if payload is None:
            payload = build_round_states()
            if ttl > 0:
                _cache_set_safe(key, payload, timeout=ttl)
        return Response(payload)


class MaintenanceReportsCoverageView(APIView):
    """GET /api/maintenance-overview/reports-coverage/?year=&month= — đợt đã xong có / thiếu biên bản."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.maintenance_overview import build_reports_coverage

        if not user_has_module_action(request.user, 'maintenance_reports', 'view'):
            return Response({'detail': 'Bạn chưa có quyền xem Biên bản bảo trì.'}, status=403)
        year, month = _parse_year_month(request.query_params)
        # Biên bản đổi không bump version cache nào → tính trực tiếp (đợt đọc từ cache from_schedules)
        return Response(build_reports_coverage(year, month))


class EquipmentCoverageView(APIView):
    """GET /api/maintenance-overview/equipment-coverage/ — ma trận công trình × hệ thống (trang Thiết bị)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.maintenance_overview import build_equipment_coverage

        if not user_has_module_action(request.user, 'equipment', 'view'):
            return Response({'detail': 'Bạn chưa có quyền xem Thiết bị.'}, status=403)
        # Thiết bị đổi không bump version nào → không cache, truy vấn chỉ là vài GROUP BY
        return Response(build_equipment_coverage())


class MaintenanceDispatchSummaryView(APIView):
    """
    GET /api/maintenance-overview/dispatch/ — trang Bảo trì (Điều phối): đợt cần điều phối
    (Quá hạn / Tới hạn chưa có việc, cùng luật Kế hoạch) + tình trạng việc đã điều phối.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.maintenance_dispatch import build_dispatch_summary
        from .views import _cache_get_safe, _cache_set_safe, _cache_ttl_from_request, _get_from_schedules_cache_version

        user = request.user
        can_dispatch = user_has_module_action(user, 'assignments_maintenance', 'view')
        can_rounds = can_dispatch or any(
            user_has_module_action(user, module, 'view')
            for module in ('maintenance_plans', 'maintenance_overview', 'incidents_repairs_overview')
        )
        if not can_rounds:
            return Response({'detail': 'Bạn chưa có quyền xem Bảo trì.'}, status=403)
        # Đợt chỉ đổi khi version from_schedules tăng; việc điều phối đổi thường xuyên nên TTL ngắn
        key = (
            f'mo:maint_dispatch:v{_get_from_schedules_cache_version()}:{date.today().isoformat()}'
            f':{user.id}:{getattr(user, "role", "")}'
        )
        ttl = _cache_ttl_from_request(request, 20)
        payload = _cache_get_safe(key) if ttl > 0 else None
        if payload is None:
            payload = build_dispatch_summary(user)
            if ttl > 0:
                _cache_set_safe(key, payload, timeout=ttl)
        return Response(payload)
