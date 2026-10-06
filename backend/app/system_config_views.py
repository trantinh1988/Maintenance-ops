"""API quản lý cấu hình thiết bị theo công trình và hệ thống."""
from django.db.models import Case, IntegerField, Q, Value, When
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import SystemDeviceConfig, SystemType
from .permissions import HasModulePermission
from .resource_views import build_resource_sites
from .secret_box import decrypt_secret, encrypt_secret
from .system_config_service import (
    clean_note,
    clean_password,
    clean_text,
    find_system,
    load_catalog,
    parse_port,
    resolve_placement,
    save_prepared,
)
from .text_fold import fold_text

MODULE_KEY = 'resources_system_config'


class SystemDeviceConfigSerializer(serializers.ModelSerializer):
    building_name = serializers.SerializerMethodField()
    system_type_name = serializers.CharField(source='system_type.name', read_only=True)
    site_name = serializers.CharField(required=False, allow_blank=True, max_length=255)
    password = serializers.CharField(required=False, allow_blank=True, write_only=True)

    class Meta:
        model = SystemDeviceConfig
        fields = [
            'id',
            'building',
            'building_name',
            'site_name',
            'system_type',
            'system_type_name',
            'device_name',
            'host',
            'port',
            'username',
            'note',
            'password',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'building', 'created_at', 'updated_at']

    def get_building_name(self, obj):
        return obj.display_site() or None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['password'] = decrypt_secret(instance.password_encrypted)
        data['site_name'] = instance.display_site()
        return data

    def validate(self, attrs):
        catalog = self.context.get('catalog') or load_catalog()
        instance = self.instance
        site_label = clean_text(
            attrs.get('site_name', instance.display_site() if instance else ''),
            255,
        )
        device = clean_text(attrs.get('device_name', getattr(instance, 'device_name', '')), 255)
        host = clean_text(attrs.get('host', getattr(instance, 'host', '')), 255)
        username = clean_text(attrs.get('username', getattr(instance, 'username', '')), 255)
        if not site_label:
            raise serializers.ValidationError({'site_name': 'Vui lòng chọn công trình.'})
        if not device:
            raise serializers.ValidationError({'device_name': 'Vui lòng nhập thiết bị.'})
        if not host:
            raise serializers.ValidationError({'host': 'Vui lòng nhập IP hoặc tên miền.'})
        if not username:
            raise serializers.ValidationError({'username': 'Vui lòng nhập tên đăng nhập.'})

        system = attrs.get('system_type', getattr(instance, 'system_type', None))
        if system is None:
            raise serializers.ValidationError({'system_type': 'Vui lòng chọn hệ thống.'})
        if not isinstance(system, SystemType):
            system, system_error = find_system(system, catalog)
            if system_error:
                raise serializers.ValidationError({'system_type': system_error})

        port_source = attrs['port'] if 'port' in attrs else getattr(instance, 'port', None)
        port, port_error = parse_port(port_source)
        if port_error:
            raise serializers.ValidationError({'port': port_error})

        building, stored_site, place_error = resolve_placement(site_label, system, catalog)
        if place_error:
            raise serializers.ValidationError({'system_type': place_error})

        if instance is None or 'note' in attrs:
            attrs['note'] = clean_note(attrs.get('note', ''))

        password = clean_password(attrs.get('password', ''))
        if instance is None and not password:
            raise serializers.ValidationError({'password': 'Vui lòng nhập mật khẩu.'})

        attrs['site_name'] = stored_site
        attrs['building'] = building
        attrs['system_type'] = system
        attrs['device_name'] = device
        attrs['host'] = host
        attrs['port'] = port
        attrs['username'] = username
        attrs['password'] = password
        return attrs

    def create(self, validated_data):
        password = validated_data.pop('password', '')
        building = validated_data.pop('building', None)
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        prepared = {
            'existing': None,
            'building': building,
            'site_name': validated_data.get('site_name') or '',
            'system': validated_data['system_type'],
            'device_name': validated_data['device_name'],
            'host': validated_data['host'],
            'port': validated_data.get('port'),
            'username': validated_data['username'],
            'note': validated_data.get('note') or '',
            'password': password,
        }
        item, _action = save_prepared(prepared, user)
        return item

    def update(self, instance, validated_data):
        password = validated_data.pop('password', '')
        building = validated_data.pop('building', instance.building)
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        instance.building = building
        instance.site_name = validated_data.get('site_name', instance.site_name)
        instance.system_type = validated_data.get('system_type', instance.system_type)
        instance.device_name = validated_data.get('device_name', instance.device_name)
        instance.host = validated_data.get('host', instance.host)
        instance.port = validated_data.get('port', instance.port)
        instance.username = validated_data.get('username', instance.username)
        if 'note' in validated_data:
            instance.note = validated_data.get('note') or ''
        if password:
            instance.password_encrypted = encrypt_secret(password)
        if user is not None and getattr(user, 'is_authenticated', False):
            instance.updated_by = user
        instance.save()
        return instance


class SystemDeviceConfigViewSet(viewsets.ModelViewSet):
    queryset = SystemDeviceConfig.objects.select_related('building', 'system_type')
    serializer_class = SystemDeviceConfigSerializer
    permission_classes = [IsAuthenticated, HasModulePermission]
    module_key = MODULE_KEY
    module_action_map = {
        'sites': 'view',
    }

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.action in ('create', 'update', 'partial_update'):
            context['catalog'] = load_catalog()
        return context

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        site_name = clean_text(self.request.query_params.get('site_name'), 255)
        if site_name:
            queryset = queryset.filter(
                Q(site_name__iexact=site_name) | Q(building__name__iexact=site_name),
            )
        system_type = str(self.request.query_params.get('system_type') or '').strip()
        if system_type.isdigit():
            queryset = queryset.filter(system_type_id=int(system_type))
        raw = (self.request.query_params.get('search') or '').strip()
        if not raw:
            return queryset.order_by('building__name', 'site_name', 'system_type__name', 'device_name', 'id')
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
        ).order_by('search_rank', 'building__name', 'site_name', 'system_type__name', 'device_name', 'id')

    @action(detail=False, methods=['get'])
    def sites(self, request):
        return Response(build_resource_sites())
