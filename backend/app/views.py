"""
Django REST Framework Views
"""
import logging
import os
import hashlib
from .customer_filters import with_customer_filter
from rest_framework import viewsets
from rest_framework import serializers as drf_serializers
from rest_framework import status as http_status
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.exceptions import APIException
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.pagination import PageNumberPagination
from django.core.cache import cache
from django.db.models import Q, Count, F, Avg, Sum, Prefetch, OuterRef, Subquery, ExpressionWrapper, DateTimeField as DjangoDateTimeField, Case, When, Value, CharField, DateField, IntegerField
from django.db.models.functions import Coalesce, ExtractMonth, TruncDate
from django.conf import settings
from django.http import Http404
from django.utils import timezone
from datetime import date, datetime, timedelta
from dateutil.relativedelta import relativedelta

logger = logging.getLogger(__name__)


def _project_tasks_schema_extended():
    """Kiểm tra migration 0065 đã apply (parent_task_id trên project_tasks)."""
    from django.db import connection
    from .models import ProjectTask
    try:
        with connection.cursor() as cursor:
            table = ProjectTask._meta.db_table
            columns = {
                col.name
                for col in connection.introspection.get_table_description(cursor, table)
            }
            return 'parent_task_id' in columns
    except Exception as exc:
        logger.warning('[projects] schema check failed: %s', exc)
        return False


def _cache_get_safe(key):
    """Cache get nhưng không để lỗi cache làm hỏng request (redis down/misconfig)."""
    try:
        return cache.get(key)
    except Exception:
        return None


def _cache_set_safe(key, value, timeout):
    """Cache set nhưng không để lỗi cache làm hỏng request (redis down/misconfig)."""
    try:
        cache.set(key, value, timeout=timeout)
        return True
    except Exception:
        return False


def _cache_delete_safe(key):
    try:
        cache.delete(key)
        return True
    except Exception:
        return False


from app.services.list_cache import (  # noqa: E402
    INCIDENTS_CACHE_VERSION_KEY,
    bump_incidents_cache_version as _bump_incidents_cache_version,
    incidents_cache_version as _incidents_cache_version,
    repairs_cache_version as _repairs_cache_version,
    maintenance_history_cache_version as _maintenance_history_cache_version,
)


DASHBOARD_SCHEDULE_CACHE_VERSION_KEY = 'mo:dashboard_schedule_ver'


def _bump_dashboard_schedule_cache_version():
    """Invalidate cache card Lịch công tác sau khi đổi task / staffing / repair."""
    from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version

    return bump_dashboard_schedule_cache_version()


def _dashboard_schedule_cache_version():
    from app.services.dashboard_schedule_cache import dashboard_schedule_cache_version

    return dashboard_schedule_cache_version()


def _mark_incident_resolved_from_personnel_task(task, preferred_incident_id=None, request_user=None):
    """
    Khi hoàn thành Công việc sự cố → cập nhật Sự cố = resolved.
    Dashboard card Sự cố chỉ hiện unfinished nên sẽ ẩn sau khi resolve.
    """
    if not task or getattr(task, 'work_type', None) != 'incident':
        return None

    target_id = preferred_incident_id or getattr(task, 'incident_id', None)
    if not target_id and getattr(task, 'building_id', None):
        fallback = (
            Incident.objects.filter(
                building_id=task.building_id,
                status__in=['open', 'in_progress', 'transferred'],
            )
            .order_by('-reported_at', '-id')
            .first()
        )
        if fallback:
            target_id = fallback.id

    if not target_id:
        return None

    try:
        incident = Incident.objects.get(id=target_id)
    except Incident.DoesNotExist:
        return None

    now = timezone.now()
    update_fields = []
    if incident.status not in ('resolved', 'closed'):
        incident.status = 'resolved'
        update_fields.append('status')
        # «Hoàn thành lúc» đã đặt trên việc Điều phối (signal work_completion) → dùng cho sự cố
        if task.end_date and task.end_date != incident.execution_end:
            incident.execution_end = task.end_date
            update_fields.append('execution_end')
    if not incident.resolved_at:
        incident.resolved_at = now
        update_fields.append('resolved_at')
    if update_fields:
        update_fields.append('updated_at')
        incident.save(update_fields=update_fields)

    IncidentAssignment.objects.filter(
        incident=incident,
        status__in=['assigned', 'in_progress'],
    ).update(status='completed', completed_at=now)

    # Liên kết lại task nếu trước đó thiếu FK
    if not task.incident_id:
        task.incident = incident
        task.save(update_fields=['incident'])

    _bump_incidents_cache_version()

    # Xóa cache Dashboard để card Sự cố cập nhật ngay
    if request_user is not None:
        uid = getattr(request_user, 'id', None)
        role = getattr(request_user, 'role', '') or ''
        if uid is not None:
            year = timezone.now().year
            for oy in ('all', str(year), str(year - 1), str(year + 1)):
                _cache_delete_safe(f"mo:dashboard_home:{uid}:{role}:{oy}")

    return incident


class PersonnelTaskPagination(PageNumberPagination):
    """Phân trang cho Công việc đột xuất / định kỳ."""
    page_size = 50
    page_size_query_param = 'page_size'
    # Tab "Theo công trình" của Điều phối nạp cả năm vận hành (FE xin 300 / trang, gửi song song)
    max_page_size = 300


class LargeResultsPagination(PageNumberPagination):
    """
    Phân trang cho danh sách lớn (báo cáo, lịch sử, sự cố...).
    max_page_size cứng ở 50 để ngăn client kéo quá nhiều dữ liệu một lần.
    """
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 50


class ConstructionWorkPagination(LargeResultsPagination):
    """Trang Hạng mục nhỏ nạp cả danh sách để lọc / đếm thẻ ở trình duyệt — 300 dòng / trang,
    các trang sau gửi song song (trước đây 50 dòng nối tiếp: 230 hạng mục = 5 vòng request)."""
    max_page_size = 300


class OptionalPaginationMixin:
    """
    Bật phân trang khi client gửi page hoặc page_size; không gửi thì trả toàn bộ (tương thích trang cũ).
    """
    def paginate_queryset(self, queryset):
        if not getattr(self, 'pagination_class', None):
            return None
        if not (self.request.query_params.get('page') or self.request.query_params.get('page_size')):
            return None
        return super().paginate_queryset(queryset)


class StrictPaginationMixin:
    """
    Luôn phân trang list — không bao giờ trả toàn bộ bảng khi client quên gửi page_size.
    Dùng cho Repairs / Incidents để tránh treo worker Gunicorn.
    """
    # Tham số chỉ dùng cho cache/logic nội bộ — KHÔNG được truyền vào DjangoFilterBackend.
    _NON_ORM_PARAMS = frozenset({'cache_ttl', 'full'})

    def paginate_queryset(self, queryset):
        if not getattr(self, 'pagination_class', None):
            return None
        # Lưu vào self._paginator để get_paginated_response() dùng đúng instance đã paginate.
        self._paginator = self.pagination_class()
        return self._paginator.paginate_queryset(queryset, self.request, view=self)

    def filter_queryset(self, queryset):
        """Loại bỏ các tham số nội bộ (cache_ttl, full...) trước khi DRF filter backends xử lý."""
        orig_get = self.request._request.GET
        if self._NON_ORM_PARAMS.isdisjoint(orig_get):
            return super().filter_queryset(queryset)
        mutable = orig_get.copy()
        for key in self._NON_ORM_PARAMS:
            mutable.pop(key, None)
        self.request._request.GET = mutable
        try:
            return super().filter_queryset(queryset)
        finally:
            self.request._request.GET = orig_get


def _wants_full_payload(request):
    """Client gửi ?full=1 để lấy serializer đầy đủ (ảnh, nested relations...)."""
    return request.query_params.get('full') in ('1', 'true', 'yes')


def _collect_user_ids_from_json_lists(items, attr='assigned_to_ids'):
    """Gom tất cả user id từ JSONField list trên nhiều bản ghi."""
    all_ids = set()
    for item in items:
        for uid in (getattr(item, attr, None) or []):
            try:
                if isinstance(uid, dict):
                    uid = uid.get('id')
                all_ids.add(int(uid))
            except (TypeError, ValueError):
                pass
    return all_ids


def _users_map_for_ids(user_ids):
    if not user_ids:
        return {}
    return User.objects.filter(id__in=user_ids).in_bulk()


REPAIR_LIST_DEFER_FIELDS = (
    'before_image', 'before_image_2', 'before_image_3',
    'after_image', 'after_image_2', 'after_image_3',
    'technical_report', 'technician_notes', 'evaluation',
)

REPAIR_RETURNED_LOG = 'Đã trả thiết bị cho khách'

REPAIR_IMAGE_FIELDS = frozenset({
    'before_image', 'before_image_2', 'before_image_3',
    'after_image', 'after_image_2', 'after_image_3',
})


def _incident_list_queryset():
    """Queryset nhẹ cho list incidents — annotate urgent_work_status + người đang xử lý."""
    urgent_status_sq = PersonnelTask.objects.filter(
        incident_id=OuterRef('pk'),
        work_type='incident',
    ).order_by('-id').values('status')[:1]
    active_handler_sq = IncidentAssignment.objects.filter(
        incident_id=OuterRef('pk'),
        status__in=['assigned', 'in_progress'],
    ).order_by('-assigned_at', '-id').values('user__full_name')[:1]
    # Sự cố đã xử lý: assignment chuyển sang completed → vẫn hiện người đã nhận/xử lý
    completed_handler_sq = IncidentAssignment.objects.filter(
        incident_id=OuterRef('pk'),
        status='completed',
    ).order_by('-completed_at', '-assigned_at', '-id').values('user__full_name')[:1]
    return Incident.objects.select_related(
        'building', 'building__parent', 'system_type', 'leader',
    ).annotate(
        urgent_work_status=Subquery(urgent_status_sq),
        current_handler_name=Coalesce(
            F('leader__full_name'),
            Subquery(active_handler_sq),
            Subquery(completed_handler_sq),
        ),
    ).order_by('-reported_at', '-id')


def _repair_list_queryset():
    return Repair.objects.select_related('created_by', 'leader').prefetch_related(
        'daily_staffing__user',
    ).defer(
        *REPAIR_LIST_DEFER_FIELDS,
    ).order_by('-receive_date', '-created_at')


def _construction_work_status_order():
    """Ưu tiên: Đang thực hiện → Chưa bắt đầu → Hoàn thành → Đã hủy."""
    return Case(
        When(status='in_progress', then=Value(0)),
        When(status='pending', then=Value(1)),
        When(status='completed', then=Value(2)),
        When(status='cancelled', then=Value(3)),
        default=Value(99),
        output_field=IntegerField(),
    )


def _personnel_task_status_rank():
    """Ưu tiên hiển thị: Đang làm → Chưa làm → Hoàn thành → còn lại."""
    return Case(
        When(status__in=['in_progress', 'active'], then=Value(0)),
        When(status__in=['pending', 'planned'], then=Value(1)),
        When(status='completed', then=Value(2)),
        default=Value(99),
        output_field=IntegerField(),
    )


def _construction_work_order_by():
    return (
        _construction_work_status_order(),
        F('start_date').desc(nulls_last=True),
        F('created_at').desc(nulls_last=True),
    )


def _parse_created_after_param(raw):
    """Parse ?created_after=ISO8601 cho chuông thông báo công trình mới."""
    if not raw:
        return None
    try:
        from django.utils.dateparse import parse_datetime
        from django.utils import timezone as dj_tz

        text = str(raw).strip().replace('Z', '+00:00')
        dt = parse_datetime(text)
        if dt is None:
            return None
        if dj_tz.is_naive(dt):
            dt = dj_tz.make_aware(dt, dj_tz.utc)
        return dt
    except Exception:
        return None


def _filter_construction_works_by_operating_year(qs, year, month=None):
    """
    Lọc hạng mục nhỏ theo kỳ (năm, hoặc tháng trong năm): khoảng thực hiện giao với kỳ;
    hạng mục đang làm từ kỳ trước vẫn hiện. Không có start_date thì dùng ngày tạo.
    """
    from app.services.construction_overview_kpi import construction_period_q

    return qs.filter(construction_period_q(year, month))


def _filter_construction_works_by_month_only(qs, month):
    """Chỉ có tháng (không chọn năm): theo tháng bắt đầu / tháng tạo."""
    return qs.filter(
        Q(start_date__month=month)
        | Q(start_date__isnull=True, created_at__month=month)
    )


def _filter_projects_by_year(qs, year, month=None):
    """
    Lọc dự án theo kỳ (năm, hoặc tháng trong năm): khoảng thực hiện giao với kỳ;
    dự án đang thi công từ năm trước vẫn hiện. Không có start_date thì dùng ngày tạo.
    """
    from app.services.construction_overview_kpi import project_period_q

    return qs.filter(project_period_q(year, month))


def _filter_projects_by_month(qs, month):
    """Chỉ có tháng (không chọn năm): theo tháng bắt đầu; không có start_date thì dùng tháng tạo."""
    return qs.filter(
        Q(start_date__month=month)
        | Q(start_date__isnull=True, created_at__month=month)
    )


def _apply_project_period(qs, params):
    from app.services.construction_overview_kpi import parse_year_month

    year, month = parse_year_month(params)
    if year:
        return _filter_projects_by_year(qs, year, month)
    if month:
        return _filter_projects_by_month(qs, month)
    return qs


def _apply_construction_period(qs, params):
    from app.services.construction_overview_kpi import parse_year_month

    year, month = parse_year_month(params, year_keys=('operating_year', 'year'))
    if year:
        return _filter_construction_works_by_operating_year(qs, year, month)
    if month:
        return _filter_construction_works_by_month_only(qs, month)
    return qs


def _construction_work_list_queryset():
    qs = ConstructionWork.objects.select_related(
        'leader', 'employee',
    ).prefetch_related('daily_staffing__user', 'assignments__user').order_by(*_construction_work_order_by())
    # Chỉ annotate khi bảng file đã migrate — tránh 500 nếu chưa chạy migrate
    try:
        from django.db import connection
        if 'construction_work_files' in connection.introspection.table_names():
            qs = qs.annotate(file_count=Count('files', distinct=True))
    except Exception:
        pass
    return qs


def _apply_operating_year_filter(qs, request, date_field):
    operating_year = request.query_params.get('operating_year')
    if operating_year:
        try:
            year = int(operating_year)
            qs = qs.filter(**{f'{date_field}__year': year})
        except (ValueError, TypeError):
            pass
    return qs


def _apply_year_month_on_field(qs, request, date_field, year_param='operating_year'):
    """Lọc năm/tháng nhẹ cho KPI overview — không đụng serializer/list."""
    year_raw = request.query_params.get(year_param) or request.query_params.get('year')
    if year_raw:
        try:
            qs = qs.filter(**{f'{date_field}__year': int(year_raw)})
        except (ValueError, TypeError):
            pass
    month_raw = request.query_params.get('month')
    if month_raw not in (None, ''):
        try:
            month_int = int(month_raw)
            if 1 <= month_int <= 12:
                qs = qs.filter(**{f'{date_field}__month': month_int})
        except (ValueError, TypeError):
            pass
    return qs


def _status_counts(qs):
    by_status = {}
    for row in qs.values('status').annotate(count=Count('id')):
        key = row['status'] or ''
        by_status[key] = row['count']
    return by_status


def _serialize_list_with_users_map(viewset, queryset, user_id_attr='assigned_to_ids'):
    """List + bulk load users_map để serializer không N+1."""
    queryset = viewset.filter_queryset(queryset)
    page = viewset.paginate_queryset(queryset)
    items = page if page is not None else list(queryset)
    context = viewset.get_serializer_context()
    context['users_map'] = _users_map_for_ids(_collect_user_ids_from_json_lists(items, user_id_attr))
    serializer = viewset.get_serializer(items, many=True, context=context)
    if page is not None:
        return viewset.get_paginated_response(serializer.data)
    return Response(serializer.data)


def _to_date(val):
    """Chuẩn hóa giá trị về date để so sánh/trừ với date (tránh lỗi datetime - date)."""
    if val is None:
        return None
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if hasattr(val, 'date') and callable(getattr(val, 'date')):
        try:
            return val.date()
        except Exception:
            pass
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return None
        try:
            if 'T' in s:
                return datetime.fromisoformat(s.replace('Z', '+00:00')).date()
            return date.fromisoformat(s[:10])
        except (ValueError, TypeError):
            return None
    return None


def _safe_int(val, default=0):
    """Chuyển val → int an toàn; trả default nếu không hợp lệ."""
    try:
        return int(val or default)
    except (TypeError, ValueError):
        return default


def _dot_equals(a, b):
    """So sánh số thứ tự đợt (tránh lệch int/str từ API/form)."""
    if a is None or b is None:
        return False
    try:
        return int(a) == int(b)
    except (TypeError, ValueError):
        return False


def _normalize_dot_key(dot_val):
    """Chuẩn hóa so_thu_tu_dot để tra cứu O(1) (giữ semantics _dot_equals)."""
    if dot_val is None:
        return None
    try:
        return int(dot_val)
    except (TypeError, ValueError):
        return dot_val


def _compute_maintenance_trang_thai(execution_date, ngay_du_kien):
    """Tính trạng thái late/early/on_time từ ngày thực hiện và ngày dự kiến."""
    if ngay_du_kien is None:
        return None
    exec_d = _to_date(execution_date)
    if exec_d is None:
        return None
    if exec_d > ngay_du_kien:
        return 'late'
    if exec_d < ngay_du_kien:
        return 'early'
    return 'on_time'


def _fetch_plan_dates_by_task_keys(task_keys):
    """
    Bulk lookup ngay_du_kien theo (building_id, system_type_id, so_thu_tu_dot).
    Tuple thứ 4 (optional): execution_date — khi nhiều HĐ cùng số đợt, chọn plan thuộc HĐ chứa ngày TH.
    """
    normalized = []
    seen = set()
    for key in task_keys:
        if not key or len(key) < 3:
            continue
        building_id, system_type_id, so_thu_tu_dot = key[0], key[1], key[2]
        execution_date = key[3] if len(key) > 3 else None
        if not building_id or not system_type_id or so_thu_tu_dot is None:
            continue
        norm_key = (
            int(building_id),
            int(system_type_id),
            _normalize_dot_key(so_thu_tu_dot),
        )
        lookup_key = (*norm_key, _to_date(execution_date))
        if lookup_key in seen:
            continue
        seen.add(lookup_key)
        normalized.append((norm_key, _to_date(execution_date)))

    if not normalized:
        return {}

    building_ids = {k[0][0] for k in normalized}
    system_type_ids = {k[0][1] for k in normalized}
    dot_ids = {k[0][2] for k in normalized if k[0][2] is not None}

    rows = list(
        MaintenancePlanItem.objects.filter(
            plan__schedule__building_id__in=building_ids,
            plan__schedule__system_type_id__in=system_type_ids,
            so_thu_tu_dot__in=dot_ids,
        )
        .values(
            'ngay_du_kien',
            'so_thu_tu_dot',
            'plan__schedule__building_id',
            'plan__schedule__system_type_id',
            'plan__schedule_id',
            'plan__start_date',
            'plan__end_date',
            'plan__schedule__last_maintenance_date',
            'plan__schedule__next_maintenance_date',
        )
        .order_by('-plan__schedule_id')
    )

    candidates_by_dot = {}
    for row in rows:
        key = (
            row['plan__schedule__building_id'],
            row['plan__schedule__system_type_id'],
            _normalize_dot_key(row['so_thu_tu_dot']),
        )
        candidates_by_dot.setdefault(key, []).append(row)

    result = {}
    for norm_key, exec_d in normalized:
        rows_for_key = candidates_by_dot.get(norm_key, [])
        if not rows_for_key:
            continue
        chosen = rows_for_key[0]
        if exec_d and len(rows_for_key) > 1:
            for row in rows_for_key:
                start = _to_date(row.get('plan__start_date')) or _to_date(
                    row.get('plan__schedule__last_maintenance_date')
                )
                end = _to_date(row.get('plan__end_date')) or _to_date(
                    row.get('plan__schedule__next_maintenance_date')
                )
                if start and exec_d < start:
                    continue
                if end and exec_d > end:
                    continue
                chosen = row
                break
        result[norm_key] = chosen['ngay_du_kien']
    return result


def _build_task_dot_lookup(tasks):
    """Map đợt -> task; task có execution_date MỚI NHẤT thắng.
    Tasks được sort by execution_date ASC, nên task sau (mới hơn) sẽ ghi đè task trước.
    Nếu có 2 task cùng đợt, task được thực hiện sau (ngày thực tế) được ưu tiên.
    """
    lookup = {}
    for task in tasks or []:
        key = _normalize_dot_key(getattr(task, 'so_thu_tu_dot', None))
        if key is None:
            continue
        # Luôn ghi đè: tasks sorted by execution_date ASC →
        # task sau = ngày mới hơn = ưu tiên cao hơn
        lookup[key] = task
    return lookup


def _task_for_dot(dot_lookup, dot_num):
    """Tra task theo đợt — tương đương next(t for t in tasks if _dot_equals(t.so_thu_tu_dot, dot_num))."""
    if not dot_lookup:
        return None
    norm = _normalize_dot_key(dot_num)
    if norm is not None and norm in dot_lookup and _dot_equals(dot_lookup[norm].so_thu_tu_dot, dot_num):
        return dot_lookup[norm]
    for task in dot_lookup.values():
        if _dot_equals(task.so_thu_tu_dot, dot_num):
            return task
    return None


def _resolve_contract_dates(schedule, plan=None):
    """
    Lấy ngày bắt đầu/kết thúc HĐ — ưu tiên MaintenanceSchedule (nguồn người dùng nhập trên UI).
    Fallback sang MaintenancePlan nếu schedule thiếu dữ liệu.
    """
    start_date_hd = None
    end_date_hd = None
    if schedule:
        start_date_hd = _to_date(schedule.last_maintenance_date)
        end_date_hd = _to_date(schedule.next_maintenance_date)
    if plan:
        if not start_date_hd:
            start_date_hd = _to_date(plan.start_date)
        if not end_date_hd:
            end_date_hd = _to_date(plan.end_date)
    return start_date_hd, end_date_hd


def _is_contract_active(end_date, today=None):
    """HĐ còn hiệu lực khi chưa có ngày hết hạn hoặc ngày hiện tại <= ngày hết hạn HĐ."""
    if today is None:
        today = date.today()
    end_date = _to_date(end_date)
    if end_date is None:
        return True
    return today <= end_date


def _is_schedule_contract_active(schedule, plan=None, today=None):
    """Kiểm tra HĐ của schedule còn hiệu lực (chưa hết hạn)."""
    if today is None:
        today = date.today()
    _, end_date = _resolve_contract_dates(schedule, plan)
    return _is_contract_active(end_date, today)


def _count_expired_hd_current_year(today=None):
    """
    Số công trình bảo trì hết hạn HĐ trong năm hiện tại (unique theo tên công trình).
    - Chỉ tính HĐ có ngày hết hạn thuộc năm hiện tại và ngày hiện tại > ngày hết hạn.
    - Loại công trình Ngừng (building.status != active).
    - Loại HĐ đã gia hạn: cùng building + hệ thống còn HĐ đang hiệu lực.
    - Nhiều schedule cùng tên công trình chỉ đếm 1.
    """
    from .models import MaintenanceSchedule

    if today is None:
        today = date.today()
    year = today.year

    rows = []
    qs = MaintenanceSchedule.objects.select_related('building', 'plan')
    for schedule in qs.iterator(chunk_size=500):
        building = getattr(schedule, 'building', None)
        building_status = (getattr(building, 'status', None) or 'active') if building else 'active'
        building_name = str(getattr(building, 'name', None) or '').strip() if building else ''
        try:
            plan = schedule.plan
        except Exception:
            plan = None
        _, end_date = _resolve_contract_dates(schedule, plan)
        rows.append((
            schedule.building_id,
            schedule.system_type_id,
            building_status,
            end_date,
            building_name,
        ))

    active_keys = set()
    for building_id, system_type_id, building_status, end_date, _name in rows:
        if building_status != 'active':
            continue
        if not _is_contract_active(end_date, today):
            continue
        if building_id is None or system_type_id is None:
            continue
        active_keys.add((building_id, system_type_id))

    unique_names = set()
    for building_id, system_type_id, building_status, end_date, building_name in rows:
        if building_status != 'active':
            continue
        end_date = _to_date(end_date)
        if end_date is None or end_date.year != year:
            continue
        if _is_contract_active(end_date, today):
            continue
        key = (building_id, system_type_id)
        if key in active_keys:
            continue
        name = building_name or f'#{building_id}'
        unique_names.add(name)
    return len(unique_names)


def _plan_item_state(item):
    """(trạng thái, ngày thực hiện, ngày dự kiến) của đợt, chuẩn hóa như lúc DateField lưu
    (datetime có múi giờ → giờ địa phương rồi lấy ngày)."""
    def norm(name):
        try:
            return MaintenancePlanItem._meta.get_field(name).to_python(getattr(item, name))
        except Exception:
            return _to_date(getattr(item, name))
    return (item.trang_thai, norm('ngay_thuc_hien'), norm('ngay_du_kien'))


def _sync_plan_contract_dates(plan, schedule):
    """Đồng bộ plan.start_date/end_date từ schedule khi khác nhau (tránh lệch sinh thêm đợt)."""
    if not plan or not schedule:
        return
    sched_start, sched_end = _resolve_contract_dates(schedule, plan=None)
    if not sched_start and not sched_end:
        return
    dirty_fields = []
    if sched_start and plan.start_date != sched_start:
        plan.start_date = sched_start
        dirty_fields.append('start_date')
    if sched_end and plan.end_date != sched_end:
        plan.end_date = sched_end
        dirty_fields.append('end_date')
    if dirty_fields:
        plan.save(update_fields=dirty_fields)


def _count_maintenance_dots_in_contract(start_date, end_date, cycle_months):
    """
    Đếm số đợt bảo trì tối đa trong khoảng HĐ [start_date, end_date] (inclusive).
    Mỗi đợt neo tại start_date + (n-1)*cycle_months.
    Ví dụ: 11/06/2025–10/06/2026, chu kỳ 4 tháng → 3 đợt (đợt 4 bắt đầu 11/06/2026 > ngày kết thúc HĐ).
    """
    start_date = _to_date(start_date)
    end_date = _to_date(end_date)
    if not start_date or not end_date or not cycle_months or cycle_months <= 0:
        return 0
    if end_date < start_date:
        return 0
    count = 0
    dot_num = 1
    while dot_num <= 500:
        ngay_du_kien = start_date + relativedelta(months=cycle_months * (dot_num - 1))
        if ngay_du_kien > end_date:
            break
        count += 1
        dot_num += 1
    return count


def _candidate_batch_start_in_contract(candidate, plan_start, plan_end):
    """
    Ngày neo đợt hợp lệ cho HĐ hiện hành.
    Cho phép TH sớm (candidate < plan_start); loại ngày sau ngày hết HĐ.
    """
    candidate = _to_date(candidate)
    plan_start = _to_date(plan_start)
    plan_end = _to_date(plan_end)
    if not candidate:
        return None
    if plan_end and candidate > plan_end:
        return None
    return candidate


def _build_contract_maintenance_batches(plan_start, plan_end, cycle_months, plan_item_by_dot, contract_tasks_dot_map):
    """
    Sinh danh sách đợt bảo trì trong HĐ — cùng logic tab Đợt bảo trì / from_schedules.
    Trả về [{so_thu_tu_dot, start_date, is_completed}, ...].
    """
    plan_start = _to_date(plan_start)
    plan_end = _to_date(plan_end)
    cycle_months = int(cycle_months) if cycle_months else 0
    plan_item_by_dot = plan_item_by_dot or {}
    if not plan_start or not plan_end or cycle_months <= 0:
        return []

    max_dots_in_contract = _count_maintenance_dots_in_contract(plan_start, plan_end, cycle_months)
    maintenance_batches = []
    dot_num = 1
    prev_dot_end_date = None
    custom_chain_mode = False
    while dot_num <= max_dots_in_contract:
        existing_item = plan_item_by_dot.get(dot_num)
        personnel_task = _task_for_dot(contract_tasks_dot_map, dot_num)

        ngay_du_kien = None
        if personnel_task and personnel_task.execution_date:
            ngay_du_kien = _candidate_batch_start_in_contract(
                personnel_task.execution_date, plan_start, plan_end
            )
            if ngay_du_kien:
                custom_chain_mode = True
        if not ngay_du_kien and existing_item and existing_item.ngay_du_kien:
            ngay_du_kien = _candidate_batch_start_in_contract(
                existing_item.ngay_du_kien, plan_start, plan_end
            )
            if ngay_du_kien:
                custom_chain_mode = True
        if not ngay_du_kien:
            if dot_num == 1:
                ngay_du_kien = plan_start
            elif custom_chain_mode and prev_dot_end_date:
                ngay_du_kien = _to_date(prev_dot_end_date) + timedelta(days=1)
            else:
                ngay_du_kien = plan_start + relativedelta(months=cycle_months * (dot_num - 1))

        ngay_du_kien = _to_date(ngay_du_kien)
        if not personnel_task and prev_dot_end_date and ngay_du_kien and ngay_du_kien <= _to_date(prev_dot_end_date):
            ngay_du_kien = _to_date(prev_dot_end_date) + timedelta(days=1)
            custom_chain_mode = True

        if not ngay_du_kien or ngay_du_kien > plan_end:
            break

        if not custom_chain_mode:
            next_anchor_start = plan_start + relativedelta(months=cycle_months * dot_num)
            ngay_ket_thuc = next_anchor_start - timedelta(days=1)
        else:
            ngay_ket_thuc = ngay_du_kien + relativedelta(months=cycle_months) - timedelta(days=1)
        if ngay_ket_thuc > plan_end:
            ngay_ket_thuc = plan_end
        prev_dot_end_date = ngay_ket_thuc

        is_completed = (existing_item.trang_thai == 'done') if existing_item else False
        if personnel_task:
            task_status_str = str(personnel_task.status).lower().strip() if personnel_task.status else ''
            if task_status_str in ['completed', 'done'] or personnel_task.end_date:
                is_completed = True

        maintenance_batches.append({
            'so_thu_tu_dot': dot_num,
            'start_date': ngay_du_kien,
            'is_completed': is_completed,
        })
        if plan_end and _to_date(ngay_ket_thuc) >= plan_end:
            break
        dot_num += 1
    return maintenance_batches


def _next_maintenance_from_batches(batches):
    """Lấy ngày bắt đầu đợt chưa hoàn thành đầu tiên."""
    if not batches:
        return None, False
    for batch in batches:
        if not batch.get('is_completed'):
            return _to_date(batch.get('start_date')), False
    return None, True


def _resolve_next_maintenance_date(contract_plan_items, contract_start, contract_end, cycle_months, today=None, contract_tasks=None):
    """
    Xác định ngày bảo trì kế tiếp trong HĐ hiện hành.
    Trả về (next_date, all_batches_done).
    Dùng cùng logic sinh đợt với tab Đợt bảo trì (custom chain, PersonnelTask, anchor HĐ).
    """
    plan_start = _to_date(contract_start)
    plan_end = _to_date(contract_end)
    cycle_months = int(cycle_months) if cycle_months else 0
    if not plan_start or not plan_end or cycle_months <= 0:
        return None, False

    plan_item_by_dot = {}
    max_dots = _count_maintenance_dots_in_contract(plan_start, plan_end, cycle_months)
    for item in (contract_plan_items or []):
        if not item.so_thu_tu_dot:
            continue
        try:
            dot = int(item.so_thu_tu_dot)
        except (TypeError, ValueError):
            continue
        if dot <= 0 or dot > max_dots:
            continue
        if not _plan_item_in_contract_period(item, plan_start, plan_end):
            if getattr(item, 'trang_thai', None) not in ('done', 'in_progress'):
                continue
        plan_item_by_dot[dot] = item

    tasks_dot_map = _build_task_dot_lookup(contract_tasks or [])
    batches = _build_contract_maintenance_batches(
        plan_start, plan_end, cycle_months, plan_item_by_dot, tasks_dot_map
    )
    return _next_maintenance_from_batches(batches)


def _cap_next_maintenance_by_contract(next_date, contract_start, contract_end, cycle_months, completed_dots_count):
    """Không trả ngày bảo trì kế tiếp nếu đã hoàn thành đủ số đợt trong HĐ."""
    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)
    cycle_months = int(cycle_months) if cycle_months else 0
    if not contract_start or not contract_end or cycle_months <= 0:
        return next_date, False
    max_dots = _count_maintenance_dots_in_contract(contract_start, contract_end, cycle_months)
    if max_dots <= 0:
        return None, False
    if completed_dots_count >= max_dots:
        return None, True
    next_date = _to_date(next_date)
    if next_date and next_date > contract_end:
        return None, True
    if next_date:
        months_from_start = (next_date.year - contract_start.year) * 12 + (next_date.month - contract_start.month)
        if next_date.day < contract_start.day:
            months_from_start -= 1
        implied_dot = (months_from_start // cycle_months) + 1
        if implied_dot > max_dots:
            return None, True
    return next_date, False


def _schedule_overlaps_operating_year(schedule, year):
    """Hợp đồng có giao với năm vận hành (cùng logic tab Danh sách công trình bảo trì)."""
    from .models import MaintenancePlan
    plan = MaintenancePlan.objects.filter(schedule=schedule).first()
    start_date_hd, end_date_hd = _resolve_contract_dates(schedule, plan)
    start_date_hd = _to_date(start_date_hd)
    end_date_hd = _to_date(end_date_hd)
    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)
    if start_date_hd and end_date_hd:
        return start_date_hd <= year_end and end_date_hd >= year_start
    if end_date_hd:
        return end_date_hd >= year_start
    if start_date_hd:
        return start_date_hd <= year_end
    return True


def _resolve_maintenance_schedule_for_task(building, system_type, execution_date=None, operating_year=None, task=None):
    """
    Chọn schedule cho phân công bảo trì:
    - Việc làm bù đợt nợ của HĐ đã hết hạn (`task` có MaintenanceMakeupRound): đúng HĐ đó
    - Ưu tiên HĐ có khoảng ngày chứa execution_date
    - Fallback: _get_current_maintenance_schedule (HĐ chưa hết hạn, start_date mới nhất)
    """
    from .models import MaintenancePlan
    if task is not None:
        from app.services.round_debts import makeup_schedule_for

        makeup = makeup_schedule_for(task)
        if makeup is not None:
            return makeup
    building_id = building.id if hasattr(building, 'id') else building
    system_type_id = system_type.id if hasattr(system_type, 'id') else system_type
    candidates = list(
        MaintenanceSchedule.objects.filter(
            building_id=building_id,
            system_type_id=system_type_id,
            status='active',
        ).order_by('-id')
    )
    if operating_year is not None:
        try:
            year = int(operating_year)
            candidates = [s for s in candidates if _schedule_overlaps_operating_year(s, year)]
        except (ValueError, TypeError):
            pass
    exec_d = _to_date(execution_date)
    if exec_d and candidates:
        in_period = []
        for schedule in candidates:
            plan = MaintenancePlan.objects.filter(schedule=schedule).first()
            start_date, end_date = _resolve_contract_dates(schedule, plan)
            start_date = _to_date(start_date)
            end_date = _to_date(end_date)
            if start_date and exec_d < start_date:
                continue
            if end_date and exec_d > end_date:
                continue
            in_period.append((start_date or date.min, schedule.id, schedule))
        if in_period:
            in_period.sort(key=lambda x: (x[0], x[1]), reverse=True)
            return in_period[0][2]
    return _get_current_maintenance_schedule(building, system_type, operating_year)


def _get_current_maintenance_schedule(building, system_type, operating_year=None):
    """
    Lấy hợp đồng bảo trì hiện hành cho công trình + hệ thống.
    Khi gia hạn (tạo HĐ mới sau khi HĐ cũ hết hạn), ưu tiên HĐ chưa hết hạn và có ngày bắt đầu mới nhất.
    """
    from .models import MaintenancePlan
    candidates = list(
        MaintenanceSchedule.objects.filter(
            building=building,
            system_type=system_type,
            status='active',
        ).order_by('-id')
    )
    if operating_year is not None:
        try:
            year = int(operating_year)
            candidates = [s for s in candidates if _schedule_overlaps_operating_year(s, year)]
        except (ValueError, TypeError):
            pass
    if not candidates:
        return None

    today = date.today()
    non_expired = []
    for schedule in candidates:
        plan = MaintenancePlan.objects.filter(schedule=schedule).first()
        _, end_date = _resolve_contract_dates(schedule, plan)
        if _is_contract_active(end_date, today):
            start_date, _ = _resolve_contract_dates(schedule, plan)
            start_date = _to_date(start_date) or date.min
            non_expired.append((start_date, schedule.id, schedule))

    if non_expired:
        non_expired.sort(key=lambda x: (x[0], x[1]), reverse=True)
        return non_expired[0][2]
    return candidates[0]


def _personnel_task_is_done(task):
    """PersonnelTask bảo trì đã hoàn thành."""
    if not task:
        return False
    task_status_str = str(task.status).lower().strip() if task.status else ''
    if task_status_str in ['completed', 'done']:
        return True
    if task.end_date and _to_date(task.end_date):
        return True
    return False


def _personnel_task_is_in_progress(task):
    """PersonnelTask bảo trì đang thực hiện."""
    if not task or _personnel_task_is_done(task):
        return False
    task_status_str = str(task.status).lower().strip() if task.status else ''
    if task_status_str in ['in_progress', 'active']:
        return True
    exec_d = _to_date(task.execution_date)
    return bool(exec_d and exec_d <= date.today())


def _iso_date(val):
    d = _to_date(val)
    return d.isoformat() if d else None


def _iso_datetime(val):
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.isoformat()
    return str(val)


def _personnel_task_history_status(task):
    """Map PersonnelTask → done/in_progress/pending cho UI lịch sử."""
    if _personnel_task_is_done(task):
        return 'done'
    if _personnel_task_is_in_progress(task):
        return 'in_progress'
    return 'pending'


def _personnel_task_personnel_list(task):
    personnel_dict = {}
    if task.leader:
        personnel_dict[task.leader.id] = {
            'user_id': task.leader.id,
            'user_name': task.leader.full_name or '',
            'role': '',
        }
    for assignment in task.assignments.all():
        if assignment.user:
            personnel_dict[assignment.user.id] = {
                'user_id': assignment.user.id,
                'user_name': assignment.user.full_name or '',
                'role': assignment.role or '',
            }
    return list(personnel_dict.values())


def _task_belongs_to_contract_period(task, building, system_type, contract_start, contract_end, schedule=None):
    """Task thuộc kỳ HĐ đang xem (gồm TH sớm trước ngày bắt đầu HĐ, loại task thuộc kỳ khác)."""
    exec_d = _to_date(task.execution_date)
    if not exec_d:
        return False
    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)
    if not contract_start and not contract_end:
        return True
    if contract_end and exec_d > contract_end:
        return False
    if contract_start and exec_d >= contract_start:
        return True
    if contract_start and exec_d < contract_start:
        if schedule:
            return not _task_in_other_schedule_period(building, system_type, task, schedule)
        return False
    return True


def _build_system_maintenance_history(building, system_type, contract_start=None, contract_end=None, schedule=None):
    """
    Lịch sử bảo trì cho Chi tiết hệ thống — đồng bộ logic tab Lịch sử bảo trì.
    Nguồn: PersonnelTask (+ MaintenanceHistory snapshot nếu thiếu task).
    Chỉ lấy task thuộc kỳ HĐ đang chọn (contract_start/contract_end + schedule).
    """
    from django.db.models import Q

    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)

    records = []
    seen_task_ids = set()

    task_qs = (
        PersonnelTask.objects.filter(
            building=building,
            work_type='maintenance',
            from_execution_plan=False,
        )
        .filter(Q(system_type=system_type) | Q(system_type__isnull=True))
        .exclude(status__in=['cancelled', 'deleted'])
        .select_related('leader', 'system_type')
        .prefetch_related('assignments__user')
        .order_by('-execution_date')
    )

    from app.services.round_debts import makeup_map

    makeup = makeup_map()
    schedule_id = getattr(schedule, 'id', None)
    tasks = [
        t for t in task_qs
        # Việc làm bù đợt nợ thuộc đúng HĐ của nó, kể cả làm sau ngày hết HĐ
        if (makeup[t.id][0] == schedule_id if t.id in makeup else
            _task_belongs_to_contract_period(t, building, system_type, contract_start, contract_end, schedule))
    ]
    task_keys = [
        (building.id, system_type.id, t.so_thu_tu_dot, _to_date(t.execution_date))
        for t in tasks
        if t.so_thu_tu_dot is not None and _to_date(t.execution_date)
    ]
    plan_dates_by_dot = _fetch_plan_dates_by_task_keys(task_keys) if task_keys else {}

    for task in tasks:
        try:
            start_date = _to_date(task.execution_date)
            status = _personnel_task_history_status(task)
            completion_date = (_to_date(task.end_date) or start_date) if status == 'done' else None

            trang_thai = None
            if start_date and task.so_thu_tu_dot is not None:
                norm_key = (
                    building.id,
                    system_type.id,
                    _normalize_dot_key(task.so_thu_tu_dot),
                )
                ngay_du_kien = plan_dates_by_dot.get(norm_key)
                trang_thai = _compute_maintenance_trang_thai(start_date, ngay_du_kien)

            records.append({
                'id': task.id,
                'so_thu_tu_dot': task.so_thu_tu_dot,
                'start_date': _iso_date(start_date),
                'completion_date': _iso_date(completion_date),
                'status': status,
                'trang_thai': trang_thai,
                'personnel_list': _personnel_task_personnel_list(task),
                'work_description': task.description or '',
                'created_at': _iso_datetime(task.created_at),
            })
            seen_task_ids.add(task.id)
        except Exception as e:
            logger.warning(f'Error building history from PersonnelTask {task.id}: {e}')
            continue

    try:
        history_qs = MaintenanceHistory.objects.filter(
            building_id=building.id,
            system_type_id=system_type.id,
        )
        if schedule:
            history_qs = history_qs.filter(plan_item__plan__schedule_id=schedule.id)
        else:
            if contract_start:
                history_qs = history_qs.filter(ngay_thuc_hien__gte=contract_start)
            if contract_end:
                history_qs = history_qs.filter(ngay_thuc_hien__lte=contract_end)

        for row in history_qs.order_by('-ngay_thuc_hien', '-created_at'):
            if row.personnel_task_id and row.personnel_task_id in seen_task_ids:
                continue
            records.append({
                'id': row.personnel_task_id or row.id,
                'so_thu_tu_dot': row.so_thu_tu_dot,
                'start_date': _iso_date(row.ngay_thuc_hien),
                'completion_date': _iso_date(row.ngay_thuc_hien),
                'status': 'done',
                'trang_thai': row.trang_thai,
                'personnel_list': row.personnel_list or [],
                'work_description': row.work_description or row.ghi_chu or '',
                'created_at': _iso_datetime(row.created_at),
            })
    except Exception as e:
        logger.warning(f'Error loading MaintenanceHistory snapshots: {e}')

    records.sort(
        key=lambda r: (r.get('start_date') or '', r.get('id') or 0),
        reverse=True,
    )
    return records


def _date_in_other_schedule_period(building, system_type, exec_d, exclude_schedule):
    """Ngày thuộc kỳ HĐ active khác (cùng building + hệ thống, không phải exclude_schedule)."""
    from .models import MaintenanceSchedule, MaintenancePlan
    exec_d = _to_date(exec_d)
    if not exec_d:
        return False
    building_id = building.id if hasattr(building, 'id') else building
    system_type_id = system_type.id if hasattr(system_type, 'id') else system_type
    exclude_id = exclude_schedule.id if exclude_schedule else None
    for schedule in MaintenanceSchedule.objects.filter(
        building_id=building_id,
        system_type_id=system_type_id,
        status='active',
    ).exclude(id=exclude_id):
        plan = MaintenancePlan.objects.filter(schedule=schedule).first()
        start, end = _resolve_contract_dates(schedule, plan)
        start, end = _to_date(start), _to_date(end)
        if start and exec_d < start:
            continue
        if end and exec_d > end:
            continue
        return True
    return False


def _task_in_other_schedule_period(building, system_type, task, exclude_schedule):
    """Task có ngày TH thuộc kỳ HĐ active khác (không phải exclude_schedule)."""
    return _date_in_other_schedule_period(
        building, system_type, getattr(task, 'execution_date', None), exclude_schedule
    )


def _task_in_other_schedule_period_memory(exec_d, exclude_schedule_id, contract_periods):
    """Phiên bản in-memory của _date_in_other_schedule_period (dùng trong from_schedules)."""
    exec_d = _to_date(exec_d)
    if not exec_d or not contract_periods:
        return False
    for period in contract_periods:
        if period.get('schedule_id') == exclude_schedule_id:
            continue
        start = _to_date(period.get('start'))
        end = _to_date(period.get('end'))
        if start and exec_d < start:
            continue
        if end and exec_d > end:
            continue
        return True
    return False


def _build_schedule_contract_period_index(schedules, plan_map):
    """Precompute kỳ HĐ theo (building_id, system_type_id) — tránh N+1 SQL trong from_schedules."""
    index = {}
    for schedule in schedules or []:
        plan = plan_map.get(schedule.id) if plan_map else None
        start, end = _resolve_contract_dates(schedule, plan)
        key = (schedule.building_id, schedule.system_type_id)
        index.setdefault(key, []).append({
            'schedule_id': schedule.id,
            'start': _to_date(start),
            'end': _to_date(end),
        })
    return index


def _expand_schedule_contract_period_index(schedules, plan_map):
    """
    Index kỳ HĐ gồm cả HĐ chị em (cùng building+hệ thống) ngoài tập đã lọc operating_year.
    Tránh gắn nhầm task/đợt của HĐ cũ vào HĐ gia hạn khi year-filter loại HĐ cũ.
    """
    from .models import MaintenanceSchedule, MaintenancePlan

    index = _build_schedule_contract_period_index(schedules, plan_map)
    pair_keys = {(s.building_id, s.system_type_id) for s in (schedules or []) if s.building_id and s.system_type_id}
    if not pair_keys:
        return index

    building_ids = {b for b, _ in pair_keys}
    known_ids = {s.id for s in (schedules or [])}
    sisters = list(
        MaintenanceSchedule.objects.filter(
            status='active',
            building_id__in=building_ids,
        ).defer('operating_year')
    )
    missing = [
        s for s in sisters
        if s.id not in known_ids and (s.building_id, s.system_type_id) in pair_keys
    ]
    if not missing:
        return index

    missing_ids = [s.id for s in missing]
    sister_plans = {
        p.schedule_id: p
        for p in MaintenancePlan.objects.filter(schedule_id__in=missing_ids)
    }
    for schedule in missing:
        plan = sister_plans.get(schedule.id) or (plan_map.get(schedule.id) if plan_map else None)
        start, end = _resolve_contract_dates(schedule, plan)
        key = (schedule.building_id, schedule.system_type_id)
        index.setdefault(key, []).append({
            'schedule_id': schedule.id,
            'start': _to_date(start),
            'end': _to_date(end),
        })
    return index


def _plan_item_usable_for_contract_batches(
    plan_item, plan_start, plan_end, schedule=None, building=None, system_type=None,
    max_dots=None, sister_periods=None,
):
    """
    Plan item có thể neo ngày đợt trong HĐ hiện hành.
    Loại item có ngay_du_kien thuộc kỳ HĐ khác (dữ liệu bị nhiễm sau gia hạn).
    """
    if not plan_item:
        return False
    try:
        dot = int(plan_item.so_thu_tu_dot)
    except (TypeError, ValueError):
        return False
    if dot <= 0:
        return False
    if max_dots is not None and dot > max_dots:
        return False
    if not _plan_item_in_contract_period(plan_item, plan_start, plan_end):
        return False
    ngay = _to_date(plan_item.ngay_du_kien)
    plan_start = _to_date(plan_start)
    if ngay and plan_start and ngay < plan_start:
        exclude_id = schedule.id if schedule else None
        if sister_periods is not None:
            if _task_in_other_schedule_period_memory(ngay, exclude_id, sister_periods):
                return False
        elif schedule is not None and building is not None and system_type is not None:
            if _date_in_other_schedule_period(building, system_type, ngay, schedule):
                return False
    return True


def _build_schedule_tasks_dot_map(
    pair_key,
    active_tasks_map,
    historical_tasks_map,
    schedule,
    contract_start,
    contract_end,
    schedule_contract_periods,
    makeup=None,
):
    """
    Map đợt → PersonnelTask cho một schedule (in-memory, không query SQL).
    Gồm task trong HĐ và task TH sớm trước ngày bắt đầu HĐ (cùng logic _lookup_maintenance_task_by_dot).
    `makeup` = {task_id: (schedule_id, dot)} việc làm bù đợt nợ (services/round_debts.py): việc làm bù
    chỉ tính cho đúng HĐ của nó (kể cả làm sau ngày hết HĐ), không bao giờ cho HĐ khác.
    """
    makeup = makeup or {}
    seen_ids = set()
    merged = []
    for task in (active_tasks_map or {}).get(pair_key, []):
        if task.id not in seen_ids:
            seen_ids.add(task.id)
            merged.append(task)
    for task in (historical_tasks_map or {}).get(pair_key, []):
        if task.id not in seen_ids:
            seen_ids.add(task.id)
            merged.append(task)
    merged.sort(key=lambda t: _to_date(t.execution_date) or date.min)
    own_makeup = [t for t in merged if t.id in makeup and makeup[t.id][0] == (schedule.id if schedule else None)]
    merged = [t for t in merged if t.id not in makeup]

    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)
    schedule_id = schedule.id if schedule else None
    dot_lookup = {}

    for task in merged:
        if not _task_in_contract_period(task, contract_start, contract_end, allow_early=False):
            continue
        norm = _normalize_dot_key(getattr(task, 'so_thu_tu_dot', None))
        if norm is not None:
            dot_lookup[norm] = task

    for task in merged:
        exec_d = _to_date(task.execution_date)
        if not exec_d or not contract_start or exec_d >= contract_start:
            continue
        if contract_end and exec_d > contract_end:
            continue
        norm = _normalize_dot_key(getattr(task, 'so_thu_tu_dot', None))
        if norm is None or norm in dot_lookup:
            continue
        if _task_in_other_schedule_period_memory(exec_d, schedule_id, schedule_contract_periods):
            continue
        dot_lookup[norm] = task

    for task in own_makeup:
        norm = _normalize_dot_key(makeup[task.id][1])
        if norm is not None:
            dot_lookup[norm] = task

    return dot_lookup


def _task_in_contract_period(task, contract_start, contract_end, allow_early=False):
    """Task có ngày thực hiện nằm trong khoảng HĐ [contract_start, contract_end]."""
    exec_d = _to_date(task.execution_date)
    if not exec_d:
        return False
    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)
    if contract_start and exec_d < contract_start:
        return allow_early
    if contract_end and exec_d > contract_end:
        return False
    return True


def _maintenance_tasks_in_contract_qs(building, system_type, contract_start, contract_end, **extra_filters):
    """Query PersonnelTask bảo trì trong phạm vi HĐ hiện hành."""
    from .models import PersonnelTask
    qs = PersonnelTask.objects.filter(
        building=building,
        system_type=system_type,
        work_type='maintenance',
        **extra_filters,
    )
    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)
    if contract_start:
        qs = qs.filter(execution_date__date__gte=contract_start)
    if contract_end:
        qs = qs.filter(execution_date__date__lte=contract_end)
    return qs


def _batch_lookup_tasks_in_contract_qs(building, system_type, contract_start, contract_end, **extra_filters):
    """Tasks tra cứu ngày/trạng thái đợt — khớp tab Đợt bảo trì (gồm completed, không chỉ active)."""
    return _maintenance_tasks_in_contract_qs(
        building, system_type, contract_start, contract_end, **extra_filters
    ).exclude(status__in=['cancelled', 'deleted', 'inactive'])


def _lookup_maintenance_task_by_dot(
    building, system_type, so_thu_tu_dot, contract_start=None, contract_end=None, schedule=None,
):
    """Tra task theo đợt — ưu tiên trong HĐ, cho phép TH sớm trước ngày bắt đầu HĐ."""
    from .models import PersonnelTask
    task = _batch_lookup_tasks_in_contract_qs(
        building,
        system_type,
        contract_start,
        contract_end,
        so_thu_tu_dot=so_thu_tu_dot,
    ).order_by('-execution_date').first()
    if task:
        return task

    candidates = list(
        PersonnelTask.objects.filter(
            building=building,
            system_type=system_type,
            work_type='maintenance',
            so_thu_tu_dot=so_thu_tu_dot,
        ).exclude(status__in=['cancelled', 'deleted', 'inactive']).order_by('-execution_date')
    )
    if not candidates:
        return None

    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)

    if schedule:
        for t in candidates:
            exec_d = _to_date(t.execution_date)
            if not exec_d:
                continue
            if contract_end and exec_d > contract_end:
                continue
            if contract_start and exec_d >= contract_start:
                return t
            if contract_start and exec_d < contract_start:
                if not _task_in_other_schedule_period(building, system_type, t, schedule):
                    return t
        return None

    return candidates[0]


def _merge_contract_batch_tasks(
    building, system_type, contract_start, contract_end, plan_item_by_dot=None, schedule=None, max_dots=None,
):
    """Gộp task trong HĐ với task theo đợt (kể cả TH sớm trước ngày bắt đầu HĐ)."""
    contract_tasks = list(
        _batch_lookup_tasks_in_contract_qs(
            building, system_type, contract_start, contract_end
        ).order_by('execution_date')
    )
    dot_lookup = _build_task_dot_lookup(contract_tasks)

    dots_to_check = set()
    if plan_item_by_dot:
        for dot in plan_item_by_dot:
            try:
                dots_to_check.add(int(dot))
            except (TypeError, ValueError):
                pass
    if max_dots:
        dots_to_check.update(range(1, int(max_dots) + 1))

    for dot_num in sorted(dots_to_check):
        if _task_for_dot(dot_lookup, dot_num):
            continue
        fallback = _lookup_maintenance_task_by_dot(
            building,
            system_type,
            dot_num,
            contract_start,
            contract_end,
            schedule=schedule,
        )
        if fallback:
            contract_tasks.append(fallback)
            norm = _normalize_dot_key(dot_num)
            if norm is not None:
                dot_lookup[norm] = fallback

    contract_tasks.sort(key=lambda t: _to_date(t.execution_date) or date.min)
    return contract_tasks, dot_lookup


def _plan_item_in_contract_period(plan_item, contract_start, contract_end, allow_early_done=True):
    """Plan item thuộc HĐ hiện hành; cho phép đợt TH sớm (done/in_progress trước ngày bắt đầu HĐ)."""
    if not plan_item or not plan_item.so_thu_tu_dot or plan_item.so_thu_tu_dot <= 0:
        return False
    if not plan_item.ngay_du_kien:
        return True
    ngay = _to_date(plan_item.ngay_du_kien)
    contract_start = _to_date(contract_start)
    contract_end = _to_date(contract_end)
    if contract_start and ngay < contract_start:
        if allow_early_done and getattr(plan_item, 'trang_thai', None) in ('done', 'in_progress'):
            return True
        return False
    if contract_end and ngay > contract_end:
        return False
    return True


def _cache_ttl_from_request(request, default):
    """
    ?cache_ttl=N: N giây; ?cache_ttl=0 = bỏ qua cache (nút Làm mới).
    Không truyền / giá trị lỗi → default. (Trước đây `int(x or 0) or default` biến 0 thành default.)
    """
    raw = request.query_params.get('cache_ttl')
    if raw is None or str(raw).strip() == '':
        return default
    try:
        return max(0, int(raw))
    except (TypeError, ValueError):
        return default


def _get_from_schedules_cache_version():
    from app.services.list_cache import from_schedules_cache_version

    return from_schedules_cache_version()


def _bump_from_schedules_cache_version():
    """Xóa cache đợt bảo trì sau khi Task/PlanItem thay đổi."""
    from app.services.list_cache import bump_from_schedules_cache_version

    bump_from_schedules_cache_version()


from .models import (
    User, Organization, Building, BuildingSystemType, SystemType, Equipment,
    MaintenanceSchedule, MaintenanceLog, Incident, IncidentAssignment, IncidentEquipment,
    Project, ProjectPhase, ProjectItem, ProjectAssignment, ProjectTask, ProjectTaskAssignment, ProjectAcceptance,
    ProjectTaskDocument, ProjectFile, ProjectScheduleDependency, ProjectScheduleLog, ProjectBaseline,
    UserProjectPin, UserBuildingAssignment, IncidentTransfer, PersonnelTask, WorkLog,
    MaintenanceCycle, MaintenancePlan, MaintenancePlanItem, MaintenanceHistory, MaintenanceReport, Repair, Role,
    ConstructionWork, ConstructionWorkAssignment, ConstructionWorkFile, WarrantyProject,
    Backup, LoginHistory, SystemLog, Department, ActivityLog
)
from .serializers import (
    UserSerializer, RoleSerializer, DepartmentSerializer, OrganizationSerializer, BuildingSerializer, SystemTypeSerializer,
    EquipmentSerializer, MaintenanceScheduleSerializer, MaintenanceLogSerializer,
    IncidentSerializer, IncidentListSerializer, ProjectSerializer, ProjectPhaseSerializer, ProjectItemSerializer,
    ProjectAssignmentSerializer, ProjectTaskSerializer, ProjectTaskAssignmentSerializer, ProjectAcceptanceSerializer,
    ProjectTaskDocumentSerializer, ProjectFileSerializer, ProjectListSerializer,
    DailyStaffingBulkSerializer,
    ProjectScheduleDependencySerializer, ProjectScheduleLogSerializer,
    UserBuildingAssignmentSerializer, IncidentAssignmentSerializer,
    PersonnelTaskSerializer, PersonnelTaskListSerializer, WorkLogSerializer, MaintenanceCycleSerializer,
    MaintenancePlanSerializer, MaintenancePlanItemSerializer, MaintenanceHistorySerializer, MaintenanceReportSerializer,
    RepairSerializer, RepairListSerializer,
    ConstructionWorkSerializer, ConstructionWorkListSerializer, ConstructionWorkFileSerializer, WarrantyProjectSerializer,
    BackupSerializer, LoginHistorySerializer, SystemLogSerializer
)
from .mixins.project_access import (
    ProjectRelatedAccessMixin,
    ProjectViewSetAccessMixin,
    project_edit_required,
)
from .permissions import IsAdminUser, IsAdminOrManagerOrHREmployees, IsAdminOrRolesReadForHR, user_can_manage_hr_employees, user_has_module_action, ModuleWritePermission, CanViewSystemLog

# Kế hoạch bảo trì được ghi từ trang Kế hoạch, Biên bản và Điều phối bảo trì
MAINTENANCE_PLAN_WRITE_MODULES = ('maintenance_plans', 'maintenance_reports', 'assignments_maintenance')
from .overtime_utils import request_updates_overtime_fields, assert_can_manage_overtime
from .constants import UserRole, Status, IncidentStatus, RepairStatus, WarrantyStatus
from .services import UserService


class RoleViewSet(viewsets.ModelViewSet):
    queryset = Role.objects.all()
    serializer_class = RoleSerializer
    permission_classes = [IsAdminOrRolesReadForHR]
    filterset_fields = ['code', 'status']
    search_fields = ['code', 'name', 'description']

    def get_queryset(self):
        return Role.objects.all().order_by('code')

    def get_object(self):
        """Cho phép lookup theo PK số hoặc theo mã code (vd: /roles/sale/)."""
        queryset = self.filter_queryset(self.get_queryset())
        lookup_url_kwarg = self.lookup_url_kwarg or self.lookup_field
        lookup_value = self.kwargs[lookup_url_kwarg]

        obj = None
        if str(lookup_value).isdigit():
            obj = queryset.filter(pk=lookup_value).first()
        if obj is None:
            obj = queryset.filter(code=lookup_value).first()
        if obj is None:
            from rest_framework.exceptions import NotFound
            raise NotFound('Không tìm thấy vai trò.')

        self.check_object_permissions(self.request, obj)
        return obj

    def create(self, request, *args, **kwargs):
        """Nếu code đã tồn tại → cập nhật thay vì báo trùng (upsert system roles)."""
        code = (request.data.get('code') or '').strip()
        if code:
            existing = Role.objects.filter(code=code).first()
            if existing:
                serializer = self.get_serializer(existing, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                self.perform_update(serializer)
                return Response(serializer.data)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        role = serializer.save()
        try:
            from app.services.role_permissions import sync_users_permissions_for_role
            sync_users_permissions_for_role(role)
        except Exception as exc:
            logger.warning('[RoleViewSet] sync permissions after create failed: %s', exc)

    def perform_update(self, serializer):
        role = serializer.save()
        try:
            from app.services.role_permissions import sync_users_permissions_for_role
            synced = sync_users_permissions_for_role(role)
            logger.info(
                '[RoleViewSet] synced permissions for role=%s to %s user(s)',
                role.code,
                synced,
            )
        except Exception as exc:
            logger.warning('[RoleViewSet] sync permissions after update failed: %s', exc)


class DepartmentViewSet(viewsets.ModelViewSet):
    """
    Quản lý phòng ban.
    - Admin / Manager / HR (hr_employees): CRUD.
    - Các vai trò khác: chỉ đọc (GET) để populate dropdown khi tạo nhân viên.
    """
    queryset = Department.objects.all()
    serializer_class = DepartmentSerializer
    permission_classes = [IsAdminOrManagerOrHREmployees]
    filterset_fields = ['status']
    search_fields = ['name', 'description']
    pagination_class = None
    module_action_map = {
        'create': 'create',
        'update': 'edit',
        'partial_update': 'edit',
        'destroy': 'delete',
    }

    def get_queryset(self):
        qs = Department.objects.all().order_by('name')
        status = self.request.query_params.get('status')
        if status:
            qs = qs.filter(status=status)
        return qs


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.all()
    serializer_class = UserSerializer
    # Admin/Manager hoặc role có hr_employees / users_admin — HR quản lý NV
    permission_classes = [IsAdminOrManagerOrHREmployees]
    filterset_fields = ['role', 'status', 'department', 'is_terminated', 'contract_type']
    search_fields = ['username', 'full_name', 'email', 'employee_code']
    pagination_class = None  # Disable pagination for user list (usually small dataset)
    module_action_map = {
        'terminate': 'edit',
        'reinstate': 'edit',
        'telegram': 'edit',
        'create': 'create',
        'update': 'edit',
        'partial_update': 'edit',
        'destroy': 'delete',
    }

    def get_queryset(self):
        """
        Filter queryset based on user role
        Uses UserService to centralize business logic
        """
        return UserService.get_queryset_for_user(self.request.user).select_related(
            'staff_profile', 'login_account',
        )

    def _find_hr_employee(self, user):
        """Hồ sơ Nhân viên (technician có Mã NV) của người dùng: chính nó hoặc User.staff_profile."""
        from .constants import UserRole

        if (
            getattr(user, 'role', None) == UserRole.TECHNICIAN
            and getattr(user, 'employee_code', None)
        ):
            return user
        return user.staff_profile if user.staff_profile_id else None

    @action(detail=False, methods=['get'])
    def me(self, request):
        """Get current user info - tất cả user đều có quyền"""
        serializer = self.get_serializer(request.user)
        data = serializer.data
        from app.services.password_reset import must_change
        data['must_change_password'] = must_change(request.user)
        # Email + Mã NV lấy từ hồ sơ NV đã liên kết
        hr = self._find_hr_employee(request.user)
        if hr is not None and hr.id != request.user.id:
            if hr.email:
                data['email'] = hr.email
            if hr.employee_code:
                data['employee_code'] = hr.employee_code
        return Response(data)

    @action(detail=True, methods=['get', 'post'], url_path='telegram')
    def telegram(self, request, pk=None):
        """Liên kết bot và gửi tin thử cho một nhân viên."""
        from app.services.telegram_service import (
            can_manage_link, link_status, prepare_link, send_test, unlink_user,
        )

        user = self.get_object()
        allowed = can_manage_link(request.user, user)
        if request.method.lower() == 'get':
            return Response(link_status(user, show_link=allowed))
        if not allowed:
            return Response(
                {'detail': 'Chỉ quản trị viên được liên kết Telegram cho tài khoản đăng nhập và hồ sơ của tài khoản quản lý.'},
                status=http_status.HTTP_403_FORBIDDEN,
            )
        action_name = (request.data.get('action') or 'link').strip()
        try:
            if action_name == 'test':
                return Response(send_test(user))
            if action_name == 'link':
                return Response(prepare_link(user))
            if action_name == 'unlink':
                return Response(unlink_user(user))
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        return Response({'detail': 'action phải là link, test hoặc unlink'}, status=http_status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['get', 'post'], url_path='zalo')
    def zalo(self, request, pk=None):
        """Liên kết bot Zalo (mã 6 số), gửi thử, gỡ, chọn kênh chính. Cùng luật quyền với Telegram."""
        from app.services import zalo_link
        from app.services.telegram_service import can_manage_link

        user = self.get_object()
        allowed = can_manage_link(request.user, user)
        if request.method.lower() == 'get':
            return Response(zalo_link.link_status(user, can_manage=allowed))
        if not allowed:
            return Response(
                {'detail': 'Chỉ quản trị viên được liên kết Zalo cho tài khoản đăng nhập và hồ sơ của tài khoản quản lý.'},
                status=http_status.HTTP_403_FORBIDDEN,
            )
        action_name = (request.data.get('action') or 'link').strip()
        try:
            if action_name == 'link':
                return Response(zalo_link.prepare_link(user))
            if action_name == 'test':
                return Response(zalo_link.send_test(user))
            if action_name == 'unlink':
                return Response(zalo_link.unlink(user))
            if action_name == 'prefer':
                return Response(zalo_link.set_prefer(user, bool(request.data.get('prefer'))))
        except RuntimeError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        return Response({'detail': 'action phải là link, test, unlink hoặc prefer'},
                        status=http_status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['post'], url_path='me/change-password', permission_classes=[IsAuthenticated])
    def change_password(self, request):
        """Cho phép user đang đăng nhập tự đổi mật khẩu."""
        current_password = (request.data.get('current_password') or '').strip()
        new_password = (request.data.get('new_password') or '').strip()
        confirm_password = (request.data.get('confirm_password') or '').strip()

        if not current_password or not new_password:
            return Response(
                {'detail': 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        if new_password != confirm_password:
            return Response(
                {'detail': 'Mật khẩu xác nhận không khớp.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError
        from app.services.password_reset import strength_message
        weak = strength_message(new_password)
        if weak:
            return Response({'detail': weak}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            validate_password(new_password, request.user)
        except DjangoValidationError as exc:
            return Response(
                {'detail': ' '.join(exc.messages)},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        if current_password == new_password:
            return Response(
                {'detail': 'Mật khẩu mới phải khác mật khẩu hiện tại.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        user = request.user
        if not user.check_password(current_password):
            return Response(
                {'detail': 'Mật khẩu hiện tại không đúng.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(new_password)
        user.save(update_fields=['password'])

        # Mật khẩu đổi → mọi token cũ (kể cả thiết bị khác) hết hiệu lực (CHECK_REVOKE_TOKEN).
        # Cấp token mới cho thiết bị này, giữ kiểu phiên (Duy trì đăng nhập) nhưng tính lại từ bây giờ.
        from app.services.auth_sessions import CLAIM_REMEMBER, issue_tokens
        from app.services.password_reset import after_password_changed
        after_password_changed(user)
        token = getattr(request, 'auth', None)
        remember = bool(token.get(CLAIM_REMEMBER)) if token is not None else False
        tokens = issue_tokens(user, remember=remember)
        try:
            from app.models import ActivityLog
            ActivityLog.log(
                action='password_reset', module='auth',
                object_name=user.full_name or user.username, object_id=user.pk,
                description='Tự đổi mật khẩu', user=user,
            )
        except Exception:
            logger.warning('ActivityLog change-password lỗi (bỏ qua)', exc_info=True)
        return Response(
            {'detail': 'Đổi mật khẩu thành công.', **tokens, 'remember': remember,
             'user': self.get_serializer(user).data},
            status=http_status.HTTP_200_OK,
        )

    def create(self, request, *args, **kwargs):
        try:
            return super().create(request, *args, **kwargs)
        except drf_serializers.ValidationError:
            raise
        except Exception as exc:
            logger.exception('[USER CREATE] failed: %s', exc)
            err = str(exc).lower()
            if 'unknown column' in err or 'does not exist' in err:
                return Response(
                    {'detail': 'Database chưa cập nhật. Chạy: python3 manage.py migrate app --noinput'},
                    status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
                )
            return Response(
                {'detail': 'Không thể tạo người dùng. Xem log máy chủ để biết chi tiết.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    def destroy(self, request, *args, **kwargs):
        """
        Override destroy để xử lý foreign key constraints
        """
        from .serializers import active_admins_besides

        instance = self.get_object()
        user_id = instance.id
        if instance.role != 'technician' and getattr(request.user, 'role', None) != 'admin':
            return Response(
                {'detail': 'Chỉ quản trị viên được xóa tài khoản đăng nhập.'},
                status=http_status.HTTP_403_FORBIDDEN,
            )
        if instance.id == request.user.id:
            return Response(
                {'detail': 'Bạn không thể xóa chính mình'},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        if instance.role == 'admin' and instance.status == 'active' and not active_admins_besides(instance).exists():
            return Response(
                {'detail': 'Cần giữ ít nhất một quản trị viên đang hoạt động.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        try:
            logger.info(f"[USER DELETE] Attempting to delete user {user_id} by user {request.user.id}")

            # Kiểm tra có IncidentTransfer với RESTRICT constraint không
            from .models import IncidentTransfer
            transfers_to = IncidentTransfer.objects.filter(to_user=instance).count()
            if transfers_to > 0:
                logger.warning(f"[USER DELETE] Cannot delete user {user_id}: {transfers_to} incident transfers found")
                return Response(
                    {'detail': f'Không thể xóa user này vì có {transfers_to} sự cố đã được chuyển giao đến user này. Vui lòng chuyển giao lại các sự cố trước khi xóa.'},
                    status=http_status.HTTP_400_BAD_REQUEST
                )

            # Chặn xóa cứng nếu còn liên kết phân công — tránh mất tên lịch sử (CASCADE / orphan JSON)
            from app.services.terminate_assignment_cutover import count_assignment_links
            links = count_assignment_links(instance)
            total_links = sum(links.values())
            if total_links > 0:
                logger.warning(f"[USER DELETE] Cannot delete user {user_id}: assignment links {links}")
                return Response(
                    {
                        'detail': (
                            'Không thể xóa nhân viên vì còn dữ liệu phân công liên kết '
                            '(dự án, điều phối, sự cố, hạng mục nhỏ, lịch ngày công). '
                            'Hãy dùng "Xác nhận nghỉ việc" để giữ lịch sử; chỉ xóa khi đã gỡ hết phân công.'
                        ),
                        'assignment_links': links,
                    },
                    status=http_status.HTTP_400_BAD_REQUEST,
                )

            # Thử xóa user
            logger.info(f"[USER DELETE] Deleting user {user_id}")
            
            # Sử dụng transaction để đảm bảo atomicity
            from django.db import transaction
            with transaction.atomic():
                instance.delete()
            
            logger.info(f"[USER DELETE] Successfully deleted user {user_id}")
            
            return Response(status=http_status.HTTP_204_NO_CONTENT)
            
        except Exception as e:
            import traceback
            error_trace = traceback.format_exc()
            logger.error(f"[USER DELETE] Error deleting user: {str(e)}\n{error_trace}")
            
            # Kiểm tra các loại lỗi cụ thể
            error_msg = str(e)
            
            # Lỗi missing column (migration chưa được apply)
            if 'unknown column' in error_msg.lower() or 'does not exist' in error_msg.lower():
                return Response(
                    {'detail': 'Database schema chưa được cập nhật. Vui lòng chạy migrations: python manage.py migrate'},
                    status=http_status.HTTP_500_INTERNAL_SERVER_ERROR
                )
            
            # Lỗi foreign key constraint
            if 'foreign key constraint' in error_msg.lower() or 'restrict' in error_msg.lower():
                return Response(
                    {'detail': 'Không thể xóa user này vì có dữ liệu liên quan. Vui lòng xóa hoặc chuyển giao các dữ liệu liên quan trước.'},
                    status=http_status.HTTP_400_BAD_REQUEST
                )
            
            # Lỗi khác
            return Response(
                {'detail': 'Lỗi khi xóa người dùng. Xem log máy chủ để biết chi tiết.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR
            )


    @action(detail=True, methods=['post'], url_path='terminate')
    def terminate(self, request, pk=None):
        """
        POST /api/users/{id}/terminate/
        Body: { "termination_date": "YYYY-MM-DD", "reason": "..." }
        Xác nhận nghỉ việc: đặt is_terminated=True và khóa tài khoản.
        """
        if not user_can_manage_hr_employees(request.user, write=True):
            return Response({'detail': 'Không có quyền thực hiện.'}, status=http_status.HTTP_403_FORBIDDEN)
        user = self.get_object()
        if user.role != 'technician' and getattr(request.user, 'role', None) != 'admin':
            return Response({'detail': 'Chỉ quản trị viên được thao tác trên tài khoản đăng nhập.'}, status=http_status.HTTP_403_FORBIDDEN)
        if user.pk == request.user.pk:
            return Response({'detail': 'Không thể tự xác nhận nghỉ việc.'}, status=http_status.HTTP_400_BAD_REQUEST)
        if user.is_terminated:
            return Response({'detail': 'Nhân viên này đã nghỉ việc trước đó.'}, status=http_status.HTTP_400_BAD_REQUEST)

        termination_date_str = request.data.get('termination_date')
        reason = request.data.get('reason', '')
        if not termination_date_str:
            return Response({'detail': 'Vui lòng cung cấp ngày nghỉ việc.'}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            from datetime import date as _date
            t_date = _date.fromisoformat(termination_date_str)
        except ValueError:
            return Response({'detail': 'Ngày không hợp lệ. Định dạng: YYYY-MM-DD.'}, status=http_status.HTTP_400_BAD_REQUEST)

        from django.db import transaction as _tx
        from django.db.models import Q as _Q
        from app.models import Timesheet as _Timesheet
        from app.services.terminate_assignment_cutover import apply_termination_assignment_cutover
        with _tx.atomic():
            user.is_terminated = True
            user.termination_date = t_date
            user.termination_reason = reason
            user.status = 'inactive'
            user.save(update_fields=['is_terminated', 'termination_date', 'termination_reason', 'status', 'updated_at'])

            # Tháng nghỉ: xóa ô chấm công từ ngày nghỉ trở đi
            _Timesheet.objects.filter(
                employee=user,
                year=t_date.year,
                month=t_date.month,
                day__gte=t_date.day,
            ).delete()
            # Tháng sau trở đi: xóa toàn bộ ô chấm công của nhân viên nghỉ việc
            _Timesheet.objects.filter(employee=user).filter(
                _Q(year__gt=t_date.year) | _Q(year=t_date.year, month__gt=t_date.month)
            ).delete()

            # Cắt phân công từ ngày nghỉ trở đi; giữ nguyên dữ liệu lịch sử trước đó
            cutover = apply_termination_assignment_cutover(user, t_date)
            logger.info('[HR] User #%s assignment cutover: %s', user.pk, cutover)

        logger.info('[HR] User #%s terminated by #%s on %s', user.pk, request.user.pk, t_date)
        return Response(self.get_serializer(user).data, status=http_status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='reinstate')
    def reinstate(self, request, pk=None):
        """POST /api/users/{id}/reinstate/ — Khôi phục nhân viên đã nghỉ việc."""
        if not user_can_manage_hr_employees(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)
        user = self.get_object()
        if user.role != 'technician' and getattr(request.user, 'role', None) != 'admin':
            return Response({'detail': 'Chỉ quản trị viên được thao tác trên tài khoản đăng nhập.'}, status=http_status.HTTP_403_FORBIDDEN)
        if not user.is_terminated:
            return Response({'detail': 'Nhân viên này chưa nghỉ việc.'}, status=http_status.HTTP_400_BAD_REQUEST)

        from django.db import transaction as _tx
        with _tx.atomic():
            user.is_terminated = False
            user.termination_date = None
            user.termination_reason = None
            user.status = 'active'
            user.save(update_fields=['is_terminated', 'termination_date', 'termination_reason', 'status', 'updated_at'])

        return Response(self.get_serializer(user).data, status=http_status.HTTP_200_OK)


class OrganizationViewSet(viewsets.ModelViewSet):
    queryset = Organization.objects.all()
    serializer_class = OrganizationSerializer
    # Chuỗi / tổ chức là gốc cây Công trình bảo trì → ghi theo quyền module buildings
    permission_classes = [ModuleWritePermission]
    write_modules = ('buildings',)
    filterset_fields = ['status']
    search_fields = ['name', 'code']
    pagination_class = None  # Disable pagination for small datasets


def _building_subtree_ids(building):
    """id của nút + mọi nút con (Danh mục → Khu vực → Công trình), không giới hạn độ sâu."""
    ids = [building.id]
    frontier = [building.id]
    while frontier:
        frontier = list(Building.objects.filter(parent_id__in=frontier).values_list('id', flat=True))
        ids.extend(frontier)
    return ids


def _building_delete_blockers(building):
    """Dữ liệu nghiệp vụ sẽ mất theo CASCADE nếu xóa nút này — rỗng = an toàn để xóa."""
    ids = _building_subtree_ids(building)
    checks = [
        ('hợp đồng bảo trì', MaintenanceSchedule.objects.filter(building_id__in=ids)),
        ('công việc / lịch sử bảo trì', PersonnelTask.objects.filter(building_id__in=ids)),
        ('sự cố', Incident.objects.filter(building_id__in=ids)),
        ('thiết bị', Equipment.objects.filter(building_id__in=ids)),
    ]
    try:  # phiếu Sửa chữa / Hạng mục nhỏ gắn công trình (services/customer_sites.py) — xóa sẽ mất liên kết
        from .models import WorkSite

        checks.append(('phiếu sửa chữa / hạng mục nhỏ', WorkSite.objects.filter(building_id__in=ids)))
        checks.append(('dự án', Project.objects.filter(building_id__in=ids)))
    except Exception:  # noqa: BLE001
        pass
    blockers = []
    for label, qs in checks:
        count = qs.count()
        if count:
            blockers.append(f'{count} {label}')
    return blockers


class BuildingViewSet(viewsets.ModelViewSet):
    queryset = Building.objects.select_related('organization', 'parent').prefetch_related(
        'children',
        Prefetch(
            'building_system_types',
            queryset=BuildingSystemType.objects.filter(is_active=True).select_related('system_type'),
        ),
    )
    serializer_class = BuildingSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('buildings', 'maintenance_plans')
    filterset_fields = ['organization', 'parent', 'building_type', 'status', 'region']
    search_fields = ['name', 'code', 'address']
    pagination_class = LargeResultsPagination
    # Gộp = chuyển dữ liệu rồi XÓA công trình nguồn → cần quyền Xóa (services/building_merge.py)
    module_action_map = {'merge_into': 'delete'}

    @action(detail=False, methods=['get'])
    def unplaced(self, request):
        """Công trình chưa xếp Danh mục / Khu vực (chủ yếu Sự cố tự tạo, mã SITE-…) + gợi ý gộp."""
        from .services.building_merge import unplaced

        return Response({'results': unplaced()})

    @action(detail=True, methods=['post'], url_path='merge-into')
    def merge_into(self, request, pk=None):
        """{target_id} — chuyển sự cố, phiếu bảo trì, thiết bị… sang công trình đích rồi xóa công trình này."""
        from .services.building_merge import MergeError, merge_building

        source = self.get_object()
        target = Building.objects.filter(pk=request.data.get('target_id')).first()
        if target is None:
            return Response({'detail': 'Chọn công trình để gộp vào.'}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            result = merge_building(source, target)
        except MergeError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        return Response({**result, 'target': {'id': target.id, 'name': target.name}})

    def get_queryset(self):
        queryset = super().get_queryset()
        tree = self.request.query_params.get('tree', 'false')
        if tree == 'true':
            return queryset.filter(parent__isnull=True).exclude(building_type='site')
        params = self.request.query_params
        # Công trình khách hàng (không bảo trì, services/customer_sites.py) không nằm trong danh sách / cây của
        # Công trình bảo trì; xem / sửa / xóa từng công trình vẫn được (trang Khách hàng)
        if self.action == 'list' and not params.get('building_type') and params.get('include_sites') != '1':
            queryset = queryset.exclude(building_type='site')
        return queryset

    def destroy(self, request, *args, **kwargs):
        """
        Xóa Danh mục / Khu vực / Công trình.
        FK tới Building đều CASCADE → xóa nút cha sẽ xóa sạch hợp đồng, lịch sử, sự cố bên dưới.
        Chỉ cho xóa khi cả cây con KHÔNG còn dữ liệu nghiệp vụ; còn dữ liệu → 409 + gợi ý chuyển «Ngừng».
        """
        building = self.get_object()
        blockers = _building_delete_blockers(building)
        if blockers:
            return Response(
                {
                    'detail': (
                        f'Không thể xóa «{building.name}»: còn {", ".join(blockers)}. '
                        'Hãy chuyển trạng thái sang «Ngừng» để giữ lịch sử.'
                    ),
                    'code': 'building_has_data',
                },
                status=http_status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)

    def list(self, request, *args, **kwargs):
        if request.query_params.get('tree', 'false') != 'true':
            return super().list(request, *args, **kwargs)

        from .models import BuildingSystemType as _BST  # noqa: F811 — local alias tránh shadow import module
        all_buildings = list(
            Building.objects.exclude(building_type='site').select_related('organization', 'parent').prefetch_related(
                Prefetch(
                    'building_system_types',
                    queryset=_BST.objects.filter(is_active=True).select_related('system_type'),
                ),
            )
        )
        children_map = {}
        for building in all_buildings:
            children_map.setdefault(building.parent_id, []).append(building)
        for siblings in children_map.values():
            siblings.sort(key=lambda b: b.id)

        roots = children_map.get(None, [])
        context = {
            **self.get_serializer_context(),
            'children_map': children_map,
            'tree_mode': True,
        }
        try:  # khách hàng của mọi công trình — một truy vấn cho cả cây (bảng chưa migrate → bỏ qua)
            from .services.customer_links import customers_for
            context['customer_map_building'] = customers_for('building', [b.pk for b in all_buildings])
        except Exception:
            pass
        serializer = self.get_serializer(roots, many=True, context=context)
        return Response(serializer.data)

    @action(detail=False, methods=['get'], url_path='kpi-summary')
    def kpi_summary(self, request):
        """
        KPI nhẹ Tổng quan Công trình bảo trì — chỉ COUNT, không serialize tree/list.
        Công trình chỉ tính khi nằm dưới Danh mục → Khu vực.
        Thêm expired_hd_count: HĐ hết hạn trong năm hiện tại (trừ đã gia hạn / Ngừng).
        """
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_BUILDINGS_KPI_TTL', '60')))
        today = date.today()
        # Key theo ngày vì expired_hd_count phụ thuộc ngày hiện tại
        cache_key = f'mo:buildings_kpi_summary:v3:{today.isoformat()}'
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        from app.services.building_catalog import catalog_building_status_counts

        type_rows = (
            Building.objects.values('building_type')
            .annotate(count=Count('id'))
        )
        type_counts = {row['building_type']: row['count'] for row in type_rows}

        catalog_rows = list(
            Building.objects.values('id', 'parent_id', 'building_type', 'status')
        )
        by_status = catalog_building_status_counts(catalog_rows)

        total_buildings = sum(by_status.values())
        active_buildings = by_status.get('active', 0)
        inactive_buildings = total_buildings - active_buildings
        expired_hd_count = _count_expired_hd_current_year(today)

        payload = {
            'total_categories': type_counts.get('category', 0),
            'total_zones': type_counts.get('zone', 0),
            'total_buildings': total_buildings,
            'active_buildings': active_buildings,
            'inactive_buildings': inactive_buildings,
            'expired_hd_count': expired_hd_count,
            'by_status': by_status,
        }
        if cache_ttl > 0:
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)

    @action(detail=True, methods=['get'])
    def dashboard(self, request, pk=None):
        """Building dashboard with system overview - only show selected systems"""
        building = self.get_object()
        
        # Only get systems that are selected for this building
        from .models import BuildingSystemType
        building_system_types = BuildingSystemType.objects.filter(
            building=building,
            is_active=True
        ).select_related('system_type')
        
        # Get system IDs
        system_ids = [bst.system_type_id for bst in building_system_types]
        systems = SystemType.objects.filter(id__in=system_ids) if system_ids else SystemType.objects.none()
        
        systems_data = []
        total_equipment = 0
        total_warning = 0
        total_error = 0
        today = date.today()

        for system in systems:
            equipment = Equipment.objects.filter(building=building, system_type=system)
            # Tính tổng từ số lượng (quantity) của thiết bị, không phải đếm số bản ghi
            total_eq = equipment.aggregate(total=Sum('quantity'))['total'] or 0
            active_eq = equipment.filter(status='active').aggregate(total=Sum('quantity'))['total'] or 0
            error_eq = equipment.filter(status='error').aggregate(total=Sum('quantity'))['total'] or 0
            total_equipment += total_eq

            operating_year = request.query_params.get('operating_year')
            maintenance = _get_current_maintenance_schedule(building, system, operating_year)

            # Mặc định trạng thái
            maintenance_status = 'ok'
            status_color = 'green'
            days_until = None

            # Tính toán last_maintenance_date và next_maintenance_date từ MaintenancePlanItem
            # Giữ đồng nhất với logic trong action system_details (Dashboard Chi tiết hệ thống)
            last_maintenance_date = None
            next_maintenance_date = None
            plan = None
            contract_start = None
            contract_end = None
            contract_batches_completed = False

            if maintenance:
                # Lấy MaintenancePlan để lấy các MaintenancePlanItem
                plan = MaintenancePlan.objects.filter(schedule=maintenance).first()
                if plan:
                    _sync_plan_contract_dates(plan, maintenance)
                contract_start, contract_end = _resolve_contract_dates(maintenance, plan)

                if plan:
                    # Lấy tất cả MaintenancePlanItem cho plan này, sắp xếp theo so_thu_tu_dot
                    plan_items = MaintenancePlanItem.objects.filter(
                        plan=plan
                    ).order_by('so_thu_tu_dot')

                    today_local = date.today()

                    # Đồng bộ trạng thái từ PersonnelTask trước khi sử dụng (real-time)
                    for plan_item in plan_items:
                        try:
                            dot = int(plan_item.so_thu_tu_dot)
                        except (TypeError, ValueError):
                            continue
                        if dot <= 0:
                            continue
                        # Tìm PersonnelTask tương ứng (ưu tiên HĐ, cho phép TH sớm)
                        matching_task = _lookup_maintenance_task_by_dot(
                            maintenance.building,
                            maintenance.system_type,
                            plan_item.so_thu_tu_dot,
                            contract_start,
                            contract_end,
                            schedule=maintenance,
                        )

                        # Nếu không tìm thấy với so_thu_tu_dot, thử tìm theo ngày dự kiến gần nhất
                        # (chỉ trong phạm vi HĐ hiện hành — tránh kéo task HĐ cũ sau gia hạn)
                        if not matching_task and plan_item.ngay_du_kien:
                            item_ngay = _to_date(plan_item.ngay_du_kien)
                            if item_ngay and _plan_item_in_contract_period(
                                plan_item, contract_start, contract_end, allow_early_done=False
                            ):
                                contract_tasks = _batch_lookup_tasks_in_contract_qs(
                                    maintenance.building,
                                    maintenance.system_type,
                                    contract_start,
                                    contract_end,
                                ).order_by('execution_date')

                                closest_task = None
                                min_days_diff = float('inf')
                                for task in contract_tasks:
                                    exec_date = _to_date(task.execution_date)
                                    if not exec_date:
                                        continue
                                    days_diff = abs((exec_date - item_ngay).days)
                                    if days_diff <= 30 and days_diff < min_days_diff:
                                        closest_task = task
                                        min_days_diff = days_diff

                                if closest_task:
                                    matching_task = closest_task

                        if matching_task:
                            # Cập nhật trạng thái từ PersonnelTask (chỉ trong memory, không save)
                            task_status_str = str(matching_task.status).lower().strip() if matching_task.status else ''
                            if task_status_str in ['completed', 'done']:
                                plan_item.trang_thai = 'done'
                            elif task_status_str == 'in_progress':
                                plan_item.trang_thai = 'in_progress'
                            elif matching_task.end_date and _to_date(matching_task.end_date) and _to_date(matching_task.end_date) <= today_local:
                                plan_item.trang_thai = 'done'
                            else:
                                exec_d = _to_date(matching_task.execution_date)
                                if exec_d and exec_d <= today_local:
                                    plan_item.trang_thai = 'in_progress'
                            exec_d = _to_date(matching_task.execution_date)
                            if exec_d and _candidate_batch_start_in_contract(exec_d, contract_start, contract_end):
                                if not (
                                    contract_start
                                    and exec_d < _to_date(contract_start)
                                    and _date_in_other_schedule_period(
                                        maintenance.building, maintenance.system_type, exec_d, maintenance
                                    )
                                ):
                                    plan_item.ngay_du_kien = exec_d
                            # Nếu không match, giữ nguyên trang_thai từ database

                    contract_plan_items = [
                        item for item in plan_items
                        if _plan_item_usable_for_contract_batches(
                            item,
                            contract_start,
                            contract_end,
                            schedule=maintenance,
                            building=building,
                            system_type=system,
                        )
                    ]
                    # Tìm đợt bảo trì gần nhất (đã hoàn thành hoặc đang làm)
                    completed_or_in_progress_items = [
                        item for item in contract_plan_items
                        if item.trang_thai in ['done', 'in_progress'] and item.ngay_du_kien
                    ]

                    if completed_or_in_progress_items:
                        # Lấy đợt có ngay_du_kien gần nhất
                        sorted_by_date = sorted(
                            completed_or_in_progress_items,
                            key=lambda x: x.ngay_du_kien,
                            reverse=True
                        )
                        last_item = sorted_by_date[0]
                        last_maintenance_date = last_item.ngay_du_kien

                    plan_item_by_dot_dashboard = {}
                    for item in contract_plan_items:
                        try:
                            dot = int(item.so_thu_tu_dot)
                        except (TypeError, ValueError):
                            continue
                        if dot > 0:
                            plan_item_by_dot_dashboard[dot] = item
                    cycle_months_d = maintenance.cycle_months or 3
                    max_dots_dashboard = _count_maintenance_dots_in_contract(
                        _to_date(contract_start), _to_date(contract_end), cycle_months_d
                    )
                    contract_active_tasks, _ = _merge_contract_batch_tasks(
                        building,
                        system,
                        contract_start,
                        contract_end,
                        plan_item_by_dot_dashboard,
                        schedule=maintenance,
                        max_dots=max_dots_dashboard,
                    )
                    next_maintenance_date, contract_batches_completed = _resolve_next_maintenance_date(
                        contract_plan_items,
                        contract_start,
                        contract_end,
                        maintenance.cycle_months,
                        today=today_local,
                        contract_tasks=contract_active_tasks,
                    )
                else:
                    # Fallback: Nếu không có MaintenancePlan, dùng logic từ PersonnelTask
                    contract_batches_completed = False
                    maintenance_tasks = _batch_lookup_tasks_in_contract_qs(
                        building,
                        system,
                        contract_start,
                        contract_end,
                    ).order_by('execution_date')

                    if maintenance_tasks.exists():
                        sorted_tasks = list(maintenance_tasks)
                        completed_tasks = [t for t in sorted_tasks if _to_date(t.execution_date) and _to_date(t.execution_date) <= today]
                        pending_tasks = [t for t in sorted_tasks if _to_date(t.execution_date) and _to_date(t.execution_date) > today]

                        if completed_tasks:
                            last_task = completed_tasks[-1]
                            last_exec_d = _to_date(last_task.execution_date) or last_task.execution_date
                            last_maintenance_date = last_exec_d
                            cycle_months = maintenance.cycle_months
                            next_maintenance_date = last_exec_d + relativedelta(months=cycle_months)

                            if pending_tasks:
                                first_pending = pending_tasks[0]
                                first_exec = _to_date(first_pending.execution_date) or first_pending.execution_date
                                if first_exec and next_maintenance_date and first_exec < next_maintenance_date:
                                    next_maintenance_date = first_exec
                            completed_dots = len({
                                _normalize_dot_key(t.so_thu_tu_dot)
                                for t in completed_tasks
                                if _normalize_dot_key(t.so_thu_tu_dot) is not None
                            })
                            next_maintenance_date, contract_batches_completed = _cap_next_maintenance_by_contract(
                                next_maintenance_date,
                                contract_start,
                                contract_end,
                                cycle_months,
                                completed_dots,
                            )
                        elif pending_tasks:
                            next_maintenance_date = _to_date(pending_tasks[0].execution_date) or pending_tasks[0].execution_date
                    else:
                        # Fallback về MaintenanceSchedule
                        if maintenance.last_maintenance_date:
                            last_maintenance_date = maintenance.last_maintenance_date
                        if maintenance.next_maintenance_date:
                            next_maintenance_date = maintenance.next_maintenance_date

            # Hết hạn HĐ: ngày hiện tại > ngày hết hạn HĐ, hoặc đợt kế tiếp vượt ngày hết hạn
            plan_end_date = None
            is_expired = False
            _, contract_end_for_status = _resolve_contract_dates(maintenance, plan)
            contract_end_for_status = _to_date(contract_end_for_status)
            if plan and plan.end_date:
                plan_end_date = plan.end_date
            if contract_end_for_status and not _is_contract_active(contract_end_for_status, today):
                is_expired = True
            elif next_maintenance_date and contract_end_for_status and _to_date(next_maintenance_date) > contract_end_for_status:
                is_expired = True

            # Tính toán status dựa trên next_maintenance_date (từ MaintenancePlan)
            if is_expired:
                # Đã hết hạn hợp đồng
                maintenance_status = 'expired'
                status_color = 'red'
            elif contract_batches_completed:
                maintenance_status = 'completed'
                status_color = 'green'
            elif next_maintenance_date:
                days_until = (next_maintenance_date - today).days
                if days_until < 0:
                    maintenance_status = 'overdue'
                    status_color = 'red'
                elif days_until <= (maintenance.warning_days if maintenance else 15):
                    maintenance_status = 'warning'
                    status_color = 'yellow'

            # Nếu có thiết bị lỗi, luôn ưu tiên trạng thái lỗi
            error_eq = equipment.filter(status='error').count()
            if error_eq > 0:
                status_color = 'red'
                maintenance_status = 'error'

            # Cộng dồn cho thống kê tổng quan của Dashboard công trình
            if maintenance_status == 'warning':
                total_warning += 1
            elif maintenance_status in ['overdue', 'error', 'expired']:
                total_error += 1

            systems_data.append({
                'system_type_id': system.id,
                'system_name': system.name,
                'system_code': system.code,
                'total_equipment': total_eq,
                'active_equipment': active_eq,
                'error_equipment': error_eq,
                'maintenance_cycle_months': maintenance.cycle_months if maintenance else None,
                'last_maintenance_date': last_maintenance_date,
                'next_maintenance_date': next_maintenance_date if not is_expired else None,
                'maintenance_status': maintenance_status,
                'status_color': status_color,
                'days_until_maintenance': days_until,
            })

        overall_status = 'green'
        if total_error > 0:
            overall_status = 'red'
        elif total_warning > 0:
            overall_status = 'yellow'

        return Response({
            'building_id': building.id,
            'building_name': building.name,
            'building_code': building.code,
            'building_address': building.address,
            'systems': systems_data,
            'total_systems': len(systems_data),
            'total_equipment': total_equipment,
            'total_warning_systems': total_warning,
            'total_error_systems': total_error,
            'overall_status_color': overall_status,
        })

    @action(detail=True, methods=['get'], url_path='systems/(?P<system_type_id>[^/.]+)/details')
    def system_details(self, request, pk=None, system_type_id=None):
        """System details for a building"""
        try:
            building = self.get_object()
            try:
                system_type = SystemType.objects.get(id=system_type_id)
            except SystemType.DoesNotExist:
                return Response({'detail': 'System type not found'}, status=http_status.HTTP_404_NOT_FOUND)

            equipment = Equipment.objects.filter(building=building, system_type=system_type)
            operating_year = request.query_params.get('operating_year')
            schedule_id_param = request.query_params.get('schedule_id')
            maintenance = None
            if schedule_id_param:
                try:
                    sid = int(schedule_id_param)
                    maintenance = MaintenanceSchedule.objects.filter(
                        id=sid,
                        building=building,
                        system_type=system_type,
                        status='active',
                    ).first()
                except (TypeError, ValueError):
                    maintenance = None
            if not maintenance:
                maintenance = _get_current_maintenance_schedule(building, system_type, operating_year)

            today = date.today()
            maintenance_status = 'ok'
            status_color = 'green'

            # Tính toán last_maintenance_date và next_maintenance_date từ MaintenancePlanItem (tab "Kế hoạch bảo trì")
            # Lấy "Ngày bắt đầu" (ngay_du_kien) của đợt bảo trì trong chu kỳ theo thời gian thực
            last_maintenance_date = None
            next_maintenance_date = None
            plan = None  # Khởi tạo plan để tránh NameError khi truy cập ở ngoài khối if
            maintenance_batches = []  # Danh sách đợt bảo trì (tab Đợt bảo trì) cho Chi tiết hệ thống
            contract_start = None
            contract_end = None
            contract_batches_completed = False

            if maintenance:
                # Lấy MaintenancePlan để lấy các MaintenancePlanItem
                plan = MaintenancePlan.objects.filter(schedule=maintenance).first()
                if plan:
                    _sync_plan_contract_dates(plan, maintenance)
                contract_start, contract_end = _resolve_contract_dates(maintenance, plan)
                
                if plan:
                    # Lấy tất cả MaintenancePlanItem cho plan này, sắp xếp theo so_thu_tu_dot
                    plan_items = MaintenancePlanItem.objects.filter(
                        plan=plan
                    ).order_by('so_thu_tu_dot')
                    
                    today = date.today()
                    
                    # Đồng bộ trạng thái từ PersonnelTask trước khi sử dụng (real-time)
                    # Logic tương tự như trong MaintenancePlanItemViewSet._sync_plan_item_status_from_personnel_task
                    for plan_item in plan_items:
                        try:
                            dot = int(plan_item.so_thu_tu_dot)
                        except (TypeError, ValueError):
                            continue
                        if dot <= 0:
                            continue
                        # Tìm PersonnelTask tương ứng (ưu tiên HĐ, cho phép TH sớm)
                        matching_task = _lookup_maintenance_task_by_dot(
                            maintenance.building,
                            maintenance.system_type,
                            plan_item.so_thu_tu_dot,
                            contract_start,
                            contract_end,
                            schedule=maintenance,
                        )
                        
                        # Nếu không tìm thấy với so_thu_tu_dot, thử tìm theo ngày dự kiến gần nhất
                        # (chỉ trong phạm vi HĐ hiện hành — tránh kéo task HĐ cũ sau gia hạn)
                        if not matching_task and plan_item.ngay_du_kien:
                            from .models import PersonnelTask
                            item_ngay = _to_date(plan_item.ngay_du_kien)
                            if item_ngay and _plan_item_in_contract_period(
                                plan_item, contract_start, contract_end, allow_early_done=False
                            ):
                                contract_tasks = _batch_lookup_tasks_in_contract_qs(
                                    maintenance.building,
                                    maintenance.system_type,
                                    contract_start,
                                    contract_end,
                                ).order_by('execution_date')
                                
                                closest_task = None
                                min_days_diff = float('inf')
                                for task in contract_tasks:
                                    exec_date = _to_date(task.execution_date)
                                    if not exec_date:
                                        continue
                                    days_diff = abs((exec_date - item_ngay).days)
                                    if days_diff <= 30 and days_diff < min_days_diff:
                                        closest_task = task
                                        min_days_diff = days_diff
                                
                                if closest_task:
                                    matching_task = closest_task
                        
                        if matching_task:
                            # Cập nhật trạng thái từ PersonnelTask (chỉ trong memory, không save)
                            task_status_str = str(matching_task.status).lower().strip() if matching_task.status else ''
                            if task_status_str in ['completed', 'done']:
                                plan_item.trang_thai = 'done'
                            elif task_status_str == 'in_progress':
                                plan_item.trang_thai = 'in_progress'
                            elif matching_task.end_date and _to_date(matching_task.end_date) and _to_date(matching_task.end_date) <= today:
                                plan_item.trang_thai = 'done'
                            else:
                                exec_d = _to_date(matching_task.execution_date)
                                if exec_d and exec_d <= today:
                                    plan_item.trang_thai = 'in_progress'
                            exec_d = _to_date(matching_task.execution_date)
                            # Chỉ ghi đè ngày nếu task thuộc HĐ hiện hành (không nhiễm HĐ cũ)
                            if exec_d and _candidate_batch_start_in_contract(exec_d, contract_start, contract_end):
                                if not (
                                    contract_start
                                    and exec_d < _to_date(contract_start)
                                    and _date_in_other_schedule_period(
                                        maintenance.building, maintenance.system_type, exec_d, maintenance
                                    )
                                ):
                                    plan_item.ngay_du_kien = exec_d
                            # Nếu không match, giữ nguyên trang_thai từ database
                    
                    # Tìm đợt bảo trì gần nhất: đợt đã hoàn thành (trang_thai = 'done') hoặc đang làm (trang_thai = 'in_progress')
                    # Lấy ngay_du_kien của đợt đó
                    contract_plan_items = [
                        item for item in plan_items
                        if _plan_item_usable_for_contract_batches(
                            item,
                            contract_start,
                            contract_end,
                            schedule=maintenance,
                            building=building,
                            system_type=system_type,
                        )
                    ]
                    completed_or_in_progress_items = [
                        item for item in contract_plan_items
                        if item.trang_thai in ['done', 'in_progress'] and item.ngay_du_kien
                    ]
                    
                    if completed_or_in_progress_items:
                        # Lấy đợt có ngay_du_kien gần nhất (đã qua hoặc đang trong quá trình)
                        # Sắp xếp theo ngay_du_kien giảm dần để lấy đợt gần nhất
                        sorted_by_date = sorted(
                            completed_or_in_progress_items, 
                            key=lambda x: x.ngay_du_kien, 
                            reverse=True
                        )
                        last_item = sorted_by_date[0]
                        last_maintenance_date = last_item.ngay_du_kien

                    # Danh sách đợt bảo trì — cùng logic tab "Đợt bảo trì" (neo theo ngày bắt đầu HĐ)
                    cycle_months = maintenance.cycle_months or 3
                    _sync_plan_contract_dates(plan, maintenance)
                    plan_start, plan_end = _resolve_contract_dates(maintenance, plan)
                    plan_start = _to_date(plan_start)
                    plan_end = _to_date(plan_end)
                    max_dots_in_contract = _count_maintenance_dots_in_contract(plan_start, plan_end, cycle_months)
                    plan_item_by_dot = {}
                    for item in plan_items:
                        if _plan_item_usable_for_contract_batches(
                            item,
                            plan_start,
                            plan_end,
                            schedule=maintenance,
                            building=building,
                            system_type=system_type,
                            max_dots=max_dots_in_contract,
                        ):
                            try:
                                plan_item_by_dot[int(item.so_thu_tu_dot)] = item
                            except (TypeError, ValueError):
                                continue
                    contract_active_tasks, contract_tasks_dot_map = _merge_contract_batch_tasks(
                        building,
                        system_type,
                        plan_start,
                        plan_end,
                        plan_item_by_dot,
                        schedule=maintenance,
                        max_dots=max_dots_in_contract,
                    )
                    maintenance_batches = _build_contract_maintenance_batches(
                        plan_start,
                        plan_end,
                        cycle_months,
                        plan_item_by_dot,
                        contract_tasks_dot_map,
                    )
                    next_maintenance_date, contract_batches_completed = _next_maintenance_from_batches(
                        maintenance_batches
                    )
                else:
                    # Fallback: Nếu không có MaintenancePlan, dùng logic từ PersonnelTask
                    contract_batches_completed = False
                    maintenance_tasks = _batch_lookup_tasks_in_contract_qs(
                        building,
                        system_type,
                        contract_start,
                        contract_end,
                    ).order_by('execution_date')
                    
                    if maintenance_tasks.exists():
                        sorted_tasks = list(maintenance_tasks)
                        completed_tasks = [t for t in sorted_tasks if _to_date(t.execution_date) and _to_date(t.execution_date) <= today]
                        pending_tasks = [t for t in sorted_tasks if _to_date(t.execution_date) and _to_date(t.execution_date) > today]
                        
                        if completed_tasks:
                            last_task = completed_tasks[-1]
                            last_exec_d = _to_date(last_task.execution_date) or last_task.execution_date
                            last_maintenance_date = last_exec_d
                            cycle_months = maintenance.cycle_months
                            next_maintenance_date = last_exec_d + relativedelta(months=cycle_months)
                            
                            if pending_tasks:
                                first_pending = pending_tasks[0]
                                first_exec = _to_date(first_pending.execution_date) or first_pending.execution_date
                                if first_exec and next_maintenance_date and first_exec < next_maintenance_date:
                                    next_maintenance_date = first_exec
                            completed_dots = len({
                                _normalize_dot_key(t.so_thu_tu_dot)
                                for t in completed_tasks
                                if _normalize_dot_key(t.so_thu_tu_dot) is not None
                            })
                            next_maintenance_date, contract_batches_completed = _cap_next_maintenance_by_contract(
                                next_maintenance_date,
                                contract_start,
                                contract_end,
                                cycle_months,
                                completed_dots,
                            )
                        elif pending_tasks:
                            next_maintenance_date = _to_date(pending_tasks[0].execution_date) or pending_tasks[0].execution_date
                    else:
                        # Fallback về MaintenanceSchedule
                        if maintenance.last_maintenance_date:
                            last_maintenance_date = maintenance.last_maintenance_date
                        if maintenance.next_maintenance_date:
                            next_maintenance_date = maintenance.next_maintenance_date

            # Hết hạn HĐ: ngày hiện tại > ngày hết hạn HĐ, hoặc đợt kế tiếp vượt ngày hết hạn
            plan_end_date = None
            is_expired = False
            _, contract_end_for_status = _resolve_contract_dates(maintenance, plan)
            contract_end_for_status = _to_date(contract_end_for_status)
            if plan and plan.end_date:
                plan_end_date = plan.end_date
            if contract_end_for_status and not _is_contract_active(contract_end_for_status, today):
                is_expired = True
            elif next_maintenance_date and contract_end_for_status and _to_date(next_maintenance_date) > contract_end_for_status:
                is_expired = True
            
            # Tính toán status dựa trên next_maintenance_date (từ MaintenancePlan)
            if is_expired:
                # Đã hết hạn hợp đồng
                maintenance_status = 'expired'
                status_color = 'red'
            elif contract_batches_completed:
                maintenance_status = 'completed'
                status_color = 'green'
            elif next_maintenance_date:
                days_until = (next_maintenance_date - today).days
                if days_until < 0:
                    maintenance_status = 'overdue'
                    status_color = 'red'
                elif days_until <= (maintenance.warning_days if maintenance else 15):
                    maintenance_status = 'warning'
                    status_color = 'yellow'

            error_eq = equipment.filter(status='error').count()
            if error_eq > 0:
                status_color = 'red'
                maintenance_status = 'error'

            # Fallback: nếu chưa có đợt từ MaintenancePlanItem thì lấy từ PersonnelTask (chỉ HĐ hiện hành)
            if not maintenance_batches and contract_start and contract_end:
                from django.db.models import Min, Max, Case, When, Value, IntegerField
                tasks_by_dot = _batch_lookup_tasks_in_contract_qs(
                    building,
                    system_type,
                    contract_start,
                    contract_end,
                ).exclude(so_thu_tu_dot__isnull=True).values('so_thu_tu_dot').annotate(
                    first_date=Min('execution_date'),
                    has_completed=Max(
                        Case(
                            When(end_date__isnull=False, then=Value(1)),
                            default=Value(0),
                            output_field=IntegerField()
                        )
                    )
                ).order_by('so_thu_tu_dot')
                for row in tasks_by_dot:
                    d = row.get('first_date')
                    start_date = None
                    if d:
                        start_date = d.date() if hasattr(d, 'date') and callable(getattr(d, 'date')) else d
                    maintenance_batches.append({
                        'so_thu_tu_dot': row['so_thu_tu_dot'],
                        'start_date': start_date,
                        'is_completed': (row.get('has_completed') == 1),
                    })

            # Lịch sử bảo trì — chỉ kỳ HĐ đang chọn (PersonnelTask + MaintenanceHistory)
            try:
                maintenance_history_data = _build_system_maintenance_history(
                    building,
                    system_type,
                    contract_start=contract_start,
                    contract_end=contract_end,
                    schedule=maintenance,
                )
            except Exception as e:
                logger.error(f'Error fetching maintenance history: {str(e)}', exc_info=True)
                maintenance_history_data = []

            return Response({
                'system_type_id': system_type.id,
                'system_name': system_type.name,
                'system_code': system_type.code,
                'building_id': building.id,
                'building_name': building.name,
                'schedule_id': maintenance.id if maintenance else None,
                'contract_start_date': contract_start,
                'contract_end_date': contract_end,
                'total_equipment': equipment.count(),
                'active_equipment': equipment.filter(status='active').count(),
                'error_equipment': error_eq,
                'maintenance_cycle_months': maintenance.cycle_months if maintenance else None,
                'last_maintenance_date': last_maintenance_date,
                'next_maintenance_date': next_maintenance_date if not is_expired and not contract_batches_completed else None,
                'plan_end_date': plan_end_date,  # Ngày hết hạn hợp đồng
                'is_expired': is_expired,  # Flag để frontend biết đã hết hạn
                'contract_batches_completed': contract_batches_completed,
                'maintenance_status': maintenance_status,
                'status_color': status_color,
                'notes': (maintenance.notes or '') if maintenance else '',
                'notes_updated_at': maintenance.updated_at if maintenance else None,
                'can_edit_notes': user_has_module_action(request.user, 'buildings', 'edit'),
                'equipment': EquipmentSerializer(equipment, many=True).data,
                'maintenance_history': maintenance_history_data,
                'maintenance_batches': maintenance_batches,
            })
        except Exception as e:
            logger.error(f'Error in system_details: {str(e)}', exc_info=True)
            return Response(
                {'detail': 'Không tải được chi tiết hệ thống. Vui lòng thử lại sau.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=True, methods=['patch'], url_path='systems/(?P<system_type_id>[^/.]+)/notes')
    def system_notes(self, request, pk=None, system_type_id=None):
        """Cập nhật ghi chú theo kỳ hợp đồng (MaintenanceSchedule.notes). Cần quyền Sửa Công trình."""
        if not user_has_module_action(request.user, 'buildings', 'edit'):
            return Response(
                {'detail': 'Bạn cần quyền Sửa trên Công trình bảo trì để sửa ghi chú.'},
                status=http_status.HTTP_403_FORBIDDEN,
            )

        building = self.get_object()
        try:
            system_type = SystemType.objects.get(id=system_type_id)
        except SystemType.DoesNotExist:
            return Response({'detail': 'System type not found'}, status=http_status.HTTP_404_NOT_FOUND)

        schedule_id_param = request.data.get('schedule_id') or request.query_params.get('schedule_id')
        operating_year = request.query_params.get('operating_year')
        maintenance = None
        if schedule_id_param:
            try:
                sid = int(schedule_id_param)
                maintenance = MaintenanceSchedule.objects.filter(
                    id=sid,
                    building=building,
                    system_type=system_type,
                ).first()
            except (TypeError, ValueError):
                maintenance = None
        if not maintenance:
            maintenance = _get_current_maintenance_schedule(building, system_type, operating_year)

        if not maintenance:
            return Response(
                {'detail': 'Chưa có kỳ hợp đồng cho hệ thống này.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if 'notes' not in request.data:
            return Response(
                {'detail': 'Thiếu trường notes.'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        raw_notes = request.data.get('notes')
        if raw_notes is None:
            notes_value = None
        else:
            notes_value = str(raw_notes).strip() or None

        maintenance.notes = notes_value
        maintenance.save(update_fields=['notes', 'updated_at'])
        _bump_from_schedules_cache_version()

        return Response({
            'schedule_id': maintenance.id,
            'notes': maintenance.notes or '',
            'notes_updated_at': maintenance.updated_at,
        })


class SystemTypeViewSet(viewsets.ModelViewSet):
    queryset = SystemType.objects.all()
    serializer_class = SystemTypeSerializer
    # Loại hệ thống dùng chung cho Công trình và Thiết bị → ghi khi có quyền trên một trong hai
    permission_classes = [ModuleWritePermission]
    write_modules = ('buildings', 'equipment')
    search_fields = ['name', 'code']
    pagination_class = None  # Disable pagination for small datasets

    def destroy(self, request, *args, **kwargs):
        """Hợp đồng / sự cố / thiết bị / tài liệu CASCADE theo hệ thống → chỉ xóa khi chưa được dùng."""
        system_type = self.get_object()
        checks = [
            ('hợp đồng bảo trì', MaintenanceSchedule.objects.filter(system_type=system_type)),
            ('sự cố', Incident.objects.filter(system_type=system_type)),
            ('thiết bị', Equipment.objects.filter(system_type=system_type)),
            ('công trình đang dùng', BuildingSystemType.objects.filter(system_type=system_type, is_active=True)),
        ]
        blockers = [f'{qs.count()} {label}' for label, qs in checks if qs.exists()]
        if blockers:
            return Response(
                {
                    'detail': f'Không thể xóa hệ thống «{system_type.name}»: còn {", ".join(blockers)}.',
                    'code': 'system_type_in_use',
                },
                status=http_status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)


class EquipmentViewSet(viewsets.ModelViewSet):
    queryset = Equipment.objects.select_related('building', 'system_type').order_by('-id')
    serializer_class = EquipmentSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('equipment',)
    filterset_fields = ['building', 'system_type', 'status']
    search_fields = ['name', 'model', 'serial_number', 'building__name', 'system_type__name']
    pagination_class = LargeResultsPagination

    def get_queryset(self):
        """
        Hỗ trợ multi-filter từ frontend (giảm tải: lọc server-side thay vì kéo toàn bộ rồi filter client-side).
        Query params:
          - building_ids=1,2,3
          - system_type_ids=4,5
        """
        qs = super().get_queryset()
        building_ids = self.request.query_params.get('building_ids')
        system_type_ids = self.request.query_params.get('system_type_ids')

        def _parse_ids(val):
            if not val:
                return []
            parts = [p.strip() for p in str(val).split(',') if p.strip() != '']
            ids = []
            for p in parts:
                try:
                    ids.append(int(p))
                except (TypeError, ValueError):
                    continue
            return ids

        b_ids = _parse_ids(building_ids)
        if b_ids:
            qs = qs.filter(building_id__in=b_ids)
        st_ids = _parse_ids(system_type_ids)
        if st_ids:
            qs = qs.filter(system_type_id__in=st_ids)
        return qs

    @action(detail=False, methods=['get'], url_path='stats')
    def stats(self, request):
        """
        Thống kê số lượng thiết bị theo hệ thống (system_type).
        Trả về aggregate từ DB — không cần load toàn bộ bảng về frontend.
        Hỗ trợ đầy đủ các filter params giống list endpoint.
        """
        qs = self.filter_queryset(self.get_queryset())
        result = (
            qs.values('system_type__name')
            .annotate(
                total=Sum('quantity'),
                active=Sum(
                    Case(When(status='active', then=F('quantity')), default=Value(0), output_field=IntegerField())
                ),
                inactive=Sum(
                    Case(When(status='inactive', then=F('quantity')), default=Value(0), output_field=IntegerField())
                ),
                error=Sum(
                    Case(When(status='error', then=F('quantity')), default=Value(0), output_field=IntegerField())
                ),
            )
            .order_by('system_type__name')
        )
        return Response([
            {
                'system_type_name': row['system_type__name'] or 'Khác',
                'total': row['total'] or 0,
                'active': row['active'] or 0,
                'inactive': row['inactive'] or 0,
                'error': row['error'] or 0,
            }
            for row in result
        ])

    # ─── Ảnh thiết bị (services/equipment_photos.py; tối đa 5 ảnh / thiết bị) ───
    # Xem = mọi người đăng nhập (như danh sách); ghi kiểm trong action theo ma trận module `equipment`.
    module_action_map = {'photos': 'view', 'photo_detail': 'view', 'photo_file': 'view'}

    def _photo_rights(self, user):
        return (
            user_has_module_action(user, 'equipment', 'edit'),
            user_has_module_action(user, 'equipment', 'delete'),
        )

    def _photo_payload(self, request, photo):
        from app.services import equipment_photos
        has_edit, has_delete = self._photo_rights(request.user)
        return equipment_photos.serialize(
            photo, can_delete=equipment_photos.can_delete(
                request.user, photo, has_delete=has_delete, has_edit=has_edit,
            ),
        )

    @action(detail=True, methods=['get', 'post'], url_path='photos')
    def photos(self, request, pk=None):
        """GET = ảnh của thiết bị; POST {phase|kind, file} = thêm ảnh (cần Sửa Thiết bị, tối đa 5)."""
        from app.services import equipment_photos
        from app.services.staff_task_service import StaffTaskError
        equipment = self.get_object()
        if request.method == 'POST':
            if not self._photo_rights(request.user)[0]:
                return Response({'detail': 'Bạn không có quyền thêm ảnh thiết bị.'}, status=http_status.HTTP_403_FORBIDDEN)
            uploaded = request.FILES.get('file')
            if uploaded is None:
                return Response({'detail': 'Chọn một ảnh.'}, status=http_status.HTTP_400_BAD_REQUEST)
            try:
                photo = equipment_photos.add_photo(
                    request.user, equipment.pk,
                    kind=request.data.get('kind') or request.data.get('phase'),
                    uploaded=uploaded,
                )
            except StaffTaskError as exc:
                return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
            return Response(self._photo_payload(request, photo), status=http_status.HTTP_201_CREATED)
        return Response([self._photo_payload(request, p) for p in equipment_photos.list_photos(equipment.pk)])

    @action(detail=True, methods=['patch', 'delete'], url_path=r'photos/(?P<photo_id>[0-9]+)')
    def photo_detail(self, request, pk=None, photo_id=None):
        """PATCH {kind} = đổi nhãn ảnh (Sửa); DELETE = xóa (Xóa Thiết bị, hoặc người tải lên trong 24 giờ)."""
        from app.services import equipment_photos
        from app.services.staff_task_service import StaffTaskError
        equipment = self.get_object()
        photo = equipment_photos.list_photos(equipment.pk).filter(pk=photo_id).first()
        if photo is None:
            return Response({'detail': 'Không có ảnh.'}, status=http_status.HTTP_404_NOT_FOUND)
        has_edit, has_delete = self._photo_rights(request.user)
        if request.method == 'PATCH':
            if not has_edit:
                return Response({'detail': 'Bạn không có quyền sửa ảnh thiết bị.'}, status=http_status.HTTP_403_FORBIDDEN)
            try:
                equipment_photos.set_kind(photo, request.data.get('kind'))
            except StaffTaskError as exc:
                return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
            return Response(self._photo_payload(request, photo))
        if not equipment_photos.can_delete(request.user, photo, has_delete=has_delete, has_edit=has_edit):
            return Response(
                {'detail': 'Chỉ người có quyền Xóa thiết bị, hoặc người tải ảnh lên (trong 24 giờ) mới xóa được.'},
                status=http_status.HTTP_403_FORBIDDEN,
            )
        equipment_photos.delete_photo(photo)
        return Response(status=http_status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path=r'photos/(?P<photo_id>[0-9]+)/file')
    def photo_file(self, request, pk=None, photo_id=None):
        from django.http import FileResponse
        from app.services import equipment_photos
        photo = equipment_photos.list_photos(pk).filter(pk=photo_id).first()
        image = None
        if photo is not None:
            image = photo.thumb if request.query_params.get('variant') == 'thumb' and photo.thumb else photo.file
        try:
            path = image.path if image else None
        except Exception:
            path = None
        if not path or not os.path.isfile(path):
            raise Http404('Không có ảnh')
        response = FileResponse(open(path, 'rb'), content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=3600'
        return response


class MaintenanceScheduleViewSet(viewsets.ModelViewSet):
    queryset = MaintenanceSchedule.objects.select_related(
        'building',
        'building__parent',
        'building__parent__parent',  # Để hỗ trợ tìm zone ở nhiều cấp
        'system_type'
    )
    serializer_class = MaintenanceScheduleSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = MAINTENANCE_PLAN_WRITE_MODULES
    filterset_fields = ['building', 'system_type', 'status']
    pagination_class = LargeResultsPagination

    def destroy(self, request, *args, **kwargs):
        """
        Xóa hợp đồng CASCADE: kế hoạch → đợt → lịch sử bảo trì + biên bản đã ký.
        Chỉ cho xóa hợp đồng chưa phát sinh dữ liệu thực hiện (nhập sai); còn lại dùng Gia hạn / Ngừng.
        """
        schedule = self.get_object()
        checks = [
            ('đợt đã hoàn thành', MaintenancePlanItem.objects.filter(plan__schedule=schedule, trang_thai='done')),
            ('biên bản bảo trì', MaintenanceReport.objects.filter(plan_item__plan__schedule=schedule)),
            ('lịch sử bảo trì', MaintenanceHistory.objects.filter(plan_item__plan__schedule=schedule)),
        ]
        blockers = [f'{qs.count()} {label}' for label, qs in checks if qs.exists()]
        if blockers:
            return Response(
                {
                    'detail': (
                        f'Không thể xóa hợp đồng: đã có {", ".join(blockers)}. '
                        'Dùng «Gia hạn HĐ» hoặc chuyển trạng thái để giữ lịch sử.'
                    ),
                    'code': 'schedule_has_history',
                },
                status=http_status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)

    def list(self, request, *args, **kwargs):
        """
        Cache ngắn hạn danh sách schedules (read-only GET) để tăng tốc tab "Công trình bảo trì".
        Key theo user + querystring để không đổi logic/phân quyền.
        """
        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/maintenance/schedules/'
        cache_key = f"mo:schedules:{request.user.id}:{getattr(request.user, 'role', '')}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        try:
            cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_SCHEDULES_TTL', '60')))
        except Exception:
            cache_ttl = 60
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        resp = super().list(request, *args, **kwargs)
        if cache_ttl > 0:
            _cache_set_safe(cache_key, resp.data, timeout=cache_ttl)
        return resp

    def get_queryset(self):
        from django.db.utils import OperationalError, ProgrammingError
        qs = super().get_queryset().defer('operating_year')
        operating_year = self.request.query_params.get('operating_year')
        if operating_year is not None and str(operating_year).strip() != '':
            try:
                year = int(operating_year)
                year_start = date(year, 1, 1)
                year_end = date(year, 12, 31)
                # Lọc theo năm vận hành: năm nằm trong khoảng [Ngày bắt đầu HĐ, Ngày kết thúc HĐ]
                # Có plan: plan.start_date <= year_end và plan.end_date >= year_start
                # Không có plan: dùng last_maintenance_date (bắt đầu) và next_maintenance_date (kết thúc)
                # Có HĐ (plan): năm nằm trong [start_date, end_date]
                has_plan = Q(plan__isnull=False, plan__start_date__lte=year_end, plan__end_date__gte=year_start)
                # Không có HĐ: dùng last_maintenance_date (bắt đầu) và next_maintenance_date (kết thúc)
                no_plan = Q(plan__isnull=True, next_maintenance_date__gte=year_start) & (
                    Q(last_maintenance_date__lte=year_end) | Q(last_maintenance_date__isnull=True)
                )
                qs_filtered = qs.filter(has_plan | no_plan)
                return qs_filtered
            except (ValueError, TypeError):
                pass
            except (OperationalError, ProgrammingError) as e:
                err_str = str(e).lower()
                if 'operating_year' in err_str or 'unknown column' in err_str or 'no such column' in err_str:
                    logger.warning('schedules list: lỗi DB, bỏ qua lọc năm.')
                else:
                    raise
        return qs

    @action(detail=False, methods=['post'], url_path='sync-from-building-systems')
    def sync_from_building_systems(self, request):
        """
        Tạo MaintenanceSchedule còn thiếu từ BuildingSystemType (hệ đã gán trên công trình).
        Body: category_id (optional), system_type_id / system_type_code (optional), dry_run (bool).
        """
        from .maintenance_sync import sync_missing_schedules_from_building_systems

        dry_run = str(request.data.get('dry_run', False)).lower() in ('1', 'true', 'yes')
        category_id = request.data.get('category_id')
        system_type_id = request.data.get('system_type_id')
        system_type_code = request.data.get('system_type_code')

        if category_id is not None and str(category_id).strip() != '':
            try:
                category_id = int(category_id)
            except (TypeError, ValueError):
                return Response(
                    {'detail': 'category_id không hợp lệ'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        else:
            category_id = None

        if system_type_id is not None and str(system_type_id).strip() != '':
            try:
                system_type_id = int(system_type_id)
            except (TypeError, ValueError):
                return Response(
                    {'detail': 'system_type_id không hợp lệ'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        else:
            system_type_id = None

        result = sync_missing_schedules_from_building_systems(
            category_id=category_id,
            system_type_id=system_type_id,
            system_type_code=system_type_code,
            dry_run=dry_run,
        )
        if not dry_run and result.get('created', 0) > 0:
            _bump_from_schedules_cache_version()
        return Response(result)

    @action(detail=False, methods=['get'], url_path='operating-years')
    def operating_years(self, request):
        """
        Trả về danh sách năm vận hành (distinct) và tùy chọn theo từng công trình.
        Query params: per_building=1 để lấy thêm by_building: { building_id: [years] }.
        Trả về rỗng nếu DB chưa có cột operating_year (chưa chạy migration 0046).
        """
        from django.db.utils import OperationalError, ProgrammingError
        try:
            return self._operating_years_impl(request)
        except (OperationalError, ProgrammingError) as e:
            err_str = str(e).lower()
            if 'operating_year' in err_str or 'unknown column' in err_str or 'no such column' in err_str:
                logger.warning('operating_years: DB chưa có cột operating_year, trả về rỗng. Chạy: python manage.py migrate app 0046')
                return Response({'years': [], 'by_building': {}})
            raise
        except Exception as e:
            logger.exception('operating_years failed')
            return Response({'years': [], 'by_building': {}}, status=http_status.HTTP_500_INTERNAL_SERVER_ERROR)

    def _operating_years_impl(self, request):
        """
        Năm vận hành = toàn bộ năm nằm trong [Ngày bắt đầu HĐ, Ngày kết thúc HĐ].
        Chỉ dùng .values() để không SELECT cột operating_year (tương thích DB chưa migrate).
        """
        per_building = request.query_params.get('per_building') in ('1', 'true')
        years_set = set()
        by_building = {} if per_building else None

        def add_years_in_range(y1, y2, building_id=None):
            if y1 is None and y2 is None:
                return
            start_y = y1 if y1 is not None else (y2 if y2 is not None else None)
            end_y = y2 if y2 is not None else (y1 if y1 is not None else None)
            if start_y is None:
                return
            if end_y is None:
                end_y = start_y
            if start_y > end_y:
                start_y, end_y = end_y, start_y
            for y in range(start_y, end_y + 1):
                years_set.add(y)
                if per_building and building_id is not None:
                    by_building.setdefault(building_id, set()).add(y)

        # Từ MaintenancePlan: chỉ SELECT start_date, end_date, schedule.building_id (không đụng cột operating_year)
        for row in MaintenancePlan.objects.values('start_date', 'end_date', 'schedule__building_id'):
            bid = row.get('schedule__building_id')
            y1 = row['start_date'].year if row.get('start_date') else None
            y2 = row['end_date'].year if row.get('end_date') else None
            add_years_in_range(y1, y2, bid)

        # Từ MaintenanceSchedule không có plan: chỉ SELECT 3 cột (không có operating_year)
        try:
            for row in MaintenanceSchedule.objects.filter(
                plan__isnull=True
            ).values('building_id', 'last_maintenance_date', 'next_maintenance_date'):
                bid = row.get('building_id')
                ld = row.get('last_maintenance_date')
                nd = row.get('next_maintenance_date')
                y1 = ld.year if ld else (nd.year if nd else None)
                y2 = nd.year if nd else (ld.year if ld else None)
                add_years_in_range(y1, y2, bid)
        except Exception:
            # Nếu bảng schedule thiếu cột hoặc lỗi, bỏ qua (đã có năm từ plan)
            pass

        years = sorted(years_set)
        result = {'years': years}
        if per_building and by_building is not None:
            result['by_building'] = {bid: sorted(ys) for bid, ys in by_building.items()}
        return Response(result)

    def perform_create(self, serializer):
        """Không cho tạo trùng: cùng Danh mục, Khu vực, Tên công trình, Chu kỳ, Hệ thống, Ngày bắt đầu HĐ, Ngày hết hạn HĐ.
        Nếu ngày hiện tại > Ngày hết hạn HĐ (plan.end_date) thì không coi là trùng — cho phép thêm công trình mới (hợp đồng gia hạn)."""
        from rest_framework.exceptions import ValidationError
        from django.db.models import Q
        from django.utils import timezone
        data = serializer.validated_data
        building = data.get('building')
        system_type = data.get('system_type')
        cycle_months = data.get('cycle_months')
        last_maintenance_date = data.get('last_maintenance_date')
        next_maintenance_date = data.get('next_maintenance_date')
        if not building or not system_type:
            serializer.save()
            return
        building_id = building.id if hasattr(building, 'id') else building
        system_type_id = system_type.id if hasattr(system_type, 'id') else system_type
        today = timezone.now().date()
        qs = MaintenanceSchedule.objects.filter(
            building_id=building_id,
            system_type_id=system_type_id,
            cycle_months=cycle_months,
        )
        # Chỉ coi là trùng nếu HĐ chưa hết hạn (ngày hiện tại <= ngày hết hạn HĐ).
        # Ưu tiên next_maintenance_date trên schedule; fallback plan.end_date khi schedule thiếu.
        qs = qs.filter(
            Q(next_maintenance_date__isnull=False, next_maintenance_date__gte=today)
            | Q(next_maintenance_date__isnull=True, plan__end_date__gte=today)
            | Q(next_maintenance_date__isnull=True, plan__isnull=True)
        )
        if last_maintenance_date is not None:
            qs = qs.filter(last_maintenance_date=last_maintenance_date)
        else:
            qs = qs.filter(last_maintenance_date__isnull=True)
        if next_maintenance_date is not None:
            qs = qs.filter(next_maintenance_date=next_maintenance_date)
        else:
            qs = qs.filter(next_maintenance_date__isnull=True)
        if qs.exists():
            raise ValidationError({
                'detail': 'Đã tồn tại công trình bảo trì với cùng Danh mục, Khu vực, Tên công trình, Chu kỳ, Hệ thống, Ngày bắt đầu HĐ và Ngày hết hạn HĐ. Vui lòng không tạo trùng.'
            })
        schedule = serializer.save()
        from .models import MaintenancePlan
        plan = MaintenancePlan.objects.filter(schedule=schedule).first()
        if not plan:
            start_d = _to_date(schedule.last_maintenance_date)
            end_d = _to_date(schedule.next_maintenance_date)
            if start_d and end_d:
                plan = MaintenancePlan.objects.create(
                    schedule=schedule,
                    start_date=start_d,
                    end_date=end_d,
                    status='active',
                )
        if plan:
            _sync_plan_contract_dates(plan, schedule)
            _bump_from_schedules_cache_version()

    def perform_update(self, serializer):
        schedule = serializer.save()
        plan = getattr(schedule, 'plan', None)
        if plan:
            _sync_plan_contract_dates(plan, schedule)
            _bump_from_schedules_cache_version()


class MaintenanceLogViewSet(viewsets.ModelViewSet):
    queryset = MaintenanceLog.objects.select_related('schedule', 'user', 'equipment')
    serializer_class = MaintenanceLogSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('maintenance_history', 'maintenance_reports')
    filterset_fields = ['schedule', 'user', 'status']
    search_fields = ['work_description', 'notes']

    def get_queryset(self):
        queryset = super().get_queryset()
        building_id = self.request.query_params.get('building_id')
        system_type_id = self.request.query_params.get('system_type_id')
        if building_id:
            queryset = queryset.filter(schedule__building_id=building_id)
        if system_type_id:
            queryset = queryset.filter(schedule__system_type_id=system_type_id)
        return queryset


INCIDENT_PRIORITY_REQUIRED = 'Chọn mức độ sự cố (Khẩn cấp 4 giờ · Cao 8 giờ · Trung bình 24 giờ · Thấp 72 giờ).'


def incident_priority_error(value):
    """Lỗi (tiếng Việt) khi API tạo sự cố thiếu / sai mức độ; None = hợp lệ."""
    if isinstance(value, (list, tuple)):
        value = value[0] if value else None
    value = (str(value).strip() if value is not None else '')
    if not value:
        return INCIDENT_PRIORITY_REQUIRED
    if value not in {code for code, _ in Incident.PRIORITY_CHOICES}:
        return 'Mức độ sự cố không hợp lệ.'
    return None


class IncidentViewSet(StrictPaginationMixin, viewsets.ModelViewSet):
    # Lọc ?customer= / ?customer_group= (customer_filters.py)
    customer_filter = ('building', 'building_id')
    filter_backends = with_customer_filter()
    queryset = Incident.objects.select_related('building', 'system_type', 'leader').prefetch_related(
        'assignments__user',
        'transfers__from_user',
        'transfers__to_user',
        'equipment_list__equipment',
        Prefetch(
            'personnel_tasks',
            queryset=PersonnelTask.objects.filter(work_type='incident').prefetch_related(
                'assignments__user',
                'daily_staffing__user',
            ),
        ),
    )
    serializer_class = IncidentSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('incidents', 'assignments_incidents')
    parser_classes = (JSONParser, MultiPartParser, FormParser)
    filterset_fields = ['building', 'system_type', 'status', 'priority', 'leader']
    # Từ khóa: mã SC, công trình, người phụ trách, nhân viên
    search_fields = [
        'title',
        'building__name',
        'leader__full_name',
        'leader__username',
        'assignments__user__full_name',
        'assignments__user__username',
    ]
    pagination_class = LargeResultsPagination

    def get_serializer_class(self):
        if self.action == 'list' and not _wants_full_payload(self.request):
            return IncidentListSerializer
        return IncidentSerializer

    def get_queryset(self):
        if self.action == 'list' and not _wants_full_payload(self.request):
            qs = _incident_list_queryset()
        else:
            qs = super().get_queryset()
        from app.services.technician_work_access import filter_led_queryset
        qs = filter_led_queryset(qs, self.request.user, 'leader_id')
        qs = _apply_operating_year_filter(qs, self.request, 'reported_at')

        # Nhiều trạng thái (tránh đụng django-filter ?status= exact):
        # ?status_in=open,in_progress,transferred
        status_in = self.request.query_params.get('status_in')
        if status_in:
            statuses = [s.strip() for s in str(status_in).split(',') if s.strip()]
            if statuses:
                qs = qs.filter(status__in=statuses)

        building_ids = self.request.query_params.get('building_ids')
        if building_ids:
            try:
                ids = [int(x.strip()) for x in building_ids.split(',') if x.strip().isdigit()]
                if ids:
                    qs = qs.filter(building_id__in=ids)
            except (TypeError, ValueError):
                pass

        start_date = self.request.query_params.get('start_date')
        end_date = self.request.query_params.get('end_date')
        if start_date:
            qs = qs.filter(reported_at__date__gte=start_date)
        if end_date:
            qs = qs.filter(reported_at__date__lte=end_date)

        # Thẻ "cần xử lý" (Quá hạn, Chưa phân công, …) — cùng luật với kpi-summary
        attention = self.request.query_params.get('attention')
        if attention:
            from app.services.incidents_repairs_kpi import filter_incidents_attention
            qs = filter_incidents_attention(qs, attention)

        # Lịch công tác: lọc theo cửa sổ thực hiện (?execution_from=&execution_to=)
        exec_from = self.request.query_params.get('execution_from')
        exec_to = self.request.query_params.get('execution_to')
        if exec_from or exec_to:
            qs = qs.filter(execution_start__isnull=False)
            if exec_from and exec_to:
                qs = qs.filter(
                    Q(execution_end__isnull=True, execution_start__date__lte=exec_to)
                    | Q(execution_end__isnull=False, execution_start__date__lte=exec_to, execution_end__date__gte=exec_from)
                ).filter(
                    Q(execution_end__isnull=True, execution_start__date__gte=exec_from)
                    | Q(execution_start__date__lte=exec_to)
                )
            elif exec_from:
                qs = qs.filter(
                    Q(execution_end__isnull=True, execution_start__date__gte=exec_from)
                    | Q(execution_end__date__gte=exec_from)
                )
            elif exec_to:
                qs = qs.filter(execution_start__date__lte=exec_to)

        return qs

    def filter_queryset(self, queryset):
        """
        Từ khóa mạnh: mã SC, công trình, người phụ trách, nhân viên (assignments + pool JSON).
        Tự xử lý search (bỏ SearchFilter) để OR đúng các tiêu chí, rồi distinct.
        """
        from rest_framework.filters import SearchFilter, OrderingFilter

        search = (self.request.query_params.get('search') or '').strip()
        if not search:
            return super().filter_queryset(queryset)

        for backend_class in list(self.filter_backends):
            if backend_class is SearchFilter or (
                isinstance(backend_class, type) and issubclass(backend_class, SearchFilter)
            ):
                continue
            if backend_class is OrderingFilter or (
                isinstance(backend_class, type) and issubclass(backend_class, OrderingFilter)
            ):
                continue
            queryset = backend_class().filter_queryset(self.request, queryset, self)

        matching_user_ids = list(
            User.objects.filter(
                Q(full_name__icontains=search) | Q(username__icontains=search)
            ).values_list('id', flat=True)[:80]
        )
        person_q = (
            Q(leader__full_name__icontains=search)
            | Q(leader__username__icontains=search)
            | Q(assignments__user__full_name__icontains=search)
            | Q(assignments__user__username__icontains=search)
        )
        for uid in matching_user_ids:
            person_q |= Q(assigned_user_ids__contains=uid)

        queryset = queryset.filter(
            Q(title__icontains=search)
            | Q(building__name__icontains=search)
            | Q(system_type__name__icontains=search)
            | person_q
        ).distinct()

        for backend_class in list(self.filter_backends):
            if backend_class is OrderingFilter or (
                isinstance(backend_class, type) and issubclass(backend_class, OrderingFilter)
            ):
                queryset = backend_class().filter_queryset(self.request, queryset, self)

        return queryset

    def get_serializer_context(self):
        context = super().get_serializer_context()
        # Gắn cache tên NV cho list nhẹ (tránh N+1)
        if getattr(self, 'action', None) == 'list' and not _wants_full_payload(self.request):
            context['assignee_name_cache'] = getattr(self, '_assignee_name_cache', {}) or {}
        return context

    def list(self, request, *args, **kwargs):
        try:
            cache_ttl = int(request.query_params.get('cache_ttl') or 0)
        except Exception:
            cache_ttl = 0

        cache_key = None
        if cache_ttl > 0:
            try:
                full_path = request.get_full_path()
            except Exception:
                full_path = '/incidents/'
            cache_key = f"mo:incidents:{request.user.id}:{getattr(request.user, 'role', '')}:v{_incidents_cache_version()}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        rows = page if page is not None else list(queryset)

        # Bulk load tên NV từ assigned_user_ids của trang hiện tại
        uid_set = set()
        for row in rows:
            for uid in (getattr(row, 'assigned_user_ids', None) or []):
                try:
                    uid_set.add(int(uid))
                except (TypeError, ValueError):
                    pass
        name_cache = {}
        if uid_set:
            for u in User.objects.filter(id__in=uid_set).only('id', 'full_name', 'username'):
                name_cache[u.id] = (u.full_name or u.username or f'User #{u.id}').strip()
        self._assignee_name_cache = name_cache

        serializer = self.get_serializer(rows, many=True)
        if page is not None:
            resp = self.get_paginated_response(serializer.data)
        else:
            resp = Response(serializer.data)

        if cache_key and cache_ttl > 0:
            _cache_set_safe(cache_key, resp.data, timeout=cache_ttl)
        return resp

    @action(detail=False, methods=['get'], url_path='kpi-summary')
    def kpi_summary(self, request):
        """KPI nhẹ Tổng quan Sự cố — chỉ đếm + Top 5 công trình, không serialize list.

        `attention` = việc tồn đọng mọi thời điểm (không theo năm/tháng), khớp `?attention=` của danh sách.
        """
        from app.services.incidents_repairs_kpi import incident_attention_counts
        from app.services.technician_work_access import filter_led_queryset
        base = filter_led_queryset(Incident.objects.all(), request.user, 'leader_id')
        qs = _apply_year_month_on_field(base, request, 'reported_at')
        by_status = _status_counts(qs)
        total = sum(by_status.values())
        top_buildings = list(
            qs.values('building_id', 'building__name')
            .annotate(count=Count('id'))
            .order_by('-count', 'building__name')[:5]
        )
        by_building = [
            {
                'building_id': row['building_id'],
                'building_name': row['building__name'] or f"#{row['building_id']}",
                'count': row['count'],
            }
            for row in top_buildings
        ]
        return Response({
            'total': total,
            'by_status': by_status,
            'by_building': by_building,
            'attention': incident_attention_counts(base),
        })

    @action(detail=False, methods=['get'], url_path='repeat-groups')
    def repeat_groups(self, request):
        """Sự cố lặp lại gom theo công trình + hệ thống (lộ trình E11) — cùng tập `?attention=repeat`."""
        from app.services.incidents_repairs_kpi import REPEAT_WINDOW_DAYS, ROOT_CAUSE_PREFIX, repeat_groups
        from app.services.technician_work_access import filter_led_queryset
        base = filter_led_queryset(Incident.objects.all(), request.user, 'leader_id')
        groups = repeat_groups(base)
        return Response({
            'window_days': REPEAT_WINDOW_DAYS,
            'root_prefix': ROOT_CAUSE_PREFIX,
            'total': sum(g['count'] for g in groups),
            'groups': groups,
        })

    def create(self, request, *args, **kwargs):
        """Create incident with equipment associations + snapshot address từ công trình."""
        from app.services.incident_site_resolve import apply_incident_site_building

        from app.services.technician_work_access import pin_technician_leader
        data = pin_technician_leader(dict(request.data), request.user, 'leader')
        equipment_ids = data.pop('equipment_ids', [])

        # Người ghi nhận phải chọn mức độ (chủ app chốt 2026-12-03): mặc định «Trung bình» làm hạn xử lý
        # theo INCIDENT_SLA_HOURS sai thực tế. Chỉ áp cho API tạo; model giữ default cho đường tạo tự động.
        priority_error = incident_priority_error(data.get('priority'))
        if priority_error:
            return Response({'priority': [priority_error]}, status=http_status.HTTP_400_BAD_REQUEST)

        try:
            data = apply_incident_site_building(data)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)

        # Auto-fill address from building when missing
        if not data.get('address') and data.get('building'):
            try:
                b = Building.objects.filter(pk=data.get('building')).only('address').first()
                if b and b.address:
                    data['address'] = b.address
            except Exception:
                pass

        if request_updates_overtime_fields(data):
            assert_can_manage_overtime(request.user)

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        from django.db import transaction
        with transaction.atomic():
            incident = serializer.save()
            for equipment_id in equipment_ids or []:
                IncidentEquipment.objects.get_or_create(
                    incident=incident,
                    equipment_id=equipment_id
                )

        # Đặc tả OT 7.2: «Xử lý ngay» lúc ngoài giờ → phiếu OT B1 (sau commit, không chặn lưu phiếu).
        from app.services.ot_requests import queue_urgent_ticket
        queue_urgent_ticket('incident', incident.id, request.user, request.data.get('execution_mode'))

        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=http_status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs):
        """Update incident and equipment associations"""
        from app.services.incident_site_resolve import apply_incident_site_building

        from django.db import transaction
        from app.services.technician_work_access import pin_technician_leader

        instance = self.get_object()
        data = pin_technician_leader(dict(request.data), request.user, 'leader')
        equipment_ids = data.pop('equipment_ids', None)
        try:
            data = apply_incident_site_building(data)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)

        if request_updates_overtime_fields(data):
            assert_can_manage_overtime(request.user)

        # Lỗi nhập liệu → 400 (DRF); lỗi khác để api_exception_handler ghi log, không lộ chi tiết
        serializer = self.get_serializer(instance, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            incident = serializer.save()
            if equipment_ids is not None:
                IncidentEquipment.objects.filter(incident=incident).delete()
                IncidentEquipment.objects.bulk_create([
                    IncidentEquipment(incident=incident, equipment_id=equipment_id)
                    for equipment_id in equipment_ids
                ])

        return Response(serializer.data)

    @action(detail=True, methods=['post'])
    def assign(self, request, pk=None):
        """Assign incident to user"""
        try:
            incident = self.get_object()
            user_id = request.data.get('user_id')
            
            if not user_id:
                return Response({'detail': 'user_id is required'}, status=http_status.HTTP_400_BAD_REQUEST)
            
            # Convert to integer if it's a string
            try:
                user_id = int(user_id)
            except (ValueError, TypeError):
                return Response({'detail': 'user_id must be a valid integer'}, status=http_status.HTTP_400_BAD_REQUEST)
            
            try:
                user = User.objects.get(id=user_id)
            except User.DoesNotExist:
                return Response({'detail': 'User not found'}, status=http_status.HTTP_404_NOT_FOUND)

            from app.services.terminate_assignment_cutover import assert_users_assignable
            from rest_framework.exceptions import ValidationError as DRFValidationError
            try:
                assert_users_assignable([user.id], field='user_id')
            except DRFValidationError as exc:
                detail = exc.detail
                if isinstance(detail, dict):
                    msg = detail.get('user_id') or next(iter(detail.values()), str(detail))
                else:
                    msg = str(detail)
                return Response({'detail': msg}, status=http_status.HTTP_400_BAD_REQUEST)

            # Check if assignment already exists
            existing_assignment = IncidentAssignment.objects.filter(
                incident=incident,
                user=user
            ).first()
            
            if existing_assignment:
                return Response({'detail': 'User already assigned'}, status=http_status.HTTP_400_BAD_REQUEST)

            # Create new assignment
            assignment = IncidentAssignment.objects.create(
                incident=incident,
                user=user,
                status='assigned'
            )

            # Update incident status if it's open
            if incident.status == 'open':
                incident.status = 'in_progress'
                incident.started_at = timezone.now()
                incident.save()

            # Return simple response without serializer to avoid errors
            return Response({
                'id': assignment.id,
                'incident': assignment.incident.id,
                'user': assignment.user.id,
                'user_name': getattr(assignment.user, 'full_name', None) or str(assignment.user),
                'status': assignment.status,
                'assigned_at': assignment.assigned_at.isoformat() if assignment.assigned_at else None,
                'started_at': assignment.started_at.isoformat() if assignment.started_at else None,
                'completed_at': assignment.completed_at.isoformat() if assignment.completed_at else None,
                'work_done': assignment.work_done,
            }, status=http_status.HTTP_201_CREATED)

        except Http404:
            raise
        except Exception:
            logger.exception('Incident assign failed: incident=%s', pk)
            return Response(
                {'detail': 'Không phân công được sự cố. Vui lòng thử lại.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=True, methods=['post'], url_path='assign-work')
    def assign_work(self, request, pk=None):
        """Bước 2 — Phân công: Người phụ trách + thời gian + NV + (optional) daily staffing."""
        from app.services.incident_workflow import assign_incident_work
        from rest_framework.exceptions import ValidationError as DRFValidationError

        from app.services.technician_work_access import is_technician_role
        incident = self.get_object()
        leader_id = request.user.id if is_technician_role(request.user) else (
            request.data.get('leader_id') or request.data.get('to_user_id')
        )
        if not leader_id:
            return Response({'detail': 'leader_id is required'}, status=http_status.HTTP_400_BAD_REQUEST)

        try:
            result = assign_incident_work(
                incident,
                leader_id=leader_id,
                execution_start=request.data.get('execution_start') or request.data.get('execution_date'),
                execution_end=request.data.get('execution_end') or request.data.get('end_date'),
                user_ids=request.data.get('user_ids') or request.data.get('assigned_user_ids'),
                days=request.data.get('days'),
                reason=request.data.get('reason') or '',
                work_progress=request.data.get('work_progress') or '',
                status=request.data.get('status') or 'pending',
                actor=request.user if getattr(request.user, 'is_authenticated', False) else None,
            )
        except DRFValidationError as exc:
            detail = exc.detail
            if isinstance(detail, dict):
                msg = next(iter(detail.values()), str(detail))
                if isinstance(msg, list):
                    msg = msg[0] if msg else str(detail)
            else:
                msg = str(detail)
            return Response({'detail': msg}, status=http_status.HTTP_400_BAD_REQUEST)

        _bump_incidents_cache_version()
        incident.refresh_from_db()
        # Đặc tả OT 7.2: giao «Xử lý ngay» lúc ngoài giờ → phiếu OT B1 cho người phụ trách.
        from app.services.ot_requests import queue_urgent_ticket
        queue_urgent_ticket('incident', incident.id, request.user, request.data.get('execution_mode'))
        return Response({
            **result,
            'incident': IncidentSerializer(incident, context={'request': request}).data,
        }, status=http_status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='complete')
    def complete(self, request, pk=None):
        """Bước 3 — Kết quả xử lý. PDF xác nhận optional."""
        from app.services.incident_workflow import complete_incident_work
        from rest_framework.exceptions import ValidationError as DRFValidationError

        incident = self.get_object()
        pdf = request.FILES.get('customer_confirmation_pdf') or request.FILES.get('confirmation_pdf')
        try:
            complete_incident_work(
                incident,
                solution=request.data.get('solution') or '',
                root_cause=request.data.get('root_cause') or '',
                status=request.data.get('status') or 'resolved',
                confirmation_pdf=pdf,
                execution_end=request.data.get('execution_end'),
                set_execution_end_now=str(
                    request.data.get('set_execution_end_now') or ''
                ).lower() in ('1', 'true', 'yes'),
                actor=request.user if getattr(request.user, 'is_authenticated', False) else None,
            )
        except DRFValidationError as exc:
            detail = exc.detail
            if isinstance(detail, dict):
                msg = next(iter(detail.values()), str(detail))
                if isinstance(msg, list):
                    msg = msg[0] if msg else str(detail)
            else:
                msg = str(detail)
            return Response({'detail': msg}, status=http_status.HTTP_400_BAD_REQUEST)

        _bump_incidents_cache_version()
        incident.refresh_from_db()
        # Việc đã làm xong ngoài giờ mà chưa có phiếu OT → phiếu «OT ghi sau» (không đụng phiếu B1 Chưa bắt đầu)
        from app.services.ot_requests import queue_urgent_ticket
        queue_urgent_ticket('incident', incident.id, request.user, None)
        return Response(
            IncidentSerializer(incident, context={'request': request}).data,
            status=http_status.HTTP_200_OK,
        )

    # ─── Ảnh phiếu (bước Ghi nhận) = WorkPhoto chung với Bảng công việc (services/incident_photos.py) ───
    # Ghi ảnh cần Tạo HOẶC Sửa (người tiếp nhận thường chỉ có quyền Tạo) — kiểm trong action.
    module_action_map = {'photos': 'view', 'delete_photo': 'view', 'photo_file': 'view'}

    def _can_write_photos(self, user):
        return any(
            user_has_module_action(user, module, act)
            for module in self.write_modules
            for act in ('create', 'edit')
        )

    def _photo_payload(self, request, incident, photo):
        from app.services.incident_photos import PHASE_GROUP, can_delete
        from app.staff_task_views import _serialize_photo
        data = _serialize_photo(photo)
        data['group'] = PHASE_GROUP.get(photo.phase, 'during')
        data['can_delete'] = can_delete(request.user, photo, incident)
        return data

    @action(detail=True, methods=['get', 'post'], url_path='photos')
    def photos(self, request, pk=None):
        """GET = ảnh của phiếu (phiếu, Bảng công việc, Telegram); POST {phase, file} = thêm ảnh (mặc định Trước)."""
        from app.services import incident_photos
        from app.services.staff_task_service import StaffTaskError
        incident = self.get_object()
        if request.method == 'POST':
            if not self._can_write_photos(request.user):
                return Response({'detail': 'Bạn không có quyền thêm ảnh sự cố.'}, status=http_status.HTTP_403_FORBIDDEN)
            uploaded = request.FILES.get('file')
            if uploaded is None:
                return Response({'detail': 'Chọn một ảnh.'}, status=http_status.HTTP_400_BAD_REQUEST)
            try:
                photo = incident_photos.add_photo(
                    request.user, incident,
                    phase=(request.data.get('phase') or 'before').strip(),
                    uploaded=uploaded,
                    caption=request.data.get('caption') or '',
                )
            except StaffTaskError as exc:
                return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
            return Response(self._photo_payload(request, incident, photo), status=http_status.HTTP_201_CREATED)
        return Response([self._photo_payload(request, incident, p) for p in incident_photos.list_photos(incident)])

    @action(detail=True, methods=['delete'], url_path=r'photos/(?P<photo_id>[0-9]+)')
    def delete_photo(self, request, pk=None, photo_id=None):
        from app.services import incident_photos
        from app.services.staff_task_service import StaffTaskError
        incident = self.get_object()
        if not self._can_write_photos(request.user):
            return Response({'detail': 'Bạn không có quyền xóa ảnh sự cố.'}, status=http_status.HTTP_403_FORBIDDEN)
        photo = incident_photos.list_photos(incident).filter(pk=photo_id).first()
        if photo is None:
            return Response({'detail': 'Không có ảnh.'}, status=http_status.HTTP_404_NOT_FOUND)
        try:
            incident_photos.delete_photo(request.user, photo, incident)
        except StaffTaskError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_403_FORBIDDEN)
        return Response(status=http_status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path=r'photos/(?P<photo_id>[0-9]+)/file')
    def photo_file(self, request, pk=None, photo_id=None):
        from django.http import FileResponse
        from app.services import incident_photos
        incident = self.get_object()
        photo = incident_photos.list_photos(incident).filter(pk=photo_id).first()
        image = None
        if photo is not None:
            image = photo.thumb if request.query_params.get('variant') == 'thumb' and photo.thumb else photo.file
        try:
            path = image.path if image else None
        except Exception:
            path = None
        if not path or not os.path.isfile(path):
            raise Http404('Không có ảnh')
        response = FileResponse(open(path, 'rb'), content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=3600'
        return response

    @action(detail=True, methods=['get'], url_path='confirmation-pdf')
    def confirmation_pdf(self, request, pk=None):
        """Serve biên bản PDF qua JWT — ổn định hơn mở /media/ trực tiếp."""
        import mimetypes
        from django.http import FileResponse, Http404

        incident = self.get_object()
        pdf_file = getattr(incident, 'customer_confirmation_pdf', None)
        if not pdf_file:
            raise Http404('Chưa có biên bản xác nhận')

        try:
            file_path = pdf_file.path
        except Exception as exc:
            raise Http404('Chưa có biên bản xác nhận') from exc

        if not os.path.isfile(file_path):
            logger.warning(
                'Incident confirmation PDF missing on disk: incident=%s path=%s',
                pk, file_path,
            )
            raise Http404('Không tìm thấy file trên server')

        from .project_document_utils import safe_content_type

        # File cũ tải lên trước khi kiểm %PDF có thể là HTML / SVG → octet-stream + tải xuống
        content_type = safe_content_type(file_path)
        inline = str(request.query_params.get('inline') or '1').lower() in ('1', 'true', 'yes')
        response = FileResponse(open(file_path, 'rb'), content_type=content_type)
        filename = os.path.basename(file_path) or 'bien-ban-xac-nhan.pdf'
        disposition = 'inline' if inline and content_type == 'application/pdf' else 'attachment'
        response['Content-Disposition'] = f'{disposition}; filename="{filename}"'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Cache-Control'] = 'private, max-age=3600'
        return response

    @action(detail=True, methods=['get', 'put'], url_path='daily-staffing')
    def daily_staffing(self, request, pk=None):
        """Proxy Phân công theo ngày → linked PersonnelTask (reuse staffing service)."""
        from app.services.incident_workflow import get_linked_personnel_task, upsert_personnel_task_from_incident
        from app.services.personnel_task_daily_staffing import (
            bulk_set_task_daily_staffing,
            get_task_daily_staffing,
        )

        incident = self.get_object()
        task = get_linked_personnel_task(incident)
        if task is None:
            if request.method.lower() == 'get':
                return Response({
                    'days': [],
                    'summary': {
                        'staffing_mode': 'assignment_only',
                        'min_headcount': None,
                        'max_headcount': None,
                        'total_person_days': 0,
                        'by_date': {},
                        'by_date_person_days': {},
                    },
                })
            # PUT trước khi có PT: tạo PT tối thiểu nếu đã có leader
            if not incident.leader_id and not incident.execution_start:
                return Response(
                    {'detail': 'Cần phân công Người phụ trách trước khi lưu lưới ngày'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
            task = upsert_personnel_task_from_incident(
                incident,
                created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
            )

        if request.method.lower() == 'get':
            date_from = request.query_params.get('date_from')
            date_to = request.query_params.get('date_to')
            parsed_from = None
            parsed_to = None
            if date_from:
                try:
                    from datetime import date as date_cls
                    parsed_from = date_cls.fromisoformat(str(date_from)[:10])
                except ValueError:
                    pass
            if date_to:
                try:
                    from datetime import date as date_cls
                    parsed_to = date_cls.fromisoformat(str(date_to)[:10])
                except ValueError:
                    pass
            return Response(get_task_daily_staffing(task, date_from=parsed_from, date_to=parsed_to))

        days = request.data.get('days')
        if days is None:
            return Response({'detail': 'days is required'}, status=http_status.HTTP_400_BAD_REQUEST)
        payload = bulk_set_task_daily_staffing(
            task,
            days=days if isinstance(days, list) else [],
            created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
        )
        try:
            from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version
            bump_dashboard_schedule_cache_version()
        except Exception:
            pass
        try:
            from app.services.staff_task_service import sync_source
            sync_source('incident', incident.pk)
        except Exception:
            logger.exception('sync staff task after incident staffing')
        return Response(payload)

    @action(detail=True, methods=['post'])
    def transfer(self, request, pk=None):
        """
        Legacy chuyển giao — map sang bước Phân công (assign_work).
        Giữ endpoint để tương thích UI/API cũ.
        """
        from app.services.incident_workflow import assign_incident_work
        from rest_framework.exceptions import ValidationError as DRFValidationError

        from app.services.technician_work_access import is_technician_role
        incident = self.get_object()
        to_user_id = request.user.id if is_technician_role(request.user) else (
            request.data.get('to_user_id') or request.data.get('leader_id')
        )
        if not to_user_id:
            return Response({'detail': 'to_user_id is required'}, status=http_status.HTTP_400_BAD_REQUEST)

        try:
            result = assign_incident_work(
                incident,
                leader_id=to_user_id,
                execution_start=request.data.get('execution_date') or request.data.get('execution_start'),
                execution_end=request.data.get('execution_end') or request.data.get('end_date'),
                user_ids=request.data.get('user_ids') or [to_user_id],
                days=request.data.get('days'),
                reason=request.data.get('reason') or '',
                work_progress=request.data.get('work_progress') or '',
                status=request.data.get('status') or 'pending',
                actor=request.user if getattr(request.user, 'is_authenticated', False) else None,
            )
        except DRFValidationError as exc:
            detail = exc.detail
            if isinstance(detail, dict):
                msg = next(iter(detail.values()), str(detail))
                if isinstance(msg, list):
                    msg = msg[0] if msg else str(detail)
            else:
                msg = str(detail)
            return Response({'detail': msg}, status=http_status.HTTP_400_BAD_REQUEST)

        _bump_incidents_cache_version()
        return Response({
            'message': 'Transfer successful',
            'transfer_id': None,
            'incident_id': result['incident_id'],
            'personnel_task_id': result.get('personnel_task_id'),
            'execution_date': result.get('execution_start'),
            'from_user_id': None,
            'from_user_name': None,
            'to_user_id': result.get('leader_id'),
            'to_user_name': result.get('leader_name'),
            'status': result.get('status'),
            'stays_on': 'incidents',
            'also_visible_on': 'assignments_incidents',
        }, status=http_status.HTTP_201_CREATED)


# =====================================================
# REPAIR MODULE VIEWSET
# =====================================================

REVENUE_RECOGNIZED_STATUSES = ('completed', 'returned')


def _is_revenue_only(request):
    return str(request.query_params.get('revenue_only', '')).lower() in ('1', 'true', 'yes')


def _annotate_repair_revenue(qs):
    """Doanh thu = phiếu có chi phí thực tế và đã ghi nhận ngày trả, hoặc đã hoàn thành/trả.

    Phiếu đã xong nhưng chưa nhập ngày trả vẫn được tính đến hiện tại.
    Ngày ghi nhận: ngày trả thực tế → ngày dự kiến → lần cập nhật gần nhất.
    """
    return qs.filter(actual_cost__gt=0).filter(
        Q(actual_return_date__isnull=False) | Q(status__in=REVENUE_RECOGNIZED_STATUSES)
    ).annotate(
        revenue_date=Coalesce('actual_return_date', 'expected_return_date', 'updated_at')
    )


def _apply_return_date_range(qs, request, date_field):
    return_start_date = request.query_params.get('return_start_date') or request.query_params.get('actual_return_start_date')
    if return_start_date:
        qs = qs.filter(**{f'{date_field}__date__gte': return_start_date})
    return_end_date = request.query_params.get('return_end_date') or request.query_params.get('actual_return_end_date')
    if return_end_date:
        qs = qs.filter(**{f'{date_field}__date__lte': return_end_date})
    return qs


class RepairViewSet(StrictPaginationMixin, viewsets.ModelViewSet):
    # Lọc ?customer= / ?customer_group= (customer_filters.py)
    customer_filter = ('repair', None)
    filter_backends = with_customer_filter()
    queryset = Repair.objects.select_related(
        'equipment', 'equipment__building', 'equipment__system_type',
        'created_by', 'linked_incident', 'linked_maintenance', 'leader',
    ).prefetch_related('daily_staffing__user').all().order_by('-receive_date', '-created_at')
    serializer_class = RepairSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('repairs', 'repairs_revenue')
    parser_classes = (JSONParser, MultiPartParser, FormParser)
    filterset_fields = ['warranty_status', 'is_chargeable', 'status']
    search_fields = ['model', 'serial_number', 'description', 'equipment_name', 'code_row__code']
    pagination_class = LargeResultsPagination

    def get_serializer_class(self):
        if self.action == 'list' and not _wants_full_payload(self.request):
            return RepairListSerializer
        return RepairSerializer
    
    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def list(self, request, *args, **kwargs):
        cache_key = None
        try:
            cache_ttl = int(request.query_params.get('cache_ttl') or 0)
        except Exception:
            cache_ttl = 0
        if cache_ttl > 0 and not _wants_full_payload(request):
            try:
                full_path = request.get_full_path()
            except Exception:
                full_path = '/repairs/'
            cache_key = f"mo:repairs:{request.user.id}:{getattr(request.user, 'role', '')}:v{_repairs_cache_version()}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        if _wants_full_payload(request):
            resp = super().list(request, *args, **kwargs)
        else:
            resp = _serialize_list_with_users_map(self, self.get_queryset())

        if cache_ttl > 0 and cache_key and not _wants_full_payload(request):
            _cache_set_safe(cache_key, resp.data, timeout=cache_ttl)
        return resp
    
    def get_queryset(self):
        if self.action == 'list' and not _wants_full_payload(self.request):
            queryset = _repair_list_queryset()
        else:
            queryset = super().get_queryset()

        # FAB / deep-link: lọc đúng 1 phiếu sửa chữa
        focus_id = self.request.query_params.get('id') or self.request.query_params.get('task_id')
        if focus_id not in (None, ''):
            try:
                queryset = queryset.filter(pk=int(focus_id))
            except (TypeError, ValueError):
                queryset = queryset.none()
        
        # Filter by receive_date range if provided
        # Hỗ trợ alias param ngày cho FE cũ/mới
        # - start_date/end_date (chuẩn)
        # - receive_date_from/receive_date_to (legacy)
        # Dùng __date: FE gửi YYYY-MM-DD; so sánh DateTime trực tiếp sẽ cắt tại 00:00.
        start_date = self.request.query_params.get('start_date') or self.request.query_params.get('receive_date_from')
        end_date = self.request.query_params.get('end_date') or self.request.query_params.get('receive_date_to')
        if start_date:
            queryset = queryset.filter(receive_date__date__gte=start_date)
        if end_date:
            queryset = queryset.filter(receive_date__date__lte=end_date)

        # Lịch công tác: chồng lấn khoảng hiệu lực
        # receive → actual_return | expected_return | receive (khớp Dashboard schedule-today)
        active_from = (
            self.request.query_params.get('active_from')
            or self.request.query_params.get('schedule_from')
        )
        active_to = (
            self.request.query_params.get('active_to')
            or self.request.query_params.get('schedule_to')
        )
        if active_from or active_to:
            from datetime import date as date_cls
            from datetime import datetime as datetime_cls
            from datetime import time as time_cls
            from django.db.models.functions import Coalesce
            from django.utils import timezone as dj_tz

            def _bound(raw, end_of_day=False):
                try:
                    d = date_cls.fromisoformat(str(raw)[:10])
                except (TypeError, ValueError):
                    return None
                t = time_cls(23, 59, 59, 999999) if end_of_day else time_cls.min
                dt = datetime_cls.combine(d, t)
                if dj_tz.is_naive(dt):
                    dt = dj_tz.make_aware(dt, dj_tz.get_current_timezone())
                return dt

            queryset = queryset.annotate(
                _schedule_effective_end=Coalesce(
                    'actual_return_date',
                    'expected_return_date',
                    'receive_date',
                )
            )
            to_dt = _bound(active_to, end_of_day=True) if active_to else None
            from_dt = _bound(active_from, end_of_day=False) if active_from else None
            if to_dt is not None:
                queryset = queryset.filter(receive_date__lte=to_dt)
            if from_dt is not None:
                queryset = queryset.filter(_schedule_effective_end__gte=from_dt)

        status_param = self.request.query_params.get('status')
        if status_param:
            queryset = queryset.filter(status=status_param)
        status_in = self.request.query_params.get('status_in')
        if status_in:
            statuses = [x.strip() for x in str(status_in).split(',') if x.strip()]
            if statuses:
                queryset = queryset.filter(status__in=statuses)

        # Thẻ "cần xử lý" (Quá hạn, Chưa giao người, …) — cùng luật với kpi-summary
        attention = self.request.query_params.get('attention')
        if attention:
            from app.services.incidents_repairs_kpi import filter_repairs_attention
            queryset = filter_repairs_attention(queryset, attention)

        # Filter by các trường được tạo ban đầu (tự nhập)
        building_name = self.request.query_params.get('building_name')
        if building_name:
            queryset = queryset.filter(building_name__icontains=building_name)
        
        system_type_name = self.request.query_params.get('system_type_name')
        if system_type_name:
            queryset = queryset.filter(system_type_name__icontains=system_type_name)
        
        equipment_name = self.request.query_params.get('equipment_name')
        if equipment_name:
            queryset = queryset.filter(equipment_name__icontains=equipment_name)
        
        # Tiêu đề dùng DRF SearchFilter (param 'search') - search_fields = ['model', 'serial_number', 'description']

        # Filter by model và serial_number
        model = self.request.query_params.get('model')
        if model:
            queryset = queryset.filter(model__icontains=model)
        
        serial_number = self.request.query_params.get('serial_number')
        if serial_number:
            queryset = queryset.filter(serial_number__icontains=serial_number)

        # Nơi sửa chữa: at_company / at_site (Sửa tại công trình)
        repair_location = self.request.query_params.get('repair_location')
        if repair_location:
            queryset = queryset.filter(repair_location=repair_location)

        # Người phụ trách (thanh lọc danh sách) — id hồ sơ nhân viên
        leader_param = self.request.query_params.get('leader')
        if leader_param and str(leader_param).isdigit():
            queryset = queryset.filter(leader_id=int(leader_param))

        # Doanh thu: có chi phí, và đã có ngày trả hoặc đã hoàn thành/trả (tính đến hiện tại).
        # Năm / tháng của doanh thu theo ngày ghi nhận doanh thu (không theo ngày nhận phiếu),
        # để phiếu nhận cuối năm trả đầu năm sau tính vào năm sau — khớp revenue-summary.
        revenue_only = _is_revenue_only(self.request)
        operating_year = self.request.query_params.get('operating_year')
        if operating_year and not revenue_only:
            try:
                queryset = queryset.filter(receive_date__year=int(operating_year))
            except (ValueError, TypeError):
                pass

        if revenue_only:
            queryset = _annotate_repair_revenue(queryset)
            queryset = _apply_year_month_on_field(queryset, self.request, 'revenue_date')
            queryset = _apply_return_date_range(queryset, self.request, 'revenue_date')
            queryset = queryset.order_by('-revenue_date', '-id')
        else:
            queryset = _apply_return_date_range(queryset, self.request, 'actual_return_date')

        from app.services.technician_work_access import filter_repairs_queryset_for_user
        return filter_repairs_queryset_for_user(queryset, self.request.user)

    @action(detail=False, methods=['get'], url_path='kpi-summary')
    def kpi_summary(self, request):
        """KPI nhẹ Sửa chữa — đếm theo status trong kỳ + `attention` tồn đọng mọi thời điểm
        (khớp `?attention=` của danh sách)."""
        from app.services.incidents_repairs_kpi import repair_attention_counts
        from app.services.technician_work_access import filter_repairs_queryset_for_user
        base = filter_repairs_queryset_for_user(Repair.objects.all(), request.user)
        qs = _apply_year_month_on_field(base, request, 'receive_date')
        by_status = _status_counts(qs)
        total = sum(by_status.values())
        return Response({
            'total': total,
            'by_status': by_status,
            'attention': repair_attention_counts(base),
        })

    @action(detail=False, methods=['get'], url_path='revenue-summary')
    def revenue_summary(self, request):
        """
        Doanh thu sửa chữa theo **ngày ghi nhận doanh thu** (`revenue_date`, cùng luật danh sách
        `?revenue_only=1`). Ngoài tổng kỳ trả thêm:
        - `by_month`: 12 tháng của năm (theo bộ lọc công trình / hệ thống / thiết bị, bỏ lọc tháng);
        - `previous`: cùng kỳ năm trước; `by_location`: tại công ty / tại công trình;
        - `pipeline`: phiếu thu phí đang mở (chi phí dự kiến) — doanh thu sắp có;
        - `missing_cost`: phiếu thu phí đã xong chưa nhập chi phí thực tế (thất thu nếu quên).
        """
        from app.services.incidents_repairs_kpi import repair_no_cost_q, repair_open_q
        from app.services.technician_work_access import filter_repairs_queryset_for_user

        base = filter_repairs_queryset_for_user(Repair.objects.all(), request.user)
        building_name = request.query_params.get('building_name')
        if building_name:
            base = base.filter(building_name__icontains=building_name)
        system_type_name = request.query_params.get('system_type_name')
        if system_type_name:
            base = base.filter(system_type_name__icontains=system_type_name)
        equipment_name = request.query_params.get('equipment_name')
        if equipment_name:
            base = base.filter(equipment_name__icontains=equipment_name)

        revenue = _annotate_repair_revenue(base)
        queryset = _apply_year_month_on_field(revenue, request, 'revenue_date')
        queryset = _apply_return_date_range(queryset, request, 'revenue_date')

        summary = queryset.aggregate(total_cost=Sum('actual_cost'), count=Count('id'))
        count = summary.get('count') or 0
        total_cost = summary.get('total_cost') or 0
        top_buildings = list(
            queryset.exclude(building_name__isnull=True)
            .exclude(building_name__exact='')
            .values('building_name')
            .annotate(count=Count('id'), total_cost=Sum('actual_cost'))
            .order_by('-total_cost', 'building_name')[:5]
        )
        by_location = {
            (row['repair_location'] or 'unknown'): {
                'count': row['count'], 'total_cost': row['total_cost'] or 0,
            }
            for row in queryset.values('repair_location').annotate(
                count=Count('id'), total_cost=Sum('actual_cost')
            )
        }

        year = None
        try:
            year = int(request.query_params.get('operating_year') or request.query_params.get('year') or 0) or None
        except (TypeError, ValueError):
            year = None
        month = None
        try:
            month = int(request.query_params.get('month') or 0) or None
        except (TypeError, ValueError):
            month = None
        if month is not None and not 1 <= month <= 12:
            month = None

        by_month = []
        previous = None
        if year:
            month_rows = {
                row['m']: row
                for row in revenue.filter(revenue_date__year=year)
                .annotate(m=ExtractMonth('revenue_date'))
                .values('m')
                .annotate(count=Count('id'), total_cost=Sum('actual_cost'))
            }
            by_month = [
                {
                    'month': m,
                    'count': (month_rows.get(m) or {}).get('count') or 0,
                    'total_cost': (month_rows.get(m) or {}).get('total_cost') or 0,
                }
                for m in range(1, 13)
            ]
            prev_qs = revenue.filter(revenue_date__year=year - 1)
            if month:
                prev_qs = prev_qs.filter(revenue_date__month=month)
            prev = prev_qs.aggregate(total_cost=Sum('actual_cost'), count=Count('id'))
            previous = {
                'year': year - 1,
                'month': month,
                'count': prev.get('count') or 0,
                'total_cost': prev.get('total_cost') or 0,
            }

        pipeline = base.filter(repair_open_q(), is_chargeable=True).aggregate(
            count=Count('id'), estimated=Sum('estimated_cost')
        )
        missing = base.filter(repair_no_cost_q()).count()

        return Response({
            'count': count,
            'total_cost': total_cost,
            'by_building': [
                {
                    'building_name': row['building_name'],
                    'count': row['count'],
                    'total_cost': row['total_cost'] or 0,
                }
                for row in top_buildings
            ],
            'by_location': by_location,
            'by_month': by_month,
            'previous': previous,
            'pipeline': {
                'count': pipeline.get('count') or 0,
                'estimated': pipeline.get('estimated') or 0,
            },
            'missing_cost': missing,
        })

    @action(detail=False, methods=['get'], url_path='revenue-filter-options')
    def revenue_filter_options(self, request):
        queryset = self.get_queryset()
        if not _is_revenue_only(request):
            queryset = _annotate_repair_revenue(queryset)
        building_names = list(
            queryset.exclude(building_name__isnull=True)
            .exclude(building_name__exact='')
            .values_list('building_name', flat=True)
            .distinct()
            .order_by('building_name')
        )
        system_type_names = list(
            queryset.exclude(system_type_name__isnull=True)
            .exclude(system_type_name__exact='')
            .values_list('system_type_name', flat=True)
            .distinct()
            .order_by('system_type_name')
        )
        equipment_names = list(
            queryset.exclude(equipment_name__isnull=True)
            .exclude(equipment_name__exact='')
            .values_list('equipment_name', flat=True)
            .distinct()
            .order_by('equipment_name')
        )

        return Response({
            'building_names': building_names,
            'system_type_names': system_type_names,
            'equipment_names': equipment_names,
        })
    
    def retrieve(self, request, *args, **kwargs):
        """Dọn path ảnh trong DB nếu file không còn trên disk (thường gặp sau deploy)."""
        instance = self.get_object()
        cleared_fields = []
        for field in REPAIR_IMAGE_FIELDS:
            image = getattr(instance, field, None)
            if not image or not getattr(image, 'name', None):
                continue
            try:
                missing = not os.path.isfile(image.path)
            except Exception:
                missing = True
            if missing:
                cleared_fields.append(field)
                setattr(instance, field, None)
        if cleared_fields:
            instance.save(update_fields=cleared_fields)
        return super().retrieve(request, *args, **kwargs)
    
    def perform_create(self, serializer):
        """Auto-set created_by and calculate warranty status"""
        if request_updates_overtime_fields(self.request.data):
            assert_can_manage_overtime(self.request.user)
        from app.services.technician_work_access import is_technician_role
        extra = {'leader': self.request.user} if is_technician_role(self.request.user) else {}
        repair = serializer.save(created_by=self.request.user, **extra)
        # Recalculate warranty status if conditions met
        if repair.warranty_status == 'unknown' and repair.warranty_start_date and repair.warranty_period_months:
            repair.warranty_status = repair.calculate_warranty_status()
            repair.save(update_fields=['warranty_status'])
        self._apply_staffing_from_request(repair)
        # Mã SC-<viết tắt công trình>-YY-STT — cấp ngay để response có mã (signal on_commit là dự phòng).
        from app.services.repair_code import ensure_code
        ensure_code(repair.id)
        from app.services.ot_requests import queue_urgent_ticket
        queue_urgent_ticket('repair', repair.id, self.request.user, self.request.data.get('execution_mode'))

    def _apply_staffing_from_request(self, repair):
        """Phân công theo ngày (days) + đồng bộ assigned_to_ids — dùng cho cả tạo và sửa phiếu."""
        request_data = self.request.data
        if 'days' not in request_data and 'assigned_to_ids' not in request_data:
            return
        from app.services.repair_daily_staffing import (
            apply_days_or_seed_from_assigned_ids,
            parse_days_payload,
        )
        days_raw = request_data.get('days') if 'days' in request_data else None
        if isinstance(days_raw, list) and len(days_raw) == 1 and isinstance(days_raw[0], str):
            days_raw = days_raw[0]
        days_payload = parse_days_payload(days_raw) if 'days' in request_data else None
        assigned_ids = repair.assigned_to_ids if 'assigned_to_ids' in request_data else None
        apply_days_or_seed_from_assigned_ids(
            repair,
            days=days_payload,
            assigned_ids=assigned_ids,
            created_by=self.request.user if getattr(self.request.user, 'is_authenticated', False) else None,
        )
        repair.refresh_from_db()
        # Prefetch cũ sẽ lệch sau khi ghi lại daily staffing
        prefetched = getattr(repair, '_prefetched_objects_cache', None)
        if isinstance(prefetched, dict):
            prefetched.pop('daily_staffing', None)
        try:
            from app.services.staff_task_service import sync_source
            sync_source('repair', repair.pk)
        except Exception:
            logger.exception('sync staff task after repair staffing')

    def perform_update(self, serializer):
        """Handle image deletion when delete flag is sent"""
        if request_updates_overtime_fields(self.request.data):
            assert_can_manage_overtime(self.request.user)
        instance = serializer.instance
        old_status = instance.status
        validated = serializer.validated_data
        request_data = self.request.data

        for field, delete_key in [
            ('before_image', 'delete_before_image'),
            ('before_image_2', 'delete_before_image_2'),
            ('before_image_3', 'delete_before_image_3'),
            ('after_image', 'delete_after_image'),
            ('after_image_2', 'delete_after_image_2'),
            ('after_image_3', 'delete_after_image_3'),
        ]:
            delete_val = request_data.get(delete_key)
            if isinstance(delete_val, list):
                delete_val = delete_val[0] if delete_val else None
            if delete_val is not None and str(delete_val).strip().lower() == 'true':
                img = getattr(instance, field, None)
                if img:
                    img.delete(save=False)
                setattr(instance, field, None)
                validated[field] = None

        from app.services.technician_work_access import is_technician_role
        if is_technician_role(self.request.user):
            validated['leader'] = self.request.user
        repair = serializer.save()
        new_status = repair.status
        if new_status != 'cancelled':
            # Đang mở: B1 theo chế độ thực hiện; đã xong: chỉ «OT ghi sau» (việc làm xong ngoài giờ chưa có phiếu OT)
            from app.services.ot_requests import queue_urgent_ticket
            mode = request_data.get('execution_mode') if new_status not in ('completed', 'returned') else None
            queue_urgent_ticket('repair', repair.id, self.request.user, mode)
        # Phiếu chuyển sang hoàn thành / trả mà chưa nhập ngày trả: signal work_completion đã đặt «Hoàn thành lúc»
        # = giờ sớm hơn giữa bây giờ và ngày hẹn trả (xác nhận trễ không kéo dài lưới). Còn trống (vd. Đã trả
        # từ trạng thái xong cũ chưa có ngày) → ghi nhận đến thời điểm hiện tại như trước.
        if (
            old_status not in REVENUE_RECOGNIZED_STATUSES
            and new_status in REVENUE_RECOGNIZED_STATUSES
            and not repair.actual_return_date
        ):
            repair.actual_return_date = timezone.now()
            repair.save(update_fields=['actual_return_date'])
        if (
            old_status not in ('completed', 'returned')
            and new_status in ('completed', 'returned')
            and repair.equipment_asset_id
        ):
            try:
                from .services.warehouse_service import sync_asset_after_repair_completed
                sync_asset_after_repair_completed(repair)
            except Exception as exc:
                logger.warning('[repair] sync warehouse asset skipped: %s', exc)

        self._apply_staffing_from_request(repair)
        if old_status != 'returned' and new_status == 'returned':
            # Giờ trả khách không có cột riêng (người dùng chốt 2026-11-19: chỉ ghi nhật ký)
            try:
                ActivityLog.log(
                    action='update', module='repair', object_id=repair.pk,
                    object_name=repair.equipment_name or f'Phiếu sửa chữa #{repair.pk}',
                    description=REPAIR_RETURNED_LOG,
                )
            except Exception:
                logger.exception('log repair returned')

    # ─── Ảnh phiếu = WorkPhoto chung với Bảng công việc (services/repair_photos.py) ───

    module_action_map = {'photos': 'edit', 'delete_photo': 'edit', 'photo_file': 'view', 'returned_info': 'view'}

    def _photo_payload(self, request, repair, photo):
        from app.services.repair_photos import PHASE_GROUP, can_delete
        from app.staff_task_views import _serialize_photo
        data = _serialize_photo(photo)
        data['group'] = PHASE_GROUP.get(photo.phase, 'during')
        data['can_delete'] = can_delete(request.user, photo, repair)
        return data

    @action(detail=True, methods=['get', 'post'], url_path='photos')
    def photos(self, request, pk=None):
        """GET = ảnh của phiếu (mọi nguồn: phiếu, Bảng công việc, Telegram); POST {phase, file} = thêm ảnh."""
        from app.services import repair_photos
        from app.services.staff_task_service import StaffTaskError
        repair = self.get_object()
        if request.method == 'POST':
            uploaded = request.FILES.get('file')
            if uploaded is None:
                return Response({'detail': 'Chọn một ảnh.'}, status=http_status.HTTP_400_BAD_REQUEST)
            try:
                photo = repair_photos.add_photo(
                    request.user, repair,
                    phase=(request.data.get('phase') or 'during').strip(),
                    uploaded=uploaded,
                    caption=request.data.get('caption') or '',
                )
            except StaffTaskError as exc:
                return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
            return Response(self._photo_payload(request, repair, photo), status=http_status.HTTP_201_CREATED)
        rows = [self._photo_payload(request, repair, p) for p in repair_photos.list_photos(repair)]
        # Ảnh cột cũ chưa chuyển (migrate_repair_photos) — chỉ xem, tải qua image/<field>/
        for field, phase in repair_photos.LEGACY_FIELDS:
            image = getattr(repair, field, None)
            if image and getattr(image, 'name', None):
                rows.append({
                    'id': f'legacy-{field}', 'legacy': True, 'field': field, 'phase': phase,
                    'group': repair_photos.PHASE_GROUP[phase], 'caption': 'Ảnh phiếu (bản cũ)',
                    'uploaded_by_name': getattr(repair.created_by, 'full_name', '') or '',
                    'taken_at': None, 'work_date': None, 'can_delete': False,
                })
        return Response(rows)

    @action(detail=True, methods=['delete'], url_path=r'photos/(?P<photo_id>[0-9]+)')
    def delete_photo(self, request, pk=None, photo_id=None):
        from app.services import repair_photos
        from app.services.staff_task_service import StaffTaskError
        repair = self.get_object()
        photo = repair_photos.list_photos(repair).filter(pk=photo_id).first()
        if photo is None:
            return Response({'detail': 'Không có ảnh.'}, status=http_status.HTTP_404_NOT_FOUND)
        try:
            repair_photos.delete_photo(request.user, photo, repair)
        except StaffTaskError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_403_FORBIDDEN)
        return Response(status=http_status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path=r'photos/(?P<photo_id>[0-9]+)/file')
    def photo_file(self, request, pk=None, photo_id=None):
        from django.http import FileResponse
        from app.services import repair_photos
        repair = self.get_object()
        photo = repair_photos.list_photos(repair).filter(pk=photo_id).first()
        image = None
        if photo is not None:
            image = photo.thumb if request.query_params.get('variant') == 'thumb' and photo.thumb else photo.file
        try:
            path = image.path if image else None
        except Exception:
            path = None
        if not path or not os.path.isfile(path):
            raise Http404('Không có ảnh')
        response = FileResponse(open(path, 'rb'), content_type='image/jpeg')
        response['Cache-Control'] = 'private, max-age=3600'
        return response

    @action(detail=True, methods=['get'], url_path='returned-info')
    def returned_info(self, request, pk=None):
        """Lần ghi nhận «Đã trả khách» gần nhất (nhật ký, giữ 90 ngày)."""
        repair = self.get_object()
        row = (
            ActivityLog.objects.filter(module='repair', object_id=str(repair.pk), description=REPAIR_RETURNED_LOG)
            .order_by('-timestamp').first()
        )
        if row is None:
            return Response({'returned_at': None, 'by': ''})
        return Response({
            'returned_at': timezone.localtime(row.timestamp).isoformat(),
            'by': row.user_display or '',
        })

    @action(detail=True, methods=['get'], url_path=r'image/(?P<field>[^/.]+)')
    def serve_image(self, request, pk=None, field=None):
        """Serve repair image via API (JWT auth) — ổn định hơn /media/ trực tiếp sau deploy."""
        import mimetypes
        from django.http import FileResponse, Http404

        if field not in REPAIR_IMAGE_FIELDS:
            return Response({'detail': 'Trường ảnh không hợp lệ.'}, status=http_status.HTTP_404_NOT_FOUND)

        repair = self.get_object()
        image_file = getattr(repair, field, None)
        if not image_file:
            raise Http404('Không có ảnh')

        try:
            file_path = image_file.path
        except Exception:
            raise Http404('Không có ảnh')

        if not os.path.isfile(file_path):
            logger.warning(
                'Repair image missing on disk: repair=%s field=%s path=%s media_root=%s',
                pk, field, file_path, settings.MEDIA_ROOT,
            )
            raise Http404('Không tìm thấy file ảnh trên server')

        content_type, _ = mimetypes.guess_type(file_path)
        response = FileResponse(
            open(file_path, 'rb'),
            content_type=content_type or 'application/octet-stream',
        )
        response['Cache-Control'] = 'private, max-age=3600'
        response['Access-Control-Allow-Origin'] = '*'
        return response
    
    @action(detail=False, methods=['get'], url_path='export')
    def export_report(self, request):
        """Export repairs report to Excel/CSV"""
        import csv
        from django.http import HttpResponse
        
        repairs = self.get_queryset()
        
        # Create HttpResponse with CSV header
        response = HttpResponse(content_type='text/csv; charset=utf-8-sig')
        response['Content-Disposition'] = 'attachment; filename="repairs_report.csv"'
        
        writer = csv.writer(response)
        writer.writerow([
            'ID', 'Thiết bị', 'Công trình', 'Hệ thống', 'Địa chỉ', 'Số điện thoại', 'Nơi sửa chữa',
            'Model', 'Serial Number',
            'Trạng thái bảo hành', 'Có tính phí', 'Chi phí dự kiến', 'Chi phí thực tế',
            'Ngày bắt đầu', 'Ngày kết thúc', 'Ngày hoàn thành',
            'Trạng thái', 'Người xử lý', 'Liên kết sự cố', 'Liên kết bảo trì',
            'Mô tả', 'Báo cáo kỹ thuật'
        ])
        
        def repair_location_display(repair):
            if repair.repair_location == 'at_company':
                return 'Sửa tại công ty'
            if repair.repair_location == 'at_site':
                return 'Sửa tại công trình'
            return ''
        
        assignee_ids = {
            int(uid)
            for repair in repairs
            for uid in (repair.assigned_to_ids or [])
            if str(uid).isdigit()
        }
        assignee_names = dict(
            User.objects.filter(id__in=assignee_ids).values_list('id', 'full_name')
        )

        for repair in repairs:
            writer.writerow([
                repair.id,
                (repair.equipment.name if repair.equipment else (repair.equipment_name or '')),
                (
                    repair.equipment.building.name
                    if repair.equipment and repair.equipment.building
                    else (repair.building_name or '')
                ),
                (
                    repair.equipment.system_type.name
                    if repair.equipment and repair.equipment.system_type
                    else (repair.system_type_name or '')
                ),
                repair.address or '',
                repair.phone or '',
                repair_location_display(repair),
                repair.model or '',
                repair.serial_number or '',
                repair.get_warranty_status_display(),
                'Có' if repair.is_chargeable else 'Không',
                str(repair.estimated_cost) if repair.estimated_cost else '',
                str(repair.actual_cost) if repair.actual_cost else '',
                repair.receive_date.strftime('%d/%m/%Y %H:%M') if repair.receive_date else '',
                repair.expected_return_date.strftime('%d/%m/%Y %H:%M') if repair.expected_return_date else '',
                repair.actual_return_date.strftime('%d/%m/%Y %H:%M') if repair.actual_return_date else '',
                repair.get_status_display(),
                ', '.join(
                    assignee_names.get(int(uid)) or ''
                    for uid in (repair.assigned_to_ids or [])
                    if str(uid).isdigit()
                ),
                repair.linked_incident.title if repair.linked_incident else '',
                f"MH-{repair.linked_maintenance.id}" if repair.linked_maintenance else '',
                repair.description or '',
                repair.technical_report or ''
            ])
        
        return response
    
    @action(detail=True, methods=['post'])
    def calculate_warranty(self, request, pk=None):
        """Manually trigger warranty status calculation"""
        repair = self.get_object()
        repair.warranty_status = repair.calculate_warranty_status()
        repair.save(update_fields=['warranty_status'])
        
        return Response({
            'id': repair.id,
            'warranty_status': repair.warranty_status,
            'warranty_status_display': repair.get_warranty_status_display()
        })


# =====================================================
# PROJECT MODULE VIEWSETS
# =====================================================

class ProjectViewSet(ProjectViewSetAccessMixin, viewsets.ModelViewSet):
    # Lọc ?customer= / ?customer_group= (customer_filters.py)
    customer_filter = ('project', None)
    filter_backends = with_customer_filter()
    queryset = Project.objects.select_related(
        'organization', 'building', 'created_by', 'project_manager',
        'accepted_by', 'closed_by'
    )
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    # Ghim / xem trước lịch là thao tác đọc, không cần quyền sửa dự án
    module_action_map = {
        'pin': 'view', 'validate_dependencies': 'view', 'schedule_preview': 'view',
        # Người phụ trách dự án ghi nhật ký kể cả khi ma trận không có Sửa dự án — kiểm ở can_write
        'daily_log_entry': 'view',
    }
    filterset_fields = ['organization', 'building', 'status', 'converted_to_maintenance', 'converted_to_warranty']
    search_fields = ['name', 'code', 'description', 'building_name', 'address', 'contact_person', 'contact_phone']

    def get_serializer_class(self):
        if self.action == 'list':
            return ProjectListSerializer
        return ProjectSerializer

    def get_queryset(self):
        from django.db.models import Case, Count, Exists, F, IntegerField, Max, Min, Value, When, Q as DjQ
        from app.services.project_access import filter_projects_queryset_for_user
        from app.services.project_planned_progress import SCHEDULE_STATUS_THRESHOLD
        from app.services.project_schema import apply_model_schema_hints

        queryset = apply_model_schema_hints(
            filter_projects_queryset_for_user(super().get_queryset(), self.request.user),
        )
        # FAB / deep-link chỉ áp dụng cho list — không dùng task_id trên detail actions
        # (vd. staffing-plan/?task_id=… lọc theo công việc, không phải pk dự án).
        if self.action == 'list':
            focus_id = self.request.query_params.get('id') or self.request.query_params.get('task_id')
            if focus_id not in (None, ''):
                try:
                    queryset = queryset.filter(pk=int(focus_id))
                except (TypeError, ValueError):
                    queryset = queryset.none()
            today = date.today()
            user_pins = UserProjectPin.objects.filter(
                user=self.request.user,
                project_id=OuterRef('pk'),
            )
            queryset = queryset.annotate(
                file_count=Count('files', distinct=True),
                _tasks_total=Count('tasks', distinct=True),
                _tasks_completed=Count('tasks', filter=DjQ(tasks__status='completed'), distinct=True),
                _tasks_overdue_open=Count(
                    'tasks',
                    filter=DjQ(tasks__due_date__lt=today) & ~DjQ(tasks__status='completed'),
                    distinct=True,
                ),
                _phase_start_date=Min('phases__start_date'),
                _item_start_date=Min('phases__items__start_date'),
                _task_start_date=Min('tasks__start_date'),
                _phase_finish_date=Max('phases__planned_end_date'),
                _item_finish_date=Max('phases__items__planned_end_date'),
                _task_finish_date=Max('tasks__due_date'),
                is_pinned=Exists(user_pins),
                _pinned_at=Subquery(user_pins.values('pinned_at')[:1]),
            )
            # Thẻ «Đã xong» của danh sách = Đã nghiệm thu + Đã đóng
            if self.request.query_params.get('status_group') == 'done':
                queryset = queryset.filter(status__in=('accepted', 'closed'))
            behind = self.request.query_params.get('behind_schedule')
            if behind in ('true', '1'):
                queryset = queryset.filter(
                    ~DjQ(status='planning'),
                    DjQ(overall_progress__lt=100),
                    overall_progress__lt=F('planned_progress') - SCHEDULE_STATUS_THRESHOLD,
                    _tasks_overdue_open__gt=0,
                )

            from app.services.construction_overview_kpi import PROJECT_DUE_FILTERS, filter_projects_due

            due = self.request.query_params.get('due')
            if due in PROJECT_DUE_FILTERS:
                queryset = filter_projects_due(queryset, due, today)

            queryset = _apply_project_period(queryset, self.request.query_params)

            # Chuông thông báo: chỉ lấy bản ghi mới sau mốc created_after, sort theo thời gian tạo
            created_after = _parse_created_after_param(self.request.query_params.get('created_after'))
            if created_after is not None:
                return queryset.filter(created_at__gt=created_after).order_by('-created_at')

            # Việc đang chạy lên đầu: Đang thực hiện → Chờ nghiệm thu → Lập kế hoạch → …
            status_order = Case(
                When(status='in_progress', then=Value(0)),
                When(status='pending_acceptance', then=Value(1)),
                When(status='planning', then=Value(2)),
                When(status='accepted', then=Value(3)),
                When(status='closed', then=Value(4)),
                When(status='cancelled', then=Value(5)),
                default=Value(6),
                output_field=IntegerField(),
            )
            queryset = queryset.annotate(_status_order=status_order).order_by(
                '-is_pinned', '-_pinned_at', '_status_order', '-created_at',
            )
        if self.action == 'retrieve':
            queryset = queryset.prefetch_related(
                Prefetch('phases', queryset=ProjectPhase.objects.prefetch_related('items')),
                'assignments',
            )
        return queryset

    @action(detail=True, methods=['post', 'delete'], url_path='pin')
    def pin(self, request, pk=None):
        """Pin or unpin a project for the current user only."""
        project = self.get_object()
        if request.method == 'POST':
            UserProjectPin.objects.get_or_create(user=request.user, project=project)
            return Response({'is_pinned': True})
        deleted, _ = UserProjectPin.objects.filter(user=request.user, project=project).delete()
        return Response({'is_pinned': False, 'deleted': bool(deleted)})

    def list(self, request, *args, **kwargs):
        try:
            response = super().list(request, *args, **kwargs)
        except Exception as exc:
            logger.exception('[ProjectViewSet.list] %s', exc)
            return Response(
                {
                    'detail': (
                        'Không tải được danh sách dự án. '
                        'Database chưa đồng bộ — chạy migration trên server: '
                        'python manage.py migrate app --noinput.'
                    ),
                },
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        # Cột «Cần chú ý»: việc quá hạn + cập nhật gần nhất của người làm (một lượt truy vấn cho cả trang)
        rows = response.data.get('results') if isinstance(response.data, dict) else response.data
        if rows:
            from app.services.project_overview import project_list_signals
            try:
                signals = project_list_signals([r['id'] for r in rows])
            except Exception:
                logger.exception('[ProjectViewSet.list] signals failed')
                signals = {}
            for r in rows:
                r['signals'] = signals.get(r['id'])
        return response

    @action(detail=True, methods=['get'])
    def dashboard(self, request, pk=None):
        """Project dashboard with statistics"""
        from app.services.project_schema import apply_project_task_schema_hints, schema_error_detail

        try:
            project = self.get_object()
        except Exception as exc:
            logger.exception('[ProjectViewSet.dashboard] get_object project=%s', pk)
            return Response(schema_error_detail(exc), status=http_status.HTTP_500_INTERNAL_SERVER_ERROR)

        try:
            phases = project.phases.all()
            items = ProjectItem.objects.filter(phase__project=project)
            tasks = apply_project_task_schema_hints(project.tasks.all())
            assignments = project.assignments.filter(status='active')
        
            # Statistics
            from app.services.project_planned_progress import (
                overdue_task_q,
                project_days_remaining,
                schedule_metrics,
            )
            schedule = schedule_metrics(project.overall_progress, project.planned_progress)

            stats = {
                'overall_progress': project.overall_progress,
                'planned_progress': project.planned_progress,
                'variance_percent': schedule['variance_percent'],
                'spi': schedule['spi'],
                'schedule_status': schedule['schedule_status'],
                'phases_total': phases.count(),
                'phases_completed': phases.filter(status='completed').count(),
                'items_total': items.count(),
                'items_completed': items.filter(status='completed').count(),
                # Công việc lá (việc cha chỉ là nhóm) — cùng định nghĩa services/project_overview.py
                'tasks_total': tasks.filter(subtasks__isnull=True).count(),
                'tasks_completed': tasks.filter(subtasks__isnull=True, status='completed').count(),
                'tasks_in_progress': tasks.filter(subtasks__isnull=True, status='in_progress').count(),
                'tasks_overdue': tasks.filter(subtasks__isnull=True).filter(overdue_task_q()).count(),
                'assignments_count': assignments.count(),
                # Âm = đã quá hạn kết thúc dự kiến
                'days_remaining': project_days_remaining(project),
            }

            from app.services.project_task_daily_staffing import build_project_staffing_plan
            resource = build_project_staffing_plan(project.id, read_only=True)
            resource_summary = resource.get('summary') or {}
            stats.update({
                'total_person_days': resource_summary.get('total_person_days') or 0,
                'tasks_with_daily_staffing': resource_summary.get('tasks_with_daily_staffing') or 0,
                'peak_headcount': resource_summary.get('peak_headcount'),
                'peak_date': resource_summary.get('peak_date'),
            })

            from app.services.project_earned_value import compute_earned_value
            evm = None
            try:
                evm = compute_earned_value(project.id)
                stats.update({
                    'bac': evm.bac,
                    'pv': evm.pv,
                    'ev': evm.ev,
                    'ac': evm.ac,
                    'evm_spi': evm.evm_spi,
                    'cpi': evm.cpi,
                    'sv': evm.sv,
                    'cv': evm.cv,
                    'evm_unit': evm.unit,
                })
            except Exception as evm_exc:
                logger.warning('[ProjectViewSet.dashboard] evm failed project=%s: %s', pk, evm_exc)

            # Sprint 6 — critical / delayed / milestone KPIs
            from django.db.models import Q

            today = date.today()
            leaf_tasks = apply_project_task_schema_hints(
                project.tasks.filter(subtasks__isnull=True)
            )
            critical_count = leaf_tasks.filter(is_critical=True).count()
            delayed_count = leaf_tasks.filter(overdue_task_q(today)).distinct().count()
            milestone_count = sum(
                1
                for t in leaf_tasks.only('start_date', 'due_date')
                if t.start_date and t.due_date and t.start_date == t.due_date
            )
            stats.update({
                'critical_count': critical_count,
                'delayed_count': delayed_count,
                'milestone_count': milestone_count,
            })

            # Phase breakdown
            phases_data = []
            for phase in phases:
                phase_items = items.filter(phase=phase)
                phases_data.append({
                    'id': phase.id,
                    'name': phase.name,
                    'progress': phase.progress_percent,
                    'planned_progress': phase.planned_progress,
                    'variance_percent': schedule_metrics(phase.progress_percent, phase.planned_progress)['variance_percent'],
                    'spi': schedule_metrics(phase.progress_percent, phase.planned_progress)['spi'],
                    'status': phase.status,
                    'items_total': phase_items.count(),
                    'items_completed': phase_items.filter(status='completed').count(),
                })
        
            return Response({
                'project': ProjectListSerializer(project).data,
                'stats': stats,
                'phases': phases_data,
                'earned_value': evm.to_dict() if evm else {},
            })
        except Exception as exc:
            logger.exception('[ProjectViewSet.dashboard] project=%s', pk)
            return Response(schema_error_detail(exc), status=http_status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=True, methods=['get'])
    def overview(self, request, pk=None):
        """Tab Tổng quan + dải tóm tắt: sức khỏe tiến độ, tình trạng công việc, cần xử lý,
        giai đoạn, ngày công, cập nhật gần đây (services/project_overview.py)."""
        from app.services.project_overview import build_project_overview

        return Response(build_project_overview(self.get_object()))

    @action(detail=True, methods=['get'], url_path='daily-log')
    def daily_log(self, request, pk=None):
        """Tab Nhật ký công trình: Công việc × ngày — người + ca từ lưới, ghi chú, ảnh
        (services/project_daily_log.py). ?from=&to= (≤ 186 ngày), ?task=, ?user=; `calendar` = ngày có dữ liệu cho lịch chọn ngày."""
        from app.services.project_daily_log import DailyLogError, build_daily_log, parse_range

        project = self.get_object()
        params = request.query_params
        try:
            start, end = parse_range(params.get('from'), params.get('to'), today=timezone.localdate())
            task_id = int(params['task']) if params.get('task') else None
            user_id = int(params['user']) if params.get('user') else None
        except DailyLogError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        except ValueError:
            return Response({'detail': 'Tham số không hợp lệ.'}, status=http_status.HTTP_400_BAD_REQUEST)
        from app.services.project_daily_log import can_write, log_calendar

        data = build_daily_log(project, start=start, end=end, task_id=task_id, user_id=user_id)
        data['can_write'] = can_write(request.user, project)
        data['calendar'] = log_calendar(project)
        return Response(data)

    @action(detail=True, methods=['put', 'patch'],
            url_path=r'daily-log/(?P<task_id>[0-9]+)/(?P<day>[0-9]{4}-[0-9]{2}-[0-9]{2})')
    def daily_log_entry(self, request, pk=None, task_id=None, day=None):
        """Ghi / sửa nhật ký một Công việc ngày `day`: {body?, done?} — chỉ người phụ trách dự án
        hoặc người có quyền Sửa dự án (services/project_daily_log.save_entry)."""
        from app.services.project_daily_log import DailyLogError, build_daily_log, save_entry

        project = self.get_object()
        try:
            work_date = date.fromisoformat(day)
        except ValueError:
            return Response({'detail': 'Ngày không hợp lệ.'}, status=http_status.HTTP_400_BAD_REQUEST)
        data = request.data
        body = data.get('body') if 'body' in data else None
        done = None
        if 'done' in data:
            raw = data.get('done')
            done = raw if isinstance(raw, bool) else str(raw).lower() in ('1', 'true', 'yes')
        try:
            save_entry(request.user, project, int(task_id), work_date, body=body, done=done)
        except PermissionError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_403_FORBIDDEN)
        except DailyLogError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        result = build_daily_log(project, start=work_date, end=work_date, task_id=int(task_id))
        entries = result['days'][0]['entries'] if result['days'] else []
        return Response(entries[0] if entries else {'task_id': int(task_id), 'date': day, 'body': '', 'done': False})

    @action(detail=True, methods=['get'])
    def team(self, request, pk=None):
        """Tab Nhân sự: phụ trách + nhóm + người trên lưới, ngày công đã làm / sắp tới
        (services/project_team.py)."""
        from app.services.project_team import build_project_team

        return Response(build_project_team(self.get_object()))

    @action(detail=True, methods=['get'], url_path='earned-value')
    def earned_value(self, request, pk=None):
        """Sprint 6 — PV, EV, AC, SPI, CPI (as_of supports schedule-derived PV)."""
        from app.services.project_earned_value import compute_earned_value

        project = self.get_object()
        as_of = request.query_params.get('as_of')
        parsed = None
        if as_of:
            try:
                parsed = date.fromisoformat(as_of)
            except ValueError:
                return Response(
                    {'detail': 'as_of must be ISO date YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        return Response(compute_earned_value(project.id, as_of=parsed).to_dict())

    @action(detail=True, methods=['get'], url_path='progress-series')
    def progress_series(self, request, pk=None):
        """Sprint 6 — S-curve / burndown / burnup time series."""
        from app.services.project_progress_series import compute_progress_series

        project = self.get_object()
        as_of = request.query_params.get('as_of')
        parsed = None
        if as_of:
            try:
                parsed = date.fromisoformat(as_of)
            except ValueError:
                return Response(
                    {'detail': 'as_of must be ISO date YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        points_raw = request.query_params.get('points', '24')
        try:
            points = max(2, min(int(points_raw), 90))
        except (TypeError, ValueError):
            points = 24
        return Response(compute_progress_series(project.id, as_of=parsed, points=points))

    @action(detail=True, methods=['get'], url_path='resource-utilization')
    def resource_utilization(self, request, pk=None):
        """Sprint 5 — weekly resource heatmap, overload flags, optional leveling preview."""
        from app.services.project_resource_utilization import compute_resource_utilization

        project = self.get_object()
        horizon = request.query_params.get('weeks', '12')
        try:
            horizon_weeks = max(1, min(int(horizon), 52))
        except (TypeError, ValueError):
            horizon_weeks = 12
        include_leveling = str(request.query_params.get('include_leveling', '')).lower() in (
            '1', 'true', 'yes',
        )
        return Response(compute_resource_utilization(
            project.id,
            horizon_weeks=horizon_weeks,
            include_leveling=include_leveling,
        ))

    @action(detail=True, methods=['get'], url_path='personnel-contribution')
    def personnel_contribution(self, request, pk=None):
        """Sprint 8 — nhân sự tham gia dự án (team + workspace assignees)."""
        import logging

        from app.services.project_personnel_contribution import compute_personnel_contribution

        logger = logging.getLogger(__name__)
        project = self.get_object()
        as_of = request.query_params.get('as_of')
        parsed = None
        if as_of:
            try:
                parsed = date.fromisoformat(as_of)
            except ValueError:
                return Response(
                    {'detail': 'as_of must be ISO date YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        try:
            return Response(compute_personnel_contribution(project.id, as_of=parsed))
        except Exception as exc:
            logger.exception('personnel_contribution failed project=%s', project.id)
            return Response(
                {'detail': f'personnel_contribution error: {exc}'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    @action(detail=True, methods=['get'], url_path='report-meta')
    def report_meta(self, request, pk=None):
        """Sprint 5 — meta/KPI only; WBS rows from wbs-tree/."""
        project = self.get_object()
        phases = project.phases.all()
        tasks = project.tasks.all()
        assignments = project.assignments.filter(status='active')

        from app.services.project_planned_progress import schedule_metrics
        schedule = schedule_metrics(project.overall_progress, project.planned_progress)

        stats = {
            'overall_progress': project.overall_progress,
            'planned_progress': project.planned_progress,
            'variance_percent': schedule['variance_percent'],
            'spi': schedule['spi'],
            'schedule_status': schedule['schedule_status'],
            'phases_total': phases.count(),
            'phases_completed': phases.filter(status='completed').count(),
            'tasks_total': tasks.count(),
            'tasks_completed': tasks.filter(status='completed').count(),
            'tasks_in_progress': tasks.filter(status='in_progress').count(),
            'tasks_overdue': tasks.filter(status='overdue').count(),
            'assignments_count': assignments.count(),
            'days_remaining': None,
        }
        if project.planned_end_date:
            delta = (project.planned_end_date - date.today()).days
            stats['days_remaining'] = delta if delta > 0 else 0

        return Response({
            'project': ProjectSerializer(project).data,
            'stats': stats,
            'generated_at': date.today().isoformat(),
            'wbs_source': f'/api/projects/{project.id}/wbs-tree/',
            'deprecated_full_report': f'/api/projects/{project.id}/full-report/',
        })

    @action(detail=True, methods=['get'], url_path='full-report')
    def full_report(self, request, pk=None):
        """
        Legacy export payload — DEPRECATED Sprint 5.
        Use GET wbs-tree/ for WBS body and GET dashboard/ or report-meta/ for KPI.
        """
        project = self.get_object()

        phases = project.phases.prefetch_related('items').order_by('order')
        tasks_qs = project.tasks.select_related('phase', 'item', 'created_by').prefetch_related('assignments__user').order_by('start_date', 'due_date', 'name')
        assignments = project.assignments.select_related('user').filter(status='active').order_by('role', 'user__full_name')

        today = date.today()

        # --- KPI ---
        all_tasks = project.tasks.all()
        tasks_total = all_tasks.count()
        tasks_completed = all_tasks.filter(status='completed').count()
        tasks_in_progress = all_tasks.filter(status='in_progress').count()
        tasks_overdue = all_tasks.filter(
            Q(status='overdue') | (Q(due_date__lt=today) & ~Q(status='completed'))
        ).count()

        days_remaining = None
        if project.planned_end_date:
            delta = (project.planned_end_date - today).days
            days_remaining = delta if delta > 0 else 0

        # --- Phases + Items ---
        phases_data = []
        for phase in phases:
            items_data = []
            for item in phase.items.order_by('order'):
                items_data.append({
                    'id': item.id,
                    'name': item.name,
                    'status': item.status,
                    'progress_percent': item.progress_percent,
                    'start_date': item.start_date,
                    'planned_end_date': item.planned_end_date,
                    'notes': item.notes or '',
                })
            phases_data.append({
                'id': phase.id,
                'name': phase.name,
                'status': phase.status,
                'progress_percent': phase.progress_percent,
                'weight': phase.weight,
                'start_date': phase.start_date,
                'planned_end_date': phase.planned_end_date,
                'items': items_data,
            })

        # --- Tasks grouped by status ---
        STATUS_LABELS = {
            'completed': 'Hoàn thành',
            'in_progress': 'Đang thực hiện',
            'overdue': 'Quá hạn',
            'pending': 'Chưa bắt đầu',
            'on_hold': 'Tạm dừng',
        }
        tasks_by_status = {}
        tasks_flat = []
        for task in tasks_qs:
            assignee_names = [a.user.full_name for a in task.assignments.all() if a.user]
            entry = {
                'id': task.id,
                'name': task.name,
                'priority': task.priority,
                'status': task.status,
                'phase_name': task.phase.name if task.phase else '',
                'item_name': task.item.name if task.item else '',
                'start_date': task.start_date,
                'due_date': task.due_date,
                'completed_date': task.completed_date,
                'progress_percent': task.progress_percent,
                'assignees': assignee_names,
                'notes': task.notes or '',
                'parent_task_id': task.parent_task_id,
            }
            tasks_flat.append(entry)
            status_key = task.status
            if task.due_date and task.due_date < today and task.status != 'completed':
                status_key = 'overdue'
            tasks_by_status.setdefault(status_key, []).append(entry)

        tasks_grouped = [
            {'status': k, 'label': STATUS_LABELS.get(k, k), 'tasks': v}
            for k, v in tasks_by_status.items()
        ]
        # Sắp xếp: overdue trước, completed sau
        order_map = {'overdue': 0, 'in_progress': 1, 'pending': 2, 'on_hold': 3, 'completed': 4}
        tasks_grouped.sort(key=lambda g: order_map.get(g['status'], 9))

        # --- Assignments (nhân sự) ---
        ROLE_LABELS = dict(ProjectAssignment.ROLE_CHOICES)
        assignments_data = []
        for a in assignments:
            task_count = project.tasks.filter(assignments__user=a.user).count()
            assignments_data.append({
                'id': a.id,
                'user_name': a.user.full_name if a.user else '',
                'role': a.role or '',
                'role_label': ROLE_LABELS.get(a.role, a.role or ''),
                'assigned_at': a.assigned_at,
                'task_count': task_count,
            })

        # --- Project info ---
        manager_name = project.project_manager.full_name if project.project_manager else ''
        created_by_name = project.created_by.full_name if project.created_by else ''
        building_name = (project.building_name or '').strip()
        if not building_name:
            building_name = project.building.name if project.building else ''
        building_address = (project.address or '').strip()
        if not building_address:
            building_address = project.building.address if project.building else ''
        org_name = project.organization.name if project.organization else ''

        return Response({
            'project': {
                'id': project.id,
                'code': project.code,
                'name': project.name,
                'description': project.description or '',
                'work_scope': project.work_scope or '',
                'status': project.status,
                'overall_progress': project.overall_progress,
                'start_date': project.start_date,
                'planned_end_date': project.planned_end_date,
                'actual_end_date': project.actual_end_date,
                'acceptance_date': project.acceptance_date,
                'acceptance_notes': project.acceptance_notes or '',
                'manager_name': manager_name,
                'created_by_name': created_by_name,
                'building': project.building_id,
                'building_name': building_name,
                'building_address': building_address or '',
                'address': project.address or building_address or '',
                'contact_person': project.contact_person or '',
                'contact_phone': project.contact_phone or '',
                'org_name': org_name,
                'days_remaining': days_remaining,
                'converted_to_maintenance': project.converted_to_maintenance,
                'converted_to_warranty': project.converted_to_warranty,
                'warranty_project_id': project.warranty_project_id,
            },
            'kpi': {
                'tasks_total': tasks_total,
                'tasks_completed': tasks_completed,
                'tasks_in_progress': tasks_in_progress,
                'tasks_overdue': tasks_overdue,
                'completion_rate': round(tasks_completed / tasks_total * 100, 1) if tasks_total else 0,
                'phases_total': phases.count(),
                'phases_completed': phases.filter(status='completed').count(),
            },
            'phases': phases_data,
            'tasks_grouped': tasks_grouped,
            'tasks_flat': tasks_flat,
            'assignments': assignments_data,
            'generated_at': today.isoformat(),
        })

    @action(detail=True, methods=['get'], url_path='wbs-tree')
    def wbs_tree(self, request, pk=None):
        """WBS tree with backend rollup — single source of truth for Workspace."""
        from app.services.project_schema import schema_error_detail
        from app.services.project_wbs_tree import build_wbs_tree
        project = self.get_object()
        as_of = request.query_params.get('as_of')
        include_baseline_param = request.query_params.get('include_baseline')
        if include_baseline_param is not None:
            include_baseline = include_baseline_param.lower() in ('1', 'true', 'yes')
        else:
            include_baseline = bool(project.active_baseline_id)

        include_critical_param = request.query_params.get('include_critical')
        if include_critical_param is not None:
            include_critical = include_critical_param.lower() in ('1', 'true', 'yes')
        else:
            include_critical = False  # lazy CPM: only compute when explicitly requested

        parsed_as_of = None
        if as_of:
            try:
                parsed_as_of = date.fromisoformat(as_of)
            except ValueError:
                return Response(
                    {'detail': 'as_of must be ISO date YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        try:
            return Response(build_wbs_tree(
                project.id,
                as_of=parsed_as_of,
                include_baseline=include_baseline,
                include_critical=include_critical,
            ))
        except Exception as exc:
            logger.exception('[ProjectViewSet.wbs_tree] project=%s', pk)
            return Response(schema_error_detail(exc), status=http_status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=True, methods=['get'], url_path='staffing-conflicts')
    def staffing_conflicts(self, request, pk=None):
        """Ngày nhân sự của dự án bị trùng với việc khác (sự cố, bảo trì, sửa chữa, hạng mục, dự án khác)."""
        from app.services.project_staffing_conflicts import project_staffing_conflicts

        project = self.get_object()
        parsed = {}
        for key in ('from', 'to'):
            raw = request.query_params.get(key)
            if raw:
                try:
                    parsed[key] = date.fromisoformat(raw)
                except ValueError:
                    return Response(
                        {'detail': f'{key} phải là ngày YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
        return Response(project_staffing_conflicts(
            project.id, date_from=parsed.get('from'), date_to=parsed.get('to'),
        ))

    @action(detail=True, methods=['get'], url_path='staffing-plan')
    def staffing_plan(self, request, pk=None):
        """Kế hoạch phân công nhân sự theo ngày — nguồn cho Tab Phân công."""
        from app.services.project_schema import schema_error_detail
        from app.services.project_task_daily_staffing import build_project_staffing_plan

        project = self.get_object()
        parsed_from = parsed_to = None
        date_from = request.query_params.get('from')
        date_to = request.query_params.get('to')
        if date_from:
            try:
                parsed_from = date.fromisoformat(date_from)
            except ValueError:
                return Response(
                    {'detail': 'from must be ISO date YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        if date_to:
            try:
                parsed_to = date.fromisoformat(date_to)
            except ValueError:
                return Response(
                    {'detail': 'to must be ISO date YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )

        phase_id = request.query_params.get('phase_id')
        item_id = request.query_params.get('item_id')
        task_id = request.query_params.get('task_id')
        try:
            phase_id = int(phase_id) if phase_id else None
            item_id = int(item_id) if item_id else None
            task_id = int(task_id) if task_id else None
        except (TypeError, ValueError):
            return Response(
                {'detail': 'phase_id, item_id, task_id must be integers'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        try:
            return Response(build_project_staffing_plan(
                project.id,
                date_from=parsed_from,
                date_to=parsed_to,
                phase_id=phase_id,
                item_id=item_id,
                task_id=task_id,
                read_only=True,
            ))
        except Exception as exc:
            logger.exception('[ProjectViewSet.staffing_plan] project=%s', pk)
            return Response(schema_error_detail(exc), status=http_status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=True, methods=['get', 'post'], url_path='baselines')
    def baselines(self, request, pk=None):
        """List or create project baselines (Sprint 6)."""
        from app.serializers import ProjectBaselineCreateSerializer, ProjectBaselineSerializer
        from app.services.project_baseline import create_baseline, list_baselines

        project = self.get_object()
        if request.method == 'GET':
            summaries = list_baselines(project.id)
            return Response({
                'project_id': project.id,
                'active_baseline_id': project.active_baseline_id,
                'baselines': [s.to_dict() for s in summaries],
            })

        from app.services.project_access import ensure_can_edit_project
        ensure_can_edit_project(request.user, project)

        ser = ProjectBaselineCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        baseline = create_baseline(
            project.id,
            data['name'],
            description=data.get('description', ''),
            user=request.user if request.user.is_authenticated else None,
            set_active=data.get('set_active', True),
        )
        project.refresh_from_db(fields=['active_baseline_id'])
        return Response({
            'project_id': project.id,
            'active_baseline_id': project.active_baseline_id,
            'baseline': ProjectBaselineSerializer(
                baseline,
                context={'active_baseline_id': project.active_baseline_id},
            ).data,
        }, status=http_status.HTTP_201_CREATED)

    @action(
        detail=True,
        methods=['post'],
        url_path=r'baselines/(?P<baseline_id>[0-9]+)/activate',
    )
    @project_edit_required
    def activate_baseline(self, request, pk=None, baseline_id=None):
        from app.services.project_baseline import activate_baseline as activate_svc
        from app.serializers import ProjectBaselineSerializer

        project = self.get_object()
        try:
            baseline = activate_svc(project.id, int(baseline_id))
        except ProjectBaseline.DoesNotExist:
            return Response({'detail': 'Baseline not found'}, status=http_status.HTTP_404_NOT_FOUND)
        project.refresh_from_db(fields=['active_baseline_id'])
        return Response({
            'project_id': project.id,
            'active_baseline_id': project.active_baseline_id,
            'baseline': ProjectBaselineSerializer(
                baseline,
                context={'active_baseline_id': project.active_baseline_id},
            ).data,
        })

    @action(
        detail=True,
        methods=['post'],
        url_path=r'baselines/(?P<baseline_id>[0-9]+)/restore',
    )
    @project_edit_required
    def restore_baseline(self, request, pk=None, baseline_id=None):
        """Restore dates (and optionally progress) from a baseline — Sprint 4."""
        from app.services.project_baseline import restore_baseline as restore_svc

        project = self.get_object()
        restore_dates = request.data.get('restore_dates', True)
        restore_progress = request.data.get('restore_progress', False)
        dry_run = request.data.get('dry_run', False)
        try:
            result = restore_svc(
                project.id,
                int(baseline_id),
                restore_dates=bool(restore_dates),
                restore_progress=bool(restore_progress),
                dry_run=bool(dry_run),
            )
        except ProjectBaseline.DoesNotExist:
            return Response({'detail': 'Baseline not found'}, status=http_status.HTTP_404_NOT_FOUND)
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)
        project.refresh_from_db()
        payload = result.to_dict()
        payload['project_version'] = project.version
        payload['active_baseline_id'] = project.active_baseline_id
        return Response(payload)

    @action(detail=True, methods=['post'], url_path='critical-path/recalculate')
    @project_edit_required
    def recalculate_critical_path(self, request, pk=None):
        """Recompute CPM and persist is_critical + total/free float (Sprint 4)."""
        from app.services.project_critical_path import recalculate_and_persist_critical_path

        project = self.get_object()
        result = recalculate_and_persist_critical_path(project.id)
        return Response(result.to_dict())

    @action(detail=True, methods=['post'])
    @project_edit_required
    def recalculate(self, request, pk=None):
        """Recalculate full project rollup (progress, planned progress, weights)."""
        from app.services.project_recalc_executor import RecalculateExecutor
        project = self.get_object()
        exec_result = RecalculateExecutor.execute_standalone(project.id)
        rollup = exec_result.result
        if rollup is None:
            return Response(
                {'detail': exec_result.message or 'Recalculate pending'},
                status=http_status.HTTP_202_ACCEPTED,
            )
        return Response({
            'project_id': project.id,
            'recalculated': True,
            'recalculate_mode': exec_result.mode,
            'rollup_mode': getattr(rollup, 'mode', 'full'),
            'overall_progress': rollup.overall_progress,
            'planned_progress': rollup.planned_progress,
            'actual_progress': rollup.overall_progress,
            'earned_percent': rollup.overall_progress,
            'variance_percent': rollup.variance_percent,
            'spi': rollup.spi,
            'affected_entities': [e.to_dict() for e in rollup.affected_entities],
            'weights_recalculated': rollup.weights_recalculated,
            'async_recommended': RecalculateExecutor.plan(project.id).mode == 'async',
        })

    @action(detail=True, methods=['get'], url_path='dependencies')
    def list_dependencies(self, request, pk=None):
        project = self.get_object()
        deps = ProjectScheduleDependency.objects.filter(project_id=project.id).order_by('id')
        return Response({
            'project_id': project.id,
            'dependencies': ProjectScheduleDependencySerializer(deps, many=True).data,
        })

    @action(detail=True, methods=['post'], url_path='dependencies/validate')
    def validate_dependencies(self, request, pk=None):
        from app.services.schedule.dependency_graph import validate_no_cycle_for_project
        from app.services.schedule.entity_ref import EntityRef

        project = self.get_object()
        data = request.data
        try:
            pred = EntityRef(data['predecessor_type'], int(data['predecessor_id']))
            succ = EntityRef(data['successor_type'], int(data['successor_id']))
        except (KeyError, TypeError, ValueError):
            return Response({'detail': 'Invalid predecessor/successor'}, status=http_status.HTTP_400_BAD_REQUEST)

        cycle = validate_no_cycle_for_project(project.id, pred, succ)
        return Response({
            'valid': cycle is None,
            'cycles': [cycle] if cycle else [],
        })

    @action(detail=True, methods=['post'], url_path='schedule/preview')
    def schedule_preview(self, request, pk=None):
        from app.services.project_concurrency import ProjectVersionConflictError
        from app.services.project_orchestrator import preview_schedule_change

        project = self.get_object()
        body = request.data or {}
        trigger = body.get('trigger') or body
        expected_version = body.get('project_version')
        try:
            result = preview_schedule_change(
                project.id,
                trigger,
                user=request.user,
                expected_version=expected_version,
            )
        except ProjectVersionConflictError as exc:
            return Response({
                'error': 'version_conflict',
                'message': str(exc),
                'current_version': exc.current_version,
            }, status=http_status.HTTP_409_CONFLICT)
        if result.get('error') == 'manual_mode':
            return Response(result, status=http_status.HTTP_400_BAD_REQUEST)
        if result.get('error') == 'validation':
            return Response(result, status=http_status.HTTP_400_BAD_REQUEST)
        return Response(result)

    @action(detail=True, methods=['post'], url_path='schedule/apply')
    @project_edit_required
    def schedule_apply(self, request, pk=None):
        from app.services.project_concurrency import ProjectVersionConflictError
        from app.services.project_orchestrator import apply_schedule_change

        project = self.get_object()
        body = request.data or {}
        trigger = body.get('trigger') or body
        expected_version = body.get('project_version')
        try:
            result = apply_schedule_change(
                project.id,
                trigger,
                user=request.user,
                expected_version=expected_version,
            )
        except ProjectVersionConflictError as exc:
            return Response({
                'error': 'version_conflict',
                'message': str(exc),
                'current_version': exc.current_version,
            }, status=http_status.HTTP_409_CONFLICT)
        if result.get('error') == 'manual_mode':
            return Response(result, status=http_status.HTTP_400_BAD_REQUEST)
        if result.get('error') == 'validation':
            return Response(result, status=http_status.HTTP_400_BAD_REQUEST)
        return Response(result)

    @action(detail=True, methods=['get'], url_path='schedule/logs')
    def schedule_logs(self, request, pk=None):
        project = self.get_object()
        logs = ProjectScheduleLog.objects.filter(project_id=project.id).order_by('-created_at')[:50]
        return Response(ProjectScheduleLogSerializer(logs, many=True).data)

    @action(detail=True, methods=['post'])
    @project_edit_required
    def update_progress(self, request, pk=None):
        """Update project overall progress via full recalculate."""
        from app.services.project_rollup import recalculate_project
        project = self.get_object()
        result = recalculate_project(project.id)
        return Response({
            'message': 'Progress updated',
            'overall_progress': result.overall_progress,
            'planned_progress': result.planned_progress,
            'variance_percent': result.variance_percent,
            'spi': result.spi,
        })

    @action(detail=True, methods=['post'])
    @project_edit_required
    def accept(self, request, pk=None):
        """Accept project (nghiệm thu)"""
        project = self.get_object()
        
        if project.status not in ['in_progress', 'pending_acceptance']:
            return Response(
                {'detail': 'Project must be in progress or pending acceptance'},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        
        from .models import ProjectAcceptance
        
        acceptance_data = {
            'project': project,
            'acceptance_date': request.data.get('acceptance_date', date.today()),
            'accepted_by': request.user,
            'checklist': request.data.get('checklist', []),
            'quality_score': request.data.get('quality_score'),
            'completion_score': request.data.get('completion_score'),
            'notes': request.data.get('notes', ''),
            'issues': request.data.get('issues', ''),
            'files': request.data.get('files', []),
        }
        
        acceptance, created = ProjectAcceptance.objects.update_or_create(
            project=project,
            defaults=acceptance_data
        )
        
        # Calculate overall score
        acceptance.overall_score = acceptance.calculate_overall_score()
        acceptance.save()
        
        # Update project status
        project.status = 'accepted'
        project.acceptance_date = acceptance.acceptance_date
        project.accepted_by = request.user
        project.acceptance_notes = acceptance.notes
        project.save()
        
        return Response(ProjectAcceptanceSerializer(acceptance).data)

    @action(detail=True, methods=['post'])
    @project_edit_required
    def close(self, request, pk=None):
        """Close project (đóng dự án)"""
        project = self.get_object()
        
        if project.status != 'accepted':
            return Response(
                {'detail': 'Project must be accepted before closing'},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        
        project.status = 'closed'
        project.closed_date = request.data.get('closed_date', date.today())
        project.closed_by = request.user
        project.closed_notes = request.data.get('notes', '')
        project.actual_end_date = project.closed_date
        project.save()
        
        return Response(ProjectSerializer(project).data)

    @action(detail=True, methods=['post'])
    @project_edit_required
    def convert_to_maintenance(self, request, pk=None):
        """Convert project to maintenance contract"""
        project = self.get_object()
        
        if project.status != 'accepted':
            return Response(
                {'detail': 'Project must be accepted before converting to maintenance'},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        
        if project.converted_to_maintenance:
            return Response(
                {'detail': 'Project already converted to maintenance'},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        
        # Get building and system type from request
        building_id = request.data.get('building_id')
        system_type_id = request.data.get('system_type_id')
        cycle_months = request.data.get('cycle_months', 3)
        
        if not building_id or not system_type_id:
            return Response(
                {'detail': 'building_id and system_type_id are required'},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        
        try:
            building = Building.objects.get(id=building_id)
            system_type = SystemType.objects.get(id=system_type_id)
        except (Building.DoesNotExist, SystemType.DoesNotExist):
            return Response(
                {'detail': 'Building or SystemType not found'},
                status=http_status.HTTP_404_NOT_FOUND
            )
        
        # Create MaintenanceSchedule
        from datetime import datetime
        today = date.today()
        next_date = today + relativedelta(months=cycle_months)
        
        schedule = MaintenanceSchedule.objects.create(
            building=building,
            system_type=system_type,
            cycle_months=cycle_months,
            next_maintenance_date=next_date,
            last_maintenance_date=today,
            status='active',
            notes=f'Chuyển đổi từ dự án: {project.name} ({project.code})'
        )
        
        # Update project
        project.converted_to_maintenance = True
        project.maintenance_schedule_id = schedule.id
        project.save()
        
        return Response({
            'message': 'Project converted to maintenance contract',
            'maintenance_schedule_id': schedule.id,
            'project': ProjectSerializer(project).data
        })

    @action(detail=True, methods=['post'])
    @project_edit_required
    def convert_to_warranty(self, request, pk=None):
        """Convert accepted project to warranty project (công trình bảo hành)."""
        project = self.get_object()

        if project.status != 'accepted':
            return Response(
                {'detail': 'Project must be accepted before converting to warranty'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if project.converted_to_warranty:
            return Response(
                {'detail': 'Project already converted to warranty'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        warranty_months = request.data.get('warranty_months')
        if warranty_months is None:
            return Response(
                {'detail': 'warranty_months is required'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        try:
            warranty_months = int(warranty_months)
        except (TypeError, ValueError):
            return Response(
                {'detail': 'Invalid warranty_months'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if not (
            WarrantyProject.WARRANTY_MONTHS_MIN
            <= warranty_months
            <= WarrantyProject.WARRANTY_MONTHS_MAX
        ):
            return Response(
                {
                    'detail': (
                        f'warranty_months must be between '
                        f'{WarrantyProject.WARRANTY_MONTHS_MIN} and '
                        f'{WarrantyProject.WARRANTY_MONTHS_MAX}'
                    )
                },
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        start_date_raw = request.data.get('start_date')
        if start_date_raw:
            try:
                start_date = datetime.strptime(str(start_date_raw), '%Y-%m-%d').date()
            except ValueError:
                return Response(
                    {'detail': 'start_date must be YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        else:
            start_date = project.acceptance_date or date.today()

        end_date = start_date + relativedelta(months=warranty_months)

        if WarrantyProject.objects.filter(code=project.code).exists():
            return Response(
                {'detail': f'Warranty project with code {project.code} already exists'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        address = (request.data.get('address') or '').strip()
        if not address:
            address = (project.address or '').strip()
        if not address and project.building_id:
            building = project.building
            address = (building.address or '').strip() if building else ''

        contact_person = (request.data.get('contact_person') or '').strip()
        if not contact_person:
            contact_person = (project.contact_person or '').strip()

        contact_phone = (request.data.get('contact_phone') or '').strip()
        if not contact_phone:
            contact_phone = (project.contact_phone or '').strip()

        content = (request.data.get('content') or '').strip()
        if not content:
            content = (project.work_scope or project.description or '').strip()

        warranty_name = (project.building_name or '').strip()
        if not warranty_name and project.building_id:
            warranty_name = (project.building.name or '').strip() if project.building else ''
        if not warranty_name:
            warranty_name = (project.name or '').strip() or project.code

        warranty_project = WarrantyProject.objects.create(
            code=project.code,
            name=warranty_name,
            address=address or None,
            contact_person=contact_person or None,
            contact_phone=contact_phone or None,
            content=content or None,
            warranty_months=warranty_months,
            start_date=start_date,
            end_date=end_date,
            source_project_id=project.id,
        )

        project.converted_to_warranty = True
        project.warranty_project_id = warranty_project.id
        project.save(update_fields=['converted_to_warranty', 'warranty_project_id', 'updated_at'])

        return Response({
            'message': 'Project converted to warranty project',
            'warranty_project_id': warranty_project.id,
            'project': ProjectSerializer(project).data,
            'warranty_project': WarrantyProjectSerializer(warranty_project).data,
        })

    @action(detail=False, methods=['get'], url_path='kpi-summary')
    def kpi_summary(self, request):
        """KPI tổng hợp toàn bộ module dự án (+ attention lists cho Tổng quan)."""
        from app.services.construction_overview_kpi import (
            behind_schedule_project_qs,
            build_project_attention,
            ending_soon_project_qs,
            filter_projects_due,
            sum_project_person_days,
        )
        from app.services.project_access import filter_projects_queryset_for_user

        today = date.today()
        active_statuses = ['planning', 'in_progress', 'pending_acceptance']

        projects_qs = filter_projects_queryset_for_user(
            Project.objects.all(), request.user
        )

        projects_qs = _apply_project_period(projects_qs, request.query_params)

        project_ids = list(projects_qs.values_list('id', flat=True))

        total_projects = projects_qs.count()
        in_progress = projects_qs.filter(status='in_progress').count()

        total_tasks = 0
        completed_tasks = 0
        in_progress_tasks = 0
        overdue_tasks = 0

        try:
            tasks_qs = ProjectTask.objects.filter(project_id__in=project_ids) if project_ids else ProjectTask.objects.none()
            total_tasks = tasks_qs.count()
            completed_tasks = tasks_qs.filter(status='completed').count()
            in_progress_tasks = tasks_qs.filter(status='in_progress').count()
            overdue_tasks = tasks_qs.filter(
                Q(status='overdue') |
                (Q(due_date__lt=today) & ~Q(status='completed'))
            ).count()
        except Exception as exc:
            logger.error('[ProjectViewSet.kpi_summary] task query failed: %s', exc)

        completion_rate = round((completed_tasks / total_tasks * 100), 1) if total_tasks else 0.0
        avg_progress = projects_qs.aggregate(avg=Avg('overall_progress'))['avg'] or 0

        behind_schedule_count = behind_schedule_project_qs(projects_qs, today).count()
        ending_soon_count = ending_soon_project_qs(projects_qs, today).count()

        total_person_days = 0.0
        try:
            total_person_days = sum_project_person_days(project_ids)
        except Exception as exc:
            logger.error('[ProjectViewSet.kpi_summary] person-days failed: %s', exc)

        attention = {
            'behind_schedule': [],
            'overdue_tasks': [],
            'ending_soon': [],
        }
        try:
            attention = build_project_attention(projects_qs, project_ids, today)
        except Exception as exc:
            logger.error('[ProjectViewSet.kpi_summary] attention failed: %s', exc)

        by_status = {}
        for row in projects_qs.values('status').annotate(count=Count('id')):
            by_status[row['status']] = row['count']

        return Response({
            'total_projects': total_projects,
            'in_progress': in_progress,
            'active_projects': projects_qs.filter(status__in=active_statuses).count(),
            'total_tasks': total_tasks,
            'completed_tasks': completed_tasks,
            'in_progress_tasks': in_progress_tasks,
            'overdue_tasks': overdue_tasks,
            'completion_rate': completion_rate,
            'avg_progress': round(float(avg_progress), 1),
            'behind_schedule_count': behind_schedule_count,
            'ending_soon_count': ending_soon_count,
            'overdue_projects_count': filter_projects_due(projects_qs, 'overdue', today).count(),
            # Thẻ «Có việc quá hạn» = đúng số dòng của ?due=overdue_tasks
            'overdue_tasks_projects_count': filter_projects_due(projects_qs, 'overdue_tasks', today).count(),
            'total_person_days': total_person_days,
            'by_status': by_status,
            'attention': attention,
        })
    @action(detail=False, methods=['get'])
    def workload(self, request):
        """Khối lượng công việc theo nhân sự (task chưa hoàn thành)"""
        today = date.today()
        active_task_statuses = ['pending', 'in_progress', 'overdue', 'on_hold']

        try:
            assignments = ProjectTaskAssignment.objects.filter(
                task__status__in=active_task_statuses,
            ).select_related('user', 'task', 'task__project')
        except Exception as exc:
            logger.error('[ProjectViewSet.workload] query failed: %s', exc)
            return Response([])

        user_map = {}
        for assignment in assignments:
            user = assignment.user
            task = assignment.task
            uid = user.id
            if uid not in user_map:
                user_map[uid] = {
                    'user_id': uid,
                    'full_name': user.full_name or user.username,
                    'active_tasks': 0,
                    'overdue_tasks': 0,
                    'by_project': {},
                }
            entry = user_map[uid]
            entry['active_tasks'] += 1
            if task.due_date and task.due_date < today:
                entry['overdue_tasks'] += 1

            pid = task.project_id
            if pid not in entry['by_project']:
                entry['by_project'][pid] = {
                    'project_id': pid,
                    'project_name': task.project.name,
                    'project_code': task.project.code,
                    'count': 0,
                }
            entry['by_project'][pid]['count'] += 1

        result = []
        for entry in user_map.values():
            active = entry['active_tasks']
            if active > 10:
                entry['overload_level'] = 'high'
            elif active > 8:
                entry['overload_level'] = 'medium'
            else:
                entry['overload_level'] = 'normal'
            entry['by_project'] = list(entry['by_project'].values())
            result.append(entry)

        result.sort(key=lambda x: (-x['active_tasks'], x['full_name']))
        return Response(result)

    @action(detail=False, methods=['get'], url_path='reports/weekly')
    def reports_weekly(self, request):
        """Báo cáo khối lượng công việc theo tuần"""
        week_param = request.query_params.get('week')
        start_date_param = request.query_params.get('start_date')
        if start_date_param:
            try:
                start = date.fromisoformat(start_date_param)
                start = start - timedelta(days=start.weekday())
            except ValueError:
                return Response({'detail': 'Invalid start_date. Use YYYY-MM-DD'}, status=http_status.HTTP_400_BAD_REQUEST)
        elif week_param:
            try:
                if 'W' in week_param:
                    year_str, week_str = week_param.upper().split('W')[:2]
                    year, week = int(year_str), int(week_str)
                    start = date.fromisocalendar(year, week, 1)
                else:
                    return Response({'detail': 'Invalid week format. Use YYYY-Www'}, status=http_status.HTTP_400_BAD_REQUEST)
            except (ValueError, TypeError):
                return Response({'detail': 'Invalid week format. Use YYYY-Www'}, status=http_status.HTTP_400_BAD_REQUEST)
        else:
            today = date.today()
            start = today - timedelta(days=today.weekday())

        end = start + timedelta(days=6)

        tasks_created = ProjectTask.objects.filter(created_at__date__gte=start, created_at__date__lte=end)
        tasks_completed = ProjectTask.objects.filter(completed_date__gte=start, completed_date__lte=end)
        tasks_due = ProjectTask.objects.filter(due_date__gte=start, due_date__lte=end)

        by_user = {}
        for ta in ProjectTaskAssignment.objects.filter(
            task__completed_date__gte=start, task__completed_date__lte=end
        ).select_related('user', 'task'):
            uid = ta.user_id
            if uid not in by_user:
                by_user[uid] = {'user_id': uid, 'full_name': ta.user.full_name, 'completed': 0}
            by_user[uid]['completed'] += 1

        return Response({
            'period': 'weekly',
            'start_date': start.isoformat(),
            'end_date': end.isoformat(),
            'tasks_created': tasks_created.count(),
            'tasks_completed': tasks_completed.count(),
            'tasks_due_this_week': tasks_due.count(),
            'overdue_at_end': ProjectTask.objects.filter(
                due_date__lte=end,
            ).exclude(status='completed').count(),
            'by_user_completed': list(by_user.values()),
        })

    @action(detail=False, methods=['get'], url_path='reports/monthly')
    def reports_monthly(self, request):
        """Báo cáo khối lượng công việc theo tháng"""
        month_param = request.query_params.get('month')
        if month_param:
            try:
                parts = month_param.split('-')
                year, month = int(parts[0]), int(parts[1])
                start = date(year, month, 1)
            except (ValueError, IndexError):
                return Response({'detail': 'Invalid month format. Use YYYY-MM'}, status=http_status.HTTP_400_BAD_REQUEST)
        else:
            today = date.today()
            start = date(today.year, today.month, 1)

        if start.month == 12:
            end = date(start.year + 1, 1, 1) - timedelta(days=1)
        else:
            end = date(start.year, start.month + 1, 1) - timedelta(days=1)

        tasks_created = ProjectTask.objects.filter(created_at__date__gte=start, created_at__date__lte=end)
        tasks_completed = ProjectTask.objects.filter(completed_date__gte=start, completed_date__lte=end)

        by_project = []
        for row in ProjectTask.objects.filter(
            completed_date__gte=start, completed_date__lte=end
        ).values('project_id', 'project__name', 'project__code').annotate(completed=Count('id')):
            by_project.append({
                'project_id': row['project_id'],
                'project_name': row['project__name'],
                'project_code': row['project__code'],
                'completed': row['completed'],
            })

        total_tasks = ProjectTask.objects.count()
        completed_all = ProjectTask.objects.filter(status='completed').count()
        completion_rate = round((completed_all / total_tasks * 100), 1) if total_tasks else 0.0

        return Response({
            'period': 'monthly',
            'start_date': start.isoformat(),
            'end_date': end.isoformat(),
            'tasks_created': tasks_created.count(),
            'tasks_completed': tasks_completed.count(),
            'completion_rate_overall': completion_rate,
            'by_project': by_project,
        })


class ProjectPhaseViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectPhase.objects.select_related('project').prefetch_related('items')
    serializer_class = ProjectPhaseSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    filterset_fields = ['project', 'status']
    search_fields = ['name', 'description']

    # Rollup runs via signals.on_commit (avoid double recalculate with ViewSet).

    @action(detail=True, methods=['post'])
    def update_progress(self, request, pk=None):
        """Update phase progress via full project recalculate."""
        from app.services.project_rollup import recalculate_project
        phase = self.get_object()
        result = recalculate_project(phase.project_id)
        phase.refresh_from_db()
        return Response({
            'message': 'Progress updated',
            'progress_percent': phase.progress_percent,
            'planned_progress': phase.planned_progress,
            'overall_progress': result.overall_progress,
        })


class ProjectItemViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectItem.objects.select_related('phase', 'phase__project').prefetch_related('tasks')
    project_lookup = 'phase__project'
    serializer_class = ProjectItemSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    filterset_fields = ['phase', 'status']
    search_fields = ['name', 'description']

    # Rollup runs via signals.on_commit (avoid double recalculate with ViewSet).

    @action(detail=True, methods=['post'])
    def update_progress(self, request, pk=None):
        """Recalculate item progress from tasks (backend rollup)."""
        from app.services.project_rollup import recalculate_project
        item = self.get_object()
        result = recalculate_project(item.phase.project_id)
        item.refresh_from_db()
        return Response({
            'message': 'Progress updated',
            'progress_percent': item.progress_percent,
            'planned_progress': item.planned_progress,
            'overall_progress': result.overall_progress,
        })


class ProjectTaskViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    serializer_class = ProjectTaskSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    filterset_fields = ['project', 'phase', 'item', 'status', 'priority', 'parent_task']
    search_fields = ['name', 'description']

    SCHEDULE_OVERLAY_FIELDS = frozenset({
        'excluded_dates', 'excluded_date_notes', 'overtime_dates', 'overtime_date_notes',
    })

    def _is_schedule_overlay_only(self, data) -> bool:
        if not data:
            return False
        try:
            keys = set(data.keys())
        except AttributeError:
            return False
        return keys and keys.issubset(self.SCHEDULE_OVERLAY_FIELDS)

    def update(self, request, *args, **kwargs):
        if request_updates_overtime_fields(request.data):
            assert_can_manage_overtime(request.user)
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        if self._is_schedule_overlay_only(request.data):
            from app.services.project_access import ensure_can_view_project
            ensure_can_view_project(request.user, instance.project)
            serializer = self.get_serializer(instance, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            serializer.save()
            return Response(serializer.data)
        return super().update(request, *args, partial=partial, **kwargs)

    def get_queryset(self):
        related = ['project', 'phase', 'item', 'created_by']
        prefetch = ['assignments']
        if _project_tasks_schema_extended():
            related.append('parent_task')
            prefetch.append('subtasks')
        queryset = ProjectTask.objects.select_related(*related).prefetch_related(*prefetch)
        root_only = self.request.query_params.get('root_only')
        if root_only and str(root_only).lower() in ('1', 'true', 'yes'):
            queryset = queryset.filter(parent_task__isnull=True)
        from app.mixins.project_access import scope_to_visible_projects
        return scope_to_visible_projects(queryset, self.request.user, 'project')

    def perform_create(self, serializer):
        from app.services.project_access import ensure_can_edit_project, resolve_project_for_write
        project = resolve_project_for_write(validated_data=serializer.validated_data)
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        task = serializer.save(created_by=self.request.user)
        from app.services.project_task_assignment_sync import sync_task_assignment_timestamps
        sync_task_assignment_timestamps(task)
        # Rollup via signals.on_commit (avoid double recalculate).

    def perform_update(self, serializer):
        from app.services.project_access import ensure_can_edit_project, resolve_project_for_write

        instance = self.get_object()
        old_status = instance.status
        old_project_id = instance.project_id
        project = resolve_project_for_write(
            instance=instance,
            validated_data=serializer.validated_data,
        )
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        task = serializer.save()
        from app.services.project_task_assignment_sync import sync_task_assignment_timestamps
        sync_task_assignment_timestamps(task, old_status=old_status)
        # New project rollup via signals.on_commit. If task moved projects,
        # the old project will not receive a post_save for itself — recalc it.
        if old_project_id and old_project_id != task.project_id:
            from app.services.project_rollup import recalculate_project
            recalculate_project(old_project_id)

    def perform_destroy(self, instance):
        # Rollup via signals.on_commit after delete.
        super().perform_destroy(instance)

    @action(detail=True, methods=['get', 'put'], url_path='daily-staffing')
    def daily_staffing(self, request, pk=None):
        """Lịch phân công nhân sự theo ngày cho một công việc."""
        from app.services.project_access import ensure_can_edit_project
        from app.services.project_task_daily_staffing import (
            bulk_set_task_daily_staffing,
            get_task_daily_staffing,
        )

        task = self.get_object()

        if request.method == 'GET':
            date_from = request.query_params.get('from')
            date_to = request.query_params.get('to')
            parsed_from = parsed_to = None
            if date_from:
                try:
                    parsed_from = date.fromisoformat(date_from)
                except ValueError:
                    return Response(
                        {'detail': 'from must be ISO date YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            if date_to:
                try:
                    parsed_to = date.fromisoformat(date_to)
                except ValueError:
                    return Response(
                        {'detail': 'to must be ISO date YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            return Response(get_task_daily_staffing(task, date_from=parsed_from, date_to=parsed_to))

        ensure_can_edit_project(request.user, task.project)
        ser = DailyStaffingBulkSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        payload = bulk_set_task_daily_staffing(
            task,
            days=data.get('days') or [],
            date_from=data.get('from_date'),
            date_to=data.get('to_date'),
            replace_range=data.get('replace_range', True),
            personnel_ids=data.get('personnel_ids'),
            created_by=request.user if request.user.is_authenticated else None,
        )
        return Response(payload)

    @action(detail=True, methods=['put'], url_path='personnel-pool')
    def personnel_pool(self, request, pk=None):
        """Đồng bộ pool người thực hiện (Workspace ↔ Phân công)."""
        from app.services.project_access import ensure_can_edit_project
        from app.services.project_task_daily_staffing import sync_task_personnel_pool

        task = self.get_object()
        ensure_can_edit_project(request.user, task.project)
        user_ids = request.data.get('user_ids')
        if user_ids is None:
            return Response(
                {'detail': 'user_ids is required'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        if not isinstance(user_ids, list):
            return Response(
                {'detail': 'user_ids must be a list'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        sync_task_personnel_pool(task.id, user_ids, auto_seed_daily=True)
        return Response({'task_id': task.id, 'user_ids': user_ids})


class ProjectTaskDocumentViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectTaskDocument.objects.select_related('task', 'uploaded_by', 'task__project')
    project_lookup = 'task__project'
    serializer_class = ProjectTaskDocumentSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filterset_fields = ['task', 'doc_type', 'task__project']

    def perform_create(self, serializer):
        # Kiểm quyền sửa dự án như mixin (trước 2026-11-28 bỏ qua → QL dự án tải file vào dự án của người khác)
        from app.services.project_access import ensure_can_edit_project, resolve_project_for_write

        project = resolve_project_for_write(validated_data=serializer.validated_data)
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        serializer.save(uploaded_by=self.request.user)

    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        """Serve uploaded project document (fallback when /media/ URL is missing or broken)."""
        from django.http import Http404
        from django.conf import settings
        from .project_document_utils import build_document_download_response

        doc = self.get_object()
        logger.info(
            'Project document download: id=%s name=%r file=%r url=%r user=%s',
            doc.id,
            doc.name,
            getattr(doc.file, 'name', None) if doc.file else None,
            doc.url,
            getattr(request.user, 'username', None),
        )
        inline = request.query_params.get('inline', '').lower() in ('1', 'true', 'yes')
        try:
            return build_document_download_response(doc, inline=inline)
        except Http404:
            file_name = getattr(doc.file, 'name', None) if doc.file else None
            logger.warning(
                'Project document file not found: id=%s name=%r file=%r url=%r media_root=%r',
                doc.id,
                doc.name,
                file_name,
                doc.url,
                str(settings.MEDIA_ROOT),
            )
            return Response(
                {'detail': 'Không tìm thấy file tài liệu.'},
                status=http_status.HTTP_404_NOT_FOUND,
            )


class ProjectFileViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectFile.objects.select_related('project', 'uploaded_by')
    serializer_class = ProjectFileSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filterset_fields = ['project']

    def perform_create(self, serializer):
        # Kiểm quyền sửa dự án như mixin (trước 2026-11-28 bỏ qua → QL dự án tải file vào dự án của người khác)
        from app.services.project_access import ensure_can_edit_project, resolve_project_for_write

        project = resolve_project_for_write(validated_data=serializer.validated_data)
        if project is not None:
            ensure_can_edit_project(self.request.user, project)
        serializer.save(uploaded_by=self.request.user)

    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        """Serve uploaded project file."""
        from django.http import Http404
        from django.conf import settings
        from .project_document_utils import build_document_download_response

        doc = self.get_object()
        inline = request.query_params.get('inline', '').lower() in ('1', 'true', 'yes')
        try:
            return build_document_download_response(doc, inline=inline)
        except Http404:
            file_name = getattr(doc.file, 'name', None) if doc.file else None
            logger.warning(
                'Project file not found: id=%s name=%r file=%r media_root=%r',
                doc.id,
                doc.name,
                file_name,
                str(settings.MEDIA_ROOT),
            )
            return Response(
                {'detail': 'Không tìm thấy file tài liệu.'},
                status=http_status.HTTP_404_NOT_FOUND,
            )


class ProjectTaskAssignmentViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectTaskAssignment.objects.select_related('task', 'user')
    project_lookup = 'task__project'
    serializer_class = ProjectTaskAssignmentSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    filterset_fields = ['task', 'user', 'status', 'task__project']


class ProjectAssignmentViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectAssignment.objects.select_related('project', 'user')
    serializer_class = ProjectAssignmentSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    filterset_fields = ['project', 'user', 'status']

    def destroy(self, request, *args, **kwargs):
        """
        Thành viên còn lịch phân công từ hôm nay → 409 kèm tóm tắt lịch.
        Gửi lại với ?cut_schedule=1 để rút người đó khỏi lưới (có báo Telegram) rồi xóa.
        """
        from app.services.project_access import ensure_can_edit_project
        from app.services.project_staffing_conflicts import (
            cut_member_future_schedule,
            member_future_schedule,
        )

        instance = self.get_object()
        ensure_can_edit_project(request.user, instance.project)
        schedule = member_future_schedule(instance.project_id, instance.user_id)
        cut = str(request.query_params.get('cut_schedule', '')).lower() in ('1', 'true', 'yes')
        if schedule['days'] and not cut:
            return Response(
                {
                    'detail': (
                        f'Người này còn {schedule["days"]} ngày trên lưới phân công '
                        f'(tới {schedule["last_date"].strftime("%d/%m/%Y")}).'
                    ),
                    'code': 'has_future_schedule',
                    'days': schedule['days'],
                    'last_date': schedule['last_date'].isoformat(),
                    'tasks': schedule['tasks'],
                },
                status=http_status.HTTP_409_CONFLICT,
            )
        from django.db import transaction

        with transaction.atomic():
            if schedule['days']:
                cut_member_future_schedule(instance.project_id, instance.user_id, actor=request.user)
            self.perform_destroy(instance)
        return Response(status=http_status.HTTP_204_NO_CONTENT)


class ProjectScheduleDependencyViewSet(ProjectRelatedAccessMixin, viewsets.ModelViewSet):
    queryset = ProjectScheduleDependency.objects.select_related('project')
    serializer_class = ProjectScheduleDependencySerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('projects',)
    filterset_fields = ['project', 'predecessor_type', 'successor_type']

    def perform_create(self, serializer):
        serializer.save()


class ProjectAcceptanceViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = ProjectAcceptance.objects.select_related('project', 'accepted_by')
    serializer_class = ProjectAcceptanceSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ['project']


class UserBuildingAssignmentViewSet(viewsets.ModelViewSet):
    queryset = UserBuildingAssignment.objects.select_related('user', 'building')
    serializer_class = UserBuildingAssignmentSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('assignments_maintenance', 'buildings')
    filterset_fields = ['user', 'building', 'status']

    @action(detail=False, methods=['get'], url_path='buildings/(?P<building_id>[^/.]+)/personnel')
    def by_building(self, request, building_id=None):
        """Get personnel by building"""
        try:
            building = Building.objects.get(id=building_id)
        except Building.DoesNotExist:
            return Response({'detail': 'Building not found'}, status=http_status.HTTP_404_NOT_FOUND)

        assignments = UserBuildingAssignment.objects.filter(
            building=building, status='active'
        ).select_related('user')

        return Response({
            'building_id': building.id,
            'building_name': building.name,
            'building_code': building.code,
            'building_type': building.building_type,
            'total_personnel': assignments.count(),
            'personnel': UserBuildingAssignmentSerializer(assignments, many=True).data,
        })

    @action(detail=False, methods=['get'], url_path='users/(?P<user_id>[^/.]+)/buildings')
    def by_user(self, request, user_id=None):
        """Get buildings by user"""
        try:
            user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({'detail': 'User not found'}, status=http_status.HTTP_404_NOT_FOUND)

        assignments = UserBuildingAssignment.objects.filter(
            user=user, status='active'
        ).select_related('building')

        return Response({
            'user_id': user.id,
            'user_name': user.full_name,
            'user_email': user.email,
            'total_buildings': assignments.count(),
            'buildings': UserBuildingAssignmentSerializer(assignments, many=True).data,
        })


def _first_error_message(detail):
    """ValidationError.detail (dict / list / str) → một câu thông báo đọc được cho người dùng."""
    if isinstance(detail, dict):
        for value in detail.values():
            return _first_error_message(value)
        return 'Dữ liệu không hợp lệ'
    if isinstance(detail, (list, tuple)):
        return _first_error_message(detail[0]) if detail else 'Dữ liệu không hợp lệ'
    return str(detail)


def _delete_maintenance_personnel_task(instance):
    """
    Xóa công việc (Điều phối bảo trì / Lịch sử bảo trì) — dùng chung để kế hoạch không lệch:
    phân công bảo trì → reset ĐÚNG đợt tương ứng về 'planned' (giữ ngay_du_kien), các đợt khác giữ nguyên.
    """
    if instance.work_type == 'maintenance' and instance.building and instance.system_type and instance.so_thu_tu_dot:
        try:
            schedule = _resolve_maintenance_schedule_for_task(
                instance.building, instance.system_type, instance.execution_date, None, task=instance
            )
            plan = getattr(schedule, 'plan', None) if schedule else None
            if plan:
                plan_item = MaintenancePlanItem.objects.filter(
                    plan=plan,
                    so_thu_tu_dot=instance.so_thu_tu_dot
                ).first()
                if plan_item:
                    plan_item.trang_thai = 'planned'
                    plan_item.ngay_thuc_hien = None
                    plan_item.save()
                    logger.info(
                        '[DELETE] Reset MaintenancePlanItem: plan=%s, dot=%s, trang_thai=planned',
                        plan.id, instance.so_thu_tu_dot,
                    )
        except Exception:
            logger.exception('Error resetting MaintenancePlanItem on delete')
        _bump_from_schedules_cache_version()

    instance.delete()


class PersonnelTaskViewSet(OptionalPaginationMixin, viewsets.ModelViewSet):
    # Lọc ?customer= / ?customer_group= (customer_filters.py)
    customer_filter = ('building', 'building_id')
    filter_backends = with_customer_filter()
    queryset = PersonnelTask.objects.select_related(
        'building', 'building__parent', 'building__parent__parent', 'leader', 'system_type', 'incident'
    ).prefetch_related(
        'assignments__user', 'work_logs', 'daily_staffing__user'
    )
    serializer_class = PersonnelTaskSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('assignments_maintenance', 'maintenance_plans')
    parser_classes = (JSONParser, MultiPartParser, FormParser)
    pagination_class = PersonnelTaskPagination
    # status xử lý thủ công: in_progress gồm cả legacy `active`
    filterset_fields = ['building', 'work_type', 'leader', 'system_type', 'so_thu_tu_dot', 'incident']
    search_fields = [
        'description', 'building__name', 'building__code', 'leader__full_name',
        # Thanh lọc Điều phối bảo trì thay ô tìm của bảng Theo công trình (công trình, khu vực, hệ thống)
        'building__parent__name', 'system_type__name',
    ]
    ordering_fields = ['execution_date', 'end_date', 'created_at', 'so_thu_tu_dot', 'status', 'status_rank', 'id']
    ordering = ['status_rank', '-execution_date', '-created_at']

    def get_serializer_class(self):
        if self.action == 'list' and not _wants_full_payload(self.request):
            return PersonnelTaskListSerializer
        return PersonnelTaskSerializer

    def list(self, request, *args, **kwargs):
        """
        Optional cache (read-only GET) when client sends cache_ttl.
        Key theo user + querystring để không đổi logic/phân quyền.
        """
        try:
            cache_ttl = int(request.query_params.get('cache_ttl') or 0)
        except Exception:
            cache_ttl = 0
        if cache_ttl <= 0:
            return super().list(request, *args, **kwargs)

        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/personnel/tasks/'
        cache_key = f"mo:personnel_tasks:{request.user.id}:{getattr(request.user, 'role', '')}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        cached = _cache_get_safe(cache_key)
        if cached is not None:
            return Response(cached)

        resp = super().list(request, *args, **kwargs)
        _cache_set_safe(cache_key, resp.data, timeout=cache_ttl)
        return resp

    def get_queryset(self):
        if self.action == 'list':
            list_prefetch = ['assignments__user']
            # Chỉ prefetch daily_staffing khi client xin payload đầy đủ (?full=1)
            if _wants_full_payload(self.request):
                list_prefetch.append('daily_staffing__user')
            queryset = PersonnelTask.objects.select_related(
                'building', 'building__parent', 'building__parent__parent', 'leader', 'system_type', 'incident'
            ).prefetch_related(*list_prefetch)
        elif self.action in ('filter_meta', 'check_duplicate', 'kpi_summary'):
            queryset = PersonnelTask.objects.select_related(
                'building', 'building__parent', 'building__parent__parent', 'leader', 'system_type', 'incident'
            )
        else:
            queryset = super().get_queryset()
        if self.action == 'list':
            # Bước Lên lịch → Có người làm theo lưới phân công theo ngày (serializer `has_staff`)
            from app.services.maintenance_dispatch import has_staff_exists
            queryset = queryset.annotate(_has_staff=has_staff_exists())

        # Annotate để FE/BE sort theo ưu tiên trạng thái (Đang làm → Hoàn thành)
        queryset = queryset.annotate(status_rank=_personnel_task_status_rank())

        # FAB / deep-link: lọc đúng 1 PersonnelTask theo id
        focus_id = (
            self.request.query_params.get('id')
            or self.request.query_params.get('task_id')
        )
        if focus_id not in (None, ''):
            try:
                queryset = queryset.filter(pk=int(focus_id))
            except (TypeError, ValueError):
                queryset = queryset.none()

        status_param = self.request.query_params.get('status')
        if status_param in ('in_progress', 'active'):
            queryset = queryset.filter(status__in=['in_progress', 'active'])
        elif status_param:
            queryset = queryset.filter(status=status_param)

        # Thẻ trang Điều phối (Đang làm hôm nay, Trễ kết thúc, Chưa có nhân sự, …)
        attention = self.request.query_params.get('attention')
        if attention:
            from app.services.maintenance_dispatch import filter_tasks_attention
            queryset = filter_tasks_attention(queryset, attention)

        # Lịch công tác không hiển thị task tạo từ Kế hoạch thực hiện (khi client gửi exclude_from_execution_plan=1)
        if self.request.query_params.get('exclude_from_execution_plan') in ('1', 'true', 'yes'):
            queryset = queryset.filter(from_execution_plan=False)
        # Lọc chỉ các task được tạo từ trang Kế hoạch thực hiện (from_execution_plan=True)
        only_from_execution_plan = self.request.query_params.get('from_execution_plan')
        if only_from_execution_plan in ('1', 'true', 'yes'):
            queryset = queryset.filter(from_execution_plan=True)
        # Hỗ trợ alias param để tương thích FE cũ/mới:
        # - execution_date_after/execution_date_before (chuẩn)
        # - date_from/date_to (legacy)
        execution_date_after = self.request.query_params.get('execution_date_after') or self.request.query_params.get('date_from')
        execution_date_before = self.request.query_params.get('execution_date_before') or self.request.query_params.get('date_to')
        # Lọc theo giao nhau khoảng ngày để không bỏ sót task kéo dài nhiều ngày:
        # - Nếu chỉ có execution_date_after: lấy task còn hiệu lực từ ngày đó trở đi.
        # - Nếu chỉ có execution_date_before: lấy task bắt đầu không muộn hơn ngày đó.
        # - Nếu có cả 2: lấy task giao nhau với khoảng [after, before].
        if execution_date_after and execution_date_before:
            queryset = queryset.filter(
                # Maintenance không có end_date được xem là đang mở (ongoing),
                # nên vẫn hiển thị trong khoảng lọc nếu đã bắt đầu trước/đến ngày kết thúc khoảng.
                Q(work_type='maintenance', end_date__isnull=True, execution_date__date__lte=execution_date_before)
                # Các loại khác không có end_date: chỉ hiển thị theo ngày bắt đầu trong khoảng.
                | Q(end_date__isnull=True, execution_date__date__gte=execution_date_after, execution_date__date__lte=execution_date_before)
                | Q(
                    end_date__isnull=False,
                    execution_date__date__lte=execution_date_before,
                    end_date__date__gte=execution_date_after,
                )
            )
        elif execution_date_after:
            queryset = queryset.filter(
                Q(end_date__isnull=True, execution_date__date__gte=execution_date_after)
                | Q(end_date__isnull=False, end_date__date__gte=execution_date_after)
            )
        elif execution_date_before:
            queryset = queryset.filter(execution_date__date__lte=execution_date_before)

        # Filter tasks "active on" a specific calendar day (giữ đúng logic Dashboard: multi-day chỉ hiện trong khoảng [execution_date, end_date])
        # - Nếu end_date NULL: chỉ hiện đúng ngày execution_date
        # - Nếu có end_date: hiện tất cả ngày từ execution_date đến end_date (inclusive)
        active_on = self.request.query_params.get('active_on')
        if active_on:
            try:
                # active_on is YYYY-MM-DD — so sánh theo calendar day (__date) để khớp
                # cả task lưu datetime lẫn ngày thuần (YYYY-MM-DD từ Kế hoạch thực hiện).
                day = date.fromisoformat(str(active_on))
                queryset = queryset.filter(
                    Q(end_date__isnull=True, execution_date__date=day)
                    | Q(
                        end_date__isnull=False,
                        execution_date__date__lte=day,
                        end_date__date__gte=day,
                    )
                )
            except Exception:
                pass
        operating_year = self.request.query_params.get('operating_year')
        if operating_year:
            try:
                year = int(operating_year)
                queryset = queryset.filter(execution_date__year=year)
            except (ValueError, TypeError):
                pass

        # Filter by zone (Khu vực): task thuộc building có parent là zone
        # Building hierarchy: category → zone → building
        zone = self.request.query_params.get('zone')
        if zone:
            try:
                queryset = queryset.filter(building__parent_id=int(zone))
            except (ValueError, TypeError):
                pass

        # Filter by category (Danh mục): task thuộc building có parent.parent là category
        category = self.request.query_params.get('category')
        if category:
            try:
                queryset = queryset.filter(building__parent__parent_id=int(category))
            except (ValueError, TypeError):
                pass

        # Nhiều công trình: timeline tab Theo công trình chỉ kéo đợt của các công trình đang hiện.
        building_ids = self.request.query_params.get('building_ids')
        if building_ids:
            try:
                ids = [int(x.strip()) for x in str(building_ids).split(',') if x.strip().isdigit()]
                if ids:
                    queryset = queryset.filter(building_id__in=ids)
            except (TypeError, ValueError):
                pass

        from app.services.technician_work_access import filter_personnel_tasks_for_user
        queryset = filter_personnel_tasks_for_user(queryset, self.request.user)

        # Filter by assigned user: task có nhân viên được phân công
        # Dùng .distinct() để tránh duplicate khi một task có nhiều bản ghi UserBuildingAssignment
        # Hỗ trợ alias user_id (legacy FE)
        user = self.request.query_params.get('user') or self.request.query_params.get('user_id')
        if user:
            try:
                queryset = queryset.filter(assignments__user_id=int(user)).distinct()
            except (ValueError, TypeError):
                pass

        return queryset

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def _maintenance_assignment_key(self, building_id, system_type_id, so_thu_tu_dot):
        """Chuẩn hóa (công trình, hệ thống, đợt) để so sánh trùng lặp."""
        try:
            return (
                int(building_id) if building_id is not None else None,
                int(system_type_id) if system_type_id is not None else None,
                int(so_thu_tu_dot) if so_thu_tu_dot is not None else None,
            )
        except (TypeError, ValueError):
            return (building_id, system_type_id, so_thu_tu_dot)

    def _find_duplicate_maintenance_task(self, building_id, system_type_id, so_thu_tu_dot, exclude_id=None):
        """Tìm phân công bảo trì trùng khóa (công trình + hệ thống + đợt)."""
        if not (building_id and system_type_id and so_thu_tu_dot):
            return None
        qs = PersonnelTask.objects.filter(
            building_id=building_id,
            system_type_id=system_type_id,
            so_thu_tu_dot=so_thu_tu_dot,
            work_type='maintenance',
            status__in=['active', 'in_progress'],
        )
        if exclude_id is not None:
            qs = qs.exclude(id=exclude_id)
        return qs.first()

    def _recalculate_following_plan_items(self, plan_item, base_date):
        """
        Đồng bộ lại ngày dự kiến cho các đợt còn lại khi đợt hiện tại thay đổi.
        - Nếu đợt sau đã done: giữ nguyên ngay_du_kien/ngay_thuc_hien của đợt đó.
        - Nếu chưa done: cập nhật ngay_du_kien theo chu kỳ.
        """
        if not plan_item or not getattr(plan_item, 'plan', None) or not base_date:
            return

        import logging
        logger = logging.getLogger(__name__)

        base_date = _to_date(base_date)
        if not base_date:
            return

        cycle_months = plan_item.chu_ky_thang or getattr(getattr(plan_item.plan, 'schedule', None), 'cycle_months', None)
        if not cycle_months:
            return

        next_items = list(MaintenancePlanItem.objects.filter(
            plan=plan_item.plan,
            so_thu_tu_dot__gt=plan_item.so_thu_tu_dot
        ).order_by('so_thu_tu_dot'))

        current_base_date = base_date
        to_update = []
        for next_item in next_items:
            next_date = current_base_date + relativedelta(months=cycle_months)

            if plan_item.plan.end_date and next_date > plan_item.plan.end_date:
                break

            if next_item.trang_thai != 'done':
                next_item.ngay_du_kien = next_date
                next_item.chu_ky_thang = cycle_months
                to_update.append(next_item)

            if next_item.trang_thai == 'done' and next_item.ngay_thuc_hien:
                current_base_date = _to_date(next_item.ngay_thuc_hien) or next_date
            else:
                current_base_date = next_date

        if to_update:
            MaintenancePlanItem.objects.bulk_update(to_update, ['ngay_du_kien', 'chu_ky_thang'])
            logger.info(f'[SYNC_NEXT] bulk_update {len(to_update)} plan items after dot={plan_item.so_thu_tu_dot}')

    @action(detail=False, methods=['get'], url_path='in-progress-unique')
    def in_progress_unique(self, request):
        """
        Trả về số lượng UNIQUE theo (building_id + execution_date (calendar day)) cho task bảo trì đang làm.
        Dùng cho Dashboard để tránh phải fetch nhiều trang rồi dedupe client-side.
        """
        try:
            cache_ttl = _cache_ttl_from_request(request, 60)
        except Exception:
            cache_ttl = 60
        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/personnel/tasks/in-progress-unique/'
        cache_key = f"mo:in_progress_unique:{request.user.id}:{getattr(request.user, 'role', '')}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        from django.db.models.functions import TruncDate
        qs = PersonnelTask.objects.filter(
            work_type='maintenance',
            status='in_progress',
        )
        if request.query_params.get('exclude_from_execution_plan') in ('1', 'true', 'yes'):
            qs = qs.filter(from_execution_plan=False)

        # Áp dụng filter theo role giống list nếu cần (giữ logic phân quyền)
        user = request.user
        if getattr(user, 'role', None) == 'technician':
            from app.services.staff_task_service import maintenance_tasks_for_user
            qs = maintenance_tasks_for_user(qs, user)

        # unique theo building + execution_day
        unique_count = qs.annotate(exec_day=TruncDate('execution_date')).values('building_id', 'exec_day').distinct().count()
        raw_count = qs.count()
        payload = {'unique_count': unique_count, 'raw_count': raw_count}
        if cache_ttl > 0:
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)

    @action(detail=False, methods=['get'], url_path='filter-meta')
    def filter_meta(self, request):
        """Meta nhẹ cho bộ lọc (distinct đợt) — không trả danh sách task."""
        qs = self.filter_queryset(self.get_queryset())
        dots = list(
            qs.exclude(so_thu_tu_dot__isnull=True)
            .order_by('so_thu_tu_dot')
            .values_list('so_thu_tu_dot', flat=True)
            .distinct()
        )
        return Response({'dots': dots})

    @action(detail=False, methods=['get'], url_path='kpi-summary')
    def kpi_summary(self, request):
        """
        KPI nhẹ Tổng quan Bảo trì (PersonnelTask).
        Đếm unique: cùng tên công trình + cùng ngày thực hiện = 1.
        Trạng thái: Chưa làm / Đang bảo trì / Hoàn thành.
        Trùng key mà khác trạng thái: ưu tiên Đang bảo trì > Hoàn thành > Chưa làm.
        """
        from app.services.technician_work_access import filter_maintenance_queryset_for_user
        qs = filter_maintenance_queryset_for_user(
            PersonnelTask.objects.filter(
                work_type='maintenance',
                from_execution_plan=False,
            ),
            request.user,
        )
        qs = _apply_year_month_on_field(qs, request, 'execution_date')

        rows = qs.annotate(exec_day=TruncDate('execution_date')).values(
            'building_id', 'building__name', 'exec_day', 'status'
        )

        def _norm_status(raw):
            s = str(raw or '').lower().strip()
            if s in ('in_progress', 'active'):
                return 'in_progress'
            if s == 'completed':
                return 'completed'
            # pending / planned / rỗng / khác → Chưa làm
            return 'pending'

        status_rank = {'in_progress': 2, 'completed': 1, 'pending': 0}
        unique_by_key = {}
        for row in rows:
            name = str(row.get('building__name') or '').strip().lower()
            if name:
                name_key = name
            elif row.get('building_id') is not None:
                name_key = f"id:{row['building_id']}"
            else:
                continue
            day = row.get('exec_day')
            if day is None:
                continue
            status = _norm_status(row.get('status'))
            key = (name_key, day)
            prev = unique_by_key.get(key)
            if prev is None or status_rank[status] > status_rank.get(prev, -1):
                unique_by_key[key] = status

        by_status = {'pending': 0, 'in_progress': 0, 'completed': 0}
        for status in unique_by_key.values():
            by_status[status] += 1
        total = sum(by_status.values())

        return Response({
            'total': total,
            'by_status': by_status,
        })

    @action(detail=False, methods=['get'], url_path='check-duplicate')
    def check_duplicate(self, request):
        """Kiểm tra trùng phân công bảo trì: công trình + hệ thống + đợt."""
        building_id = request.query_params.get('building')
        system_type_id = request.query_params.get('system_type')
        so_thu_tu_dot = request.query_params.get('so_thu_tu_dot')
        exclude_id = request.query_params.get('exclude_id')
        try:
            building_id = int(building_id) if building_id not in (None, '') else None
            system_type_id = int(system_type_id) if system_type_id not in (None, '') else None
            so_thu_tu_dot = int(so_thu_tu_dot) if so_thu_tu_dot not in (None, '') else None
            exclude_id = int(exclude_id) if exclude_id not in (None, '') else None
        except (TypeError, ValueError):
            return Response(
                {'detail': 'building, system_type, so_thu_tu_dot must be integers'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if not (building_id and system_type_id and so_thu_tu_dot):
            return Response({'exists': False})

        task = self._find_duplicate_maintenance_task(
            building_id,
            system_type_id,
            so_thu_tu_dot,
            exclude_id=exclude_id,
        )
        if not task:
            return Response({'exists': False})
        return Response({
            'exists': True,
            'id': task.id,
            'building': task.building_id,
            'system_type': task.system_type_id,
            'so_thu_tu_dot': task.so_thu_tu_dot,
            'status': task.status,
        })

    @action(detail=True, methods=['get', 'put'], url_path='daily-staffing')
    def daily_staffing(self, request, pk=None):
        """Lịch phân công nhân sự theo ngày cho công việc Điều phối."""
        from app.services.personnel_task_daily_staffing import (
            bulk_set_task_daily_staffing,
            get_task_daily_staffing,
        )

        task = self.get_object()

        if request.method == 'GET':
            date_from = request.query_params.get('from')
            date_to = request.query_params.get('to')
            parsed_from = parsed_to = None
            if date_from:
                try:
                    parsed_from = date.fromisoformat(date_from)
                except ValueError:
                    return Response(
                        {'detail': 'from must be ISO date YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            if date_to:
                try:
                    parsed_to = date.fromisoformat(date_to)
                except ValueError:
                    return Response(
                        {'detail': 'to must be ISO date YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            return Response(get_task_daily_staffing(task, date_from=parsed_from, date_to=parsed_to))

        ser = DailyStaffingBulkSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        payload = bulk_set_task_daily_staffing(
            task,
            days=data.get('days') or [],
            date_from=data.get('from_date'),
            date_to=data.get('to_date'),
            replace_range=data.get('replace_range', True),
            personnel_ids=data.get('personnel_ids'),
            created_by=request.user if request.user.is_authenticated else None,
        )
        if getattr(task, 'work_type', None) == 'maintenance':
            try:
                from app.services.staff_task_service import sync_source
                sync_source('maintenance', task.pk)
            except Exception:
                logger.exception('sync staff task after maintenance staffing')
        return Response(payload)

    def create(self, request, *args, **kwargs):
        """Create task with multiple user assignments"""
        if request_updates_overtime_fields(request.data):
            assert_can_manage_overtime(request.user)
        data = dict(request.data)
        user_ids = data.pop('user_ids', [])
        days_payload = data.pop('days', None)
        role = data.pop('role', None)

        # Làm bù đợt nợ của HĐ đã hết hạn (services/round_debts.py)
        makeup_schedule_id = data.pop('makeup_schedule_id', None)
        makeup_schedule = None
        if makeup_schedule_id and data.get('work_type') == 'maintenance':
            from app.services.round_debts import MakeupError, check_makeup

            try:
                makeup_schedule = check_makeup(
                    makeup_schedule_id, data.get('building'), data.get('system_type'), data.get('so_thu_tu_dot'),
                )
            except MakeupError as exc:
                return Response({'makeup_schedule_id': str(exc)}, status=http_status.HTTP_400_BAD_REQUEST)

        # Validation cho phân công bảo trì - chỉ cảnh báo, không block
        warning_message = None
        
        # Kiểm tra MaintenanceSchedule cho công việc bảo trì
        if data.get('work_type') == 'maintenance':
            building_id = data.get('building')
            system_type_id = data.get('system_type')
            so_thu_tu_dot = data.get('so_thu_tu_dot')
            
            # Kiểm tra phân công trùng: cùng công trình + đợt + hệ thống (chỉ cảnh báo)
            if building_id and system_type_id and so_thu_tu_dot and not makeup_schedule:
                existing_task = self._find_duplicate_maintenance_task(
                    building_id, system_type_id, so_thu_tu_dot,
                    exclude_id=kwargs.get('pk') if 'pk' in kwargs else None,
                )
                if existing_task:
                    warning_message = f'Cảnh báo: Đã có phân công bảo trì đợt {so_thu_tu_dot} cho công trình và hệ thống này. Vui lòng kiểm tra lại.'
        
        # Validation cho phân công bảo trì - kiểm tra đợt kế tiếp dựa trên thời gian thực
        if data.get('work_type') == 'maintenance' and not makeup_schedule:
            building_id = data.get('building')
            system_type_id = data.get('system_type')
            execution_date_str = data.get('execution_date')
            so_thu_tu_dot = data.get('so_thu_tu_dot')
            
            # Kiểm tra nếu công trình và hệ thống đã được chọn
            if building_id and system_type_id:
                schedule = _resolve_maintenance_schedule_for_task(
                    building_id, system_type_id, None, None
                )
                
                if not schedule:
                    import logging
                    logger = logging.getLogger(__name__)
                    logger.warning(f'No MaintenanceSchedule found for building_id={building_id}, system_type_id={system_type_id}')
                    
                    if warning_message:
                        warning_message += "\n"
                    else:
                        warning_message = ""
                    warning_message += "Công trình chưa có hợp đồng hệ thống này"
            
            if building_id and system_type_id and execution_date_str:
                try:
                    if isinstance(execution_date_str, str):
                        if 'T' in execution_date_str:
                            execution_date = datetime.fromisoformat(execution_date_str.replace('Z', '+00:00')).date()
                        else:
                            execution_date = date.fromisoformat(execution_date_str)
                    else:
                        execution_date = getattr(execution_date_str, 'date', lambda: execution_date_str)() if hasattr(execution_date_str, 'date') else execution_date_str
                    today = date.today()
                    
                    # Tìm MaintenanceSchedule và MaintenancePlan theo ngày thực hiện / HĐ hiện hành
                    schedule = _resolve_maintenance_schedule_for_task(
                        building_id, system_type_id, execution_date, None
                    )
                    
                    if schedule:
                        plan = getattr(schedule, 'plan', None)
                        if not plan:
                            from .models import MaintenancePlan
                            plan = MaintenancePlan.objects.filter(schedule=schedule).first()
                        contract_start, contract_end = _resolve_contract_dates(schedule, plan)
                        
                        # Kiểm tra nếu chọn đợt kế tiếp nhưng chưa đến ngày (trong cùng kỳ HĐ)
                        existing_tasks_qs = PersonnelTask.objects.filter(
                            building_id=building_id,
                            system_type_id=system_type_id,
                            work_type='maintenance',
                            status='active'
                        )
                        if contract_start:
                            existing_tasks_qs = existing_tasks_qs.filter(
                                execution_date__date__gte=_to_date(contract_start)
                            )
                        if contract_end:
                            existing_tasks_qs = existing_tasks_qs.filter(
                                execution_date__date__lte=_to_date(contract_end)
                            )
                        existing_tasks = existing_tasks_qs.order_by('so_thu_tu_dot')
                        
                        if existing_tasks.exists():
                            last_task = existing_tasks.last()
                            last_dot = last_task.so_thu_tu_dot or 0
                            
                            if so_thu_tu_dot and so_thu_tu_dot > last_dot:
                                next_expected_date = last_task.execution_date + relativedelta(months=schedule.cycle_months)
                                
                                if execution_date < next_expected_date and today < next_expected_date:
                                    if warning_message:
                                        warning_message += "\n"
                                    else:
                                        warning_message = ""
                                    warning_message += f"Lịch bảo trì chưa đến đợt tiếp theo. Ngày dự kiến: {next_expected_date.strftime('%d/%m/%Y')}"
                        
                        # Kiểm tra ngày thực hiện với các phân công trước đó (cùng kỳ HĐ)
                        prev_tasks_qs = PersonnelTask.objects.filter(
                            building_id=building_id,
                            system_type_id=system_type_id,
                            work_type='maintenance',
                            status='active'
                        ).exclude(id=kwargs.get('pk') if 'pk' in kwargs else None)
                        if contract_start:
                            prev_tasks_qs = prev_tasks_qs.filter(
                                execution_date__date__gte=_to_date(contract_start)
                            )
                        if contract_end:
                            prev_tasks_qs = prev_tasks_qs.filter(
                                execution_date__date__lte=_to_date(contract_end)
                            )
                        prev_tasks = prev_tasks_qs.order_by('execution_date')
                        
                        if prev_tasks.exists():
                            last_task = prev_tasks.last()
                            last_execution_date = last_task.execution_date
                            if hasattr(last_execution_date, 'date'):
                                last_execution_date = last_execution_date.date()
                            cycle_months = schedule.cycle_months
                            
                            # Tính số ngày từ lần phân công trước
                            days_diff = (execution_date - last_execution_date).days
                            
                            # Tính số ngày tối thiểu dựa trên chu kỳ (chu kỳ * 25 ngày)
                            min_days = cycle_months * 25
                            
                            # Nếu chọn đợt kế tiếp nhưng chưa đủ thời gian
                            if so_thu_tu_dot and last_task.so_thu_tu_dot and so_thu_tu_dot > last_task.so_thu_tu_dot:
                                next_expected_date = last_execution_date + relativedelta(months=cycle_months)
                                
                                if execution_date < next_expected_date and today < next_expected_date:
                                    if warning_message:
                                        warning_message += "\n"
                                    else:
                                        warning_message = ""
                                    warning_message += f"Lịch bảo trì chưa đến đợt tiếp theo. Ngày dự kiến: {next_expected_date.strftime('%d/%m/%Y')}"
                            elif days_diff < min_days:
                                # Chỉ cảnh báo, không block
                                if warning_message:
                                    warning_message += "\n"
                                else:
                                    warning_message = ""
                                warning_message += f"Ngày thực hiện quá sớm so với chu kỳ {cycle_months} tháng. Khoảng cách tối thiểu: {min_days} ngày"
                except (ValueError, TypeError) as e:
                    # Nếu không parse được date, bỏ qua validation này
                    pass
        
        # Lưu incident_id nếu có (cho incident tasks)
        incident_id = data.pop('incident_id', None)
        if incident_id:
            data['incident'] = incident_id
        if data.get('work_type') == 'incident' and not data.get('incident') and not incident_id:
            return Response(
                {
                    'incident': (
                        'Công việc sự cố phải gắn phiếu Sự cố. '
                        'Hãy phân công từ trang Sự cố, không tạo task sự cố độc lập.'
                    ),
                },
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        # Lấy system_type từ sự cố khi tạo task đột xuất (nếu chưa có)
        if incident_id and data.get('work_type') == 'incident' and not data.get('system_type'):
            try:
                incident = Incident.objects.get(id=incident_id)
                data['system_type'] = incident.system_type_id
            except Incident.DoesNotExist:
                pass

        # Validation: Ngày kết thúc không được nhỏ hơn ngày bắt đầu
        execution_date_str = data.get('execution_date')
        end_date_str = data.get('end_date')
        if execution_date_str and end_date_str:
            try:
                if isinstance(execution_date_str, str):
                    if 'T' in execution_date_str:
                        execution_date_val = datetime.fromisoformat(execution_date_str.replace('Z', '+00:00'))
                    else:
                        execution_date_val = datetime.fromisoformat(execution_date_str)
                else:
                    execution_date_val = execution_date_str
                
                if isinstance(end_date_str, str):
                    if 'T' in end_date_str:
                        end_date_val = datetime.fromisoformat(end_date_str.replace('Z', '+00:00'))
                    else:
                        end_date_val = datetime.fromisoformat(end_date_str)
                else:
                    end_date_val = end_date_str
                
                if end_date_val < execution_date_val:
                    return Response(
                        {'error': 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu'},
                        status=http_status.HTTP_400_BAD_REQUEST
                    )
            except (ValueError, TypeError) as e:
                # Nếu không parse được, để serializer xử lý
                pass
        
        from app.services.technician_work_access import pin_technician_leader
        data = pin_technician_leader(data, request.user, 'leader')
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        task = serializer.save()
        if makeup_schedule is not None:
            from app.services.round_debts import link_makeup

            link_makeup(task, makeup_schedule, task.so_thu_tu_dot, request.user)
        elif task.work_type == 'maintenance':
            # Việc đợt N làm sau khi HĐ cũ hết hạn mà không bấm «Làm bù» → tự nhận ra (round_debts.infer_makeup)
            from app.services.round_debts import auto_link

            auto_link(task, request.user)
        
        # Hoàn thành Công việc sự cố → cập nhật trạng thái trang Sự cố
        if task.work_type == 'incident' and task.status == 'completed':
            _mark_incident_resolved_from_personnel_task(
                task,
                preferred_incident_id=incident_id or task.incident_id,
                request_user=request.user,
            )
        
        # Create assignments + daily staffing
        from app.services.personnel_task_daily_staffing import apply_days_or_seed_from_user_ids
        apply_days_or_seed_from_user_ids(
            task,
            days=days_payload if isinstance(days_payload, list) else None,
            user_ids=user_ids if user_ids is not None else None,
            created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
            role=role or '',
        )

        # Đồng bộ ngược Người phụ trách / Nhân viên → trang Sự cố
        if task.work_type == 'incident' and task.incident_id:
            try:
                from app.services.incident_workflow import sync_incident_from_personnel_task
                sync_incident_from_personnel_task(task)
                _bump_incidents_cache_version()
            except Exception as sync_exc:
                import logging
                logging.getLogger(__name__).warning('[CREATE] incident reverse sync skipped: %s', sync_exc)
        
        # Nếu là phân công bảo trì, cập nhật MaintenancePlanItem (kể cả task từ trang Kế hoạch thực hiện)
        import logging
        logger = logging.getLogger(__name__)
        from_execution_plan = getattr(task, 'from_execution_plan', False)
        if from_execution_plan:
            logger.info(f'[CREATE] PersonnelTask {task.id} from_execution_plan=True: vẫn đồng bộ MaintenancePlanItem để cập nhật đúng Đợt bảo trì.')
        if task.work_type == 'maintenance' and task.building and task.system_type:
            logger.info(f'[CREATE] ===== STARTING SYNC FOR PersonnelTask {task.id} =====')
            logger.info(f'[CREATE] PersonnelTask {task.id}: work_type={task.work_type}, building_id={task.building_id}, system_type_id={task.system_type_id}, so_thu_tu_dot={task.so_thu_tu_dot}, execution_date={task.execution_date}, end_date={task.end_date}')
            try:
                
                # Tìm MaintenanceSchedule và MaintenancePlan
                schedule = _resolve_maintenance_schedule_for_task(
                    task.building, task.system_type, task.execution_date, None, task=task
                )
                
                if not schedule:
                    logger.warning(f'[CREATE] No schedule found for building_id={task.building_id}, system_type_id={task.system_type_id}')
                else:
                    logger.info(f'[CREATE] Found schedule {schedule.id} for building_id={task.building_id}, system_type_id={task.system_type_id}')
                    # Lấy plan qua OneToOneField (schedule.plan)
                    plan = getattr(schedule, 'plan', None)
                    
                    # QUAN TRỌNG: Tự động tìm đợt dựa trên thời gian thực nếu chưa có so_thu_tu_dot
                    if plan and not task.so_thu_tu_dot and task.execution_date:
                        # Tìm đợt có khoảng thời gian chứa execution_date và end_date
                        execution_date_for_search = task.execution_date
                        if hasattr(execution_date_for_search, 'date'):
                            execution_date_for_search = execution_date_for_search.date()
                        
                        end_date_for_search = task.end_date.date() if task.end_date and hasattr(task.end_date, 'date') else None
                        
                        # Lấy tất cả các đợt của plan này
                        plan_items = MaintenancePlanItem.objects.filter(
                            plan=plan
                        ).order_by('so_thu_tu_dot')
                        
                        for plan_item in plan_items:
                            if not plan_item.ngay_du_kien:
                                continue
                            
                            # Tính ngày kết thúc của đợt (ngày bắt đầu + chu kỳ)
                            item_start_date = plan_item.ngay_du_kien
                            item_end_date = item_start_date + relativedelta(months=plan_item.chu_ky_thang or schedule.cycle_months)
                            
                            # Kiểm tra xem execution_date và end_date có nằm trong khoảng thời gian của đợt này không
                            exec_in_range = item_start_date <= execution_date_for_search < item_end_date
                            end_in_range = not end_date_for_search or (item_start_date <= end_date_for_search < item_end_date)
                            
                            if exec_in_range and end_in_range:
                                task.so_thu_tu_dot = plan_item.so_thu_tu_dot
                                task.save(update_fields=['so_thu_tu_dot'])
                                logger.info(f'[CREATE] Auto-detected so_thu_tu_dot={plan_item.so_thu_tu_dot} based on execution_date={execution_date_for_search} and end_date={end_date_for_search}')
                                break
                    
                    # Nếu chưa có plan, tạo mới từ schedule
                    if not plan:
                        logger.info(f'[CREATE] No plan found for schedule {schedule.id}, creating new plan')
                        # Tạo MaintenancePlan từ schedule
                        start_date = _to_date(schedule.last_maintenance_date) or _to_date(task.execution_date)
                        end_date = _to_date(schedule.next_maintenance_date)
                        
                        if not end_date and start_date:
                            # Fallback: hết HĐ = ngày trước kỷ niệm 1 năm (khớp nghiệp vụ 3 đợt/năm với chu kỳ 4 tháng)
                            end_date = start_date + relativedelta(years=1) - timedelta(days=1)
                        
                        try:
                            plan = MaintenancePlan.objects.create(
                                schedule=schedule,
                                start_date=start_date,
                                end_date=end_date,
                                status='active'
                            )
                            logger.info(f'[CREATE] Created MaintenancePlan {plan.id} for schedule={schedule.id}')
                        except Exception as e:
                            logger.error(f'[CREATE] Error creating MaintenancePlan: {str(e)}')
                            import traceback
                            logger.error(traceback.format_exc())
                            raise
                    else:
                        logger.info(f'[CREATE] Found existing plan {plan.id} for schedule {schedule.id}')
                    
                    if plan:
                        cycle_months = schedule.cycle_months
                        start_date = plan.start_date
                        
                        # Đảm bảo so_thu_tu_dot có giá trị trước khi kiểm tra MaintenancePlanItem
                        so_thu_tu_dot = task.so_thu_tu_dot
                        
                        # KHÔNG đồng bộ từ Đợt sang Task - chỉ đồng bộ từ Task sang Đợt
                        # Người dùng tự nhập ngày bắt đầu và trạng thái trong Task
                        
                        # Sử dụng execution_date nếu có, nếu không thì dùng ngày hiện tại (chuẩn hóa về date cho so sánh)
                        execution_date = task.execution_date or date.today()
                        if hasattr(execution_date, 'date'):
                            execution_date = execution_date.date()
                        
                        # QUAN TRỌNG: Tự động tính đợt và ngày thực hiện cho các chu kỳ từ 2026 trở đi
                        # CHỈ tính nếu chưa có so_thu_tu_dot (không override nếu đã có từ MaintenancePlanItem)
                        if not so_thu_tu_dot:
                            cutoff_date = date(2025, 12, 31)  # 31/12/2025
                            year_2026_start = date(2026, 1, 1)  # 01/01/2026
                            
                            # Nếu execution_date < 2026, tính đợt từ start_date như cũ
                            # Nếu execution_date >= 2026, tính đợt từ chu kỳ tiếp theo của năm 2026
                            if execution_date < year_2026_start:
                                # Đợt cũ: tính từ start_date như cũ
                                months_diff = (execution_date.year - start_date.year) * 12 + (execution_date.month - start_date.month)
                                calculated_dot = (months_diff // cycle_months) + 1
                                task.so_thu_tu_dot = calculated_dot
                                task.save(update_fields=['so_thu_tu_dot'])
                                logger.info(f'[CREATE] Calculated so_thu_tu_dot={calculated_dot} for old cycle PersonnelTask {task.id} (execution_date={execution_date} < 2026)')
                            else:
                                # Đợt từ 2026 trở đi: tính từ chu kỳ tiếp theo của năm 2026
                                # Tìm đợt đầu tiên của năm 2026
                                # Đợt đầu tiên của 2026 = start_date + chu kỳ * số đợt đến 2026
                                # Tính số đợt từ start_date đến 01/01/2026
                                months_to_2026 = (year_2026_start.year - start_date.year) * 12 + (year_2026_start.month - start_date.month)
                                dots_to_2026 = (months_to_2026 // cycle_months) + 1
                                
                                # Tính ngày bắt đầu của đợt đầu tiên năm 2026
                                first_dot_2026_date = start_date + relativedelta(months=cycle_months * (dots_to_2026 - 1))
                                
                                # Tính số đợt từ đợt đầu tiên năm 2026 đến execution_date
                                months_from_2026_start = (execution_date.year - first_dot_2026_date.year) * 12 + (execution_date.month - first_dot_2026_date.month)
                                dots_from_2026 = (months_from_2026_start // cycle_months) + 1
                                
                                calculated_dot = dots_to_2026 + dots_from_2026 - 1
                                task.so_thu_tu_dot = calculated_dot
                                
                                # Tự động cập nhật ngày thực hiện = ngày bắt đầu của chu kỳ tiếp theo nếu nằm trong đợt
                                # Tính ngày bắt đầu của đợt này
                                dot_start_date = start_date + relativedelta(months=cycle_months * (calculated_dot - 1))
                                
                                # Nếu execution_date nằm trong khoảng của đợt này, dùng ngày bắt đầu đợt
                                dot_end_date = dot_start_date + relativedelta(months=cycle_months) - timedelta(days=1)
                                if dot_start_date <= execution_date <= dot_end_date:
                                    task.execution_date = dot_start_date
                                    logger.info(f'[CREATE] Updated execution_date to dot start date: {dot_start_date} for PersonnelTask {task.id}')
                                    task.save(update_fields=['so_thu_tu_dot', 'execution_date'])
                                else:
                                    task.save(update_fields=['so_thu_tu_dot'])
                                logger.info(f'[CREATE] Calculated so_thu_tu_dot={calculated_dot} for 2026+ cycle PersonnelTask {task.id} (execution_date={execution_date}, dot_start_date={dot_start_date})')
                        
                        # Đảm bảo so_thu_tu_dot có giá trị (chuẩn hóa int)
                        try:
                            so_thu_tu_dot = int(task.so_thu_tu_dot or 1)
                        except (TypeError, ValueError):
                            so_thu_tu_dot = 1
                        if task.so_thu_tu_dot != so_thu_tu_dot:
                            task.so_thu_tu_dot = so_thu_tu_dot
                            task.save(update_fields=['so_thu_tu_dot'])
                        
                        # Tìm hoặc tạo MaintenancePlanItem và đồng bộ trạng thái từ PersonnelTask
                        try:
                            logger.info(f'[CREATE] Looking for MaintenancePlanItem: plan_id={plan.id}, so_thu_tu_dot={so_thu_tu_dot}')
                            plan_item, created = MaintenancePlanItem.objects.get_or_create(
                                plan=plan,
                                so_thu_tu_dot=so_thu_tu_dot,
                                defaults={
                                    'chu_ky_thang': cycle_months,
                                    'ngay_du_kien': execution_date,  # Ngày dự kiến
                                    'ngay_thuc_hien': None,
                                    'trang_thai': 'planned',  # Tạm thời set planned, sẽ đồng bộ ngay sau đó
                                }
                            )
                            
                            logger.info(f'[CREATE] MaintenancePlanItem {"created" if created else "found"}: id={plan_item.id}, current_trang_thai={plan_item.trang_thai}')
                            
                            # QUAN TRỌNG: LUÔN đồng bộ "Ngày bắt đầu" từ PersonnelTask sang MaintenancePlanItem
                            # Ngày dự kiến (ngay_du_kien) của đợt bảo trì phải khớp với ngày thực hiện (execution_date) của task
                            # Chuẩn hóa execution_date về date nếu là datetime
                            execution_date_for_plan = execution_date
                            if hasattr(execution_date, 'date'):
                                execution_date_for_plan = execution_date.date()
                            
                            # Việc làm sau ngày hết HĐ (làm bù đợt nợ): giữ ngày đợt trong kỳ HĐ, không dời các đợt sau
                            _hd_end = _to_date(_resolve_contract_dates(schedule, plan)[1])
                            after_contract = bool(_hd_end and _to_date(execution_date_for_plan) and _to_date(execution_date_for_plan) > _hd_end)
                            if not after_contract:
                                plan_item.ngay_du_kien = execution_date_for_plan
                            plan_item.chu_ky_thang = cycle_months
                            logger.info(f'[CREATE] ✓ Synced plan_item.ngay_du_kien from task.execution_date: {execution_date} -> {execution_date_for_plan}')
                            
                            # Xác định trạng thái dựa trên PersonnelTask
                            today = date.today()
                            logger.info(f'[CREATE] PersonnelTask {task.id}: status={task.status} (type={type(task.status).__name__}), end_date={task.end_date}, execution_date={execution_date}, today={today}')
                            
                            # Ưu tiên kiểm tra status của PersonnelTask
                            # Kiểm tra cả 'completed' và 'done' để đảm bảo tương thích
                            # Chuyển về lowercase và strip để tránh vấn đề về case sensitivity
                            task_status_str = str(task.status).lower().strip() if task.status else ''
                            logger.info(f'[CREATE] task_status_str={task_status_str}, original_status={task.status}')
                            
                            if task_status_str in ['completed', 'done']:
                                # Đã hoàn thành - GIỐNG HỆT logic cho in_progress
                                plan_item.trang_thai = 'done'
                                plan_item.ngay_thuc_hien = task.end_date if task.end_date else execution_date
                                logger.info(f'[CREATE] ✓ Setting status to DONE (task.status={task.status}, task_status_str={task_status_str})')
                            elif task_status_str == 'in_progress':
                                # Đang làm
                                plan_item.trang_thai = 'in_progress'
                                plan_item.ngay_thuc_hien = execution_date
                                logger.info(f'[CREATE] ✓ Setting status to IN_PROGRESS (task.status={task.status}, task_status_str={task_status_str})')
                            elif task.end_date and _to_date(task.end_date) and _to_date(task.end_date) <= today:
                                # Fallback: Kiểm tra end_date nếu không có status rõ ràng
                                plan_item.trang_thai = 'done'
                                plan_item.ngay_thuc_hien = task.end_date
                                logger.info(f'[CREATE] Setting status to DONE (end_date={task.end_date} <= today={today}, task_status_str={task_status_str})')
                            else:
                                # Đang làm (có PersonnelTask nhưng chưa hoàn thành)
                                plan_item.trang_thai = 'in_progress'
                                plan_item.ngay_thuc_hien = execution_date
                                logger.info(f'[CREATE] Setting status to IN_PROGRESS (default, task_status_str={task_status_str})')
                            
                            plan_item.save()
                            logger.info(f'[CREATE] Saved MaintenancePlanItem {plan_item.id} with trang_thai={plan_item.trang_thai}')

                            # Tự động cập nhật các đợt còn lại theo chu kỳ
                            next_base_date = plan_item.ngay_thuc_hien if plan_item.trang_thai == 'done' and plan_item.ngay_thuc_hien else plan_item.ngay_du_kien
                            if not after_contract:
                                self._recalculate_following_plan_items(plan_item, next_base_date)
                            
                            if created:
                                logger.info(f'[CREATE] Created and synced MaintenancePlanItem: plan={plan.id}, dot={so_thu_tu_dot}, trang_thai={plan_item.trang_thai} from PersonnelTask {task.id}')
                            else:
                                logger.info(f'[CREATE] Updated and synced MaintenancePlanItem: plan={plan.id}, dot={so_thu_tu_dot}, trang_thai={plan_item.trang_thai} from PersonnelTask {task.id}')
                            
                            # QUAN TRỌNG: CHỈ cập nhật đúng đợt được chỉ định bởi so_thu_tu_dot
                            # KHÔNG cập nhật các đợt khác để tránh ảnh hưởng đến các đợt khác
                        except Exception as e:
                            logger.error(f'[CREATE] Error creating/updating MaintenancePlanItem: {str(e)}')
                            import traceback
                            logger.error(traceback.format_exc())
                            # Không raise để không block việc tạo task
                    else:
                        logger.warning(f'[CREATE] No plan found after checking schedule {schedule.id}')
            except Exception as e:
                # Log lỗi nhưng không block việc tạo task
                import traceback
                logger.error(f'[CREATE] ===== ERROR updating MaintenancePlanItem in create =====')
                logger.error(f'[CREATE] PersonnelTask {task.id}: {str(e)}')
                logger.error(f'[CREATE] Traceback: {traceback.format_exc()}')
            finally:
                logger.info(f'[CREATE] ===== FINISHED SYNC FOR PersonnelTask {task.id} =====')
            _bump_from_schedules_cache_version()
        else:
            logger.warning(f'[CREATE] Skipping sync - PersonnelTask {task.id}: work_type={task.work_type}, building={task.building_id}, system_type={task.system_type_id}, execution_date={task.execution_date}')
        
        response_data = serializer.data
        if warning_message:
            import logging
            logger = logging.getLogger(__name__)
            logger.info(f'Warning message for task creation: {warning_message}')
            response_data['warning'] = warning_message
        
        headers = self.get_success_headers(serializer.data)
        return Response(response_data, status=http_status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs):
        """Update task and assignments"""
        if request_updates_overtime_fields(request.data):
            assert_can_manage_overtime(request.user)
        import logging
        from rest_framework.exceptions import ValidationError
        from django.db import transaction
        
        logger = logging.getLogger(__name__)
        logger.debug('[UPDATE] Request keys: %s', list(request.data.keys()) if request.data else [])

        # get_object: 404 / 403 do DRF trả đúng mã, không bọc thành lỗi khác
        instance = self.get_object()
        logger.info(f'[UPDATE] Instance before update: id={instance.id}, work_type={instance.work_type}, building_id={instance.building_id}, system_type_id={instance.system_type_id}, status={instance.status}')
        
        from app.services.technician_work_access import pin_technician_leader
        data = pin_technician_leader(dict(request.data) if request.data else {}, request.user, 'leader')
        # Gộp request.FILES - DRF tách form fields và file uploads
        if request.FILES:
            for k, v in request.FILES.items():
                data[k] = v
        user_ids = data.pop('user_ids', None)
        days_payload = data.pop('days', None)
        role = data.pop('role', None)
        
        logger.info(f'[UPDATE] Data to update: {data}')
        
        # Validation cảnh báo nếu có phân công trùng
        warning_message = None
        if data.get('work_type') == 'maintenance' or instance.work_type == 'maintenance':
            try:
                building_id = data.get('building') or instance.building_id
                system_type_id = data.get('system_type') or instance.system_type_id
                so_thu_tu_dot = data.get('so_thu_tu_dot') or instance.so_thu_tu_dot
                
                if building_id and system_type_id:
                    exec_for_schedule = data.get('execution_date') or instance.execution_date
                    schedule = _resolve_maintenance_schedule_for_task(
                        building_id, system_type_id, exec_for_schedule, None
                    )
                    
                    if not schedule:
                        warning_message = "Công trình chưa có hợp đồng hệ thống này"
                
                if building_id and system_type_id and so_thu_tu_dot:
                    new_key = self._maintenance_assignment_key(building_id, system_type_id, so_thu_tu_dot)
                    old_key = self._maintenance_assignment_key(
                        instance.building_id, instance.system_type_id, instance.so_thu_tu_dot
                    )
                    if new_key != old_key:
                        existing_task = self._find_duplicate_maintenance_task(
                            building_id, system_type_id, so_thu_tu_dot,
                            exclude_id=instance.id,
                        )
                        if existing_task:
                            if warning_message:
                                warning_message += "\n"
                            else:
                                warning_message = ""
                            warning_message += (
                                f'Cảnh báo: Đã có phân công bảo trì đợt {so_thu_tu_dot} '
                                f'cho công trình và hệ thống này. Vui lòng kiểm tra lại.'
                            )
            except Exception as e:
                logger.warning(f'[UPDATE] Maintenance pre-validation skipped: {e}')
        
        # Lưu incident_id nếu có (cho incident tasks)
        incident_id = data.pop('incident_id', None)
        if incident_id is not None:
            data['incident'] = incident_id
        effective_work_type = data.get('work_type') or instance.work_type
        effective_incident = (
            data['incident'] if 'incident' in data
            else (incident_id if incident_id is not None else instance.incident_id)
        )
        if effective_work_type == 'incident' and not effective_incident:
            return Response(
                {
                    'incident': (
                        'Công việc sự cố phải gắn phiếu Sự cố. '
                        'Hãy phân công từ trang Sự cố, không tạo task sự cố độc lập.'
                    ),
                },
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        # Lấy system_type từ sự cố khi cập nhật task đột xuất (nếu chưa có)
        if incident_id and (data.get('work_type') == 'incident' or instance.work_type == 'incident'):
            if not data.get('system_type') and not instance.system_type_id:
                try:
                    incident = Incident.objects.get(id=incident_id)
                    data['system_type'] = incident.system_type_id
                except Incident.DoesNotExist:
                    pass
        old_status = instance.status
        old_work_type = instance.work_type

        # Xử lý xoá ảnh biên bản kiểm tra sự cố
        for field, delete_key in [
            ('inspection_image', 'delete_inspection_image'),
            ('inspection_image_2', 'delete_inspection_image_2'),
            ('inspection_image_3', 'delete_inspection_image_3'),
        ]:
            delete_val = data.get(delete_key)
            if isinstance(delete_val, list):
                delete_val = delete_val[0] if delete_val else None
            if delete_val is not None and str(delete_val).strip().lower() == 'true':
                img = getattr(instance, field, None)
                if img:
                    img.delete(save=False)
                data[field] = None
            data.pop(delete_key, None)

        # Chỉ giữ các trường được phép cập nhật, loại bỏ giá trị rỗng/không hợp lệ
        IMAGE_FIELDS = {'inspection_image', 'inspection_image_2', 'inspection_image_3'}
        ALLOWED_UPDATE_FIELDS = {
            'phuong_an_khac_phuc', 'inspection_image', 'inspection_image_2', 'inspection_image_3',
            'building', 'incident', 'work_type', 'system_type', 'execution_date', 'end_date',
            'so_thu_tu_dot', 'leader', 'description', 'status',
            # «Số ngày thực hiện» (PlannedDaysMixin → WorkPlanTarget)
            'planned_days',
            # Trạng thái dropdown của trang "Kế hoạch thực hiện"
            'execution_plan_status',
            # Ngày tạm ngưng (cho Lịch công tác - trạng thái Đang tạm ngừng)
            'excluded_dates', 'excluded_date_notes',
            # Ngày ngoài giờ Chủ nhật (Lịch công tác)
            'overtime_dates', 'overtime_date_notes',
        }
        JSON_ARRAY_UPDATE_FIELDS = frozenset({'excluded_dates', 'overtime_dates'})
        filtered_data = {}
        for k, v in data.items():
            if k not in ALLOWED_UPDATE_FIELDS:
                continue
            # FormData/QueryDict: scalar fields có thể là list 1 phần tử — KHÔNG áp dụng cho JSON array
            if isinstance(v, list) and k not in IMAGE_FIELDS and k not in JSON_ARRAY_UPDATE_FIELDS:
                v = v[0] if v else None
            if k in JSON_ARRAY_UPDATE_FIELDS and v is None:
                v = []
            if k in IMAGE_FIELDS:
                # Chỉ truyền khi có file thật hoặc None (đã xóa)
                if v is None or (hasattr(v, 'read') and hasattr(v, 'name')):
                    filtered_data[k] = v
            else:
                filtered_data[k] = v

        # Wrap entire update in transaction for data consistency
        try:
            with transaction.atomic():
                serializer = self.get_serializer(instance, data=filtered_data, partial=True)
                try:
                    serializer.is_valid(raise_exception=True)
                except ValidationError as e:
                    logger.error(f'[UPDATE] ValidationError: {e.detail}')
                    raise
                task = serializer.save()
                
                # Refresh task từ DB để đảm bảo có dữ liệu mới nhất (đặc biệt là status)
                task.refresh_from_db()
                logger.info(f'[UPDATE] Task after save and refresh: id={task.id}, work_type={task.work_type}, building_id={task.building_id}, system_type_id={task.system_type_id}, status={task.status}, building={task.building}, system_type={task.system_type}')
                
                # Hoàn thành Công việc sự cố → cập nhật trang Sự cố (resolved) + ẩn Dashboard
                if task.work_type == 'incident' and task.status == 'completed' and old_status != 'completed':
                    _mark_incident_resolved_from_personnel_task(
                        task,
                        preferred_incident_id=incident_id or task.incident_id,
                        request_user=request.user,
                    )

                # Đồng bộ vị trí vật tư kho khi hoàn thành task bảo trì / sự cố
                if (
                    task.work_type in ('maintenance', 'incident')
                    and task.status in ('completed', 'done')
                    and old_status not in ('completed', 'done')
                ):
                    try:
                        from .services.warehouse_service import advance_assets_after_personnel_task_completed
                        advance_assets_after_personnel_task_completed(task)
                    except Exception as wh_exc:
                        logger.warning('[UPDATE] warehouse advance skipped: %s', wh_exc)
                
                # Update assignments / daily staffing if provided
                if user_ids is not None or days_payload is not None:
                    from app.services.personnel_task_daily_staffing import apply_days_or_seed_from_user_ids
                    apply_days_or_seed_from_user_ids(
                        task,
                        days=days_payload if isinstance(days_payload, list) else None,
                        user_ids=user_ids if user_ids is not None else None,
                        created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
                        role=role or '',
                    )

                # Đồng bộ ngược Người phụ trách / Nhân viên → trang Sự cố
                if task.work_type == 'incident' and task.incident_id:
                    try:
                        from app.services.incident_workflow import sync_incident_from_personnel_task
                        sync_incident_from_personnel_task(task)
                        _bump_incidents_cache_version()
                    except Exception as sync_exc:
                        logger.warning('[UPDATE] incident reverse sync skipped: %s', sync_exc)
                
                # Nếu là phân công bảo trì, cập nhật MaintenancePlanItem (kể cả task từ Kế hoạch thực hiện)
                logger.info(f'[UPDATE] Checking sync condition: work_type={task.work_type}, building={task.building}, system_type={task.system_type}, building_id={task.building_id}, system_type_id={task.system_type_id}')
                from_execution_plan = getattr(task, 'from_execution_plan', False)
                if from_execution_plan:
                    logger.info(f'[UPDATE] PersonnelTask {task.id} from_execution_plan=True: vẫn đồng bộ MaintenancePlanItem để cập nhật đúng Đợt bảo trì.')
                if task.work_type == 'maintenance' and task.building and task.system_type:
                    logger.info(f'[UPDATE] ===== STARTING SYNC FOR PersonnelTask {task.id} =====')
                    logger.info(f'[UPDATE] PersonnelTask {task.id}: status={task.status}, old_status={old_status}, building_id={task.building_id}, system_type_id={task.system_type_id}, so_thu_tu_dot={task.so_thu_tu_dot}, execution_date={task.execution_date}, end_date={task.end_date}')
                    try:
                        from app.services.round_debts import auto_link

                        auto_link(task, request.user)
                        schedule = _resolve_maintenance_schedule_for_task(
                            task.building, task.system_type, task.execution_date, None, task=task
                        )
                        
                        if not schedule:
                            import logging
                            logger = logging.getLogger(__name__)
                            logger.warning(f'No schedule found for building={task.building_id}, system_type={task.system_type_id}')
                        else:
                            # Lấy plan qua OneToOneField (schedule.plan)
                            plan = getattr(schedule, 'plan', None)
                            
                            # Nếu chưa có plan, tạo mới từ schedule
                            if not plan:
                                import logging
                                logger = logging.getLogger(__name__)
                                # Tạo MaintenancePlan từ schedule
                                start_date = _to_date(schedule.last_maintenance_date) or _to_date(task.execution_date)
                                end_date = _to_date(schedule.next_maintenance_date)
                                
                                if not end_date and start_date:
                                    end_date = start_date + relativedelta(years=1) - timedelta(days=1)
                                
                                try:
                                    plan = MaintenancePlan.objects.create(
                                        schedule=schedule,
                                        start_date=start_date,
                                        end_date=end_date,
                                        status='active'
                                    )
                                    logger.info(f'Created MaintenancePlan for schedule={schedule.id} in update')
                                except Exception as e:
                                    logger.error(f'Error creating MaintenancePlan in update: {str(e)}')
                                    raise
                            
                            if plan:
                                cycle_months = schedule.cycle_months
                                start_date = plan.start_date
                                
                                # Đảm bảo so_thu_tu_dot có giá trị
                                so_thu_tu_dot = task.so_thu_tu_dot
                                
                                # KHÔNG đồng bộ từ Đợt sang Task - chỉ đồng bộ từ Task sang Đợt
                                # Người dùng tự nhập ngày bắt đầu và trạng thái trong Task
                                
                                # Sử dụng execution_date nếu có, nếu không thì dùng ngày hiện tại
                                execution_date = task.execution_date or date.today()
                                if hasattr(execution_date, 'date'):
                                    execution_date = execution_date.date()
                                
                                # Tự động tính đợt nếu chưa có
                                if not so_thu_tu_dot:
                                    months_diff = (execution_date.year - start_date.year) * 12 + (execution_date.month - start_date.month)
                                    calculated_dot = (months_diff // cycle_months) + 1
                                    task.so_thu_tu_dot = calculated_dot
                                    task.save(update_fields=['so_thu_tu_dot'])
                                    logger.info(f'[UPDATE] Calculated so_thu_tu_dot={calculated_dot} for PersonnelTask {task.id}')
                                
                                try:
                                    so_thu_tu_dot = int(task.so_thu_tu_dot or 1)
                                except (TypeError, ValueError):
                                    so_thu_tu_dot = 1
                                
                                # Tìm hoặc tạo MaintenancePlanItem và đồng bộ trạng thái từ PersonnelTask
                                try:
                                    logger.info(f'[UPDATE] Looking for MaintenancePlanItem: plan_id={plan.id}, so_thu_tu_dot={so_thu_tu_dot}')
                                    plan_item, created = MaintenancePlanItem.objects.get_or_create(
                                        plan=plan,
                                        so_thu_tu_dot=so_thu_tu_dot,
                                        defaults={
                                            'chu_ky_thang': cycle_months,
                                            'ngay_du_kien': execution_date,
                                            'ngay_thuc_hien': None,
                                            'trang_thai': 'planned',  # Tạm thời set planned, sẽ đồng bộ ngay sau đó
                                        }
                                    )
                                    
                                    logger.info(f'[UPDATE] MaintenancePlanItem {"created" if created else "found"}: id={plan_item.id}, current_trang_thai={plan_item.trang_thai}')
                                    
                                    # QUAN TRỌNG: LUÔN đồng bộ "Ngày bắt đầu" từ PersonnelTask sang MaintenancePlanItem
                                    # Ngày dự kiến (ngay_du_kien) của đợt bảo trì phải khớp với ngày thực hiện (execution_date) của task
                                    # Chuẩn hóa execution_date về date nếu là datetime
                                    execution_date_for_plan = execution_date
                                    if hasattr(execution_date, 'date'):
                                        execution_date_for_plan = execution_date.date()
                                    
                                    # Việc làm sau ngày hết HĐ (làm bù đợt nợ): giữ ngày đợt trong kỳ HĐ, không dời các đợt sau
                                    _hd_end = _to_date(_resolve_contract_dates(schedule, plan)[1])
                                    after_contract = bool(_hd_end and _to_date(execution_date_for_plan) and _to_date(execution_date_for_plan) > _hd_end)
                                    if not after_contract:
                                        plan_item.ngay_du_kien = execution_date_for_plan
                                    plan_item.chu_ky_thang = cycle_months
                                    logger.info(f'[UPDATE] ✓ Synced plan_item.ngay_du_kien from task.execution_date: {execution_date} -> {execution_date_for_plan}')
                                    
                                    # Xác định trạng thái dựa trên PersonnelTask
                                    today = date.today()
                                    logger.info(f'[UPDATE] PersonnelTask {task.id}: status={task.status} (type={type(task.status).__name__}), end_date={task.end_date}, execution_date={execution_date}, today={today}')
                                    
                                    # Ưu tiên kiểm tra status của PersonnelTask
                                    # Kiểm tra cả 'completed' và 'done' để đảm bảo tương thích
                                    # Chuyển về lowercase và strip để tránh vấn đề về case sensitivity
                                    task_status_str = str(task.status).lower().strip() if task.status else ''
                                    logger.info(f'[UPDATE] task_status_str={task_status_str}, original_status={task.status}')
                                    
                                    if task_status_str in ['completed', 'done']:
                                        # Đã hoàn thành - GIỐNG HỆT logic cho in_progress
                                        plan_item.trang_thai = 'done'
                                        plan_item.ngay_thuc_hien = task.end_date if task.end_date else execution_date
                                        logger.info(f'[UPDATE] ✓ Setting status to DONE (task.status={task.status}, task_status_str={task_status_str})')
                                    elif task_status_str == 'in_progress':
                                        # Đang làm
                                        plan_item.trang_thai = 'in_progress'
                                        plan_item.ngay_thuc_hien = execution_date
                                        logger.info(f'[UPDATE] ✓ Setting status to IN_PROGRESS (task.status={task.status}, task_status_str={task_status_str})')
                                    elif task.end_date and _to_date(task.end_date) and _to_date(task.end_date) <= today:
                                        # Fallback: Kiểm tra end_date nếu không có status rõ ràng
                                        plan_item.trang_thai = 'done'
                                        plan_item.ngay_thuc_hien = task.end_date
                                        logger.info(f'[UPDATE] Setting status to DONE (end_date={task.end_date} <= today={today}, task_status_str={task_status_str})')
                                    else:
                                        # Đang làm (có PersonnelTask nhưng chưa hoàn thành)
                                        plan_item.trang_thai = 'in_progress'
                                        plan_item.ngay_thuc_hien = execution_date
                                        logger.info(f'[UPDATE] Setting status to IN_PROGRESS (default, task_status_str={task_status_str})')
                                    
                                    plan_item.save()
                                    logger.info(f'[UPDATE] Saved MaintenancePlanItem {plan_item.id} with trang_thai={plan_item.trang_thai}')

                                    # Tự động cập nhật các đợt còn lại theo chu kỳ
                                    next_base_date = plan_item.ngay_thuc_hien if plan_item.trang_thai == 'done' and plan_item.ngay_thuc_hien else plan_item.ngay_du_kien
                                    if not after_contract:
                                        self._recalculate_following_plan_items(plan_item, next_base_date)
                                    
                                    if created:
                                        logger.info(f'[UPDATE] Created and synced MaintenancePlanItem: plan={plan.id}, dot={so_thu_tu_dot}, trang_thai={plan_item.trang_thai} from PersonnelTask {task.id}')
                                    else:
                                        logger.info(f'[UPDATE] Updated and synced MaintenancePlanItem: plan={plan.id}, dot={so_thu_tu_dot}, trang_thai={plan_item.trang_thai} from PersonnelTask {task.id}')
                                    
                                    # QUAN TRỌNG: CHỈ cập nhật đúng đợt được chỉ định bởi so_thu_tu_dot
                                    # KHÔNG cập nhật các đợt khác để tránh ảnh hưởng đến các đợt khác
                                except Exception as e:
                                    logger.error(f'[UPDATE] Error creating/updating MaintenancePlanItem: {str(e)}')
                                    import traceback
                                    logger.error(traceback.format_exc())
                                    # Không raise để không block việc cập nhật task
                    except Exception as e:
                        import traceback
                        logger.error(f'[UPDATE] ===== ERROR updating MaintenancePlanItem in update =====')
                        logger.error(f'[UPDATE] PersonnelTask {task.id}: {str(e)}')
                        logger.error(f'[UPDATE] Traceback: {traceback.format_exc()}')
                    finally:
                        logger.info(f'[UPDATE] ===== FINISHED SYNC FOR PersonnelTask {task.id} =====')
                    _bump_from_schedules_cache_version()
                else:
                    logger.warning(f'[UPDATE] Skipping sync - PersonnelTask {task.id}: work_type={task.work_type}, building={task.building_id}, system_type={task.system_type_id}, execution_date={task.execution_date}')
                
                response_data = serializer.data
                if warning_message:
                    logger.info(f'Warning message for task update: {warning_message}')
                    response_data['warning'] = warning_message
                
                logger.info(f'[UPDATE] ===== COMPLETED SUCCESSFULLY =====')
                return Response(response_data)
                
        except ValidationError as e:
            logger.warning('[UPDATE] ValidationError in update: %s', e.detail)
            return Response(
                {'detail': _first_error_message(e.detail), 'errors': e.detail},
                status=http_status.HTTP_400_BAD_REQUEST
            )
        except APIException:
            # PermissionDenied / NotFound… giữ đúng mã HTTP thay vì biến thành 500
            raise
        except Exception:
            logger.exception('[UPDATE] PersonnelTask update failed')
            return Response(
                {'detail': 'Lỗi khi cập nhật công việc. Vui lòng thử lại hoặc liên hệ quản trị viên.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    def perform_destroy(self, instance):
        """Override destroy để reset MaintenancePlanItem khi xóa phân công"""
        _delete_maintenance_personnel_task(instance)


class WorkLogViewSet(viewsets.ModelViewSet):
    queryset = WorkLog.objects.select_related('personnel_task', 'user')
    serializer_class = WorkLogSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('assignments_maintenance',)
    filterset_fields = ['personnel_task', 'user']
    search_fields = ['content']

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class MaintenanceCycleViewSet(viewsets.ModelViewSet):
    queryset = MaintenanceCycle.objects.all()
    serializer_class = MaintenanceCycleSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = MAINTENANCE_PLAN_WRITE_MODULES
    filterset_fields = ['trang_thai', 'so_thang_moi_dot']
    search_fields = ['ten_chu_ky', 'mo_ta_chi_tiet']

    def get_queryset(self):
        queryset = MaintenanceCycle.objects.all()
        # Filter by status if provided
        status = self.request.query_params.get('status', None)
        if status:
            queryset = queryset.filter(trang_thai=status)
        return queryset.order_by('so_thang_moi_dot')


class MaintenancePlanViewSet(viewsets.ModelViewSet):
    queryset = MaintenancePlan.objects.select_related(
        'schedule', 'schedule__building', 'schedule__system_type'
    ).prefetch_related('items').order_by('-id')
    serializer_class = MaintenancePlanSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = MAINTENANCE_PLAN_WRITE_MODULES
    filterset_fields = ['schedule', 'status']
    search_fields = ['schedule__building__name', 'schedule__system_type__name']

    def _sync_plan_item_status_from_personnel_task(self, plan_item, schedule):
        """
        Đồng bộ trạng thái của MaintenancePlanItem từ PersonnelTask tương ứng
        """
        try:
            import logging
            logger = logging.getLogger(__name__)
            
            logger.info(f'[SYNC] Starting sync for plan_item_id={plan_item.id}, dot={plan_item.so_thu_tu_dot}, building_id={schedule.building_id}, system_type_id={schedule.system_type_id}')
            
            # QUAN TRỌNG: Chỉ tìm PersonnelTask theo so_thu_tu_dot chính xác
            # KHÔNG dùng fallback tìm theo ngày gần nhất vì có thể match sai đợt
            personnel_task = PersonnelTask.objects.filter(
                building=schedule.building,
                system_type=schedule.system_type,
                work_type='maintenance',
                so_thu_tu_dot=plan_item.so_thu_tu_dot,
                status='active'
            ).first()
            
            logger.info(f'[SYNC] Looking for PersonnelTask: building={schedule.building_id}, system_type={schedule.system_type_id}, so_thu_tu_dot={plan_item.so_thu_tu_dot}')
            logger.info(f'[SYNC] Found PersonnelTask by so_thu_tu_dot: {personnel_task.id if personnel_task else None}')
            
            # KHÔNG dùng fallback tìm theo ngày gần nhất để tránh match sai đợt
            # Mỗi đợt chỉ được đồng bộ từ task có cùng so_thu_tu_dot
            
            if personnel_task:
                # Có PersonnelTask - đồng bộ trạng thái
                today = date.today()
                logger.info(f'[SYNC] PersonnelTask {personnel_task.id}: end_date={personnel_task.end_date}, execution_date={personnel_task.execution_date}, today={today}')
                
                # Ưu tiên kiểm tra status của PersonnelTask
                # Kiểm tra cả 'completed' và 'done' để đảm bảo tương thích
                # Chuyển về lowercase và strip để tránh vấn đề về case sensitivity
                task_status_str = str(personnel_task.status).lower().strip() if personnel_task.status else ''
                logger.info(f'[SYNC] task_status_str={task_status_str}, original_status={personnel_task.status}')
                
                if task_status_str in ['completed', 'done']:
                    plan_item.trang_thai = 'done'
                    plan_item.ngay_thuc_hien = personnel_task.end_date if personnel_task.end_date else personnel_task.execution_date
                    logger.info(f'[SYNC] ✓ Setting status to DONE (status={personnel_task.status}, task_status_str={task_status_str})')
                elif task_status_str == 'in_progress':
                    plan_item.trang_thai = 'in_progress'
                    plan_item.ngay_thuc_hien = personnel_task.execution_date
                    logger.info(f'[SYNC] ✓ Setting status to IN_PROGRESS (status={personnel_task.status}, task_status_str={task_status_str})')
                elif personnel_task.end_date and _to_date(personnel_task.end_date) and _to_date(personnel_task.end_date) <= today:
                    # Fallback: Kiểm tra end_date nếu không có status rõ ràng
                    plan_item.trang_thai = 'done'
                    plan_item.ngay_thuc_hien = personnel_task.end_date
                    logger.info(f'[SYNC] Setting status to DONE (end_date={personnel_task.end_date} <= today={today})')
                else:
                    plan_item.trang_thai = 'in_progress'
                    plan_item.ngay_thuc_hien = personnel_task.execution_date
                    logger.info(f'[SYNC] Setting status to IN_PROGRESS (default)')
                
                plan_item.save()
                logger.info(f'[SYNC] Successfully synced plan_item {plan_item.id} status to {plan_item.trang_thai} from PersonnelTask {personnel_task.id}')
                return plan_item.trang_thai
            else:
                # Không có PersonnelTask - giữ nguyên trạng thái hiện tại
                # KHÔNG tự động reset về 'planned' để tránh ghi đè trạng thái đã được set thủ công
                logger.warning(f'[SYNC] No PersonnelTask found for plan_item {plan_item.id}, keeping status as {plan_item.trang_thai}')
                # Chỉ reset nếu đang ở trạng thái 'in_progress' (có thể đã được set tự động trước đó)
                # Giữ nguyên nếu là 'planned' hoặc 'done' (có thể đã được set thủ công)
                if plan_item.trang_thai == 'in_progress':
                    plan_item.trang_thai = 'planned'
                    plan_item.ngay_thuc_hien = None
                    plan_item.save()
                    logger.info(f'[SYNC] Reset plan item {plan_item.id} status from in_progress to planned (no PersonnelTask found)')
                return plan_item.trang_thai
        except Exception as e:
            import logging
            logger = logging.getLogger(__name__)
            logger.error(f'[SYNC] Error syncing plan item status: {str(e)}')
            import traceback
            logger.error(traceback.format_exc())
            return plan_item.trang_thai if plan_item else 'planned'

    @action(detail=False, methods=['get'])
    def from_assignments(self, request):
        """
        Lấy kế hoạch bảo trì dựa trên phân công nhân sự (PersonnelTask với work_type='maintenance')
        """
        # Cache ngắn hạn (read-only response). Key theo user + querystring để không đổi logic phân quyền/lọc.
        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/maintenance/plans/from_assignments/'
        cache_key = f"mo:from_assignments:{request.user.id}:{getattr(request.user, 'role', '')}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_FROM_ASSIGNMENTS_TTL', '30')))
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        operating_year = request.query_params.get('operating_year')
        year_start = year_end = None
        if operating_year is not None and str(operating_year).strip() != '':
            try:
                y = int(operating_year)
                _tz = timezone.get_current_timezone()
                year_start = timezone.make_aware(datetime(y, 1, 1), _tz)
                year_end = timezone.make_aware(datetime(y, 12, 31, 23, 59, 59, 999999), _tz)
            except (TypeError, ValueError):
                year_start = year_end = None

        # Lấy tất cả phân công bảo trì, nhóm theo building và system_type
        maintenance_tasks = PersonnelTask.objects.filter(
            work_type='maintenance',
            status='active'
        ).select_related('building', 'leader').prefetch_related('assignments', 'assignments__user').order_by('building_id', 'execution_date')

        # Giảm dữ liệu theo năm vận hành nếu có (frontend chọn năm vận hành ở menu Bảo trì)
        if year_start and year_end:
            maintenance_tasks = maintenance_tasks.filter(
                execution_date__gte=year_start,
                execution_date__lte=year_end
            )
        
        # Chỉ lấy schedules cho các building/system_type có trong maintenance_tasks (tránh load toàn bộ)
        maintenance_tasks_list = list(maintenance_tasks)
        task_building_ids = {t.building_id for t in maintenance_tasks_list if t.building_id}
        
        # defer('operating_year') để tương thích DB chưa có cột (migration 0046)
        schedules_qs = MaintenanceSchedule.objects.filter(
            building_id__in=task_building_ids
        ).select_related('building', 'system_type').defer('operating_year')

        # Nếu có operating_year: lọc schedules theo khoảng hợp đồng (giống logic ở schedules list)
        if year_start and year_end:
            has_plan = Q(plan__isnull=False, plan__start_date__lte=year_end, plan__end_date__gte=year_start)
            no_plan = Q(plan__isnull=True, next_maintenance_date__gte=year_start) & (
                Q(last_maintenance_date__lte=year_end) | Q(last_maintenance_date__isnull=True)
            )
            schedules_qs = schedules_qs.filter(has_plan | no_plan)

        # Prefetch reverse OneToOne plan + items để tránh N+1 khi duyệt schedule.plan và MaintenancePlanItem
        schedules = list(schedules_qs.prefetch_related('plan', 'plan__items')) if task_building_ids else []
        
        schedule_map = {s.id: s for s in schedules}
        # Map để tra cứu schedule theo (building_id, system_type_id) - O(1) thay vì O(n) nested loop
        schedule_by_building_system = {(s.building_id, s.system_type_id): s for s in schedules}
        
        # Nhóm tasks theo building và system_type
        # Tìm MaintenanceSchedule cho mỗi building
        building_schedules = {}
        for schedule in schedules:
            key = (schedule.building_id, schedule.system_type_id)
            if key not in building_schedules:
                building_schedules[key] = schedule
        
        # Nhóm tasks theo building và system_type
        plans_data = []
        building_tasks_map = {}
        
        # Nhóm tasks theo (building_id, system_type_id)
        for task in maintenance_tasks_list:
            # Tìm schedule từ map (O(1) thay vì O(n) nested loop)
            # Lấy system_type_id từ task nếu có, nếu không thì dùng schedule đầu tiên của building đó
            schedule = None
            if task.system_type_id:
                schedule = schedule_by_building_system.get((task.building_id, task.system_type_id))
            if not schedule:
                # Fallback: tìm schedule đầu tiên cho building này
                schedule = next((s for s in schedules if s.building_id == task.building_id), None)
            
            if not schedule:
                continue
            
            key = (task.building_id, schedule.system_type_id)
            if key not in building_tasks_map:
                building_tasks_map[key] = {
                    'schedule': schedule,
                    'tasks': []
                }
            building_tasks_map[key]['tasks'].append(task)
        
        # Thêm các schedule chưa có phân công nào
        for schedule in schedules:
            key = (schedule.building_id, schedule.system_type_id)
            if key not in building_tasks_map:
                building_tasks_map[key] = {
                    'schedule': schedule,
                    'tasks': []
                }
        
        # Xây dựng dữ liệu kế hoạch
        today = date.today()
        warning_days = 20
        
        for key, data in building_tasks_map.items():
            schedule = data['schedule']
            tasks = sorted(data['tasks'], key=lambda t: t.execution_date or date.min)
            
            # Lấy MaintenancePlan nếu có (để có start_date và end_date)
            plan = getattr(schedule, 'plan', None)
            
            # Lấy MaintenancePlanItems nếu có (để lấy ngay_du_kien từ database; trang_thai sẽ tính từ task)
            plan_items = {}
            if plan:
                for plan_item in plan.items.all():
                    # Bỏ qua sync (N+1 query) - trang_thai sẽ tính từ task.status bên dưới
                    plan_items[plan_item.so_thu_tu_dot] = plan_item
            
            # Tính toán các đợt bảo trì
            items = []
            
            # Lấy ngày bắt đầu HĐ
            start_date_hd = None
            if plan and plan.start_date:
                start_date_hd = plan.start_date
            elif schedule.last_maintenance_date:
                start_date_hd = schedule.last_maintenance_date
            
            for idx, task in enumerate(tasks, 1):
                # Xác định so_thu_tu_dot cho task
                so_thu_tu_dot = task.so_thu_tu_dot if task.so_thu_tu_dot is not None else idx
                
                # Ưu tiên lấy ngay_du_kien từ MaintenancePlanItem nếu có, nhưng trang_thai luôn tính từ task.status
                plan_item = plan_items.get(so_thu_tu_dot)
                
                # Tính ngay_du_kien
                if plan_item and plan_item.ngay_du_kien:
                    ngay_du_kien = plan_item.ngay_du_kien
                    chu_ky_thang = plan_item.chu_ky_thang
                else:
                    # Tính toán nếu không có trong database
                    if idx == 1:
                        # Đợt đầu: ngày dự kiến = ngày bắt đầu HĐ hoặc ngày thực hiện
                        if start_date_hd:
                            ngay_du_kien = start_date_hd
                        else:
                            # Nếu không có start_date, dùng ngày thực hiện
                            ngay_du_kien = task.execution_date
                    else:
                        # Đợt sau: từ ngày thực hiện của đợt trước
                        prev_task = tasks[idx - 2]
                        base_date = prev_task.execution_date
                        # Tính ngày dự kiến = base_date + chu_ky_thang
                        chu_ky = schedule.cycle_months
                        ngay_du_kien = base_date + relativedelta(months=chu_ky)
                    chu_ky_thang = schedule.cycle_months
                
                # Xác định trạng thái dựa trên PersonnelTask (luôn tính từ task, không dùng plan_item.trang_thai)
                # Ưu tiên kiểm tra status của PersonnelTask
                # CHỈ kiểm tra 'completed' vì frontend chỉ gửi 'completed', không có 'done'
                if task.status == 'completed':
                    trang_thai = 'done'
                elif task.status == 'in_progress':
                    trang_thai = 'in_progress'
                elif task.end_date and _to_date(task.end_date) and _to_date(task.end_date) <= today:
                    # Fallback: Kiểm tra end_date nếu không có status rõ ràng
                    trang_thai = 'done'
                else:
                    trang_thai = 'in_progress'
                
                # Kiểm tra cảnh báo 20 ngày trước (chuẩn hóa ngay_du_kien về date để trừ với today)
                ndk = _to_date(ngay_du_kien)
                days_until = (ndk - today).days if ndk else 0
                is_warning = 0 <= days_until <= warning_days
                
                items.append({
                    'id': task.id,
                    'so_thu_tu_dot': so_thu_tu_dot,
                    'chu_ky_thang': chu_ky_thang,
                    'ngay_du_kien': ngay_du_kien,
                        'ngay_thuc_hien': task.execution_date,
                        'trang_thai': trang_thai,
                        'is_warning': is_warning,
                        'days_until': days_until,
                        'personnel_task_id': task.id,
                        'leader_name': task.leader.full_name if task.leader else None,
                        'assignments': [
                            {
                                'user_id': a.user_id,
                                'user_name': a.user.full_name if a.user else None,
                                'role': a.role
                            }
                            for a in task.assignments.all()
                        ]
                    })
            
            # Tính đợt tiếp theo
            end_date = None
            if plan and plan.end_date:
                end_date = plan.end_date
            elif schedule.next_maintenance_date:
                end_date = schedule.next_maintenance_date
            
            if tasks:
                # Có phân công: tính đợt tiếp theo từ đợt cuối
                last_task = tasks[-1]
                last_execution_date = last_task.execution_date
                next_chu_ky = schedule.cycle_months
                next_ngay_du_kien = last_execution_date + relativedelta(months=next_chu_ky)
                next_ndk = _to_date(next_ngay_du_kien)
                end_date_norm = _to_date(end_date) if end_date else None
                if not end_date or (next_ndk and (not end_date_norm or next_ndk <= end_date_norm)):
                    days_until_next = (next_ndk - today).days if next_ndk else 0
                    items.append({
                        'id': None,
                        'so_thu_tu_dot': len(tasks) + 1,
                        'chu_ky_thang': next_chu_ky,
                        'ngay_du_kien': next_ngay_du_kien,
                        'ngay_thuc_hien': None,
                        'trang_thai': 'planned',
                        'is_warning': 0 <= days_until_next <= warning_days,
                        'days_until': days_until_next,
                        'personnel_task_id': None,
                        'leader_name': None,
                        'assignments': []
                    })
            else:
                # Chưa có phân công: hiển thị đợt đầu tiên dự kiến từ ngày bắt đầu HĐ
                if start_date_hd:
                    chu_ky = schedule.cycle_months
                    ngay_du_kien = start_date_hd
                    days_until = (ngay_du_kien - today).days
                    is_warning = 0 <= days_until <= warning_days
                    
                    items.append({
                        'id': None,
                        'so_thu_tu_dot': 1,
                        'chu_ky_thang': chu_ky,
                        'ngay_du_kien': ngay_du_kien,
                        'ngay_thuc_hien': None,
                        'trang_thai': 'planned',
                        'is_warning': is_warning,
                        'days_until': days_until,
                        'personnel_task_id': None,
                        'leader_name': None,
                        'assignments': []
                    })
            
            plans_data.append({
                'id': plan.id if plan else None,
                'schedule_id': schedule.id,
                'building_id': schedule.building_id,
                'building_name': schedule.building.name,
                'system_type_id': schedule.system_type_id,
                'system_type_name': schedule.system_type.name,
                'start_date': plan.start_date if plan else schedule.last_maintenance_date,
                'end_date': plan.end_date if plan else schedule.next_maintenance_date,
                'cycle_months': schedule.cycle_months,
                'status': schedule.status,
                'items': items,
                'total_dots': len(items),
                'completed_dots': len([i for i in items if i['trang_thai'] == 'done']),
            })
        
        # Lưu cache sau khi tính xong (serialize python primitives)
        if cache_ttl > 0:
            _cache_set_safe(cache_key, plans_data, timeout=cache_ttl)
        return Response(plans_data)

    def create(self, request, *args, **kwargs):
        """Tạo kế hoạch bảo trì từ schedule"""
        schedule_id = request.data.get('schedule')
        if not schedule_id:
            return Response({'error': 'schedule is required'}, status=http_status.HTTP_400_BAD_REQUEST)
        
        try:
            schedule = MaintenanceSchedule.objects.get(id=schedule_id)
        except MaintenanceSchedule.DoesNotExist:
            return Response({'error': 'Schedule not found'}, status=http_status.HTTP_404_NOT_FOUND)
        
        # Kiểm tra xem đã có plan chưa
        if MaintenancePlan.objects.filter(schedule=schedule).exists():
            return Response({'error': 'Plan already exists for this schedule'}, status=http_status.HTTP_400_BAD_REQUEST)
        
        # Lấy start_date và end_date từ request hoặc từ schedule
        # Ưu tiên lấy từ request nếu có
        start_date = request.data.get('start_date')
        end_date = request.data.get('end_date')
        
        # Nếu không có trong request, lấy từ schedule
        if not start_date:
            start_date = schedule.last_maintenance_date
        if not end_date:
            end_date = schedule.next_maintenance_date
        
        # Xử lý format date nếu là string
        if isinstance(start_date, str):
            try:
                from datetime import datetime
                start_date = datetime.strptime(start_date, '%Y-%m-%d').date()
            except ValueError:
                return Response({'error': 'start_date format không hợp lệ. Sử dụng định dạng YYYY-MM-DD'}, 
                              status=http_status.HTTP_400_BAD_REQUEST)
        
        if isinstance(end_date, str):
            try:
                from datetime import datetime
                end_date = datetime.strptime(end_date, '%Y-%m-%d').date()
            except ValueError:
                return Response({'error': 'end_date format không hợp lệ. Sử dụng định dạng YYYY-MM-DD'}, 
                              status=http_status.HTTP_400_BAD_REQUEST)
        
        if not start_date:
            start_date = date.today()
        
        if not end_date:
            return Response({'error': 'Schedule must have next_maintenance_date (end date) or end_date in request'}, 
                          status=http_status.HTTP_400_BAD_REQUEST)
        
        plan_data = {
            'schedule': schedule_id,
            'start_date': start_date,
            'end_date': end_date,
            'status': request.data.get('status', 'active'),
            'notes': request.data.get('notes', ''),
        }
        
        serializer = self.get_serializer(data=plan_data)
        serializer.is_valid(raise_exception=True)
        plan = serializer.save()
        
        return Response(serializer.data, status=http_status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'], url_path='debug-sync', permission_classes=[IsAuthenticated, IsAdminUser])
    def debug_sync(self, request):
        """
        Endpoint để debug việc đồng bộ giữa PersonnelTask và MaintenancePlanItem — chỉ admin.
        """
        from .models import PersonnelTask, MaintenancePlanItem, MaintenancePlan, MaintenanceSchedule
        
        debug_info = {
            'personnel_tasks': [],
            'maintenance_plan_items': [],
            'sync_status': []
        }
        
        # Lấy tất cả PersonnelTask có work_type='maintenance'
        # Thử tìm cả với status='active' và không filter status để xem tất cả
        personnel_tasks_all = PersonnelTask.objects.filter(
            work_type='maintenance'
        ).select_related('building', 'system_type').order_by('-id')[:20]  # Lấy 20 task gần nhất
        
        # Lấy cả những task không có status='active' để debug
        personnel_tasks = list(personnel_tasks_all)
        
        for task in personnel_tasks:
            task_info = {
                'id': task.id,
                'building_id': task.building_id,
                'building_name': task.building.name if task.building else None,
                'system_type_id': task.system_type_id,
                'system_type_name': task.system_type.name if task.system_type else None,
                'so_thu_tu_dot': task.so_thu_tu_dot,
                'execution_date': str(task.execution_date) if task.execution_date else None,
                'end_date': str(task.end_date) if task.end_date else None,
                'status': task.status,
                'work_type': task.work_type,
                'created_at': str(task.created_at) if hasattr(task, 'created_at') else None,
            }
            
            # Tìm MaintenanceSchedule tương ứng
            schedule = MaintenanceSchedule.objects.filter(
                building_id=task.building_id,
                system_type_id=task.system_type_id,
                status='active'
            ).first()
            
            if schedule:
                task_info['schedule_id'] = schedule.id
                
                # Tìm MaintenancePlan
                plan = MaintenancePlan.objects.filter(schedule=schedule).first()
                if plan:
                    task_info['plan_id'] = plan.id
                    
                    # Tìm MaintenancePlanItem
                    plan_item = None
                    if task.so_thu_tu_dot:
                        plan_item = MaintenancePlanItem.objects.filter(
                            plan=plan,
                            so_thu_tu_dot=task.so_thu_tu_dot
                        ).first()
                    
                    if plan_item:
                        task_info['plan_item_id'] = plan_item.id
                        task_info['plan_item_trang_thai'] = plan_item.trang_thai
                        task_info['plan_item_ngay_thuc_hien'] = str(plan_item.ngay_thuc_hien) if plan_item.ngay_thuc_hien else None
                        task_info['sync_status'] = 'SYNCED' if plan_item.trang_thai in ['in_progress', 'done'] else 'NOT_SYNCED'
                    else:
                        task_info['plan_item_id'] = None
                        task_info['plan_item_trang_thai'] = None
                        task_info['sync_status'] = 'NO_PLAN_ITEM'
                else:
                    task_info['plan_id'] = None
                    task_info['sync_status'] = 'NO_PLAN'
            else:
                task_info['schedule_id'] = None
                task_info['sync_status'] = 'NO_SCHEDULE'
            
            debug_info['personnel_tasks'].append(task_info)
        
        # Lấy tất cả MaintenancePlanItem gần nhất
        plan_items = MaintenancePlanItem.objects.select_related(
            'plan', 'plan__schedule', 'plan__schedule__building', 'plan__schedule__system_type'
        ).order_by('-id')[:10]  # Lấy 10 item gần nhất
        
        for item in plan_items:
            item_info = {
                'id': item.id,
                'plan_id': item.plan.id if item.plan else None,
                'schedule_id': item.plan.schedule.id if item.plan and item.plan.schedule else None,
                'building_id': item.plan.schedule.building_id if item.plan and item.plan.schedule else None,
                'building_name': item.plan.schedule.building.name if item.plan and item.plan.schedule and item.plan.schedule.building else None,
                'system_type_id': item.plan.schedule.system_type_id if item.plan and item.plan.schedule else None,
                'system_type_name': item.plan.schedule.system_type.name if item.plan and item.plan.schedule and item.plan.schedule.system_type else None,
                'so_thu_tu_dot': item.so_thu_tu_dot,
                'ngay_du_kien': str(item.ngay_du_kien) if item.ngay_du_kien else None,
                'ngay_thuc_hien': str(item.ngay_thuc_hien) if item.ngay_thuc_hien else None,
                'trang_thai': item.trang_thai,
            }
            
            # Tìm PersonnelTask tương ứng
            if item.plan and item.plan.schedule:
                # Thử tìm với status bao gồm cả 'completed'
                personnel_task = PersonnelTask.objects.filter(
                    building_id=item.plan.schedule.building_id,
                    system_type_id=item.plan.schedule.system_type_id,
                    work_type='maintenance',
                    so_thu_tu_dot=item.so_thu_tu_dot,
                    status__in=['active', 'in_progress', 'completed']
                ).first()
                
                # Nếu không tìm thấy, thử tìm không filter status
                if not personnel_task:
                    personnel_task = PersonnelTask.objects.filter(
                        building_id=item.plan.schedule.building_id,
                        system_type_id=item.plan.schedule.system_type_id,
                        work_type='maintenance',
                        so_thu_tu_dot=item.so_thu_tu_dot
                    ).order_by('-id').first()
                
                # Nếu vẫn không tìm thấy, thử tìm không filter so_thu_tu_dot
                if not personnel_task:
                    personnel_task = PersonnelTask.objects.filter(
                        building_id=item.plan.schedule.building_id,
                        system_type_id=item.plan.schedule.system_type_id,
                        work_type='maintenance',
                        status__in=['active', 'in_progress', 'completed']
                    ).order_by('-id').first()
                
                if personnel_task:
                    item_info['personnel_task_id'] = personnel_task.id
                    item_info['personnel_task_execution_date'] = str(personnel_task.execution_date) if personnel_task.execution_date else None
                    item_info['personnel_task_end_date'] = str(personnel_task.end_date) if personnel_task.end_date else None
                    item_info['sync_status'] = 'SYNCED' if item.trang_thai in ['in_progress', 'done'] else 'NOT_SYNCED'
                else:
                    item_info['personnel_task_id'] = None
                    item_info['sync_status'] = 'NO_PERSONNEL_TASK'
            else:
                item_info['personnel_task_id'] = None
                item_info['sync_status'] = 'NO_SCHEDULE'
            
            debug_info['maintenance_plan_items'].append(item_info)
        
        return Response(debug_info)

    def _sync_all_plan_items_from_personnel_tasks(self):
        """
        Đồng bộ tất cả MaintenancePlanItem từ PersonnelTask
        Hàm này được gọi để đảm bảo trạng thái luôn được đồng bộ
        """
        import logging
        logger = logging.getLogger(__name__)
        
        # Lấy tất cả PersonnelTask với work_type='maintenance'
        # Tìm cả status='active' và status='in_progress' (vì có thể được tạo với status='in_progress')
        personnel_tasks = PersonnelTask.objects.filter(
            work_type='maintenance',
            status__in=['active', 'in_progress']
        ).select_related('building', 'system_type')
        
        logger.info(f'[SYNC_ALL] Found {personnel_tasks.count()} PersonnelTasks to sync')
        
        synced_count = 0
        for task in personnel_tasks:
            try:
                if not task.building_id or not task.system_type_id:
                    continue
                
                schedule = _resolve_maintenance_schedule_for_task(
                    task.building_id, task.system_type_id, task.execution_date, None, task=task
                )
                
                if not schedule:
                    continue
                
                # Tìm hoặc tạo MaintenancePlan
                plan = getattr(schedule, 'plan', None)
                if not plan:
                    start_date = _to_date(schedule.last_maintenance_date) or _to_date(task.execution_date)
                    end_date = _to_date(schedule.next_maintenance_date)
                    if not end_date and start_date:
                        end_date = start_date + relativedelta(years=1) - timedelta(days=1)
                    
                    try:
                        plan = MaintenancePlan.objects.create(
                            schedule=schedule,
                            start_date=start_date,
                            end_date=end_date,
                            status='active'
                        )
                    except Exception as e:
                        logger.error(f'[SYNC_ALL] Error creating plan: {str(e)}')
                        continue
                
                # Sử dụng execution_date nếu có, nếu không thì dùng ngày hiện tại
                execution_date = task.execution_date or date.today()
                
                # Tính so_thu_tu_dot nếu chưa có
                so_thu_tu_dot = task.so_thu_tu_dot
                if not so_thu_tu_dot:
                    cycle_months = schedule.cycle_months
                    start_date = plan.start_date
                    months_diff = (execution_date.year - start_date.year) * 12 + (execution_date.month - start_date.month)
                    so_thu_tu_dot = (months_diff // cycle_months) + 1
                    task.so_thu_tu_dot = so_thu_tu_dot
                    task.save(update_fields=['so_thu_tu_dot'])
                
                # Tìm hoặc tạo MaintenancePlanItem
                plan_item, created = MaintenancePlanItem.objects.get_or_create(
                    plan=plan,
                    so_thu_tu_dot=so_thu_tu_dot,
                    defaults={
                        'chu_ky_thang': schedule.cycle_months,
                        'ngay_du_kien': execution_date,
                        'ngay_thuc_hien': None,
                        'trang_thai': 'planned',
                    }
                )
                
                # Đồng bộ trạng thái từ PersonnelTask
                plan_item.ngay_du_kien = execution_date
                plan_item.chu_ky_thang = schedule.cycle_months
                
                today = date.today()
                # Ưu tiên kiểm tra status của PersonnelTask
                # Kiểm tra cả 'completed' và 'done' để đảm bảo tương thích
                # Chuyển về lowercase và strip để tránh vấn đề về case sensitivity
                task_status_str = str(task.status).lower().strip() if task.status else ''
                
                if task_status_str in ['completed', 'done']:
                    plan_item.trang_thai = 'done'
                    plan_item.ngay_thuc_hien = task.end_date if task.end_date else execution_date
                elif task_status_str == 'in_progress':
                    plan_item.trang_thai = 'in_progress'
                    plan_item.ngay_thuc_hien = execution_date
                elif task.end_date and _to_date(task.end_date) and _to_date(task.end_date) <= today:
                    # Fallback: Kiểm tra end_date nếu không có status rõ ràng
                    plan_item.trang_thai = 'done'
                    plan_item.ngay_thuc_hien = task.end_date
                else:
                    plan_item.trang_thai = 'in_progress'
                    plan_item.ngay_thuc_hien = execution_date
                
                plan_item.save()
                synced_count += 1
                logger.info(f'[SYNC_ALL] Synced plan_item {plan_item.id} (dot={so_thu_tu_dot}) to trang_thai={plan_item.trang_thai} from PersonnelTask {task.id}')
                
            except Exception as e:
                logger.error(f'[SYNC_ALL] Error syncing task {task.id}: {str(e)}')
                import traceback
                logger.error(traceback.format_exc())
        
        logger.info(f'[SYNC_ALL] Synced {synced_count} MaintenancePlanItems')
        return synced_count

    @action(detail=False, methods=['get'])
    def from_schedules(self, request):
        """
        Lấy kế hoạch bảo trì và tự động sinh các đợt từ MaintenanceSchedule
        Trả về danh sách các đợt với đầy đủ thông tin: Khu vực, Công trình, Hệ thống, Đợt, Ngày bắt đầu, Ngày kết thúc
        """
        from app.services.maintenance_overview import with_batch_steps
        # Cache ngắn hạn (read-only). Key theo user + querystring để không đổi logic phân quyền/lọc.
        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/maintenance/plans/from_schedules/'
        cache_ver = _get_from_schedules_cache_version()
        # Key theo querystring (endpoint không lọc theo user) → cache hit cao hơn, cùng payload
        cache_key = f"mo:from_schedules:v{cache_ver}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        _cache_ttl_param = request.query_params.get('cache_ttl')
        if _cache_ttl_param is not None:
            cache_ttl = int(_cache_ttl_param)
        else:
            cache_ttl = int(os.getenv('CACHE_FROM_SCHEDULES_TTL', '300'))
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(with_batch_steps(cached))
        try:
            data = self._from_schedules_impl(request)
            # _from_schedules_impl trả Response; cache only data payload
            if cache_ttl > 0 and isinstance(data, Response):
                _cache_set_safe(cache_key, data.data, timeout=cache_ttl)
            if isinstance(data, Response) and isinstance(data.data, list):
                # Bước Lên lịch / Có người làm / Đang làm của đợt có việc — tính lúc trả, không vào cache
                return Response(with_batch_steps(data.data), status=data.status_code)
            return data
        except Exception as e:
            logger.exception('from_schedules failed')
            hint = ''
            err_str = str(e).lower()
            # Gợi ý migration cho các lỗi schema mismatch (thường gặp khi DB chưa migrate đủ)
            if 'unknown column' in err_str or 'no such column' in err_str:
                if 'from_execution_plan' in err_str:
                    hint = ' Chạy migration: python manage.py migrate app 0051_personneltask_from_execution_plan'
                elif 'maintenance_schedules.operating_year' in err_str or 'operating_year' in err_str:
                    hint = ' Chạy migration: python manage.py migrate app 0046 (thêm cột operating_year).'
                elif 'buildings.responsible_user' in err_str or 'responsible_user' in err_str:
                    hint = ' Chạy migration: python manage.py migrate app 0032 (thêm cột responsible_user cho Building).'
                else:
                    hint = ' Kiểm tra và chạy migrations còn thiếu: python manage.py migrate app'
            elif 'operating_year' in err_str:
                hint = ' Chạy migration: python manage.py migrate app 0046 (thêm cột operating_year).'
            # Chi tiết lỗi chỉ ở log; gợi ý migration vẫn trả để admin biết cách khắc phục
            return Response(
                {'detail': 'Không tải được danh sách đợt bảo trì.', 'hint': hint.strip()},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    @action(detail=False, methods=['get'], url_path='from_schedules/dashboard-summary')
    def from_schedules_dashboard_summary(self, request):
        """
        Endpoint tóm tắt Dashboard — server-side aggregation.
        Trả về vài KB thay vì ~1.4MB từ full from_schedules.
        Cache dùng chung cơ chế version với from_schedules (_bump_from_schedules_cache_version).
        """
        operating_year = request.query_params.get('operating_year', '').strip()
        cache_ver = _get_from_schedules_cache_version()
        _year_slug = operating_year if operating_year else 'all'
        # g7: by_month/by_status chỉ đếm đợt có ngay_bat_dau thuộc operating_year; g16: tới/quá hạn theo Ngày bắt đầu đợt, tách đã lên lịch, bỏ HĐ hết hạn
        summary_cache_key = f"mo:dash_summary:v{cache_ver}:g16:{_year_slug}"

        _cache_ttl_param = request.query_params.get('cache_ttl')
        if _cache_ttl_param is not None:
            try:
                cache_ttl = int(_cache_ttl_param)
            except (TypeError, ValueError):
                cache_ttl = int(os.getenv('CACHE_FROM_SCHEDULES_TTL', '300'))
        else:
            cache_ttl = int(os.getenv('CACHE_FROM_SCHEDULES_TTL', '300'))

        # Fast path: summary cache hit
        if cache_ttl > 0:
            cached_summary = _cache_get_safe(summary_cache_key)
            if cached_summary is not None:
                return Response(cached_summary)

        try:
            # Medium path: thử đọc full from_schedules từ Redis (tránh recompute + DB write)
            batches = None
            _paths_to_try = []
            if operating_year:
                _paths_to_try = [
                    f'/api/maintenance/plans/from_schedules/?operating_year={operating_year}',
                    f'/maintenance/plans/from_schedules/?operating_year={operating_year}',
                ]
            else:
                _paths_to_try = [
                    '/api/maintenance/plans/from_schedules/',
                    '/maintenance/plans/from_schedules/',
                ]
            for _path in _paths_to_try:
                _fkey = f"mo:from_schedules:v{cache_ver}:{hashlib.md5(_path.encode('utf-8')).hexdigest()}"
                _cached_full = _cache_get_safe(_fkey)
                if _cached_full is not None:
                    batches = _cached_full
                    logger.debug('[DASH_SUMMARY] from_schedules cache HIT via: %s', _path)
                    break

            # Slow path: gọi _from_schedules_impl (DB query + write, nhưng kết quả được cache)
            if batches is None:
                logger.debug('[DASH_SUMMARY] from_schedules cache MISS — calling _from_schedules_impl')
                resp = self._from_schedules_impl(request)
                batches = resp.data if isinstance(resp, Response) else []
                if not isinstance(batches, list):
                    batches = []
                # Ghi vào full from_schedules cache để các caller khác tận dụng
                if cache_ttl > 0 and batches:
                    try:
                        _rpath = request.get_full_path().replace(
                            'from_schedules/dashboard-summary/', 'from_schedules/'
                        )
                        _rkey = f"mo:from_schedules:v{cache_ver}:{hashlib.md5(_rpath.encode('utf-8')).hexdigest()}"
                        _cache_set_safe(_rkey, batches, timeout=cache_ttl)
                    except Exception:
                        pass

            oy = None
            if operating_year:
                try:
                    oy = int(operating_year)
                except (TypeError, ValueError):
                    oy = None
            summary = self._compute_dashboard_summary(batches, operating_year=oy)
            if cache_ttl > 0:
                _cache_set_safe(summary_cache_key, summary, timeout=cache_ttl)
            return Response(summary)

        except Exception:
            logger.exception('from_schedules_dashboard_summary failed')
            return Response(
                {'detail': 'Không tải được tổng hợp kế hoạch bảo trì.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    def _compute_dashboard_summary(self, batches, operating_year=None):
        """
        Tính toán tóm tắt Dashboard từ danh sách batches (from_schedules).
        Logic khớp Tổng quan / Kế hoạch bảo trì:
        - Tới hạn / quá hạn: theo lịch hiện tại
        - by_month / by_status: unique theo tên CT; tháng = tháng Ngày bắt đầu;
          khi có operating_year chỉ đếm đợt có ngay_bat_dau thuộc năm đó.
        """
        today = date.today()
        DUE_DAYS_THRESHOLD = 20
        CUTOFF_DATE = date(2025, 12, 31)
        try:
            oy = int(operating_year) if operating_year is not None else None
        except (TypeError, ValueError):
            oy = None

        def _pd(val):
            """Parse val → date object an toàn (xử lý date, datetime, chuỗi YYYY-MM-DD)."""
            if val is None:
                return None
            if isinstance(val, date) and not isinstance(val, datetime):
                return val
            if isinstance(val, datetime):
                return val.date()
            try:
                d_str = str(val)[:10]
                y, m, d_ = d_str.split('-')
                return date(int(y), int(m), int(d_))
            except Exception:
                return None

        # 1) Lọc công trình "Ngừng" (khớp filterBatchesExcludingStopped trong utils.js)
        active_batches = [b for b in (batches or []) if b.get('building_status') == 'active']

        # 2) in_progress_buildings được gán sau khi có _norm_batch_status
        # (mỗi công trình = 1, khớp tab Đợt bảo trì — tất cả đợt).
        in_progress_buildings = 0

        # 3) Group by (schedule_id, building_id, system_type_id) — khớp bySchedule trong Dashboard.jsx
        from collections import defaultdict
        by_schedule = defaultdict(list)
        for b in active_batches:
            sk = f"{b.get('schedule_id', '?')}-{b.get('building_id')}-{b.get('system_type_id')}"
            by_schedule[sk].append(b)

        due_candidates = []
        overdue_candidates = []

        for items in by_schedule.values():
            if not items:
                continue

            # cycle_months
            cycle_months = 3
            for x in items:
                v = x.get('chu_ky_thang') or x.get('cycle_months')
                try:
                    cv = int(v)
                    if cv > 0:
                        cycle_months = cv
                        break
                except (TypeError, ValueError):
                    pass

            # lastDone: done item có ngày lớn nhất
            done_items_lst = []
            for x in items:
                if str(x.get('trang_thai', '')).lower() != 'done':
                    continue
                for field in ('ngay_thuc_hien', 'ngay_du_kien', 'ngay_bat_dau'):
                    d = _pd(x.get(field))
                    if d:
                        done_items_lst.append({'x': x, 'base_day': d})
                        break
            done_items_lst.sort(key=lambda r: r['base_day'], reverse=True)
            last_done = done_items_lst[0] if done_items_lst else None

            # maxContractDot: max(so_thu_tu_dot) > 0
            positive_dots = [_safe_int(x.get('so_thu_tu_dot')) for x in items if _safe_int(x.get('so_thu_tu_dot')) > 0]
            max_contract_dot = max(positive_dots) if positive_dots else 0
            end_date_hd = _pd(items[0].get('end_date_hd')) if items else None

            # === A) Bảo trì tới hạn (khớp Dashboard.jsx section A) ===
            if last_done and last_done['base_day']:
                due_date = last_done['base_day'] + relativedelta(months=cycle_months)
                dot_num = _safe_int(last_done['x'].get('so_thu_tu_dot')) + 1
                next_dot_item = next(
                    (x for x in items if _safe_int(x.get('so_thu_tu_dot')) == dot_num), None
                )
                representative = next_dot_item or last_done['x'] or items[0]
                next_out_of_contract = (
                    (max_contract_dot > 0 and dot_num > max_contract_dot)
                    or (end_date_hd and due_date > end_date_hd)
                )
                if not next_out_of_contract:
                    days_until = (due_date - today).days
                    if 0 <= days_until <= DUE_DAYS_THRESHOLD:
                        due_candidates.append({
                            'building_name': representative.get('building_name'),
                            'building_id': representative.get('building_id'),
                            'system_type_name': representative.get('system_type_name'),
                            'system_type_id': representative.get('system_type_id'),
                            'dueDate': str(due_date),
                            'daysUntil': days_until,
                            'so_thu_tu_dot': dot_num,
                        })

            # === B) Bảo trì quá hạn (khớp Dashboard.jsx section B) ===
            overdue_due_date = None
            overdue_representative = items[0] if items else None
            overdue_dot_num = _safe_int((overdue_representative or {}).get('so_thu_tu_dot', 1)) or 1
            skip_overdue = False

            if last_done and last_done['base_day']:
                overdue_due_date = last_done['base_day'] + relativedelta(months=cycle_months)
                overdue_dot_num = _safe_int(last_done['x'].get('so_thu_tu_dot')) + 1
                next_dot_item = next(
                    (x for x in items if _safe_int(x.get('so_thu_tu_dot')) == overdue_dot_num), None
                )
                overdue_representative = next_dot_item or last_done['x'] or overdue_representative
                if max_contract_dot > 0 and overdue_dot_num > max_contract_dot:
                    skip_overdue = True
                elif end_date_hd and overdue_due_date > end_date_hd:
                    skip_overdue = True
            else:
                past_items = []
                for x in items:
                    if str(x.get('trang_thai', '')).lower() == 'done':
                        continue
                    for field in ('ngay_du_kien', 'ngay_bat_dau'):
                        d = _pd(x.get(field))
                        if d and (d - today).days < 0:
                            past_items.append({'x': x, 'd': d})
                            break
                past_items.sort(key=lambda r: r['d'])
                if not past_items:
                    skip_overdue = True
                else:
                    overdue_due_date = past_items[0]['d']
                    overdue_representative = past_items[0]['x']
                    overdue_dot_num = _safe_int(overdue_representative.get('so_thu_tu_dot', 1)) or 1

            if not skip_overdue and overdue_due_date:
                overdue_days_until = (overdue_due_date - today).days
                if overdue_days_until < 0:
                    rep_status = str((overdue_representative or {}).get('trang_thai', '')).lower()
                    if overdue_due_date <= CUTOFF_DATE and rep_status == 'done':
                        pass  # bỏ qua đợt cũ đã done trước cutoff
                    else:
                        ngay_du_kien_val = (
                            (overdue_representative or {}).get('ngay_du_kien')
                            or (overdue_representative or {}).get('ngay_bat_dau')
                        )
                        _cy = _safe_int(
                            (overdue_representative or {}).get('cycle_months')
                            or (overdue_representative or {}).get('chu_ky_thang')
                            or cycle_months
                        ) or cycle_months
                        overdue_candidates.append({
                            'building_name': (overdue_representative or {}).get('building_name'),
                            'building_id': (overdue_representative or {}).get('building_id'),
                            'system_type_name': (overdue_representative or {}).get('system_type_name'),
                            'system_type_id': (overdue_representative or {}).get('system_type_id'),
                            'dueDate': str(overdue_due_date),
                            'ngay_du_kien': str(ngay_du_kien_val or overdue_due_date),
                            'daysOverdue': abs(overdue_days_until),
                            'so_thu_tu_dot': overdue_dot_num,
                            'cycle_months': _cy,
                            'trang_thai': (overdue_representative or {}).get('trang_thai'),
                        })

        # --- Gom due: cùng TÊN công trình + ngày (+ đợt) → 1 dòng, gộp hệ thống ---
        # Pass 1 theo tên|đợt|ngày, pass 2 gộp tiếp theo tên|ngày (đợt lệch giữa hệ thống).
        unique_due = {}
        for x in due_candidates:
            bname = str(x.get('building_name') or '').strip()
            name_key = bname.lower() if bname else ''
            if not name_key and x.get('building_id') is not None:
                name_key = f"id:{x.get('building_id')}"
            ddate = str(x.get('dueDate') or '')[:10].strip()
            dot = _safe_int(x.get('so_thu_tu_dot')) or 0
            if not name_key or not ddate:
                continue
            ukey = f"{name_key}|{dot}|{ddate}"
            sys_name = str(x.get('system_type_name') or '').strip()
            ex = unique_due.get(ukey)
            if ex is None:
                row = dict(x)
                row['dueDate'] = ddate
                row['_systems'] = [sys_name] if sys_name else []
                row['_dots'] = [dot] if dot else []
                unique_due[ukey] = row
            else:
                if sys_name and sys_name not in ex['_systems']:
                    ex['_systems'].append(sys_name)
                if dot and dot not in ex['_dots']:
                    ex['_dots'].append(dot)
                if x.get('daysUntil', 0) < ex.get('daysUntil', 0):
                    ex['daysUntil'] = x['daysUntil']

        due_by_name_date = {}
        for row in unique_due.values():
            bname = str(row.get('building_name') or '').strip().lower()
            ddate = str(row.get('dueDate') or '')[:10]
            nkey = f"{bname}|{ddate}"
            ex = due_by_name_date.get(nkey)
            if ex is None:
                due_by_name_date[nkey] = row
                continue
            for s in row.get('_systems') or []:
                if s and s not in ex['_systems']:
                    ex['_systems'].append(s)
            for d in row.get('_dots') or []:
                if d and d not in ex['_dots']:
                    ex['_dots'].append(d)
            if row.get('daysUntil', 0) < ex.get('daysUntil', 0):
                ex['daysUntil'] = row['daysUntil']

        due_sorted = []
        for row in sorted(
            due_by_name_date.values(),
            key=lambda x: (x.get('daysUntil', 0), x.get('building_name') or ''),
        ):
            systems = row.pop('_systems', [])
            dots = sorted([d for d in row.pop('_dots', []) if d])
            row['system_type_name'] = ' + '.join(systems) if systems else (row.get('system_type_name') or '')
            row['system_type_names'] = systems
            row['so_thu_tu_dot'] = dots[0] if dots else row.get('so_thu_tu_dot')
            row['so_thu_tu_dot_list'] = dots
            due_sorted.append(row)

        # Mỗi công trình tới hạn = 1, dù nhiều hệ thống / nhiều ngày.
        # Giữ ngày đến hạn sớm nhất để các mốc ≤7 / ≤14 / ≤20 không đếm trùng.
        due_by_building = {}
        for row in due_sorted:
            bname = str(row.get('building_name') or '').strip().lower()
            key = bname or (
                f"id:{row.get('building_id')}" if row.get('building_id') is not None else None
            )
            if not key:
                continue
            ex = due_by_building.get(key)
            if ex is None:
                item = dict(row)
                item['_systems'] = list(row.get('system_type_names') or [])
                due_by_building[key] = item
                continue
            for s in row.get('system_type_names') or []:
                if s and s not in ex['_systems']:
                    ex['_systems'].append(s)
            if row.get('daysUntil', 10 ** 9) < ex.get('daysUntil', 10 ** 9):
                systems = ex['_systems']
                ex.clear()
                ex.update(row)
                ex['_systems'] = systems

        due_sorted = []
        for row in sorted(
            due_by_building.values(),
            key=lambda x: (x.get('daysUntil', 0), x.get('building_name') or ''),
        ):
            systems = row.pop('_systems', [])
            if systems:
                row['system_type_name'] = ' + '.join(systems)
                row['system_type_names'] = systems
            due_sorted.append(row)
        due_count = len(due_sorted)

        # --- Gom overdue: cùng TÊN công trình + ngày (+ đợt) → 1 dòng, gộp hệ thống ---
        unique_overdue = {}
        for x in overdue_candidates:
            bname = str(x.get('building_name') or '').strip()
            name_key = bname.lower() if bname else ''
            if not name_key and x.get('building_id') is not None:
                name_key = f"id:{x.get('building_id')}"
            ddate = str(x.get('dueDate') or x.get('ngay_du_kien') or '')[:10].strip()
            dot = _safe_int(x.get('so_thu_tu_dot')) or 0
            if not name_key or not ddate:
                continue
            okey = f"{name_key}|{dot}|{ddate}"
            sys_name = str(x.get('system_type_name') or '').strip()
            ex = unique_overdue.get(okey)
            if ex is None:
                row = dict(x)
                row['dueDate'] = ddate
                row['_systems'] = [sys_name] if sys_name else []
                row['_dots'] = [dot] if dot else []
                unique_overdue[okey] = row
            else:
                if sys_name and sys_name not in ex['_systems']:
                    ex['_systems'].append(sys_name)
                if dot and dot not in ex['_dots']:
                    ex['_dots'].append(dot)
                if x.get('daysOverdue', 0) > ex.get('daysOverdue', 0):
                    ex['daysOverdue'] = x['daysOverdue']

        overdue_by_name_date = {}
        for row in unique_overdue.values():
            bname = str(row.get('building_name') or '').strip().lower()
            ddate = str(row.get('dueDate') or row.get('ngay_du_kien') or '')[:10]
            nkey = f"{bname}|{ddate}"
            ex = overdue_by_name_date.get(nkey)
            if ex is None:
                overdue_by_name_date[nkey] = row
                continue
            for s in row.get('_systems') or []:
                if s and s not in ex['_systems']:
                    ex['_systems'].append(s)
            for d in row.get('_dots') or []:
                if d and d not in ex['_dots']:
                    ex['_dots'].append(d)
            if row.get('daysOverdue', 0) > ex.get('daysOverdue', 0):
                ex['daysOverdue'] = row['daysOverdue']

        overdue_sorted = []
        for row in sorted(
            overdue_by_name_date.values(),
            key=lambda x: (-x.get('daysOverdue', 0), x.get('building_name') or ''),
        ):
            systems = row.pop('_systems', [])
            dots = sorted([d for d in row.pop('_dots', []) if d])
            row['system_type_name'] = ' + '.join(systems) if systems else (row.get('system_type_name') or '')
            row['system_type_names'] = systems
            row['so_thu_tu_dot'] = dots[0] if dots else row.get('so_thu_tu_dot')
            row['so_thu_tu_dot_list'] = dots
            overdue_sorted.append(row)

        # Mỗi công trình = 1, dù có nhiều hệ thống / nhiều ngày đến hạn.
        # Tháng gắn vào ngày quá hạn sớm nhất. Đang bảo trì nếu có ít nhất một hệ đang làm.
        def _overdue_status(raw):
            s = str(raw or '').lower().strip()
            if s in ('in_progress', 'doing', 'dang_lam', 'đang làm'):
                return 'in_progress'
            return 'planned'

        by_building_name = {}
        for row in overdue_sorted:
            bname = str(row.get('building_name') or '').strip().lower()
            key = bname or (
                f"id:{row.get('building_id')}" if row.get('building_id') is not None else None
            )
            if not key:
                continue
            st = _overdue_status(row.get('trang_thai'))
            ex = by_building_name.get(key)
            if ex is None:
                item = dict(row)
                item['trang_thai'] = st
                item['_systems'] = list(row.get('system_type_names') or [])
                by_building_name[key] = item
                continue
            if st == 'in_progress':
                ex['trang_thai'] = 'in_progress'
            for s in row.get('system_type_names') or []:
                if s and s not in ex['_systems']:
                    ex['_systems'].append(s)
            if row.get('daysOverdue', 0) > ex.get('daysOverdue', 0):
                systems = ex['_systems']
                status = ex['trang_thai']
                ex.clear()
                ex.update(row)
                ex['_systems'] = systems
                ex['trang_thai'] = status

        overdue_sorted = []
        for row in sorted(
            by_building_name.values(),
            key=lambda x: (-x.get('daysOverdue', 0), x.get('building_name') or ''),
        ):
            systems = row.pop('_systems', [])
            if systems:
                row['system_type_name'] = ' + '.join(systems)
                row['system_type_names'] = systems
            overdue_sorted.append(row)
        overdue_count = len(overdue_sorted)

        # 4) Notification overdue cho AppLayout: non-done batches với ngay_ket_thuc < today
        notif_overdue = []
        for b in active_batches:
            if str(b.get('trang_thai', '')).lower() == 'done':
                continue
            nkt = _pd(b.get('ngay_ket_thuc'))
            if nkt and (nkt - today).days < 0:
                notif_overdue.append({
                    'id': b.get('id'),
                    'building_name': b.get('building_name'),
                    'building_id': b.get('building_id'),
                    'system_type_name': b.get('system_type_name'),
                    'system_type_id': b.get('system_type_id'),
                    'so_thu_tu_dot': b.get('so_thu_tu_dot'),
                    'ngay_ket_thuc': str(nkt),
                    'daysOverdue': abs((nkt - today).days),
                })
        notif_overdue.sort(key=lambda x: (-(x.get('daysOverdue') or 0), _safe_int(x.get('so_thu_tu_dot'))))

        # 5) Trạng thái công trình — đếm theo THÁNG; trong tháng cùng tên CT = 1.
        # Nếu trùng tên mà khác trạng thái: ưu tiên done > in_progress > planned.
        def _norm_batch_status(raw):
            s = str(raw or '').lower().strip()
            if s in ('pending', 'planned', 'chua_lam', 'chưa làm'):
                return 'planned'
            if s in ('in_progress', 'doing', 'dang_lam', 'đang làm'):
                return 'in_progress'
            if s in ('done', 'completed', 'da_xong', 'đã xong'):
                return 'done'
            return 'planned'

        def _batch_date(b):
            # Tháng thống kê / lọc = tháng của "Ngày bắt đầu" đợt
            return _pd(b.get('ngay_bat_dau'))

        def _building_name_key(b):
            name = str(b.get('building_name') or '').strip().lower()
            if name:
                return name
            if b.get('building_id') is not None:
                return f"id:{b.get('building_id')}"
            return None

        status_rank = {'planned': 0, 'in_progress': 1, 'done': 2}
        # Trong một tháng: có hệ đang làm thì công trình là đang làm (khớp tab Đợt bảo trì).
        month_status_rank = {'planned': 0, 'done': 1, 'in_progress': 2}

        # 6) Thống kê theo tháng — unique theo tên công trình trong từng tháng
        # Khớp Kế hoạch bảo trì: lọc theo tháng + năm của Ngày bắt đầu (ngay_bat_dau)
        by_month_maps = [{} for _ in range(12)]
        for b in active_batches:
            d = _batch_date(b)
            if not d:
                continue
            if oy is not None and d.year != oy:
                continue
            key = _building_name_key(b)
            if not key:
                continue
            st = _norm_batch_status(b.get('trang_thai'))
            month_map = by_month_maps[d.month - 1]
            prev = month_map.get(key)
            if prev is None or month_status_rank[st] > month_status_rank.get(prev, -1):
                month_map[key] = st

        by_month = []
        for m in range(1, 13):
            month_map = by_month_maps[m - 1]
            bucket = {'month': m, 'planned': 0, 'in_progress': 0, 'done': 0, 'total': len(month_map)}
            for st in month_map.values():
                bucket[st] += 1
            by_month.append(bucket)

        # by_status cả năm: unique theo tên CT (ưu tiên trạng thái cao nhất trong năm)
        status_by_key = {}
        for month_map in by_month_maps:
            for key, st in month_map.items():
                prev = status_by_key.get(key)
                if prev is None or status_rank[st] > status_rank.get(prev, -1):
                    status_by_key[key] = st

        by_status = {'planned': 0, 'in_progress': 0, 'done': 0}
        for st in status_by_key.values():
            by_status[st] += 1
        total_by_building = len(status_by_key)

        # Quá hạn theo tháng của ngày đến hạn — cùng dòng với overdue_count.
        overdue_month_map = {}
        for row in overdue_sorted:
            d = _pd(row.get('dueDate') or row.get('ngay_du_kien'))
            if not d:
                continue
            st = _norm_batch_status(row.get('trang_thai'))
            if st == 'done':
                st = 'planned'
            key = (d.year, d.month)
            bucket = overdue_month_map.get(key)
            if bucket is None:
                bucket = {
                    'year': d.year,
                    'month': d.month,
                    'planned': 0,
                    'in_progress': 0,
                    'total': 0,
                }
                overdue_month_map[key] = bucket
            if st == 'in_progress':
                bucket['in_progress'] += 1
            else:
                bucket['planned'] += 1
            bucket['total'] += 1
        overdue_by_month = [overdue_month_map[key] for key in sorted(overdue_month_map.keys())]

        # Đang làm: mỗi công trình = 1. Khớp tab Đợt bảo trì khi xem tất cả đợt.
        # Có ít nhất một hệ đang làm thì công trình tính là đang làm.
        def _batch_overlaps_year(b, year):
            start = _pd(b.get('ngay_bat_dau')) or _pd(b.get('ngay_du_kien'))
            end = _pd(b.get('ngay_ket_thuc'))
            if year is None:
                return True
            year_start = date(year, 1, 1)
            year_end = date(year, 12, 31)
            if start and end:
                return not (end < year_start or start > year_end)
            if end:
                return end.year == year
            if start:
                return start.year == year
            return False

        ip_rank = {'planned': 0, 'done': 1, 'in_progress': 2}
        ip_status = {}
        for b in active_batches:
            if not _batch_overlaps_year(b, oy):
                continue
            key = _building_name_key(b)
            if not key:
                continue
            st = _norm_batch_status(b.get('trang_thai'))
            prev = ip_status.get(key)
            if prev is None or ip_rank[st] > ip_rank.get(prev, -1):
                ip_status[key] = st
        in_progress_buildings = sum(1 for st in ip_status.values() if st == 'in_progress')

        # Tới hạn / quá hạn theo khung đợt — cùng hàm với Tổng quan Bảo trì (services/maintenance_overview.py)
        from app.services.maintenance_overview import dashboard_summary_fields
        window_fields = dashboard_summary_fields(batches, today)
        return {
            'in_progress_buildings': window_fields['in_progress_buildings'],
            'due_count': window_fields['due_count'],
            'overdue_count': window_fields['overdue_count'],
            'due_items': window_fields['due_items'],
            'overdue_items': window_fields['overdue_items'],
            'notification_overdue_count': len(notif_overdue),
            'notification_overdue_items': notif_overdue[:5],
            # total_batches giữ tên field cũ (Dashboard tương thích) nhưng là số CT unique
            'total_batches': total_by_building,
            'by_status': by_status,
            'by_month': by_month,
            'overdue_by_month': window_fields['overdue_by_month'],
        }

    def _from_schedules_impl(self, request):
        from .models import Building

        # Đồng bộ tất cả plan items từ PersonnelTask trước khi lấy dữ liệu
        # Tạm thời comment để tránh timeout - sẽ được xử lý trong logic xử lý đợt cũ
        # self._sync_all_plan_items_from_personnel_tasks()
        
        # Lấy tất cả schedules có status='active'
        # defer('operating_year') để tương thích DB chưa có cột (chưa chạy migration 0046)
        schedules = MaintenanceSchedule.objects.filter(
            status='active'
        ).select_related('building', 'system_type', 'building__parent', 'building__organization').defer(
            'operating_year',
            # Tương thích DB cũ chưa có migration 0032_add_responsible_user_to_building
            'building__responsible_user',
        )
        # Lọc theo năm vận hành nếu có tham số
        operating_year = request.query_params.get('operating_year')
        if operating_year is not None and str(operating_year).strip() != '':
            try:
                year = int(operating_year)
                year_start = date(year, 1, 1)
                year_end = date(year, 12, 31)
                # Lọc theo năm vận hành: năm nằm trong khoảng [Ngày bắt đầu HĐ, Ngày kết thúc HĐ]
                # Có plan: plan.start_date <= year_end và plan.end_date >= year_start
                # Không có plan: dùng last_maintenance_date (bắt đầu) và next_maintenance_date (kết thúc)
                has_plan = Q(plan__isnull=False, plan__start_date__lte=year_end, plan__end_date__gte=year_start)
                no_plan = Q(plan__isnull=True, next_maintenance_date__gte=year_start) & (
                    Q(last_maintenance_date__lte=year_end) | Q(last_maintenance_date__isnull=True)
                )
                schedules = schedules.filter(has_plan | no_plan)
            except (TypeError, ValueError):
                pass
        
        # Đánh giá queryset một lần, dùng lại cho toàn bộ logic → ít query hơn và chỉ load plans cần thiết
        schedules = list(schedules)
        schedule_ids = {s.id for s in schedules}
        schedule_keys = [(s.building_id, s.system_type_id) for s in schedules]
        
        # Chỉ lấy plans thuộc các schedule đang xử lý (theo operating_year) → ít dữ liệu, nhanh hơn
        import logging
        logger = logging.getLogger(__name__)
        _plan_items_qs = MaintenancePlanItem.objects.order_by('so_thu_tu_dot')
        if schedule_ids:
            plans = list(MaintenancePlan.objects.filter(
                schedule_id__in=schedule_ids
            ).select_related(
                'schedule', 'schedule__building', 'schedule__system_type'
            ).prefetch_related(
                Prefetch('items', queryset=_plan_items_qs),
            ).defer('schedule__operating_year'))
            plan_map = {p.schedule_id: p for p in plans}
        else:
            plans = []
            plan_map = {}
        
        # Tối ưu: Batch query tất cả tasks bằng building_id__in thay vì OR-loop Q().
        # OR-loop với N schedules sinh SQL: (b=1 AND st=A) OR (b=2 AND st=B) OR ... (N điều kiện)
        # → optimizer khó dùng index, query plan kém khi N lớn (50+ schedules).
        # IN-query: WHERE building_id IN (1,2,...) AND work_type='maintenance'
        # → dùng compound index (building_id, work_type), nhanh hơn đáng kể.
        # Các task "thừa" (building đúng nhưng system_type sai) được lọc bằng Python set lookup O(1).
        historical_tasks_map = {}
        active_tasks_map = {}
        active_tasks_dot_map = {}
        _task_only_fields = (
            'id', 'building_id', 'system_type_id', 'work_type', 'status',
            'execution_date', 'end_date', 'so_thu_tu_dot', 'leader_id',
        )
        if schedule_keys:
            _valid_pairs = frozenset(schedule_keys)  # O(1) lookup trong vòng lặp
            _building_ids = list({bid for bid, _ in schedule_keys if bid is not None})

            # ── Historical tasks ──────────────────────────────────────────────
            all_historical_tasks = (
                PersonnelTask.objects.filter(
                    building_id__in=_building_ids,
                    work_type='maintenance',
                )
                .only(*_task_only_fields)
                .order_by('execution_date')
            )

            for task in all_historical_tasks.iterator(chunk_size=500):
                key = (task.building_id, task.system_type_id)
                if key in _valid_pairs:
                    historical_tasks_map.setdefault(key, []).append(task)

            # ── Active tasks (dùng cùng _valid_pairs và _building_ids) ────────
            all_active_tasks = list(
                PersonnelTask.objects.filter(
                    building_id__in=_building_ids,
                    work_type='maintenance',
                )
                .exclude(status__in=['cancelled', 'deleted', 'inactive'])
                .only(*_task_only_fields)
                .select_related('leader')
                .prefetch_related('assignments__user')
                .order_by('building_id', 'system_type_id', 'execution_date')
            )
            for task in all_active_tasks:
                key = (task.building_id, task.system_type_id)
                if key in _valid_pairs:
                    active_tasks_map.setdefault(key, []).append(task)
            for key, tasks in active_tasks_map.items():
                active_tasks_dot_map[key] = _build_task_dot_lookup(tasks)
        
        # Giá trị đợt đọc từ DB — cuối mỗi HĐ chỉ ghi đợt thật sự đổi (trước đây mỗi lần tính lại
        # đều UPDATE lại mọi đợt có việc ~465 dòng, làm chậm số Điều phối sau mỗi lần lưu và khóa dòng).
        plan_item_db_state = {
            item.id: _plan_item_state(item)
            for plan in plans
            for item in plan.items.all()
        }
        plan_items_to_update = []

        for plan in plans:
            if plan.schedule_id not in schedule_ids:
                continue
            for plan_item in plan.items.all():
                try:
                    pair_key = (plan.schedule.building_id, plan.schedule.system_type_id)
                    personnel_task = _task_for_dot(
                        active_tasks_dot_map.get(pair_key, {}),
                        plan_item.so_thu_tu_dot,
                    )
                    
                    # Đồng bộ trạng thái + ngày bắt đầu đợt từ PersonnelTask (bulk_update sau)
                    if personnel_task:
                        today = date.today()
                        execution_date = personnel_task.execution_date or date.today()
                        execution_date = _to_date(execution_date) or date.today()
                        
                        # Ưu tiên kiểm tra status của PersonnelTask
                        # Kiểm tra cả 'completed' và 'done' để đảm bảo tương thích
                        # Chuyển về lowercase và strip để tránh vấn đề về case sensitivity
                        task_status_str = str(personnel_task.status).lower().strip() if personnel_task.status else ''
                        
                        plan_item.ngay_du_kien = execution_date
                        if task_status_str in ['completed', 'done']:
                            plan_item.trang_thai = 'done'
                            plan_item.ngay_thuc_hien = personnel_task.end_date if personnel_task.end_date else execution_date
                        elif task_status_str == 'in_progress':
                            plan_item.trang_thai = 'in_progress'
                            plan_item.ngay_thuc_hien = execution_date
                        elif personnel_task.end_date and _to_date(personnel_task.end_date) and _to_date(personnel_task.end_date) <= today:
                            plan_item.trang_thai = 'done'
                            plan_item.ngay_thuc_hien = personnel_task.end_date
                        else:
                            plan_item.trang_thai = 'in_progress'
                            plan_item.ngay_thuc_hien = execution_date
                        plan_items_to_update.append(plan_item)
                    else:
                        # QUAN TRỌNG: Nếu không có PersonnelTask cho đợt này, 
                        # GIỮ NGUYÊN trạng thái hiện tại - KHÔNG tự động reset hoặc cập nhật
                        # Chỉ đồng bộ khi có PersonnelTask tương ứng với đợt đó
                        # KHÔNG thêm vào plan_items_to_update để không cập nhật
                        pass
                except Exception as e:
                    logger.error(f'Error syncing plan item {plan_item.id}: {str(e)}')
                    import traceback
                    logger.error(traceback.format_exc())
        
        # Không bulk_update trên GET read-only: ghi DB khi đọc gây lock/contention → treo worker.
        # Đồng bộ plan items thực hiện khi tạo/cập nhật PersonnelTask (PersonnelTaskViewSet).
        
        # Chỉ lấy buildings có trong schedules hoặc là parent (zone) của building trong schedules → tránh load toàn bộ bảng
        building_ids = set()
        for s in schedules:
            if s.building_id:
                building_ids.add(s.building_id)
            b = getattr(s, 'building', None)
            if b and getattr(b, 'parent_id', None):
                building_ids.add(b.parent_id)
        all_buildings = list(Building.objects.filter(id__in=building_ids).select_related('parent', 'organization')) if building_ids else []
        building_map = {b.id: b for b in all_buildings}
        
        # Tạo map zone từ building
        zone_map = {}
        for building in all_buildings:
            if building.building_type == 'zone':
                zone_map[building.id] = building
            elif building.parent_id and building.parent_id in zone_map:
                # Building thuộc zone
                pass
        
        batches_data = []
        today = date.today()
        # Gồm cả HĐ chị em ngoài operating_year để không gắn nhầm task/đợt HĐ cũ vào HĐ gia hạn
        schedule_contract_index = _expand_schedule_contract_period_index(schedules, plan_map)
        from app.services.round_debts import makeup_map

        makeup_links = makeup_map()
        
        for schedule in schedules:
            existing_items_dirty = {}
            building = schedule.building
            plan = plan_map.get(schedule.id)
            
            # Tìm zone (khu vực) của building
            zone = None
            zone_name = None
            if building.parent_id:
                parent = building_map.get(building.parent_id)
                if parent and parent.building_type == 'zone':
                    zone = parent
                    zone_name = parent.name
            
            # Lấy ngày bắt đầu/kết thúc HĐ — ưu tiên schedule (UI), đồng bộ sang plan nếu lệch
            if plan:
                _sync_plan_contract_dates(plan, schedule)
            start_date_hd, end_date_hd = _resolve_contract_dates(schedule, plan)
            
            # Kiểm tra và xử lý các trường hợp thiếu dữ liệu
            if not start_date_hd:
                # Nếu không có ngày bắt đầu, dùng ngày hiện tại
                start_date_hd = date.today()
            
            if not end_date_hd:
                # Nếu không có ngày kết thúc, mặc định = ngày trước kỷ niệm 1 năm
                if start_date_hd:
                    end_date_hd = _to_date(start_date_hd) + relativedelta(years=1) - timedelta(days=1)
                else:
                    continue  # Bỏ qua nếu không có cả hai ngày
            
            # Đảm bảo end_date >= start_date
            if end_date_hd < start_date_hd:
                continue  # Bỏ qua nếu ngày kết thúc nhỏ hơn ngày bắt đầu
            
            # Lấy chu kỳ từ schedule (đã có trong MaintenanceSchedule)
            cycle_months = schedule.cycle_months
            if not cycle_months or cycle_months <= 0:
                continue  # Bỏ qua nếu không có chu kỳ hợp lệ

            # Lấy các plan items đã có (nếu có plan) — đã prefetch + order_by
            existing_items = []
            if plan:
                existing_items = list(plan.items.all())
            
            # QUAN TRỌNG: Xử lý các đợt cũ từ PersonnelTask (trước khi phần mềm vận hành)
            # Đảm bảo plan đã tồn tại trước khi tạo historical items
            if not plan:
                try:
                    plan = MaintenancePlan.objects.get_or_create(
                        schedule=schedule,
                        defaults={
                            'start_date': start_date_hd,
                            'end_date': end_date_hd,
                            'status': 'active'
                        }
                    )[0]
                    # Refresh existing_items sau khi tạo plan
                    existing_items = list(
                        MaintenancePlanItem.objects.filter(plan=plan).order_by('so_thu_tu_dot')
                    )
                except Exception as e:
                    logger.error(f'[HISTORICAL] Error creating plan: {str(e)}')
            
            # Tìm các PersonnelTask có execution_date < start_date_hd để đưa vào kế hoạch
            # CHỈ xử lý nếu đã có plan
            # Sử dụng historical_tasks_map đã query trước đó để tránh N+1 query
            if plan:
                key = (building.id, schedule.system_type_id)
                historical_tasks_list = historical_tasks_map.get(key, [])
                # Filter theo execution_date < start_date_hd (chuẩn hóa datetime về date để so sánh)
                historical_tasks = [
                    task for task in historical_tasks_list
                    if task.execution_date and _to_date(task.execution_date) and _to_date(task.execution_date) < start_date_hd
                ]
                
                # Tạo plan items cho các đợt cũ nếu chưa có
                # Tối ưu: Giới hạn số lượng historical tasks để tránh timeout
                # Chỉ xử lý tối đa 50 đợt cũ cho mỗi schedule để đảm bảo performance
                historical_tasks_limited = historical_tasks[:50]
                
                # Batch create để tối ưu performance
                historical_items_to_create = []
                existing_dots = {item.so_thu_tu_dot for item in existing_items}
                
                for task in historical_tasks_limited:
                    # Tính so_thu_tu_dot cho đợt cũ dựa trên execution_date và chu kỳ
                    if task.execution_date and start_date_hd:
                        months_before_start = (start_date_hd.year - task.execution_date.year) * 12 + (start_date_hd.month - task.execution_date.month)
                        # Điều chỉnh nếu ngày trong tháng của start_date < ngày trong tháng của execution_date
                        if start_date_hd.day < task.execution_date.day:
                            months_before_start -= 1
                        
                        if months_before_start > 0:
                            # Tính số đợt trước start_date (số âm để phân biệt với đợt trong hợp đồng)
                            # Ví dụ: đợt -1, -2, -3... là các đợt trước hợp đồng
                            historical_dot = -(months_before_start // cycle_months + 1)
                            
                            # Đảm bảo historical_dot là số âm hợp lệ
                            if historical_dot >= 0:
                                historical_dot = -1
                            
                            # Kiểm tra xem đợt này đã có chưa
                            if historical_dot not in existing_dots:
                                historical_items_to_create.append(
                                    MaintenancePlanItem(
                                        plan=plan,
                                        so_thu_tu_dot=historical_dot,
                                        chu_ky_thang=cycle_months,
                                        ngay_du_kien=task.execution_date,
                                        ngay_thuc_hien=task.end_date if task.end_date else task.execution_date,
                                        trang_thai='done',  # Các đợt cũ đã hoàn thành
                                        ghi_chu=f'Đợt cũ từ trước khi phần mềm vận hành (tự động đồng bộ từ PersonnelTask {task.id})'
                                    )
                                )
                                existing_dots.add(historical_dot)
                
                # Batch create để tối ưu performance
                if historical_items_to_create:
                    try:
                        MaintenancePlanItem.objects.bulk_create(historical_items_to_create, ignore_conflicts=True)
                        existing_items.extend(historical_items_to_create)
                        logger.info(f'[HISTORICAL] Created {len(historical_items_to_create)} historical plan items for schedule {schedule.id}')
                    except Exception as e:
                        logger.error(f'[HISTORICAL] Error batch creating historical plan items: {str(e)}')
                        # Nếu batch create thất bại, thử tạo từng cái một
                        for item in historical_items_to_create:
                            try:
                                item.save()
                                existing_items.append(item)
                            except Exception:
                                pass

            # Map nhanh các đợt trong hợp đồng (so_thu_tu_dot > 0) để tra cứu O(1)
            existing_contract_items_by_dot = {}
            if existing_items:
                for it in existing_items:
                    try:
                        if it and it.so_thu_tu_dot and int(it.so_thu_tu_dot) > 0:
                            existing_contract_items_by_dot[int(it.so_thu_tu_dot)] = it
                    except Exception:
                        pass

            # Tạo các đợt tự động dựa trên chu kỳ & khoảng HĐ (start_date_hd/end_date_hd)
            # Quy ước: mỗi đợt là một khoảng ngày liên tục, không vượt quá Ngày kết thúc HĐ (inclusive)
            dot_num = 1
            prev_dot_end_date = None  # Ngày kết thúc đợt trước để tính đợt tiếp theo
            max_iter = 500  # safety guard: tránh loop vô hạn khi dữ liệu bất thường
            anchor_start_date = _to_date(start_date_hd)
            custom_chain_mode = False  # True nếu đã gặp đợt có ngày custom (existing_item.ngay_du_kien) hoặc phải chain theo prev_end
            anchor_end_date = _to_date(end_date_hd)
            max_dots_in_contract = _count_maintenance_dots_in_contract(
                anchor_start_date, anchor_end_date, cycle_months
            )

            pair_key = (building.id, schedule.system_type_id)
            sister_periods = schedule_contract_index.get(pair_key, [])
            schedule_tasks_dot_map = _build_schedule_tasks_dot_map(
                pair_key,
                active_tasks_map,
                historical_tasks_map,
                schedule,
                start_date_hd,
                end_date_hd,
                sister_periods,
                makeup=makeup_links,
            )

            while dot_num <= max_iter and dot_num <= max_dots_in_contract:
                # Tìm existing item nếu có (để giữ lại dữ liệu đã lập kế hoạch)
                # CHỈ tìm các đợt có so_thu_tu_dot > 0 (đợt trong hợp đồng), bỏ qua đợt cũ (so_thu_tu_dot < 0)
                existing_item = existing_contract_items_by_dot.get(dot_num) if existing_contract_items_by_dot else None
                # Bỏ item bị nhiễm ngày từ HĐ cũ sau gia hạn
                if existing_item and not _plan_item_usable_for_contract_batches(
                    existing_item,
                    anchor_start_date,
                    anchor_end_date,
                    schedule=schedule,
                    building=building,
                    system_type=schedule.system_type,
                    max_dots=max_dots_in_contract,
                    sister_periods=sister_periods,
                ):
                    # Không dùng ngày/trạng thái nhiễm từ HĐ cũ; tính lại theo neo HĐ mới
                    existing_item = None

                # PersonnelTask cho đợt này — tra cứu in-memory (kể cả TH sớm)
                personnel_task = _task_for_dot(schedule_tasks_dot_map, dot_num)

                # Tính ngày dự kiến (ngày bắt đầu) cho đợt này
                if personnel_task and personnel_task.execution_date:
                    ngay_du_kien = _candidate_batch_start_in_contract(
                        personnel_task.execution_date, anchor_start_date, anchor_end_date
                    )
                    if ngay_du_kien:
                        custom_chain_mode = True
                    logger.debug(
                        f'[FROM_SCH] dot={dot_num} schedule={schedule.id}: '
                        f'task={personnel_task.id} execution_date={ngay_du_kien} prev_dot_end={prev_dot_end_date}'
                    )
                else:
                    ngay_du_kien = None

                if not ngay_du_kien and existing_item:
                    # Nếu đã có đợt này trong database, ưu tiên dùng dữ liệu từ database
                    ngay_du_kien = _candidate_batch_start_in_contract(
                        existing_item.ngay_du_kien, anchor_start_date, anchor_end_date
                    )
                    if ngay_du_kien:
                        custom_chain_mode = True

                if not ngay_du_kien:
                    # Nếu chưa có trong database, tính tự động theo chu kỳ:
                    # - Mặc định: bám theo anchor = start_date_hd (đợt N bắt đầu = start_date_hd + (N-1)*cycle)
                    # - Nếu đã gặp đợt custom trước đó: chain liên tục theo prev_end + 1 ngày để tránh lệch do chỉnh tay
                    if dot_num == 1:
                        ngay_du_kien = anchor_start_date
                    elif custom_chain_mode and prev_dot_end_date:
                        ngay_du_kien = _to_date(prev_dot_end_date) + timedelta(days=1)
                    else:
                        ngay_du_kien = anchor_start_date + relativedelta(months=cycle_months * (dot_num - 1))

                # Chuẩn hóa & đảm bảo tiến triển theo thời gian để tránh overlap / loop vô hạn
                ngay_du_kien = _to_date(ngay_du_kien)
                # CHỈ áp dụng safety check khi KHÔNG có personnel_task tường minh cho đợt này.
                # Nếu có task được tạo bởi người dùng, ngày từ task là nguồn sự thật - KHÔNG ghi đè.
                if not personnel_task and prev_dot_end_date and ngay_du_kien and _to_date(ngay_du_kien) <= _to_date(prev_dot_end_date):
                    ngay_du_kien = _to_date(prev_dot_end_date) + timedelta(days=1)
                    custom_chain_mode = True

                # Sửa plan item bị nhiễm ngày HĐ cũ (sau gia hạn) về neo HĐ mới
                polluted_item = existing_contract_items_by_dot.get(dot_num) if existing_contract_items_by_dot else None
                if (
                    polluted_item
                    and existing_item is None
                    and ngay_du_kien
                    and not _plan_item_usable_for_contract_batches(
                        polluted_item,
                        anchor_start_date,
                        anchor_end_date,
                        schedule=schedule,
                        building=building,
                        system_type=schedule.system_type,
                        max_dots=max_dots_in_contract,
                        sister_periods=sister_periods,
                    )
                ):
                    polluted_item.ngay_du_kien = ngay_du_kien
                    polluted_item.trang_thai = 'planned'
                    polluted_item.ngay_thuc_hien = None
                    existing_items_dirty[polluted_item.id] = polluted_item
                    existing_item = polluted_item
                    existing_contract_items_by_dot[dot_num] = polluted_item
                
                # Không sinh đợt khi ngày bắt đầu vượt quá ngày kết thúc HĐ (kể cả có PersonnelTask)
                if not ngay_du_kien or _to_date(ngay_du_kien) > anchor_end_date:
                    break
                
                # Tính ngày kết thúc cho đợt này
                # - Nếu đang ở anchor mode: end = (start của đợt tiếp theo theo anchor) - 1 ngày
                # - Nếu chain/custom: end = start + cycle_months - 1 ngày
                if not custom_chain_mode and anchor_start_date:
                    next_anchor_start = anchor_start_date + relativedelta(months=cycle_months * dot_num)
                    ngay_ket_thuc_temp = next_anchor_start - timedelta(days=1)
                else:
                    ngay_ket_thuc_temp = ngay_du_kien + relativedelta(months=cycle_months) - timedelta(days=1)

                if ngay_ket_thuc_temp <= anchor_end_date:
                    ngay_ket_thuc = ngay_ket_thuc_temp
                else:
                    ngay_ket_thuc = anchor_end_date
                
                # Cập nhật prev_dot_end_date cho đợt tiếp theo (QUAN TRỌNG: luôn cập nhật)
                prev_dot_end_date = ngay_ket_thuc
                
                # Đảm bảo ngày kết thúc >= ngày bắt đầu (safety check)
                if ngay_ket_thuc < ngay_du_kien:
                    # Nếu ngày kết thúc nhỏ hơn ngày bắt đầu, tính lại
                    # Ngày kết thúc = ngày bắt đầu + chu kỳ - 1 ngày
                    # Ví dụ: 10/01/2026 + 3 tháng - 1 ngày = 09/04/2026
                    temp_end = ngay_du_kien + relativedelta(months=cycle_months) - timedelta(days=1)
                    # Đảm bảo không vượt quá end_date_hd
                    if temp_end <= end_date_hd:
                        ngay_ket_thuc = temp_end
                    else:
                        ngay_ket_thuc = end_date_hd
                
                # Final safety check: đảm bảo ngày kết thúc không nhỏ hơn ngày bắt đầu
                if ngay_ket_thuc < ngay_du_kien:
                    # Nếu vẫn còn sai, dùng ngày bắt đầu + chu kỳ - 1 ngày
                    ngay_ket_thuc = ngay_du_kien + relativedelta(months=cycle_months) - timedelta(days=1)
                    if ngay_ket_thuc > end_date_hd:
                        ngay_ket_thuc = end_date_hd
                    # Đảm bảo ngày kết thúc >= ngày bắt đầu
                    if ngay_ket_thuc < ngay_du_kien:
                        ngay_ket_thuc = ngay_du_kien + timedelta(days=1)
                
                # Xác định trạng thái từ PersonnelTask (đã resolve ở trên theo so_thu_tu_dot)
                # QUAN TRỌNG: Đánh dấu các đợt cũ (từ 31/12/2025 trở về trước) là "Done"
                cutoff_date = date(2025, 12, 31)  # 31/12/2025
                is_old_cycle = False
                
                # Kiểm tra nếu ngày bắt đầu hợp đồng <= 31/12/2025 và ngày dự kiến <= 31/12/2025
                if start_date_hd and start_date_hd <= cutoff_date and ngay_du_kien and ngay_du_kien <= cutoff_date:
                    is_old_cycle = True
                    logger.debug(f'[OLD_CYCLE] Marking dot {dot_num} as done: start_date_hd={start_date_hd}, ngay_du_kien={ngay_du_kien} <= cutoff_date={cutoff_date}')
                
                # Xác định trạng thái dựa trên PersonnelTask
                if personnel_task:
                    execution_date = personnel_task.execution_date or date.today()
                    # Ưu tiên kiểm tra status của PersonnelTask
                    # Kiểm tra cả 'completed' và 'done' để đảm bảo tương thích
                    # Chuyển về lowercase và strip để tránh vấn đề về case sensitivity
                    task_status_str = str(personnel_task.status).lower().strip() if personnel_task.status else ''
                    
                    if task_status_str in ['completed', 'done']:
                        trang_thai = 'done'
                    elif task_status_str == 'in_progress':
                        trang_thai = 'in_progress'
                    elif personnel_task.end_date and _to_date(personnel_task.end_date) and _to_date(personnel_task.end_date) <= today:
                        # Fallback: Kiểm tra end_date nếu không có status rõ ràng
                        trang_thai = 'done'
                    else:
                        trang_thai = 'in_progress'
                elif is_old_cycle:
                    # Đợt cũ: đánh dấu là "done"
                    trang_thai = 'done'
                    logger.debug(f'[BATCHES] Marked old cycle dot {dot_num} as done (no PersonnelTask, ngay_du_kien={ngay_du_kien} <= {cutoff_date})')
                else:
                    # QUAN TRỌNG: Nếu không có PersonnelTask và không phải đợt cũ,
                    # GIỮ NGUYÊN trạng thái hiện tại từ existing_item
                    # KHÔNG tự động set thành 'planned' hoặc bất kỳ giá trị nào khác
                    if existing_item:
                        trang_thai = existing_item.trang_thai
                    else:
                        trang_thai = 'planned'
                
                # QUAN TRỌNG: CHỈ cập nhật existing_item khi có PersonnelTask tương ứng với đợt này
                # KHÔNG cập nhật các đợt khác để tránh ảnh hưởng đến các đợt không có task
                if existing_item:
                    # CHỉ cập nhật khi có personnel_task cho đợt này hoặc là đợt cũ
                    if personnel_task or is_old_cycle:
                        existing_item.trang_thai = trang_thai
                        if is_old_cycle:
                            # Đợt cũ: dùng ngày dự kiến làm ngày thực hiện
                            existing_item.ngay_thuc_hien = ngay_du_kien
                        elif personnel_task:
                            execution_date = _to_date(personnel_task.execution_date) or date.today()
                            # Việc làm bù sau ngày hết HĐ: giữ ngày đợt trong kỳ HĐ (ngày sau hạn = «nhiễm» HĐ khác)
                            if _candidate_batch_start_in_contract(execution_date, anchor_start_date, anchor_end_date):
                                existing_item.ngay_du_kien = execution_date
                            existing_item.ngay_thuc_hien = personnel_task.end_date if personnel_task.end_date else execution_date
                        else:
                            existing_item.ngay_thuc_hien = None
                        existing_items_dirty[existing_item.id] = existing_item
                        logger.debug(f'[BATCHES] Updated existing_item {existing_item.id} (dot={dot_num}) to trang_thai={trang_thai} (is_old_cycle={is_old_cycle}, personnel_task={personnel_task.id if personnel_task else None})')
                    else:
                        # Không có personnel_task và không phải đợt cũ
                        # QUAN TRỌNG: Nếu đợt đang ở trạng thái 'done' hoặc 'in_progress' nhưng không có task,
                        # có thể task đã bị xóa -> reset về 'planned'
                        # CHỈ giữ nguyên nếu là 'planned' (trạng thái ban đầu)
                        if existing_item.trang_thai in ['done', 'in_progress']:
                            # Task đã bị xóa -> reset về 'planned'
                            prev_status = existing_item.trang_thai
                            existing_item.trang_thai = 'planned'
                            existing_item.ngay_thuc_hien = None
                            existing_items_dirty[existing_item.id] = existing_item
                            trang_thai = 'planned'
                            logger.debug(f'[BATCHES] Reset existing_item {existing_item.id} (dot={dot_num}) from {prev_status} to planned (no PersonnelTask, task may have been deleted)')
                        else:
                            # Giữ nguyên nếu đã là 'planned'
                            trang_thai = existing_item.trang_thai
                            logger.debug(f'[BATCHES] Keeping existing_item {existing_item.id} (dot={dot_num}) trang_thai={trang_thai} (no PersonnelTask, not old cycle, already planned)')
                elif plan and personnel_task:
                    # Nếu không có existing_item nhưng có plan và PersonnelTask, tạo plan item
                    # Không ghi ngày thuộc kỳ HĐ khác (tránh nhiễm dữ liệu sau gia hạn)
                    try:
                        execution_date = _to_date(personnel_task.execution_date) or date.today()
                        task_ngay_du_kien = _candidate_batch_start_in_contract(
                            execution_date, anchor_start_date, anchor_end_date
                        )
                        if not task_ngay_du_kien:
                            task_ngay_du_kien = ngay_du_kien
                        if task_ngay_du_kien and not _task_in_other_schedule_period_memory(
                            task_ngay_du_kien, schedule.id, sister_periods
                        ):
                            new_plan_item, created = MaintenancePlanItem.objects.get_or_create(
                                plan=plan,
                                so_thu_tu_dot=dot_num,
                                defaults={
                                    'chu_ky_thang': cycle_months,
                                    'ngay_du_kien': task_ngay_du_kien,
                                    'ngay_thuc_hien': personnel_task.end_date if personnel_task.end_date else execution_date,
                                    'trang_thai': trang_thai
                                }
                            )
                            # Nếu đã tồn tại, cập nhật trạng thái + ngày bắt đầu từ task
                            if not created:
                                new_plan_item.trang_thai = trang_thai
                                new_plan_item.ngay_du_kien = task_ngay_du_kien
                                new_plan_item.ngay_thuc_hien = personnel_task.end_date if personnel_task.end_date else execution_date
                                existing_items_dirty[new_plan_item.id] = new_plan_item
                            ngay_du_kien = task_ngay_du_kien
                            existing_item = new_plan_item
                            logger.debug(f'[BATCHES] {"Created" if created else "Updated"} plan_item {new_plan_item.id} (dot={dot_num}) with trang_thai={trang_thai} from PersonnelTask {personnel_task.id}')
                    except Exception as e:
                        import logging
                        logger = logging.getLogger(__name__)
                        logger.error(f'Error creating plan item in batches: {str(e)}')
                        import traceback
                        logger.error(traceback.format_exc())
                
                # Xác định ngày thực hiện cho đợt cũ
                ngay_thuc_hien_value = None
                if is_old_cycle:
                    ngay_thuc_hien_value = ngay_du_kien  # Đợt cũ: dùng ngày dự kiến
                elif existing_item:
                    ngay_thuc_hien_value = existing_item.ngay_thuc_hien

                if personnel_task and not ngay_thuc_hien_value:
                    # Nếu có PersonnelTask mà plan item chưa có ngày thực hiện, ưu tiên lấy từ task
                    ngay_thuc_hien_value = personnel_task.end_date or personnel_task.execution_date

                if personnel_task:
                    leader_name = personnel_task.leader.full_name if personnel_task.leader else None
                    assignments_data = [
                        {
                            'user_id': a.user_id,
                            'user_name': a.user.full_name if a.user else None,
                            'role': a.role,
                        }
                        for a in personnel_task.assignments.all()
                    ]
                    personnel_task_id = personnel_task.id
                else:
                    leader_name = None
                    assignments_data = []
                    personnel_task_id = None

                batches_data.append({
                    'id': existing_item.id if existing_item else None,
                    'plan_id': plan.id if plan else None,
                    'schedule_id': schedule.id,
                    'zone_id': zone.id if zone else None,
                    'zone_name': zone_name,
                    'building_id': building.id,
                    'building_name': building.name,
                    'building_status': building.status,
                    'system_type_id': schedule.system_type.id,
                    'system_type_name': schedule.system_type.name,
                    'so_thu_tu_dot': dot_num,
                    'chu_ky_thang': cycle_months,
                    'ngay_bat_dau': ngay_du_kien,
                    'ngay_ket_thuc': ngay_ket_thuc,
                    'ngay_du_kien': ngay_du_kien,
                    'ngay_thuc_hien': ngay_thuc_hien_value,
                    'trang_thai': trang_thai,
                    'start_date_hd': start_date_hd,
                    'end_date_hd': end_date_hd,
                    # Thông tin nhân sự cho trang "Kế hoạch thực hiện"
                    'leader_name': leader_name,
                    'assignments': assignments_data,
                    'personnel_task_id': personnel_task_id,
                })

                # Đợt hiện tại đã kết thúc đúng ngày hết HĐ → không sinh thêm đợt
                if anchor_end_date and _to_date(ngay_ket_thuc) >= anchor_end_date:
                    break
                
                # Tăng số đợt để tiếp tục vòng lặp
                dot_num += 1

            changed_items = [
                item for item in existing_items_dirty.values()
                if plan_item_db_state.get(item.id) != _plan_item_state(item)
            ]
            if changed_items:
                MaintenancePlanItem.objects.bulk_update(
                    changed_items,
                    ['trang_thai', 'ngay_thuc_hien', 'ngay_du_kien'],
                    batch_size=200,
                )
                for item in changed_items:
                    plan_item_db_state[item.id] = _plan_item_state(item)
        
        return Response(batches_data)


class MaintenancePlanItemViewSet(viewsets.ModelViewSet):
    queryset = MaintenancePlanItem.objects.select_related('plan', 'plan__schedule')
    serializer_class = MaintenancePlanItemSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = MAINTENANCE_PLAN_WRITE_MODULES
    # so_thu_tu_dot: FE tìm đúng đợt (?plan=    filterset_fields = ['plan', 'trang_thai', 'chu_ky_thang']so_thu_tu_dot=) khi «đợt đã tồn tại» — thiếu filter sẽ sửa nhầm đợt khác
    filterset_fields = ['plan', 'trang_thai', 'chu_ky_thang', 'so_thu_tu_dot']
    pagination_class = LargeResultsPagination
    
    def create(self, request, *args, **kwargs):
        """Tạo đợt bảo trì mới với logic tính toán tự động"""
        plan_id = request.data.get('plan')
        so_thu_tu_dot = request.data.get('so_thu_tu_dot')
        chu_ky_thang = request.data.get('chu_ky_thang')
        
        if not all([plan_id, so_thu_tu_dot, chu_ky_thang]):
            return Response({'error': 'plan, so_thu_tu_dot, and chu_ky_thang are required'}, 
                          status=http_status.HTTP_400_BAD_REQUEST)
        
        try:
            plan = MaintenancePlan.objects.get(id=plan_id)
        except MaintenancePlan.DoesNotExist:
            return Response({'error': 'Plan not found'}, status=http_status.HTTP_404_NOT_FOUND)
        
        # Kiểm tra xem đợt này đã tồn tại chưa
        if MaintenancePlanItem.objects.filter(plan=plan, so_thu_tu_dot=so_thu_tu_dot).exists():
            return Response({'error': f'Đợt {so_thu_tu_dot} đã tồn tại'}, status=http_status.HTTP_400_BAD_REQUEST)
        
        # Kiểm tra plan có start_date và end_date không
        if not plan.start_date:
            return Response({'error': 'Kế hoạch phải có ngày bắt đầu (start_date)'}, 
                          status=http_status.HTTP_400_BAD_REQUEST)
        
        if not plan.end_date:
            return Response({'error': 'Kế hoạch phải có ngày hết hạn (end_date)'}, 
                          status=http_status.HTTP_400_BAD_REQUEST)
        
        # Lấy ngày dự kiến từ request hoặc tính tự động
        ngay_du_kien_from_request = request.data.get('ngay_du_kien')
        
        if ngay_du_kien_from_request:
            # Nếu có ngày dự kiến từ request, sử dụng nó
            try:
                if isinstance(ngay_du_kien_from_request, str):
                    from datetime import datetime
                    ngay_du_kien = datetime.strptime(ngay_du_kien_from_request, '%Y-%m-%d').date()
                elif isinstance(ngay_du_kien_from_request, date):
                    ngay_du_kien = ngay_du_kien_from_request
                else:
                    ngay_du_kien = None
            except (ValueError, TypeError):
                ngay_du_kien = None
        else:
            # Nếu không có, tính tự động
            try:
                ngay_du_kien = self._calculate_ngay_du_kien(plan, so_thu_tu_dot, chu_ky_thang)
            except ValueError as e:
                return Response({'error': str(e)}, status=http_status.HTTP_400_BAD_REQUEST)
            except Exception:
                logger.exception('Tính ngày dự kiến thất bại: plan=%s dot=%s', plan.id, so_thu_tu_dot)
                return Response(
                    {'error': 'Lỗi tính toán ngày dự kiến.', 'detail': 'Lỗi tính toán ngày dự kiến.'},
                    status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
                )
        
        # Đảm bảo ngay_du_kien không None và là date object
        if not ngay_du_kien:
            return Response({
                'error': 'Không thể tính ngày dự kiến. Vui lòng kiểm tra lại thông tin kế hoạch.',
                'debug': {
                    'plan_id': plan.id,
                    'plan_start_date': str(plan.start_date),
                    'plan_end_date': str(plan.end_date),
                    'so_thu_tu_dot': so_thu_tu_dot,
                    'chu_ky_thang': chu_ky_thang,
                    'ngay_du_kien_from_request': str(ngay_du_kien_from_request),
                }
            }, status=http_status.HTTP_400_BAD_REQUEST)
        
        # Đảm bảo ngay_du_kien là date object (không phải datetime)
        if hasattr(ngay_du_kien, 'date'):
            ngay_du_kien = ngay_du_kien.date()
        
        # Kiểm tra lại một lần nữa sau khi convert
        if not isinstance(ngay_du_kien, date):
            return Response({
                'error': f'Ngày dự kiến không hợp lệ: {type(ngay_du_kien)}',
                'debug': {
                    'ngay_du_kien': str(ngay_du_kien),
                    'type': str(type(ngay_du_kien)),
                }
            }, status=http_status.HTTP_500_INTERNAL_SERVER_ERROR)
        
        # Kiểm tra không vượt quá end_date
        if ngay_du_kien > plan.end_date:
            return Response({'error': f'Ngày dự kiến ({ngay_du_kien}) vượt quá ngày hết hạn hợp đồng ({plan.end_date})'}, 
                          status=http_status.HTTP_400_BAD_REQUEST)
        
        # Lấy trạng thái từ request, mặc định là 'planned'
        trang_thai = request.data.get('trang_thai', 'planned')
        
        # Nếu trạng thái là 'done' và chưa có ngày thực hiện, tự động set = ngày dự kiến
        ngay_thuc_hien = request.data.get('ngay_thuc_hien')
        if trang_thai == 'done' and not ngay_thuc_hien:
            ngay_thuc_hien = ngay_du_kien
        
        item_data = {
            'plan': plan_id,
            'so_thu_tu_dot': so_thu_tu_dot,
            'chu_ky_thang': chu_ky_thang,
            'ngay_du_kien': ngay_du_kien,
            'ngay_thuc_hien': ngay_thuc_hien,
            'trang_thai': trang_thai,
            'ghi_chu': request.data.get('ghi_chu', ''),
        }
        
        serializer = self.get_serializer(data=item_data)
        serializer.is_valid(raise_exception=True)
        item = serializer.save()
        
        return Response(serializer.data, status=http_status.HTTP_201_CREATED)
    
    def update(self, request, *args, **kwargs):
        """
        Cập nhật đợt bảo trì, tự động cập nhật tất cả các đợt tiếp theo theo chu kỳ.
        Một transaction: đợt hiện tại + các đợt sau + lịch sử — lỗi giữa chừng không để kế hoạch lệch.
        """
        from django.db import transaction

        with transaction.atomic():
            return self._update_with_followups(request, *args, **kwargs)

    def _update_with_followups(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        
        # Lưu giá trị cũ
        old_ngay_du_kien = instance.ngay_du_kien
        old_ngay_thuc_hien = instance.ngay_thuc_hien
        old_trang_thai = instance.trang_thai
        
        # Cập nhật instance
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        
        # Lấy giá trị mới
        new_ngay_du_kien = serializer.validated_data.get('ngay_du_kien', instance.ngay_du_kien)
        new_ngay_thuc_hien = serializer.validated_data.get('ngay_thuc_hien', instance.ngay_thuc_hien)
        new_trang_thai = serializer.validated_data.get('trang_thai', instance.trang_thai)
        
        # Xác định base_date để tính các đợt tiếp theo
        base_date = None
        chu_ky_thang = instance.chu_ky_thang
        
        if new_trang_thai == 'done' and new_ngay_thuc_hien:
            # Nếu đã hoàn thành, tính từ ngày thực hiện
            base_date = new_ngay_thuc_hien
        elif new_ngay_du_kien and new_ngay_du_kien != old_ngay_du_kien:
            # Nếu thay đổi ngày dự kiến, tính từ ngày dự kiến mới
            base_date = new_ngay_du_kien
        elif new_ngay_du_kien:
            # Giữ nguyên ngày dự kiến
            base_date = new_ngay_du_kien
        
        # Tự động cập nhật tất cả các đợt tiếp theo
        if base_date:
            # Lấy tất cả các đợt tiếp theo, sắp xếp theo số thứ tự
            next_items = MaintenancePlanItem.objects.filter(
                plan=instance.plan,
                so_thu_tu_dot__gt=instance.so_thu_tu_dot
            ).order_by('so_thu_tu_dot')
            
            current_base_date = base_date
            
            for next_item in next_items:
                # Tính ngày dự kiến mới = base_date + chu kỳ
                new_ngay_du_kien_next = current_base_date + relativedelta(months=chu_ky_thang)
                
                # Kiểm tra không vượt quá end_date (kế hoạch chưa có end_date → không giới hạn)
                plan_end = instance.plan.end_date
                if plan_end and new_ngay_du_kien_next > plan_end:
                    break
                
                # Chỉ cập nhật nếu đợt chưa hoàn thành
                if next_item.trang_thai != 'done':
                    next_item.ngay_du_kien = new_ngay_du_kien_next
                    next_item.save()
                
                # Cập nhật base_date cho đợt tiếp theo
                # Nếu đợt này đã hoàn thành, dùng ngày thực hiện, nếu không dùng ngày dự kiến
                if next_item.trang_thai == 'done' and next_item.ngay_thuc_hien:
                    current_base_date = next_item.ngay_thuc_hien
                else:
                    current_base_date = new_ngay_du_kien_next
        
        # Tự động tạo MaintenanceHistory khi đánh dấu "done"
        if old_trang_thai != 'done' and new_trang_thai == 'done' and new_ngay_thuc_hien:
            self._create_maintenance_history(instance, request.user)
        
        return Response(serializer.data)
    
    def _create_maintenance_history(self, plan_item, user):
        """
        Tạo snapshot lịch sử bảo trì khi đợt được đánh dấu hoàn thành
        """
        from datetime import date as date_class
        
        # Kiểm tra xem đã có history chưa
        if MaintenanceHistory.objects.filter(plan_item=plan_item).exists():
            return  # Đã có history, không tạo lại
        
        # Lấy thông tin từ plan_item
        plan = plan_item.plan
        schedule = plan.schedule
        building = schedule.building
        system_type = schedule.system_type
        
        # Tính thời gian trễ (ngày)
        ngay_du_kien = plan_item.ngay_du_kien
        ngay_thuc_hien = plan_item.ngay_thuc_hien
        if ngay_du_kien and ngay_thuc_hien:
            thoi_gian_tre = (ngay_thuc_hien - ngay_du_kien).days
        else:
            thoi_gian_tre = 0
        
        # Tính trạng thái
        if thoi_gian_tre > 0:
            trang_thai = 'late'
        elif thoi_gian_tre < 0:
            trang_thai = 'early'
        else:
            trang_thai = 'on_time'
        
        # Lấy thông tin khu vực (zone)
        zone_name = None
        if building.parent and building.parent.building_type == 'zone':
            zone_name = building.parent.name
        elif building.parent:
            # Tìm zone trong cây
            current = building.parent
            while current:
                if current.building_type == 'zone':
                    zone_name = current.name
                    break
                current = current.parent
        
        # Lấy thông tin PersonnelTask nếu có
        personnel_task_id = None
        leader_id = None
        leader_name = None
        personnel_list = []
        
        # Tìm PersonnelTask liên quan (cùng building, work_type='maintenance', so_thu_tu_dot)
        try:
            personnel_task = PersonnelTask.objects.filter(
                building=building,
                work_type='maintenance',
                so_thu_tu_dot=plan_item.so_thu_tu_dot,
                execution_date=ngay_thuc_hien
            ).first()
            
            if personnel_task:
                personnel_task_id = personnel_task.id
                if personnel_task.leader:
                    leader_id = personnel_task.leader.id
                    leader_name = personnel_task.leader.full_name
                
                # Lấy danh sách nhân sự từ assignments
                assignments = UserBuildingAssignment.objects.filter(
                    personnel_task=personnel_task
                ).select_related('user')
                
                personnel_list = [
                    {
                        'user_id': a.user.id,
                        'user_name': a.user.full_name,
                        'role': a.role or ''
                    }
                    for a in assignments
                ]
        except Exception as e:
            # Nếu không tìm thấy hoặc lỗi, bỏ qua
            pass
        
        # Tạo MaintenanceHistory
        history = MaintenanceHistory.objects.create(
            plan_item=plan_item,
            so_thu_tu_dot=plan_item.so_thu_tu_dot,
            chu_ky_thang=plan_item.chu_ky_thang,
            ngay_du_kien=ngay_du_kien,
            ngay_thuc_hien=ngay_thuc_hien,
            thoi_gian_tre=thoi_gian_tre,
            trang_thai=trang_thai,
            personnel_task_id=personnel_task_id,
            leader_id=leader_id,
            leader_name=leader_name,
            personnel_list=personnel_list,
            checklist=[],  # Mặc định checklist rỗng, có thể cập nhật sau
            ghi_chu=plan_item.ghi_chu,
            work_description=None,  # Có thể cập nhật sau
            building_id=building.id,
            building_name=building.name,
            zone_name=zone_name,
            system_type_id=system_type.id,
            system_type_name=system_type.name,
            files=[],  # Mặc định không có file, có thể upload sau
            created_by=user
        )
        
        return history
    
    def _calculate_ngay_du_kien(self, plan, so_thu_tu_dot, chu_ky_thang):
        """Tính ngày dự kiến cho đợt bảo trì"""
        from datetime import date as date_class
        
        # Đảm bảo plan.start_date không None và là date object
        if not plan.start_date:
            raise ValueError(f"Plan {plan.id} must have start_date")
        
        # Đảm bảo start_date là date object
        if isinstance(plan.start_date, str):
            from django.utils.dateparse import parse_date
            plan_start_date = parse_date(plan.start_date)
        else:
            plan_start_date = plan.start_date
        
        if hasattr(plan_start_date, 'date'):
            plan_start_date = plan_start_date.date()
        
        if not isinstance(plan_start_date, date_class):
            raise ValueError(f"Plan start_date must be a date object, got {type(plan_start_date)}")
        
        try:
            so_thu_tu_dot_int = int(so_thu_tu_dot)
        except Exception:
            so_thu_tu_dot_int = so_thu_tu_dot

        if so_thu_tu_dot_int == 1:
            # Đợt 1: bắt đầu đúng từ ngày bắt đầu HĐ (start_date)
            result = plan_start_date
        else:
            # Đợt sau: tìm đợt trước
            prev_item = MaintenancePlanItem.objects.filter(
                plan=plan,
                so_thu_tu_dot=so_thu_tu_dot_int - 1
            ).first()
            
            if not prev_item:
                # Nếu không có đợt trước, tính theo công thức từ start_date
                # Đợt N bắt đầu = start_date + (N-1) * chu_ky_thang (tháng)
                result = plan_start_date + relativedelta(months=chu_ky_thang * (so_thu_tu_dot_int - 1))
            else:
                # Xác định base_date: ưu tiên ngày thực hiện nếu đã hoàn thành
                if prev_item.trang_thai == 'done' and prev_item.ngay_thuc_hien:
                    base_date = prev_item.ngay_thuc_hien
                elif prev_item.ngay_du_kien:
                    # Nếu chưa hoàn thành, tính từ ngày dự kiến của đợt trước
                    base_date = prev_item.ngay_du_kien
                else:
                    # Fallback: tính từ start_date nếu đợt trước chưa có ngày dự kiến
                    base_date = plan_start_date
                
                # Đảm bảo base_date không None và là date object
                if not base_date:
                    base_date = plan_start_date
                
                if hasattr(base_date, 'date'):
                    base_date = base_date.date()
                
                if not isinstance(base_date, date_class):
                    raise ValueError(f"base_date must be a date object, got {type(base_date)}")
                
                result = base_date + relativedelta(months=chu_ky_thang)
        
        # Đảm bảo kết quả là date object
        if hasattr(result, 'date'):
            result = result.date()
        
        if not isinstance(result, date_class):
            raise ValueError(f"Calculated date must be a date object, got {type(result)}")
        
        return result


class DashboardView(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    def list(self, request):
        """Dashboard statistics"""
        # Cache ngắn hạn (read-only). Key theo user + querystring để không đổi logic/phân quyền.
        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/dashboard/'
        cache_key = f"mo:dashboard:{request.user.id}:{getattr(request.user, 'role', '')}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_DASHBOARD_TTL', '15')))
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        today = date.today()
        due_date = today + timedelta(days=30)

        stats = {
            'total_buildings': Building.objects.count(),
            'active_buildings': Building.objects.filter(status='active').count(),
            'total_equipment': Equipment.objects.count(),
            'pending_maintenance': MaintenanceLog.objects.filter(status='pending').count(),
            'overdue_maintenance': MaintenanceSchedule.objects.filter(
                next_maintenance_date__lt=today,
                status='active'
            ).count(),
            'open_incidents': Incident.objects.filter(status='open').count(),
            'in_progress_incidents': Incident.objects.filter(status='in_progress').count(),
            'active_projects': Project.objects.filter(status='in_progress').count(),
            'active_tasks': ProjectTask.objects.filter(status='in_progress').count(),
        }

        # Maintenance due
        maintenance_due = MaintenanceSchedule.objects.filter(
            next_maintenance_date__lte=due_date,
            next_maintenance_date__gte=today,
            status='active'
        ).select_related('building', 'system_type')[:10]

        maintenance_due_data = []
        for schedule in maintenance_due:
            days_until = (schedule.next_maintenance_date - today).days
            maintenance_due_data.append({
                'id': schedule.id,
                'building_name': schedule.building.name,
                'system_type_name': schedule.system_type.name,
                'next_maintenance_date': schedule.next_maintenance_date,
                'days_until_due': days_until,
                'status': schedule.status,
            })

        # Recent incidents — mọi trạng thái; ưu tiên Ghi nhận
        recent_incidents = Incident.objects.select_related(
            'building', 'system_type'
        ).annotate(
            status_priority=Case(
                When(status='open', then=Value(0)),
                default=Value(1),
                output_field=IntegerField(),
            )
        ).order_by('status_priority', '-reported_at')[:10]

        incidents_data = []
        for incident in recent_incidents:
            assignment = incident.assignments.filter(status__in=['assigned', 'in_progress']).first()
            incidents_data.append({
                'id': incident.id,
                'title': incident.title,
                'building_name': incident.building.name,
                'system_type_name': incident.system_type.name,
                'status': incident.status,
                'priority': incident.priority,
                'reported_at': incident.reported_at,
                'error_description': incident.error_description,
                'description': incident.description,
                'assigned_to': assignment.user.full_name if assignment else None,
            })

        # Active projects
        active_projects = Project.objects.filter(
            status='in_progress'
        ).select_related('building', 'organization')[:10]

        projects_data = []
        for project in active_projects:
            tasks = ProjectTask.objects.filter(project=project)
            if tasks.exists():
                progress = tasks.aggregate(avg_progress=Avg('progress_percent'))['avg_progress'] or 0
            else:
                progress = 0
            projects_data.append({
                'id': project.id,
                'name': project.name,
                'building_name': project.building.name if project.building else None,
                'status': project.status,
                'progress_percent': float(progress),
                'start_date': project.start_date,
                'end_date': project.end_date,
            })

        payload = {
            'stats': stats,
            'maintenance_due': maintenance_due_data,
            'recent_incidents': incidents_data,
            'active_projects': projects_data,
        }
        if cache_ttl > 0:
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)

    def home(self, request):
        """
        Một request thay cho 6+ API rời trên Dashboard — giảm cạn Gunicorn worker.
        """
        operating_year = request.query_params.get('operating_year')
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_DASHBOARD_HOME_TTL', '60')))
        cache_key = (
            f"mo:dashboard_home:{request.user.id}:{getattr(request.user, 'role', '')}:"
            f"{operating_year or 'all'}:v{_incidents_cache_version()}:catalog"
        )
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        from app.services.building_catalog import catalog_building_status_counts

        catalog_rows = list(
            Building.objects.values('id', 'parent_id', 'building_type', 'status')
        )
        by_status = catalog_building_status_counts(catalog_rows)
        total_buildings = sum(by_status.values())
        active_buildings = by_status.get('active', 0)

        # Top 5 mọi trạng thái — ưu tiên Ghi nhận (open) trên cùng
        open_incidents_count = Incident.objects.filter(status='open').count()
        recent_incidents = []
        for inc in Incident.objects.select_related('building', 'system_type').annotate(
            status_priority=Case(
                When(status='open', then=Value(0)),
                default=Value(1),
                output_field=IntegerField(),
            )
        ).order_by(
            'status_priority', '-created_at', '-reported_at'
        )[:5]:
            recent_incidents.append({
                'id': inc.id,
                'title': inc.title,
                'status': inc.status,
                'priority': inc.priority,
                'created_at': inc.created_at,
                'reported_at': inc.reported_at,
                'urgent_work_status': getattr(inc, 'urgent_work_status', None),
                'building_name': inc.building.name if inc.building_id else None,
                'system_type_name': inc.system_type.name if inc.system_type_id else None,
                'error_description': inc.error_description,
                'description': inc.description,
            })

        repairs_qs = Repair.objects.select_related(
            'equipment', 'equipment__building', 'equipment__system_type',
        ).order_by('-created_at', '-receive_date', '-updated_at')[:5]
        repair_assigned_ids = set()
        for rep in repairs_qs:
            for uid in (rep.assigned_to_ids or []):
                try:
                    repair_assigned_ids.add(int(uid))
                except (TypeError, ValueError):
                    pass
        repair_users_map = _users_map_for_ids(repair_assigned_ids)

        recent_repairs = []
        for rep in repairs_qs:
            building_name = rep.building_name
            if not building_name and rep.equipment_id and rep.equipment.building_id:
                building_name = rep.equipment.building.name
            system_type_name = rep.system_type_name
            if not system_type_name and rep.equipment_id and rep.equipment.system_type_id:
                system_type_name = rep.equipment.system_type.name
            equipment_name = rep.equipment_name
            if not equipment_name and rep.equipment_id:
                equipment_name = rep.equipment.name

            assigned_names = []
            for uid in (rep.assigned_to_ids or []):
                try:
                    user = repair_users_map.get(int(uid))
                except (TypeError, ValueError):
                    user = None
                if user:
                    assigned_names.append(user.full_name)

            recent_repairs.append({
                'id': rep.id,
                'status': rep.status,
                'description': rep.description,
                'equipment_name': equipment_name,
                'model': rep.model,
                'serial_number': rep.serial_number,
                'warranty_status': rep.warranty_status,
                'assigned_to_names': assigned_names,
                'created_at': rep.created_at,
                'receive_date': rep.receive_date,
                'updated_at': rep.updated_at,
                'building_name': building_name,
                'system_type_name': system_type_name,
            })

        history_stats = {'total': 0, 'on_time': 0, 'late': 0, 'early': 0}
        try:
            stats_path = f'/maintenance/history/statistics/?operating_year={operating_year or ""}'
            stats_cache_key = (
                f"mo:history_stats:{request.user.id}:{getattr(request.user, 'role', '')}:"
                f"v{_maintenance_history_cache_version()}:"
                f"{hashlib.md5(stats_path.encode('utf-8')).hexdigest()}"
            )
            cached_stats = _cache_get_safe(stats_cache_key)
            if cached_stats is not None:
                history_stats = {
                    k: cached_stats.get(k, 0)
                    for k in ('total', 'on_time', 'late', 'early')
                }
            else:
                hist_qs = PersonnelTask.objects.filter(work_type='maintenance')
                user = request.user
                if user.role == 'technician':
                    from app.services.staff_task_service import maintenance_tasks_for_user
                    hist_qs = maintenance_tasks_for_user(hist_qs, user)
                if operating_year:
                    try:
                        hist_qs = hist_qs.filter(execution_date__year=int(operating_year))
                    except (ValueError, TypeError):
                        pass
                history_stats['total'] = hist_qs.count()
        except Exception as exc:
            logger.warning('[dashboard.home] history_stats skip: %s', exc)

        payload = {
            'total_buildings': total_buildings,
            'active_buildings': active_buildings,
            'inactive_buildings': max(0, total_buildings - active_buildings),
            'open_incidents_count': open_incidents_count,
            'recent_incidents': recent_incidents,
            'recent_repairs': recent_repairs,
            'history_stats': history_stats,
        }
        if cache_ttl > 0:
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)

    def overview(self, request):
        """
        Trang chủ — một request gom mọi khối theo quyền (services/dashboard_overview.py).
        Cache ngắn theo người dùng; ?cache_ttl=0 (nút Làm mới) bỏ qua cache.
        """
        from app.services.dashboard_overview import build_dashboard_overview

        today = timezone.localdate()
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_DASHBOARD_OVERVIEW_TTL', '30')))
        from app.services.dashboard_schedule_cache import dashboard_overview_cache_version
        from app.services.list_cache import repairs_cache_version

        # Khóa gồm phiên bản của mọi nguồn: đổi dữ liệu ở bất kỳ module nào là cache cũ hết hiệu lực
        # ngay (signals + bulk_set_*); TTL chỉ còn để chống tải lặp khi nhiều tab cùng mở.
        versions = ':'.join(str(v) for v in (
            dashboard_overview_cache_version(),
            _dashboard_schedule_cache_version(),
            _incidents_cache_version(),
            repairs_cache_version(),
            _get_from_schedules_cache_version(),
        ))
        cache_key = (
            f"mo:dashboard_overview:{request.user.id}:{getattr(request.user, 'role', '')}:"
            f"{today.isoformat()}:{versions}"
        )
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)
        payload = build_dashboard_overview(request.user, today=today)
        if cache_ttl > 0 and not payload.get('errors'):
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)

    def schedule_today(self, request):
        """
        Card Lịch công tác — 1 request nhẹ (đã group theo ngày hôm nay).
        Soft-realtime: cache TTL ngắn + version bump khi dữ liệu đổi.
        """
        from app.services.dashboard_schedule_today import build_dashboard_schedule_today

        raw_date = request.query_params.get('date')
        day = None
        if raw_date:
            try:
                day = date.fromisoformat(str(raw_date)[:10])
            except ValueError:
                return Response(
                    {'detail': 'date must be YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )

        target_day = day or timezone.localdate()
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_DASHBOARD_SCHEDULE_TTL', '45')))
        cache_key = (
            f"mo:dashboard_schedule_today:{request.user.id}:"
            f"{getattr(request.user, 'role', '')}:{target_day.isoformat()}:"
            f"v{_dashboard_schedule_cache_version()}"
        )
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)

        payload = build_dashboard_schedule_today(user=request.user, day=target_day)
        if cache_ttl > 0:
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)


class MaintenanceHistoryViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet cho Lịch sử Bảo trì
    Lấy dữ liệu từ PersonnelTask với work_type='maintenance'
    (bỏ qua các task được tạo từ trang Kế hoạch thực hiện – from_execution_plan=True)
    """
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('maintenance_history',)
    pagination_class = LargeResultsPagination

    def _scoped_tasks(self):
        """Lịch sử bảo trì trong phạm vi user (kỹ thuật viên chỉ thấy việc của mình)."""
        queryset = PersonnelTask.objects.filter(work_type='maintenance', from_execution_plan=False)
        if self.request.user.role == 'technician':
            from app.services.staff_task_service import maintenance_tasks_for_user
            queryset = maintenance_tasks_for_user(queryset, self.request.user)
        return queryset
    
    def list(self, request, *args, **kwargs):
        """
        Lấy danh sách lịch sử bảo trì từ PersonnelTask với work_type='maintenance'
        """
        from .models import Building, SystemType
        
        try:
            # Cache ngắn hạn (read-only). Key theo user + querystring để không đổi logic phân quyền/lọc.
            try:
                full_path = request.get_full_path()
            except Exception:
                full_path = '/maintenance/history/'
            cache_key = f"mo:history_list:{request.user.id}:{getattr(request.user, 'role', '')}:v{_maintenance_history_cache_version()}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
            cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_HISTORY_LIST_TTL', '60')))
            if cache_ttl > 0:
                cached = _cache_get_safe(cache_key)
                if cached is not None:
                    return Response(cached)
        except Exception as e:
            logger.warning(f'[MaintenanceHistoryViewSet.list] Cache error (non-fatal): {e}')
        
        try:
            # Lấy tất cả PersonnelTask với work_type='maintenance'
            queryset = self._scoped_tasks().select_related(
                'building', 'building__parent', 'system_type', 'leader'
            ).prefetch_related(
                'assignments__user'
            ).order_by('-execution_date')
            
            # Filter theo category_id (thông qua building)
            category_id = request.query_params.get('category_id')
            if category_id:
                category_buildings = Building.objects.filter(
                    Q(id=category_id, building_type='category') |
                    Q(parent_id=category_id) |
                    Q(parent__parent_id=category_id) |
                    Q(parent__parent__parent_id=category_id)
                )
                queryset = queryset.filter(building_id__in=category_buildings.values_list('id', flat=True))
            
            # Filter theo building_id
            building_id = request.query_params.get('building_id')
            if building_id:
                queryset = queryset.filter(building_id=building_id)
            
            # Filter theo system_type_id
            system_type_id = request.query_params.get('system_type_id')
            if system_type_id:
                queryset = queryset.filter(system_type_id=system_type_id)
            
            # Filter theo so_thu_tu_dot
            so_thu_tu_dot = request.query_params.get('so_thu_tu_dot')
            if so_thu_tu_dot:
                queryset = queryset.filter(so_thu_tu_dot=so_thu_tu_dot)
            
            # Filter theo leader_id
            leader_id = request.query_params.get('leader_id')
            if leader_id:
                queryset = queryset.filter(leader_id=leader_id)
            
            # Filter theo zone (khu vực) - thông qua building.parent
            zone_id = request.query_params.get('zone_id')
            if zone_id:
                # Lấy tất cả buildings thuộc zone này
                zone_buildings = Building.objects.filter(
                    Q(id=zone_id, building_type='zone') | 
                    Q(parent_id=zone_id) |
                    Q(parent__parent_id=zone_id)
                )
                queryset = queryset.filter(building_id__in=zone_buildings.values_list('id', flat=True))
            
            # Filter theo ngày thực hiện
            start_date = request.query_params.get('start_date')
            end_date = request.query_params.get('end_date')
            if start_date:
                queryset = queryset.filter(execution_date__date__gte=start_date)
            if end_date:
                queryset = queryset.filter(execution_date__date__lte=end_date)
            
            # Filter theo trang_thai (late/early/on_time) - là calculated field nên filter sau
            trang_thai = request.query_params.get('trang_thai')
            
            # Search
            search = request.query_params.get('search')
            if search:
                queryset = queryset.filter(
                    Q(building__name__icontains=search) |
                    Q(system_type__name__icontains=search) |
                    Q(leader__full_name__icontains=search) |
                    Q(description__icontains=search)
                )
            
            # Lọc trang_thai (late/early/on_time): bulk lookup thay Subquery correlated.
            # Subquery + count() trên toàn bộ PersonnelTask gây treo worker → 504 toàn hệ thống.
            # Đúng hạn / trễ / sớm: so ngày làm với khung đợt chuẩn của hợp đồng (services/maintenance_overview)
            from app.services.maintenance_overview import contract_index, round_timing, round_window, task_contract
            windows_index = contract_index()
            if trang_thai:
                task_rows = list(queryset.values_list(
                    'id', 'building_id', 'system_type_id', 'so_thu_tu_dot', 'execution_date',
                ))
                matching_ids = []
                for task_id, building_id, system_type_id, so_thu_tu_dot, execution_date in task_rows:
                    window = round_window(
                        windows_index, building_id, system_type_id, so_thu_tu_dot, execution_date, task_id,
                    )
                    if round_timing(window, execution_date)[0] == trang_thai:
                        matching_ids.append(task_id)
                queryset = queryset.filter(id__in=matching_ids)

            # Pagination
            try:
                paginator = self.pagination_class()
                page_size = paginator.get_page_size(request)
            except Exception as e:
                logger.warning(f'[MaintenanceHistoryViewSet.list] Error getting page_size: {e}')
                page_size = int(request.query_params.get('page_size', 100))
                if page_size > 1000:
                    page_size = 1000

            try:
                page = int(request.query_params.get('page', 1))
            except (ValueError, TypeError):
                page = 1

            offset = (page - 1) * page_size
            total_count = queryset.count()
            paginated_tasks = list(queryset[offset:offset + page_size])


            # Chuyển đổi sang dữ liệu response
            data = []
            for task in paginated_tasks:
                # Kiểm tra None để tránh lỗi
                if not task.building:
                    continue
                
                # Tìm zone (khu vực)
                zone_name = None
                zone_id_resp = None
                if task.building.parent:
                    if task.building.parent.building_type == 'zone':
                        zone_name = task.building.parent.name
                        zone_id_resp = task.building.parent.id
                    else:
                        # Tìm zone trong cây
                        current = task.building.parent
                        while current:
                            if current.building_type == 'zone':
                                zone_name = current.name
                                zone_id_resp = current.id
                                break
                            current = current.parent
                
                # Lấy danh sách nhân viên
                personnel_list = []
                for assignment in task.assignments.all():
                    personnel_list.append({
                        'user_id': assignment.user.id,
                        'user_name': assignment.user.full_name,
                        'role': assignment.role or ''
                    })
                
                window = round_window(
                    windows_index, task.building_id, task.system_type_id, task.so_thu_tu_dot, task.execution_date,
                    task.id,
                )
                trang_thai_calc, thoi_gian_tre = round_timing(window, task.execution_date)
                ngay_du_kien = window[0] if window else None
                # Việc làm bù đợt nợ: thuộc kỳ HĐ cũ (FE lọc theo kỳ này thay vì ngày làm)
                makeup_contract = task_contract(windows_index, task.id)

                data.append({
                    'id': task.id,
                    'personnel_task_id': task.id,
                    'ngay_thuc_hien': task.execution_date,
                    'ngay_ket_thuc': task.end_date,
                    'ngay_du_kien': ngay_du_kien,
                    'han_dot_tu': window[0] if window else None,
                    'han_dot_den': window[1] if window else None,
                    'thoi_gian_tre': thoi_gian_tre,
                    'trang_thai': trang_thai_calc,
                    'makeup': bool(makeup_contract),
                    'contract_start': makeup_contract[0] if makeup_contract else None,
                    'contract_end': makeup_contract[1] if makeup_contract else None,
                    'status': task.status,
                    'zone_id': zone_id_resp,
                    'zone_name': zone_name,
                    'building_id': task.building.id,
                    'building_name': task.building.name,
                    'system_type_id': task.system_type.id if task.system_type else None,
                    'system_type_name': task.system_type.name if task.system_type else None,
                    'so_thu_tu_dot': task.so_thu_tu_dot,
                    'leader_id': task.leader.id if task.leader else None,
                    'leader_name': task.leader.full_name if task.leader else None,
                    'personnel_list': personnel_list,
                    'work_description': task.description,
                    'created_at': task.created_at,
                    'updated_at': task.updated_at,
                })
            
            # Build response
            offset_final = (page - 1) * page_size
            
            response_data = {
                'count': total_count,
                'next': page + 1 if offset_final + page_size < total_count else None,
                'previous': page - 1 if page > 1 else None,
                'results': data
            }
            
            # Cache response
            try:
                if cache_ttl > 0:
                    _cache_set_safe(cache_key, response_data, cache_ttl)
            except Exception as e:
                logger.warning(f'[MaintenanceHistoryViewSet.list] Cache set error (non-fatal): {e}')
            
            return Response(response_data)
        except Exception as e:
            logger.error(f'[MaintenanceHistoryViewSet.list] Error: {e}', exc_info=True)
            return Response(
                {'detail': 'Không tải được lịch sử bảo trì.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
    
    def retrieve(self, request, pk=None):
        """Lấy chi tiết một lịch sử bảo trì"""
        try:
            task = self._scoped_tasks().filter(id=pk).select_related(
                'building', 'building__parent', 'system_type', 'leader'
            ).prefetch_related(
                'assignments__user',
                'work_logs__user',
                'daily_staffing__user',
            ).first()
            
            if not task:
                return Response({'error': 'Not found'}, status=http_status.HTTP_404_NOT_FOUND)
            
            # Tìm zone
            zone_name = None
            if task.building and task.building.parent:
                if task.building.parent.building_type == 'zone':
                    zone_name = task.building.parent.name
                else:
                    current = task.building.parent
                    while current:
                        if current.building_type == 'zone':
                            zone_name = current.name
                            break
                        current = current.parent
            
            # Lấy danh sách nhân viên
            personnel_list = []
            for assignment in task.assignments.all():
                personnel_list.append({
                    'user_id': assignment.user.id,
                    'user_name': assignment.user.full_name,
                    'role': assignment.role or ''
                })
            
            # Lấy checklist và files từ MaintenanceHistory nếu có
            checklist = []
            files = []
            ghi_chu = None
            history = MaintenanceHistory.objects.filter(personnel_task_id=task.id).first()
            if history:
                checklist = history.checklist or []
                files = history.files or []
                ghi_chu = history.ghi_chu
            
            # Lấy work logs
            work_logs = []
            for log in task.work_logs.all():
                work_logs.append({
                    'id': log.id,
                    'content': log.content,
                    'user_name': log.user.full_name if log.user else None,
                    'created_at': log.created_at,
                })
            
            # Tìm MaintenancePlanItem để lấy ngày dự kiến
            ngay_du_kien = None
            thoi_gian_tre = 0
            trang_thai = None
            
            if task.so_thu_tu_dot:
                plan_item = MaintenancePlanItem.objects.filter(
                    plan__schedule__building=task.building,
                    plan__schedule__system_type=task.system_type,
                    so_thu_tu_dot=task.so_thu_tu_dot
                ).first()
                
                if plan_item:
                    ngay_du_kien = plan_item.ngay_du_kien
                    if ngay_du_kien and task.execution_date:
                        exec_d = _to_date(task.execution_date)
                        thoi_gian_tre = (exec_d - ngay_du_kien).days if exec_d else 0
                        if thoi_gian_tre > 0:
                            trang_thai = 'late'
                        elif thoi_gian_tre < 0:
                            trang_thai = 'early'
                        else:
                            trang_thai = 'on_time'
            
            from app.services.personnel_task_daily_staffing import serialize_daily_staffing_compact
            daily_staffing = serialize_daily_staffing_compact(
                task,
                rows=list(task.daily_staffing.all()),
            )

            data = {
                'id': task.id,
                'personnel_task_id': task.id,
                'work_type': task.work_type,
                'work_type_display': task.get_work_type_display(),
                'ngay_thuc_hien': task.execution_date,
                'ngay_ket_thuc': task.end_date,
                'ngay_du_kien': ngay_du_kien,
                'thoi_gian_tre': thoi_gian_tre,
                'trang_thai': trang_thai,
                'status': task.status,
                'zone_name': zone_name,
                'building_id': task.building.id,
                'building_name': task.building.name,
                'building_code': task.building.code if task.building else None,
                'system_type_id': task.system_type.id if task.system_type else None,
                'system_type_name': task.system_type.name if task.system_type else None,
                'so_thu_tu_dot': task.so_thu_tu_dot,
                'leader_id': task.leader.id if task.leader else None,
                'leader_name': task.leader.full_name if task.leader else None,
                'leader_email': task.leader.email if task.leader else None,
                'personnel_list': personnel_list,
                'checklist': checklist,
                'files': files,
                'ghi_chu': ghi_chu,
                'work_description': task.description,
                'phuong_an_khac_phuc': task.phuong_an_khac_phuc,
                'work_logs': work_logs,
                'daily_staffing': daily_staffing,
                'created_at': task.created_at,
                'updated_at': task.updated_at,
            }
            
            return Response(data)
        except Exception:
            logger.exception('MaintenanceHistory retrieve failed: id=%s', pk)
            return Response(
                {'detail': 'Không tải được chi tiết lịch sử bảo trì.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
    
    def destroy(self, request, pk=None):
        """
        Xóa lịch sử bảo trì (xóa PersonnelTask tương ứng + reset đợt trong kế hoạch)
        """
        from django.db import transaction

        task = self._scoped_tasks().filter(id=pk).first()
        if not task:
            return Response({'detail': 'Không tìm thấy lịch sử bảo trì'}, status=http_status.HTTP_404_NOT_FOUND)

        with transaction.atomic():
            MaintenanceHistory.objects.filter(personnel_task_id=task.id).delete()
            _delete_maintenance_personnel_task(task)

        return Response({'message': 'Đã xóa lịch sử bảo trì thành công'}, status=http_status.HTTP_200_OK)
    
    @action(detail=False, methods=['get'])
    def statistics(self, request):
        """Thống kê lịch sử bảo trì từ PersonnelTask"""
        from .models import Building

        # Cache ngắn hạn (read-only). Key theo user + querystring để không đổi logic phân quyền/lọc.
        try:
            full_path = request.get_full_path()
        except Exception:
            full_path = '/maintenance/history/statistics/'
        cache_key = f"mo:history_stats:{request.user.id}:{getattr(request.user, 'role', '')}:v{_maintenance_history_cache_version()}:{hashlib.md5(full_path.encode('utf-8')).hexdigest()}"
        cache_ttl = _cache_ttl_from_request(request, int(os.getenv('CACHE_HISTORY_STATS_TTL', '30')))
        if cache_ttl > 0:
            cached = _cache_get_safe(cache_key)
            if cached is not None:
                return Response(cached)
        
        # Cùng phạm vi với danh sách: bỏ việc tạo từ trang Kế hoạch thực hiện
        queryset = PersonnelTask.objects.filter(
            work_type='maintenance', from_execution_plan=False
        ).select_related('building', 'system_type', 'leader')
        
        # Filter theo role
        user = request.user
        if user.role == 'technician':
            from app.services.staff_task_service import maintenance_tasks_for_user
            queryset = maintenance_tasks_for_user(queryset, user)
        
        # Filter theo operating_year (năm vận hành): lọc theo execution_date__year
        operating_year = request.query_params.get('operating_year')
        if operating_year:
            try:
                year = int(operating_year)
                queryset = queryset.filter(execution_date__year=year)
            except (ValueError, TypeError):
                pass
        
        # Filter theo building_id
        building_id = request.query_params.get('building_id')
        if building_id:
            queryset = queryset.filter(building_id=building_id)
        
        # Filter theo system_type_id
        system_type_id = request.query_params.get('system_type_id')
        if system_type_id:
            queryset = queryset.filter(system_type_id=system_type_id)
        
        # Filter theo zone_id
        zone_id = request.query_params.get('zone_id')
        if zone_id:
            zone_buildings = Building.objects.filter(
                Q(id=zone_id, building_type='zone') | 
                Q(parent_id=zone_id) |
                Q(parent__parent_id=zone_id)
            )
            queryset = queryset.filter(building_id__in=zone_buildings.values_list('id', flat=True))
        
        # Filter theo ngày
        start_date = request.query_params.get('start_date')
        end_date = request.query_params.get('end_date')
        if start_date:
            queryset = queryset.filter(execution_date__date__gte=start_date)
        if end_date:
            queryset = queryset.filter(execution_date__date__lte=end_date)
        
        # Đúng hạn / trễ / sớm theo khung đợt chuẩn của hợp đồng (services/maintenance_overview.build_history_stats)
        from app.services.maintenance_overview import build_history_stats
        stats = build_history_stats(queryset)

        # Thống kê theo hệ thống / công trình (giữ trường cũ cho xuất báo cáo)
        system_stats = queryset.values('system_type_id', 'system_type__name').annotate(
            count=Count('id')
        ).order_by('-count')[:10]
        building_stats = queryset.values('building_id', 'building__name').annotate(
            count=Count('id')
        ).order_by('-count')[:10]

        payload = dict(
            stats,
            avg_delay=stats['avg_late_days'],
            system_stats=list(system_stats),
            building_stats=list(building_stats),
        )
        if cache_ttl > 0:
            _cache_set_safe(cache_key, payload, timeout=cache_ttl)
        return Response(payload)


# =====================================================
# MAINTENANCE REPORT VIEWSET - Quản lý biên bảng bảo trì (PDF/ảnh)
# =====================================================
ALLOWED_REPORT_EXTENSIONS = {'pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp'}
IMAGE_EXTENSIONS = {'jpg', 'jpeg', 'png', 'gif', 'webp'}
MAINTENANCE_REPORT_MAX_BYTES = int(os.getenv('MAINTENANCE_REPORT_MAX_MB', '25')) * 1024 * 1024


def _validate_report_file(file_obj, original_name):
    """(file_type, None) nếu hợp lệ; (None, Response 400) nếu sai đuôi / quá dung lượng."""
    ext = (original_name.rsplit('.', 1)[-1].lower() if '.' in original_name else '')
    if ext not in ALLOWED_REPORT_EXTENSIONS:
        return None, Response({
            'error': f'Chỉ chấp nhận file PDF hoặc ảnh (jpg, jpeg, png, gif, webp). Đuôi file: .{ext}'
        }, status=http_status.HTTP_400_BAD_REQUEST)
    size = getattr(file_obj, 'size', None)
    if size is not None and size > MAINTENANCE_REPORT_MAX_BYTES:
        max_mb = MAINTENANCE_REPORT_MAX_BYTES // (1024 * 1024)
        return None, Response({
            'error': f'File quá lớn ({size / 1024 / 1024:.1f} MB). Dung lượng tối đa {max_mb} MB.'
        }, status=http_status.HTTP_400_BAD_REQUEST)
    return ('image' if ext in IMAGE_EXTENSIONS else 'pdf'), None


def _parse_report_system_type_ids(raw):
    """system_type_ids từ JSON body (list) hoặc FormData (chuỗi JSON) → list[int]; sai định dạng → None."""
    if raw is None:
        return None
    if isinstance(raw, str):
        import json
        try:
            raw = json.loads(raw)
        except (ValueError, TypeError):
            return None
    if not isinstance(raw, list):
        return None
    ids = []
    for value in raw:
        try:
            ids.append(int(value))
        except (TypeError, ValueError):
            continue
    return ids


class MaintenanceReportViewSet(viewsets.ModelViewSet):
    """
    ViewSet cho Quản lý Biên bảng Bảo trì.
    Import file PDF hoặc ảnh, quản lý theo Danh Mục -> Khu Vực -> Công Trình -> Hệ Thống -> Đợt.
    """
    serializer_class = MaintenanceReportSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('maintenance_reports',)
    pagination_class = LargeResultsPagination
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    http_method_names = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def get_queryset(self):
        qs = MaintenanceReport.objects.select_related(
            'plan_item__plan__schedule__building',
            'plan_item__plan__schedule__building__parent',
            'plan_item__plan__schedule__building__parent__parent',
            'plan_item__plan__schedule__system_type',
        ).order_by('-uploaded_at')
        # Filter theo category_id (building id loại category)
        category_id = self.request.query_params.get('category_id')
        if category_id:
            # Danh mục -> Khu vực -> Công trình: lấy tất cả building_id thuộc category
            building_ids = set()
            def collect_building_ids(parent_id):
                children = Building.objects.filter(parent_id=parent_id)
                for c in children:
                    if c.building_type == 'building':
                        building_ids.add(c.id)
                    else:
                        collect_building_ids(c.id)
            collect_building_ids(category_id)
            if building_ids:
                qs = qs.filter(plan_item__plan__schedule__building_id__in=building_ids)
            else:
                qs = qs.none()
        # Filter theo zone_id
        zone_id = self.request.query_params.get('zone_id')
        if zone_id:
            zone_building_ids = list(Building.objects.filter(parent_id=zone_id, building_type='building').values_list('id', flat=True))
            if zone_building_ids:
                qs = qs.filter(plan_item__plan__schedule__building_id__in=zone_building_ids)
            else:
                qs = qs.none()
        # Filter theo building_id
        building_id = self.request.query_params.get('building_id')
        if building_id:
            qs = qs.filter(plan_item__plan__schedule__building_id=building_id)
        # Filter theo system_type_id (plan_item's system hoặc nằm trong system_type_ids)
        system_type_id = self.request.query_params.get('system_type_id')
        if system_type_id:
            try:
                sid = int(system_type_id)
                from django.db.models import Q
                qs = qs.filter(
                    Q(plan_item__plan__schedule__system_type_id=sid) | Q(system_type_ids__contains=[sid])
                )
            except (TypeError, ValueError):
                pass
        # Filter theo plan_item_id hoặc so_thu_tu_dot (đợt)
        plan_item_id = self.request.query_params.get('plan_item_id')
        if plan_item_id:
            qs = qs.filter(plan_item_id=plan_item_id)
        so_thu_tu_dot = self.request.query_params.get('so_thu_tu_dot')
        if so_thu_tu_dot is not None and so_thu_tu_dot != '':
            try:
                dot_num = int(so_thu_tu_dot)
                qs = qs.filter(plan_item__so_thu_tu_dot=dot_num)
            except (TypeError, ValueError):
                pass
        # Filter theo năm vận hành (schedule.operating_year)
        operating_year = self.request.query_params.get('operating_year')
        if operating_year is not None and str(operating_year).strip() != '':
            try:
                year = int(operating_year)
                qs = qs.filter(plan_item__plan__schedule__operating_year=year)
            except (TypeError, ValueError):
                pass
        # Ô tìm của thanh lọc: công trình, khu vực, hệ thống, tên file
        search = (self.request.query_params.get('q') or '').strip()
        if search:
            from django.db.models import Q
            qs = qs.filter(
                Q(plan_item__plan__schedule__building__name__icontains=search)
                | Q(plan_item__plan__schedule__building__parent__name__icontains=search)
                | Q(plan_item__plan__schedule__system_type__name__icontains=search)
                | Q(original_name__icontains=search)
            )
        return qs

    def create(self, request, *args, **kwargs):
        """Upload biên bảng: file PDF hoặc ảnh."""
        plan_item_id = request.data.get('plan_item') or request.data.get('plan_item_id')
        if not plan_item_id:
            return Response({'error': 'Vui lòng chọn Đợt bảo trì (plan_item_id).'}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            plan_item = MaintenancePlanItem.objects.get(pk=plan_item_id)
        except MaintenancePlanItem.DoesNotExist:
            return Response({'error': 'Đợt bảo trì không tồn tại.'}, status=http_status.HTTP_404_NOT_FOUND)
        file_obj = request.FILES.get('file') or request.data.get('file')
        if not file_obj:
            return Response({'error': 'Vui lòng chọn file PDF hoặc ảnh để tải lên.'}, status=http_status.HTTP_400_BAD_REQUEST)
        original_name = getattr(file_obj, 'name', '') or str(request.data.get('original_name', ''))
        file_type, error_response = _validate_report_file(file_obj, original_name)
        if error_response:
            return error_response
        system_type_ids = _parse_report_system_type_ids(request.data.get('system_type_ids'))
        if not system_type_ids and plan_item and plan_item.plan and plan_item.plan.schedule:
            system_type_ids = [plan_item.plan.schedule.system_type_id]
        report = MaintenanceReport.objects.create(
            plan_item=plan_item,
            file=file_obj,
            file_type=file_type,
            original_name=original_name,
            created_by=request.user,
            system_type_ids=system_type_ids or [],
        )
        serializer = self.get_serializer(report)
        return Response(serializer.data, status=http_status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        """Cập nhật biên bảng: plan_item, file, original_name."""
        instance = self.get_object()
        data = request.data
        # Cập nhật plan_item (đợt bảo trì)
        plan_item_id = data.get('plan_item') or data.get('plan_item_id')
        if plan_item_id is not None:
            try:
                plan_item = MaintenancePlanItem.objects.get(pk=plan_item_id)
                instance.plan_item = plan_item
            except MaintenancePlanItem.DoesNotExist:
                return Response({'error': 'Đợt bảo trì không tồn tại.'}, status=http_status.HTTP_404_NOT_FOUND)
        # Cập nhật file (tùy chọn)
        if request.FILES.get('file'):
            file_obj = request.FILES['file']
            original_name = getattr(file_obj, 'name', '') or data.get('original_name', instance.original_name)
            file_type, error_response = _validate_report_file(file_obj, original_name)
            if error_response:
                return error_response
            if instance.file:
                try:
                    instance.file.delete(save=False)
                except Exception:
                    pass
            instance.file = file_obj
            instance.file_type = file_type
            instance.original_name = original_name
        if 'original_name' in data and not request.FILES.get('file'):
            instance.original_name = data.get('original_name') or instance.original_name
        elif 'original_name' in data and request.FILES.get('file'):
            instance.original_name = data.get('original_name') or getattr(request.FILES['file'], 'name', '') or instance.original_name
        if 'system_type_ids' in data:
            # FormData (thay file) gửi chuỗi JSON — trước đây bị ghi [] làm mất hệ thống đã gắn
            parsed = _parse_report_system_type_ids(data.get('system_type_ids'))
            if parsed is not None:
                instance.system_type_ids = parsed
        instance.save()
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def perform_destroy(self, instance):
        if instance.file:
            try:
                instance.file.delete(save=False)
            except Exception:
                pass
        instance.delete()


# =====================================================
# REPORTS VIEWSET - Báo cáo chi tiết
# =====================================================
class ReportsViewSet(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]

    @action(detail=False, methods=['get'], url_path='employee-work')
    def employee_work_report(self, request):
        """Báo cáo nhân viên theo bảo trì, sự cố"""
        start_date = request.query_params.get('start_date')
        end_date = request.query_params.get('end_date')
        user_id = request.query_params.get('user_id')
        building_id = request.query_params.get('building_id')
        
        # Query PersonnelTask với work_type là maintenance hoặc incident
        queryset = PersonnelTask.objects.filter(
            work_type__in=['maintenance', 'incident']
        ).select_related(
            'building', 'system_type', 'leader'
        ).prefetch_related('assignments__user')
        
        if start_date:
            queryset = queryset.filter(execution_date__date__gte=start_date)
        if end_date:
            queryset = queryset.filter(execution_date__date__lte=end_date)
        if user_id:
            queryset = queryset.filter(
                Q(leader_id=user_id) | Q(assignments__user_id=user_id)
            ).distinct()
        if building_id:
            queryset = queryset.filter(building_id=building_id)
        
        # Group by user
        user_stats = {}
        for task in queryset:
            # Get all users involved
            users = []
            if task.leader:
                users.append(task.leader)
            users.extend([assignment.user for assignment in task.assignments.all() if assignment.user])
            
            for user in users:
                if user.id not in user_stats:
                    user_stats[user.id] = {
                        'user_id': user.id,
                        'user_name': user.full_name,
                        'user_email': user.email,
                        'maintenance_count': 0,
                        'incident_count': 0,
                        'total_count': 0,
                        'tasks': []
                    }
                
                stats = user_stats[user.id]
                stats['total_count'] += 1
                if task.work_type == 'maintenance':
                    stats['maintenance_count'] += 1
                elif task.work_type == 'incident':
                    stats['incident_count'] += 1
                
                stats['tasks'].append({
                    'id': task.id,
                    'work_type': task.work_type,
                    'building_name': task.building.name if task.building else None,
                    'system_type_name': task.system_type.name if task.system_type else None,
                    'execution_date': task.execution_date,
                    'status': task.status,
                    'description': task.description,
                })
        
        return Response({
            'summary': {
                'total_users': len(user_stats),
                'total_tasks': sum(s['total_count'] for s in user_stats.values()),
                'total_maintenance': sum(s['maintenance_count'] for s in user_stats.values()),
                'total_incidents': sum(s['incident_count'] for s in user_stats.values()),
            },
            'data': list(user_stats.values())
        })

    @action(detail=False, methods=['get'], url_path='maintenance-completed')
    def maintenance_completed_report(self, request):
        """Báo cáo bảo trì đã thực hiện"""
        start_date = request.query_params.get('start_date')
        end_date = request.query_params.get('end_date')
        building_id = request.query_params.get('building_id')
        system_type_id = request.query_params.get('system_type_id')
        
        queryset = MaintenanceHistory.objects.select_related(
            'plan_item__plan__schedule__building',
            'plan_item__plan__schedule__system_type'
        ).all()
        
        if start_date:
            queryset = queryset.filter(ngay_thuc_hien__gte=start_date)
        if end_date:
            queryset = queryset.filter(ngay_thuc_hien__lte=end_date)
        if building_id:
            queryset = queryset.filter(building_id=building_id)
        if system_type_id:
            queryset = queryset.filter(system_type_id=system_type_id)
        
        data = []
        for history in queryset:
            data.append({
                'id': history.id,
                'building_name': history.building_name,
                'system_type_name': history.system_type_name,
                'so_thu_tu_dot': history.so_thu_tu_dot,
                'ngay_du_kien': history.ngay_du_kien,
                'ngay_thuc_hien': history.ngay_thuc_hien,
                'thoi_gian_tre': history.thoi_gian_tre,
                'trang_thai': history.trang_thai,
                'leader_name': history.leader_name,
                'personnel_count': len(history.personnel_list) if history.personnel_list else 0,
            })
        
        # Statistics
        total = len(data)
        on_time = len([d for d in data if d['trang_thai'] == 'on_time'])
        late = len([d for d in data if d['trang_thai'] == 'late'])
        early = len([d for d in data if d['trang_thai'] == 'early'])
        
        return Response({
            'summary': {
                'total': total,
                'on_time': on_time,
                'late': late,
                'early': early,
            },
            'data': data
        })

    @action(detail=False, methods=['get'], url_path='maintenance-pending')
    def maintenance_pending_report(self, request):
        """Báo cáo bảo trì chưa thực hiện"""
        building_id = request.query_params.get('building_id')
        system_type_id = request.query_params.get('system_type_id')
        today = date.today()
        
        # Lấy các MaintenancePlanItem chưa done
        queryset = MaintenancePlanItem.objects.filter(
            trang_thai__in=['planned', 'in_progress']
        ).select_related(
            'plan__schedule__building',
            'plan__schedule__system_type'
        )
        
        if building_id:
            queryset = queryset.filter(plan__schedule__building_id=building_id)
        if system_type_id:
            queryset = queryset.filter(plan__schedule__system_type_id=system_type_id)
        
        data = []
        for item in queryset:
            schedule = item.plan.schedule
            days_until = (item.ngay_du_kien - today).days if item.ngay_du_kien else None
            
            data.append({
                'id': item.id,
                'building_name': schedule.building.name if schedule.building else None,
                'system_type_name': schedule.system_type.name if schedule.system_type else None,
                'so_thu_tu_dot': item.so_thu_tu_dot,
                'ngay_du_kien': item.ngay_du_kien,
                'trang_thai': item.trang_thai,
                'days_until': days_until,
                'is_overdue': days_until is not None and days_until < 0,
                'is_due_soon': days_until is not None and 0 <= days_until <= 7,
            })
        
        # Statistics
        total = len(data)
        overdue = len([d for d in data if d['is_overdue']])
        due_soon = len([d for d in data if d['is_due_soon']])
        planned = len([d for d in data if d['trang_thai'] == 'planned'])
        in_progress = len([d for d in data if d['trang_thai'] == 'in_progress'])
        
        return Response({
            'summary': {
                'total': total,
                'overdue': overdue,
                'due_soon': due_soon,
                'planned': planned,
                'in_progress': in_progress,
            },
            'data': data
        })

    @action(detail=False, methods=['get'], url_path='equipment-by-building')
    def equipment_by_building_report(self, request):
        """Báo cáo danh mục thiết bị theo công trình"""
        building_id = request.query_params.get('building_id')
        system_type_id = request.query_params.get('system_type_id')
        status = request.query_params.get('status')
        
        queryset = Equipment.objects.select_related(
            'building', 'system_type'
        ).all()
        
        if building_id:
            queryset = queryset.filter(building_id=building_id)
        if system_type_id:
            queryset = queryset.filter(system_type_id=system_type_id)
        if status:
            queryset = queryset.filter(status=status)
        
        # Group by building
        building_stats = {}
        for equipment in queryset:
            building = equipment.building
            if building.id not in building_stats:
                building_stats[building.id] = {
                    'building_id': building.id,
                    'building_name': building.name,
                    'building_code': building.code,
                    'total_equipment': 0,
                    'active_equipment': 0,
                    'inactive_equipment': 0,
                    'error_equipment': 0,
                    'systems': {},
                    'equipment_list': []
                }
            
            stats = building_stats[building.id]
            stats['total_equipment'] += equipment.quantity or 1
            
            if equipment.status == 'active':
                stats['active_equipment'] += equipment.quantity or 1
            elif equipment.status == 'inactive':
                stats['inactive_equipment'] += equipment.quantity or 1
            elif equipment.status == 'error':
                stats['error_equipment'] += equipment.quantity or 1
            
            # Group by system type
            system_name = equipment.system_type.name if equipment.system_type else 'N/A'
            if system_name not in stats['systems']:
                stats['systems'][system_name] = 0
            stats['systems'][system_name] += equipment.quantity or 1
            
            stats['equipment_list'].append({
                'id': equipment.id,
                'name': equipment.name,
                'model': equipment.model,
                'serial_number': equipment.serial_number,
                'system_type_name': system_name,
                'quantity': equipment.quantity or 1,
                'status': equipment.status,
            })
        
        # Convert systems dict to list
        for stats in building_stats.values():
            stats['systems'] = [
                {'name': name, 'count': count}
                for name, count in stats['systems'].items()
            ]
        
        return Response({
            'summary': {
                'total_buildings': len(building_stats),
                'total_equipment': sum(s['total_equipment'] for s in building_stats.values()),
            },
            'data': list(building_stats.values())
        })


class ConstructionWorkViewSet(OptionalPaginationMixin, viewsets.ModelViewSet):
    # Lọc ?customer= / ?customer_group= (customer_filters.py)
    customer_filter = ('construction', None)
    filter_backends = with_customer_filter()
    queryset = ConstructionWork.objects.select_related('leader', 'employee', 'created_by').prefetch_related(
        'daily_staffing__user'
    ).order_by(
        *_construction_work_order_by()
    )
    serializer_class = ConstructionWorkSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('assignments_construction',)
    pagination_class = ConstructionWorkPagination
    search_fields = ['name', 'building_name', 'system', 'description', 'address', 'contact_person', 'contact_phone']
    # `employee` xử lý thủ công trong get_queryset (FK + employee_ids + assignments + staffing)
    filterset_fields = ['status', 'leader']

    def get_serializer_class(self):
        if self.action == 'list' and not _wants_full_payload(self.request):
            return ConstructionWorkListSerializer
        return ConstructionWorkSerializer

    def list(self, request, *args, **kwargs):
        if _wants_full_payload(request):
            return super().list(request, *args, **kwargs)
        return _serialize_list_with_users_map(self, self.get_queryset(), user_id_attr='employee_ids')

    def get_queryset(self):
        """Override to safely prefetch assignments if model exists and apply filters"""
        from app.services.construction_work_access import filter_construction_works_queryset_for_user

        if self.action == 'list' and not _wants_full_payload(self.request):
            queryset = _construction_work_list_queryset()
        else:
            queryset = super().get_queryset()
            queryset = queryset.prefetch_related(
                'assignments__user', 'daily_staffing__user'
            ).order_by(*_construction_work_order_by())

        queryset = filter_construction_works_queryset_for_user(queryset, self.request.user)

        # FAB / deep-link: lọc đúng 1 hạng mục
        focus_id = self.request.query_params.get('id') or self.request.query_params.get('task_id')
        if focus_id not in (None, ''):
            try:
                queryset = queryset.filter(pk=int(focus_id))
            except (TypeError, ValueError):
                queryset = queryset.none()

        # NV: FK employee/leader + assignments + daily staffing + employee_ids JSON
        emp_raw = (
            self.request.query_params.get('employee')
            or self.request.query_params.get('user_id')
            or self.request.query_params.get('user')
        )
        if emp_raw not in (None, ''):
            try:
                eid = int(emp_raw)
            except (TypeError, ValueError):
                eid = None
            if eid is not None:
                matched_ids = set(
                    queryset.filter(
                        Q(employee_id=eid)
                        | Q(leader_id=eid)
                        | Q(assignments__user_id=eid)
                        | Q(daily_staffing__user_id=eid)
                    ).values_list('id', flat=True)
                )
                # employee_ids (JSON): quét trong queryset hiện tại
                for cw in queryset.only('id', 'employee_ids').iterator(chunk_size=500):
                    raw_ids = cw.employee_ids
                    if isinstance(raw_ids, str):
                        try:
                            import json
                            raw_ids = json.loads(raw_ids)
                        except Exception:
                            raw_ids = []
                    ids = raw_ids if isinstance(raw_ids, list) else []
                    for x in ids:
                        try:
                            if isinstance(x, dict):
                                x = x.get('id')
                            if int(x) == eid:
                                matched_ids.add(cw.id)
                                break
                        except (TypeError, ValueError):
                            continue
                queryset = queryset.filter(id__in=matched_ids).distinct()

        # Filter logic
        # Giữ tương thích filter riêng (nếu client cũ còn gửi)
        name = self.request.query_params.get('name')
        if name:
            queryset = queryset.filter(name__icontains=str(name))
        building = self.request.query_params.get('building')
        if building:
            queryset = queryset.filter(building_name__icontains=str(building))
        system = self.request.query_params.get('system')
        if system:
            queryset = queryset.filter(system__icontains=str(system))
        date_range = self.request.query_params.getlist('date_range[]')
        # Hỗ trợ 2 kiểu filter ngày:
        # - date_range[] = [start, end] (chuẩn)
        # - start_date_from/start_date_to (legacy)
        if len(date_range) != 2:
            start_date_from = self.request.query_params.get('start_date_from')
            start_date_to = self.request.query_params.get('start_date_to')
            if start_date_from or start_date_to:
                date_range = [start_date_from or '', start_date_to or '']
        if len(date_range) == 2:
            start_date, end_date = date_range
            # Dùng __date lookup thay vì so sánh trực tiếp để tránh lệch giờ
            # khi start_date/end_date là DateTimeField (vd: 2026-06-29T08:00 > 2026-06-29 00:00).
            if start_date and end_date:
                queryset = queryset.filter(
                    Q(start_date__date__lte=end_date)
                    & (
                        Q(end_date__isnull=True, start_date__date__gte=start_date)
                        | Q(end_date__isnull=False, end_date__date__gte=start_date)
                    )
                )
            elif start_date:
                queryset = queryset.filter(
                    Q(end_date__isnull=True, start_date__date__gte=start_date)
                    | Q(end_date__isnull=False, end_date__date__gte=start_date)
                )
            elif end_date:
                queryset = queryset.filter(start_date__date__lte=end_date)

        queryset = _apply_construction_period(queryset, self.request.query_params)

        from app.services.construction_overview_kpi import CW_DUE_FILTERS, filter_construction_due

        due = self.request.query_params.get('due')
        if due in CW_DUE_FILTERS:
            queryset = filter_construction_due(queryset, due)

        converted_raw = self.request.query_params.get('converted_to_warranty')
        if converted_raw not in (None, ''):
            val = str(converted_raw).strip().lower()
            if val in ('1', 'true', 'yes'):
                queryset = queryset.filter(converted_to_warranty=True)
            elif val in ('0', 'false', 'no'):
                queryset = queryset.filter(converted_to_warranty=False)

        # Chuông thông báo: lọc theo thời điểm tạo + sort mới nhất trước
        # (tránh miss bản ghi mới vì list mặc định sort theo trạng thái)
        created_after = _parse_created_after_param(self.request.query_params.get('created_after'))
        if created_after is not None:
            return queryset.filter(created_at__gt=created_after).order_by('-created_at')

        return queryset.order_by(*_construction_work_order_by())

    @action(detail=False, methods=['get'], url_path='form-hints')
    def form_hints(self, request):
        """
        Gợi ý cho form Thêm / Sửa:
        - ?name=…&exclude_id=… → mã công trình đã dùng chưa (không phân biệt hoa thường);
        - ?building_name=… → thông tin hạng mục gần nhất cùng công trình để điền sẵn
          (địa chỉ, người liên hệ, SĐT, hệ thống, người phụ trách).
        Tra trên toàn bộ hạng mục (không theo năm) nhưng chỉ trả trường cần cho form.
        """
        params = request.query_params
        out = {}
        name = (params.get('name') or '').strip()
        if name:
            qs = ConstructionWork.objects.filter(name__iexact=name)
            if params.get('exclude_id'):
                try:
                    qs = qs.exclude(pk=int(params['exclude_id']))
                except ValueError:
                    pass
            dup = qs.values('id', 'building_name', 'status').first()
            out['code_taken'] = bool(dup)
            out['code_owner'] = dup
        building = (params.get('building_name') or '').strip()
        if building:
            last = (
                ConstructionWork.objects.filter(building_name__iexact=building)
                .select_related('leader')
                .order_by('-created_at')
                .first()
            )
            out['building_last'] = None if last is None else {
                'id': last.id,
                'name': last.name,
                'address': last.address or '',
                'contact_person': last.contact_person or '',
                'contact_phone': last.contact_phone or '',
                'system': last.system or '',
                'leader': last.leader_id,
                'leader_name': last.leader.full_name if last.leader else None,
                'created_at': last.created_at,
            }
            out['building_open_count'] = ConstructionWork.objects.filter(
                building_name__iexact=building, status__in=('pending', 'in_progress'),
            ).count()
        return Response(out)

    @action(detail=False, methods=['get'], url_path='kpi-summary')
    def kpi_summary(self, request):
        """KPI tổng hợp Hạng mục nhỏ (ConstructionWork) + attention lists cho Tổng quan."""
        from app.services.construction_overview_kpi import (
            build_construction_attention,
            sum_construction_person_days,
        )
        from app.services.construction_work_access import filter_construction_works_queryset_for_user

        qs = filter_construction_works_queryset_for_user(ConstructionWork.objects.all(), request.user)
        qs = _apply_construction_period(qs, request.query_params)

        by_status = {}
        for row in qs.values('status').annotate(count=Count('id')):
            by_status[row['status'] or 'pending'] = row['count']

        total = qs.count()
        completed = by_status.get('completed', 0)
        cancelled = by_status.get('cancelled', 0)
        denom = max(total - cancelled, 0)
        completion_rate = round((completed / denom * 100), 1) if denom else 0.0

        work_ids = list(qs.values_list('id', flat=True))
        total_person_days = 0.0
        try:
            total_person_days = sum_construction_person_days(work_ids)
        except Exception as exc:
            logger.error('[ConstructionWorkViewSet.kpi_summary] person-days failed: %s', exc)

        overdue_count = 0
        ending_soon_count = 0
        active_without_end_count = 0
        attention = {'overdue': [], 'ending_soon': [], 'no_end_date': []}
        try:
            cw_extra = build_construction_attention(qs)
            overdue_count = cw_extra['overdue_count']
            ending_soon_count = cw_extra['ending_soon_count']
            active_without_end_count = cw_extra['active_without_end_count']
            attention = cw_extra['attention']
        except Exception as exc:
            logger.error('[ConstructionWorkViewSet.kpi_summary] attention failed: %s', exc)

        return Response({
            'total': total,
            'pending': by_status.get('pending', 0),
            'in_progress': by_status.get('in_progress', 0),
            'completed': completed,
            'cancelled': cancelled,
            'converted_to_warranty': qs.filter(converted_to_warranty=True).count(),
            'by_status': by_status,
            'completion_rate': completion_rate,
            'overdue_count': overdue_count,
            'ending_soon_count': ending_soon_count,
            'active_without_end_count': active_without_end_count,
            'total_person_days': total_person_days,
            'attention': attention,
        })
    def create(self, request, *args, **kwargs):
        """Create construction work with multiple employee assignments"""
        from app.services.project_access import is_project_manager_role

        if request_updates_overtime_fields(request.data):
            assert_can_manage_overtime(request.user)
        data = dict(request.data)
        employee_ids = data.pop('employee_ids', [])
        days_payload = data.pop('days', None)
        
        if isinstance(employee_ids, str):
            try:
                import json
                employee_ids = json.loads(employee_ids)
            except Exception:
                employee_ids = [e.strip() for e in employee_ids.split(',') if e.strip()]
        elif not isinstance(employee_ids, list):
            employee_ids = [employee_ids] if employee_ids else []
        
        if not employee_ids and 'employee' in data:
            employee_ids = [data['employee']] if data['employee'] else []
        
        if 'system' in data:
            if data['system'] == '':
                data['system'] = None
        else:
            data['system'] = None
        
        data['employee_ids'] = employee_ids

        from app.services.technician_work_access import is_technician_role
        # project_manager / kỹ thuật viên: luôn gán Người phụ trách = chính mình
        if is_project_manager_role(request.user) or is_technician_role(request.user):
            data['leader'] = request.user.id
        
        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        # Người tạo = tài khoản đang đăng nhập (read-only qua API, không sửa được về sau).
        instance = serializer.save(
            created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
        )
        
        from app.services.construction_work_daily_staffing import apply_days_or_seed_from_employee_ids
        apply_days_or_seed_from_employee_ids(
            instance,
            days=days_payload if isinstance(days_payload, list) else None,
            employee_ids=employee_ids if employee_ids is not None else None,
            created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
        )
        instance.refresh_from_db()
        
        if 'system' in data:
            instance.system = data['system']
            instance.save(update_fields=['system'])
        
        headers = self.get_success_headers(serializer.data)
        return Response(
            self.get_serializer(instance).data,
            status=http_status.HTTP_201_CREATED,
            headers=headers,
        )

    def update(self, request, *args, **kwargs):
        """Update construction work with multiple employee assignments"""
        from app.services.construction_work_access import (
            ensure_can_edit_construction_work,
            ensure_can_modify_completed_construction_work,
        )
        from app.services.project_access import is_project_manager_role

        if request_updates_overtime_fields(request.data):
            assert_can_manage_overtime(request.user)
        instance = self.get_object()
        ensure_can_edit_construction_work(request.user, instance)
        ensure_can_modify_completed_construction_work(request.user, instance)
        data = dict(request.data)
        employee_ids = data.pop('employee_ids', None)
        days_payload = data.pop('days', None)
        
        if employee_ids is not None:
            if isinstance(employee_ids, str):
                try:
                    import json
                    employee_ids = json.loads(employee_ids)
                except Exception:
                    employee_ids = [e.strip() for e in employee_ids.split(',') if e.strip()]
            elif not isinstance(employee_ids, list):
                employee_ids = [employee_ids] if employee_ids else []
            data['employee_ids'] = employee_ids
        
        if 'system' in data and data['system'] == '':
            data['system'] = None

        from app.services.technician_work_access import is_technician_role
        if is_project_manager_role(request.user) or is_technician_role(request.user):
            data['leader'] = request.user.id
        
        old_status = instance.status
        serializer = self.get_serializer(instance, data=data, partial=kwargs.get('partial', False))
        serializer.is_valid(raise_exception=True)
        instance = serializer.save()

        if old_status != 'completed' and instance.status == 'completed':
            try:
                from .services.warehouse_service import advance_assets_after_construction_work_completed
                advance_assets_after_construction_work_completed(instance)
            except Exception as wh_exc:
                logger.warning('[ConstructionWork] warehouse advance skipped: %s', wh_exc)
        
        if employee_ids is not None or days_payload is not None:
            from app.services.construction_work_daily_staffing import apply_days_or_seed_from_employee_ids
            apply_days_or_seed_from_employee_ids(
                instance,
                days=days_payload if isinstance(days_payload, list) else None,
                employee_ids=employee_ids if employee_ids is not None else None,
                created_by=request.user if getattr(request.user, 'is_authenticated', False) else None,
            )
            instance.refresh_from_db()
        
        if 'system' in data:
            instance.system = data['system']
            instance.save(update_fields=['system'])
        
        return Response(self.get_serializer(instance).data)

    @action(detail=True, methods=['get', 'put'], url_path='daily-staffing')
    def daily_staffing(self, request, pk=None):
        """Lịch phân công nhân sự theo ngày cho hạng mục nhỏ."""
        from app.services.construction_work_access import (
            ensure_can_edit_construction_work,
            ensure_can_modify_completed_construction_work,
        )
        from app.services.construction_work_daily_staffing import (
            bulk_set_work_daily_staffing,
            get_work_daily_staffing,
        )

        work = self.get_object()

        if request.method == 'GET':
            date_from = request.query_params.get('from')
            date_to = request.query_params.get('to')
            parsed_from = parsed_to = None
            if date_from:
                try:
                    parsed_from = date.fromisoformat(date_from)
                except ValueError:
                    return Response(
                        {'detail': 'from must be ISO date YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            if date_to:
                try:
                    parsed_to = date.fromisoformat(date_to)
                except ValueError:
                    return Response(
                        {'detail': 'to must be ISO date YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            return Response(get_work_daily_staffing(work, date_from=parsed_from, date_to=parsed_to))

        ensure_can_edit_construction_work(request.user, work)
        ensure_can_modify_completed_construction_work(request.user, work)
        ser = DailyStaffingBulkSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        payload = bulk_set_work_daily_staffing(
            work,
            days=data.get('days') or [],
            date_from=data.get('from_date'),
            date_to=data.get('to_date'),
            replace_range=data.get('replace_range', True),
            personnel_ids=data.get('personnel_ids'),
            created_by=request.user if request.user.is_authenticated else None,
        )
        try:
            from app.services.staff_task_service import sync_source
            sync_source('construction', work.pk)
        except Exception:
            logger.exception('sync staff task after construction staffing')
        return Response(payload)

    def destroy(self, request, *args, **kwargs):
        from app.services.construction_work_access import ensure_can_delete_construction_work

        instance = self.get_object()
        ensure_can_delete_construction_work(request.user, instance)
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=['post'], url_path='convert_to_warranty')
    def convert_to_warranty(self, request, pk=None):
        """Chuyển công việc thi công đã hoàn thành sang công trình bảo hành."""
        from app.services.construction_work_access import (
            can_modify_completed_construction_work,
            ensure_can_edit_construction_work,
        )

        work = self.get_object()
        ensure_can_edit_construction_work(request.user, work)
        if not can_modify_completed_construction_work(request.user):
            return Response(
                {'detail': 'Không có quyền chuyển bảo hành sau khi hoàn thành'},
                status=http_status.HTTP_403_FORBIDDEN,
            )

        if work.status != 'completed':
            return Response(
                {'detail': 'Công việc phải ở trạng thái Hoàn thành trước khi chuyển bảo hành'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if work.converted_to_warranty:
            return Response(
                {'detail': 'Công việc thi công đã được chuyển sang bảo hành'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        warranty_months = request.data.get('warranty_months')
        if warranty_months is None:
            return Response(
                {'detail': 'warranty_months is required'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        try:
            warranty_months = int(warranty_months)
        except (TypeError, ValueError):
            return Response(
                {'detail': 'Invalid warranty_months'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if not (
            WarrantyProject.WARRANTY_MONTHS_MIN
            <= warranty_months
            <= WarrantyProject.WARRANTY_MONTHS_MAX
        ):
            return Response(
                {
                    'detail': (
                        f'warranty_months must be between '
                        f'{WarrantyProject.WARRANTY_MONTHS_MIN} and '
                        f'{WarrantyProject.WARRANTY_MONTHS_MAX}'
                    )
                },
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        start_date_raw = request.data.get('start_date')
        if start_date_raw:
            try:
                start_date = datetime.strptime(str(start_date_raw), '%Y-%m-%d').date()
            except ValueError:
                return Response(
                    {'detail': 'start_date must be YYYY-MM-DD'},
                    status=http_status.HTTP_400_BAD_REQUEST,
                )
        else:
            start_date = (work.end_date.date() if work.end_date else None) or date.today()

        end_date = start_date + relativedelta(months=warranty_months)

        code = (work.name or '').strip()
        if not code:
            return Response(
                {'detail': 'Công việc thi công thiếu mã công trình'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if WarrantyProject.objects.filter(code=code).exists():
            return Response(
                {'detail': f'Công trình bảo hành với mã {code} đã tồn tại'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        address = (request.data.get('address') or '').strip()
        if not address:
            address = (work.address or '').strip()
        if not address:
            address = (work.building_name or '').strip()

        contact_person = (request.data.get('contact_person') or '').strip()
        if not contact_person:
            contact_person = (work.contact_person or '').strip()

        contact_phone = (request.data.get('contact_phone') or '').strip()
        if not contact_phone:
            contact_phone = (work.contact_phone or '').strip()

        content = (request.data.get('content') or '').strip()
        if not content:
            content = (work.description or '').strip()

        warranty_name = (work.building_name or work.name or '').strip() or code
        system = (request.data.get('system') or work.system or '').strip() or None
        from app.services.warranty_from_construction import construction_people_by_work_id
        source_people = construction_people_by_work_id([work.id]).get(work.id) or {}

        warranty_project = WarrantyProject.objects.create(
            code=code,
            name=warranty_name,
            address=address or None,
            contact_person=contact_person or None,
            contact_phone=contact_phone or None,
            content=content or None,
            system=system,
            warranty_months=warranty_months,
            start_date=start_date,
            end_date=end_date,
            source_construction_work_id=work.id,
            leader_id=source_people.get('leader_id'),
            executor_ids=source_people.get('executor_ids') or [],
        )

        work.converted_to_warranty = True
        work.warranty_project_id = warranty_project.id
        work.save(update_fields=['converted_to_warranty', 'warranty_project_id', 'updated_at'])

        return Response({
            'message': 'Construction work converted to warranty project',
            'warranty_project_id': warranty_project.id,
            'construction_work': ConstructionWorkSerializer(work).data,
            'warranty_project': WarrantyProjectSerializer(warranty_project).data,
        })


class ConstructionWorkFileViewSet(viewsets.ModelViewSet):
    """API tài liệu đính kèm Hạng mục nhỏ."""
    queryset = ConstructionWorkFile.objects.select_related('construction_work', 'uploaded_by')
    serializer_class = ConstructionWorkFileSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('assignments_construction',)
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filterset_fields = ['construction_work']

    def get_queryset(self):
        from app.services.construction_work_access import filter_construction_works_queryset_for_user
        from app.services.project_access import is_project_manager_role

        qs = super().get_queryset()
        if is_project_manager_role(self.request.user):
            allowed_ids = filter_construction_works_queryset_for_user(
                ConstructionWork.objects.all(),
                self.request.user,
            ).values('id')
            qs = qs.filter(construction_work_id__in=allowed_ids)
        return qs

    def perform_create(self, serializer):
        from app.services.construction_work_access import ensure_can_edit_construction_work

        work = serializer.validated_data.get('construction_work')
        ensure_can_edit_construction_work(self.request.user, work)
        serializer.save(uploaded_by=self.request.user)

    def perform_update(self, serializer):
        # PATCH đổi file / chuyển sang hạng mục khác: phải sửa được cả hạng mục cũ và hạng mục mới (2026-11-28)
        from app.services.construction_work_access import ensure_can_edit_construction_work

        ensure_can_edit_construction_work(self.request.user, serializer.instance.construction_work)
        target = serializer.validated_data.get('construction_work')
        if target is not None and target.pk != serializer.instance.construction_work_id:
            ensure_can_edit_construction_work(self.request.user, target)
        serializer.save()

    def perform_destroy(self, instance):
        from app.services.construction_work_access import ensure_can_edit_construction_work

        ensure_can_edit_construction_work(self.request.user, instance.construction_work)
        return super().perform_destroy(instance)

    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        """Serve uploaded construction work file."""
        from django.http import Http404
        from django.conf import settings
        from .project_document_utils import build_document_download_response

        doc = self.get_object()
        inline = request.query_params.get('inline', '').lower() in ('1', 'true', 'yes')
        try:
            return build_document_download_response(doc, inline=inline)
        except Http404:
            file_name = getattr(doc.file, 'name', None) if doc.file else None
            logger.warning(
                'Construction work file not found: id=%s name=%r file=%r media_root=%r',
                doc.id,
                doc.name,
                file_name,
                str(settings.MEDIA_ROOT),
            )
            return Response(
                {'detail': 'Không tìm thấy file tài liệu.'},
                status=http_status.HTTP_404_NOT_FOUND,
            )


class WarrantyProjectViewSet(viewsets.ModelViewSet):
    """
    API cho Công trình bảo hành.
    """
    # Lọc ?customer= / ?customer_group= (customer_filters.py)
    customer_filter = ('warranty', None)
    filter_backends = with_customer_filter()
    queryset = WarrantyProject.objects.select_related('leader').order_by('-start_date', '-created_at')
    serializer_class = WarrantyProjectSerializer
    permission_classes = [IsAuthenticated, ModuleWritePermission]
    write_modules = ('maintenance_warranty',)
    search_fields = ['code', 'name', 'address', 'content', 'contact_person', 'contact_phone']
    filterset_fields = ['warranty_months']

    def perform_destroy(self, instance):
        warranty_id = instance.id
        source_project_id = instance.source_project_id
        source_construction_work_id = instance.source_construction_work_id
        instance.delete()
        reset_filter = Q(warranty_project_id=warranty_id)
        if source_project_id:
            reset_filter |= Q(id=source_project_id)
        Project.objects.filter(reset_filter).update(
            converted_to_warranty=False,
            warranty_project_id=None,
        )
        if source_construction_work_id or warranty_id:
            cw_filter = Q(warranty_project_id=warranty_id)
            if source_construction_work_id:
                cw_filter |= Q(id=source_construction_work_id)
            ConstructionWork.objects.filter(cw_filter).update(
                converted_to_warranty=False,
                warranty_project_id=None,
            )

    def get_queryset(self):
        queryset = super().get_queryset()

        code = self.request.query_params.get('code')
        if code:
            queryset = queryset.filter(code__icontains=code.strip())

        name = self.request.query_params.get('name')
        if name:
            queryset = queryset.filter(name__icontains=name.strip())

        date_range = self.request.query_params.getlist('date_range[]')
        if len(date_range) == 2:
            start_date, end_date = date_range
            if start_date:
                queryset = queryset.filter(start_date__gte=start_date)
            if end_date:
                queryset = queryset.filter(end_date__lte=end_date)

        status = self.request.query_params.get('status')
        if status in ('in_warranty', 'expired'):
            today = date.today()
            if status == 'in_warranty':
                queryset = queryset.filter(start_date__lte=today, end_date__gte=today)
            else:
                queryset = queryset.filter(end_date__lt=today)

        return queryset

    def _serialize_warranty_items(self, items, page):
        from app.services.warranty_from_construction import construction_people_by_work_id

        context = self.get_serializer_context()
        missing_work_ids = [
            item.source_construction_work_id
            for item in items
            if item.source_construction_work_id and (not item.leader_id or not item.executor_ids)
        ]
        context['construction_people'] = construction_people_by_work_id(missing_work_ids)
        context['construction_people_ready'] = True
        user_ids = _collect_user_ids_from_json_lists(items, 'executor_ids')
        for info in context['construction_people'].values():
            user_ids.update(info.get('executor_ids') or [])
        context['users_map'] = _users_map_for_ids(user_ids)
        serializer = self.get_serializer(items, many=True, context=context)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        items = page if page is not None else list(queryset)
        return self._serialize_warranty_items(items, page)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        response = self._serialize_warranty_items([instance], None)
        data = response.data
        if isinstance(data, list):
            return Response(data[0] if data else {})
        return response


class LoginHistoryViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Lịch sử đăng nhập — chỉ người có quyền xem nhật ký hệ thống.
    Ghi nhận đăng xuất (record-logout) chỉ cho phiên của chính mình.
    """
    queryset = LoginHistory.objects.all()
    serializer_class = LoginHistorySerializer
    permission_classes = [IsAuthenticated, CanViewSystemLog]

    def get_permissions(self):
        if self.action == 'record_logout':
            return [IsAuthenticated()]
        return super().get_permissions()
    filterset_fields = ['user', 'login_time', 'logout_time']
    search_fields = ['user__username', 'user__full_name', 'ip_address']
    
    def get_queryset(self):
        try:
            # Auto-expire sessions whose token lifetime has elapsed.
            # ACCESS_TOKEN_LIFETIME = 8h → any session older than that without logout_time
            # is definitely expired; set logout_time = login_time + token_lifetime.
            access_lifetime = settings.SIMPLE_JWT.get('ACCESS_TOKEN_LIFETIME', timedelta(hours=8))
            expiry_cutoff = timezone.now() - access_lifetime
            LoginHistory.objects.filter(
                logout_time__isnull=True,
                login_time__lt=expiry_cutoff,
            ).update(
                logout_time=ExpressionWrapper(
                    F('login_time') + access_lifetime,
                    output_field=DjangoDateTimeField(),
                ),
                session_duration=access_lifetime,
            )

            # Mọi tài khoản đăng nhập Web UI (đăng nhập ghi lịch sử cho mọi vai trò)
            queryset = LoginHistory.objects.select_related('user')
            
            # Filter by user if provided
            user_id = self.request.query_params.get('user_id')
            if user_id:
                queryset = queryset.filter(user_id=user_id)
            
            # Filter by date range
            date_from = self.request.query_params.get('date_from')
            date_to = self.request.query_params.get('date_to')
            if date_from:
                queryset = queryset.filter(login_time__gte=date_from)
            if date_to:
                queryset = queryset.filter(login_time__lte=date_to)
            
            return queryset.order_by('-login_time')
        except Exception as e:
            import logging
            logger = logging.getLogger(__name__)
            logger.error(f"Error getting login history queryset: {e}")
            return LoginHistory.objects.none()
    
    def get_serializer_class(self):
        return LoginHistorySerializer
    
    @action(detail=False, methods=['patch'], url_path='record-logout')
    def record_logout(self, request):
        """
        Record logout time for the most recent login session without logout_time.
        Luôn dùng user đang đăng nhập — bỏ qua user_id gửi lên (không đóng phiên của người khác).
        """
        user_id = request.user.id

        try:
            # Find the most recent login history without logout_time for this user
            login_history = LoginHistory.objects.filter(
                user_id=user_id,
                logout_time__isnull=True
            ).order_by('-login_time').first()
            
            if login_history:
                login_history.logout_time = timezone.now()
                login_history.save()
                serializer = self.get_serializer(login_history)
                return Response(serializer.data)
            else:
                return Response(
                    {'detail': 'No active login session found'},
                    status=http_status.HTTP_404_NOT_FOUND
                )
        except Exception as e:
            logger.exception('record_logout failed: %s', e)
            return Response(
                {'detail': 'Không ghi nhận được đăng xuất.'},
                status=http_status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class SystemLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    ViewSet for viewing system logs (read-only)
    """
    queryset = SystemLog.objects.select_related('user').all()
    serializer_class = SystemLogSerializer
    permission_classes = [IsAuthenticated, CanViewSystemLog]
    filterset_fields = ['action', 'task_type', 'user', 'created_at']
    search_fields = ['task_name', 'user_name', 'description']
    
    def get_queryset(self):
        queryset = SystemLog.objects.select_related('user').all()
        
        # Filter by action
        action = self.request.query_params.get('action')
        if action:
            queryset = queryset.filter(action=action)
        
        # Filter by task_type
        task_type = self.request.query_params.get('task_type')
        if task_type:
            queryset = queryset.filter(task_type=task_type)
        
        # Filter by task_id
        task_id = self.request.query_params.get('task_id')
        if task_id:
            queryset = queryset.filter(task_id=task_id)
        
        # Filter by user
        user_id = self.request.query_params.get('user_id')
        if user_id:
            queryset = queryset.filter(user_id=user_id)
        
        # Filter by date range
        date_from = self.request.query_params.get('date_from')
        date_to = self.request.query_params.get('date_to')
        if date_from:
            queryset = queryset.filter(created_at__gte=date_from)
        if date_to:
            queryset = queryset.filter(created_at__lte=date_to)
        
        return queryset.order_by('-created_at')


class ActivityLogViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Nhật ký hoạt động hệ thống — quyền xem Log (system_log.view).
    Hỗ trợ filter: start_date, end_date, month, year, module, action, user_id.
    Tự dọn dẹp record cũ hơn 90 ngày khi truy vấn.
    """
    permission_classes = [IsAuthenticated, CanViewSystemLog]
    pagination_class = None
    serializer_class = None  # list() tự serialize thủ công

    @property
    def queryset(self):
        return ActivityLog.objects.all()

    def get_queryset(self):
        return self._filtered_queryset()

    def _filtered_queryset(self, skip_action=False):
        """Lọc theo query params. skip_action=True bỏ qua điều kiện hành động (dùng cho số đếm thẻ)."""
        from .models import ActivityLog
        from django.db.models import Q
        from django.utils import timezone
        from datetime import timedelta

        # Quyền xem đã kiểm ở CanViewSystemLog (system_log.view)

        # Lazy cleanup — xóa record > 90 ngày khi query
        try:
            cutoff = timezone.now() - timedelta(days=ActivityLog.RETENTION_DAYS)
            ActivityLog.objects.filter(timestamp__lt=cutoff).delete()
        except Exception:
            pass

        qs = ActivityLog.objects.select_related('user').all()
        params = self.request.query_params

        # Lọc theo khoảng ngày
        start_date = params.get('start_date')
        end_date = params.get('end_date')
        if start_date:
            qs = qs.filter(timestamp__date__gte=start_date)
        if end_date:
            qs = qs.filter(timestamp__date__lte=end_date)

        # Lọc theo tháng/năm
        for key, lookup in (('month', 'timestamp__month'), ('year', 'timestamp__year')):
            value = params.get(key)
            if value:
                try:
                    qs = qs.filter(**{lookup: int(value)})
                except (TypeError, ValueError):
                    pass

        module = params.get('module')
        if module:
            qs = qs.filter(module=module)

        action = params.get('action')
        if action and not skip_action:
            qs = qs.filter(action=action)

        user_id = params.get('user_id')
        if user_id:
            try:
                qs = qs.filter(user_id=int(user_id))
            except (TypeError, ValueError):
                pass

        # Tìm kiếm theo từ khóa
        search = (params.get('search') or '').strip()
        if search:
            qs = qs.filter(
                Q(user_display__icontains=search)
                | Q(object_name__icontains=search)
                | Q(description__icontains=search)
                | Q(ip_address__icontains=search)
            )

        return qs.order_by('-timestamp')

    def _serialize_item(self, item):
        return {
            'id': item.id,
            'timestamp': item.timestamp.isoformat() if item.timestamp else None,
            'user_id': item.user_id,
            'user_display': item.user_display,
            'action': item.action,
            'action_display': item.get_action_display(),
            'module': item.module,
            'module_display': item.module_display,
            'object_id': item.object_id,
            'object_name': item.object_name,
            'description': item.description,
            'ip_address': item.ip_address,
        }

    def list(self, request, *args, **kwargs):
        from django.db.models import Count

        qs = self.get_queryset()

        # Pagination thủ công
        def _int_param(name, default, lo, hi):
            try:
                return max(lo, min(hi, int(request.query_params.get(name, default))))
            except (TypeError, ValueError):
                return default

        page = _int_param('page', 1, 1, 100000)
        page_size = _int_param('page_size', 20, 1, 200)
        total = qs.count()
        start = (page - 1) * page_size
        items = qs[start:start + page_size]

        # Số đếm theo hành động trên toàn bộ kết quả lọc (không tính điều kiện hành động)
        action_counts = {
            row['action']: row['n']
            for row in self._filtered_queryset(skip_action=True)
            .order_by()
            .values('action')
            .annotate(n=Count('id'))
        }

        return Response({
            'count': total,
            'page': page,
            'page_size': page_size,
            'action_counts': action_counts,
            'results': [self._serialize_item(item) for item in items],
        })

    @action(detail=False, methods=['get'], url_path='export')
    def export(self, request):
        """
        Xuất nhật ký ra file TXT theo điều kiện lọc hiện tại.
        Không có filter → xuất toàn bộ (trong phạm vi lưu trữ 90 ngày).
        """
        from django.http import HttpResponse
        from django.utils import timezone

        qs = self.get_queryset()
        total = qs.count()

        # Giới hạn an toàn để tránh xuất quá lớn
        MAX_EXPORT = 50000
        items = list(qs[:MAX_EXPORT])

        params = request.query_params
        filter_parts = []
        if params.get('start_date') or params.get('end_date'):
            filter_parts.append(
                f"Khoảng ngày: {params.get('start_date') or '...'} → {params.get('end_date') or '...'}"
            )
        if params.get('month') or params.get('year'):
            filter_parts.append(
                f"Tháng/Năm: {params.get('month') or '...'}/{params.get('year') or '...'}"
            )
        if params.get('module'):
            filter_parts.append(f"Module: {params.get('module')}")
        if params.get('action'):
            filter_parts.append(f"Hành động: {params.get('action')}")
        if params.get('search'):
            filter_parts.append(f"Tìm kiếm: {params.get('search')}")
        if params.get('user_id'):
            filter_parts.append(f"User ID: {params.get('user_id')}")

        now = timezone.localtime(timezone.now())
        lines = [
            '=' * 80,
            'NHẬT KÝ HOẠT ĐỘNG HỆ THỐNG (Activity Log)',
            f'Xuất lúc: {now.strftime("%d/%m/%Y %H:%M:%S")}',
            f'Điều kiện lọc: {"; ".join(filter_parts) if filter_parts else "Không (xuất toàn bộ)"}',
            f'Tổng số bản ghi: {total}' + (f' (xuất tối đa {MAX_EXPORT})' if total > MAX_EXPORT else ''),
            '=' * 80,
            '',
        ]

        for idx, item in enumerate(items, start=1):
            ts = timezone.localtime(item.timestamp).strftime('%d/%m/%Y %H:%M:%S') if item.timestamp else ''
            lines.append(f'[{idx}] {ts}')
            lines.append(f'  Người thực hiện : {item.user_display or "Hệ thống"}')
            lines.append(f'  Hành động       : {item.get_action_display()} ({item.action})')
            lines.append(f'  Module          : {item.module_display or item.module}')
            lines.append(f'  Đối tượng       : {item.object_name or "—"}')
            lines.append(f'  Mô tả           : {item.description or "—"}')
            lines.append(f'  IP              : {item.ip_address or "—"}')
            lines.append('-' * 80)

        content = '\n'.join(lines) + '\n'
        # BOM để Windows Notepad đọc UTF-8 đúng
        response = HttpResponse(
            '\ufeff' + content,
            content_type='text/plain; charset=utf-8',
        )
        filename = f'activity_log_{now.strftime("%Y%m%d_%H%M%S")}.txt'
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

