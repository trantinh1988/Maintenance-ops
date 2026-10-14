"""Người phụ trách và người thực hiện chuyển từ Hạng mục nhỏ sang công trình bảo hành."""
from __future__ import annotations

from typing import Iterable, List

from app.models import ConstructionWork, ConstructionWorkAssignment, User


def _append_user_id(ids: List[int], seen: set, raw) -> None:
    if isinstance(raw, dict):
        raw = raw.get('id')
    try:
        uid = int(raw)
    except (TypeError, ValueError):
        return
    if uid <= 0 or uid in seen:
        return
    seen.add(uid)
    ids.append(uid)


def executor_ids_for_work(work, assignment_user_ids=()) -> List[int]:
    """Người thực hiện: pool nhân viên của hạng mục nhỏ, rồi assignment còn thiếu."""
    ids: List[int] = []
    seen = set()
    for raw in work.employee_ids or []:
        _append_user_id(ids, seen, raw)
    _append_user_id(ids, seen, work.employee_id)
    for user_id in assignment_user_ids or []:
        _append_user_id(ids, seen, user_id)
    return ids


def construction_people_by_work_id(work_ids: Iterable[int]) -> dict:
    """Map construction_work_id → leader + người thực hiện (id và tên)."""
    ids = []
    seen = set()
    for raw in work_ids or []:
        try:
            work_id = int(raw)
        except (TypeError, ValueError):
            continue
        if work_id <= 0 or work_id in seen:
            continue
        seen.add(work_id)
        ids.append(work_id)
    if not ids:
        return {}

    works = list(
        ConstructionWork.objects.filter(id__in=ids).select_related('leader').only(
            'id', 'leader_id', 'leader__full_name', 'employee_id', 'employee_ids',
        )
    )
    assignments = {}
    for work_id, user_id in ConstructionWorkAssignment.objects.filter(
        construction_work_id__in=ids,
    ).values_list('construction_work_id', 'user_id'):
        assignments.setdefault(work_id, []).append(user_id)

    executor_ids_by_work = {
        work.id: executor_ids_for_work(work, assignments.get(work.id, []))
        for work in works
    }
    all_user_ids = set()
    for executor_ids in executor_ids_by_work.values():
        all_user_ids.update(executor_ids)
    users = User.objects.filter(id__in=all_user_ids).in_bulk() if all_user_ids else {}

    result = {}
    for work in works:
        executor_ids = executor_ids_by_work.get(work.id) or []
        result[work.id] = {
            'leader_id': work.leader_id,
            'leader_name': work.leader.full_name if work.leader_id and work.leader else None,
            'executor_ids': executor_ids,
            'executor_names': [
                users[uid].full_name
                for uid in executor_ids
                if uid in users and users[uid].full_name
            ],
        }
    return result
