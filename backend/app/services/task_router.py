from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

from django.db import transaction
from django.utils import timezone

from ..models import (
    Building,
    SystemType,
    User,
    PersonnelTask,
    UserBuildingAssignment,
    Incident,
    IncidentAssignment,
    ConstructionWork,
    ConstructionWorkAssignment,
    Repair,
    TaskModuleIdempotency,
)

logger = logging.getLogger(__name__)


def _parse_datetime(val: Any) -> datetime:
    """
    Parse datetime string (ISO 8601) from Task service.
    Makes timezone-aware when USE_TZ=True.
    """
    if val is None:
        raise ValueError("start_time/end_time is required")
    if isinstance(val, datetime):
        dt = val
    else:
        dt = datetime.fromisoformat(str(val))

    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def route_task_to_module(task_data: dict) -> dict:
    """
    Tạo record module tương ứng với task_type.

    Mục tiêu:
    - Trả về source_id để Task service liên kết và sync 2 chiều.
    - Fail-soft theo hướng không crash core Django: nếu payload invalid -> raise ValueError.
      (endpoint sẽ trả JSON error phù hợp)
    """
    task_type = (task_data.get("task_type") or "").strip()
    title = (task_data.get("title") or "").strip()
    description = task_data.get("description")

    building_id = task_data.get("building_id")
    system_ids = task_data.get("system_ids") or []
    assignee_id = task_data.get("assignee_id")

    start_time = _parse_datetime(task_data.get("start_time"))
    end_time = _parse_datetime(task_data.get("end_time"))
    if end_time <= start_time:
        raise ValueError("end_time must be greater than start_time")

    if not task_type or task_type not in ("maintenance", "incident", "construction", "repair"):
        raise ValueError("invalid task_type")
    if not title:
        raise ValueError("title is required")
    if not building_id:
        raise ValueError("building_id is required")
    if not system_ids:
        raise ValueError("system_ids must not be empty")
    if not assignee_id:
        raise ValueError("assignee_id is required")

    idempotency_key = task_data.get("idempotency_key")
    if idempotency_key:
        idem = TaskModuleIdempotency.objects.filter(idempotency_key=idempotency_key).first()
        if idem:
            # Vẫn trả systems hiển thị theo system_ids từ payload (không cần lưu thêm)
            systems = list(
                SystemType.objects.filter(id__in=system_ids)
                .values("id", "name")
            )
            return {
                "source": idem.source,
                "source_id": idem.source_id,
                "task_type": task_type,
                "building_display": Building.objects.filter(id=building_id).values_list("name", flat=True).first(),
                "assignee_display": User.objects.filter(id=assignee_id).values_list("full_name", flat=True).first(),
                "systems": [{"system_id": s["id"], "system_name": s["name"]} for s in systems],
            }

    with transaction.atomic():
        building = Building.objects.select_related("organization", "parent").filter(id=building_id).first()
        if not building:
            raise ValueError("building not found")

        assignee = User.objects.filter(id=assignee_id).first()
        if not assignee:
            raise ValueError("assignee not found")

        # Chọn hệ đầu tiên cho record module (vì các module cũ chỉ hỗ trợ 1 hệ chính).
        first_system_id = int(system_ids[0])
        first_system = SystemType.objects.filter(id=first_system_id).first()
        if not first_system:
            raise ValueError("system not found")

        created_source_id: int

        if task_type == "maintenance":
            # tạo PersonnelTask (khớp logic module bảo trì hiện có)
            ptask = PersonnelTask.objects.create(
                building=building,
                work_type="maintenance",
                system_type=first_system,
                execution_date=start_time,
                end_date=end_time,
                leader=assignee,
                description=description,
                status="active",
                from_execution_plan=False,
            )
            UserBuildingAssignment.objects.create(
                personnel_task=ptask,
                user=assignee,
                building=building,
                role="employee",
                status="active",
            )
            created_source_id = ptask.id

        elif task_type == "incident":
            incident = Incident.objects.create(
                building=building,
                system_type=first_system,
                title=title,
                description=description,
                status="open",
                priority="medium",
            )
            assignment = IncidentAssignment.objects.create(
                incident=incident,
                user=assignee,
                status="assigned",
            )
            created_source_id = assignment.id

        elif task_type == "construction":
            work = ConstructionWork.objects.create(
                name=title,
                building_name=building.name,
                system=first_system.name,
                leader=assignee,
                employee=assignee,
                employee_ids=[assignee.id],
                start_date=start_time,
                end_date=end_time,
                status="pending",
                description=description,
            )
            ConstructionWorkAssignment.objects.create(
                construction_work=work,
                user=assignee,
                status="active",
            )
            created_source_id = work.id

        elif task_type == "repair":
            repair = Repair.objects.create(
                created_by=assignee,
                building_name=building.name,
                system_type_name=first_system.name,
                receive_date=start_time,
                expected_return_date=end_time,
                description=description,
                assigned_to_ids=[assignee.id],
                status="received",
            )
            created_source_id = repair.id

        else:
            raise ValueError("unsupported task_type")

        if idempotency_key:
            TaskModuleIdempotency.objects.create(
                idempotency_key=idempotency_key,
                task_type=task_type,
                source="maintenance_ops",
                source_id=created_source_id,
            )

        systems = list(
            SystemType.objects.filter(id__in=system_ids)
            .values("id", "name")
        )
        return {
            "source": "maintenance_ops",
            "source_id": created_source_id,
            "task_type": task_type,
            "building_display": building.name,
            "assignee_display": assignee.full_name,
            "systems": [{"system_id": s["id"], "system_name": s["name"]} for s in systems],
        }

