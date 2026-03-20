"""
Safe query tools for AI Assistant
All functions use Django ORM - no raw SQL allowed
"""
from django.db.models import Q, Count, F, Max, Min, Avg, Sum
from django.utils import timezone
from datetime import date, timedelta
from typing import List, Dict, Any, Optional
from app.models import (
    Building, Equipment, MaintenanceSchedule, MaintenanceHistory,
    Incident, Repair, PersonnelTask, MaintenancePlanItem,
    SystemType, User
)


def get_equipment_by_building(building_name: str) -> Dict[str, Any]:
    """Get equipment list for a specific building"""
    try:
        building = Building.objects.filter(name__icontains=building_name).first()
        if not building:
            return {"success": False, "data": [], "message": f"Không tìm thấy công trình: {building_name}"}
        
        equipment_list = Equipment.objects.filter(building=building).select_related('system_type')
        result = []
        for eq in equipment_list:
            result.append({
                "name": eq.name,
                "model": eq.model or "",
                "serial_number": eq.serial_number or "",
                "quantity": eq.quantity,
                "system_type": eq.system_type.name,
                "status": eq.status
            })
        
        return {
            "success": True,
            "data": result,
            "building": building.name,
            "count": len(result)
        }
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_maintenance_history(equipment_id: Optional[int] = None, building_name: Optional[str] = None) -> Dict[str, Any]:
    """Get maintenance history for equipment or building"""
    try:
        query = MaintenanceHistory.objects.all().select_related('plan_item')
        
        if equipment_id:
            # Find equipment and get its building
            equipment = Equipment.objects.filter(id=equipment_id).first()
            if equipment:
                query = query.filter(building_id=equipment.building_id)
        elif building_name:
            building = Building.objects.filter(name__icontains=building_name).first()
            if building:
                query = query.filter(building_id=building.id)
        
        history_list = query.order_by('-ngay_thuc_hien')[:20]
        result = []
        for h in history_list:
            result.append({
                "dot": h.so_thu_tu_dot,
                "building": h.building_name,
                "system_type": h.system_type_name,
                "ngay_du_kien": h.ngay_du_kien.strftime("%d/%m/%Y") if h.ngay_du_kien else "",
                "ngay_thuc_hien": h.ngay_thuc_hien.strftime("%d/%m/%Y") if h.ngay_thuc_hien else "",
                "trang_thai": h.trang_thai,
                "thoi_gian_tre": h.thoi_gian_tre
            })
        
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_overdue_maintenance() -> Dict[str, Any]:
    """Get maintenance items that are overdue"""
    try:
        today = date.today()
        overdue_items = MaintenancePlanItem.objects.filter(
            trang_thai__in=['planned', 'in_progress'],
            ngay_du_kien__lt=today
        ).select_related('plan__schedule__building', 'plan__schedule__system_type')
        
        result = []
        for item in overdue_items:
            schedule = item.plan.schedule
            days_overdue = (today - item.ngay_du_kien).days
            result.append({
                "building": schedule.building.name,
                "system_type": schedule.system_type.name,
                "dot": item.so_thu_tu_dot,
                "ngay_du_kien": item.ngay_du_kien.strftime("%d/%m/%Y"),
                "days_overdue": days_overdue,
                "trang_thai": item.trang_thai
            })
        
        result.sort(key=lambda x: x['days_overdue'], reverse=True)
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_equipment_summary(building_name: Optional[str] = None) -> Dict[str, Any]:
    """Get equipment summary statistics"""
    try:
        query = Equipment.objects.all()
        if building_name:
            building = Building.objects.filter(name__icontains=building_name).first()
            if building:
                query = query.filter(building=building)
        
        # Count by system type
        by_system = query.values('system_type__name').annotate(
            count=Count('id'),
            total_quantity=Sum('quantity')
        ).order_by('-count')
        
        # Count by building
        by_building = query.values('building__name').annotate(
            count=Count('id'),
            total_quantity=Sum('quantity')
        ).order_by('-count')
        
        return {
            "success": True,
            "data": {
                "by_system": list(by_system),
                "by_building": list(by_building),
                "total_equipment": query.count(),
                "total_quantity": query.aggregate(total=Sum('quantity'))['total'] or 0
            }
        }
    except Exception as e:
        return {"success": False, "data": {}, "error": str(e)}


def get_incident_statistics() -> Dict[str, Any]:
    """Get incident statistics"""
    try:
        # Count by status
        by_status = Incident.objects.values('status').annotate(count=Count('id'))
        
        # Count by priority
        by_priority = Incident.objects.values('priority').annotate(count=Count('id'))
        
        # Count by building
        by_building = Incident.objects.values('building__name').annotate(
            count=Count('id')
        ).order_by('-count')[:10]
        
        # Open incidents
        open_incidents = Incident.objects.filter(status__in=['open', 'in_progress']).count()
        
        return {
            "success": True,
            "data": {
                "by_status": list(by_status),
                "by_priority": list(by_priority),
                "by_building": list(by_building),
                "open_count": open_incidents,
                "total": Incident.objects.count()
            }
        }
    except Exception as e:
        return {"success": False, "data": {}, "error": str(e)}


def get_buildings_with_most_equipment(limit: int = 10) -> Dict[str, Any]:
    """Get buildings with most equipment"""
    try:
        buildings = Building.objects.annotate(
            equipment_count=Count('equipment')
        ).filter(equipment_count__gt=0).order_by('-equipment_count')[:limit]
        
        result = []
        for b in buildings:
            result.append({
                "building": b.name,
                "equipment_count": b.equipment_count,
                "address": b.address or ""
            })
        
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_buildings_with_most_incidents(limit: int = 10) -> Dict[str, Any]:
    """Get buildings with most incidents"""
    try:
        buildings = Building.objects.annotate(
            incident_count=Count('incidents')
        ).filter(incident_count__gt=0).order_by('-incident_count')[:limit]
        
        result = []
        for b in buildings:
            result.append({
                "building": b.name,
                "incident_count": b.incident_count,
                "address": b.address or ""
            })
        
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_maintenance_by_model_and_batch() -> Dict[str, Any]:
    """Get maintenance statistics by equipment model and batch"""
    try:
        # Get equipment with maintenance schedules
        equipment_with_maintenance = Equipment.objects.filter(
            building__maintenance_schedules__isnull=False
        ).distinct()
        
        result = []
        for eq in equipment_with_maintenance:
            schedules = MaintenanceSchedule.objects.filter(
                building=eq.building,
                system_type=eq.system_type
            )
            
            for schedule in schedules:
                plan_items = MaintenancePlanItem.objects.filter(
                    plan__schedule=schedule
                ).order_by('-so_thu_tu_dot')[:1]
                
                last_batch = None
                if plan_items.exists():
                    last_item = plan_items.first()
                    last_batch = {
                        "dot": last_item.so_thu_tu_dot,
                        "ngay_du_kien": last_item.ngay_du_kien.strftime("%d/%m/%Y") if last_item.ngay_du_kien else "",
                        "trang_thai": last_item.trang_thai
                    }
                
                result.append({
                    "building": eq.building.name,
                    "model": eq.model or "",
                    "system_type": eq.system_type.name,
                    "last_batch": last_batch
                })
        
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_maintenance_reports_summary() -> Dict[str, Any]:
    """Get summary of maintenance reports"""
    try:
        from app.models import MaintenanceReport
        
        reports = MaintenanceReport.objects.all().select_related(
            'plan_item__plan__schedule__building',
            'plan_item__plan__schedule__system_type'
        ).order_by('-uploaded_at')[:20]
        
        result = []
        for r in reports:
            result.append({
                "building": r.plan_item.plan.schedule.building.name,
                "system_type": r.plan_item.plan.schedule.system_type.name,
                "dot": r.plan_item.so_thu_tu_dot,
                "file_type": r.file_type,
                "uploaded_at": r.uploaded_at.strftime("%d/%m/%Y %H:%M") if r.uploaded_at else ""
            })
        
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


def get_personnel_assignments_summary() -> Dict[str, Any]:
    """Get summary of personnel assignments"""
    try:
        tasks = PersonnelTask.objects.filter(
            status__in=['assigned', 'in_progress']
        ).select_related('user', 'building').order_by('-created_at')[:20]
        
        result = []
        for t in tasks:
            result.append({
                "user": t.user.full_name if t.user else "",
                "building": t.building.name if t.building else "",
                "task_type": t.task_type,
                "status": t.status,
                "due_date": t.due_date.strftime("%d/%m/%Y") if t.due_date else ""
            })
        
        return {"success": True, "data": result, "count": len(result)}
    except Exception as e:
        return {"success": False, "data": [], "error": str(e)}


# Tool registry - maps tool names to functions
TOOLS = {
    "get_equipment_by_building": get_equipment_by_building,
    "get_maintenance_history": get_maintenance_history,
    "get_overdue_maintenance": get_overdue_maintenance,
    "get_equipment_summary": get_equipment_summary,
    "get_incident_statistics": get_incident_statistics,
    "get_buildings_with_most_equipment": get_buildings_with_most_equipment,
    "get_buildings_with_most_incidents": get_buildings_with_most_incidents,
    "get_maintenance_by_model_and_batch": get_maintenance_by_model_and_batch,
    "get_maintenance_reports_summary": get_maintenance_reports_summary,
    "get_personnel_assignments_summary": get_personnel_assignments_summary,
}
