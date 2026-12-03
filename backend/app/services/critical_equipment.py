"""
Thiết bị quan trọng cần serial — lộ trình F3 (người dùng chốt 2026-12-03).

Phiếu Sửa chữa / Sự cố chọn thiết bị từ danh mục Thiết bị của công trình. Với thiết bị quan trọng
(đầu ghi, tủ báo cháy, motor cổng, barrier) giao diện gợi ý nhập serial — chỉ gợi ý, không bắt buộc.
FE mirror: `frontend/src/utils/criticalEquipment.js` (đổi từ khóa thì sửa cả hai).

`fill_from_catalog`: phiếu Sửa chữa gắn `equipment` (thiết bị trong danh mục) mà ô Thiết bị / Model /
Serial còn trống thì lấy từ danh mục — không ghi đè chữ người dùng đã nhập.
"""
from __future__ import annotations

from app.text_fold import fold_text

# Từ khóa (không dấu, chữ thường) — khớp khi tên thiết bị CHỨA một từ khóa
CRITICAL_KEYWORDS = (
    'dau ghi', 'nvr', 'dvr', 'xvr',
    'tu bao chay', 'tu trung tam bao chay', 'trung tam bao chay', 'fire alarm panel',
    'motor cong', 'mo to cong', 'motor cua', 'dong co cong',
    'barrier', 'ba ri e', 'barie',
)


def _fold(value) -> str:
    return ' '.join(fold_text(str(value or '')).lower().replace('-', ' ').split())


def is_critical(name) -> bool:
    text = _fold(name)
    return bool(text) and any(k in text for k in CRITICAL_KEYWORDS)


def fill_from_catalog(attrs: dict, instance=None) -> dict:
    """Điền Thiết bị / Model / Serial trống của phiếu Sửa chữa từ thiết bị danh mục đã chọn."""
    eq = attrs.get('equipment')
    if not eq:
        return attrs
    for field, value in (('equipment_name', eq.name), ('model', eq.model), ('serial_number', eq.serial_number)):
        if not value:
            continue
        current = attrs.get(field) if field in attrs else getattr(instance, field, None)
        if not (current or '').strip():
            attrs[field] = value
    return attrs
