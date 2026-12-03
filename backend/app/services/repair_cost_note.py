"""Lý do thực thu lệch chi phí dự kiến — phiếu Sửa chữa thu phí (lộ trình E6, chủ app đồng ý 2026-12-03).

Luật (một nguồn, FE đọc ngưỡng qua API `cost_diff_threshold`):
  • Phiếu thu phí (`is_chargeable`) có cả chi phí dự kiến (> 0) và thực thu mà |thực thu − dự kiến| > 20 % dự kiến
    → bắt buộc có lý do. Lưu phiếu thiếu lý do = 400 `cost_diff_reason`.
  • Phiếu cũ lưu lại mà hai giá không đổi thì không chặn (chỉ chặn khi lần lưu này đổi giá / bật thu phí).
  • Đã có lý do thì đổi giá tiếp vẫn lưu được (lý do cũ giữ, gửi lý do mới thì ghi đè).
  • Lý do lưu ở bảng riêng `RepairCostNote` (không thêm cột vào `repairs` — worker nền đọc bảng đó);
    mọi đọc / ghi qua `table_ready()` để mã mới chạy trước migrate không lỗi.
"""
from __future__ import annotations

from decimal import Decimal, InvalidOperation
from typing import Iterable, Optional

THRESHOLD = Decimal('0.20')
THRESHOLD_PERCENT = 20
REASON_MAX = 500
MISSING_MESSAGE = (
    f'Thực thu lệch chi phí dự kiến hơn {THRESHOLD_PERCENT}% — ghi lý do chênh lệch giá '
    '(vd. thay thêm linh kiện, khách đồng ý báo giá mới).'
)

_TABLE_READY = False


def table_ready() -> bool:
    global _TABLE_READY
    if _TABLE_READY:
        return True
    try:
        from django.db import connection

        _TABLE_READY = 'repair_cost_notes' in connection.introspection.table_names()
    except Exception:
        return False
    return bool(_TABLE_READY)


def _dec(value) -> Optional[Decimal]:
    if value is None or value == '':
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None


def needs_reason(chargeable, estimated, actual) -> bool:
    """True khi phiếu thu phí có hai giá và thực thu lệch dự kiến quá ngưỡng."""
    if not chargeable:
        return False
    est, act = _dec(estimated), _dec(actual)
    if est is None or act is None or est <= 0:
        return False
    return abs(act - est) > est * THRESHOLD


def reasons_for(repair_ids: Iterable[int]) -> dict:
    ids = [i for i in repair_ids if i]
    if not ids or not table_ready():
        return {}
    from app.models import RepairCostNote

    return dict(RepairCostNote.objects.filter(repair_id__in=ids).values_list('repair_id', 'reason'))


def reason_for(repair_id) -> str:
    return reasons_for([repair_id]).get(repair_id, '') if repair_id else ''


def save_reason(repair, reason: str, user=None) -> None:
    reason = (reason or '').strip()[:REASON_MAX]
    if not reason or not table_ready():
        return
    from app.models import RepairCostNote

    by = user if getattr(user, 'pk', None) else None
    RepairCostNote.objects.update_or_create(
        repair_id=repair.pk, defaults={'reason': reason, 'created_by': by},
    )


def check(instance, attrs: dict) -> Optional[str]:
    """Trả câu báo lỗi khi lần lưu này cần lý do mà chưa có; None = cho lưu."""
    def final(field, default=None):
        if field in attrs:
            return attrs.get(field)
        return getattr(instance, field, default) if instance is not None else default

    chargeable = final('is_chargeable', False)
    est, act = final('estimated_cost'), final('actual_cost')
    if not needs_reason(chargeable, est, act):
        return None
    if instance is not None:
        unchanged = all(
            _dec(attrs[f]) == _dec(getattr(instance, f, None)) if f in ('estimated_cost', 'actual_cost')
            else bool(attrs[f]) == bool(getattr(instance, f, None))
            for f in ('estimated_cost', 'actual_cost', 'is_chargeable') if f in attrs
        )
        if unchanged:
            return None  # phiếu cũ lưu lại, giá không đổi
    if (attrs.get('cost_diff_reason') or '').strip():
        return None
    if instance is not None and reason_for(instance.pk):
        return None
    return MISSING_MESSAGE
