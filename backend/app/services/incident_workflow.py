"""
Incident 3-step workflow helpers.

Incident is the source of truth for schedule/dashboard.
PersonnelTask(work_type='incident') is a synced projection for /assignments/list.
Daily staffing stays on the linked PersonnelTask (reuse existing grid/API).
"""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Iterable, List, Optional, Sequence

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from app.models import (
    Incident,
    IncidentAssignment,
    IncidentTransfer,
    PersonnelTask,
    User,
    UserBuildingAssignment,
)


ACTIVE_PT_STATUSES = ('active', 'in_progress', 'assigned', 'pending')
TERMINAL_INCIDENT = ('resolved', 'closed')


def parse_execution_datetime(raw, *, default_now: bool = True) -> Optional[datetime]:
    if not raw:
        return timezone.now() if default_now else None
    if isinstance(raw, datetime):
        return timezone.make_aware(raw) if timezone.is_naive(raw) else raw
    try:
        dt = datetime.fromisoformat(str(raw).replace('Z', '+00:00'))
    except (TypeError, ValueError):
        return timezone.now() if default_now else None
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def normalize_user_ids(raw) -> List[int]:
    if raw is None:
        return []
    if isinstance(raw, str):
        raw = [x.strip() for x in raw.split(',') if x.strip()]
    if not isinstance(raw, (list, tuple, set)):
        raw = [raw]
    out: List[int] = []
    seen = set()
    for item in raw:
        try:
            uid = int(item)
        except (TypeError, ValueError):
            continue
        if uid in seen:
            continue
        seen.add(uid)
        out.append(uid)
    return out


def get_linked_personnel_task(incident: Incident) -> Optional[PersonnelTask]:
    return (
        PersonnelTask.objects.filter(incident=incident, work_type='incident')
        .exclude(status__in=['cancelled', 'deleted', 'inactive'])
        .order_by('-id')
        .first()
    )


def _ensure_incident_assignments(
    incident: Incident,
    user_ids: Sequence[int],
    *,
    force_completed: bool = False,
) -> None:
    """Keep IncidentAssignment in sync with pool (active = assigned/in_progress)."""
    ids = list(user_ids or [])
    if not ids:
        IncidentAssignment.objects.filter(
            incident=incident,
            status__in=['assigned', 'in_progress'],
        ).update(status='completed', completed_at=timezone.now())
        return

    IncidentAssignment.objects.filter(
        incident=incident,
        status__in=['assigned', 'in_progress'],
    ).exclude(user_id__in=ids).update(status='completed', completed_at=timezone.now())

    target_status = 'completed' if force_completed else 'assigned'
    now = timezone.now()

    for uid in ids:
        existing = (
            IncidentAssignment.objects.filter(incident=incident, user_id=uid)
            .order_by('-id')
            .first()
        )
        if force_completed:
            if existing:
                if existing.status != 'completed':
                    existing.status = 'completed'
                    existing.completed_at = existing.completed_at or now
                    existing.save(update_fields=['status', 'completed_at'])
                continue
            IncidentAssignment.objects.create(
                incident=incident,
                user_id=uid,
                status='completed',
                completed_at=now,
            )
            continue

        if existing and existing.status in ('assigned', 'in_progress'):
            continue
        if existing and existing.status == 'completed':
            existing.status = 'assigned'
            existing.completed_at = None
            existing.assigned_at = now
            existing.save(update_fields=['status', 'completed_at', 'assigned_at'])
            continue
        IncidentAssignment.objects.create(
            incident=incident,
            user_id=uid,
            status=target_status,
        )


def _sync_uba_pool(task: PersonnelTask, user_ids: Sequence[int]) -> None:
    ids = list(user_ids or [])
    UserBuildingAssignment.objects.filter(
        personnel_task=task, status='active'
    ).exclude(user_id__in=ids).update(status='inactive')

    for uid in ids:
        row = (
            UserBuildingAssignment.objects.filter(personnel_task=task, user_id=uid)
            .order_by('-id')
            .first()
        )
        if row:
            row.status = 'active'
            row.building = task.building
            row.save(update_fields=['status', 'building'])
        else:
            UserBuildingAssignment.objects.create(
                personnel_task=task,
                user_id=uid,
                building=task.building,
                status='active',
            )


@transaction.atomic
def upsert_personnel_task_from_incident(
    incident: Incident,
    *,
    leader: Optional[User] = None,
    user_ids: Optional[Sequence[int]] = None,
    execution_start: Optional[datetime] = None,
    execution_end: Optional[datetime] = None,
    description_extra: str = '',
    days: Optional[list] = None,
    created_by: Optional[User] = None,
) -> PersonnelTask:
    """Create/update linked Công việc sự cố from Incident assign step."""
    leader = leader or incident.leader
    start = execution_start or incident.execution_start or timezone.now()
    end = execution_end if execution_end is not None else incident.execution_end
    # Pool NV chỉ lấy từ lưới ngày / user_ids — KHÔNG tự ghép Người phụ trách
    pool = normalize_user_ids(
        user_ids if user_ids is not None else (incident.assigned_user_ids or [])
    )

    desc_parts = [incident.title or 'Sự cố']
    if incident.error_description:
        desc_parts.append(str(incident.error_description)[:200])
    if description_extra:
        desc_parts.append(description_extra)
    task_description = ' | '.join(desc_parts)

    task = get_linked_personnel_task(incident)
    keep_completed = incident.status in TERMINAL_INCIDENT
    if task:
        task.leader = leader
        task.execution_date = start
        task.end_date = end
        task.system_type = incident.system_type or task.system_type
        task.building = incident.building or task.building
        task.description = task_description
        if keep_completed:
            if task.status not in ('completed', 'cancelled'):
                task.status = 'completed'
        elif task.status in ('completed', 'cancelled'):
            task.status = 'in_progress'
        elif task.status not in ACTIVE_PT_STATUSES:
            task.status = 'in_progress'
        task.save()
    else:
        task = PersonnelTask.objects.create(
            building=incident.building,
            incident=incident,
            work_type='incident',
            system_type=incident.system_type,
            execution_date=start,
            end_date=end,
            leader=leader,
            description=task_description,
            status='completed' if keep_completed else 'in_progress',
            from_execution_plan=False,
        )

    _sync_uba_pool(task, pool)

    if days is not None or user_ids is not None:
        from app.services.personnel_task_daily_staffing import apply_days_or_seed_from_user_ids

        apply_days_or_seed_from_user_ids(
            task,
            days=days if isinstance(days, list) else None,
            user_ids=pool,
            created_by=created_by,
            role='',
        )

    return task


ASSIGN_STATUSES = frozenset({'pending', 'in_progress'})


@transaction.atomic
def assign_incident_work(
    incident: Incident,
    *,
    leader_id: int,
    execution_start=None,
    execution_end=None,
    user_ids: Optional[Iterable[int]] = None,
    days: Optional[list] = None,
    reason: str = '',
    work_progress: str = '',
    status: str = 'pending',
    actor: Optional[User] = None,
) -> dict:
    """Bước 2 — Phân công: set leader/dates/pool + trạng thái chờ/đang xử lý.

    Cho phép cập nhật lại thông tin phân công khi sự cố đã resolved/closed
    (sửa sau khi hoàn tất) — khi đó giữ nguyên trạng thái hoàn thành/đóng.
    """
    is_terminal = incident.status in TERMINAL_INCIDENT

    try:
        leader = User.objects.get(id=int(leader_id))
    except (TypeError, ValueError, User.DoesNotExist) as exc:
        raise ValidationError({'leader_id': 'Người phụ trách không hợp lệ'}) from exc

    from app.services.terminate_assignment_cutover import assert_users_assignable

    assert_users_assignable([leader.id], field='leader_id')

    start = parse_execution_datetime(execution_start, default_now=True)
    end = parse_execution_datetime(execution_end, default_now=False) if execution_end else None
    if end is not None and start is not None and end < start:
        raise ValidationError({'execution_end': 'Thời gian kết thúc phải sau thời gian bắt đầu'})
    # Nhân viên = pool từ lưới ngày (có thể gồm cả Người phụ trách nếu họ cũng đi thực hiện)
    pool = normalize_user_ids(user_ids)
    # Bổ sung NV từ days — phòng payload chỉ gửi days
    if isinstance(days, list) and days:
        from app.services.personnel_task_daily_staffing import _parse_day_assignments
        seen = set(pool)
        for entry in days:
            try:
                for uid, _shift in _parse_day_assignments(entry, default_shift='full'):
                    if uid in seen:
                        continue
                    seen.add(uid)
                    pool.append(uid)
            except (TypeError, ValueError, ValidationError):
                continue

    if pool:
        assert_users_assignable(pool, field='user_ids')

    if is_terminal:
        # Không mở lại phiếu đã hoàn thành/đóng khi chỉ sửa phân công
        next_status = incident.status
    else:
        next_status = str(status or 'pending').strip()
        if next_status == 'transferred':
            next_status = 'pending'
        if next_status not in ASSIGN_STATUSES:
            raise ValidationError({
                'status': 'Trạng thái phân công phải là "Chờ thực hiện" hoặc "Đang làm"',
            })

    prev_leader_id = incident.leader_id
    incident.leader = leader
    incident.execution_start = start
    incident.execution_end = end
    incident.assigned_user_ids = pool
    if not incident.started_at:
        incident.started_at = timezone.now()
    incident.status = next_status
    incident.save(
        update_fields=[
            'leader',
            'execution_start',
            'execution_end',
            'assigned_user_ids',
            'started_at',
            'status',
            'updated_at',
        ]
    )

    _ensure_incident_assignments(incident, pool, force_completed=is_terminal)

    # Audit trail (tái dụng IncidentTransfer làm lịch sử phân công)
    if prev_leader_id != leader.id or reason or work_progress:
        from_user = None
        if prev_leader_id:
            from_user = User.objects.filter(id=prev_leader_id).first()
        if from_user is None and actor and getattr(actor, 'is_authenticated', False):
            from_user = actor
        IncidentTransfer.objects.create(
            incident=incident,
            from_user=from_user,
            to_user=leader,
            reason=reason or 'Phân công xử lý sự cố',
            work_progress=work_progress or None,
        )

    extra = []
    if reason:
        extra.append(f'Phân công: {reason}')
    if work_progress:
        extra.append(f'Tiến độ: {work_progress}')

    task = upsert_personnel_task_from_incident(
        incident,
        leader=leader,
        user_ids=pool,
        execution_start=start,
        execution_end=end,
        description_extra=' | '.join(extra),
        days=days,
        created_by=actor if actor and getattr(actor, 'is_authenticated', False) else None,
    )

    try:
        from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version

        bump_dashboard_schedule_cache_version()
    except Exception:
        pass

    return {
        'incident_id': incident.id,
        'personnel_task_id': task.id,
        'leader_id': leader.id,
        'leader_name': getattr(leader, 'full_name', None) or leader.username,
        'execution_start': start.isoformat() if start else None,
        'execution_end': end.isoformat() if end else None,
        'assigned_user_ids': pool,
        'status': incident.status,
    }


@transaction.atomic
def complete_incident_work(
    incident: Incident,
    *,
    solution: str = '',
    root_cause: str = '',
    status: str = 'resolved',
    confirmation_pdf=None,
    execution_end=None,
    set_execution_end_now: bool = False,
    actor: Optional[User] = None,
) -> Incident:
    """Bước 3 — Kết quả. PDF optional; solution khuyến nghị.

    set_execution_end_now / execution_end: ghi Thời gian kết thúc (vd. xác nhận nhanh từ danh sách).
    """
    if status not in ('resolved', 'closed'):
        raise ValidationError({'status': 'Trạng thái kết quả phải là resolved hoặc closed'})

    notes = (solution or '').strip()
    if not notes and not (incident.solution or '').strip():
        # Cho phép hoàn tất nhanh — mặc định ngắn nếu chưa có kết quả
        notes = 'Đã xử lý'

    if notes:
        incident.solution = notes
    if root_cause is not None and str(root_cause).strip():
        incident.root_cause = str(root_cause).strip()

    now = timezone.now()
    incident.status = status
    if not incident.resolved_at:
        incident.resolved_at = now
    if status == 'closed':
        incident.closed_at = now

    update_fields = [
        'solution',
        'root_cause',
        'status',
        'resolved_at',
        'closed_at',
        'updated_at',
    ]

    # «Hoàn thành lúc» (services/work_completion.py, 2026-11-13): giờ người dùng nhập được giữ (≤ bây giờ,
    # ≥ giờ bắt đầu); không nhập (kể cả set_execution_end_now cũ = «xác nhận nhanh») → signal đặt giờ sớm hơn
    # giữa bây giờ và giờ kết thúc kế hoạch — xác nhận trễ không kéo dài lưới.
    end_dt = None
    if execution_end not in (None, ''):
        end_dt = parse_execution_datetime(execution_end, default_now=False)
    if end_dt is not None and incident.execution_end and end_dt == incident.execution_end:
        # Form «Kết quả» gửi lại giờ kết thúc kế hoạch không đổi = không nhập giờ → luật mặc định
        end_dt = None
    if end_dt is not None:
        if incident.execution_start and end_dt < incident.execution_start:
            raise ValidationError({'execution_end': 'Thời gian kết thúc phải sau thời gian bắt đầu'})
        if end_dt > now + timedelta(minutes=5):
            raise ValidationError({'execution_end': 'Giờ hoàn thành không được sau thời điểm hiện tại'})
        incident.execution_end = end_dt
        update_fields.append('execution_end')

    if confirmation_pdf is not None:
        from app.serializers import validate_pdf_upload

        try:
            validate_pdf_upload(confirmation_pdf)
        except ValidationError as exc:
            raise ValidationError({'customer_confirmation_pdf': exc.detail}) from None
        incident.customer_confirmation_pdf = confirmation_pdf
        update_fields.append('customer_confirmation_pdf')

    incident.save(update_fields=update_fields)
    # Giờ hoàn thành thực tế do signal work_completion đặt lên instance
    end_dt = incident.execution_end or end_dt

    IncidentAssignment.objects.filter(
        incident=incident,
        status__in=['assigned', 'in_progress'],
    ).update(status='completed', completed_at=now)

    task = get_linked_personnel_task(incident)
    if task and task.status not in ('completed', 'cancelled'):
        task_update = ['status', 'updated_at']
        if notes:
            task.phuong_an_khac_phuc = notes
            task_update.append('phuong_an_khac_phuc')
        task.status = 'completed'
        if end_dt is not None:
            task.end_date = end_dt
            task_update.append('end_date')
        task.save(update_fields=task_update)

    try:
        from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version

        bump_dashboard_schedule_cache_version()
    except Exception:
        pass

    return incident


@transaction.atomic
def sync_incident_from_personnel_task(task: PersonnelTask) -> Optional[Incident]:
    """
    Reverse sync: Công việc sự cố → Sự cố (leader + nhân viên + thời gian).
    Không ghi đè phiếu đã đóng/hoàn thành.
    """
    if not task or task.work_type != 'incident' or not task.incident_id:
        return None

    incident = Incident.objects.select_for_update().filter(pk=task.incident_id).first()
    if not incident or incident.status in TERMINAL_INCIDENT:
        return None

    pool = list(
        UserBuildingAssignment.objects.filter(
            personnel_task=task,
            status='active',
        ).values_list('user_id', flat=True)
    )
    # Deduplicate preserving order
    seen = set()
    pool = [u for u in pool if not (u in seen or seen.add(u))]

    changed = []
    if task.leader_id and incident.leader_id != task.leader_id:
        incident.leader_id = task.leader_id
        changed.append('leader_id')
    if task.execution_date and incident.execution_start != task.execution_date:
        incident.execution_start = task.execution_date
        changed.append('execution_start')
    if task.end_date != incident.execution_end:
        incident.execution_end = task.end_date
        changed.append('execution_end')
    if list(incident.assigned_user_ids or []) != pool:
        incident.assigned_user_ids = pool
        changed.append('assigned_user_ids')

    if incident.status == 'open' and (task.leader_id or pool):
        incident.status = 'pending'
        changed.append('status')
        if not incident.started_at:
            incident.started_at = timezone.now()
            changed.append('started_at')

    if changed:
        changed.append('updated_at')
        incident.save(update_fields=changed)
        _ensure_incident_assignments(incident, pool or ([task.leader_id] if task.leader_id else []))

    return incident
