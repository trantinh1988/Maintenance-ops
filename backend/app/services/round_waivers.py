"""
Bỏ / gộp đợt bảo trì trễ — lộ trình D2 (người dùng chốt 2026-12-03).

Có đợt không bao giờ làm được nữa (khách đổi lịch, gộp hai đợt làm một lần, công trình tạm ngưng…)
mà vẫn nằm ở «Quá hạn» mãi. Người có quyền Sửa Kế hoạch bảo trì **đề xuất** bỏ hoặc gộp đợt đó, bắt
buộc lý do; một người khác có quyền **Xóa** Kế hoạch bảo trì **duyệt** (người đề xuất không tự duyệt,
kể cả admin). Mỗi trường hợp chủ công ty quyết trên app.

- Một dòng / (hợp đồng, số đợt) — `MaintenanceRoundWaiver`, bảng riêng, mọi đọc qua `table_ready()`.
- Chỉ đợt **Đã duyệt** có tác dụng: `apply_waivers` gắn `waived` vào đợt trong danh sách đợt của
  `from_schedules`; `maintenance_overview.schedule_states` coi đợt đó như đã xử lý (đợt kế tiếp thành
  đợt cần theo dõi), Tổng quan không tính nó vào «trễ chưa làm». Không sửa kế hoạch / việc thật.
- Chỉ đề xuất cho đợt chưa làm (không có việc trên Điều phối). Từ chối thì đề xuất lại được (ghi đè
  dòng cũ). Hủy đề xuất đang chờ: người đề xuất hoặc người duyệt. Bỏ duyệt (đưa đợt về như cũ): người
  duyệt.
- Duyệt / bỏ duyệt làm hết hạn cache đợt (`bump_from_schedules_cache_version`) và Dashboard.
"""
from __future__ import annotations

import logging

from django.utils import timezone

logger = logging.getLogger(__name__)

MODULE = 'maintenance_plans'
KIND_LABELS = {'skip': 'Bỏ đợt', 'merge': 'Gộp vào đợt sau'}
STATUS_LABELS = {'pending': 'Chờ duyệt', 'approved': 'Đã duyệt', 'rejected': 'Từ chối'}
REASON_MIN = 10


class WaiverError(Exception):
    def __init__(self, message, code='invalid', status=400):
        super().__init__(message)
        self.code = code
        self.status = status


_READY = False


def table_ready() -> bool:
    """Bảng đã migrate chưa (nhớ khi đã có — `schedule_states` gọi mỗi request)."""
    global _READY
    if _READY:
        return True
    from django.db import connection
    from app.models import MaintenanceRoundWaiver

    try:
        _READY = MaintenanceRoundWaiver._meta.db_table in connection.introspection.table_names()
    except Exception:
        # SimpleTestCase / chưa có kết nối: coi như chưa có bảng
        logger.debug('round waiver table check failed', exc_info=True)
        return False
    return _READY


def approved_map() -> dict:
    """{(schedule_id, dot): {kind, reason, by, at}} của đợt đã duyệt."""
    if not table_ready():
        return {}
    from app.models import MaintenanceRoundWaiver

    out = {}
    try:
        rows = MaintenanceRoundWaiver.objects.filter(status='approved').select_related('reviewed_by')
        for w in rows:
            out[(w.schedule_id, w.dot)] = {
                'id': w.id,
                'kind': w.kind,
                'kind_label': KIND_LABELS.get(w.kind, w.kind),
                'reason': w.reason,
                'by': getattr(w.reviewed_by, 'full_name', '') or getattr(w.reviewed_by, 'username', '') or '',
                'at': w.reviewed_at.isoformat() if w.reviewed_at else None,
            }
    except Exception:
        logger.debug('round waivers read failed', exc_info=True)
        return {}
    return out


def _int(val):
    try:
        return int(val)
    except (TypeError, ValueError):
        return 0


def apply_waivers(batches, approved=None):
    """Bản sao danh sách đợt, đợt đã duyệt bỏ / gộp mang khóa `waived`. Gọi nhiều lần không sao."""
    batches = list(batches or [])
    approved = approved_map() if approved is None else approved
    if not approved:
        return batches
    out = []
    for b in batches:
        key = (b.get('schedule_id'), _int(b.get('so_thu_tu_dot')))
        info = approved.get(key)
        if info and not b.get('waived'):
            b = dict(b)
            b['waived'] = info
        out.append(b)
    return out


def _user_name(u):
    return (getattr(u, 'full_name', '') or getattr(u, 'username', '') or '') if u else ''


def serialize(w, user=None) -> dict:
    s = w.schedule
    data = {
        'id': w.id,
        'schedule_id': w.schedule_id,
        'building_id': s.building_id,
        'building_name': getattr(s.building, 'name', '') or '',
        'system_type_id': s.system_type_id,
        'system_type_name': getattr(s.system_type, 'name', '') or '',
        'dot': w.dot,
        'kind': w.kind,
        'kind_label': KIND_LABELS.get(w.kind, w.kind),
        'reason': w.reason,
        'status': w.status,
        'status_label': STATUS_LABELS.get(w.status, w.status),
        'requested_by': w.requested_by_id,
        'requested_by_name': _user_name(w.requested_by),
        'requested_at': w.requested_at.isoformat() if w.requested_at else None,
        'reviewed_by_name': _user_name(w.reviewed_by),
        'reviewed_at': w.reviewed_at.isoformat() if w.reviewed_at else None,
        'review_note': w.review_note,
    }
    if user is not None:
        data['can_review'] = can_review(user, w)
        data['can_cancel'] = w.status == 'pending' and (
            w.requested_by_id == user.id or can_review(user, w)
        )
    return data


def can_propose(user) -> bool:
    from app.permissions import user_has_module_action

    return bool(user and user.is_authenticated and user_has_module_action(user, MODULE, 'edit'))


def can_approve(user) -> bool:
    from app.permissions import user_has_module_action

    return bool(user and user.is_authenticated and user_has_module_action(user, MODULE, 'delete'))


def can_review(user, waiver) -> bool:
    """Người duyệt = quyền Xóa Kế hoạch bảo trì và không phải người đề xuất."""
    return can_approve(user) and waiver.requested_by_id != getattr(user, 'id', None)


def _bump():
    try:
        from app.services.list_cache import bump_from_schedules_cache_version

        bump_from_schedules_cache_version()
    except Exception:
        logger.exception('bump from_schedules cache failed')
    try:
        from app.services.dashboard_schedule_cache import mark_dashboard_changed

        mark_dashboard_changed()
    except Exception:
        logger.exception('mark dashboard changed failed')


def _round_worked(schedule_id, dot) -> bool:
    """Đợt đã có việc trên Điều phối / đã làm thì không bỏ được."""
    from app.models import MaintenancePlanItem

    try:
        qs = MaintenancePlanItem.objects.filter(plan__schedule_id=schedule_id, so_thu_tu_dot=dot)
        return qs.exclude(trang_thai__in=('planned', '')).exists()
    except Exception:
        return False


def _has_later_round(schedule) -> bool:
    """
    «Gộp vào đợt sau» cần một đợt sau: HĐ còn hiệu lực luôn có (đợt sau trong HĐ hoặc đợt 1 HĐ gia hạn);
    HĐ đã hết hạn (đợt nợ, 2026-12-05) chỉ khi cùng công trình + hệ thống có HĐ khác còn hiệu lực.
    """
    from datetime import date

    from app.models import MaintenancePlan, MaintenanceSchedule
    from app.views import _resolve_contract_dates, _to_date

    def end_of(s):
        return _to_date(_resolve_contract_dates(s, MaintenancePlan.objects.filter(schedule=s).first())[1])

    today = date.today()
    end = end_of(schedule)
    if not end or end >= today:
        return True
    for other in MaintenanceSchedule.objects.filter(
        building_id=schedule.building_id, system_type_id=schedule.system_type_id, status='active',
    ).exclude(pk=schedule.pk):
        o_end = end_of(other)
        if o_end is None or o_end >= today:
            return True
    return False


def propose(user, schedule_id, dot, kind, reason):
    from app.models import MaintenanceRoundWaiver, MaintenanceSchedule

    if not can_propose(user):
        raise WaiverError('Bạn không có quyền Sửa Kế hoạch bảo trì.', 'forbidden', 403)
    reason = (reason or '').strip()
    if len(reason) < REASON_MIN:
        raise WaiverError(f'Ghi lý do rõ ràng (ít nhất {REASON_MIN} ký tự).', 'reason')
    if kind not in KIND_LABELS:
        raise WaiverError('Chọn Bỏ đợt hoặc Gộp vào đợt sau.', 'kind')
    dot = _int(dot)
    if dot <= 0:
        raise WaiverError('Số đợt không hợp lệ.', 'dot')
    schedule = MaintenanceSchedule.objects.filter(pk=schedule_id).first()
    if not schedule:
        raise WaiverError('Không tìm thấy hợp đồng bảo trì.', 'not_found', 404)
    if _round_worked(schedule.id, dot):
        raise WaiverError('Đợt này đã có việc / đã làm — không bỏ được.', 'worked')
    if kind == 'merge' and not _has_later_round(schedule):
        raise WaiverError(
            'Hợp đồng đã hết hạn và chưa gia hạn — không có đợt sau để gộp, chọn Bỏ đợt.', 'kind',
        )
    existing = MaintenanceRoundWaiver.objects.filter(schedule=schedule, dot=dot).first()
    if existing and existing.status in ('pending', 'approved'):
        raise WaiverError(
            f'Đợt này đã có đề xuất ({STATUS_LABELS[existing.status].lower()}).', 'exists', 409,
        )
    w = existing or MaintenanceRoundWaiver(schedule=schedule, dot=dot)
    w.kind = kind
    w.reason = reason
    w.status = 'pending'
    w.requested_by = user
    w.requested_at = timezone.now()
    w.reviewed_by = None
    w.reviewed_at = None
    w.review_note = ''
    w.save()
    return w


def review(user, waiver, approve: bool, note=''):
    if waiver.status != 'pending':
        raise WaiverError('Đề xuất này không còn chờ duyệt.', 'not_pending', 409)
    if not can_approve(user):
        raise WaiverError('Cần quyền Xóa Kế hoạch bảo trì để duyệt.', 'forbidden', 403)
    if waiver.requested_by_id == user.id:
        raise WaiverError('Người đề xuất không tự duyệt được.', 'self_review', 403)
    note = (note or '').strip()
    if not approve and not note:
        raise WaiverError('Ghi lý do từ chối.', 'note')
    waiver.status = 'approved' if approve else 'rejected'
    waiver.reviewed_by = user
    waiver.reviewed_at = timezone.now()
    waiver.review_note = note
    waiver.save(update_fields=['status', 'reviewed_by', 'reviewed_at', 'review_note'])
    if approve:
        _bump()
    return waiver


def cancel(user, waiver):
    """Hủy đề xuất đang chờ (người đề xuất / người duyệt) hoặc bỏ duyệt (người duyệt)."""
    if waiver.status == 'pending':
        if waiver.requested_by_id != user.id and not can_review(user, waiver):
            raise WaiverError('Chỉ người đề xuất hoặc người duyệt hủy được.', 'forbidden', 403)
    elif waiver.status == 'approved':
        if not can_approve(user):
            raise WaiverError('Cần quyền Xóa Kế hoạch bảo trì để bỏ duyệt.', 'forbidden', 403)
    else:
        raise WaiverError('Đề xuất đã bị từ chối.', 'not_pending', 409)
    was_approved = waiver.status == 'approved'
    waiver.delete()
    if was_approved:
        _bump()
