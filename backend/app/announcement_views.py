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

from .invite_event_views import _image_response
from .models import Announcement, AnnouncementTemplate
from .permissions import HasModulePermission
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
    template_id = serializers.IntegerField(write_only=True, required=False, allow_null=True)
    copy_from = serializers.IntegerField(write_only=True, required=False, allow_null=True)

    class Meta:
        model = Announcement
        fields = [
            'id', 'theme', 'theme_name', 'year', 'title', 'layout', 'start_date', 'end_date', 'return_date',
            'content', 'status', 'calendar', 'occasion', 'law', 'background_version', 'background_dim',
            'template_id', 'copy_from', 'created_by', 'created_by_name', 'created_at', 'updated_at',
        ]
        read_only_fields = ['created_by', 'created_at', 'updated_at', 'background_version']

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
    }
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    serializer_class = AnnouncementSerializer

    def get_queryset(self):
        qs = Announcement.objects.select_related('created_by').defer('background')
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
