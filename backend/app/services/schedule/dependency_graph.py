"""Dependency DAG — cycle detection (backend mandatory before save)."""
from __future__ import annotations

from collections import defaultdict
from typing import Dict, Iterable, List, Optional, Sequence, Set

from app.models import ProjectScheduleDependency
from app.services.schedule.entity_ref import EntityRef


def build_adjacency(
    dependencies: Iterable[ProjectScheduleDependency],
) -> Dict[str, List[str]]:
    graph: Dict[str, List[str]] = defaultdict(list)
    for dep in dependencies:
        pred = EntityRef(dep.predecessor_type, dep.predecessor_id).key()
        succ = EntityRef(dep.successor_type, dep.successor_id).key()
        graph[pred].append(succ)
    return graph


def find_path(graph: Dict[str, List[str]], start: str, target: str) -> Optional[List[str]]:
    """DFS — return path start → target if exists."""
    stack = [(start, [start])]
    visited: Set[str] = set()
    while stack:
        node, path = stack.pop()
        if node == target:
            return path
        if node in visited:
            continue
        visited.add(node)
        for nxt in graph.get(node, []):
            if nxt not in path:
                stack.append((nxt, path + [nxt]))
    return None


def would_create_cycle(
    existing: Sequence[ProjectScheduleDependency],
    predecessor: EntityRef,
    successor: EntityRef,
) -> Optional[List[str]]:
    """
    Adding pred → succ creates a cycle if succ can already reach pred.
    Returns cycle path or None.
    """
    if predecessor.key() == successor.key():
        return [predecessor.key(), successor.key()]

    graph = build_adjacency(existing)
    graph[predecessor.key()].append(successor.key())

    path = find_path(graph, successor.key(), predecessor.key())
    if path:
        return path + [successor.key()]
    return None


def validate_no_cycle_for_project(
    project_id: int,
    predecessor: EntityRef,
    successor: EntityRef,
    exclude_id: Optional[int] = None,
) -> Optional[List[str]]:
    qs = ProjectScheduleDependency.objects.filter(project_id=project_id)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    return would_create_cycle(list(qs), predecessor, successor)


def successors_of(
    dependencies: Sequence[ProjectScheduleDependency],
    entity: EntityRef,
) -> List[ProjectScheduleDependency]:
    return [
        d for d in dependencies
        if d.predecessor_type == entity.entity_type and d.predecessor_id == entity.entity_id
    ]
