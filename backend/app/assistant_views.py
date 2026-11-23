"""API Trợ lý tra cứu (drawer trên header). Logic ở services/assistant/.

Quyền: module `data_assistant` (Xem). Mỗi hàm đọc dữ liệu còn tự kiểm quyền module nguồn của người hỏi.
Nhật ký câu hỏi: quyền `system_log` (Xem).
"""
import logging

from rest_framework import status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .permissions import HasModulePermission
from .services import gemini_translate as gt
from .services.assistant import access, config, jobs, store, tools
from .services.assistant.engine import MAX_QUESTION_CHARS

logger = logging.getLogger(__name__)

SUGGESTIONS = {
    'search_documents': ['Cách reset báo động tủ báo cháy Hochiki?'],
    'work_schedule': ['Hôm nay có bao nhiêu công việc cần thực hiện?', 'Tuần này mỗi ngày có bao nhiêu việc?'],
    'maintenance_rounds': ['Thống kê số công trình cần bảo trì trong tháng này'],
    'maintenance_status': ['Công trình nào đang quá hạn bảo trì?'],
    'person_work': ['Anh Hoàng Chí tuần này đã làm những việc gì?'],
    'query_incidents': ['Sự cố nào đang quá hạn xử lý?', 'Tháng này công trình nào có nhiều sự cố nhất?'],
    'query_repairs': ['Có bao nhiêu phiếu sửa chữa quá hạn?'],
    'repair_revenue': ['Doanh thu sửa chữa quý này là bao nhiêu?'],
    'query_projects': ['Dự án nào đang chậm tiến độ?'],
    'query_construction_works': ['Hạng mục nhỏ nào sắp đến hạn?'],
    'query_equipment': ['Thống kê số lượng camera Coopmart Trảng Bàng'],
    'query_warranty_projects': ['Công trình nào sắp hết bảo hành?'],
    'leave_requests': ['Hôm nay ai nghỉ phép?'],
    'overtime': ['Tháng này ai làm OT nhiều nhất?'],
    'attendance_summary': ['Thống kê chấm công tháng này'],
}


def _conversation_id(value):
    value = str(value or '').strip()
    return value if len(value) == 32 and all(c in '0123456789abcdef' for c in value) else ''


class AssistantStatusView(APIView):
    """Trạng thái cho drawer: bật / sẵn sàng, model, lượt còn lại, câu hỏi gợi ý, hội thoại gần nhất."""

    permission_classes = [HasModulePermission]
    module_key = access.MODULE

    def get(self, request):
        row = gt.get_settings()
        user = request.user
        allowed = [t.name for t in tools.allowed_tools(user)]
        suggestions = [q for name in allowed for q in SUGGESTIONS.get(name, [])][:8]
        ready = bool(row is not None and hasattr(row, 'chat_enabled') and gt.api_key(row))
        limit = config.user_daily_limit(row) if row is not None else config.DEFAULT_USER_DAILY_LIMIT
        budget = config.daily_budget(row) if row is not None else config.DEFAULT_DAILY_BUDGET
        return Response({
            'enabled': config.enabled(row),
            'ready': ready,
            'model': config.resolved_model(row) if ready else '',
            'questions_left': max(0, limit - store.questions_today(user.id)),
            'daily_limit': limit,
            'budget_left': max(0, budget - store.requests_today()),
            'reset_at': gt.reset_time_label(),
            'suggestions': suggestions,
            'tools': allowed,
            'conversation_id': store.last_conversation_id(user.id),
            'max_chars': MAX_QUESTION_CHARS,
        })


class AssistantAskView(APIView):
    """POST {message, conversation_id?} → 202 {job_id, conversation_id}. Câu trả lời lấy qua jobs/<id>/."""

    permission_classes = [HasModulePermission]
    module_key = access.MODULE
    module_method_actions = {'POST': 'view'}
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'assistant'

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        message = ' '.join(str(data.get('message') or '').split())
        if not message:
            return Response({'detail': 'Nhập câu hỏi.'}, status=status.HTTP_400_BAD_REQUEST)
        if len(message) > MAX_QUESTION_CHARS:
            return Response({'detail': f'Câu hỏi tối đa {MAX_QUESTION_CHARS} ký tự.'}, status=status.HTTP_400_BAD_REQUEST)
        row = gt.get_settings()
        if row is None or not hasattr(row, 'chat_enabled'):
            return Response({'detail': 'Máy chủ chưa cập nhật CSDL cho Trợ lý tra cứu. Báo quản trị viên chạy migrate.'},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)
        if not config.enabled(row):
            return Response({'detail': 'Trợ lý tra cứu đang tắt (Hệ thống → Cài đặt).'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        if not gt.api_key(row):
            return Response({'detail': 'Chưa nhập Gemini API key (Hệ thống → Cài đặt).'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        limit = config.user_daily_limit(row)
        if store.questions_today(request.user.id) >= limit:
            return Response({'detail': f'Bạn đã hỏi đủ {limit} câu hôm nay. Mai hỏi tiếp nhé.'},
                            status=status.HTTP_429_TOO_MANY_REQUESTS)
        cid = _conversation_id(data.get('conversation_id')) or store.new_id()
        try:
            job_id = jobs.start(request.user, message, cid)
        except jobs.Busy as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
        except jobs.Unavailable as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({'job_id': job_id, 'conversation_id': cid}, status=status.HTTP_202_ACCEPTED)


class AssistantJobView(APIView):
    permission_classes = [HasModulePermission]
    module_key = access.MODULE

    def get(self, request, job_id):
        job = jobs.get(str(job_id), request.user)
        if job is None:
            return Response({'detail': 'Không tìm thấy câu hỏi (có thể đã hết hạn).'}, status=status.HTTP_404_NOT_FOUND)
        return Response({k: job.get(k) for k in ('state', 'step', 'message', 'conversation_id')})


class AssistantJobCancelView(APIView):
    permission_classes = [HasModulePermission]
    module_key = access.MODULE
    module_method_actions = {'POST': 'view'}

    def post(self, request, job_id):
        job = jobs.cancel(str(job_id), request.user)
        if job is None:
            return Response({'detail': 'Không tìm thấy câu hỏi.'}, status=status.HTTP_404_NOT_FOUND)
        return Response({'state': job.get('state')})


class AssistantConversationView(APIView):
    """GET ?id= → tin nhắn để hiển thị lại; DELETE ?id= → xóa (Cuộc trò chuyện mới)."""

    permission_classes = [HasModulePermission]
    module_key = access.MODULE
    module_method_actions = {'DELETE': 'view'}

    def get(self, request):
        cid = _conversation_id(request.query_params.get('id')) or store.last_conversation_id(request.user.id)
        if not cid:
            return Response({'conversation_id': '', 'messages': []})
        return Response({'conversation_id': cid, 'messages': store.load_ui(request.user.id, cid).get('messages') or []})

    def delete(self, request):
        cid = _conversation_id(request.query_params.get('id'))
        if cid:
            store.clear_conversation(request.user.id, cid)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssistantResultView(APIView):
    """Bảng đầy đủ (≤ 2000 dòng) cho Xuất Excel / PDF — đọc lại từ cache, chỉ của chính người hỏi."""

    permission_classes = [HasModulePermission]
    module_key = access.MODULE

    def get(self, request, result_id):
        table = store.load_table(request.user.id, str(result_id))
        if table is None:
            return Response({'detail': 'Kết quả đã hết hạn (24 giờ) — hỏi lại để xuất.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(table)


class AssistantLogView(APIView):
    """Nhật ký Trợ lý tra cứu (trang Log): câu hỏi, hàm đã gọi, model, thời gian."""

    permission_classes = [HasModulePermission]
    module_key = 'system_log'

    def get(self, request):
        from .models import AssistantQueryLog
        from .services.assistant.engine import _log_table_ready

        if not _log_table_ready():
            return Response({'count': 0, 'results': [], 'available': False})
        try:
            limit = max(1, min(200, int(request.query_params.get('limit', 50))))
            offset = max(0, int(request.query_params.get('offset', 0)))
        except (TypeError, ValueError):
            limit, offset = 50, 0
        qs = AssistantQueryLog.objects.all()
        status_filter = request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)
        q = (request.query_params.get('q') or '').strip()
        if q:
            from django.db.models import Q

            qs = qs.filter(Q(question__icontains=q) | Q(user_name__icontains=q))
        total = qs.count()
        rows = [
            {
                'id': r.id,
                'created_at': r.created_at.isoformat(),
                'user_name': r.user_name,
                'question': r.question,
                'tools': r.tools,
                'model': r.model,
                'status': r.status,
                'status_label': r.get_status_display(),
                'error': r.error,
                'requests': r.requests,
                'input_tokens': r.input_tokens,
                'output_tokens': r.output_tokens,
                'duration_ms': r.duration_ms,
                'blocked_writes': r.blocked_writes,
            }
            for r in qs.order_by('-created_at')[offset:offset + limit]
        ]
        return Response({'count': total, 'results': rows, 'available': True})
