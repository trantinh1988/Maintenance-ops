"""Critical Path Method (CPM) — FS dependencies, multi-level entities (Sprint 6)."""
from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import date
from typing import Dict, List, Optional, Set

from django.db import transaction

from app.models import ProjectScheduleDependency, ProjectTask
from app.services.schedule.dependency_graph import build_adjacency
from app.services.schedule.entity_ref import EntityRef, calc_duration
from app.services.schedule.schedule_state import ScheduleState


@dataclass
class ActivityCPM:
    key: str
    entity_type: str
    entity_id: int
    name: str
    duration: int
    es: int = 0
    ef: int = 0
    ls: int = 0
    lf: int = 0
    total_float: int = 0
    is_critical: bool = False

    def to_dict(self) -> dict:
        return {
            'entity_type': self.entity_type,
            'entity_id': self.entity_id,
            'name': self.name,
            'duration': self.duration,
            'es': self.es,
            'ef': self.ef,
            'ls': self.ls,
            'lf': self.lf,
            'total_float': self.total_float,
            'is_critical': self.is_critical,
        }


@dataclass
class CriticalPathResult:
    project_id: int
    project_end_day: int
    critical_keys: Set[str] = field(default_factory=set)
    activities: List[ActivityCPM] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            'project_id': self.project_id,
            'project_end_day': self.project_end_day,
            'critical_count': len(self.critical_keys),
            'critical_path': [
                a.to_dict() for a in self.activities if a.is_critical
            ],
            'activities': [a.to_dict() for a in self.activities],
        }


def _day_index(d: Optional[date], origin: date) -> Optional[int]:
    if not d:
        return None
    return (d - origin).days


def _collect_activities(state: ScheduleState, origin: date) -> Dict[str, ActivityCPM]:
    activities: Dict[str, ActivityCPM] = {}
    for key in state.starts.keys():
        ref = EntityRef.from_key(key)
        start = state.get_start(ref)
        finish = state.get_finish(ref)
        if not start and not finish:
            continue
        duration = calc_duration(start, finish) or 1
        es = _day_index(start, origin)
        if es is None:
            es = 0
        ef = es + duration - 1
        activities[key] = ActivityCPM(
            key=key,
            entity_type=ref.entity_type,
            entity_id=ref.entity_id,
            name=state.get_name(ref),
            duration=duration,
            es=es,
            ef=ef,
        )
    return activities


def compute_critical_path(project_id: int) -> CriticalPathResult:
    state = ScheduleState.load(project_id)
    deps = list(ProjectScheduleDependency.objects.filter(project_id=project_id))

    dates = [d for d in state.starts.values() if d] + [d for d in state.finishes.values() if d]
    origin = min(dates) if dates else date.today()

    activities = _collect_activities(state, origin)
    if not activities:
        return CriticalPathResult(project_id=project_id, project_end_day=0)

    graph = build_adjacency(deps)
    reverse: Dict[str, List[str]] = defaultdict(list)
    indegree: Dict[str, int] = {k: 0 for k in activities}
    for pred, succs in graph.items():
        for succ in succs:
            if pred not in activities or succ not in activities:
                continue
            reverse[succ].append(pred)
            indegree[succ] = indegree.get(succ, 0) + 1
            if pred not in indegree:
                indegree[pred] = 0

    # Forward pass — FS + lag
    lag_map: Dict[tuple, int] = {}
    for dep in deps:
        if dep.dependency_type != 'FS':
            continue
        pred = EntityRef(dep.predecessor_type, dep.predecessor_id).key()
        succ = EntityRef(dep.successor_type, dep.successor_id).key()
        if pred in activities and succ in activities:
            lag_map[(pred, succ)] = dep.lag_days or 0

    queue = deque([k for k, deg in indegree.items() if deg == 0])
    order: List[str] = []
    while queue:
        node = queue.popleft()
        order.append(node)
        for succ in graph.get(node, []):
            if succ not in activities:
                continue
            indegree[succ] -= 1
            if indegree[succ] == 0:
                queue.append(succ)

    for key in activities:
        if key not in order:
            order.append(key)

    for key in order:
        act = activities[key]
        for pred in reverse.get(key, []):
            if pred not in activities:
                continue
            lag = 0
            for (p, s), lg in lag_map.items():
                if p == pred and s == key:
                    lag = lg
                    break
            candidate_es = activities[pred].ef + lag + 1
            if candidate_es > act.es:
                act.es = candidate_es
                act.ef = act.es + act.duration - 1

    project_end = max(a.ef for a in activities.values())

    # Backward pass
    for act in activities.values():
        act.lf = project_end
        act.ls = act.lf - act.duration + 1

    for key in reversed(order):
        act = activities[key]
        for succ in graph.get(key, []):
            if succ not in activities:
                continue
            lag = lag_map.get((key, succ), 0)
            candidate_lf = activities[succ].ls - lag - 1
            if candidate_lf < act.lf:
                act.lf = candidate_lf
                act.ls = act.lf - act.duration + 1

    critical_keys: Set[str] = set()
    for act in activities.values():
        act.total_float = act.ls - act.es
        act.is_critical = act.total_float <= 0
        if act.is_critical:
            critical_keys.add(act.key)

    return CriticalPathResult(
        project_id=project_id,
        project_end_day=project_end,
        critical_keys=critical_keys,
        activities=sorted(activities.values(), key=lambda a: (a.es, a.entity_type, a.entity_id)),
    )


@transaction.atomic
def recalculate_and_persist_critical_path(project_id: int) -> CriticalPathResult:
    result = compute_critical_path(project_id)
    ProjectTask.objects.filter(project_id=project_id).update(is_critical=False)
    task_ids = [
        a.entity_id for a in result.activities
        if a.is_critical and a.entity_type == 'task'
    ]
    if task_ids:
        ProjectTask.objects.filter(project_id=project_id, id__in=task_ids).update(is_critical=True)
    return result
