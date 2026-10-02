"""API tài liệu Tài Nguyên — file theo hệ thống/hãng hoặc theo công trình."""
import logging

from django.db.models import Case, IntegerField, Prefetch, Q, Value, When
from rest_framework import mixins, viewsets, status as http_status
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Building, BuildingSystemType, ConstructionWork, Project, ResourceBrand, ResourceFile
from .permissions import ResourceBrandPermission, ResourceFilePermission
from .serializers import ResourceBrandSerializer, ResourceFileSerializer
from .text_fold import fold_text

logger = logging.getLogger(__name__)


def _clean_site_name(value):
    return ' '.join(str(value or '').split())


def build_resource_sites():
    """Công trình cây danh mục + tên công trình của Dự án và Hạng mục nhỏ. Trùng tên chỉ giữ một."""
    sites = {}

    def add(name, system_types=None, in_catalog=False):
        label = _clean_site_name(name)
        key = label.casefold()
        if not key:
            return
        bucket = sites.get(key)
        if bucket is None:
            bucket = {'name': label, 'in_catalog': False, 'system_types': {}}
            sites[key] = bucket
        if in_catalog:
            bucket['in_catalog'] = True
            bucket['name'] = label
        for item in system_types or []:
            bucket['system_types'][item['id']] = item

    buildings = Building.objects.filter(building_type='building').prefetch_related(
        Prefetch(
            'building_system_types',
            queryset=BuildingSystemType.objects.filter(is_active=True).select_related('system_type'),
        ),
    )
    for building in buildings:
        systems = []
        for link in building.building_system_types.all():
            system = link.system_type
            if system is None:
                continue
            systems.append({'id': system.id, 'name': system.name, 'code': system.code})
        add(building.name, systems, in_catalog=True)

    for building_name, linked_name in Project.objects.values_list('building_name', 'building__name'):
        add(building_name)
        add(linked_name)

    for name in ConstructionWork.objects.values_list('building_name', flat=True):
        add(name)

    rows = []
    for bucket in sites.values():
        rows.append({
            'name': bucket['name'],
            'in_catalog': bucket['in_catalog'],
            'system_types': sorted(
                bucket['system_types'].values(),
                key=lambda item: fold_text(item.get('name')),
            ),
        })
    rows.sort(key=lambda item: fold_text(item['name']))
    return rows


class ResourceBrandViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    """Thư viện hãng theo hệ thống, sắp A–Z. Cho phép thêm hãng vào hệ thống đã chọn."""
    queryset = ResourceBrand.objects.select_related('system_type').order_by('name')
    serializer_class = ResourceBrandSerializer
    permission_classes = [IsAuthenticated, ResourceBrandPermission]
    filterset_fields = ['system_type']
    pagination_class = None


class ResourceFileViewSet(viewsets.ModelViewSet):
    queryset = ResourceFile.objects.select_related(
        'building', 'system_type', 'brand', 'uploaded_by',
    )
    serializer_class = ResourceFileSerializer
    permission_classes = [IsAuthenticated, ResourceFilePermission]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filterset_fields = ['category', 'building', 'system_type', 'brand']
    ordering_fields = ['created_at', 'name', 'file_size']
    module_action_map = {'download': 'view'}

    def get_queryset(self):
        from .permissions import RESOURCE_CATEGORY_MODULES, user_has_module_action

        qs = super().get_queryset()
        allowed = [
            category
            for category, module in RESOURCE_CATEGORY_MODULES.items()
            if user_has_module_action(self.request.user, module, 'view')
        ]
        return qs.filter(category__in=allowed)

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        site_name = _clean_site_name(self.request.query_params.get('site_name'))
        if site_name:
            queryset = queryset.filter(
                Q(site_name__iexact=site_name) | Q(building__name__iexact=site_name),
            )
        raw = (self.request.query_params.get('search') or '').strip()
        if not raw:
            return queryset
        folded = fold_text(raw)
        tokens = [token for token in folded.split() if token]
        for token in tokens:
            queryset = queryset.filter(search_text__icontains=token)
        return queryset.annotate(
            search_rank=Case(
                When(search_text__istartswith=folded, then=Value(0)),
                When(search_text__icontains=folded, then=Value(1)),
                default=Value(2),
                output_field=IntegerField(),
            ),
        ).order_by('search_rank', 'name', '-created_at')

    def perform_create(self, serializer):
        serializer.save(uploaded_by=self.request.user)

    @action(detail=False, methods=['get'])
    def sites(self, request):
        return Response(build_resource_sites())

    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        from django.conf import settings
        from django.http import Http404

        from .project_document_utils import build_document_download_response

        doc = self.get_object()
        inline = request.query_params.get('inline', '').lower() in ('1', 'true', 'yes')
        try:
            return build_document_download_response(doc, inline=inline)
        except Http404:
            file_name = getattr(doc.file, 'name', None) if doc.file else None
            logger.warning(
                'Resource file not found: id=%s name=%r file=%r media_root=%r',
                doc.id,
                doc.name,
                file_name,
                str(settings.MEDIA_ROOT),
            )
            return Response(
                {'detail': 'Không tìm thấy file tài liệu.'},
                status=http_status.HTTP_404_NOT_FOUND,
            )
