"""
URL Configuration for app
"""
import logging

from .construction_overview_views import ConstructionOverviewView
from .incidents_repairs_overview_views import IncidentsRepairsOverviewView
from .work_report_views import WorkReportBotTestView, WorkReportBotView, WorkReportView
from .travel_allowance_views import (
    TravelAmountView, TravelBotView, TravelLabelsView, TravelOverrideView, TravelRatesView, TravelSendView, TravelSheetView,
    TravelSiteDetailView, TravelSitesView,
)
from .maintenance_overview_views import (
    EquipmentCoverageView,
    MaintenanceBuildingDetailView,
    MaintenanceBuildingsHealthView,
    MaintenanceOverviewView,
    MaintenanceReportsCoverageView,
    MaintenanceDispatchSummaryView,
    MaintenanceRoundStatesView,
)
from .staffing_busy_views import StaffingBusyView, LeadSuggestionView
from .customer_views import CustomerGroupViewSet, CustomerOptionsView, CustomerViewSet, SiteOptionsView, SiteView
from .announcement_views import (
    AnnouncementTemplateViewSet,
    AnnouncementViewSet,
    AnnouncementCurrentPosterView,
    AnnouncementCurrentView,
    PublicAnnouncementPosterView,
    PublicSignedMediaView,
    PublicAnnouncementView,
)
from .invite_event_views import (
    InviteEventViewSet,
    InviteGuestViewSet,
    InviteTemplateViewSet,
    PublicInviteAlbumView,
    PublicInviteBackgroundView,
    PublicInviteRsvpView,
    PublicInviteView,
)
from .work_completion_views import (
    WorkCompletionFinalizeView,
    WorkCompletionInfoView,
    WorkCompletionPreviewView,
    WorkCompletionStatsView,
)
from .quick_search_views import BuildingActivityView, QuickSearchView
from .greeting_views import (
    GreetingCardDetailView,
    GreetingCardImageView,
    GreetingCardsView,
    GreetingHistoryView,
    GreetingOverrideView,
    GreetingPreviewView,
    GreetingSendNowView,
    GreetingSettingsView,
    GreetingPersonDatesView,
    GreetingTestView,
    GreetingUpcomingView,
)
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .auth_views import CustomTokenObtainPairView, FirstSetupView, ForgotPasswordView, LogoutView, SessionRefreshView
from .bell_views import BellFeedView
from .push_views import (
    PushConfigView, PushSubscriptionView, PushTestView, SystemPushDeviceView, SystemPushSettingsView,
)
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
    MediaBackupSyncView,
    MediaBackupView,
    DriveOAuthFinishView,
    DriveOAuthStartView,
    DriveSettingsView,
    DriveSyncView,
    DriveUploadView,
)
from .host_status_views import HostStatusView, JobListView, JobRunNowView, JobRunsView
from .zalo_views import (
    ZaloChatsView,
    ZaloCheckView,
    ZaloLogView,
    ZaloPollView,
    ZaloSettingsView,
    ZaloTestSendView,
    ZaloWebhookAdminView,
    ZaloWebhookView,
)
from .telegram_views import (
    TelegramAlertTestView,
    TelegramCheckView,
    TelegramCleanupView,
    TelegramReminderView,
    TelegramHealthView,
    TelegramLogView,
    TelegramSendNowView,
    TelegramSettingsView,
    TelegramWatchersView,
    TelegramWatcherTestView,
    TelegramWebhookAdminView,
    TelegramWebhookView,
)
from .resource_views import ResourceBrandViewSet, ResourceFileViewSet
from .system_config_views import SystemDeviceConfigViewSet
from .xlsx_download import XlsxDownloadFileView, XlsxDownloadTicketView
from .pdf_convert_views import (
    PdfConvertDownloadView,
    PdfConvertOptionsView,
    PdfConvertStartView,
    PdfConvertStatusView,
    PdfConvertUploadView,
    PdfConvertView,
)
from .system_settings_views import GeminiCheckView, SystemSettingsView
from .avatar_views import AvatarLookupView, MyAvatarView, PublicAvatarView
from .company_views import PublicCompanyLogoView, PublicCompanyView, SystemCompanyLogoView, SystemCompanyView
from .login_theme_views import (
    PublicLoginThemeImageView, PublicLoginThemeView, SystemLoginThemeCreateView, SystemLoginThemeDetailView,
    SystemLoginThemeImageView, SystemLoginThemeView,
)
from .assistant_views import (
    AssistantAskView,
    AssistantConversationView,
    AssistantJobCancelView,
    AssistantJobView,
    AssistantLogView,
    AssistantResultView,
    AssistantStatusView,
)
from .backup_schedule_views import BackupScheduleViewSet
from .work_schedule_settings_views import WorkScheduleSettingsView
from .work_schedule_project_views import WorkScheduleProjectEntriesView
from .work_schedule_staff_stats_views import (
    KpiStaffGroupsView,
    StaffAssignmentStatsView,
    StaffAssignmentStatsDetailsView,
)
from .work_schedule_board_views import WorkScheduleBoardView, WorkScheduleDayEditView
from .round_waiver_views import RoundWaiverDetailView, RoundWaiverListView, RoundWaiverReviewView
from .work_plan_views import (
    WorkPlanDaysView, WorkPlanDelayView, WorkPlanExtendView, WorkPlanHolidaysView, WorkPlanInfoView,
)
from .hr_views import (
    TimesheetViewSet, LeaveRequestViewSet,
    EmployeeKPIViewSet, LeaveBalanceViewSet, OvertimeRecordViewSet,
    PublicHolidayViewSet, HROverviewView,
)
from .staff_task_views import StaffTaskViewSet
from .overtime_views import OvertimeReviewViewSet
from .ot_settings_views import OvertimePayRateSaveView, OvertimePolicySaveView, OvertimeSettingsPageView
from .ot_plan_views import OvertimePlanTemplateView, OvertimePlanView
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
router.register(r'invite-events', InviteEventViewSet, basename='invite-event')
router.register(r'announcements', AnnouncementViewSet, basename='announcement')
router.register(r'announcement-templates', AnnouncementTemplateViewSet, basename='announcement-template')
router.register(r'invite-guests', InviteGuestViewSet, basename='invite-guest')
router.register(r'invite-templates', InviteTemplateViewSet, basename='invite-template')
router.register(r'departments', DepartmentViewSet, basename='department')
router.register(r'users', UserViewSet, basename='user')
router.register(r'organizations', OrganizationViewSet, basename='organization')
router.register(r'buildings', BuildingViewSet, basename='building')
# Khách hàng (2026-11-28): customer-groups đăng ký trước để không bị route customers/<pk> nuốt
router.register(r'customer-groups', CustomerGroupViewSet, basename='customer-group')
router.register(r'customers', CustomerViewSet, basename='customer')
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
router.register(r'hr/overtime-review', OvertimeReviewViewSet, basename='hr-overtime-review')
router.register(r'hr/holidays',       PublicHolidayViewSet,  basename='hr-holiday')

# ── Quản lý công cụ - dụng cụ (kho) ─────────────────────────────────────────────────────
router.register(r'equipment-asset-categories', EquipmentAssetCategoryViewSet, basename='equipment-asset-category')
router.register(r'equipment-assets', EquipmentAssetViewSet, basename='equipment-asset')
router.register(r'equipment-movements', EquipmentMovementViewSet, basename='equipment-movement')
router.register(r'staff-tasks', StaffTaskViewSet, basename='staff-task')

urlpatterns = [
    path('health/pm-schema/', health_pm_schema, name='health_pm_schema'),
    path('health/deep/', health_deep, name='health_deep'),
    path('health/', health_check, name='health_check'),
    path('auth/login/', CustomTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('auth/refresh/', SessionRefreshView.as_view(), name='token_refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth-logout'),
    path('auth/forgot-password/', ForgotPasswordView.as_view(), name='auth-forgot-password'),
    path('auth/setup/', FirstSetupView.as_view(), name='auth-first-setup'),
    path('bell-feed/', BellFeedView.as_view(), name='bell-feed'),
    path('push/config/', PushConfigView.as_view(), name='push-config'),
    path('push/subscription/', PushSubscriptionView.as_view(), name='push-subscription'),
    path('push/test/', PushTestView.as_view(), name='push-test'),
    path('system/push/', SystemPushSettingsView.as_view(), name='system-push'),
    path('system/push/devices/<int:device_id>/', SystemPushDeviceView.as_view(), name='system-push-device'),
    path('dashboard/home/', DashboardView.as_view({'get': 'home'}), name='dashboard-home'),
    path('dashboard/overview/', DashboardView.as_view({'get': 'overview'}), name='dashboard-overview'),
    path(
        'dashboard/schedule-today/',
        DashboardView.as_view({'get': 'schedule_today'}),
        name='dashboard-schedule-today',
    ),
    path('dashboard/', DashboardView.as_view({'get': 'list'}), name='dashboard'),
    path('users/me/', UserViewSet.as_view({'get': 'me'}), name='user-me'),
    path('work-schedule/settings/', WorkScheduleSettingsView.as_view(), name='work-schedule-settings'),
    path('work-schedule/project-entries/', WorkScheduleProjectEntriesView.as_view(), name='work-schedule-project-entries'),
    path('work-schedule/board/', WorkScheduleBoardView.as_view(), name='work-schedule-board'),
    path('work-schedule/board/day-edit/', WorkScheduleDayEditView.as_view(), name='work-schedule-day-edit'),
    path(
        'work-schedule/staff-assignment-stats/',
        StaffAssignmentStatsView.as_view(),
        name='work-schedule-staff-assignment-stats',
    ),
    path(
        'work-schedule/staff-assignment-stats/groups/',
        KpiStaffGroupsView.as_view(),
        name='work-schedule-staff-assignment-stats-groups',
    ),
    path(
        'work-schedule/staff-assignment-stats/details/',
        StaffAssignmentStatsDetailsView.as_view(),
        name='work-schedule-staff-assignment-stats-details',
    ),
    path('maintenance-round-waivers/', RoundWaiverListView.as_view(), name='round-waivers'),
    path('maintenance-round-waivers/<int:pk>/', RoundWaiverDetailView.as_view(), name='round-waiver-detail'),
    path('maintenance-round-waivers/<int:pk>/review/', RoundWaiverReviewView.as_view(), name='round-waiver-review'),
    path('work-plan/info/', WorkPlanInfoView.as_view(), name='work-plan-info'),
    path('work-plan/holidays/', WorkPlanHolidaysView.as_view(), name='work-plan-holidays'),
    path('work-plan/days/', WorkPlanDaysView.as_view(), name='work-plan-days'),
    path('work-plan/<str:kind>/<int:source_id>/extend/', WorkPlanExtendView.as_view(), name='work-plan-extend'),
    path('work-plan/<str:kind>/<int:source_id>/delay/', WorkPlanDelayView.as_view(), name='work-plan-delay'),
    path('hr/overview/', HROverviewView.as_view(), name='hr-overview'),
    path('construction-overview/', ConstructionOverviewView.as_view(), name='construction-overview'),
    path('tools/pdf-convert/', PdfConvertView.as_view(), name='pdf-convert'),
    path('tools/pdf-convert/options/', PdfConvertOptionsView.as_view(), name='pdf-convert-options'),
    path('tools/pdf-convert/upload/', PdfConvertUploadView.as_view(), name='pdf-convert-upload'),
    path('tools/pdf-convert/<str:job_id>/', PdfConvertStatusView.as_view(), name='pdf-convert-status'),
    path('tools/pdf-convert/<str:job_id>/download/', PdfConvertDownloadView.as_view(), name='pdf-convert-download'),
    path('tools/pdf-convert/<str:job_id>/start/', PdfConvertStartView.as_view(), name='pdf-convert-start'),
    path('maintenance-overview/', MaintenanceOverviewView.as_view(), name='maintenance-overview'),
    path('maintenance-overview/buildings/', MaintenanceBuildingsHealthView.as_view(), name='maintenance-buildings-health'),
    path('maintenance-overview/buildings/<int:building_id>/', MaintenanceBuildingDetailView.as_view(), name='maintenance-building-detail'),
    path('maintenance-overview/states/', MaintenanceRoundStatesView.as_view(), name='maintenance-round-states'),
    path('maintenance-overview/dispatch/', MaintenanceDispatchSummaryView.as_view(), name='maintenance-dispatch-summary'),
    path('incidents-repairs-overview/', IncidentsRepairsOverviewView.as_view(), name='incidents-repairs-overview'),
    path('work-report/', WorkReportView.as_view(), name='work-report'),
    path('work-report/bot/', WorkReportBotView.as_view(), name='work-report-bot'),
    path('work-report/bot/test/', WorkReportBotTestView.as_view(), name='work-report-bot-test'),
    # Công tác phí (2026-12-11)
    path('travel-allowance/sheet/', TravelSheetView.as_view(), name='travel-allowance-sheet'),
    path('travel-allowance/sites/', TravelSitesView.as_view(), name='travel-allowance-sites'),
    path('travel-allowance/sites/<int:pk>/', TravelSiteDetailView.as_view(), name='travel-allowance-site'),
    path('travel-allowance/overrides/', TravelOverrideView.as_view(), name='travel-allowance-overrides'),
    path('travel-allowance/rates/', TravelRatesView.as_view(), name='travel-allowance-rates'),
    path('travel-allowance/bot/', TravelBotView.as_view(), name='travel-allowance-bot'),
    path('travel-allowance/send/', TravelSendView.as_view(), name='travel-allowance-send'),
    path('travel-allowance/amounts/', TravelAmountView.as_view(), name='travel-allowance-amounts'),
    path('travel-allowance/labels/', TravelLabelsView.as_view(), name='travel-allowance-labels'),
    path('maintenance-overview/reports-coverage/', MaintenanceReportsCoverageView.as_view(), name='maintenance-reports-coverage'),
    path('maintenance-overview/equipment-coverage/', EquipmentCoverageView.as_view(), name='maintenance-equipment-coverage'),
    path('staffing-busy/', StaffingBusyView.as_view(), name='staffing-busy'),
    path('lead-suggestions/', LeadSuggestionView.as_view(), name='lead-suggestions'),
    path('work-completion/info/', WorkCompletionInfoView.as_view(), name='work-completion-info'),
    path('work-completion/stats/', WorkCompletionStatsView.as_view(), name='work-completion-stats'),
    path(
        'work-completion/<str:kind>/<int:pk>/finalize/',
        WorkCompletionFinalizeView.as_view(), name='work-completion-finalize',
    ),
    path('work-completion/<str:kind>/<int:pk>/', WorkCompletionPreviewView.as_view(), name='work-completion-preview'),
    path('quick-search/', QuickSearchView.as_view(), name='quick-search'),
    path('buildings/<int:building_id>/activity/', BuildingActivityView.as_view(), name='building-activity'),
    path('system/host/', HostStatusView.as_view(), name='system-host'),
    path('backup-drive/', DriveSettingsView.as_view(), name='backup-drive'),
    path('backup-drive/check/', DriveCheckView.as_view(), name='backup-drive-check'),
    path('backup-drive/oauth/start/', DriveOAuthStartView.as_view(), name='backup-drive-oauth-start'),
    path('backup-drive/oauth/finish/', DriveOAuthFinishView.as_view(), name='backup-drive-oauth-finish'),
    path('backup-drive/sync/', DriveSyncView.as_view(), name='backup-drive-sync'),
    path('backup-drive/upload/<int:backup_id>/', DriveUploadView.as_view(), name='backup-drive-upload'),
    path('backup-drive/files/', DriveFilesView.as_view(), name='backup-drive-files'),
    path('backup-drive/media/', MediaBackupView.as_view(), name='backup-drive-media'),
    path('backup-drive/media/sync/', MediaBackupSyncView.as_view(), name='backup-drive-media-sync'),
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
    path('system/telegram/webhook/', TelegramWebhookAdminView.as_view(), name='system-telegram-webhook'),
    path('hr/ot-settings/', OvertimeSettingsPageView.as_view(), name='hr-ot-settings'),
    path('ot-plan/', OvertimePlanView.as_view(), name='ot-plan'),
    path('ot-plan/template/', OvertimePlanTemplateView.as_view(), name='ot-plan-template'),
    path('hr/ot-settings/policy/', OvertimePolicySaveView.as_view(), name='hr-ot-settings-policy'),
    path('hr/ot-settings/pay/', OvertimePayRateSaveView.as_view(), name='hr-ot-settings-pay'),
    path('system/telegram/health/', TelegramHealthView.as_view(), name='system-telegram-health'),
    path('system/telegram/cleanup/', TelegramCleanupView.as_view(), name='system-telegram-cleanup'),
    path('system/telegram/reminders/', TelegramReminderView.as_view(), name='system-telegram-reminders'),
    path('system/telegram/watchers/', TelegramWatchersView.as_view(), name='system-telegram-watchers'),
    path('system/telegram/watchers/test/', TelegramWatcherTestView.as_view(), name='system-telegram-watchers-test'),
    path('telegram/webhook/', TelegramWebhookView.as_view(), name='telegram-webhook'),
    path('system/zalo/', ZaloSettingsView.as_view(), name='system-zalo'),
    path('system/zalo/check/', ZaloCheckView.as_view(), name='system-zalo-check'),
    path('system/zalo/webhook/', ZaloWebhookAdminView.as_view(), name='system-zalo-webhook'),
    path('system/zalo/chats/', ZaloChatsView.as_view(), name='system-zalo-chats'),
    path('system/zalo/poll/', ZaloPollView.as_view(), name='system-zalo-poll'),
    path('system/zalo/test-send/', ZaloTestSendView.as_view(), name='system-zalo-test-send'),
    path('system/zalo/logs/', ZaloLogView.as_view(), name='system-zalo-logs'),
    path('zalo/webhook/', ZaloWebhookView.as_view(), name='zalo-webhook'),
    path('system/settings/', SystemSettingsView.as_view(), name='system-settings'),
    path('system/settings/gemini-check/', GeminiCheckView.as_view(), name='system-settings-gemini-check'),
    path('system/company/', SystemCompanyView.as_view(), name='system-company'),
    path('system/company/logo/', SystemCompanyLogoView.as_view(), name='system-company-logo'),
    path('users/me/avatar/', MyAvatarView.as_view(), name='my-avatar'),
    path('avatars/', AvatarLookupView.as_view(), name='avatar-lookup'),
    path('public/avatar/<int:user_id>/<str:version>/', PublicAvatarView.as_view(), name='public-avatar'),
    path('public/company/', PublicCompanyView.as_view(), name='public-company'),
    path('public/company/logo/', PublicCompanyLogoView.as_view(), name='public-company-logo'),
    path('public/login-theme/', PublicLoginThemeView.as_view(), name='public-login-theme'),
    # Dải thông báo trang Hôm nay (đường dẫn riêng — không đụng route chi tiết announcements/<id>/)
    path('customer-options/', CustomerOptionsView.as_view(), name='customer-options'),
    # Công trình của khách hàng (services/customer_sites.py)
    path('site-options/', SiteOptionsView.as_view(), name='site-options'),
    path('sites/', SiteView.as_view(), name='site-create'),
    path('sites/<int:pk>/', SiteView.as_view(), name='site-detail'),
    path('sites/<int:pk>/<str:op>/', SiteView.as_view(), name='site-op'),
    path('announcements-current/', AnnouncementCurrentView.as_view(), name='announcements-current'),
    path('announcements-current/<int:pk>/poster/', AnnouncementCurrentPosterView.as_view(),
         name='announcements-current-poster'),
    # Thông báo công khai (cùng tiền tố public/invite/ để tên miền thiệp chuyển vào; đặt trước đường dẫn thiệp)
    # Thiệp chúc mừng (tab trong trang Sự kiện) — greeting_views.py
    path('greetings/settings/', GreetingSettingsView.as_view(), name='greeting-settings'),
    path('greetings/upcoming/', GreetingUpcomingView.as_view(), name='greeting-upcoming'),
    path('greetings/history/', GreetingHistoryView.as_view(), name='greeting-history'),
    path('greetings/override/', GreetingOverrideView.as_view(), name='greeting-override'),
    path('greetings/cards/', GreetingCardsView.as_view(), name='greeting-cards'),
    path('greetings/cards/<int:pk>/', GreetingCardDetailView.as_view(), name='greeting-card'),
    path('greetings/cards/<int:pk>/send-now/', GreetingSendNowView.as_view(), name='greeting-card-send'),
    path('greetings/cards/<int:pk>/image/', GreetingCardImageView.as_view(), name='greeting-card-image'),
    path('greetings/preview/', GreetingPreviewView.as_view(), name='greeting-preview'),
    path('greetings/test/', GreetingTestView.as_view(), name='greeting-test'),
    path('greetings/person-dates/', GreetingPersonDatesView.as_view(), name='greeting-person-dates'),
    # Ảnh có chữ ký, có hạn (bot Zalo tải ảnh poster bản nhân viên) — services/signed_media.py
    path('public/invite/sm/<str:token>.jpg', PublicSignedMediaView.as_view(), name='public-signed-media'),
    path('public/invite/tb/<str:code>/', PublicAnnouncementView.as_view(), name='public-announcement'),
    path('public/invite/tb/<str:code>/poster.jpg', PublicAnnouncementPosterView.as_view(),
         name='public-announcement-poster'),
    path('public/invite/<str:code>/', PublicInviteView.as_view(), name='public-invite'),
    path('public/invite/<str:code>/rsvp/', PublicInviteRsvpView.as_view(), name='public-invite-rsvp'),
    path('public/invite/<str:code>/background/', PublicInviteBackgroundView.as_view(), name='public-invite-background'),
    path('public/invite/<str:code>/album/<int:photo_id>/', PublicInviteAlbumView.as_view(), name='public-invite-album'),
    path('public/login-theme/image/<str:key>/', PublicLoginThemeImageView.as_view(), name='public-login-theme-image'),
    path('system/login-theme/', SystemLoginThemeView.as_view(), name='system-login-theme'),
    path('system/login-theme/themes/', SystemLoginThemeCreateView.as_view(), name='system-login-theme-create'),
    path('system/login-theme/themes/<str:key>/', SystemLoginThemeDetailView.as_view(), name='system-login-theme-detail'),
    path('system/login-theme/themes/<str:key>/image/', SystemLoginThemeImageView.as_view(), name='system-login-theme-image'),
    path('assistant/status/', AssistantStatusView.as_view(), name='assistant-status'),
    path('assistant/ask/', AssistantAskView.as_view(), name='assistant-ask'),
    path('assistant/jobs/<str:job_id>/', AssistantJobView.as_view(), name='assistant-job'),
    path('assistant/jobs/<str:job_id>/cancel/', AssistantJobCancelView.as_view(), name='assistant-job-cancel'),
    path('assistant/conversation/', AssistantConversationView.as_view(), name='assistant-conversation'),
    path('assistant/results/<str:result_id>/', AssistantResultView.as_view(), name='assistant-result'),
    path('assistant/logs/', AssistantLogView.as_view(), name='assistant-logs'),
    path('downloads/xlsx-ticket/', XlsxDownloadTicketView.as_view(), name='xlsx-download-ticket'),
    path('downloads/xlsx-file/<str:ticket>/', XlsxDownloadFileView.as_view(), name='xlsx-download-file'),
    path('', include(router.urls)),
]
