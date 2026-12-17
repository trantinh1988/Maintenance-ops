"""
Django signals for project module — trigger backend rollup on task/phase/item changes.

Recalculate strategy:
- Uses transaction.on_commit() so rollup always runs AFTER the saving transaction
  commits, never on in-flight state. This prevents reading partial writes.
- bulk_update inside recalculate_project() does NOT fire post_save signals,
  so there is no recursive loop.
- Sprint 3: task edits schedule incremental rollup (seed_task_id); phase/item
  structural changes force a full recalculate.
- Multi-worker note: with multiple Gunicorn/uWSGI workers each worker handles its
  own on_commit callbacks independently. For fully cross-process deduplication,
  upgrade to Celery task: `recalculate_project.apply_async(args=[project_id],
  task_id=f'recalc-{project_id}', countdown=1)` with `CELERY_TASK_ACKS_LATE=True`.
"""
import logging

from django.db import connection, transaction
from django.db.models.signals import post_delete, post_save, pre_delete
from django.dispatch import receiver

logger = logging.getLogger(__name__)


def _bump_dashboard_schedule():
    try:
        from app.services.dashboard_schedule_cache import bump_dashboard_schedule_cache_version

        bump_dashboard_schedule_cache_version()
    except Exception:
        logger.debug('[dashboard schedule] cache bump skipped', exc_info=True)


def _schedule_dashboard_schedule_bump():
    transaction.on_commit(_bump_dashboard_schedule)


# Dashboard (/dashboard/overview/): mọi model góp số vào thẻ → làm hết hạn cache ngay sau commit.
# Lưới phân công lưu bằng bulk_create (không có signal) nên các hàm bulk_set_* tự gọi mark_dashboard_changed.
DASHBOARD_SOURCE_MODELS = (
    'app.Incident', 'app.Repair', 'app.PersonnelTask', 'app.Project', 'app.ProjectTask',
    'app.ConstructionWork', 'app.Timesheet', 'app.LeaveRequest',
    'app.OvertimeRecord', 'app.Building', 'app.MaintenanceSchedule',
    # Ảnh hiện trường / «Đã làm ngày này» hiện trên lịch hôm nay (field_presence)
    'app.WorkPhoto', 'app.WorkDailyNote',
    # Ô Tăng ca: việc «chỉ OT» hiện ở Việc hôm nay / Đội kỹ thuật hôm nay
    'app.OvertimePlanCell',
)


def dashboard_source_changed(sender, **kwargs):
    from app.services.dashboard_schedule_cache import mark_dashboard_changed

    mark_dashboard_changed()


for _model in DASHBOARD_SOURCE_MODELS:
    post_save.connect(dashboard_source_changed, sender=_model, dispatch_uid=f'dashboard_save_{_model}')
    post_delete.connect(dashboard_source_changed, sender=_model, dispatch_uid=f'dashboard_delete_{_model}')


def _run_recalculate(project_id: int, seed_task_id: int | None = None) -> None:
    """Execute project rollup — called via on_commit after DB transaction commits."""
    try:
        from app.models import Project
        from app.services.project_rollup import recalculate_project

        if not Project.objects.filter(pk=project_id).exists():
            return
        recalculate_project(project_id, seed_task_id=seed_task_id)
    except Exception as exc:
        logger.exception('[project signals] recalculate failed project=%s: %s', project_id, exc)


def _schedule_recalculate(project_id: int, seed_task_id: int | None = None) -> None:
    """
    Register a post-commit recalculate for project_id (idempotent per connection).

    seed_task_id=None → full recalculate (phase/item/structure).
    seed_task_id set → incremental; multiple distinct seeds in one txn → full.
    """
    if not project_id:
        return
    pending = getattr(connection, '_pm_recalc_pending', None)
    if pending is None:
        pending = {}
        connection._pm_recalc_pending = pending

    entry = pending.get(project_id)
    if entry is not None and entry['scheduled'] and not _callback_pending(entry.get('callback')):
        # Giao dịch trước đã rollback nên callback bị hủy mà không chạy — bỏ đăng ký cũ,
        # nếu không dự án sẽ không bao giờ được tính lại trên thread này.
        entry = None
    if entry is None:
        entry = {'seeds': set(), 'full': False, 'scheduled': False, 'callback': None}
        pending[project_id] = entry

    if seed_task_id is None:
        entry['full'] = True
    else:
        entry['seeds'].add(seed_task_id)

    if entry['scheduled']:
        return
    entry['scheduled'] = True

    def _run_and_clear():
        info = pending.pop(project_id, None)
        if not info:
            return
        if info['full'] or len(info['seeds']) != 1:
            _run_recalculate(project_id, seed_task_id=None)
        else:
            _run_recalculate(project_id, seed_task_id=next(iter(info['seeds'])))

    entry['callback'] = _run_and_clear
    transaction.on_commit(_run_and_clear)


def _callback_pending(callback) -> bool:
    """Callback còn trong hàng đợi on_commit của giao dịch hiện tại (chưa chạy, chưa bị rollback hủy)."""
    if callback is None:
        return False
    return any(item[1] is callback for item in getattr(connection, 'run_on_commit', []) or [])


@receiver(post_save, sender='app.ProjectTask')
def project_task_post_save(sender, instance, created, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if kwargs.get('raw'):
        return
    try:
        with transaction.atomic():
            from app.services.project_task_daily_staffing import prune_task_daily_staffing_out_of_window

            prune_task_daily_staffing_out_of_window(instance)
    except Exception:
        logger.exception('[project signals] prune daily staffing failed task=%s', instance.id)
    if instance.project_id:
        # Create may change structure/weights broadly → full; update → incremental
        if created:
            _schedule_recalculate(instance.project_id)
        else:
            _schedule_recalculate(instance.project_id, seed_task_id=instance.id)
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.PersonnelTask')
def personnel_task_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    try:
        # Savepoint: lỗi SQL (bảng chưa migrate) không phá transaction ngoài (vd. migrate RunPython).
        with transaction.atomic():
            from app.services.personnel_task_daily_staffing import prune_task_daily_staffing_out_of_window

            prune_task_daily_staffing_out_of_window(instance)
    except Exception:
        logger.exception(
            '[personnel signals] prune daily staffing failed task=%s', instance.id
        )
    _schedule_dashboard_schedule_bump()
    _schedule_maintenance_history_bump(instance)


@receiver(post_delete, sender='app.PersonnelTask')
def personnel_task_post_delete(sender, instance, **kwargs):
    _schedule_dashboard_schedule_bump()
    _schedule_maintenance_history_bump(instance)
    if instance.work_type == 'maintenance':
        # Việc làm bù đợt nợ (khóa không ràng buộc DB): xóa việc → đợt quay lại «Nợ đợt»
        from app.services.round_debts import forget_task

        forget_task(instance.pk)


@receiver(pre_delete, sender='app.Incident')
def incident_pre_delete_cleanup(sender, instance, **kwargs):
    """Xóa sự cố → xóa luôn phiếu điều phối đi kèm (PersonnelTask work_type=incident) và lưới phân công của nó.

    Khóa PersonnelTask.incident là SET_NULL: trước đây phiếu điều phối mồ côi vẫn giữ lưới phân công, nên lịch công tác /
    «trùng lịch» vẫn thấy sự cố đã xóa. Ô Tăng ca và phiếu OT chưa bắt đầu của sự cố cũng bỏ theo (không có khóa ngoại).
    """
    from app.models import OvertimePlanCell, OvertimeSession, PersonnelTask

    PersonnelTask.objects.filter(incident=instance, work_type='incident').delete()
    try:
        from app.services import ot_lock

        cells = OvertimePlanCell.objects.filter(source_type='incident', source_id=instance.pk)
        # Tháng đã chốt OT không sửa (ot_lock): giữ ô Tăng ca của các ngày đó làm lịch sử (2026-11-28)
        locked_ids = [cell_id for cell_id, day in cells.values_list('id', 'work_date') if ot_lock.is_day_locked(day)]
        cells.exclude(id__in=locked_ids).delete()
        OvertimeSession.objects.filter(
            source_type='incident', source_id=instance.pk, status=OvertimeSession.STATUS_PLANNED,
        ).update(status=OvertimeSession.STATUS_CANCELLED, cancel_reason='Sự cố đã bị xóa')
    except Exception:
        logger.warning('incident delete: OT cleanup skipped', exc_info=True)


_STAFF_TASK_SOURCE_MODELS = {
    'app.Repair': 'repair',
    'app.Incident': 'incident',
    'app.ConstructionWork': 'construction',
    'app.PersonnelTask': 'maintenance',
    'app.Project': 'project',
}


def _purge_staff_tasks_on_delete(sender, instance, **kwargs):
    """Xóa phiếu nguồn → xóa luôn việc của nó trên Bảng công việc.

    Trước đây việc đã xong / đã hủy của phiếu đã xóa vẫn nằm ở «Đã kết thúc» (đồng bộ chỉ quét phiếu còn tồn tại).
    """
    source_type = _STAFF_TASK_SOURCE_MODELS.get(sender._meta.label)
    if not source_type or not instance.pk:
        return
    if source_type == 'maintenance' and getattr(instance, 'work_type', None) != 'maintenance':
        return
    try:
        with transaction.atomic():
            from app.services.staff_task_service import purge_source_tasks

            purge_source_tasks(source_type, instance.pk)
    except Exception:
        logger.exception('[staff task] purge on delete failed %s#%s', source_type, instance.pk)


for _label in _STAFF_TASK_SOURCE_MODELS:
    post_delete.connect(
        _purge_staff_tasks_on_delete, sender=_label, dispatch_uid=f'staff_task_purge_{_label}',
    )


def _schedule_maintenance_history_bump(instance):
    if getattr(instance, 'work_type', None) != 'maintenance':
        return
    from app.services.list_cache import bump_maintenance_history_cache_version

    transaction.on_commit(bump_maintenance_history_cache_version)


@receiver(post_save, sender='app.UserBuildingAssignment')
@receiver(post_delete, sender='app.UserBuildingAssignment')
def personnel_assignment_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.PersonnelTaskDailyStaffing')
@receiver(post_delete, sender='app.PersonnelTaskDailyStaffing')
def personnel_daily_staffing_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.ConstructionWork')
def construction_work_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    try:
        with transaction.atomic():
            from app.services.construction_work_daily_staffing import prune_work_daily_staffing_out_of_window

            prune_work_daily_staffing_out_of_window(instance)
    except Exception:
        logger.exception(
            '[construction signals] prune daily staffing failed work=%s', instance.id
        )
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.Repair')
def repair_fit_daily_staffing(sender, instance, created, **kwargs):
    """Giờ nhận / trả đổi (kể cả tự đặt ngày trả khi hoàn thành) → ca ngày đầu / cuối của lưới về ca hợp lệ."""
    if kwargs.get('raw') or created:
        return
    try:
        with transaction.atomic():
            from app.services.repair_daily_staffing import fit_repair_daily_staffing_to_window

            fit_repair_daily_staffing_to_window(instance)
    except Exception:
        logger.exception('[repair signals] fit daily staffing failed repair=%s', instance.id)


@receiver(post_delete, sender='app.ConstructionWork')
def construction_work_post_delete(sender, instance, **kwargs):
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.ConstructionWorkAssignment')
@receiver(post_delete, sender='app.ConstructionWorkAssignment')
@receiver(post_save, sender='app.ConstructionWorkDailyStaffing')
@receiver(post_delete, sender='app.ConstructionWorkDailyStaffing')
def construction_staffing_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.Repair')
@receiver(post_delete, sender='app.Repair')
def repair_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    from app.services.list_cache import bump_repairs_cache_version

    transaction.on_commit(bump_repairs_cache_version)
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.Incident')
@receiver(post_delete, sender='app.Incident')
@receiver(post_save, sender='app.IncidentAssignment')
@receiver(post_delete, sender='app.IncidentAssignment')
def incident_changed(sender, instance, **kwargs):
    """Mọi đường ghi sự cố (API, workflow, admin) đều làm mới cache danh sách sự cố."""
    if kwargs.get('raw'):
        return
    from app.services.list_cache import bump_incidents_cache_version

    transaction.on_commit(bump_incidents_cache_version)


@receiver(post_save, sender='app.MaintenanceSchedule')
@receiver(post_delete, sender='app.MaintenanceSchedule')
@receiver(post_save, sender='app.MaintenanceCycle')
@receiver(post_delete, sender='app.MaintenanceCycle')
@receiver(post_save, sender='app.MaintenancePlan')
@receiver(post_delete, sender='app.MaintenancePlan')
@receiver(post_save, sender='app.MaintenancePlanItem')
@receiver(post_delete, sender='app.MaintenancePlanItem')
def maintenance_plan_changed(sender, instance, **kwargs):
    """Mọi thay đổi hợp đồng / chu kỳ / kế hoạch / đợt → cache kế hoạch bảo trì hết hạn sau commit."""
    if kwargs.get('raw'):
        return
    from app.services.list_cache import bump_from_schedules_cache_version

    transaction.on_commit(bump_from_schedules_cache_version)


@receiver(post_save, sender='app.ProjectTaskDailyStaffing')
@receiver(post_delete, sender='app.ProjectTaskDailyStaffing')
def project_daily_staffing_changed(sender, instance, **kwargs):
    if kwargs.get('raw'):
        return
    _schedule_dashboard_schedule_bump()


@receiver(post_delete, sender='app.ProjectTask')
def project_task_post_delete(sender, instance, **kwargs):
    if getattr(instance, '_skip_recalculate', False):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)  # structure change → full
    _schedule_dashboard_schedule_bump()


@receiver(post_save, sender='app.ProjectPhase')
def project_phase_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_save, sender='app.ProjectItem')
def project_item_post_save(sender, instance, created, **kwargs):
    if kwargs.get('raw'):
        return
    if instance.phase_id:
        from app.models import ProjectPhase
        project_id = ProjectPhase.objects.filter(pk=instance.phase_id).values_list(
            'project_id', flat=True
        ).first()
        if project_id:
            _schedule_recalculate(project_id)


@receiver(post_delete, sender='app.ProjectPhase')
def project_phase_post_delete(sender, instance, **kwargs):
    if instance.project_id:
        _schedule_recalculate(instance.project_id)


@receiver(post_delete, sender='app.ProjectItem')
def project_item_post_delete(sender, instance, **kwargs):
    if not instance.phase_id:
        return
    from app.models import ProjectPhase
    project_id = ProjectPhase.objects.filter(pk=instance.phase_id).values_list(
        'project_id', flat=True
    ).first()
    if project_id:
        _schedule_recalculate(project_id)


# ── Người phụ trách: quy tài khoản đăng nhập về hồ sơ nhân viên đã liên kết ──
def _leader_to_staff_profile(sender, instance, **kwargs):
    leader_id = getattr(instance, 'leader_id', None)
    if not leader_id:
        return
    from app.models import User

    profile_id = User.objects.filter(pk=leader_id).values_list('staff_profile_id', flat=True).first()
    if profile_id:
        instance.leader_id = profile_id


def _project_lead_to_staff_profile(sender, instance, **kwargs):
    """Phụ trách dự án (Project.project_manager) cũng là một nhân viên như người phụ trách
    các loại việc khác: tài khoản đăng nhập có liên kết hồ sơ thì lưu hồ sơ. Quyền / phạm vi
    so theo `task_subject_ids` nên tài khoản và hồ sơ vẫn là một người."""
    if kwargs.get('raw'):
        return
    lead_id = getattr(instance, 'project_manager_id', None)
    if not lead_id:
        return
    from app.models import User

    profile_id = User.objects.filter(pk=lead_id).values_list('staff_profile_id', flat=True).first()
    if profile_id:
        instance.project_manager_id = profile_id


def _person_lists_to_profiles(sender, instance, **kwargs):
    """Danh sách người làm (JSON id) và khóa người của các bản ghi gắn nhân viên: tài khoản đăng nhập
    → hồ sơ nhân viên (services/people). Lưu bằng bulk_create không qua đây — các hàm lưu lưới tự quy đổi."""
    if kwargs.get('raw'):
        return
    from app.services.people import PERSON_FK_FIELDS, PERSON_LIST_FIELDS, person_ids, to_person_list

    name = sender.__name__
    for field in PERSON_LIST_FIELDS.get(name, ()):
        value = getattr(instance, field, None)
        if isinstance(value, list) and value:
            setattr(instance, field, to_person_list(value))
    fk_fields = PERSON_FK_FIELDS.get(name, ())
    if fk_fields:
        wanted = {getattr(instance, f'{field}_id', None) for field in fk_fields} - {None}
        mapping = person_ids(wanted)
        for field in fk_fields:
            current = getattr(instance, f'{field}_id', None)
            if current and mapping.get(current, current) != current:
                setattr(instance, f'{field}_id', mapping[current])


def _connect_leader_normalizer():
    from django.db.models.signals import pre_save
    from app.models import ConstructionWork, Incident, PersonnelTask, Project, Repair, WarrantyProject

    for model in (Incident, Repair, PersonnelTask, ConstructionWork, WarrantyProject):
        pre_save.connect(
            _leader_to_staff_profile, sender=model,
            dispatch_uid=f'leader_to_staff_profile_{model.__name__}',
        )
    pre_save.connect(
        _project_lead_to_staff_profile, sender=Project,
        dispatch_uid='leader_to_staff_profile_Project',
    )
    from django.apps import apps
    from app.services.people import PERSON_FK_FIELDS, PERSON_LIST_FIELDS

    for model_name in set(PERSON_LIST_FIELDS) | set(PERSON_FK_FIELDS):
        pre_save.connect(
            _person_lists_to_profiles, sender=apps.get_model('app', model_name),
            dispatch_uid=f'person_lists_to_profiles_{model_name}',
        )


_connect_leader_normalizer()


# ── Nghỉ việc / ngừng hoạt động: gỡ liên kết Telegram (không còn nhận việc, không bấm nút được) ──
@receiver(post_save, sender='app.User')
def unlink_zalo_when_inactive(sender, instance, **kwargs):
    """Nghỉ việc / ngừng hoạt động: gỡ Zalo như Telegram (services/zalo_link.py)."""
    if kwargs.get('raw'):
        return
    if not instance.is_terminated and (instance.status or '') == 'active':
        return
    user_id = instance.pk

    def _run():
        from app.models import User
        from app.services import zalo_link, zalo_service

        if not zalo_service.tables_ready():
            return
        from app.models import ZaloChat

        if not ZaloChat.objects.filter(user_id=user_id).exists():
            return
        user = User.objects.filter(pk=user_id).first()
        if user is None:
            return
        try:
            zalo_link.unlink(user, reason='nhân viên đã nghỉ việc hoặc ngừng hoạt động.')
        except Exception:
            logger.warning('zalo unlink on termination failed user=%s', user_id, exc_info=True)

    transaction.on_commit(_run)


@receiver(post_save, sender='app.User')
def unlink_telegram_when_inactive(sender, instance, **kwargs):
    if kwargs.get('raw') or not (instance.telegram_chat_id or instance.telegram_link_code):
        return
    if not instance.is_terminated and (instance.status or '') == 'active':
        return
    user_id = instance.pk

    def _run():
        from app.models import User
        from app.services.telegram_service import unlink_user

        user = User.objects.filter(pk=user_id).first()
        if user is None:
            return
        try:
            unlink_user(user, reason='nhân viên đã nghỉ việc hoặc ngừng hoạt động.')
        except Exception:
            logger.warning('telegram unlink on termination failed user=%s', user_id, exc_info=True)

    transaction.on_commit(_run)


@receiver(post_save, sender='app.WorkPhoto')
@receiver(post_save, sender='app.WorkDailyNote')
def project_task_field_started(sender, instance, **kwargs):
    """Ảnh hiện trường / «Đã làm hôm nay» của dự án → Công việc 0% có lịch ngày đó = Đang thực hiện
    (services/project_field_start.py). Lỗi không làm hỏng việc lưu ảnh / ghi chú."""
    if getattr(instance, 'source_type', None) != 'project':
        return
    if sender.__name__ == 'WorkDailyNote' and not instance.done_at:
        return
    if sender.__name__ == 'WorkPhoto' and instance.deleted_at:
        return
    project_id, work_date = instance.source_id, instance.work_date

    def _run():
        try:
            from app.services.project_field_start import mark_field_started

            mark_field_started(project_id, work_date)
        except Exception:
            logger.warning('project field-start failed project=%s', project_id, exc_info=True)

    transaction.on_commit(_run)


@receiver(post_delete, sender='app.EquipmentPhoto')
def equipment_photo_files_cleanup(sender, instance, **kwargs):
    """Xóa ảnh thiết bị (hoặc cả thiết bị) → xóa file + ảnh nhỏ trên đĩa sau khi giao dịch xong."""
    names = [f.name for f in (instance.file, instance.thumb) if f and f.name]
    if not names:
        return
    storage = instance.file.storage

    def _run():
        for name in names:
            try:
                storage.delete(name)
            except Exception:
                logger.warning('equipment photo file delete failed %s', name, exc_info=True)

    transaction.on_commit(_run)
