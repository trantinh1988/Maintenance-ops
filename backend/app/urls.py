"""
URL Configuration for app
"""
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenRefreshView
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .auth_views import CustomTokenObtainPairView
from .views import (
    UserViewSet, RoleViewSet, OrganizationViewSet, BuildingViewSet, SystemTypeViewSet,
    EquipmentViewSet, MaintenanceScheduleViewSet, MaintenanceLogViewSet,
    IncidentViewSet, RepairViewSet, ProjectViewSet, ProjectPhaseViewSet, ProjectItemViewSet,
    ProjectTaskViewSet, ProjectTaskAssignmentViewSet, ProjectAssignmentViewSet, ProjectAcceptanceViewSet,
    DashboardView, UserBuildingAssignmentViewSet,
    PersonnelTaskViewSet, WorkLogViewSet, MaintenanceCycleViewSet,
    MaintenancePlanViewSet, MaintenancePlanItemViewSet, MaintenanceHistoryViewSet, MaintenanceReportViewSet,
    ReportsViewSet, ConstructionWorkViewSet, WarrantyProjectViewSet,
    LoginHistoryViewSet, SystemLogViewSet, task_service_webhook,
)
from .backup_views import BackupViewSet
from .backup_schedule_views import BackupScheduleViewSet
from .task_scheduler_views import (
    TaskSchedulerConfigView,
    TaskSchedulerTelegramTestView,
    TaskSchedulerWorkerConfigView,
)
from .telegram_views import (
    TelegramGenerateTokenView,
    TelegramAcceptTokenView,
    TelegramUserByChatIdView,
    TaskSyncUpdateStatusView,
)
from .task_router_views import TaskRouterInternalCreateView

# Health check endpoint for Docker
@api_view(['GET'])
@permission_classes([AllowAny])
def health_check(request):
    """Simple health check endpoint for Docker healthcheck"""
    return Response({'status': 'ok'}, status=200)

router = DefaultRouter()
router.register(r'roles', RoleViewSet, basename='role')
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
router.register(r'warranty-projects', WarrantyProjectViewSet, basename='warranty-project')
router.register(r'backups', BackupViewSet, basename='backup')
router.register(r'backup-schedules', BackupScheduleViewSet, basename='backup-schedule')
router.register(r'login-history', LoginHistoryViewSet, basename='login-history')
router.register(r'system-logs', SystemLogViewSet, basename='system-log')

urlpatterns = [
    path('health/', health_check, name='health_check'),
    path('system/task-scheduler/', TaskSchedulerConfigView.as_view(), name='task_scheduler_config'),
    path('system/task-scheduler/telegram-test/', TaskSchedulerTelegramTestView.as_view(), name='task_scheduler_telegram_test'),
    path('internal/task-scheduler-config/', TaskSchedulerWorkerConfigView.as_view(), name='task_scheduler_worker_config'),
    path('telegram/generate-token/', TelegramGenerateTokenView.as_view(), name='telegram_generate_token'),
    path('telegram/accept-token/', TelegramAcceptTokenView.as_view(), name='telegram_accept_token'),
    path('telegram/user-by-chat-id/<int:chat_id>/', TelegramUserByChatIdView.as_view(), name='telegram_user_by_chat_id'),
    path('task-sync/update-status/', TaskSyncUpdateStatusView.as_view(), name='task_sync_update_status'),
    path('task-router/route-task-to-module/', TaskRouterInternalCreateView.as_view(), name='task_router_internal_create'),
    path('integrations/task-webhook/', task_service_webhook, name='task_service_webhook'),
    path('auth/login/', CustomTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('dashboard/', DashboardView.as_view({'get': 'list'}), name='dashboard'),
    path('users/me/', UserViewSet.as_view({'get': 'me'}), name='user-me'),
    path('', include(router.urls)),
]
