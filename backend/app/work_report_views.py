"""Báo cáo tổng hợp cho lãnh đạo — GET /api/work-report/?from=&to=&kinds=&compare= (services/work_report.py)."""
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .permissions import user_has_module_action


class WorkReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services.work_report import ReportError, build_work_report, parse_kinds, parse_range

        user = request.user
        if not user_has_module_action(user, 'work_report', 'view'):
            return Response({'detail': 'Bạn chưa có quyền xem Báo cáo tổng hợp.'}, status=403)
        try:
            d_from, d_to = parse_range(request.query_params)
        except ReportError as exc:
            return Response({'detail': str(exc)}, status=400)
        kinds = parse_kinds(request.query_params.get('kinds'))
        compare = str(request.query_params.get('compare', '1')).lower() not in ('0', 'false', 'no')
        return Response(_cached_report(request, user, d_from, d_to, kinds, compare))


# Báo cáo dựng ~0,3–2 giây (Bảo trì đọc lại toàn bộ đợt) → lưu tạm theo người + tham số. Khóa gồm phiên bản
# cache Dashboard (tăng khi Sự cố / Sửa chữa / Bảo trì / Hạng mục / Dự án… đổi — signals DASHBOARD_SOURCE_MODELS)
# và phiên bản danh sách đợt bảo trì, nên sửa dữ liệu là báo cáo dựng lại ngay; TTL chặn phần còn lại
# (kế hoạch gốc, % tiến độ…). ?cache_ttl=0 = nút Làm mới.
REPORT_CACHE_TTL = 120


def _cached_report(request, user, d_from, d_to, kinds, compare):
    from django.utils import timezone

    from .services.dashboard_schedule_cache import dashboard_overview_cache_version
    from .services.work_report import build_work_report
    from .views import _cache_get_safe, _cache_set_safe, _cache_ttl_from_request, _get_from_schedules_cache_version

    ttl = _cache_ttl_from_request(request, REPORT_CACHE_TTL)
    key = ':'.join(str(x) for x in (
        'mo:work_report:v1', dashboard_overview_cache_version(), _get_from_schedules_cache_version(),
        user.pk, timezone.localdate().isoformat(), d_from.isoformat(), d_to.isoformat(),
        ','.join(kinds), int(compare),
    ))
    if ttl:
        cached = _cache_get_safe(key)
        if isinstance(cached, dict):
            return cached
    data = build_work_report(user, d_from=d_from, d_to=d_to, kinds=kinds, compare=compare)
    _cache_set_safe(key, data, timeout=ttl or REPORT_CACHE_TTL)
    return data


def _can_edit_bot(user):
    return user_has_module_action(user, 'work_report', 'edit')


class WorkReportBotView(APIView):
    """GET / PUT cài đặt tự gửi báo cáo qua bot (services/work_report_bot.py). Quyền: Sửa Báo cáo tổng hợp."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .services import work_report_bot as bot

        if not _can_edit_bot(request.user):
            return Response({'detail': 'Bạn chưa có quyền cài đặt gửi báo cáo tự động.'}, status=403)
        row = bot.get_settings()
        if row is None:
            return Response({'detail': 'Chưa cập nhật CSDL (migrate).'}, status=503)
        return Response({'settings': bot.serialize(row), 'recipients': bot.recipient_options(),
                         'weekdays': bot.WEEKDAY_LABELS})

    def put(self, request):
        from .services import work_report_bot as bot

        if not _can_edit_bot(request.user):
            return Response({'detail': 'Bạn chưa có quyền cài đặt gửi báo cáo tự động.'}, status=403)
        row = bot.get_settings()
        if row is None:
            return Response({'detail': 'Chưa cập nhật CSDL (migrate).'}, status=503)
        try:
            bot.apply(row, request.data or {}, request.user)
        except bot.BotSettingsError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response({'settings': bot.serialize(row)})


class WorkReportBotTestView(APIView):
    """POST {frequency: week|month} → gửi ngay báo cáo kỳ gần nhất cho chính người bấm (không ghi mốc đã gửi)."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .services import work_report_bot as bot

        if not _can_edit_bot(request.user):
            return Response({'detail': 'Bạn chưa có quyền cài đặt gửi báo cáo tự động.'}, status=403)
        freq = (request.data or {}).get('frequency') or 'week'
        if freq not in bot.FREQUENCIES:
            return Response({'detail': 'Loại báo cáo không hợp lệ.'}, status=400)
        ok, error = bot.send_test(request.user, freq)
        if not ok:
            return Response({'detail': f'Không gửi được: {error}'}, status=400)
        return Response({'ok': True})
