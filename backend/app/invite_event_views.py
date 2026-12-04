"""Sự kiện & Thiệp mời — services/invite_events.py.

Quản trị (module `events`: Xem / Tạo / Sửa / Xóa; mặc định admin, manager, hr):
- /api/invite-events/                    CRUD sự kiện (+ `stats` từng sự kiện)
- /api/invite-events/<id>/preview-link/  link xem thử (cả khi đang tắt / chưa tới ngày), 2 giờ
- /api/invite-events/<id>/add-staff/     thêm hồ sơ nhân viên: {staff_ids} | {departments} | {all: true}
- /api/invite-events/staff-options/      hồ sơ nhân viên đang làm để chọn (Tạo hoặc Sửa)
- /api/invite-guests/?event=<id>         khách mời (CRUD), `<id>/checkin/` check-in tay (Sửa)

Công khai (không JWT, giới hạn theo IP — tên miền sukien.… chỉ mở đúng các đường này):
- GET  /api/public/invite/<code>/        thiệp theo link chung (slug) hoặc link riêng (mã khách)
- POST /api/public/invite/<code>/rsvp/   xác nhận tham dự (chỉ link riêng)
"""
from django.db import transaction
from django.http import HttpResponse, HttpResponseNotModified
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import InviteAlbumPhoto, InviteEvent, InviteGuest, InviteTemplate
from .permissions import HasModulePermission, user_has_module_action
from .services import invite_events as ie
from .services import invite_telegram as it
from .services import invite_media as im


class InviteEventSerializer(serializers.ModelSerializer):
    stats = serializers.SerializerMethodField()
    state = serializers.SerializerMethodField()
    public_url = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    has_background = serializers.SerializerMethodField()
    album_count = serializers.SerializerMethodField()
    template_id = serializers.IntegerField(write_only=True, required=False, allow_null=True)

    class Meta:
        model = InviteEvent
        fields = [
            'id', 'slug', 'title', 'layout', 'palette', 'effects', 'is_active', 'valid_from', 'valid_to',
            'rsvp_deadline', 'start_at', 'end_at', 'venue', 'address', 'map_url', 'dress_code', 'content',
            'remind_rsvp_days', 'remind_event_days', 'notify_user_ids', 'daily_summary',
            'background_dim', 'has_background', 'album_count', 'template_id',
            'created_by_name', 'created_at', 'updated_at', 'stats', 'state', 'public_url',
        ]
        read_only_fields = ['created_at', 'updated_at']

    def get_stats(self, obj):
        stats = (self.context.get('stats') or {})
        if obj.pk in stats:
            return stats[obj.pk]
        return ie.guest_stats([obj.pk]).get(obj.pk, dict(ie.EMPTY_STATS))

    def get_has_background(self, obj):
        return bool(obj.background_version)

    def get_album_count(self, obj):
        return InviteAlbumPhoto.objects.filter(event_id=obj.pk).count()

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
        template_id = attrs.pop('template_id', None)
        if template_id and instance is None:
            template = InviteTemplate.objects.filter(pk=template_id).first()
            if template is None:
                raise serializers.ValidationError({'template_id': 'Không tìm thấy mẫu của công ty.'})
            attrs = im.apply_template(template, attrs)
            self.context['template'] = template
        if 'background_dim' in attrs:
            attrs['background_dim'] = im.clean_dim(attrs['background_dim'])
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
        if 'notify_user_ids' in attrs:
            try:
                attrs['notify_user_ids'] = it.clean_notify_ids(attrs['notify_user_ids'])
            except ValueError as exc:
                raise serializers.ValidationError({'notify_user_ids': str(exc)})
        for field, top in (('remind_rsvp_days', 30), ('remind_event_days', 14)):
            if field in attrs and attrs[field] > top:
                raise serializers.ValidationError({field: f'Tối đa {top} ngày.'})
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
        'send_telegram': 'edit',
        'remind': 'edit',
        'import_guests': 'edit',
        'notify_options': 'view',
        'stats_options': 'view',
        'background': 'edit',
        'background_image': 'view',
        'album': 'view',
        'album_photo': 'edit',
        'checkin_code': 'edit',
        'save_template': 'create',
    }
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    serializer_class = InviteEventSerializer
    pagination_class = None
    queryset = InviteEvent.objects.select_related('created_by').defer('background').all()

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if self.action == 'list':
            ctx['stats'] = ie.guest_stats()
        return ctx

    def perform_create(self, serializer):
        extra = {}
        if 'notify_user_ids' not in serializer.validated_data:
            extra['notify_user_ids'] = it.default_notify_ids(self.request.user)
        template = serializer.context.get('template')
        if template is not None and template.background_version:
            full = InviteTemplate.objects.get(pk=template.pk)
            extra.update(background=full.background, background_version=full.background_version)
        serializer.save(created_by=self.request.user, **extra)

    @action(detail=True, methods=['post'], url_path='send-telegram')
    def send_telegram(self, request, pk=None):
        """Gửi thiệp qua bot (Telegram hoặc Zalo, theo kênh của từng người). {guest_ids} | {departments} | {} = mọi khách
        nội bộ; resend; dry_run = chỉ xem trước (`by_channel` = số sẽ nhận qua từng kênh)."""
        event = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        guest_ids = data.get('guest_ids')
        departments = data.get('departments') or None
        if guest_ids is not None and not isinstance(guest_ids, list):
            return Response({'detail': 'Danh sách khách không hợp lệ.'}, status=status.HTTP_400_BAD_REQUEST)
        send, already, missing = it.plan_send(event, guest_ids=guest_ids, departments=departments, resend=bool(data.get('resend')))
        by_channel = {'telegram': 0, 'zalo': 0}
        for g in send:
            channel = it.guest_channel(g)
            if channel in by_channel:
                by_channel[channel] += 1
        body = {
            'bot_ready': it.can_deliver(),
            'send': len(send),
            'by_channel': by_channel,
            'already': len(already),
            'missing': [
                {'id': g.id, 'name': ' '.join(x for x in (g.salutation, g.name) if x), 'internal': bool(g.staff_id), 'url': ie.guest_url(g)}
                for g in missing
            ],
        }
        if data.get('dry_run'):
            return Response(body)
        if not body['bot_ready']:
            return Response({**body, 'detail': 'Bot nhắn tin đang tắt hoặc chưa có token (Hệ thống → Bot nhắn tin).'},
                            status=status.HTTP_400_BAD_REQUEST)
        body['queued'] = it.queue_send(send)
        return Response(body)

    @action(detail=True, methods=['post'])
    def remind(self, request, pk=None):
        """Nhắc ngay khách nội bộ chưa xác nhận (đã liên kết Telegram / Zalo). dry_run = chỉ đếm."""
        event = self.get_object()
        pairs = it.pending_reminders(event)
        if (request.data or {}).get('dry_run') if isinstance(request.data, dict) else False:
            return Response({'count': len(pairs), 'bot_ready': it.can_deliver()})
        if not it.can_deliver():
            return Response({'detail': 'Bot nhắn tin đang tắt hoặc chưa có token (Hệ thống → Bot nhắn tin).'},
                            status=status.HTTP_400_BAD_REQUEST)
        return Response({'sent': it.send_rsvp_reminders(event, pairs), 'count': len(pairs)})

    @action(detail=True, methods=['post'], url_path='import-guests')
    def import_guests(self, request, pk=None):
        """Nhập khách từ Excel (file mẫu tải ở trang). dry_run=1 → chỉ kiểm tra, trả từng dòng."""
        from .services import invite_import

        event = self.get_object()
        upload = request.FILES.get('file')
        if upload is None:
            return Response({'detail': 'Chưa chọn file Excel.'}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > invite_import.MAX_BYTES:
            return Response({'detail': 'File tối đa 5 MB.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            rows = invite_import.parse(upload.read(), event)
        except invite_import.ImportError_ as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        dry = str(request.data.get('dry_run', '')).lower() in ('1', 'true', 'yes')
        created = 0 if dry else invite_import.commit(rows, event)
        return Response({'rows': rows, 'created': created, 'dry_run': dry})

    @action(detail=False, methods=['get'], url_path='notify-options')
    def notify_options(self, request):
        """Tài khoản có quyền Xem Sự kiện (người nhận báo cáo phản hồi), kèm kênh bot (Telegram / Zalo)."""
        from .services.messaging import channel_of
        from .models import User
        from .services.people import profile_q

        rows = []
        for u in User.objects.filter(status='active', is_terminated=False).exclude(profile_q()).order_by('full_name'):
            if not user_has_module_action(u, 'events', 'view'):
                continue
            target = it.chat_user(u)
            rows.append({'id': u.id, 'name': u.full_name or u.username, 'role': u.role,
                         'telegram_linked': target is not None,
                         'channel': channel_of(target) if target is not None else None})
        return Response(rows)

    @action(detail=True, methods=['get'], url_path='stats-options')
    def stats_options(self, request, pk=None):
        """Gợi ý «Nhìn lại một năm»: các chỉ số của hệ thống kèm số thật theo năm (`?year=`)."""
        from .services import invite_stats

        event = self.get_object()
        raw = request.query_params.get('year') or ''
        year = int(raw) if raw.isdigit() and 2000 <= int(raw) <= 2100 else invite_stats.default_year(event)
        return Response({'year': year, 'default_year': invite_stats.default_year(event), 'options': invite_stats.options(year)})

    @action(detail=True, methods=['post', 'delete'])
    def background(self, request, pk=None):
        """POST ảnh (multipart `image`) = đặt ảnh nền riêng · DELETE = về nền mặc định của mẫu."""
        event = self.get_object()
        if request.method == 'DELETE':
            im.clear_background(event)
            return Response(self.get_serializer(event).data)
        upload = request.FILES.get('image')
        if upload is None:
            return Response({'detail': 'Chưa chọn ảnh.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            im.set_background(event, upload.read())
        except im.MediaError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(self.get_serializer(event).data)

    @action(detail=True, methods=['get'], url_path='background-image')
    def background_image(self, request, pk=None):
        """Ảnh nền riêng cho trang quản trị (in thiệp / xuất JPG vẽ trên canvas cần ảnh cùng nguồn, có JWT)."""
        event = self.get_object()
        if not event.background_version:
            return HttpResponse(status=404)
        row = InviteEvent.objects.only('background', 'background_version').get(pk=event.pk)
        response = _image_response(request, row.background, row.background_version)
        response['Cache-Control'] = 'private, no-cache'
        return response

    @action(detail=True, methods=['get', 'post'])
    def album(self, request, pk=None):
        """GET = ảnh album (link ảnh công khai kèm token xem thử) · POST nhiều file `images` (+ `caption`)."""
        event = self.get_object()
        if request.method == 'POST':
            if not user_has_module_action(request.user, 'events', 'edit'):
                return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
            files = request.FILES.getlist('images')
            if not files:
                return Response({'detail': 'Chưa chọn ảnh.'}, status=status.HTTP_400_BAD_REQUEST)
            added, errors = 0, []
            for f in files:
                try:
                    im.add_album_photo(event, f.read(), request.data.get('caption', ''))
                    added += 1
                except im.MediaError as exc:
                    errors.append(f'{f.name}: {exc}')
            return Response({'added': added, 'errors': errors, 'photos': im.album_payload(event, event.slug, ie.preview_token(event))})
        return Response({'photos': im.album_payload(event, event.slug, ie.preview_token(event)), 'max': im.MAX_ALBUM})

    @action(detail=True, methods=['delete', 'patch'], url_path=r'album/(?P<photo_id>\d+)')
    def album_photo(self, request, pk=None, photo_id=None):
        event = self.get_object()
        photo = InviteAlbumPhoto.objects.defer('image', 'thumb').filter(event=event, pk=photo_id).first()
        if photo is None:
            return Response({'detail': 'Không tìm thấy ảnh.'}, status=status.HTTP_404_NOT_FOUND)
        if request.method == 'DELETE':
            photo.delete()
        else:
            photo.caption = str((request.data or {}).get('caption', '')).strip()[:200]
            photo.save(update_fields=['caption'])
        return Response({'photos': im.album_payload(event, event.slug, ie.preview_token(event))})

    @action(detail=True, methods=['post'], url_path='checkin-code')
    def checkin_code(self, request, pk=None):
        """Quét QR tại cửa: {code: link hoặc mã khách} → kết quả + thông tin khách."""
        event = self.get_object()
        raw = (request.data or {}).get('code', '') if isinstance(request.data, dict) else ''
        result, guest = im.checkin_by_code(event, raw, request.user)
        body = {'result': result}
        if guest is not None:
            body['guest'] = InviteGuestSerializer(guest, context=self.get_serializer_context()).data
        return Response(body, status=status.HTTP_200_OK if guest else status.HTTP_404_NOT_FOUND)

    @action(detail=True, methods=['post'], url_path='save-template')
    def save_template(self, request, pk=None):
        """Lưu khung + màu + nội dung + ảnh nền của sự kiện thành «Mẫu của công ty». {name, template_id?: ghi đè}."""
        event = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        current = None
        if data.get('template_id'):
            current = InviteTemplate.objects.filter(pk=data['template_id']).first()
            if current is None:
                return Response({'detail': 'Không tìm thấy mẫu.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            tpl = im.save_template(event, data.get('name') or (current.name if current else ''), request.user, current)
        except im.MediaError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(InviteTemplateSerializer(tpl).data, status=status.HTTP_201_CREATED if current is None else 200)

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
        from app.services.messaging import channel_of
        from app.services.people import staff_profiles

        user = request.user
        if not (user_has_module_action(user, 'events', 'create') or user_has_module_action(user, 'events', 'edit')):
            return Response({'detail': 'Bạn không có quyền thực hiện thao tác này.'}, status=status.HTTP_403_FORBIDDEN)
        rows = []
        for u in staff_profiles(active=True):
            target = it.chat_user(u)
            rows.append({
                'id': u.id, 'name': u.full_name or u.username, 'department': u.department or '',
                'telegram_linked': target is not None,
                'channel': channel_of(target) if target is not None else None,
            })
        return Response(rows)


class InviteGuestSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    staff_telegram = serializers.SerializerMethodField()
    bot_channel = serializers.SerializerMethodField()
    department = serializers.SerializerMethodField()
    checkin_by_name = serializers.SerializerMethodField()

    class Meta:
        model = InviteGuest
        fields = [
            'id', 'event', 'code', 'salutation', 'name', 'title', 'company', 'phone', 'group', 'table_no', 'staff',
            'internal_note', 'first_viewed_at', 'last_viewed_at', 'view_count', 'rsvp', 'rsvp_at', 'rsvp_answers',
            'rsvp_note', 'checkin_at', 'checkin_by_name', 'created_at', 'url', 'staff_telegram', 'bot_channel', 'department',
            'sent_at', 'sent_channel', 'send_status', 'send_error', 'send_count', 'reminded_rsvp_at', 'reminded_event_at',
        ]
        read_only_fields = [
            'code', 'staff', 'first_viewed_at', 'last_viewed_at', 'view_count', 'rsvp_at', 'rsvp_answers',
            'rsvp_note', 'checkin_at', 'created_at', 'sent_at', 'sent_channel', 'send_status', 'send_error',
            'send_count', 'reminded_rsvp_at', 'reminded_event_at',
        ]

    def get_url(self, obj):
        return ie.guest_url(obj)

    def get_staff_telegram(self, obj):
        """Khách nội bộ đã liên kết bot (Telegram hoặc Zalo) — tên trường giữ cho tương thích."""
        return bool(obj.staff_id and it.guest_chat_user(obj) is not None)

    def get_bot_channel(self, obj):
        if not obj.staff_id:
            return None
        cache = self.context.setdefault('_bot_channel', {})
        if obj.pk not in cache:
            cache[obj.pk] = it.guest_channel(obj)
        return cache[obj.pk]

    def get_department(self, obj):
        return (obj.staff.department or '') if obj.staff_id and obj.staff else ''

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
    module_action_map = {'checkin': 'edit', 'mark_sent': 'edit', 'invite_text': 'view'}
    serializer_class = InviteGuestSerializer
    pagination_class = None

    def get_queryset(self):
        qs = InviteGuest.objects.select_related('staff', 'checkin_by', 'event')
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

    @action(detail=True, methods=['get'], url_path='invite-text')
    def invite_text(self, request, pk=None):
        """Đoạn lời mời chữ thường (copy gửi Zalo / email)."""
        guest = self.get_object()
        return Response({'text': it.invite_message(guest.event, guest, plain=True)})

    @action(detail=True, methods=['post'], url_path='mark-sent')
    def mark_sent(self, request, pk=None):
        """Đánh dấu đã gửi tay (Zalo / email); {undo: true} bỏ đánh dấu."""
        guest = self.get_object()
        undo = bool((request.data or {}).get('undo')) if isinstance(request.data, dict) else False
        return Response(self.get_serializer(it.mark_manual(guest, undo=undo)).data)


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
        return _no_store(Response(ie.public_payload(event, guest, state=state, preview=is_preview, preview_token=preview)))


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


class InviteTemplateSerializer(serializers.ModelSerializer):
    created_by_name = serializers.SerializerMethodField()
    has_background = serializers.SerializerMethodField()

    class Meta:
        model = InviteTemplate
        fields = ['id', 'name', 'layout', 'palette', 'effects', 'background_dim', 'has_background', 'created_by_name', 'created_at', 'updated_at']
        read_only_fields = ['layout', 'palette', 'effects', 'background_dim', 'created_at', 'updated_at']

    def get_created_by_name(self, obj):
        user = obj.created_by
        return (user.full_name or user.username) if user else ''

    def get_has_background(self, obj):
        return bool(obj.background_version)

    def validate_name(self, value):
        value = ' '.join((value or '').split())
        if not value:
            raise serializers.ValidationError('Nhập tên mẫu.')
        return value[:100]


class InviteTemplateViewSet(viewsets.ModelViewSet):
    """«Mẫu của công ty»: xem danh sách / đổi tên / xóa. Tạo = action save-template của sự kiện."""

    permission_classes = [HasModulePermission]
    module_key = 'events'
    serializer_class = InviteTemplateSerializer
    pagination_class = None
    http_method_names = ['get', 'patch', 'delete', 'head', 'options']
    queryset = InviteTemplate.objects.select_related('created_by').defer('background').all()


def _image_response(request, data, version, content_type='image/webp'):
    etag = f'"{version}"'
    if request.headers.get('If-None-Match') == etag:
        return HttpResponseNotModified()
    response = HttpResponse(bytes(data), content_type=content_type)
    response['ETag'] = etag
    response['X-Content-Type-Options'] = 'nosniff'
    response['X-Robots-Tag'] = 'noindex, nofollow'
    if request.query_params.get('v') == version:
        response['Cache-Control'] = 'public, max-age=31536000, immutable'
    else:
        response['Cache-Control'] = 'no-cache'
    return response


class PublicInviteBackgroundView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'invite_view'

    def get(self, request, code):
        event, _ = ie.resolve(code, request.query_params.get('preview') or '')
        if event is None or not event.background_version:
            return HttpResponse(status=404)
        row = InviteEvent.objects.only('background', 'background_version').get(pk=event.pk)
        return _image_response(request, row.background, row.background_version)


class PublicInviteAlbumView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'invite_view'

    def get(self, request, code, photo_id):
        event, _ = ie.resolve(code, request.query_params.get('preview') or '')
        if event is None:
            return HttpResponse(status=404)
        thumb = request.query_params.get('size') == 'thumb'
        photo = InviteAlbumPhoto.objects.filter(event=event, pk=photo_id).only('thumb' if thumb else 'image', 'version').first()
        if photo is None:
            return HttpResponse(status=404)
        return _image_response(request, photo.thumb if thumb else photo.image, photo.version)
