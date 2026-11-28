"""API Khách hàng (GĐ1) — module quyền `customers`. Luật: services/customers.py."""
from django.db.models import Count, Q
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from .models import Customer, CustomerContact, CustomerGroup
from .permissions import HasModulePermission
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

    class Meta:
        model = Customer
        fields = [
            'id', 'code', 'name', 'kind', 'group', 'group_name', 'group_color', 'tax_code', 'address',
            'phone', 'email', 'note', 'aliases', 'status', 'contacts',
            'created_by_name', 'created_at', 'updated_at',
        ]
        read_only_fields = ['code', 'created_at', 'updated_at']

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
    module_action_map = {'import_excel': 'create', 'bulk_group': 'edit', 'merge': 'delete'}  # gộp xóa bản trùng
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
