"""
URL Configuration for app
"""
import logging

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .auth_views import CustomTokenObtainPairView
from .admin_activity_views import AdminActivityFeedView
from .bell_views import BellFeedView
from .maintenance_overview_views import MaintenanceDispatchSummaryView
from .staffing_busy_views import StaffingBusyView
from .search_index_views import SearchIndexView, SearchLiveView
from .views import (
    UserViewSet, RoleViewSet, DepartmentViewSet, OrganizationViewSet, BuildingViewSet, SystemTypeViewSet,
    EquipmentViewSet, MaintenanceScheduleViewSet, MaintenanceLogViewSet,
    IncidentViewSet, RepairViewSet, ProjectViewSet, ProjectPhaseViewSet, ProjectItemViewSet,
    ProjectTaskViewSet, ProjectTaskAssignmentViewSet, ProjectAssignmentViewSet, ProjectAcceptanceViewSet,
    ProjectTaskDocumentViewSet, ProjectFileViewSet, ProjectScheduleDependencyViewSet,
    DashboardView, UserBuildingAssignmentViewSet,
    PersonnelTaskViewSet, WorkLogViewSet, MaintenanceCycleViewSet,
    MaintenancePlanViewSet, MaintenancePlanItemViewSet, MaintenanceHistoryViewSet, MaintenanceReportViewSet,
    ReportsViewSet, ConstructionWorkViewSet, ConstructionWorkFileViewSet, WarrantyProjectViewSet, LoginHistoryViewSet, SystemLogViewSet,
    ActivityLogViewSet,
)
from .backup_views import BackupViewSet
from .backup_drive_views import (
    DriveCheckView,
    DriveDownloadView,
    DriveFilesView,
    DriveSettingsView,
    DriveSyncView,
    DriveUploadView,
)
from .host_status_views import HostStatusView, JobListView, JobRunNowView, JobRunsView
from .telegram_views import (
    TelegramAlertTestView,
    TelegramCheckView,
    TelegramLogView,
    TelegramSendNowView,
    TelegramSettingsView,
)
from .resource_views import ResourceBrandViewSet, ResourceFileViewSet
from .system_config_views import SystemDeviceConfigViewSet
from .xlsx_download import XlsxDownloadFileView, XlsxDownloadTicketView
from .backup_schedule_views import BackupScheduleViewSet
from .work_schedule_settings_views import WorkScheduleSettingsView
from .work_schedule_project_views import WorkScheduleProjectEntriesView
from .work_schedule_staff_stats_views import (
    StaffAssignmentStatsView,
    StaffAssignmentStatsDetailsView,
)
from .hr_views import (
    TimesheetViewSet, LeaveRequestViewSet,
    EmployeeKPIViewSet, LeaveBalanceViewSet, OvertimeRecordViewSet,
    PublicHolidayViewSet, HROverviewView,
)
from .staff_task_views import StaffTaskViewSet
from .warehouse_views import (
    EquipmentAssetCategoryViewSet,
    EquipmentAssetViewSet,
    EquipmentMovementViewSet,
)

logger = logging.getLogger(__name__)
# Health check endpoint for Docker / watchdog
@api_view(['GET'])
@permission_classes([AllowAny])
def health_check(request):
    """
    Kiểm tra DB thực sự phản hồi — tránh báo healthy khi worker đã treo hết.
    Dùng SELECT 1 với timeout client (MYSQL_CONNECT_TIMEOUT) để fail nhanh.
    """
    from django.db import connection, close_old_connections

    close_old_connections()
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
    except Exception:
        logger.exception('health check failed')
        return Response(
            {'status': 'degraded', 'db': 'unavailable'},
            status=503,
        )
    finally:
        close_old_connections()

    return Response({'status': 'ok', 'db': 'ok'}, status=200)


@api_view(['GET'])
@permission_classes([AllowAny])
def health_deep(request):
    """
    Probe nặng hơn health/ — dùng cho watchdog phát hiện DB chậm / worker pool cạn.
    """
    import time
    from django.db import connection, close_old_connections
    from django.core.cache import cache

    started = time.monotonic()
    close_old_connections()
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
            cursor.fetchone()
        # Query thật (giống endpoint buildings) — phát hiện lock/chậm DB
        with connection.cursor() as cursor:
            cursor.execute(
                'SELECT COUNT(*) FROM buildings WHERE building_type = %s',
                ['building'],
            )
            cursor.fetchone()
    except Exception:
        logger.exception('deep health check failed')
        return Response(
            {'status': 'degraded', 'db': 'unavailable'},
            status=503,
        )
    finally:
        close_old_connections()

    redis_ok = True
    try:
        cache.set('mo:health_probe', '1', 5)
        redis_ok = cache.get('mo:health_probe') == '1'
    except Exception:
        redis_ok = False

    elapsed_ms = int((time.monotonic() - started) * 1000)
    if elapsed_ms > 15000:
        return Response(
            {'status': 'slow', 'elapsed_ms': elapsed_ms, 'redis_ok': redis_ok},
            status=503,
        )

    return Response(
        {'status': 'ok', 'elapsed_ms': elapsed_ms, 'redis_ok': redis_ok},
        status=200,
    )


@api_view(['GET'])
@permission_classes([AllowAny])
def health_pm_schema(request):
    """Kiểm tra schema module Quản lý dự án — dùng khi dashboard/wbs-tree 500."""
    from app.services.project_schema import (
        clear_project_schema_cache,
        missing_project_pm_schema_parts,
        project_pm_schema_ready,
    )

    clear_project_schema_cache()
    missing = missing_project_pm_schema_parts()
    ready = project_pm_schema_ready()
    status_code = 200 if ready else 503
    return Response(
        {
            'status': 'ok' if ready else 'degraded',
            'pm_schema_ready': ready,
            'missing': missing,
            'fix': (
                'docker compose exec backend python manage.py migrate --noinput '
                '&& docker compose restart backend'
            ) if missing else None,
        },
        status=status_code,
    )

router = DefaultRouter()
router.register(r'roles', RoleViewSet, basename='role')
router.register(r'departments', DepartmentViewSet, basename='department')
router.register(r'users', UserViewSet, basename='user')
router.register(r'organizations', OrganizationViewSet, basename='organization')
router.register(r'buildings', BuildingViewSet, basename='building')
router.register(r'system-types', SystemTypeViewSet, basename='system-type')
router.register(r'equipment', EquipmentViewSet, basename='equipment')
router.register(r'maintenance/schedules', MaintenanceScheduleViewSet, basename='maintenance-schedule')
router.register(r'maintenance/logs', MaintenanceLogViewSet, basename='maintenance-log')
router.register(r'incidents', IncidentViewSet, basename='incident')
router.register(r'repairs', RepairViewSet, basename='repair')
# Register project sub-resources BEFORE projects to avoid URL conflicts
router.register(r'project-phases', ProjectPhaseViewSet, basename='project-phase')
router.register(r'project-items', ProjectItemViewSet, basename='project-item')
router.register(r'project-tasks', ProjectTaskViewSet, basename='project-task')
router.register(r'project-task-assignments', ProjectTaskAssignmentViewSet, basename='project-task-assignment')
router.register(r'project-assignments', ProjectAssignmentViewSet, basename='project-assignment')
router.register(r'project-task-documents', ProjectTaskDocumentViewSet, basename='project-task-document')
router.register(r'project-files', ProjectFileViewSet, basename='project-file')
router.register(r'project-schedule-dependencies', ProjectScheduleDependencyViewSet, basename='project-schedule-dependency')
router.register(r'project-acceptances', ProjectAcceptanceViewSet, basename='project-acceptance')
router.register(r'projects', ProjectViewSet, basename='project')
router.register(r'personnel/assignments', UserBuildingAssignmentViewSet, basename='personnel-assignment')
router.register(r'personnel/tasks', PersonnelTaskViewSet, basename='personnel-task')
router.register(r'personnel/work-logs', WorkLogViewSet, basename='work-log')
router.register(r'maintenance/cycles', MaintenanceCycleViewSet, basename='maintenance-cycle')
router.register(r'maintenance/plans', MaintenancePlanViewSet, basename='maintenance-plan')
router.register(r'maintenance/plan-items', MaintenancePlanItemViewSet, basename='maintenance-plan-item')
router.register(r'maintenance/history', MaintenanceHistoryViewSet, basename='maintenance-history')
router.register(r'maintenance/reports', MaintenanceReportViewSet, basename='maintenance-report')
router.register(r'reports', ReportsViewSet, basename='reports')
router.register(r'construction-works', ConstructionWorkViewSet, basename='construction-work')
router.register(r'construction-work-files', ConstructionWorkFileViewSet, basename='construction-work-file')
router.register(r'resource-files', ResourceFileViewSet, basename='resource-file')
router.register(r'resource-brands', ResourceBrandViewSet, basename='resource-brand')
router.register(r'system-device-configs', SystemDeviceConfigViewSet, basename='system-device-config')
router.register(r'warranty-projects', WarrantyProjectViewSet, basename='warranty-project')
router.register(r'backups', BackupViewSet, basename='backup')
router.register(r'backup-schedules', BackupScheduleViewSet, basename='backup-schedule')
router.register(r'login-history', LoginHistoryViewSet, basename='login-history')
router.register(r'system-logs', SystemLogViewSet, basename='system-log')
router.register(r'activity-logs', ActivityLogViewSet, basename='activity-log')

# ── HR Module – Quản lý Nhân sự ──────────────────────────────────────────────
router.register(r'hr/timesheets',     TimesheetViewSet,      basename='hr-timesheet')
router.register(r'hr/leave-requests', LeaveRequestViewSet,   basename='hr-leave-request')
router.register(r'hr/kpis',          EmployeeKPIViewSet,     basename='hr-kpi')
router.register(r'hr/leave-balances', LeaveBalanceViewSet,   basename='hr-leave-balance')
router.register(r'hr/overtime',       OvertimeRecordViewSet, basename='hr-overtime')
router.register(r'hr/holidays',       PublicHolidayViewSet,  basename='hr-holiday')

# ── Quản lý vật tư (kho) ─────────────────────────────────────────────────────
router.register(r'equipment-asset-categories', EquipmentAssetCategoryViewSet, basename='equipment-asset-category')
router.register(r'equipment-assets', EquipmentAssetViewSet, basename='equipment-asset')
router.register(r'equipment-movements', EquipmentMovementViewSet, basename='equipment-movement')
router.register(r'staff-tasks', StaffTaskViewSet, basename='staff-task')

urlpatterns = [
    path('health/pm-schema/', health_pm_schema, name='health_pm_schema'),
    path('health/deep/', health_deep, name='health_deep'),
    path('health/', health_check, name='health_check'),
    path('auth/login/', CustomTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('admin-activity-feed/', AdminActivityFeedView.as_view(), name='admin-activity-feed'),
    path('bell-feed/', BellFeedView.as_view(), name='bell-feed'),
    path('search-index/', SearchIndexView.as_view(), name='search-index'),
    path('search/', SearchLiveView.as_view(), name='search-live'),
    path('dashboard/home/', DashboardView.as_view({'get': 'home'}), name='dashboard-home'),
    path(
        'dashboard/schedule-today/',
        DashboardView.as_view({'get': 'schedule_today'}),
        name='dashboard-schedule-today',
    ),
    path('dashboard/', DashboardView.as_view({'get': 'list'}), name='dashboard'),
    path('maintenance-overview/dispatch/', MaintenanceDispatchSummaryView.as_view(), name='maintenance-dispatch-summary'),
    path('staffing-busy/', StaffingBusyView.as_view(), name='staffing-busy'),
    path('users/me/', UserViewSet.as_view({'get': 'me'}), name='user-me'),
    path('work-schedule/settings/', WorkScheduleSettingsView.as_view(), name='work-schedule-settings'),
    path('work-schedule/project-entries/', WorkScheduleProjectEntriesView.as_view(), name='work-schedule-project-entries'),
    path(
        'work-schedule/staff-assignment-stats/',
        StaffAssignmentStatsView.as_view(),
        name='work-schedule-staff-assignment-stats',
    ),
    path(
        'work-schedule/staff-assignment-stats/details/',
        StaffAssignmentStatsDetailsView.as_view(),
        name='work-schedule-staff-assignment-stats-details',
    ),
    path('hr/overview/', HROverviewView.as_view(), name='hr-overview'),
    path('system/host/', HostStatusView.as_view(), name='system-host'),
    path('backup-drive/', DriveSettingsView.as_view(), name='backup-drive'),
    path('backup-drive/check/', DriveCheckView.as_view(), name='backup-drive-check'),
    path('backup-drive/sync/', DriveSyncView.as_view(), name='backup-drive-sync'),
    path('backup-drive/upload/<int:backup_id>/', DriveUploadView.as_view(), name='backup-drive-upload'),
    path('backup-drive/files/', DriveFilesView.as_view(), name='backup-drive-files'),
    path(
        'backup-drive/files/<str:file_id>/download/',
        DriveDownloadView.as_view(),
        name='backup-drive-download',
    ),
    path('system/jobs/', JobListView.as_view(), name='system-jobs'),
    path('system/jobs/<str:job>/runs/', JobRunsView.as_view(), name='system-job-runs'),
    path('system/jobs/<str:job>/run/', JobRunNowView.as_view(), name='system-job-run'),
    path('system/telegram/', TelegramSettingsView.as_view(), name='system-telegram'),
    path('system/telegram/check/', TelegramCheckView.as_view(), name='system-telegram-check'),
    path('system/telegram/send-now/', TelegramSendNowView.as_view(), name='system-telegram-send-now'),
    path('system/telegram/logs/', TelegramLogView.as_view(), name='system-telegram-logs'),
    path('system/telegram/alert-test/', TelegramAlertTestView.as_view(), name='system-telegram-alert-test'),
    path('downloads/xlsx-ticket/', XlsxDownloadTicketView.as_view(), name='xlsx-download-ticket'),
    path('downloads/xlsx-file/<str:ticket>/', XlsxDownloadFileView.as_view(), name='xlsx-download-file'),
    path('', include(router.urls)),
]
