"""Build WBS tree JSON from backend rollup data."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from django.utils import timezone

from app.models import Project, ProjectTask, ProjectTaskAssignment
from app.models import ProjectScheduleDependency
from app.services.project_schema import (
    apply_project_task_schema_hints,
    project_daily_staffing_table_ready,
)
from app.services.project_planned_progress import (
    calc_duration_days,
    calc_elapsed_days,
    calc_remaining_days,
    calc_spi,
    calc_variance,
)


UNASSIGNED_PHASE_KEY = 'virtual-unassigned-phase'
UNASSIGNED_ITEM_KEY = 'virtual-unassigned-item'


def _rollup_dates_from_children(children: List[dict]) -> tuple[Optional[date], Optional[date]]:
    """Min start / max finish from descendant WBS nodes."""
    min_start: Optional[date] = None
    max_finish: Optional[date] = None

    def walk(nodes: List[dict]) -> None:
        nonlocal min_start, max_finish
        for node in nodes:
            if node.get('start_date'):
                s = date.fromisoformat(node['start_date'])
                if min_start is None or s < min_start:
                    min_start = s
            if node.get('finish_date'):
                f = date.fromisoformat(node['finish_date'])
                if max_finish is None or f > max_finish:
                    max_finish = f
            walk(node.get('children') or [])

    walk(children)
    return min_start, max_finish

NODE_TYPE_TO_ENTITY = {
    'project': 'project',
    'phase': 'phase',
    'item': 'item',
    'task': 'task',
    'subtask': 'task',
}


def _parse_iso(value) -> Optional[date]:
    if not value:
        return None
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _enrich_tree_node(
    node: dict,
    baseline_map: dict,
    critical_keys: set,
    float_by_key: Optional[dict] = None,
    free_float_by_key: Optional[dict] = None,
) -> None:
    node_type = node.get('node_type')
    entity_id = node.get('entity_id')
    if node_type in NODE_TYPE_TO_ENTITY and entity_id is not None:
        entity_type = NODE_TYPE_TO_ENTITY[node_type]
        key = f'{entity_type}:{entity_id}'
        if key in baseline_map:
            bl = baseline_map[key]
            node['baseline_start'] = bl.get('start_date')
            node['baseline_finish'] = bl.get('finish_date')
            node['baseline_duration_days'] = bl.get('duration_days')
            node['baseline_progress_percent'] = bl.get('progress_percent')
            bl_start = _parse_iso(bl.get('start_date'))
            bl_finish = _parse_iso(bl.get('finish_date'))
            cur_start = _parse_iso(node.get('start_date'))
            cur_finish = _parse_iso(node.get('finish_date'))
            node['baseline_start_variance_days'] = (
                (cur_start - bl_start).days if cur_start and bl_start else None
            )
            node['baseline_finish_variance_days'] = (
                (cur_finish - bl_finish).days if cur_finish and bl_finish else None
            )
            bl_progress = bl.get('progress_percent')
            if bl_progress is not None:
                node['baseline_progress_variance'] = int(node.get('progress_percent') or 0) - int(bl_progress)
            else:
                node['baseline_progress_variance'] = None
        if key in critical_keys:
            node['is_critical'] = True
        if float_by_key and key in float_by_key:
            node['total_float'] = float_by_key[key]
        if free_float_by_key and key in free_float_by_key:
            node['free_float'] = free_float_by_key[key]
    for child in node.get('children') or []:
        _enrich_tree_node(
            child, baseline_map, critical_keys, float_by_key, free_float_by_key,
        )


def _assignee_names(task: ProjectTask) -> str:
    names = []
    for a in task.assignments.all():
        if a.user:
            names.append(a.user.full_name or a.user.username)
    return ', '.join(names)


def _node_metrics(
    progress: int,
    planned: int,
    start_date=None,
    finish_date=None,
    as_of: Optional[date] = None,
) -> dict:
    as_of = as_of or date.today()
    variance = calc_variance(progress, planned)
    spi = calc_spi(progress, planned)
    duration = calc_duration_days(start_date, finish_date)
    elapsed = calc_elapsed_days(start_date, finish_date, as_of)
    remaining = calc_remaining_days(start_date, finish_date, as_of, progress)
    # Sprint 3: explicit Actual / Planned / Earned aliases (earned % = % complete).
    return {
        'progress_percent': progress,
        'actual_progress': progress,
        'planned_progress': planned,
        'earned_percent': progress,
        'variance_percent': variance,
        'spi': spi,
        'duration_days': duration,
        'elapsed_days': elapsed,
        'remaining_days': remaining,
    }


def _build_task_node(
    task: ProjectTask,
    subtasks_by_parent: Dict[int, List[ProjectTask]],
    depth: int,
    as_of: date,
    staffing_by_task: Optional[Dict[int, List]] = None,
) -> dict:
    subtasks = subtasks_by_parent.get(task.id, [])
    children = [
        _build_task_node(st, subtasks_by_parent, depth + 1, as_of, staffing_by_task)
        for st in sorted(subtasks, key=lambda t: t.name or '')
    ]
    is_rollup = len(children) > 0
    node_type = 'subtask' if task.parent_task_id else 'task'

    metrics = _node_metrics(
        task.progress_percent,
        task.planned_progress,
        task.start_date,
        task.due_date,
        as_of,
    )

    staffing_summary = None
    if staffing_by_task is not None:
        from app.services.project_task_daily_staffing import compute_task_staffing_summary
        staffing_summary = compute_task_staffing_summary(
            task.id,
            staffing_by_task.get(task.id, []),
        )

    node = {
        'key': f'task-{task.id}',
        'node_type': node_type,
        'entity_id': task.id,
        'name': task.name,
        'depth': depth,
        'is_summary': False,
        'show_gantt_bar': True,
        'is_rollup': is_rollup,
        'start_date': task.start_date.isoformat() if task.start_date else None,
        'finish_date': task.due_date.isoformat() if task.due_date else None,
        'status': task.status,
        'weight': task.weight,
        'planned_effort': float(task.planned_effort) if task.planned_effort else None,
        'weight_override': task.weight_override,
        'assignees': _assignee_names(task),
        'phase_id': task.phase_id,
        'item_id': task.item_id,
        'parent_task_id': task.parent_task_id,
        'is_critical': bool(getattr(task, 'is_critical', False)),
        'baseline_start': None,
        'baseline_finish': None,
        **metrics,
        'children': children,
    }
    if staffing_summary is not None:
        node['staffing_summary'] = staffing_summary
    return node


def _build_item_node(
    item,
    phase_id: int,
    phase_tasks: List[ProjectTask],
    subtasks_by_parent: Dict[int, List[ProjectTask]],
    depth: int,
    as_of: date,
    staffing_by_task: Optional[Dict[int, List]] = None,
) -> dict:
    root_tasks = [t for t in phase_tasks if t.item_id == item.id and not t.parent_task_id]
    children = [
        _build_task_node(t, subtasks_by_parent, depth + 1, as_of, staffing_by_task)
        for t in root_tasks
    ]
    metrics = _node_metrics(
        item.progress_percent,
        item.planned_progress,
        item.start_date,
        item.planned_end_date,
        as_of,
    )

    # Count all tasks (including subtasks) under this item for display purposes
    all_item_tasks = [t for t in phase_tasks if t.item_id == item.id]
    total_task_count = len(all_item_tasks)
    root_task_count = len(root_tasks)

    return {
        'key': f'item-{item.id}',
        'node_type': 'item',
        'entity_id': item.id,
        'name': item.name,
        'depth': depth,
        'is_summary': True,
        'show_gantt_bar': False,
        # Only mark as rollup if there are actual tasks to roll up from
        'is_rollup': root_task_count > 0,
        'task_count': root_task_count,       # root tasks only
        'total_task_count': total_task_count, # all tasks incl. subtasks
        'start_date': item.start_date.isoformat() if item.start_date else None,
        'finish_date': item.planned_end_date.isoformat() if item.planned_end_date else None,
        'status': item.status,
        'weight': item.weight,
        'planned_effort': None,
        'weight_override': False,
        'assignees': '',
        'phase_id': phase_id,
        'item_id': item.id,
        'parent_task_id': None,
        'is_critical': False,
        'baseline_start': None,
        'baseline_finish': None,
        **metrics,
        'children': children,
    }


def _build_virtual_item_node(
    phase_id: int,
    tasks: List[ProjectTask],
    subtasks_by_parent: Dict[int, List[ProjectTask]],
    depth: int,
    as_of: date,
    staffing_by_task: Optional[Dict[int, List]] = None,
) -> dict:
    children = [
        _build_task_node(t, subtasks_by_parent, depth + 1, as_of, staffing_by_task)
        for t in tasks
    ]
    if children:
        from app.services.project_progress import rollup_planned_progress, rollup_progress
        progress = rollup_progress(children)
        planned = rollup_planned_progress(children)
    else:
        progress, planned = 0, 0
    metrics = _node_metrics(progress, planned, None, None, as_of)

    return {
        'key': f'{UNASSIGNED_ITEM_KEY}-phase-{phase_id}',
        'node_type': 'virtual',
        'entity_id': None,
        'name': 'Chưa phân hạng mục',
        'depth': depth,
        'is_summary': True,
        'show_gantt_bar': False,
        'is_rollup': True,
        'start_date': None,
        'finish_date': None,
        'status': '',
        'weight': None,
        'planned_effort': None,
        'weight_override': False,
        'assignees': '',
        'phase_id': phase_id,
        'item_id': None,
        'parent_task_id': None,
        'is_critical': False,
        'baseline_start': None,
        'baseline_finish': None,
        **metrics,
        'children': children,
    }


def _build_phase_node(
    phase,
    all_tasks: List[ProjectTask],
    subtasks_by_parent: Dict[int, List[ProjectTask]],
    depth: int,
    as_of: date,
    staffing_by_task: Optional[Dict[int, List]] = None,
) -> dict:
    phase_tasks = [t for t in all_tasks if t.phase_id == phase.id]
    items = sorted(phase.items.all(), key=lambda i: i.order or 0)
    children = [
        _build_item_node(item, phase.id, phase_tasks, subtasks_by_parent, depth + 1, as_of, staffing_by_task)
        for item in items
    ]
    orphan = [t for t in phase_tasks if not t.item_id and not t.parent_task_id]
    if orphan:
        children.append(
            _build_virtual_item_node(phase.id, orphan, subtasks_by_parent, depth + 1, as_of, staffing_by_task)
        )
    metrics = _node_metrics(
        phase.progress_percent,
        phase.planned_progress,
        phase.start_date,
        phase.planned_end_date,
        as_of,
    )

    return {
        'key': f'phase-{phase.id}',
        'node_type': 'phase',
        'entity_id': phase.id,
        'name': phase.name,
        'depth': depth,
        'is_summary': True,
        'show_gantt_bar': True,
        'is_rollup': True,
        'start_date': phase.start_date.isoformat() if phase.start_date else None,
        'finish_date': phase.planned_end_date.isoformat() if phase.planned_end_date else None,
        'status': phase.status,
        'weight': phase.weight,
        'planned_effort': None,
        'weight_override': False,
        'assignees': '',
        'phase_id': phase.id,
        'item_id': None,
        'parent_task_id': None,
        'is_critical': False,
        'baseline_start': None,
        'baseline_finish': None,
        **metrics,
        'children': children,
    }


def build_wbs_tree(
    project_id: int,
    as_of: Optional[date] = None,
    include_baseline: bool = False,
    include_critical: bool = False,
) -> dict:
    """
    Build WBS tree JSON from persisted rollup data.

    `include_critical=False` by default — CPM is an expensive O(nodes+deps)
    operation and is only needed when the user explicitly requests the critical
    path view. Pass include_critical=True or use the `?include_critical=1`
    query param in the API to enable it.
    """
    as_of = as_of or date.today()
    project = Project.objects.select_related('project_manager', 'active_baseline').prefetch_related(
        'phases__items',
    ).get(pk=project_id)

    baseline_map = {}
    if include_baseline and project.active_baseline_id:
        from app.services.project_baseline import load_baseline_map
        baseline_map = load_baseline_map(project.active_baseline_id)

    critical_keys: set = set()
    float_by_key: dict = {}
    free_float_by_key: dict = {}
    cpm_dependencies: list = []
    if include_critical:
        from app.services.project_critical_path import compute_critical_path
        cpm = compute_critical_path(project_id)
        critical_keys = cpm.critical_keys
        float_by_key = {a.key: a.total_float for a in cpm.activities if a.key}
        free_float_by_key = {a.key: a.free_float for a in cpm.activities if a.key}
        cpm_dependencies = [d.to_dict() for d in cpm.critical_dependencies]

    tasks = list(
        apply_project_task_schema_hints(
            ProjectTask.objects.filter(project_id=project_id)
        ).prefetch_related(
            'assignments__user',
        )
    )
    staffing_by_task = None
    if project_daily_staffing_table_ready():
        from app.services.project_task_daily_staffing import load_staffing_rows_by_task
        staffing_by_task = load_staffing_rows_by_task(project_id, read_only=True)

    subtasks_by_parent: Dict[int, List[ProjectTask]] = defaultdict(list)
    for t in tasks:
        if t.parent_task_id:
            subtasks_by_parent[t.parent_task_id].append(t)

    root_tasks = [t for t in tasks if not t.parent_task_id]
    phases = sorted(project.phases.all(), key=lambda p: p.order or 0)
    phase_nodes = [
        _build_phase_node(phase, tasks, subtasks_by_parent, 1, as_of, staffing_by_task)
        for phase in phases
    ]

    orphan_root = [t for t in root_tasks if not t.phase_id]
    if orphan_root:
        from app.services.project_progress import rollup_planned_progress, rollup_progress
        orphan_children = [
            _build_task_node(t, subtasks_by_parent, 2, as_of, staffing_by_task)
            for t in orphan_root
        ]
        progress = rollup_progress(orphan_children)
        planned = rollup_planned_progress(orphan_children)
        metrics = _node_metrics(progress, planned, None, None, as_of)
        phase_nodes.append({
            'key': UNASSIGNED_PHASE_KEY,
            'node_type': 'virtual',
            'entity_id': None,
            'name': 'Chưa phân giai đoạn',
            'depth': 1,
            'is_summary': True,
            'show_gantt_bar': False,
            'is_rollup': True,
            'start_date': None,
            'finish_date': None,
            'status': '',
            'weight': None,
            'planned_effort': None,
            'weight_override': False,
            'assignees': '',
            'phase_id': None,
            'item_id': None,
            'parent_task_id': None,
            'is_critical': False,
            'baseline_start': None,
            'baseline_finish': None,
            **metrics,
            'children': orphan_children,
        })

    pm_name = ''
    if project.project_manager:
        pm_name = project.project_manager.full_name or project.project_manager.username

    project_metrics = _node_metrics(
        project.overall_progress,
        project.planned_progress,
        project.start_date,
        project.planned_end_date,
        as_of,
    )
    proj_start = project.start_date
    proj_finish = project.planned_end_date
    if not proj_start or not proj_finish:
        roll_min, roll_max = _rollup_dates_from_children(phase_nodes)
        if not proj_start and roll_min:
            proj_start = roll_min
        if not proj_finish and roll_max:
            proj_finish = roll_max
    if proj_start or proj_finish:
        project_metrics = _node_metrics(
            project.overall_progress,
            project.planned_progress,
            proj_start,
            proj_finish,
            as_of,
        )

    tree = {
        'key': f'project-{project.id}',
        'node_type': 'project',
        'entity_id': project.id,
        'name': project.name,
        'depth': 0,
        'is_summary': True,
        'show_gantt_bar': bool(proj_start or proj_finish),
        'is_rollup': True,
        'start_date': proj_start.isoformat() if proj_start else None,
        'finish_date': proj_finish.isoformat() if proj_finish else None,
        'status': project.status,
        'weight': None,
        'planned_effort': None,
        'weight_override': False,
        'assignees': pm_name,
        'phase_id': None,
        'item_id': None,
        'parent_task_id': None,
        'is_critical': False,
        'baseline_start': None,
        'baseline_finish': None,
        **project_metrics,
        'children': phase_nodes,
    }
    _enrich_tree_node(
        tree, baseline_map, critical_keys, float_by_key, free_float_by_key,
    )

    if cpm_dependencies:
        dependencies = cpm_dependencies
    else:
        deps = list(
            ProjectScheduleDependency.objects.filter(project_id=project_id).order_by('id')
        )
        dependencies = [
            {
                'id': d.id,
                'predecessor_type': d.predecessor_type,
                'predecessor_id': d.predecessor_id,
                'successor_type': d.successor_type,
                'successor_id': d.successor_id,
                'dependency_type': d.dependency_type,
                'lag_days': d.lag_days,
                'is_critical': False,
                'link_slack': None,
            }
            for d in deps
        ]

    return {
        'project_id': project.id,
        'schedule_mode': getattr(project, 'schedule_mode', 'manual'),
        'active_baseline_id': project.active_baseline_id,
        'critical_count': len(critical_keys),
        'as_of': as_of.isoformat(),
        'tree': tree,
        'dependencies': dependencies,
        'generated_at': timezone.now().isoformat(),
        'version': project.version,
    }
