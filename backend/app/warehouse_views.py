"""
API ViewSets — Quản lý vật tư (kho).
"""
from django.db.models import Count, Q, Prefetch
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .permissions import HasModulePermission
from .models import EquipmentAsset, EquipmentAssetCategory, EquipmentMovement
from .serializers import (
    EquipmentAssetCategorySerializer,
    EquipmentAssetSerializer,
    EquipmentAssetListSerializer,
    EquipmentMovementSerializer,
    EquipmentMovementListSerializer,
)
from .services.warehouse_service import (
    checkout_asset,
    checkin_asset,
    delete_slip_task,
    _next_asset_code,
    resolve_borrower_assignment,
    resolve_movement_building_name,
    transfer_asset,
    set_location_lock,
    apply_lifecycle_action,
    LIFECYCLE_ACTIONS,
    get_latest_repair_for_asset,
)
from .views import LargeResultsPagination, OptionalPaginationMixin

# Đã xuất kho = đang cấp cho dự án / bảo trì / sự cố / thi công / cá nhân
ALLOCATED_LIFECYCLE_STATUSES = (
    EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT,
    EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE,
    EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT,
    EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION,
    EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL,
)

EXCEPTION_LIFECYCLE_STATUSES = (
    EquipmentAsset.LIFECYCLE_UNDER_REPAIR,
    EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT,
)

UNCATEGORIZED_CATEGORY_ID = 'uncategorized'
LIFECYCLE_GROUP_EXPORTED = 'exported'


def _asset_action_sort_key(asset):
    """Thao tác (ngoại lệ) → Xuất (trong kho) → Trả (đã xuất)."""
    status = asset.lifecycle_status
    if status in EXCEPTION_LIFECYCLE_STATUSES:
        rank = 0
    elif status == EquipmentAsset.LIFECYCLE_IN_STOCK:
        rank = 1
    elif status in ALLOCATED_LIFECYCLE_STATUSES:
        rank = 2
    else:
        rank = 3
    return (rank, (asset.name or '').lower(), asset.id or 0)


class EquipmentAssetCategoryViewSet(OptionalPaginationMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, HasModulePermission]
    module_key = 'materials'
    module_action_map = {
        'tree': 'view',
    }
    pagination_class = LargeResultsPagination
    serializer_class = EquipmentAssetCategorySerializer
    filterset_fields = ['status']
    search_fields = ['name', 'code']

    def get_queryset(self):
        return (
            EquipmentAssetCategory.objects
            .annotate(
                asset_count=Count('assets', filter=Q(assets__status='active')),
                in_stock_count=Count(
                    'assets',
                    filter=Q(
                        assets__status='active',
                        assets__lifecycle_status=EquipmentAsset.LIFECYCLE_IN_STOCK,
                    ),
                ),
                exported_count=Count(
                    'assets',
                    filter=Q(
                        assets__status='active',
                        assets__lifecycle_status__in=ALLOCATED_LIFECYCLE_STATUSES,
                    ),
                ),
            )
            .order_by('sort_order', 'name')
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        active_count = instance.assets.filter(status='active').count()
        if active_count:
            return Response(
                {
                    'detail': (
                        f'Không thể xóa loại còn {active_count} thiết bị đang dùng. '
                        'Hãy xóa hoặc chuyển thiết bị trước.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Thiết bị đã thanh lý/thất lạc vẫn giữ FK PROTECT — gỡ liên kết trước khi xóa loại
        instance.assets.exclude(status='active').update(category=None)
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {'detail': 'Không thể xóa loại vì còn thiết bị liên kết. Hãy chuyển hoặc xóa thiết bị trước.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

    @action(detail=False, methods=['get'], url_path='tree')
    def tree(self, request):
        """
        Cây phân cấp: Loại (Máy Khoan) → đơn vị (Máy khoan 1, Máy khoan 2).
        Query: lifecycle_status, lifecycle_group, search, category_id
        - lifecycle_group=exported → các status allocated_*
        - category_id=uncategorized → chỉ thiết bị chưa gắn loại
        """
        lifecycle = request.query_params.get('lifecycle_status')
        lifecycle_group = (request.query_params.get('lifecycle_group') or '').strip()
        search = (request.query_params.get('search') or '').strip()
        category_id = request.query_params.get('category_id')
        uncategorized_only = category_id == UNCATEGORIZED_CATEGORY_ID

        asset_qs = EquipmentAsset.objects.select_related(
            'category', 'current_project', 'current_building', 'current_holder',
            'current_movement', 'current_movement__building', 'current_movement__project',
            'system_type',
        ).filter(status='active').order_by('name', 'id')

        if lifecycle_group == LIFECYCLE_GROUP_EXPORTED:
            asset_qs = asset_qs.filter(lifecycle_status__in=ALLOCATED_LIFECYCLE_STATUSES)
        elif lifecycle:
            asset_qs = asset_qs.filter(lifecycle_status=lifecycle)
        if search:
            asset_qs = asset_qs.filter(
                Q(name__icontains=search)
                | Q(asset_code__icontains=search)
                | Q(serial_number__icontains=search)
                | Q(model__icontains=search)
                | Q(category__name__icontains=search)
            )
        if uncategorized_only:
            asset_qs = asset_qs.filter(category__isnull=True)
        elif category_id:
            asset_qs = asset_qs.filter(category_id=category_id)

        from .services.staff_presence_service import enrich_assets_with_live_location

        def _enrich_children(assets):
            locations = enrich_assets_with_live_location(assets)
            children = EquipmentAssetListSerializer(assets, many=True).data
            for child in children:
                loc = locations.get(child['id']) or {}
                child['live_location'] = loc
                if loc.get('display_name'):
                    child['live_location_display'] = loc['display_name']
                    child['live_location_status'] = loc.get('location_status')
                    child['live_location_source'] = loc.get('source_label')
                asset_obj = next((a for a in assets if a.id == child['id']), None)
                if asset_obj and asset_obj.lifecycle_status in (
                    EquipmentAsset.LIFECYCLE_UNDER_REPAIR,
                    EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT,
                ):
                    child['lifecycle_next_actions'] = [
                        {'action': k, 'label': s['label']}
                        for k, s in LIFECYCLE_ACTIONS.items()
                        if asset_obj.lifecycle_status in s['from']
                    ]
                    repair = get_latest_repair_for_asset(asset_obj)
                    child['latest_repair_id'] = repair.id if repair else None
                    child['latest_repair_status'] = repair.status if repair else None
                else:
                    child['lifecycle_next_actions'] = []
            return children

        def _stock_counts(assets):
            in_stock = sum(
                1 for a in assets
                if a.lifecycle_status == EquipmentAsset.LIFECYCLE_IN_STOCK
            )
            exported = sum(
                1 for a in assets
                if a.lifecycle_status in ALLOCATED_LIFECYCLE_STATUSES
            )
            return in_stock, exported

        tree = []

        if not uncategorized_only:
            cat_qs = EquipmentAssetCategory.objects.filter(status='active').order_by('sort_order', 'name')
            if category_id:
                cat_qs = cat_qs.filter(pk=category_id)
            elif search:
                matched_cat_ids = set(asset_qs.values_list('category_id', flat=True))
                cat_qs = cat_qs.filter(
                    Q(pk__in=[i for i in matched_cat_ids if i]) | Q(name__icontains=search)
                )

            cat_qs = cat_qs.prefetch_related(
                Prefetch('assets', queryset=asset_qs, to_attr='filtered_assets')
            )

            for cat in cat_qs:
                assets = sorted(list(cat.filtered_assets), key=_asset_action_sort_key)
                children = _enrich_children(assets)
                if search and not children and search.lower() not in (cat.name or '').lower():
                    continue
                in_stock_count, exported_count = _stock_counts(assets)
                tree.append({
                    'id': f'cat-{cat.id}',
                    'key': f'cat-{cat.id}',
                    'category_id': cat.id,
                    'is_category': True,
                    'name': cat.name,
                    'code': cat.code,
                    'asset_count': len(children),
                    'in_stock_count': in_stock_count,
                    'exported_count': exported_count,
                    'children': children,
                })

        # Thiết bị chưa gắn loại — hiện khi không lọc loại cụ thể, hoặc lọc uncategorized
        if uncategorized_only or not category_id:
            uncategorized = sorted(
                list(asset_qs.filter(category__isnull=True)),
                key=_asset_action_sort_key,
            )
            if uncategorized or uncategorized_only:
                children = _enrich_children(uncategorized)
                in_stock_count, exported_count = _stock_counts(uncategorized)
                tree.append({
                    'id': 'cat-uncategorized',
                    'key': 'cat-uncategorized',
                    'category_id': None,
                    'is_category': True,
                    'is_uncategorized': True,
                    'name': 'Chưa phân loại',
                    'code': '',
                    'asset_count': len(children),
                    'in_stock_count': in_stock_count,
                    'exported_count': exported_count,
                    'children': children,
                })

        return Response(tree)


class EquipmentAssetViewSet(OptionalPaginationMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, HasModulePermission]
    module_key = 'materials'
    module_action_map = {
        'stats': 'view',
        'live_location': 'view',
        'movements': 'view',
        'lifecycle_actions': 'view',
        'lifecycle_action': 'edit',
    }
    pagination_class = LargeResultsPagination
    filterset_fields = [
        'lifecycle_status', 'status', 'current_project', 'current_building',
        'current_holder', 'system_type', 'category',
    ]
    search_fields = ['asset_code', 'name', 'model', 'serial_number', 'category__name']

    def get_queryset(self):
        return (
            EquipmentAsset.objects
            .select_related(
                'category', 'system_type', 'current_project', 'current_building',
                'current_holder', 'current_movement', 'created_by',
            )
            .order_by('category__sort_order', 'category__name', 'name', '-id')
        )

    def get_serializer_class(self):
        if self.action == 'list':
            return EquipmentAssetListSerializer
        return EquipmentAssetSerializer

    def perform_create(self, serializer):
        code = (serializer.validated_data.get('asset_code') or '').strip()
        if not code:
            code = _next_asset_code()
        serializer.save(created_by=self.request.user, asset_code=code)

    def perform_update(self, serializer):
        # Không cho đổi mã kho thành rỗng
        if 'asset_code' in serializer.validated_data:
            code = (serializer.validated_data.get('asset_code') or '').strip()
            if not code and serializer.instance:
                serializer.validated_data.pop('asset_code', None)
        serializer.save()

    @action(detail=False, methods=['get'], url_path='stats')
    def stats(self, request):
        # Tổng quan toàn kho — không phụ thuộc filter list (lifecycle/search…)
        qs = EquipmentAsset.objects.filter(status='active')
        rows = qs.values('lifecycle_status').annotate(count=Count('id'))
        by_status = {r['lifecycle_status']: r['count'] for r in rows}
        now = timezone.now()
        # Phiếu đang mở quá hạn của thiết bị còn active (khớp tab Cảnh báo quá hạn)
        overdue = EquipmentMovement.objects.filter(
            status=EquipmentMovement.STATUS_OPEN,
            expected_return_at__lt=now,
            asset__status='active',
        ).count()
        uncategorized_qs = qs.filter(category__isnull=True)
        uncategorized_rows = uncategorized_qs.values('lifecycle_status').annotate(count=Count('id'))
        unc_by_status = {r['lifecycle_status']: r['count'] for r in uncategorized_rows}
        unc_exported = sum(unc_by_status.get(s, 0) for s in ALLOCATED_LIFECYCLE_STATUSES)
        exported_total = sum(by_status.get(s, 0) for s in ALLOCATED_LIFECYCLE_STATUSES)
        return Response({
            'in_stock': by_status.get(EquipmentAsset.LIFECYCLE_IN_STOCK, 0),
            'allocated_project': by_status.get(EquipmentAsset.LIFECYCLE_ALLOCATED_PROJECT, 0),
            'allocated_maintenance': by_status.get(EquipmentAsset.LIFECYCLE_ALLOCATED_MAINTENANCE, 0),
            'allocated_incident': by_status.get(EquipmentAsset.LIFECYCLE_ALLOCATED_INCIDENT, 0),
            'allocated_construction': by_status.get(EquipmentAsset.LIFECYCLE_ALLOCATED_CONSTRUCTION, 0),
            'allocated_personal': by_status.get(EquipmentAsset.LIFECYCLE_ALLOCATED_PERSONAL, 0),
            'under_repair': by_status.get(EquipmentAsset.LIFECYCLE_UNDER_REPAIR, 0),
            'pending_replacement': by_status.get(EquipmentAsset.LIFECYCLE_PENDING_REPLACEMENT, 0),
            'exported': exported_total,
            'overdue': overdue,
            'total_active': qs.count(),
            'category_count': EquipmentAssetCategory.objects.filter(status='active').count(),
            'uncategorized_in_stock': unc_by_status.get(EquipmentAsset.LIFECYCLE_IN_STOCK, 0),
            'uncategorized_exported': unc_exported,
            'uncategorized_total': uncategorized_qs.count(),
        })

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.lifecycle_status != EquipmentAsset.LIFECYCLE_IN_STOCK:
            return Response(
                {'detail': 'Chỉ xóa được thiết bị đang trong kho. Hãy trả kho trước.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        instance.status = 'disposed'
        instance.save(update_fields=['status', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path='live-location')
    def live_location(self, request, pk=None):
        from .services.staff_presence_service import resolve_asset_live_location
        asset = self.get_object()
        on_date = request.query_params.get('date')
        return Response(resolve_asset_live_location(asset, on_date=on_date))

    @action(detail=True, methods=['get'], url_path='movements')
    def movements(self, request, pk=None):
        """Lịch sử phiếu mượn/trả của một thiết bị."""
        asset = self.get_object()
        qs = (
            EquipmentMovement.objects
            .filter(asset=asset)
            .select_related(
                'borrower', 'issued_by', 'received_by', 'project', 'building', 'linked_repair',
            )
            .order_by('-checkout_at', '-id')
        )
        page = self.paginate_queryset(qs)
        ser = EquipmentMovementListSerializer(page or qs, many=True)
        if page is not None:
            return self.get_paginated_response(ser.data)
        return Response(ser.data)

    @action(detail=True, methods=['get'], url_path='lifecycle-actions')
    def lifecycle_actions(self, request, pk=None):
        """Danh sách hành động hợp lệ theo trạng thái hiện tại."""
        asset = self.get_object()
        actions = []
        for key, spec in LIFECYCLE_ACTIONS.items():
            if asset.status == 'active' and asset.lifecycle_status in spec['from']:
                actions.append({'action': key, 'label': spec['label']})
            elif key == 'dispose' and asset.status == 'active' and asset.lifecycle_status in spec['from']:
                actions.append({'action': key, 'label': spec['label']})
        repair = get_latest_repair_for_asset(asset)
        return Response({
            'lifecycle_status': asset.lifecycle_status,
            'actions': actions,
            'latest_repair_id': repair.id if repair else None,
            'latest_repair_status': repair.status if repair else None,
        })

    @action(detail=True, methods=['post'], url_path='lifecycle-action')
    def lifecycle_action(self, request, pk=None):
        from rest_framework.exceptions import ValidationError as DRFValidationError
        action = request.data.get('action')
        notes = request.data.get('notes') or ''
        try:
            asset, repair = apply_lifecycle_action(
                asset_id=pk, actor=request.user, action=action, notes=notes,
            )
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        payload = EquipmentAssetSerializer(asset).data
        payload['created_repair_id'] = repair.id if repair else None
        return Response(payload)


from rest_framework.exceptions import ValidationError as DRFValidationError


class EquipmentMovementViewSet(OptionalPaginationMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, HasModulePermission]
    module_key = 'materials'
    module_action_map = {
        'borrower_context': 'view',
        'slip': 'view',
        'overdue': 'view',
        'checkout': 'edit',
        'checkin': 'edit',
        'transfer': 'edit',
        'location_lock': 'edit',
        'delete_slip': 'delete',
        # create() trả 405 — vẫn map để không nhầm thành create
        'create': 'edit',
    }
    pagination_class = LargeResultsPagination
    http_method_names = ['get', 'post', 'head', 'options']
    filterset_fields = [
        'status', 'asset', 'borrower', 'project', 'building',
        'destination_type', 'work_context_type', 'slip_code', 'return_slip_code',
    ]
    search_fields = [
        'code', 'slip_code', 'return_slip_code', 'asset__asset_code', 'asset__name',
        'purpose_label', 'borrower__full_name',
    ]

    def get_queryset(self):
        return (
            EquipmentMovement.objects
            .select_related(
                'asset', 'asset__category', 'project', 'building', 'borrower',
                'issued_by', 'received_by', 'linked_repair', 'target_repair',
                'personnel_task', 'project_task', 'construction_work',
            )
            .order_by('-checkout_at', '-id')
        )

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        p = self.request.query_params

        category_id = p.get('category_id')
        if category_id:
            qs = qs.filter(asset__category_id=category_id)

        checkout_from = p.get('checkout_from')
        if checkout_from:
            qs = qs.filter(checkout_at__date__gte=checkout_from)

        checkout_to = p.get('checkout_to')
        if checkout_to:
            qs = qs.filter(checkout_at__date__lte=checkout_to)

        return_from = p.get('return_from')
        if return_from:
            qs = qs.filter(actual_return_at__date__gte=return_from)

        return_to = p.get('return_to')
        if return_to:
            qs = qs.filter(actual_return_at__date__lte=return_to)

        overdue_only = (p.get('overdue_only') or '').lower() in ('1', 'true', 'yes')
        if overdue_only:
            now = timezone.now()
            qs = qs.filter(
                status=EquipmentMovement.STATUS_OPEN,
                expected_return_at__lt=now,
            )

        return qs

    def get_serializer_class(self):
        if self.action == 'list':
            return EquipmentMovementListSerializer
        return EquipmentMovementSerializer

    def create(self, request, *args, **kwargs):
        return Response(
            {'detail': 'Dùng POST /equipment-movements/checkout/ để xuất kho.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    @action(detail=False, methods=['get'], url_path='borrower-context')
    def borrower_context(self, request):
        """Gợi ý công trình / hạn trả theo phân công Điều phối của người mượn."""
        borrower_id = request.query_params.get('borrower_id')
        destination_type = request.query_params.get('destination_type') or 'maintenance'
        try:
            data = resolve_borrower_assignment(borrower_id, destination_type)
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        return Response(data)

    @action(detail=False, methods=['get'], url_path='slip')
    def slip(self, request):
        """
        Chi tiết phiếu mượn hoặc phiếu trả — tách biệt, không trộn.
        GET /equipment-movements/slip/?slip_code=PM-2026-0001&slip_type=borrow
        GET /equipment-movements/slip/?slip_code=PT-2026-0001&slip_type=return
        """
        slip_code = (request.query_params.get('slip_code') or '').strip()
        if not slip_code:
            return Response({'slip_code': 'Bắt buộc.'}, status=status.HTTP_400_BAD_REQUEST)

        raw_type = (request.query_params.get('slip_type') or '').strip().lower()
        if raw_type in ('borrow', 'checkout', 'muon', 'mượn'):
            slip_type = 'borrow'
        elif raw_type in ('return', 'checkin', 'tra', 'trả'):
            slip_type = 'return'
        elif slip_code.upper().startswith('PT-'):
            slip_type = 'return'
        else:
            slip_type = 'borrow'

        qs = self.get_queryset()
        if slip_type == 'return':
            qs = qs.filter(return_slip_code=slip_code, status=EquipmentMovement.STATUS_CLOSED)
        else:
            # Phiếu mượn: mọi dòng đã xuất trên phiếu — chỉ thông tin mượn (không phải phiếu trả)
            qs = qs.filter(slip_code=slip_code)
        items = list(qs.order_by('id'))
        if not items:
            return Response({'detail': 'Không tìm thấy phiếu.'}, status=status.HTTP_404_NOT_FOUND)

        first = items[0]
        borrower_name = getattr(first.borrower, 'full_name', None) if first.borrower_id else None
        building_name = resolve_movement_building_name(first)
        project_name = first.project.name if first.project_id else None

        if slip_type == 'return':
            return_dates = [
                timezone.localtime(m.actual_return_at).date()
                for m in items if m.actual_return_at
            ]
            return_date = max(return_dates).isoformat() if return_dates else None
            received_by_name = None
            if first.received_by_id:
                received_by_name = getattr(first.received_by, 'full_name', None)
            return Response({
                'slip_type': 'return',
                'slip_code': slip_code,
                'borrow_slip_code': first.slip_code or None,
                'destination_type': first.destination_type,
                'borrower': first.borrower_id,
                'borrower_name': borrower_name,
                'return_date': return_date,
                'received_by_name': received_by_name,
                'building_name': building_name,
                'project_name': project_name,
                'purpose_label': first.purpose_label,
                'item_count': len(items),
                'items': EquipmentMovementListSerializer(items, many=True).data,
            })

        checkout_dates = [
            timezone.localtime(m.checkout_at).date()
            for m in items if m.checkout_at
        ]
        checkout_date = min(checkout_dates).isoformat() if checkout_dates else None
        open_count = sum(1 for m in items if m.status == EquipmentMovement.STATUS_OPEN)
        issued_by_name = None
        if first.issued_by_id:
            issued_by_name = getattr(first.issued_by, 'full_name', None)
        return Response({
            'slip_type': 'borrow',
            'slip_code': slip_code,
            'destination_type': first.destination_type,
            'borrower': first.borrower_id,
            'borrower_name': borrower_name,
            'checkout_date': checkout_date,
            'issued_by_name': issued_by_name,
            'building_name': building_name,
            'project_name': project_name,
            'purpose_label': first.purpose_label,
            'item_count': len(items),
            'open_count': open_count,
            'items': EquipmentMovementListSerializer(items, many=True).data,
        })

    @action(detail=False, methods=['post'], url_path='delete-slip')
    def delete_slip(self, request):
        """
        Xóa task phiếu Xuất hoặc Trả.
        POST /equipment-movements/delete-slip/
        { "slip_code": "PM-2026-0001", "slip_type": "borrow" | "return" }
        """
        slip_code = request.data.get('slip_code') or request.query_params.get('slip_code')
        slip_type = request.data.get('slip_type') or request.query_params.get('slip_type') or 'borrow'
        try:
            result = delete_slip_task(
                slip_code=slip_code,
                slip_type=slip_type,
                actor=request.user,
            )
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)

    @action(detail=False, methods=['post'], url_path='checkout')
    def checkout(self, request):
        asset_id = request.data.get('asset_id')
        if not asset_id:
            return Response({'asset_id': 'Bắt buộc.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            movement = checkout_asset(asset_id=asset_id, actor=request.user, data=request.data)
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            EquipmentMovementSerializer(movement).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'], url_path='checkin')
    def checkin(self, request, pk=None):
        try:
            movement, repair = checkin_asset(movement_id=pk, actor=request.user, data=request.data)
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        payload = EquipmentMovementSerializer(movement).data
        payload['created_repair_id'] = repair.id if repair else None
        return Response(payload)

    @action(detail=True, methods=['post'], url_path='transfer')
    def transfer(self, request, pk=None):
        try:
            movement = transfer_asset(movement_id=pk, actor=request.user, data=request.data)
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        return Response(EquipmentMovementSerializer(movement).data)

    @action(detail=True, methods=['post'], url_path='location-lock')
    def location_lock(self, request, pk=None):
        try:
            movement = set_location_lock(
                movement_id=pk,
                location_locked=request.data.get('location_locked'),
            )
        except DRFValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)
        return Response(EquipmentMovementSerializer(movement).data)

    @action(detail=False, methods=['get'], url_path='overdue')
    def overdue(self, request):
        now = timezone.now()
        qs = self.filter_queryset(self.get_queryset()).filter(
            status=EquipmentMovement.STATUS_OPEN,
            expected_return_at__lt=now,
            asset__status='active',
        )
        page = self.paginate_queryset(qs)
        ser = EquipmentMovementListSerializer(page or qs, many=True)
        if page is not None:
            return self.get_paginated_response(ser.data)
        return Response(ser.data)
