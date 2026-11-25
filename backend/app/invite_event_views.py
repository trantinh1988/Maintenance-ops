"""Sự kiện & Thiệp mời — services/invite_events.py.

Quản trị (module `events`: Xem / Tạo / Sửa / Xóa; mặc định admin, manager, hr):
- /api/invite-events/                    CRUD sự kiện (+ `stats` từng sự kiện)
- /api/invite-events/<id>/preview-link/  link xem thử (cả khi đang tắt / chưa tới ngày), 2 giờ
- /api/invite-events/<id>/add-staff/     thêm hồ sơ nhân viên: {staff_ids} | {departments} | {all: true}
- /api/invite-events/staff-options/      hồ sơ nhân viên đang làm để chọn (Tạo hoặc Sửa)
- /api/invite-guests/?event=<id>         khách mời (CRUD), `<id>/checkin/` check-in tay (Sửa)

Công khai (không JWT, giới hạn theo IP — tên miền thiepmoi.… chỉ mở đúng các đường này):
- GET  /api/public/invite/<code>/        thiệp theo link chung (slug) hoặc link riêng (mã khách)
- POST /api/public/invite/<code>/rsvp/   xác nhận tham dự (chỉ link riêng)
"""
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import InviteEvent, InviteGuest
from .permissions import HasModulePermission, user_has_module_action
from .services import invite_events as ie


class InviteEventSerializer(serializers.ModelSerializer):
    stats = serializers.SerializerMethodField()
    state = serializers.SerializerMethodField()
    public_url = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = InviteEvent
        fields = [
            'id', 'slug', 'title', 'layout', 'palette', 'effects', 'is_active', 'valid_from', 'valid_to',
            'rsvp_deadline', 'start_at', 'end_at', 'venue', 'address', 'map_url', 'dress_code', 'content',
            'created_by_name', 'created_at', 'updated_at', 'stats', 'state', 'public_url',
        ]
        read_only_fields = ['created_at', 'updated_at']

    def get_stats(self, obj):
        stats = (self.context.get('stats') or {})
        if obj.pk in stats:
            return stats[obj.pk]
        return ie.guest_stats([obj.pk]).get(obj.pk, dict(ie.EMPTY_STATS))

    def get_state(self, obj):
        if not obj.is_active:
            return 'off'
        return ie.event_state(obj)

    def get_public_url(self, obj):
        return ie.event_url(obj)

    def get_created_by_name(self, obj):
        user = obj.created_by
        return (user.full_name or user.username) if user else ''

    def validate(self, attrs):
        instance = self.instance
        layout = attrs.get('layout', instance.layout if instance else 'led')
        palette = attrs.get('palette', instance.palette if instance else '')
        try:
            attrs['layout'], attrs['palette'] = ie.clean_layout(layout, palette)
            if 'slug' in attrs or instance is None:
                attrs['slug'] = ie.clean_slug(attrs.get('slug', ''), exclude_id=instance.pk if instance else None)
            if 'content' in attrs or 'layout' in attrs or instance is None:
                raw = attrs.get('content', instance.content if instance else None)
                attrs['content'] = ie.clean_content(raw, attrs['layout'])
        except ie.InviteError as exc:
            raise serializers.ValidationError({'detail': str(exc)})
        title = (attrs.get('title', instance.title if instance else '') or '').strip()
        if not title:
            raise serializers.ValidationError({'title': 'Nhập tên sự kiện.'})
        valid_from = attrs.get('valid_from', instance.valid_from if instance else None)
        valid_to = attrs.get('valid_to', instance.valid_to if instance else None)
        if valid_from and valid_to and valid_to <= valid_from:
            raise serializers.ValidationError({'valid_to': 'Ngày hết hiệu lực phải sau ngày bắt đầu.'})
        start_at = attrs.get('start_at', instance.start_at if instance else None)
        end_at = attrs.get('end_at', instance.end_at if instance else None)
        if start_at and end_at and end_at < start_at:
            raise serializers.ValidationError({'end_at': 'Giờ kết thúc phải sau giờ bắt đầu.'})
        return attrs


class InviteEventViewSet(viewsets.ModelViewSet):
    permission_classes = [HasModulePermission]
    module_key = 'events'
    module_action_map = {
        'preview_link': 'view',
        'add_staff': 'edit',
        'staff_options': 'view',
    }
    serializer_class = InviteEventSerializer
    pagination_class = None
    queryset = InviteEvent.objects.select_related('created_by').all()

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if self.action == 'list':
            ctx['stats'] = ie.guest_stats()
        return ctx

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=['get'], url_path='preview-link')
    def preview_link(self, request, pk=None):
        event = self.get_object()
        token = ie.preview_token(event)
        return Response({'url': f'{ie.event_url(event)}?preview={token}', 'token': token, 'expires_in': ie.PREVIEW_MAX_AGE})

    @action(detail=True, methods=['post'], url_path='add-staff')
    def add_staff(self, request, pk=None):
        event = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        staff_ids = data.get('staff_ids') or []
        departments = data.get('departments') or []
        all_staff = bool(data.get('all'))
        if not (staff_ids or departments or all_staff):
            return Response({'detail': 'Chọn nhân viên, phòng ban hoặc tất cả.'}, status=status.HTTP_400_BAD_REQUEST)
        if not isinstance(staff_ids, list) or not isinstance(departments, list):
            return Response({'detail': 'Dữ liệu không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            created = ie.add_staff_guests(event, staff_ids=staff_ids, departments=departments, all_staff=all_staff)
        return Response({'created': created})

    @action(detail=False, methods=['get'], url_path='staff-options')
    def staff_options(self, request):
        from app.services.people import staff_profiles

        user = request.user
        if not (user_has_module_action(user, 'events', 'create') or user_has_module_action(user, 'events', 'edit')):
            return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
        rows = [
            {
                'id': u.id, 'name': u.full_name or u.username, 'department': u.department or '',
                'telegram_linked': bool(u.telegram_chat_id),
            }
            for u in staff_profiles(active=True)
        ]
        return Response(rows)


class InviteGuestSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    staff_telegram = serializers.SerializerMethodField()
    checkin_by_name = serializers.SerializerMethodField()

    class Meta:
        model = InviteGuest
        fields = [
            'id', 'event', 'code', 'salutation', 'name', 'title', 'company', 'phone', 'group', 'table_no', 'staff',
            'internal_note', 'first_viewed_at', 'last_viewed_at', 'view_count', 'rsvp', 'rsvp_at', 'rsvp_answers',
            'rsvp_note', 'checkin_at', 'checkin_by_name', 'created_at', 'url', 'staff_telegram',
        ]
        read_only_fields = [
            'code', 'staff', 'first_viewed_at', 'last_viewed_at', 'view_count', 'rsvp_at', 'rsvp_answers',
            'rsvp_note', 'checkin_at', 'created_at',
        ]

    def get_url(self, obj):
        return ie.guest_url(obj)

    def get_staff_telegram(self, obj):
        return bool(obj.staff and obj.staff.telegram_chat_id)

    def get_checkin_by_name(self, obj):
        user = obj.checkin_by
        return (user.full_name or user.username) if user else ''

    def validate(self, attrs):
        if self.instance is not None and 'event' in attrs and attrs['event'].pk != self.instance.event_id:
            raise serializers.ValidationError({'event': 'Không chuyển khách sang sự kiện khác.'})
        name = (attrs.get('name', self.instance.name if self.instance else '') or '').strip()
        if not name:
            raise serializers.ValidationError({'name': 'Nhập tên khách mời.'})
        attrs['name'] = name
        salutation = attrs.get('salutation', self.instance.salutation if self.instance else '')
        if salutation not in ie.SALUTATIONS:
            raise serializers.ValidationError({'salutation': 'Danh xưng không hợp lệ.'})
        group = attrs.get('group', self.instance.group if self.instance else 'customer')
        if group not in ie.GROUPS:
            raise serializers.ValidationError({'group': 'Nhóm không hợp lệ.'})
        rsvp = attrs.get('rsvp')
        if rsvp is not None and rsvp not in ('pending', 'yes', 'no'):
            raise serializers.ValidationError({'rsvp': 'Phản hồi không hợp lệ.'})
        return attrs


class InviteGuestViewSet(viewsets.ModelViewSet):
    """Khách của một sự kiện. Ban tổ chức sửa được phản hồi thay khách (khách báo qua điện thoại)."""

    permission_classes = [HasModulePermission]
    module_key = 'events'
    module_action_map = {'checkin': 'edit'}
    serializer_class = InviteGuestSerializer
    pagination_class = None

    def get_queryset(self):
        qs = InviteGuest.objects.select_related('staff', 'checkin_by')
        event_id = self.request.query_params.get('event')
        if self.action == 'list':
            if not (event_id or '').isdigit():
                return qs.none()
            qs = qs.filter(event_id=int(event_id))
        return qs

    def perform_create(self, serializer):
        serializer.save(code=ie.new_code())

    def perform_update(self, serializer):
        before = serializer.instance.rsvp
        guest = serializer.save()
        if guest.rsvp != before:
            guest.rsvp_at = timezone.now() if guest.rsvp != 'pending' else None
            guest.save(update_fields=['rsvp_at'])

    @action(detail=True, methods=['post'])
    def checkin(self, request, pk=None):
        guest = self.get_object()
        undo = bool((request.data or {}).get('undo')) if isinstance(request.data, dict) else False
        if undo:
            guest.checkin_at, guest.checkin_by = None, None
        else:
            guest.checkin_at, guest.checkin_by = timezone.now(), request.user
        guest.save(update_fields=['checkin_at', 'checkin_by'])
        return Response(self.get_serializer(guest).data)


# ---------------------------------------------------------------- công khai
NOT_FOUND = {'detail': 'Không tìm thấy thiệp mời.'}


def _no_store(response):
    response['Cache-Control'] = 'no-store'
    response['X-Robots-Tag'] = 'noindex, nofollow'
    return response


class PublicInviteView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'invite_view'

    def get(self, request, code):
        preview = request.query_params.get('preview') or ''
        event, guest = ie.resolve(code, preview)
        if event is None:
            return _no_store(Response(NOT_FOUND, status=status.HTTP_404_NOT_FOUND))
        is_preview = ie.preview_event_id(preview) == event.pk
        state = ie.event_state(event)
        if is_preview:
            forced = request.query_params.get('as')
            state = forced if forced in ('upcoming', 'open', 'ended') else 'open'
            # Xem thử mẫu khác mà chưa lưu (nút «Xem thử mẫu này» ở trang quản trị): chỉ đổi trên bản trong bộ nhớ
            if request.query_params.get('layout'):
                try:
                    event.layout, event.palette = ie.clean_layout(
                        request.query_params.get('layout'), request.query_params.get('palette'),
                    )
                except ie.InviteError:
                    pass
        elif guest is not None and state == 'open':
            ie.record_view(guest)
        return _no_store(Response(ie.public_payload(event, guest, state=state, preview=is_preview)))


class PublicInviteRsvpView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'invite_rsvp'

    def post(self, request, code):
        event, guest = ie.resolve(code)
        if event is None or guest is None:
            return _no_store(Response(NOT_FOUND, status=status.HTTP_404_NOT_FOUND))
        try:
            guest = ie.save_rsvp(guest, request.data)
        except ie.InviteError as exc:
            return _no_store(Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST))
        return _no_store(Response({
            'rsvp': guest.rsvp, 'rsvp_answers': guest.rsvp_answers, 'rsvp_note': guest.rsvp_note,
        }))
