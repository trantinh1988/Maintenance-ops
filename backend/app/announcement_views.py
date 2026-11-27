"""Trang Thông báo (module `announcements`: Xem / Tạo / Sửa / Xóa; mặc định admin, manager, hr).

- `announcements/?year=` danh sách · CRUD.
- `announcements/year/?year=` Lịch năm (dịp + kỳ nghỉ dự kiến + thông báo đã tạo).
- `announcements/prefill/?theme=&year=` dữ liệu điền sẵn khi tạo.
- `announcements/calendar/?start=&end=&return=` nhãn ngày (thứ, âm lịch) + lịch tuần cho poster khi đang sửa,
  `return` trống = gợi ý ngày làm việc lại.
Luật: services/announcements.py.
"""
from datetime import date

from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Announcement
from .permissions import HasModulePermission
from .services import announcements as an


class AnnouncementSerializer(serializers.ModelSerializer):
    theme_name = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default=None)
    calendar = serializers.SerializerMethodField()
    occasion = serializers.SerializerMethodField()
    law = serializers.SerializerMethodField()

    class Meta:
        model = Announcement
        fields = [
            'id', 'theme', 'theme_name', 'year', 'title', 'layout', 'start_date', 'end_date', 'return_date',
            'content', 'status', 'calendar', 'occasion', 'law', 'created_by', 'created_by_name', 'created_at', 'updated_at',
        ]
        read_only_fields = ['created_by', 'created_at', 'updated_at']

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


class AnnouncementViewSet(viewsets.ModelViewSet):
    permission_classes = [HasModulePermission]
    module_key = 'announcements'
    module_action_map = {'year': 'view', 'prefill': 'view', 'calendar': 'view'}
    serializer_class = AnnouncementSerializer

    def get_queryset(self):
        qs = Announcement.objects.select_related('created_by')
        if self.action == 'list' and self.request.query_params.get('year'):
            qs = qs.filter(year=_year_param(self.request))
        return qs

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['brief'] = self.action == 'list'
        return context

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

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
