"""API Khách hàng (GĐ1) — module quyền `customers`. Luật: services/customers.py."""
from django.db.models import Count, Q
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Customer, CustomerContact, CustomerGroup
from .permissions import HasModulePermission
from .services import customer_links as cl
from .services import customer_sites as cs_sites
from .services import customers as cs


class CustomerPagination(PageNumberPagination):
    """Trang Khách hàng nạp cả danh sách để lọc / đếm thẻ ở trình duyệt (vài trăm dòng)."""
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 1000


class CustomerGroupSerializer(serializers.ModelSerializer):
    customer_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = CustomerGroup
        fields = ['id', 'name', 'color', 'sort_order', 'description', 'customer_count']

    def validate_name(self, value):
        name = cs.clean(value, 100)
        if not name:
            raise serializers.ValidationError('Nhập tên nhóm.')
        others = CustomerGroup.objects.exclude(pk=getattr(self.instance, 'pk', None))
        if any(cs.fold(n) == cs.fold(name) for n in others.values_list('name', flat=True)):
            raise serializers.ValidationError(f'Đã có nhóm «{name}».')
        return name

    def validate_color(self, value):
        value = (value or '').strip()
        if value and not __import__('re').match(r'^#[0-9a-fA-F]{6}$', value):
            raise serializers.ValidationError('Màu dạng #rrggbb.')
        return value


class CustomerContactSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerContact
        fields = ['id', 'name', 'position', 'phone', 'email', 'note', 'is_primary']


class CustomerSerializer(serializers.ModelSerializer):
    contacts = CustomerContactSerializer(many=True, required=False)
    group_name = serializers.CharField(source='group.name', read_only=True, default=None)
    group_color = serializers.CharField(source='group.color', read_only=True, default=None)
    created_by_name = serializers.SerializerMethodField()
    stats = serializers.SerializerMethodField()
    buildings = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = [
            'id', 'code', 'name', 'kind', 'group', 'group_name', 'group_color', 'tax_code', 'address',
            'phone', 'email', 'note', 'aliases', 'status', 'contacts',
            'created_by_name', 'created_at', 'updated_at', 'stats', 'buildings',
        ]
        read_only_fields = ['code', 'created_at', 'updated_at']

    def get_stats(self, obj):
        """Số công trình / việc đã gắn: {building, incident, repair, construction, project, warranty}."""
        stats = self.context.get('customer_stats')
        if stats is None:
            stats = self.context['customer_stats'] = cl.stats_by_customer()
        return stats.get(obj.pk, {})

    def get_buildings(self, obj):
        """Danh sách công trình bảo trì — chỉ trả ở chi tiết (?id=), danh sách không cần."""
        if not self.context.get('with_buildings'):
            return None
        return cl.customer_buildings(obj.pk)

    def get_created_by_name(self, obj):
        user = obj.created_by
        return (user.full_name or user.username) if user else None

    def validate_name(self, value):
        name = cs.clean(value, 255)
        if not name:
            raise serializers.ValidationError('Nhập tên khách hàng.')
        dup = cs.find_duplicate(name, exclude_id=getattr(self.instance, 'pk', None))
        if dup:
            raise serializers.ValidationError(f'Đã có khách hàng «{dup[2]}» ({dup[1]}).')
        return name

    def validate_email(self, value):
        value = cs.clean(value, 254)
        if value and not cs.valid_email(value):
            raise serializers.ValidationError('Email không hợp lệ.')
        return value

    def validate_phone(self, value):
        return cs.clean_phone(value)

    def validate_tax_code(self, value):
        return cs.clean(value, 30)

    def validate_aliases(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError('Danh sách tên khác không hợp lệ.')
        out = []
        for item in value:
            name = cs.clean(item, 255)
            if name and cs.fold(name) not in {cs.fold(a) for a in out}:
                out.append(name)
        return out[:cs.MAX_ALIASES]

    def validate_contacts(self, value):
        for item in value:
            email = cs.clean(item.get('email'), 254)
            if email and not cs.valid_email(email):
                raise serializers.ValidationError(f'Email «{email}» của người liên hệ không hợp lệ.')
        return value

    def create(self, validated_data):
        contacts = validated_data.pop('contacts', [])
        return cs.create_customer(validated_data, contacts, user=self.context['request'].user)

    def update(self, instance, validated_data):
        contacts = validated_data.pop('contacts', None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if contacts is not None:
            cs.set_contacts(instance, contacts)
        return instance


class CustomerGroupViewSet(viewsets.ModelViewSet):
    permission_classes = [HasModulePermission]
    module_key = 'customers'
    serializer_class = CustomerGroupSerializer
    pagination_class = None

    def get_queryset(self):
        return CustomerGroup.objects.annotate(customer_count=Count('customers'))


class CustomerViewSet(viewsets.ModelViewSet):
    """?search= (mã, tên, địa chỉ, SĐT, email, MST, người liên hệ) · ?group=<id>|none · ?status= · ?kind="""
    permission_classes = [HasModulePermission]
    module_key = 'customers'
    module_action_map = {
        'import_excel': 'create', 'bulk_group': 'edit', 'merge': 'delete',  # gộp xóa bản trùng
        'set_buildings': 'edit', 'building_options': 'view', 'promote_site': 'edit',
        'links_summary': 'view', 'unlinked': 'view', 'assign_links': 'edit', 'auto_link': 'edit',
        'activity': 'view',
    }

    @action(detail=True, methods=['get'])
    def activity(self, request, pk=None):
        """Trang chi tiết khách hàng: công trình, việc đang mở, dòng thời gian năm, bảo hành, doanh thu (GĐ4b)."""
        from .services.customer_activity import customer_activity

        try:
            year = int(request.query_params.get('year') or 0) or None
        except ValueError:
            year = None
        customer = self.get_object()
        return Response({**customer_activity(request.user, customer, year), 'detail': self.get_serializer(customer).data})

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['with_buildings'] = self.action in ('retrieve', 'set_buildings')
        return context

    # ---------------------------------------------------------------- Công trình của khách hàng (GĐ2)

    @action(detail=True, methods=['post'], url_path='promote-site')
    def promote_site(self, request, pk=None):
        """{name} — tên công trình chỉ ghi trên phiếu → tạo công trình khách hàng, gắn mọi phiếu ghi tên đó."""
        customer = self.get_object()
        try:
            building, n = cs_sites.promote_name(customer, request.data.get('name'), user=request.user)
        except cs_sites.SiteError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'site': cs_sites.sites_by_id([building.pk]).get(building.pk), 'linked': n})

    @action(detail=True, methods=['post'], url_path='buildings')
    def set_buildings(self, request, pk=None):
        """{building_ids: [...]} = toàn bộ công trình bảo trì của khách hàng (công trình bỏ ra → chưa gắn)."""
        customer = self.get_object()
        ids = [int(i) for i in request.data.get('building_ids') or [] if str(i).isdigit()]
        result = cl.set_customer_buildings(customer, ids, user=request.user)
        return Response({**result, 'customer': self.get_serializer(customer).data})

    @action(detail=False, methods=['get'], url_path='building-options')
    def building_options(self, request):
        """Mọi công trình bảo trì (loại «Công trình») + khách hàng đang gắn — cho ô chọn công trình."""
        from .models import Building

        owners = cl.customers_for('building', list(cl.base_queryset('building').values_list('pk', flat=True)))
        rows = Building.objects.filter(building_type='building').select_related('parent').order_by('name')
        return Response([
            {'id': b.id, 'name': b.name, 'code': b.code, 'zone': b.parent.name if b.parent_id else '',
             'status': b.status, 'customer': owners.get(b.id)}
            for b in rows
        ])

    # ---------------------------------------------------------------- Gắn phiếu cũ (GĐ2)

    @action(detail=False, methods=['get'], url_path='links-summary')
    def links_summary(self, request):
        return Response(cl.summary())

    @action(detail=False, methods=['get'])
    def unlinked(self, request):
        kind = request.query_params.get('kind')
        if kind not in cl.KINDS:
            return Response({'detail': 'Loại không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        return Response(cl.unlinked(kind))

    @action(detail=False, methods=['post'], url_path='assign-links')
    def assign_links(self, request):
        """{kind, ids: [...], customer: id | null} — null = không thuộc khách hàng nào."""
        kind = request.data.get('kind')
        ids = [int(i) for i in request.data.get('ids') or [] if str(i).isdigit()]
        customer = request.data.get('customer')
        if kind not in cl.KINDS or not ids:
            return Response({'detail': 'Thiếu loại hoặc bản ghi.'}, status=status.HTTP_400_BAD_REQUEST)
        if customer not in (None, '') and not Customer.objects.filter(pk=customer).exists():
            return Response({'detail': 'Khách hàng không tồn tại.'}, status=status.HTTP_400_BAD_REQUEST)
        count = cl.assign_many(kind, ids, int(customer) if customer not in (None, '') else None, user=request.user)
        return Response({'updated': count})

    @action(detail=False, methods=['post'], url_path='auto-link')
    def auto_link(self, request):
        """Gắn mọi bản ghi chưa gắn mà tên khớp đúng một khách hàng. dry_run=1 = chỉ đếm."""
        dry_run = str(request.data.get('dry_run', '0')).lower() in ('1', 'true', 'yes')
        return Response({'result': cl.auto_link_all(apply=not dry_run), 'applied': not dry_run})
    serializer_class = CustomerSerializer
    pagination_class = CustomerPagination

    def get_queryset(self):
        qs = Customer.objects.select_related('group', 'created_by').prefetch_related('contacts')
        params = self.request.query_params
        group = params.get('group')
        if group == 'none':
            qs = qs.filter(group__isnull=True)
        elif group and group.isdigit():
            qs = qs.filter(group_id=int(group))
        if params.get('status') in ('active', 'inactive'):
            qs = qs.filter(status=params['status'])
        if params.get('kind') in ('company', 'person'):
            qs = qs.filter(kind=params['kind'])
        search = cs.clean(params.get('search'), 100)
        if search:
            qs = qs.filter(
                Q(code__icontains=search) | Q(name__icontains=search) | Q(address__icontains=search)
                | Q(phone__icontains=search) | Q(email__icontains=search) | Q(tax_code__icontains=search)
                | Q(contacts__name__icontains=search)
                | Q(contacts__phone__icontains=search)
            ).distinct()
        return qs.order_by('name', 'id')

    @action(detail=False, methods=['post'], url_path='import', parser_classes=[MultiPartParser, FormParser, JSONParser])
    def import_excel(self, request):
        """Nhập Excel: dry_run=1 (mặc định) = xem trước từng dòng, dry_run=0 = tạo các dòng «ok»."""
        upload = request.FILES.get('file')
        if not upload:
            return Response({'detail': 'Chọn file Excel (.xlsx).'}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > cs.MAX_IMPORT_BYTES:
            return Response({'detail': 'File tối đa 5 MB.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            rows = cs.parse(upload.read())
        except cs.ImportFileError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        dry_run = str(request.data.get('dry_run', '1')).lower() not in ('0', 'false', 'no')
        if dry_run:
            return Response({'rows': rows})
        result = cs.commit(rows, user=request.user)
        return Response({**result, 'rows': rows})

    @action(detail=False, methods=['post'], url_path='bulk-group')
    def bulk_group(self, request):
        """{ids: [...], group: id | null} — đổi nhóm nhiều khách hàng một lần."""
        ids = [int(i) for i in request.data.get('ids') or [] if str(i).isdigit()]
        group = request.data.get('group')
        if group not in (None, '') and not CustomerGroup.objects.filter(pk=group).exists():
            return Response({'detail': 'Nhóm không tồn tại.'}, status=status.HTTP_400_BAD_REQUEST)
        if not ids:
            return Response({'detail': 'Chưa chọn khách hàng.'}, status=status.HTTP_400_BAD_REQUEST)
        updated = Customer.objects.filter(pk__in=ids).update(group_id=group or None)
        return Response({'updated': updated})

    @action(detail=True, methods=['post'])
    def merge(self, request, pk=None):
        """{source_ids: [...]} — gộp các khách hàng khác vào khách hàng này (xóa bản gộp)."""
        target = self.get_object()
        ids = [int(i) for i in request.data.get('source_ids') or [] if str(i).isdigit()]
        sources = list(Customer.objects.filter(pk__in=ids).exclude(pk=target.pk))
        if not sources:
            return Response({'detail': 'Chọn khách hàng cần gộp.'}, status=status.HTTP_400_BAD_REQUEST)
        merged = cs.merge_customers(target, sources)
        target.refresh_from_db()
        return Response({'merged': merged, 'customer': self.get_serializer(target).data})


CUSTOMER_PICKER_MODULES = ('customers', 'buildings', 'repairs', 'assignments_construction', 'projects',
                           'maintenance_warranty')


class CustomerOptionsView(APIView):
    """Danh sách khách hàng cho ô «Khách hàng» trong form phiếu / công trình (GĐ3).
    Ai xem được trang Khách hàng, hoặc tạo / sửa được một module có ô này, đều đọc được (tên + liên hệ để
    tự điền phiếu); thêm khách hàng mới vẫn cần quyền Tạo Khách hàng."""

    def get(self, request):
        from .permissions import user_has_module_action

        user = request.user
        allowed = user_has_module_action(user, 'customers', 'view') or any(
            user_has_module_action(user, module, action)
            for module in CUSTOMER_PICKER_MODULES for action in ('create', 'edit')
        )
        if not allowed:
            return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
        return Response({
            'customers': cl.picker_options(),
            'groups': list(CustomerGroup.objects.order_by('sort_order', 'name').values('id', 'name', 'color')),
            'can_create': user_has_module_action(user, 'customers', 'create'),
        })


# ---------------------------------------------------------------- Công trình của khách hàng (2026-12-03)

SITE_WRITE_MODULES = ('customers', 'buildings', 'repairs', 'assignments_construction', 'projects', 'incidents')


def _can_site(user, write):
    from .permissions import user_has_module_action

    actions = ('create', 'edit') if write else ('view', 'create', 'edit')
    return any(user_has_module_action(user, m, a) for m in SITE_WRITE_MODULES for a in actions)


def _site_data(data):
    out = {k: data.get(k) for k in ('name', 'code', 'address') if k in data}
    if 'contacts' in data:
        out['contacts'] = data.get('contacts') if isinstance(data.get('contacts'), list) else []
    if 'customer_id' in data:
        raw = data.get('customer_id')
        if raw in (None, '', 'none', 'null'):
            out['customer_id'] = None
        else:
            try:
                out['customer_id'] = int(raw)
            except (TypeError, ValueError):
                raise cs_sites.SiteError('Khách hàng không hợp lệ.')
            if not Customer.objects.filter(pk=out['customer_id']).exists():
                raise cs_sites.SiteError('Khách hàng không tồn tại.')
    return out



class SiteOptionsView(APIView):
    """Công trình cho ô «Công trình» của Sửa chữa / Hạng mục nhỏ / Dự án / Sự cố: bảo trì + công trình khách
    hàng, kèm địa chỉ, liên hệ chính, khách hàng (services/customer_sites.py)."""

    def get(self, request):
        if not _can_site(request.user, write=False):
            return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
        return Response({'sites': cs_sites.site_options(), 'can_create': _can_site(request.user, write=True)})


class SiteView(APIView):
    """POST sites/ = tạo công trình khách hàng · GET / PATCH sites/<id>/ = xem / sửa (tên, mã, địa chỉ, liên hệ,
    khách hàng) · POST sites/<id>/to-maintenance/ = chuyển thành công trình bảo trì (lên cây, quyền Sửa
    Công trình bảo trì)."""

    def _get(self, pk):
        from .models import Building

        return Building.objects.filter(pk=pk, building_type__in=cs_sites.SITE_TYPES).select_related('parent').first()

    def _payload(self, b):
        return cs_sites.sites_by_id([b.pk]).get(b.pk)

    def get(self, request, pk):
        if not _can_site(request.user, write=False):
            return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
        b = self._get(pk)
        if b is None:
            return Response({'detail': 'Không tìm thấy công trình.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(self._payload(b))

    def post(self, request, pk=None, op=None):
        from .permissions import user_has_module_action

        if pk is None:
            if not _can_site(request.user, write=True):
                return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
            try:
                data = _site_data(request.data)
                b = cs_sites.create_site(data, customer_id=data.get('customer_id'), user=request.user)
            except cs_sites.SiteError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
            return Response(self._payload(b), status=status.HTTP_201_CREATED)
        if op != 'to-maintenance':
            return Response(status=status.HTTP_404_NOT_FOUND)
        if not user_has_module_action(request.user, 'buildings', 'edit'):
            return Response({'detail': 'Cần quyền Sửa Công trình bảo trì.'}, status=status.HTTP_403_FORBIDDEN)
        b = self._get(pk)
        if b is None:
            return Response({'detail': 'Không tìm thấy công trình.'}, status=status.HTTP_404_NOT_FOUND)
        if b.building_type == 'site':
            b.building_type = 'building'
            b.save(update_fields=['building_type', 'updated_at'])
        return Response(self._payload(b))

    def patch(self, request, pk):
        if not _can_site(request.user, write=True):
            return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
        b = self._get(pk)
        if b is None:
            return Response({'detail': 'Không tìm thấy công trình.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            cs_sites.update_site(b, _site_data(request.data), user=request.user)
        except cs_sites.SiteError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(self._payload(b))
