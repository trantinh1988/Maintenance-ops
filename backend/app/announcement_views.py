"""Trang Thông báo (module `announcements`: Xem / Tạo / Sửa / Xóa; mặc định admin, manager, hr).

- `announcements/?year=` danh sách · CRUD.
- `announcements/year/?year=` Lịch năm (dịp + kỳ nghỉ dự kiến + thông báo đã tạo).
- `announcements/prefill/?theme=&year=` dữ liệu điền sẵn khi tạo (+ `previous` = thông báo cùng dịp năm trước,
  `templates` = «Mẫu của công ty» dùng được cho dịp này).
- `announcements/calendar/?start=&end=&return=` nhãn ngày (thứ, âm lịch) + lịch tuần cho poster khi đang sửa,
  `return` trống = gợi ý ngày làm việc lại.
- GĐ2: `announcements/<id>/background/` (POST ảnh `image` · DELETE), `…/background-image/` (ảnh nền, JWT),
  `…/save-template/` ({name, template_id?, all_themes?}); tạo mới kèm `template_id` (mẫu của công ty) hoặc
  `copy_from` (thông báo năm trước) → chép lời gửi / lời chúc / hotline / người trực / mẫu poster / ảnh nền.
  `announcement-templates/?theme=` danh sách mẫu (Xem), đổi tên (Sửa), xóa (Xóa), `…/<id>/background-image/`.
- GĐ3 (services/announce_share.py): `…/<id>/publish/` (POST ảnh poster `image_staff` + `image_cust`, Sửa),
  `…/<id>/share/` (POST {is_public} bật / tắt link công khai, Sửa), `…/<id>/share-text/` (lời nhắn cho khách),
  `…/<id>/send-plan/` + `…/<id>/send-telegram/` ({departments | person_ids | tất cả, resend}, Sửa),
  `…/<id>/sends/` (trạng thái từng người), `announcements/departments/`.
  Công khai (không JWT): `public/invite/tb/<mã>/` (trang HTML) + `…/poster.jpg`.
Luật: services/announcements.py.
"""
from datetime import date

from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from rest_framework.permissions import AllowAny
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .invite_event_views import _image_response
from .models import Announcement, AnnouncementSend, AnnouncementTemplate
from .permissions import HasModulePermission
from .services import announce_share as sh
from .services import announcements as an
from .services import invite_media as im


class AnnouncementTemplateSerializer(serializers.ModelSerializer):
    theme_name = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default=None)

    class Meta:
        model = AnnouncementTemplate
        fields = ['id', 'name', 'theme', 'theme_name', 'layout', 'content', 'background_version', 'background_dim',
                  'created_by_name', 'updated_at']
        read_only_fields = ['theme', 'layout', 'content', 'background_version', 'background_dim', 'updated_at']

    def get_theme_name(self, obj):
        return an.THEMES.get(obj.theme, {}).get('name', '') if obj.theme else 'Mọi dịp'

    def validate_name(self, value):
        value = ' '.join((value or '').split())[:100]
        if not value:
            raise serializers.ValidationError('Nhập tên mẫu.')
        return value


class AnnouncementSerializer(serializers.ModelSerializer):
    theme_name = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default=None)
    calendar = serializers.SerializerMethodField()
    occasion = serializers.SerializerMethodField()
    law = serializers.SerializerMethodField()
    public_url = serializers.SerializerMethodField()
    send_stats = serializers.SerializerMethodField()
    template_id = serializers.IntegerField(write_only=True, required=False, allow_null=True)
    copy_from = serializers.IntegerField(write_only=True, required=False, allow_null=True)

    class Meta:
        model = Announcement
        fields = [
            'id', 'theme', 'theme_name', 'year', 'title', 'layout', 'start_date', 'end_date', 'return_date',
            'content', 'status', 'calendar', 'occasion', 'law', 'background_version', 'background_dim',
            'image_version', 'is_public', 'public_url', 'send_stats',
            'template_id', 'copy_from', 'created_by', 'created_by_name', 'created_at', 'updated_at',
        ]
        read_only_fields = ['created_by', 'created_at', 'updated_at', 'background_version', 'image_version', 'is_public']

    def get_public_url(self, obj):
        return sh.public_url(obj) if obj.is_public else ''

    def get_send_stats(self, obj):
        if self.context.get('brief'):
            return None
        return sh.send_stats(obj)

    def get_theme_name(self, obj):
        return an.THEMES.get(obj.theme, {}).get('name', obj.theme)

    def get_calendar(self, obj):
        if self.context.get('brief'):
            return None
        return an.calendar_info(obj.start_date, obj.end_date, obj.return_date)

    def get_law(self, obj):
        return an.THEMES.get(obj.theme, {}).get('law', '')

    def get_occasion(self, obj):
        if obj.theme not in an.THEMES:
            return None
        return an.date_label(an.occurrence(obj.theme, obj.year))

    def _reuse_source(self, attrs):
        """Nguồn dùng lại khi tạo: mẫu của công ty hoặc thông báo năm trước."""
        template_id = attrs.pop('template_id', None)
        copy_from = attrs.pop('copy_from', None)
        if self.instance is not None:
            return None
        if template_id:
            source = AnnouncementTemplate.objects.defer('background').filter(pk=template_id).first()
            if source is None:
                raise serializers.ValidationError({'template_id': 'Không tìm thấy mẫu của công ty.'})
            return source
        if copy_from:
            source = Announcement.objects.defer('background').filter(pk=copy_from).first()
            if source is None:
                raise serializers.ValidationError({'copy_from': 'Không tìm thấy thông báo để dùng lại.'})
            return source
        return None

    def validate(self, attrs):
        instance = self.instance
        theme = attrs.get('theme', instance.theme if instance else None)
        if theme not in an.THEMES:
            raise serializers.ValidationError({'theme': 'Dịp thông báo không hợp lệ.'})
        year = attrs.get('year', instance.year if instance else None)
        if not year or not 2000 <= year <= 2100:
            raise serializers.ValidationError({'year': 'Năm không hợp lệ.'})
        title = (attrs.get('title', instance.title if instance else '') or '').strip()
        if not title:
            raise serializers.ValidationError({'title': 'Nhập tên thông báo.'})
        attrs['title'] = title[:200]
        try:
            if 'layout' in attrs:
                attrs['layout'] = an.clean_layout(attrs['layout'])
        except an.AnnouncementError as exc:
            raise serializers.ValidationError({'layout': str(exc)})
        if 'content' in attrs or instance is None:
            attrs['content'] = an.clean_content(attrs.get('content'))
        if 'background_dim' in attrs:
            attrs['background_dim'] = im.clean_dim(attrs['background_dim'])
        source = self._reuse_source(attrs)
        if source is not None:
            attrs['content'] = an.reuse_content(attrs['content'], source.content)
            if not attrs.get('layout'):
                attrs['layout'] = source.layout
            self.context['reuse_source'] = source
        start = attrs.get('start_date', instance.start_date if instance else None)
        end = attrs.get('end_date', instance.end_date if instance else None)
        if end and not start:
            raise serializers.ValidationError({'start_date': 'Nhập ngày bắt đầu nghỉ.'})
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'Ngày kết thúc phải từ ngày bắt đầu trở đi.'})
        if start and end and (end - start).days > 60:
            raise serializers.ValidationError({'end_date': 'Kỳ nghỉ tối đa 60 ngày.'})
        ret = attrs.get('return_date', instance.return_date if instance else None)
        if ret and end and ret <= end:
            raise serializers.ValidationError({'return_date': 'Ngày làm việc lại phải sau ngày nghỉ cuối.'})
        # Có ngày nghỉ mà chưa nhập ngày làm việc lại → tự tính
        if start and not ret and ('start_date' in attrs or 'end_date' in attrs or 'return_date' in attrs):
            attrs['return_date'] = an.next_workday(end or start)
        return attrs


def _date_param(request, name):
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def _year_param(request):
    try:
        year = int(request.query_params.get('year') or timezone.localdate().year)
    except ValueError:
        year = timezone.localdate().year
    return min(max(year, 2000), 2100)


def _background_of(request, obj):
    """Ảnh nền cho trang quản trị (xuất JPG vẽ trên canvas cần ảnh cùng nguồn, có JWT)."""
    if not obj.background_version:
        return HttpResponse(status=404)
    row = type(obj).objects.only('background', 'background_version').get(pk=obj.pk)
    response = _image_response(request, row.background, row.background_version)
    response['Cache-Control'] = 'private, no-cache'
    return response


def _templates_for(theme):
    return AnnouncementTemplate.objects.defer('background').filter(Q(theme=theme) | Q(theme=''))


class AnnouncementViewSet(viewsets.ModelViewSet):
    permission_classes = [HasModulePermission]
    module_key = 'announcements'
    module_action_map = {
        'year': 'view', 'prefill': 'view', 'calendar': 'view',
        'background': 'edit', 'background_image': 'view', 'save_template': 'create',
        'publish': 'edit', 'share': 'edit', 'share_text': 'view', 'send_plan': 'view', 'send_telegram': 'edit',
        'sends': 'view', 'departments': 'view',
    }
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    serializer_class = AnnouncementSerializer

    def get_queryset(self):
        qs = Announcement.objects.select_related('created_by').defer('background', 'image_staff', 'image_cust')
        if self.action == 'list' and self.request.query_params.get('year'):
            qs = qs.filter(year=_year_param(self.request))
        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['brief'] = self.action == 'list'
        return context

    def perform_create(self, serializer):
        with transaction.atomic():
            row = serializer.save(created_by=self.request.user)
            source = serializer.context.get('reuse_source')
            if source is not None and source.background_version:
                an.copy_background(source, row)

    @action(detail=False, methods=['get'])
    def year(self, request):
        return Response(an.year_overview(_year_param(request)))

    @action(detail=False, methods=['get'])
    def prefill(self, request):
        theme = request.query_params.get('theme') or ''
        if theme not in an.THEMES:
            return Response({'detail': 'Dịp thông báo không hợp lệ.'}, status=400)
        data = an.prefill(theme, _year_param(request))
        data['calendar'] = an.calendar_info(data['start_date'], data['end_date'], data['return_date'])
        data['occasion'] = an.date_label(data.pop('occurrence'))
        prev = an.previous_announcement(theme, data['year'])
        data['previous'] = {
            'id': prev.id, 'title': prev.title, 'layout': prev.layout, 'content': prev.content,
            'background_version': prev.background_version, 'background_dim': prev.background_dim,
        } if prev else None
        data['templates'] = AnnouncementTemplateSerializer(_templates_for(theme), many=True).data
        return Response(data)

    @action(detail=False, methods=['get'])
    def calendar(self, request):
        start = _date_param(request, 'start')
        end = _date_param(request, 'end') or start
        if start and end and end < start:
            return Response({'detail': 'Ngày kết thúc phải từ ngày bắt đầu trở đi.'}, status=400)
        ret = _date_param(request, 'return')
        suggested = an.next_workday(end) if end else None
        info = an.calendar_info(start, end, ret or suggested)
        info['suggested_return'] = suggested
        return Response(info)

    @action(detail=True, methods=['post', 'delete'])
    def background(self, request, pk=None):
        """POST ảnh (multipart `image`) = đặt ảnh nền · DELETE = bỏ ảnh nền."""
        row = self.get_object()
        if request.method == 'DELETE':
            im.clear_background(row)
        else:
            upload = request.FILES.get('image')
            if upload is None:
                return Response({'detail': 'Chưa chọn ảnh.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                im.set_background(row, upload.read())
            except im.MediaError as exc:
                return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(self.get_serializer(row).data)

    @action(detail=True, methods=['get'], url_path='background-image')
    def background_image(self, request, pk=None):
        return _background_of(request, self.get_object())

    @action(detail=True, methods=['post'], url_path='save-template')
    def save_template(self, request, pk=None):
        """Lưu mẫu poster + lời gửi / lời chúc / hotline / người trực + ảnh nền thành «Mẫu của công ty»."""
        row = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        current = None
        if data.get('template_id'):
            current = AnnouncementTemplate.objects.defer('background').filter(pk=data['template_id']).first()
            if current is None:
                return Response({'detail': 'Không tìm thấy mẫu.'}, status=status.HTTP_404_NOT_FOUND)
        try:
            tpl = an.save_template(row, data.get('name') or (current.name if current else ''), request.user, current,
                                   all_themes=bool(data.get('all_themes')))
        except an.AnnouncementError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(AnnouncementTemplateSerializer(tpl).data,
                        status=status.HTTP_200_OK if current else status.HTTP_201_CREATED)


    # ---------------------------------------------------------------- GĐ3: đăng / chia sẻ / gửi Telegram

    @action(detail=True, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def publish(self, request, pk=None):
        """Ảnh poster do trình duyệt dựng: `image_staff` (Telegram) + `image_cust` (link công khai)."""
        row = self.get_object()
        staff = request.FILES.get('image_staff')
        cust = request.FILES.get('image_cust')
        try:
            sh.set_images(row, staff.read() if staff else b'', cust.read() if cust else b'')
        except sh.ShareError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'image_version': row.image_version})

    @action(detail=True, methods=['post'])
    def share(self, request, pk=None):
        """Bật / tắt link công khai. Bật lần đầu tạo mã; tắt giữ mã (bật lại = link cũ)."""
        row = self.get_object()
        on = bool((request.data or {}).get('is_public'))
        if on and not row.image_version:
            return Response({'detail': 'Chưa có ảnh poster — lưu thông báo để dựng ảnh rồi thử lại.'}, status=400)
        try:
            if on:
                sh.ensure_code(row)
        except sh.ShareError as exc:
            return Response({'detail': str(exc)}, status=400)
        row.is_public = on
        row.save(update_fields=['is_public'])
        return Response({'is_public': row.is_public, 'public_url': sh.public_url(row) if on else ''})

    @action(detail=True, methods=['get'], url_path='share-text')
    def share_text(self, request, pk=None):
        row = self.get_object()
        return Response({'text': sh.customer_text(row, sh.public_url(row) if row.is_public else '')})

    @action(detail=False, methods=['get'])
    def departments(self, request):
        return Response({'departments': sh.default_departments()})

    @action(detail=True, methods=['post'], url_path='send-plan')
    def send_plan(self, request, pk=None):
        row = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        departments, person_ids = _people_params(data)
        send, already, missing = sh.plan_send(row, departments=departments, person_ids=person_ids,
                                              resend=bool(data.get('resend')))
        from .services import signed_media
        from .services.messaging import channel_of

        send_rows = []
        by_channel = {'telegram': 0, 'zalo': 0}
        for p in send:
            channel = channel_of(sh.chat_user(p))
            if channel in by_channel:
                by_channel[channel] += 1
            send_rows.append({**_person_brief(p), 'channel': channel})
        return Response({
            'send': send_rows, 'already': [_person_brief(p) for p in already],
            'missing': [_person_brief(p) for p in missing], 'bot_ready': sh._settings() is not None,
            'has_image': bool(row.image_version), 'by_channel': by_channel,
            # Zalo chỉ gửi được ảnh khi tên miền sự kiện là https (link ảnh có chữ ký) — không thì gửi chữ.
            'zalo_photo': bool(signed_media.public_https_base()),
        })

    @action(detail=True, methods=['post'], url_path='send-telegram')
    def send_telegram(self, request, pk=None):
        row = self.get_object()
        data = request.data if isinstance(request.data, dict) else {}
        if sh._settings() is None:
            return Response({'detail': 'Bot nhắn tin đang tắt hoặc chưa cấu hình (Hệ thống → Bot nhắn tin).'}, status=400)
        departments, person_ids = _people_params(data)
        send, already, missing = sh.plan_send(row, departments=departments, person_ids=person_ids,
                                              resend=bool(data.get('resend')))
        queued = sh.queue_send(row, send)
        return Response({'queued': queued, 'already': len(already), 'missing': len(missing)})

    @action(detail=True, methods=['get'])
    def sends(self, request, pk=None):
        row = self.get_object()
        items = AnnouncementSend.objects.filter(announcement=row).select_related('person').order_by('person__full_name')
        return Response({
            'stats': sh.send_stats(row),
            'items': [{
                'id': it.id, 'person': _person_brief(it.person), 'status': it.status, 'error': it.error,
                'sent_at': it.sent_at, 'send_count': it.send_count, 'channel': it.channel,
            } for it in items],
        })


def _people_params(data):
    departments = data.get('departments') or None
    person_ids = data.get('person_ids')
    if departments is not None and not isinstance(departments, list):
        raise serializers.ValidationError({'departments': 'Danh sách phòng ban không hợp lệ.'})
    if person_ids is not None and not isinstance(person_ids, list):
        raise serializers.ValidationError({'person_ids': 'Danh sách nhân viên không hợp lệ.'})
    return departments, person_ids


def _person_brief(person):
    return {'id': person.pk, 'name': person.full_name, 'department': person.department or ''}


class AnnouncementTemplateViewSet(viewsets.ModelViewSet):
    """«Mẫu của công ty»: danh sách (?theme= = mẫu của dịp + mẫu mọi dịp), đổi tên, xóa. Tạo qua save-template."""
    permission_classes = [HasModulePermission]
    module_key = 'announcements'
    module_action_map = {'background_image': 'view'}
    serializer_class = AnnouncementTemplateSerializer
    pagination_class = None  # tối đa an.MAX_TEMPLATES mẫu
    http_method_names = ['get', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        theme = self.request.query_params.get('theme')
        if theme and self.action == 'list':
            return _templates_for(theme).select_related('created_by')
        return AnnouncementTemplate.objects.defer('background').select_related('created_by')

    @action(detail=True, methods=['get'], url_path='background-image')
    def background_image(self, request, pk=None):
        return _background_of(request, self.get_object())


class AnnouncementCurrentView(APIView):
    """Dải thông báo trên trang Hôm nay: mọi người dùng đăng nhập đều xem được (không cần quyền module)."""

    def get(self, request):
        from .permissions import user_has_module_action

        items = [an.banner_payload(row) for row in an.banner_rows()]
        can_open = user_has_module_action(request.user, 'announcements', 'view')
        return Response({'items': items, 'can_open': can_open})


class AnnouncementCurrentPosterView(APIView):
    """Ảnh poster bản nhân viên của thông báo đang hiện trên trang Hôm nay."""

    def get(self, request, pk):
        if pk not in {row.pk for row in an.banner_rows()}:
            return HttpResponse(status=404)
        image = Announcement.objects.only('image_staff', 'image_version').get(pk=pk)
        if not image.image_version:
            return HttpResponse(status=404)
        response = _image_response(request, image.image_staff, image.image_version, content_type='image/jpeg')
        response['Cache-Control'] = 'private, no-cache'
        return response


class _PublicBase(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'invite_view'


def _not_found():
    response = HttpResponse(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        '<title>Không tìm thấy</title><p style="font-family:sans-serif;padding:24px">'
        'Thông báo không tồn tại hoặc đã tắt.</p>',
        status=404, content_type='text/html; charset=utf-8')
    response['X-Robots-Tag'] = 'noindex, nofollow'
    return response


class PublicAnnouncementView(_PublicBase):
    """Trang thông báo công khai cho khách (HTML tĩnh, không JS)."""

    def get(self, request, code):
        row = sh.public_row(code)
        if row is None:
            return _not_found()
        response = HttpResponse(sh.public_page(row), content_type='text/html; charset=utf-8')
        response['Cache-Control'] = 'no-cache'
        response['X-Robots-Tag'] = 'noindex, nofollow'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Referrer-Policy'] = 'no-referrer'
        response['Content-Security-Policy'] = ("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; "
                                               "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        return response


class PublicSignedMediaView(_PublicBase):
    """Ảnh có chữ ký + hạn (services/signed_media.py) — link ảnh bot Zalo gửi kèm chú thích. Sai / hết hạn = 404."""

    def get(self, request, token):
        from .services import signed_media

        found = signed_media.image_for(token)
        if found is None:
            return HttpResponse(status=404)
        data, version, content_type = found
        response = HttpResponse(data, content_type=content_type)
        response['ETag'] = f'"{version}"'
        response['Cache-Control'] = 'private, max-age=3600'
        response['X-Content-Type-Options'] = 'nosniff'
        response['X-Robots-Tag'] = 'noindex, nofollow'
        response['Referrer-Policy'] = 'no-referrer'
        return response


class PublicAnnouncementPosterView(_PublicBase):
    """Ảnh poster bản khách hàng (JPEG) — og:image + nút tải."""

    def get(self, request, code):
        row = sh.public_row(code)
        if row is None:
            return HttpResponse(status=404)
        image = Announcement.objects.only('image_cust', 'image_version').get(pk=row.pk)
        return _image_response(request, image.image_cust, image.image_version, content_type='image/jpeg')
