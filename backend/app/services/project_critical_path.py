"""Critical Path Method (CPM) — FS/SS/FF/SF, free float, critical links (Sprint 4)."""
from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import date
from typing import Dict, List, Optional, Set, Tuple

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
    free_float: int = 0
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
            'free_float': self.free_float,
            'is_critical': self.is_critical,
        }


@dataclass
class CriticalDependency:
    id: int
    predecessor_type: str
    predecessor_id: int
    successor_type: str
    successor_id: int
    dependency_type: str
    lag_days: int
    link_slack: int
    is_critical: bool

    def to_dict(self) -> dict:
        return {
            'id': self.id,
            'predecessor_type': self.predecessor_type,
            'predecessor_id': self.predecessor_id,
            'successor_type': self.successor_type,
            'successor_id': self.successor_id,
            'dependency_type': self.dependency_type,
            'lag_days': self.lag_days,
            'link_slack': self.link_slack,
            'is_critical': self.is_critical,
        }


@dataclass
class CriticalPathResult:
    project_id: int
    project_end_day: int
    critical_keys: Set[str] = field(default_factory=set)
    activities: List[ActivityCPM] = field(default_factory=list)
    critical_dependencies: List[CriticalDependency] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            'project_id': self.project_id,
            'project_end_day': self.project_end_day,
            'critical_count': len(self.critical_keys),
            'critical_path': [
                a.to_dict() for a in self.activities if a.is_critical
            ],
            'activities': [a.to_dict() for a in self.activities],
            'critical_dependencies': [
                d.to_dict() for d in self.critical_dependencies if d.is_critical
            ],
            'dependencies': [d.to_dict() for d in self.critical_dependencies],
        }


def _day_index(d: Optional[date], origin: date) -> Optional[int]:
    if not d:
        return None
    return (d - origin).days


def _collect_activities(state: ScheduleState, origin: date) -> Dict[str, ActivityCPM]:
    """Collect CPM network activities.

    Only tasks participate in the dependency network. Project/phase/item
    rollup dates would otherwise dominate project_end and erase task criticality.
    """
    activities: Dict[str, ActivityCPM] = {}
    for key in state.starts.keys():
        ref = EntityRef.from_key(key)
        if ref.entity_type != 'task':
            continue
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


def _link_slack(
    dep_type: str,
    lag: int,
    pred: ActivityCPM,
    succ: ActivityCPM,
) -> int:
    """Days of slack on a dependency link (≤0 ⇒ binding / critical link)."""
    if dep_type == 'FS':
        return succ.es - (pred.ef + lag + 1)
    if dep_type == 'SS':
        return succ.es - (pred.es + lag)
    if dep_type == 'FF':
        return succ.ef - (pred.ef + lag)
    if dep_type == 'SF':
        return succ.ef - (pred.es + lag)
    return 0


def _free_float_via_link(
    dep_type: str,
    lag: int,
    pred: ActivityCPM,
    succ: ActivityCPM,
) -> int:
    """How much pred can slip without delaying succ's early dates."""
    return _link_slack(dep_type, lag, pred, succ)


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

    link_map: Dict[Tuple[str, str], Tuple[str, int]] = {}
    dep_by_pair: Dict[Tuple[str, str], ProjectScheduleDependency] = {}
    for dep in deps:
        dep_type = (dep.dependency_type or 'FS').upper()
        if dep_type not in ('FS', 'SS', 'FF', 'SF'):
            continue
        pred = EntityRef(dep.predecessor_type, dep.predecessor_id).key()
        succ = EntityRef(dep.successor_type, dep.successor_id).key()
        if pred in activities and succ in activities:
            link_map[(pred, succ)] = (dep_type, int(dep.lag_days or 0))
            dep_by_pair[(pred, succ)] = dep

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
            link = link_map.get((pred, key))
            if not link:
                continue
            dep_type, lag = link
            pred_act = activities[pred]
            candidate_es = None
            if dep_type == 'FS':
                candidate_es = pred_act.ef + lag + 1
            elif dep_type == 'SS':
                candidate_es = pred_act.es + lag
            elif dep_type == 'FF':
                candidate_es = pred_act.ef + lag - act.duration + 1
            elif dep_type == 'SF':
                candidate_es = pred_act.es + lag - act.duration + 1
            if candidate_es is not None and candidate_es > act.es:
                act.es = candidate_es
                act.ef = act.es + act.duration - 1

    project_end = max(a.ef for a in activities.values())

    for act in activities.values():
        act.lf = project_end
        act.ls = act.lf - act.duration + 1

    for key in reversed(order):
        act = activities[key]
        for succ in graph.get(key, []):
            if succ not in activities:
                continue
            link = link_map.get((key, succ))
            if not link:
                continue
            dep_type, lag = link
            succ_act = activities[succ]
            candidate_lf = None
            if dep_type == 'FS':
                candidate_lf = succ_act.ls - lag - 1
            elif dep_type == 'SS':
                candidate_ls = succ_act.ls - lag
                candidate_lf = candidate_ls + act.duration - 1
            elif dep_type == 'FF':
                candidate_lf = succ_act.lf - lag
            elif dep_type == 'SF':
                candidate_ls = succ_act.lf - lag
                candidate_lf = candidate_ls + act.duration - 1
            if candidate_lf is not None and candidate_lf < act.lf:
                act.lf = candidate_lf
                act.ls = act.lf - act.duration + 1

    critical_keys: Set[str] = set()
    for act in activities.values():
        act.total_float = act.ls - act.es
        act.is_critical = act.total_float <= 0
        if act.is_critical:
            critical_keys.add(act.key)

    # Free float + critical dependency links
    critical_dependencies: List[CriticalDependency] = []
    free_candidates: Dict[str, List[int]] = defaultdict(list)

    for (pred_key, succ_key), (dep_type, lag) in link_map.items():
        pred = activities[pred_key]
        succ = activities[succ_key]
        slack = _link_slack(dep_type, lag, pred, succ)
        ff = _free_float_via_link(dep_type, lag, pred, succ)
        free_candidates[pred_key].append(ff)
        dep = dep_by_pair[(pred_key, succ_key)]
        critical_dependencies.append(CriticalDependency(
            id=dep.id,
            predecessor_type=dep.predecessor_type,
            predecessor_id=dep.predecessor_id,
            successor_type=dep.successor_type,
            successor_id=dep.successor_id,
            dependency_type=dep.dependency_type,
            lag_days=int(dep.lag_days or 0),
            link_slack=slack,
            # Critical link = zero/negative slack on the critical path itself
            is_critical=slack <= 0 and pred.is_critical and succ.is_critical,
        ))

    for key, act in activities.items():
        if free_candidates.get(key):
            act.free_float = min(free_candidates[key])
        else:
            # No successors → free float equals remaining to project end
            act.free_float = project_end - act.ef
        # Free float cannot exceed total float
        act.free_float = min(act.free_float, act.total_float)

    return CriticalPathResult(
        project_id=project_id,
        project_end_day=project_end,
        critical_keys=critical_keys,
        activities=sorted(activities.values(), key=lambda a: (a.es, a.entity_type, a.entity_id)),
        critical_dependencies=critical_dependencies,
    )


@transaction.atomic
def recalculate_and_persist_critical_path(project_id: int) -> CriticalPathResult:
    """Persist is_critical + total_float + free_float on tasks (Sprint 4)."""
    result = compute_critical_path(project_id)
    tasks = list(ProjectTask.objects.filter(project_id=project_id))
    by_id = {
        a.entity_id: a
        for a in result.activities
        if a.entity_type == 'task'
    }
    for task in tasks:
        act = by_id.get(task.id)
        if act:
            task.is_critical = act.is_critical
            task.total_float = act.total_float
            task.free_float = act.free_float
        else:
            task.is_critical = False
            task.total_float = None
            task.free_float = None
    if tasks:
        ProjectTask.objects.bulk_update(
            tasks, ['is_critical', 'total_float', 'free_float']
        )
    return result
