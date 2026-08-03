"""
Django Admin Configuration
"""
from django.contrib import admin
from .models import (
    Organization, Building, SystemType, User, Equipment, Role,
    MaintenanceSchedule, MaintenanceLog, Incident, IncidentAssignment,
    Project, ProjectPhase, ProjectItem, ProjectTask, ProjectTaskAssignment, ProjectTaskDailyStaffing,
    ProjectAssignment, ProjectAcceptance,
    UserBuildingAssignment, Alert, PersonnelTask, PersonnelTaskDailyStaffing, WorkLog,
    MaintenanceCycle, MaintenancePlan, MaintenancePlanItem, MaintenanceHistory,
    Repair, ConstructionWork, ConstructionWorkDailyStaffing, RepairDailyStaffing,
)


@admin.register(Organization)
class OrganizationAdmin(admin.ModelAdmin):
    list_display = ['name', 'code', 'status', 'created_at']
    search_fields = ['name', 'code']
    list_filter = ['status']
    show_full_result_count = False


@admin.register(Building)
class BuildingAdmin(admin.ModelAdmin):
    list_display = ['name', 'code', 'building_type', 'status', 'organization']
    search_fields = ['name', 'code']
    list_filter = ['building_type', 'status', 'organization']
    raw_id_fields = ['parent', 'organization']
    show_full_result_count = False
    list_select_related = ['organization', 'parent']


@admin.register(SystemType)
class SystemTypeAdmin(admin.ModelAdmin):
    list_display = ['name', 'code', 'created_at']
    search_fields = ['name', 'code']


@admin.register(Role)
class RoleAdmin(admin.ModelAdmin):
    list_display = ['code', 'name', 'status', 'created_at']
    search_fields = ['code', 'name']
    list_filter = ['status']


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ['username', 'full_name', 'email', 'role', 'status']
    search_fields = ['username', 'full_name', 'email']
    list_filter = ['role', 'status']
    show_full_result_count = False


@admin.register(Equipment)
class EquipmentAdmin(admin.ModelAdmin):
    list_display = ['name', 'model', 'building', 'system_type', 'status']
    search_fields = ['name', 'model', 'serial_number']
    list_filter = ['status', 'system_type', 'building']
    raw_id_fields = ['building', 'system_type']
    show_full_result_count = False
    list_select_related = ['building', 'system_type']


@admin.register(MaintenanceSchedule)
class MaintenanceScheduleAdmin(admin.ModelAdmin):
    list_display = ['building', 'system_type', 'cycle_months', 'next_maintenance_date', 'status']
    list_filter = ['status', 'cycle_months']
    raw_id_fields = ['building', 'system_type']
    show_full_result_count = False
    list_select_related = ['building', 'system_type']


@admin.register(MaintenanceLog)
class MaintenanceLogAdmin(admin.ModelAdmin):
    list_display = ['schedule', 'user', 'start_date', 'status']
    list_filter = ['status', 'start_date']
    raw_id_fields = ['schedule', 'user', 'equipment']
    show_full_result_count = False
    list_select_related = ['schedule', 'user']


@admin.register(Incident)
class IncidentAdmin(admin.ModelAdmin):
    list_display = ['title', 'building', 'status', 'priority', 'reported_at']
    search_fields = ['title', 'description']
    list_filter = ['status', 'priority', 'reported_at']
    raw_id_fields = ['building', 'system_type']
    show_full_result_count = False
    list_select_related = ['building', 'system_type']


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ['code', 'name', 'status', 'overall_progress', 'start_date', 'planned_end_date', 'created_at']
    search_fields = ['name', 'code', 'description']
    list_filter = ['status', 'converted_to_maintenance', 'created_at']
    raw_id_fields = ['organization', 'building', 'created_by', 'project_manager', 'accepted_by', 'closed_by']
    readonly_fields = ['overall_progress', 'created_at', 'updated_at']
    show_full_result_count = False


@admin.register(ProjectPhase)
class ProjectPhaseAdmin(admin.ModelAdmin):
    list_display = ['name', 'project', 'order', 'progress_percent', 'status', 'start_date', 'planned_end_date']
    search_fields = ['name', 'description', 'project__name']
    list_filter = ['status', 'project']
    raw_id_fields = ['project']
    readonly_fields = ['progress_percent', 'created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['project']


@admin.register(ProjectItem)
class ProjectItemAdmin(admin.ModelAdmin):
    list_display = ['name', 'phase', 'order', 'progress_percent', 'status', 'start_date', 'planned_end_date']
    search_fields = ['name', 'description']
    list_filter = ['status', 'phase__project']
    raw_id_fields = ['phase']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['phase']


@admin.register(ProjectTask)
class ProjectTaskAdmin(admin.ModelAdmin):
    list_display = ['name', 'project', 'priority', 'status', 'progress_percent', 'planned_progress', 'planned_effort', 'weight', 'due_date']
    search_fields = ['name', 'description']
    list_filter = ['status', 'priority', 'project']
    raw_id_fields = ['project', 'phase', 'item', 'created_by']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['project']


@admin.register(ProjectTaskAssignment)
class ProjectTaskAssignmentAdmin(admin.ModelAdmin):
    list_display = ['task', 'user', 'status', 'assigned_at', 'completed_at']
    search_fields = ['task__name', 'user__full_name']
    list_filter = ['status', 'assigned_at']
    raw_id_fields = ['task', 'user']
    readonly_fields = ['assigned_at']
    show_full_result_count = False
    list_select_related = ['task', 'user']


@admin.register(ProjectTaskDailyStaffing)
class ProjectTaskDailyStaffingAdmin(admin.ModelAdmin):
    list_display = ['task', 'user', 'work_date', 'shift', 'created_at']
    search_fields = ['task__name', 'user__full_name']
    list_filter = ['work_date', 'shift']
    raw_id_fields = ['task', 'user', 'created_by']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['task', 'user']


@admin.register(ProjectAssignment)
class ProjectAssignmentAdmin(admin.ModelAdmin):
    list_display = ['project', 'user', 'role', 'status', 'assigned_at']
    search_fields = ['project__name', 'user__full_name']
    list_filter = ['status', 'role', 'project']
    raw_id_fields = ['project', 'user']
    readonly_fields = ['assigned_at']
    show_full_result_count = False
    list_select_related = ['project', 'user']


@admin.register(ProjectAcceptance)
class ProjectAcceptanceAdmin(admin.ModelAdmin):
    list_display = ['project', 'acceptance_date', 'accepted_by', 'quality_score', 'completion_score', 'overall_score']
    search_fields = ['project__name', 'notes']
    list_filter = ['acceptance_date']
    raw_id_fields = ['project', 'accepted_by']
    readonly_fields = ['overall_score', 'created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['project', 'accepted_by']


@admin.register(PersonnelTask)
class PersonnelTaskAdmin(admin.ModelAdmin):
    list_display = ['work_type', 'building', 'execution_date', 'leader', 'status', 'created_at']
    search_fields = ['description', 'building__name']
    list_filter = ['work_type', 'status', 'execution_date']
    raw_id_fields = ['building', 'leader']
    show_full_result_count = False
    list_select_related = ['building', 'leader', 'system_type']


@admin.register(PersonnelTaskDailyStaffing)
class PersonnelTaskDailyStaffingAdmin(admin.ModelAdmin):
    list_display = ['personnel_task', 'user', 'work_date', 'created_at']
    search_fields = ['user__full_name', 'personnel_task__description']
    list_filter = ['work_date']
    raw_id_fields = ['personnel_task', 'user', 'created_by']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['personnel_task', 'user']


@admin.register(ConstructionWorkDailyStaffing)
class ConstructionWorkDailyStaffingAdmin(admin.ModelAdmin):
    list_display = ['construction_work', 'user', 'work_date', 'created_at']
    search_fields = ['user__full_name', 'construction_work__name', 'construction_work__building_name']
    list_filter = ['work_date']
    raw_id_fields = ['construction_work', 'user', 'created_by']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['construction_work', 'user']


@admin.register(RepairDailyStaffing)
class RepairDailyStaffingAdmin(admin.ModelAdmin):
    list_display = ['repair', 'user', 'work_date', 'shift', 'created_at']
    search_fields = ['user__full_name', 'repair__equipment_name', 'repair__building_name']
    list_filter = ['work_date', 'shift']
    raw_id_fields = ['repair', 'user', 'created_by']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['repair', 'user']


@admin.register(WorkLog)
class WorkLogAdmin(admin.ModelAdmin):
    list_display = ['personnel_task', 'user', 'created_at']
    search_fields = ['content']
    list_filter = ['created_at']
    raw_id_fields = ['personnel_task', 'user']
    show_full_result_count = False
    list_select_related = ['personnel_task', 'user']


@admin.register(MaintenanceCycle)
class MaintenanceCycleAdmin(admin.ModelAdmin):
    list_display = ['ten_chu_ky', 'so_thang_moi_dot', 'so_dot_trong_nam', 'trang_thai', 'created_at']
    search_fields = ['ten_chu_ky', 'mo_ta_chi_tiet']
    list_filter = ['trang_thai', 'so_thang_moi_dot']
    readonly_fields = ['so_dot_trong_nam', 'created_at', 'updated_at']


@admin.register(MaintenancePlan)
class MaintenancePlanAdmin(admin.ModelAdmin):
    list_display = ['schedule', 'start_date', 'end_date', 'status', 'created_at']
    search_fields = ['schedule__building__name', 'schedule__system_type__name']
    list_filter = ['status', 'start_date', 'end_date']
    raw_id_fields = ['schedule']
    show_full_result_count = False
    list_select_related = ['schedule']


@admin.register(MaintenancePlanItem)
class MaintenancePlanItemAdmin(admin.ModelAdmin):
    list_display = ['plan', 'so_thu_tu_dot', 'chu_ky_thang', 'ngay_du_kien', 'ngay_thuc_hien', 'trang_thai']
    search_fields = ['plan__schedule__building__name']
    list_filter = ['trang_thai', 'chu_ky_thang', 'ngay_du_kien']
    raw_id_fields = ['plan']
    readonly_fields = ['ngay_du_kien', 'created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['plan']


@admin.register(MaintenanceHistory)
class MaintenanceHistoryAdmin(admin.ModelAdmin):
    list_display = ['building_name', 'system_type_name', 'so_thu_tu_dot', 'ngay_thuc_hien', 'trang_thai', 'created_at']
    search_fields = ['building_name', 'system_type_name', 'leader_name']
    list_filter = ['trang_thai', 'ngay_thuc_hien', 'created_at']
    readonly_fields = ['thoi_gian_tre', 'trang_thai', 'created_at', 'updated_at']
    show_full_result_count = False


@admin.register(Repair)
class RepairAdmin(admin.ModelAdmin):
    list_display = ['id', 'equipment', 'model', 'serial_number', 'warranty_status', 'status', 'receive_date', 'expected_return_date', 'is_chargeable', 'assigned_to_ids']
    search_fields = ['model', 'serial_number', 'description', 'technical_report']
    list_filter = ['status', 'warranty_status', 'is_chargeable', 'receive_date', 'expected_return_date']
    raw_id_fields = ['equipment', 'created_by', 'linked_incident', 'linked_maintenance']
    readonly_fields = ['created_at', 'updated_at']
    show_full_result_count = False
    list_select_related = ['equipment', 'created_by']

    fieldsets = (
        ('Thông tin thiết bị', {
            'fields': ('equipment', 'model', 'serial_number')
        }),
        ('Bảo hành', {
            'fields': ('warranty_status', 'warranty_start_date', 'warranty_period_months')
        }),
        ('Tính phí', {
            'fields': ('is_chargeable', 'estimated_cost', 'actual_cost')
        }),
        ('Thời gian', {
            'fields': ('receive_date', 'expected_return_date', 'actual_return_date')
        }),
        ('Liên kết', {
            'fields': ('linked_incident', 'linked_maintenance', 'assigned_to_ids')
        }),
        ('Mô tả & Đánh giá', {
            'fields': ('description', 'technical_report', 'technician_notes', 'evaluation')
        }),
        ('Trạng thái', {
            'fields': ('status', 'created_at', 'updated_at', 'created_by')
        }),
    )
