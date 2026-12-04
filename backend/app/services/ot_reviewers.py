"""Danh sách «Người duyệt OT» (Cài đặt OT → Bật & phạm vi, chỉ admin sửa — 2026-11-07).

- Danh sách trống (hoặc bảng chưa migrate): mọi người có quyền Duyệt OT (ot_review.edit / hr_attendance.edit)
  duyệt được và nhận tin Telegram duyệt — như trước.
- Có người: chỉ người trong danh sách VÀ còn quyền Duyệt OT mới duyệt / chỉnh giờ / hủy phiếu và nhận tin
  Telegram (xin OT, nhắc duyệt, chuyển cấp trên vẫn theo escalate_user_ids, tóm tắt buổi sáng).
- So theo tài khoản đăng nhập ↔ hồ sơ nhân viên (User.staff_profile): chọn tài khoản thì hồ sơ đã liên kết
  (nơi thường liên kết Telegram) cũng được tính.
- Không ai tự duyệt giờ OT của chính mình (overtime_sessions.is_own_member), kể cả admin.
"""
from __future__ import annotations

import logging
import time as clock

from django.db import connection, transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

CACHE_SECONDS = 30
_cache = {'at': 0.0, 'ids': None, 'ready': False, 'ready_at': 0.0}


def table_ready():
    now = clock.monotonic()
    if _cache['ready'] or now - _cache['ready_at'] < 60:
        return _cache['ready']
    _cache['ready_at'] = now
    try:
        _cache['ready'] = 'overtime_reviewers' in connection.introspection.table_names()
    except Exception:
        _cache['ready'] = False
    return _cache['ready']


def clear_cache():
    _cache.update(at=0.0, ids=None)


def configured_ids():
    """Tập id người duyệt (tài khoản + hồ sơ đã liên kết), hoặc None = chưa cài danh sách (mọi người có quyền)."""
    now = clock.monotonic()
    if _cache['ids'] is not None and now - _cache['at'] < CACHE_SECONDS:
        return _cache['ids'] or None
    ids = set()
    if table_ready():
        from app.models import OvertimeReviewer, User

        try:
            chosen = set(OvertimeReviewer.objects.values_list('user_id', flat=True))
            if chosen:
                ids = chosen | set(User.objects.filter(pk__in=chosen, staff_profile__isnull=False)
                                   .values_list('staff_profile_id', flat=True)) \
                    | set(User.objects.filter(staff_profile_id__in=chosen).values_list('id', flat=True))
        except Exception:
            logger.warning('overtime reviewers unavailable', exc_info=True)
    _cache.update(at=now, ids=ids)
    return ids or None


def listed(person):
    """Người này nằm trong danh sách (hoặc chưa cài danh sách)."""
    ids = configured_ids()
    return ids is None or person.id in ids


def has_review_permission(person):
    from app.permissions import user_has_module_action

    return user_has_module_action(person, 'ot_review', 'edit') or user_has_module_action(person, 'hr_attendance', 'edit')


def options():
    """Người chọn được: tài khoản còn làm việc có quyền Duyệt OT."""
    from app.models import User

    people = User.objects.filter(status='active', is_terminated=False).select_related('staff_profile') \
        .order_by('full_name', 'id')
    return [person for person in people if has_review_permission(person)]


def _telegram_linked(person):
    """Đã liên kết bot nhắn tin (Telegram hoặc Zalo) ở tài khoản hoặc hồ sơ nhân viên của nó."""
    from app.services.messaging import is_linked
    profile = getattr(person, 'staff_profile', None)
    return is_linked(person) or (profile is not None and is_linked(profile))


def current_escalate_ids():
    from app.services import ot_policy

    return [int(pk) for pk in (ot_policy.policy_for(timezone.localdate()).escalate_user_ids or [])]


def check_escalation(escalate_ids, reviewer_ids):
    """Người nhận chuyển cấp trên phải duyệt được phiếu được chuyển lên: nằm trong danh sách Người duyệt OT
    (danh sách trống = mọi người có quyền Duyệt OT). Trả '' hoặc lỗi."""
    allowed = set(reviewer_ids) if reviewer_ids else {person.id for person in options()}
    outside = [pk for pk in escalate_ids if pk not in allowed]
    if not outside:
        return ''
    from app.models import User

    names = ', '.join(User.objects.filter(pk__in=outside).values_list('full_name', flat=True)) or str(outside)
    return f'Người nhận chuyển cấp trên phải nằm trong danh sách Người duyệt OT: {names}.'


def save_escalation(actor, escalate_ids):
    """Lưu Người nhận chuyển cấp trên thành bản Quy định tính OT áp dụng từ hôm nay (giữ lịch sử thay đổi)."""
    from app.services import ot_policy

    ids = sorted({int(pk) for pk in escalate_ids or [] if str(pk).isdigit()})
    if ids == sorted(current_escalate_ids()):
        return ''
    try:
        ot_policy.save_policy(actor, timezone.localdate(), {'escalate_user_ids': ids})
    except ValueError as exc:
        return str(exc)
    return ''


def serialize():
    from app.models import OvertimeReviewer

    chosen = set(OvertimeReviewer.objects.values_list('user_id', flat=True)) if table_ready() else set()
    return {
        'reviewer_ids': sorted(chosen),
        # Người nhận khi chuyển cấp trên (lưu trong Quy định tính OT theo phiên bản, sửa ở đây cùng Người duyệt)
        'escalate_user_ids': current_escalate_ids(),
        'reviewer_options': [
            {
                'id': person.id,
                'name': (person.full_name or person.username or '').strip(),
                'role': person.role or '',
                'telegram_linked': _telegram_linked(person),
            }
            for person in options()
        ],
        'reviewers_ready': table_ready(),
    }


def save(actor, ids):
    """Thay cả danh sách. Trả '' hoặc lỗi. Chỉ người còn quyền Duyệt OT."""
    from app.models import OvertimeReviewer, User

    if not table_ready():
        return 'Chưa chạy migrate cho danh sách người duyệt OT (0196).'
    if not isinstance(ids, list):
        return 'Danh sách người duyệt không hợp lệ.'
    picked = sorted({int(pk) for pk in ids if str(pk).isdigit()})
    allowed = {person.id for person in options()}
    if any(pk not in allowed for pk in picked):
        return 'Có người không còn làm việc hoặc chưa có quyền Duyệt OT (cấp ở Vai trò trước).'
    with transaction.atomic():
        OvertimeReviewer.objects.exclude(user_id__in=picked).delete()
        have = set(OvertimeReviewer.objects.values_list('user_id', flat=True))
        for pk in picked:
            if pk not in have:
                OvertimeReviewer.objects.create(user=User(pk=pk), created_by=actor)
    clear_cache()
    return ''
