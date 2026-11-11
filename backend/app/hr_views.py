"""
HR Views – ViewSets cho module Quản lý Nhân sự.

Endpoints:
  POST   /api/hr/users/{id}/terminate/           → Xác nhận nghỉ việc
  GET    /api/hr/timesheets/                      → Bảng chấm công (filter year/month)
  GET    /api/hr/timesheets/year-to-date/         → Ngày đi làm / nghỉ phép từ đầu năm đến hôm nay
  POST   /api/hr/timesheets/init_month/           → Khởi tạo bảng công đầu tháng
  PATCH  /api/hr/timesheets/{id}/                 → Sửa 1 ô chấm công
  POST   /api/hr/timesheets/bulk_update/          → Cập nhật nhiều ô một lúc
  GET    /api/hr/holidays/?year=&month=           → Danh sách ngày nghỉ lễ
  POST   /api/hr/holidays/                        → Tạo ngày nghỉ lễ
  DELETE /api/hr/holidays/{id}/                   → Xóa ngày nghỉ lễ
  GET    /api/hr/leave-requests/                  → Danh sách đơn nghỉ phép
  POST   /api/hr/leave-requests/                  → Tạo đơn nghỉ phép
  POST   /api/hr/leave-requests/{id}/approve/     → Duyệt đơn
  POST   /api/hr/leave-requests/{id}/reject/      → Từ chối đơn
  GET    /api/hr/kpis/                            → Danh sách KPI
  POST   /api/hr/kpis/recalculate/               → Tính lại KPI cả tháng
  GET    /api/hr/leave-balances/                  → Số dư phép
  GET    /api/hr/overtime/                        → Danh sách OT
  PATCH  /api/hr/overtime/{id}/                   → Sửa OT từng NV (khóa chống sync ghi đè)
  POST   /api/hr/overtime/{id}/unlock/            → Bỏ khóa chỉnh tay + đồng bộ lại
  POST   /api/hr/overtime/sync/                   → Đồng bộ OT từ Lịch công tác
  GET    /api/hr/overview/                        → Tổng quan Nhân sự (day/month)
"""
import logging
from datetime import date

from django.db import transaction
from django.utils import timezone
from rest_framework import mixins, viewsets, status as http_status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    User, Timesheet, LeaveRequest, EmployeeKPI, LeaveBalance, OvertimeRecord, PublicHoliday,
)
from .serializers import (
    UserSerializer,
    TimesheetSerializer, TimesheetMatrixSerializer, LeaveRequestSerializer,
    EmployeeKPISerializer, LeaveBalanceSerializer, OvertimeRecordSerializer,
    PublicHolidaySerializer,
)

logger = logging.getLogger(__name__)


# ─── Permission helpers ───────────────────────────────────────────────────────

def _user_has_module_action(user, module, action='view'):
    """Kiểm tra ma trận quyền (Role) — mọi vai trò, kể cả manager."""
    from .permissions import user_has_module_action
    return user_has_module_action(user, module, action)


def _can_access_hr_attendance(user, *, write=False):
    """
    Quyền tab Chấm công / Ngoài giờ OT.
    - đọc: hr_attendance.view
    - ghi (sửa ô / init / bulk): hr_attendance.edit hoặc create
    Sync OT chỉ cần view (tab tự sync khi mở).
    """
    if write:
        return (
            _user_has_module_action(user, 'hr_attendance', 'edit')
            or _user_has_module_action(user, 'hr_attendance', 'create')
        )
    return _user_has_module_action(user, 'hr_attendance', 'view')


def _can_access_ot_board(user, *, write=False):
    """Trang Nhân sự → Bảng OT (module ot_board, tách khỏi Chấm công 2026-11-07).
    Quyền Chấm công cũ vẫn dùng được (vai trò lưu trước đó không mất quyền).
    - đọc / đồng bộ từ Lịch công tác: ot_board.view hoặc hr_attendance.view
    - chỉnh tay / bỏ khóa: ot_board.edit hoặc hr_attendance edit / create"""
    if write:
        return _user_has_module_action(user, 'ot_board', 'edit') or _can_access_hr_attendance(user, write=True)
    return _user_has_module_action(user, 'ot_board', 'view') or _can_access_hr_attendance(user, write=False)


def _month_locked_error(day):
    from .services import ot_lock

    return ot_lock.error_for(day) if ot_lock.is_day_locked(day) else ''


class IsOtBoardAccess(IsAuthenticated):
    """Bảng OT: GET + đồng bộ (trang tự đồng bộ khi mở) = Xem; sửa dòng / bỏ khóa = Sửa."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        write = request.method not in ('GET', 'HEAD', 'OPTIONS') and getattr(view, 'action', '') != 'sync'
        return _can_access_ot_board(request.user, write=write)


class IsEmployeeYearAttendance(IsAuthenticated):
    """Đọc thống kê năm trên tab Nhân viên: hr_employees.view hoặc hr_attendance.view."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        user = request.user
        return (
            _can_access_hr_attendance(user, write=False)
            or _user_has_module_action(user, 'hr_employees', 'view')
        )


class IsHRAttendanceAccess(IsAuthenticated):
    """Cho phép admin/manager và role có quyền hr_attendance (vd. HR)."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        write = request.method not in ('GET', 'HEAD', 'OPTIONS')
        return _can_access_hr_attendance(request.user, write=write)


# ─── 1. TERMINATE ACTION trên UserViewSet ────────────────────────────────────

class HRUserMixin:
    """
    Mixin thêm action terminate vào UserViewSet.
    Import và áp dụng vào UserViewSet hiện có trong views.py.
    """

    @action(detail=True, methods=['post'], url_path='terminate', permission_classes=[IsAuthenticated])
    def terminate(self, request, pk=None):
        """
        POST /api/users/{id}/terminate/
        Body: { "termination_date": "YYYY-MM-DD", "reason": "..." }

        - Đặt is_terminated=True, termination_date, termination_reason
        - Đặt status='inactive' → khóa đăng nhập
        """
        if not _can_access_hr_attendance(request.user, write=True) and not _user_has_module_action(request.user, 'hr_employees', 'edit'):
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
            t_date = date.fromisoformat(termination_date_str)
        except ValueError:
            return Response({'detail': 'Ngày không hợp lệ. Định dạng: YYYY-MM-DD.'}, status=http_status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            user.is_terminated = True
            user.termination_date = t_date
            user.termination_reason = reason
            user.status = 'inactive'
            user.save(update_fields=['is_terminated', 'termination_date', 'termination_reason', 'status', 'updated_at'])

            # Tháng nghỉ: xóa ô từ ngày nghỉ; tháng sau: xóa hết
            from django.db.models import Q as _Q
            Timesheet.objects.filter(
                employee=user, year=t_date.year, month=t_date.month, day__gte=t_date.day,
            ).delete()
            Timesheet.objects.filter(employee=user).filter(
                _Q(year__gt=t_date.year) | _Q(year=t_date.year, month__gt=t_date.month)
            ).delete()

            from app.services.terminate_assignment_cutover import apply_termination_assignment_cutover
            cutover = apply_termination_assignment_cutover(user, t_date)
            logger.info('[HR] User #%s assignment cutover: %s', user.pk, cutover)

        logger.info('[HR] User #%s terminated by admin #%s on %s', user.pk, request.user.pk, t_date)
        return Response(UserSerializer(user).data, status=http_status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='reinstate', permission_classes=[IsAuthenticated])
    def reinstate(self, request, pk=None):
        """
        POST /api/users/{id}/reinstate/
        Khôi phục nhân viên đã nghỉ việc (trường hợp nhập sai).
        """
        if not _can_access_hr_attendance(request.user, write=True) and not _user_has_module_action(request.user, 'hr_employees', 'edit'):
            return Response({'detail': 'Không có quyền thực hiện.'}, status=http_status.HTTP_403_FORBIDDEN)

        user = self.get_object()
        if user.role != 'technician' and getattr(request.user, 'role', None) != 'admin':
            return Response({'detail': 'Chỉ quản trị viên được thao tác trên tài khoản đăng nhập.'}, status=http_status.HTTP_403_FORBIDDEN)
        if not user.is_terminated:
            return Response({'detail': 'Nhân viên này chưa nghỉ việc.'}, status=http_status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            user.is_terminated = False
            user.termination_date = None
            user.termination_reason = None
            user.status = 'active'
            user.save(update_fields=['is_terminated', 'termination_date', 'termination_reason', 'status', 'updated_at'])

        return Response(UserSerializer(user).data, status=http_status.HTTP_200_OK)


# ─── 2. TIMESHEET VIEWSET ────────────────────────────────────────────────────

class TimesheetViewSet(viewsets.ModelViewSet):
    """
    Bảng chấm công.
    GET ?year=2026&month=7             → toàn bộ tháng (tất cả nhân viên)
    GET ?year=2026&month=7&employee=5  → 1 nhân viên

    Quyền: admin/manager hoặc role có hr_attendance (vd. HR).
    """
    serializer_class = TimesheetSerializer
    permission_classes = [IsHRAttendanceAccess]
    pagination_class = None   # Matrix cần toàn bộ records trong tháng
    filter_backends = []      # Tự filter thủ công trong get_queryset()

    MATRIX_ONLY_FIELDS = ('id', 'employee_id', 'day', 'status', 'source')

    def get_serializer_class(self):
        if self.action == 'list':
            return TimesheetMatrixSerializer
        return TimesheetSerializer

    def get_queryset(self):
        year = self.request.query_params.get('year')
        month = self.request.query_params.get('month')
        employee_id = self.request.query_params.get('employee')
        department = self.request.query_params.get('department')

        # List matrix: query hẹp, không join user (FE đã có /users/)
        if self.action == 'list':
            qs = Timesheet.objects.only(*self.MATRIX_ONLY_FIELDS)
        else:
            qs = Timesheet.objects.select_related('employee', 'created_by')

        if year:
            qs = qs.filter(year=int(year))
        if month:
            qs = qs.filter(month=int(month))
        if employee_id:
            qs = qs.filter(employee_id=int(employee_id))
        if department:
            qs = qs.filter(employee__department=department)

        # Giới hạn payload list theo cùng phạm vi NV với UI / init_month
        if self.action == 'list' and year and month and not employee_id:
            from .services.hr_services import TimesheetInitService
            eligible_ids, _ = TimesheetInitService.get_eligible_employee_state(int(year), int(month))
            if eligible_ids:
                qs = qs.filter(employee_id__in=eligible_ids)
            else:
                qs = qs.none()

        if self.action == 'list':
            return qs.order_by('employee_id', 'day')
        return qs.order_by('employee__full_name', 'day')

    def perform_create(self, serializer):
        serializer.save(
            source=Timesheet.Source.MANUAL,
            created_by=self.request.user,
        )

    def perform_update(self, serializer):
        serializer.save(
            source=Timesheet.Source.MANUAL,
            created_by=self.request.user,
        )

    @action(detail=False, methods=['post'], url_path='init_month')
    def init_month(self, request):
        """
        POST /api/hr/timesheets/init_month/
        Body: { "year": 2026, "month": 7 }
        Khởi tạo bảng công cho tháng. Chỉ tạo các ô chưa tồn tại.
        Trả thêm timesheets (matrix gọn) để FE không cần GET lại.
        """
        if not _can_access_hr_attendance(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        year = request.data.get('year')
        month = request.data.get('month')
        if not year or not month:
            return Response({'detail': 'Cần cung cấp year và month.'}, status=http_status.HTTP_400_BAD_REQUEST)

        year_i, month_i = int(year), int(month)
        from .services.hr_services import TimesheetInitService
        result = TimesheetInitService.init_month(year_i, month_i)
        eligible_ids = result.pop('employee_ids', [])

        matrix_qs = (
            Timesheet.objects
            .filter(year=year_i, month=month_i, employee_id__in=eligible_ids or [])
            .only(*self.MATRIX_ONLY_FIELDS)
            .order_by('employee_id', 'day')
        )
        result['timesheets'] = TimesheetMatrixSerializer(matrix_qs, many=True).data
        return Response(result, status=http_status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='bulk_update')
    def bulk_update(self, request):
        """
        POST /api/hr/timesheets/bulk_update/
        Body: { "updates": [{"id": 1, "status": "LEAVE", "note": "..."}, ...] }
        Cập nhật nhiều ô một lần (cho UX click nhanh trên bảng).
        """
        if not _can_access_hr_attendance(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        updates = request.data.get('updates', [])
        if not isinstance(updates, list) or not updates:
            return Response({'detail': 'Không có dữ liệu cập nhật.'}, status=http_status.HTTP_400_BAD_REQUEST)

        valid_statuses = set(Timesheet.AttendanceStatus.values)
        updated_ids = []
        errors = []

        with transaction.atomic():
            for item in updates:
                if not isinstance(item, dict):
                    continue
                ts_id = item.get('id')
                new_status = item.get('status')
                if new_status not in valid_statuses:
                    errors.append({'id': ts_id, 'error': 'Trạng thái chấm công không hợp lệ'})
                    continue
                ts = Timesheet.objects.select_related('employee').filter(pk=ts_id).first()
                if ts is None:
                    errors.append({'id': ts_id, 'error': 'Không tìm thấy'})
                    continue
                # Cùng luật với sửa từng ô (TimesheetSerializer.validate): không chấm ngày lễ / sau nghỉ việc
                serializer = TimesheetSerializer(ts, data={'status': new_status}, partial=True)
                if not serializer.is_valid():
                    first = next(iter(serializer.errors.values()), ['Không hợp lệ'])
                    errors.append({'id': ts_id, 'error': str(first[0]) if isinstance(first, list) else str(first)})
                    continue
                ts.status = new_status
                ts.note = item.get('note', ts.note) or ''
                ts.source = Timesheet.Source.MANUAL
                ts.created_by = request.user
                ts.save(update_fields=['status', 'note', 'source', 'created_by_id', 'updated_at'])
                updated_ids.append(ts_id)

        return Response({'updated': updated_ids, 'errors': errors}, status=http_status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='summary')
    def summary(self, request):
        """
        GET /api/hr/timesheets/summary/?year=&month=
        Số liệu đầu trang Chấm công cho một tháng (cùng phạm vi NV với bảng công).
        """
        import calendar
        from decimal import Decimal
        from django.db.models import Count, Q, Sum
        from django.db.models.functions import Lower
        from .services.hr_services import TimesheetInitService

        today = timezone.localdate()
        try:
            year = int(request.query_params.get('year') or today.year)
            month = int(request.query_params.get('month') or today.month)
        except (TypeError, ValueError):
            return Response({'detail': 'Tháng hoặc năm không hợp lệ'}, status=http_status.HTTP_400_BAD_REQUEST)
        if not (1 <= month <= 12 and 2000 <= year <= 2100):
            return Response({'detail': 'Tháng hoặc năm không hợp lệ'}, status=http_status.HTTP_400_BAD_REQUEST)

        month_start = date(year, month, 1)
        month_end = date(year, month, calendar.monthrange(year, month)[1])
        holidays = set(
            PublicHoliday.objects.filter(date__gte=month_start, date__lte=month_end).values_list('date', flat=True)
        )
        standard_days = sum(
            1 for d in range(1, month_end.day + 1)
            if date(year, month, d).weekday() != 6 and date(year, month, d) not in holidays
        )

        employee_ids, _ = TimesheetInitService.get_eligible_employee_state(year, month)
        cells = Timesheet.objects.filter(year=year, month=month, employee_id__in=employee_ids)
        agg = cells.aggregate(
            total=Count('id'),
            full=Count('id', filter=Q(status=Timesheet.AttendanceStatus.FULL)),
            half=Count('id', filter=Q(status__in=[
                Timesheet.AttendanceStatus.MORNING, Timesheet.AttendanceStatus.AFTERNOON,
            ])),
            leave=Count('id', filter=Q(status=Timesheet.AttendanceStatus.LEAVE)),
            absent=Count('id', filter=Q(status=Timesheet.AttendanceStatus.ABSENT)),
            comp_full=Count('id', filter=Q(status=Timesheet.AttendanceStatus.COMP)),
            comp_half=Count('id', filter=Q(status__in=list(Timesheet.COMP_HALF))),
        )
        initialized_employees = cells.values('employee_id').distinct().count()

        leaves = LeaveRequest.objects.filter(start_date__lte=month_end, end_date__gte=month_start)
        ot = (
            OvertimeRecord.objects
            .filter(work_date__gte=month_start, work_date__lte=month_end)
            .annotate(_dept_cf=Lower('employee__department'))
            .filter(_dept_cf='kỹ thuật')
            .aggregate(hours=Sum('ot_hours'), records=Count('id'), people=Count('employee_id', distinct=True))
        )
        terminated = User.objects.filter(
            is_terminated=True, termination_date__gte=month_start, termination_date__lte=month_end,
        ).exclude(employee_code__isnull=True).exclude(employee_code='').count()

        half = agg['half'] or 0
        return Response({
            'year': year,
            'month': month,
            'employees': len(employee_ids),
            'standard_days': standard_days,
            'holidays': len(holidays),
            'initialized': bool(agg['total']),
            'initialized_employees': initialized_employees,
            # Công đi làm (BS / BC = nửa buổi đi làm); Tổng công của bảng = công đi làm + công bù OT
            'work_days': (agg['full'] or 0) + half * 0.5 + (agg['comp_half'] or 0) * 0.5,
            'leave_days': (agg['leave'] or 0) + half * 0.5,
            'comp_off_days': (agg['comp_full'] or 0) + (agg['comp_half'] or 0) * 0.5,
            'absent_days': agg['absent'] or 0,
            'pending_leaves': leaves.filter(status=LeaveRequest.Status.PENDING).count(),
            'approved_leaves': leaves.filter(status=LeaveRequest.Status.APPROVED).count(),
            'ot_hours': float(ot['hours'] or Decimal('0')),
            'ot_records': ot['records'] or 0,
            'ot_people': ot['people'] or 0,
            'terminated': terminated,
        }, status=http_status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='comp-days')
    def comp_days(self, request):
        """GET hr/timesheets/comp-days/?year=&month= — nghỉ bù từ giờ OT:
        available = {id: {ngày: phút}} phút OT dùng được cho ô nghỉ bù ngày đó (= OT ngày thường đã duyệt của ngày làm
        việc liền trước), needs = {ngày: {COMP, COMP_MORNING, COMP_AFTERNOON}} phút OT cần cho từng ô (giờ của ca ÷
        hệ số ngày thường)."""
        from .services.overtime_board import comp_available, comp_needs

        try:
            year, month = int(request.query_params.get('year')), int(request.query_params.get('month'))
        except (TypeError, ValueError):
            return Response({'detail': 'Tháng không hợp lệ'}, status=http_status.HTTP_400_BAD_REQUEST)
        return Response({
            'available': {str(k): {str(d): m for d, m in v.items()} for k, v in comp_available(year, month).items()},
            'needs': {str(k): v for k, v in comp_needs(year, month).items()},
        })

    @action(
        detail=False,
        methods=['get'],
        url_path='year-to-date',
        permission_classes=[IsEmployeeYearAttendance],
    )
    def year_to_date(self, request):
        """
        GET /api/hr/timesheets/year-to-date/
        Số ngày đi làm và nghỉ phép từ 01/01 năm nay đến hôm nay, theo nhân viên.
        """
        from .services.hr_services import summarize_year_to_date_attendance
        return Response(summarize_year_to_date_attendance(), status=http_status.HTTP_200_OK)


# ─── 2b. PUBLIC HOLIDAY VIEWSET ───────────────────────────────────────────────

class PublicHolidayViewSet(viewsets.ModelViewSet):
    """
    Ngày nghỉ lễ / nghỉ bù.
    GET  ?year=2026&month=7  → danh sách ngày lễ trong tháng
    POST { "date": "2026-09-02", "name": "Quốc khánh" }
    DELETE /api/hr/holidays/{id}/

    Quyền: admin/manager hoặc role có hr_attendance.
    """
    serializer_class = PublicHolidaySerializer
    permission_classes = [IsHRAttendanceAccess]
    pagination_class = None
    filter_backends = []
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = PublicHoliday.objects.select_related('created_by')
        year = self.request.query_params.get('year')
        month = self.request.query_params.get('month')
        if year:
            qs = qs.filter(date__year=int(year))
        if month:
            qs = qs.filter(date__month=int(month))
        return qs.order_by('date')

    def perform_create(self, serializer):
        holiday = serializer.save(created_by=self.request.user)
        # Xóa ô chấm công đã khởi tạo cho ngày này → hiển thị trống/mờ như CN
        deleted, _ = Timesheet.objects.filter(
            year=holiday.date.year,
            month=holiday.date.month,
            day=holiday.date.day,
        ).delete()
        if deleted:
            logger.info(
                '[Holiday] Cleared %d timesheet cells for %s',
                deleted, holiday.date.isoformat(),
            )

    def perform_update(self, serializer):
        old_date = self.get_object().date
        holiday = serializer.save()
        if old_date != holiday.date:
            Timesheet.objects.filter(
                year=holiday.date.year,
                month=holiday.date.month,
                day=holiday.date.day,
            ).delete()
            _restore_workday_cells(old_date)

    def perform_destroy(self, instance):
        day = instance.date
        instance.delete()
        _restore_workday_cells(day)

    @action(detail=False, methods=['post'], url_path='copy-year')
    def copy_year(self, request):
        """Sao chép ngày lễ của một năm sang năm khác (cùng ngày / tháng); ngày lễ âm lịch sửa lại sau."""
        try:
            from_year = int(request.data.get('from_year'))
            to_year = int(request.data.get('to_year'))
        except (TypeError, ValueError):
            return Response({'detail': 'Năm không hợp lệ.'}, status=http_status.HTTP_400_BAD_REQUEST)
        if from_year == to_year:
            return Response({'detail': 'Chọn hai năm khác nhau.'}, status=http_status.HTTP_400_BAD_REQUEST)
        created = []
        for holiday in PublicHoliday.objects.filter(date__year=from_year).order_by('date'):
            try:
                day = holiday.date.replace(year=to_year)
            except ValueError:
                continue
            if PublicHoliday.objects.filter(date=day).exists():
                continue
            row = PublicHoliday.objects.create(date=day, name=holiday.name, note=holiday.note, created_by=request.user)
            Timesheet.objects.filter(year=day.year, month=day.month, day=day.day).delete()
            created.append(row.date.isoformat())
        return Response({'created': created, 'count': len(created)})


def _restore_workday_cells(day):
    """
    Bỏ ngày lễ → ngày đó lại là ngày công: tạo ô N cho NV thuộc bảng công,
    chỉ khi tháng đã khởi tạo (tháng chưa khởi tạo thì "Khởi tạo tháng" sẽ tạo đủ).
    """
    if day.weekday() == 6:
        return
    from .services.hr_services import TimesheetInitService

    employee_ids, termination_day = TimesheetInitService.get_eligible_employee_state(day.year, day.month)
    if not employee_ids:
        return
    initialized = set(
        Timesheet.objects.filter(year=day.year, month=day.month, employee_id__in=employee_ids)
        .values_list('employee_id', flat=True).distinct()
    )
    existing = set(
        Timesheet.objects.filter(year=day.year, month=day.month, day=day.day)
        .values_list('employee_id', flat=True)
    )
    cells = [
        Timesheet(
            employee_id=emp_id, year=day.year, month=day.month, day=day.day,
            status=Timesheet.AttendanceStatus.FULL, source=Timesheet.Source.AUTO,
        )
        for emp_id in initialized - existing
        if termination_day.get(emp_id) is None or day.day < termination_day[emp_id]
    ]
    if cells:
        Timesheet.objects.bulk_create(cells, ignore_conflicts=True)
        logger.info('[Holiday] Restored %d timesheet cells for %s', len(cells), day.isoformat())


# ─── 3. LEAVE REQUEST VIEWSET ─────────────────────────────────────────────────

class LeaveRequestViewSet(viewsets.ModelViewSet):
    """
    Đơn nghỉ phép.
    GET ?year=2026&month=7&status=APPROVED

    Quyền: admin/manager hoặc role có hr_attendance.
    """
    serializer_class = LeaveRequestSerializer
    permission_classes = [IsHRAttendanceAccess]
    pagination_class = None
    filter_backends = []

    def get_queryset(self):
        qs = LeaveRequest.objects.select_related('employee', 'approved_by')
        year = self.request.query_params.get('year')
        month = self.request.query_params.get('month')
        employee_id = self.request.query_params.get('employee')
        req_status = self.request.query_params.get('status')
        department = self.request.query_params.get('department')

        # Kỳ = đơn có ngày nghỉ giao với tháng/năm (đơn 30/6–2/7 hiện ở cả tháng 6 và 7)
        try:
            year_i = int(year) if year else None
            month_i = int(month) if month else None
        except (TypeError, ValueError):
            year_i = month_i = None
        if year_i and month_i and 1 <= month_i <= 12:
            import calendar
            period_start = date(year_i, month_i, 1)
            period_end = date(year_i, month_i, calendar.monthrange(year_i, month_i)[1])
            qs = qs.filter(start_date__lte=period_end, end_date__gte=period_start)
        elif year_i:
            qs = qs.filter(start_date__lte=date(year_i, 12, 31), end_date__gte=date(year_i, 1, 1))
        if employee_id:
            qs = qs.filter(employee_id=int(employee_id))
        if req_status:
            qs = qs.filter(status=req_status)
        else:
            # Mặc định ẩn đơn đã hủy (đồng bộ từ bảng công / hủy tay)
            qs = qs.exclude(status=LeaveRequest.Status.CANCELLED)
        if department:
            qs = qs.filter(employee__department=department)
        return qs.order_by('-created_at')

    def perform_update(self, serializer):
        """
        Sửa đơn nghỉ phép.
        Đơn tạo từ bảng công (TIMESHEET_SYNC) → chuyển MANUAL để đồng bộ ngược Timesheet.
        """
        leave = self.get_object()
        if leave.status in (LeaveRequest.Status.REJECTED, LeaveRequest.Status.CANCELLED):
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'detail': 'Không thể sửa đơn đã từ chối hoặc đã hủy.'})

        extra = {}
        if leave.source == LeaveRequest.Source.TIMESHEET_SYNC:
            extra['source'] = LeaveRequest.Source.MANUAL
        serializer.save(**extra)

    @action(detail=True, methods=['post'], url_path='approve')
    def approve(self, request, pk=None):
        """
        POST /api/hr/leave-requests/{id}/approve/
        Duyệt đơn nghỉ phép → signal tự động cập nhật Timesheet.
        """
        if not _can_access_hr_attendance(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        leave = self.get_object()
        if leave.status != 'PENDING':
            return Response({'detail': f'Đơn đang ở trạng thái "{leave.get_status_display()}", không thể duyệt.'}, status=http_status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            leave.status = LeaveRequest.Status.APPROVED
            leave.approved_by = request.user
            leave.approved_at = timezone.now()
            leave.save(update_fields=['status', 'approved_by', 'approved_at', 'updated_at'])

        return Response(LeaveRequestSerializer(leave).data, status=http_status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='reject')
    def reject(self, request, pk=None):
        """POST /api/hr/leave-requests/{id}/reject/ + Body: {"reason": "..."}"""
        if not _can_access_hr_attendance(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        leave = self.get_object()
        if leave.status not in ('PENDING', 'APPROVED'):
            return Response({'detail': 'Không thể từ chối đơn này.'}, status=http_status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            leave.status = LeaveRequest.Status.REJECTED
            leave.rejected_reason = request.data.get('reason', '')
            leave.approved_by = request.user
            leave.approved_at = timezone.now()
            leave.save(update_fields=['status', 'rejected_reason', 'approved_by', 'approved_at', 'updated_at'])

        return Response(LeaveRequestSerializer(leave).data, status=http_status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='cancel')
    def cancel(self, request, pk=None):
        """POST /api/hr/leave-requests/{id}/cancel/"""
        leave = self.get_object()
        if leave.status == 'CANCELLED':
            return Response({'detail': 'Đơn đã bị hủy trước đó.'}, status=http_status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            leave.status = LeaveRequest.Status.CANCELLED
            leave.save(update_fields=['status', 'updated_at'])

        return Response(LeaveRequestSerializer(leave).data, status=http_status.HTTP_200_OK)


# ─── 4. KPI VIEWSET ──────────────────────────────────────────────────────────

class EmployeeKPIViewSet(viewsets.ReadOnlyModelViewSet):
    """
    KPI nhân viên — chỉ xem, không sửa trực tiếp.
    Trigger tính lại qua action recalculate.
    GET ?year=2026&month=7
    GET ?year=2026&month=7&employee=5
    """
    serializer_class = EmployeeKPISerializer
    permission_classes = [IsHRAttendanceAccess]
    pagination_class = None
    filter_backends = []

    def get_queryset(self):
        qs = EmployeeKPI.objects.select_related('employee')
        year = self.request.query_params.get('year')
        month = self.request.query_params.get('month')
        employee_id = self.request.query_params.get('employee')
        department = self.request.query_params.get('department')

        if year:
            qs = qs.filter(year=int(year))
        if month:
            qs = qs.filter(month=int(month))
        if employee_id:
            qs = qs.filter(employee_id=int(employee_id))
        if department:
            qs = qs.filter(employee__department=department)
        return qs.order_by('-performance_score')

    @action(detail=False, methods=['post'], url_path='recalculate')
    def recalculate(self, request):
        """
        POST /api/hr/kpis/recalculate/
        Body: { "year": 2026, "month": 7 }   (hoặc để trống → tháng hiện tại)
        Tính lại toàn bộ KPI cho tháng.
        """
        if not _can_access_hr_attendance(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        today = date.today()
        year = int(request.data.get('year', today.year))
        month = int(request.data.get('month', today.month))

        from .services.hr_services import KPIScoringService, OTSyncService
        # Sync OT trước để dữ liệu mới nhất
        ot_result = OTSyncService.sync_all(year, month)
        kpi_results = KPIScoringService.calculate_all(year, month)

        return Response({
            'year': year,
            'month': month,
            'ot_synced': ot_result,
            'kpi_count': len(kpi_results),
            'results': kpi_results[:10],  # Preview 10 dòng đầu
        }, status=http_status.HTTP_200_OK)


# ─── 5. LEAVE BALANCE VIEWSET ────────────────────────────────────────────────

class LeaveBalanceViewSet(viewsets.ModelViewSet):
    """
    Số dư ngày phép theo năm.
    GET ?year=2026
    """
    serializer_class = LeaveBalanceSerializer
    permission_classes = [IsHRAttendanceAccess]

    def get_queryset(self):
        qs = LeaveBalance.objects.select_related('employee')
        year = self.request.query_params.get('year', date.today().year)
        employee_id = self.request.query_params.get('employee')
        department = self.request.query_params.get('department')

        qs = qs.filter(year=int(year))
        if employee_id:
            qs = qs.filter(employee_id=int(employee_id))
        if department:
            qs = qs.filter(employee__department=department)
        return qs.order_by('employee__full_name', 'leave_category')

    @action(detail=False, methods=['post'], url_path='init_year')
    def init_year(self, request):
        """
        POST /api/hr/leave-balances/init_year/
        Body: { "year": 2026, "total_days": 12 }
        Tạo số dư phép năm cho tất cả nhân viên active nếu chưa có.
        """
        if not _can_access_hr_attendance(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        today = date.today()
        year = int(request.data.get('year', today.year))
        total_days = float(request.data.get('total_days', 12))

        from app.constants import UserRole
        employees = User.objects.filter(
            status='active', is_terminated=False, role=UserRole.TECHNICIAN,
        )
        created = 0
        for emp in employees:
            _, was_created = LeaveBalance.objects.get_or_create(
                employee=emp,
                year=year,
                leave_category=LeaveBalance.LeaveCategory.ANNUAL,
                defaults={'total_days': total_days},
            )
            if was_created:
                created += 1

        return Response({'year': year, 'created': created}, status=http_status.HTTP_200_OK)


# ─── 6. OVERTIME RECORD VIEWSET ──────────────────────────────────────────────

SESSION_RECORD_LOCKED = 'Dòng này lấy từ phiên OT (giờ vào / ra có ảnh). Chỉnh giờ ở «Duyệt giờ OT».'


def _from_overtime_session(record):
    from .services.overtime_sessions import RECORD_MARK
    return (record.note or '').startswith(RECORD_MARK)


class OvertimeRecordViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """
    Danh sách OT — sync từ Lịch công tác; cho phép PATCH chỉnh tay từng NV.
    GET ?year=2026&month=7
    GET ?employee=5&year=2026
    PATCH /api/hr/overtime/{id}/  body: ot_start_time, ot_end_time, break_minutes, note
    POST  /api/hr/overtime/{id}/unlock/  → bỏ khóa + sync lại tháng

    Quyền: admin/manager hoặc role có hr_attendance (vd. HR).
    """
    serializer_class = OvertimeRecordSerializer
    permission_classes = [IsOtBoardAccess]
    pagination_class = None
    filter_backends = []
    http_method_names = ['get', 'patch', 'post', 'head', 'options']

    def get_queryset(self):
        from django.db.models.functions import Lower

        qs = OvertimeRecord.objects.select_related('employee')
        year = self.request.query_params.get('year')
        month = self.request.query_params.get('month')
        employee_id = self.request.query_params.get('employee')
        source_type = self.request.query_params.get('source_type')
        department = self.request.query_params.get('department')

        if year:
            qs = qs.filter(work_date__year=int(year))
        if month:
            qs = qs.filter(work_date__month=int(month))
        if employee_id:
            qs = qs.filter(employee_id=int(employee_id))
        if source_type:
            qs = qs.filter(source_type=source_type)

        # Tab OT: chỉ nhân viên phòng ban Kỹ thuật — Đội ngoài không gắn OT
        qs = qs.annotate(_dept_cf=Lower('employee__department')).filter(_dept_cf='kỹ thuật')
        if department and str(department).strip().casefold() != 'kỹ thuật':
            # Bộ lọc phòng ban khác → không trả dữ liệu (OT chỉ dành cho Kỹ thuật)
            qs = qs.none()
        return qs.order_by('-work_date', 'employee__full_name')

    def partial_update(self, request, *args, **kwargs):
        if not _can_access_ot_board(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)
        locked = _month_locked_error(self.get_object().work_date)
        if locked:
            return Response({'detail': locked}, status=http_status.HTTP_400_BAD_REQUEST)
        if _from_overtime_session(self.get_object()):
            return Response({'detail': SESSION_RECORD_LOCKED}, status=http_status.HTTP_400_BAD_REQUEST)
        return super().partial_update(request, *args, **kwargs)

    @action(detail=True, methods=['post'], url_path='unlock')
    def unlock(self, request, pk=None):
        """
        Bỏ khóa chỉnh tay và đồng bộ lại tháng của bản ghi để lấy dữ liệu từ Lịch công tác.
        """
        if not _can_access_ot_board(request.user, write=True):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        record = self.get_object()
        if _from_overtime_session(record):
            return Response({'detail': SESSION_RECORD_LOCKED}, status=http_status.HTTP_400_BAD_REQUEST)
        locked = _month_locked_error(record.work_date)
        if locked:
            return Response({'detail': locked}, status=http_status.HTTP_400_BAD_REQUEST)
        record_id = record.id
        year, month = record.work_date.year, record.work_date.month
        if record.manual_override:
            record.manual_override = False
            record.save(update_fields=['manual_override', 'updated_at'])

        from .services.hr_services import OTSyncService
        result = OTSyncService.sync_all(year, month)
        # Trả bản ghi sau sync (có thể đã đổi giờ theo nguồn hoặc bị xóa nếu nguồn hết OT)
        updated = OvertimeRecord.objects.filter(pk=record_id).first()
        return Response({
            'record': OvertimeRecordSerializer(updated).data if updated else None,
            'sync': result,
        }, status=http_status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='month-lock')
    def month_lock(self, request):
        """POST hr/overtime/month-lock/ {year, month, action: lock|unlock, note} — chốt / mở chốt tháng OT
        (services/ot_lock.py: người duyệt OT chốt, chỉ admin mở chốt kèm lý do)."""
        from .services import ot_lock
        from .services.staff_task_service import StaffTaskError

        try:
            year, month = int(request.data.get('year')), int(request.data.get('month'))
        except (TypeError, ValueError):
            return Response({'detail': 'Tháng không hợp lệ.'}, status=http_status.HTTP_400_BAD_REQUEST)
        try:
            if request.data.get('action') == 'unlock':
                result = ot_lock.unlock(request.user, year, month, request.data.get('note') or '')
            else:
                result = ot_lock.lock(request.user, year, month, request.data.get('note') or '')
        except StaffTaskError as exc:
            return Response({'detail': exc.message}, status=http_status.HTTP_400_BAD_REQUEST)
        return Response(result)

    @action(detail=False, methods=['get'], url_path='board')
    def board(self, request):
        """GET /api/hr/overtime/board/?year=&month= — Bảng OT gom theo nhân viên (services/overtime_board.py)."""
        today = timezone.localdate()
        try:
            year = int(request.query_params.get('year') or today.year)
            month = int(request.query_params.get('month') or today.month)
        except (TypeError, ValueError):
            return Response({'detail': 'Tháng không hợp lệ.'}, status=http_status.HTTP_400_BAD_REQUEST)
        if not 1 <= month <= 12:
            return Response({'detail': 'Tháng không hợp lệ.'}, status=http_status.HTTP_400_BAD_REQUEST)
        from .services.overtime_board import build_board
        return Response(build_board(year, month))

    @action(detail=False, methods=['post'], url_path='sync')
    def sync(self, request):
        """
        POST /api/hr/overtime/sync/
        Body: { "year": 2026, "month": 7 }   (optional)
        Quét Lịch công tác → cập nhật bảng OT.
        """
        # Tự đồng bộ khi mở trang Bảng OT — chỉ cần quyền xem
        if not _can_access_ot_board(request.user, write=False):
            return Response({'detail': 'Không có quyền.'}, status=http_status.HTTP_403_FORBIDDEN)

        year = request.data.get('year')
        month = request.data.get('month')
        if year:
            year = int(year)
        if month:
            month = int(month)

        from .services.hr_services import OTSyncService
        result = OTSyncService.sync_all(year, month)
        return Response(result, status=http_status.HTTP_200_OK)


# ─── HR Overview ─────────────────────────────────────────────────────────────

class IsHROverviewAccess(IsAuthenticated):
    """Quyền hr_overview.view, hoặc xem được một trang HR nguồn."""

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        user = request.user
        if _user_has_module_action(user, 'hr_overview', 'view'):
            return True
        # Cho phép nếu đã có quyền xem một trong các trang HR nguồn
        return (
            _user_has_module_action(user, 'hr_employees', 'view')
            or _user_has_module_action(user, 'hr_attendance', 'view')
            or _user_has_module_action(user, 'hr_schedule', 'view')
        )


class HROverviewView(APIView):
    """
    GET /api/hr/overview/?mode=day&date=YYYY-MM-DD
    GET /api/hr/overview/?mode=month&year=2026&month=7
    """
    permission_classes = [IsHROverviewAccess]

    def get(self, request):
        from .services.hr_overview_service import HROverviewService

        mode = (request.query_params.get('mode') or 'day').strip().lower()
        if mode not in ('day', 'month'):
            return Response(
                {'detail': 'mode must be day or month'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )

        if mode == 'day':
            raw_date = request.query_params.get('date')
            target = None
            if raw_date:
                try:
                    target = date.fromisoformat(str(raw_date)[:10])
                except ValueError:
                    return Response(
                        {'detail': 'date must be ISO YYYY-MM-DD'},
                        status=http_status.HTTP_400_BAD_REQUEST,
                    )
            data = HROverviewService.build_day(target, detailed=True)
            return Response(data)

        today = timezone.localdate()
        try:
            year = int(request.query_params.get('year') or today.year)
            month = int(request.query_params.get('month') or today.month)
        except (TypeError, ValueError):
            return Response(
                {'detail': 'year and month must be integers'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        if month < 1 or month > 12 or not (2000 <= year <= 2100):
            return Response(
                {'detail': 'Tháng hoặc năm không hợp lệ'},
                status=http_status.HTTP_400_BAD_REQUEST,
            )
        data = HROverviewService.build_month(year, month)
        return Response(data)
