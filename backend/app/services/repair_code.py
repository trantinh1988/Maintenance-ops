"""Mã phiếu Sửa chữa (2026-12-03, người dùng chốt — GĐ5 kế hoạch Khách hàng).

Luật
- Dạng `SC-<viết tắt>-<YY>-<STT 3 số>`, vd. `SC-COP_CS-26-001`.
- Viết tắt theo **tên công trình** của phiếu (`Repair.building_name` — có công trình trong danh mục thì đã là
  tên công trình đó), cùng hàm với mã sự cố (`incident_code.abbreviate_location_name`). Phiếu không có công trình
  (khách lẻ mang máy tới công ty) → tên khách hàng của phiếu; không có cả hai → `KL`.
- YY = năm nhận phiếu (`created_at`, giờ VN). STT đếm riêng theo từng viết tắt + năm, tăng dần, không dùng lại.
- **Máy tự cấp lúc tạo phiếu** (`ensure_code`: cuối `RepairViewSet.perform_create` + on_commit của signal
  post_save — mọi đường tạo phiếu đều có mã), không gõ tay, không đổi khi sửa tên công trình về sau.
- Lưu ở bảng riêng `RepairCode` (`repair_codes`), đọc qua `table_ready()`.
- **Phiếu cũ**: mã gõ tay ở dòng đầu mô tả (`SC26-T11-123E`, `LEGACY_RE`) giữ nguyên, không cấp lại — mã hiển thị
  (`codes_for`) = mã trong bảng, không có thì mã cũ. Phiếu cũ không có mã nào: `python manage.py
  assign_repair_codes [--apply]` cấp theo thứ tự ngày nhận (mặc định chạy thử).
"""
from __future__ import annotations

import re

from django.db import IntegrityError, transaction
from django.utils import timezone

from app.services.incident_code import abbreviate_location_name

PREFIX = 'SC'
NO_SITE = 'KL'  # khách lẻ: không công trình, không khách hàng
ABBREV_MAX = 40
CODE_RE = re.compile(r'^SC-[A-Z0-9_]+-\d{2}-\d{3,}$')
LEGACY_RE = re.compile(r'^SC\d{2}-T\d{1,2}-\d+[A-Z]*$', re.IGNORECASE)

_TABLE_READY = False


def table_ready() -> bool:
    global _TABLE_READY
    if _TABLE_READY:
        return True
    try:
        from django.db import connection

        _TABLE_READY = 'repair_codes' in connection.introspection.table_names()
    except Exception:
        return False
    return bool(_TABLE_READY)


def first_line(description) -> str:
    text = str(description or '').strip()
    if not text:
        return ''
    return text.split('\n', 1)[0].strip()


def legacy_code(description) -> str:
    """Mã gõ tay đời cũ ở dòng đầu mô tả ('' nếu dòng đầu không phải mã)."""
    line = first_line(description)
    return line.upper() if LEGACY_RE.match(line) else ''


def _customer_name(repair) -> str:
    try:
        from app.services.customer_links import customers_for

        row = customers_for('repair', [repair.pk]).get(repair.pk)
    except Exception:
        row = None
    return (row or {}).get('name') or ''


def abbrev_for(repair) -> str:
    name = (repair.building_name or '').strip() or _customer_name(repair)
    if not name:
        return NO_SITE
    abbrev = abbreviate_location_name(name)
    if not abbrev or abbrev == 'XX':
        return NO_SITE
    return abbrev[:ABBREV_MAX]


def year_of(repair) -> int:
    dt = repair.created_at or repair.receive_date or timezone.now()
    if timezone.is_aware(dt):
        dt = timezone.localtime(dt)
    return dt.year


def prefix_for(repair) -> str:
    return f'{PREFIX}-{abbrev_for(repair)}-{str(year_of(repair))[-2:]}'


def format_code(prefix: str, seq: int) -> str:
    return f'{prefix}-{int(seq):03d}'


def _next_seq(prefix: str) -> int:
    from django.db.models import Max

    from app.models import RepairCode

    top = RepairCode.objects.filter(prefix=prefix).aggregate(m=Max('seq'))['m']
    return (top or 0) + 1


def ensure_code(repair_id, *, attempts: int = 5):
    """Cấp mã cho phiếu vừa tạo nếu chưa có. Trả mã hoặc None. Không bao giờ raise ra luồng lưu phiếu.
    Chỉ gọi lúc tạo phiếu — phiếu cũ đi qua `backfill` (bỏ phiếu đã có mã gõ tay)."""
    from app.models import Repair, RepairCode

    if not repair_id or not table_ready():
        return None
    try:
        existing = RepairCode.objects.filter(repair_id=repair_id).values_list('code', flat=True).first()
        if existing:
            return existing
        repair = Repair.objects.filter(pk=repair_id).first()
        if repair is None:
            return None
        prefix = prefix_for(repair)
        for _ in range(attempts):
            seq = _next_seq(prefix)
            try:
                with transaction.atomic():
                    row = RepairCode.objects.create(
                        repair_id=repair_id, prefix=prefix, seq=seq, code=format_code(prefix, seq),
                    )
                return row.code
            except IntegrityError:
                # Hai phiếu cùng lúc lấy cùng STT, hoặc phiếu vừa được cấp ở luồng khác.
                done = RepairCode.objects.filter(repair_id=repair_id).values_list('code', flat=True).first()
                if done:
                    return done
        return None
    except Exception:
        return None


def codes_for(repairs) -> dict:
    """{repair_id: mã hiển thị} — mã trong bảng, không có thì mã gõ tay đời cũ. `repairs` = model hoặc dict có
    `id` + `description`."""
    items = []
    for r in repairs or []:
        if isinstance(r, dict):
            items.append((r.get('id'), r.get('description')))
        else:
            items.append((getattr(r, 'pk', None), getattr(r, 'description', None)))
    ids = [i for i, _ in items if i]
    stored = {}
    if ids and table_ready():
        from app.models import RepairCode

        try:
            stored = dict(RepairCode.objects.filter(repair_id__in=ids).values_list('repair_id', 'code'))
        except Exception:
            stored = {}
    out = {}
    for rid, desc in items:
        if not rid:
            continue
        code = stored.get(rid) or legacy_code(desc)
        if code:
            out[rid] = code
    return out


def code_for(repair) -> str:
    if repair is None:
        return ''
    return codes_for([repair]).get(getattr(repair, 'pk', None), '')


def repair_ids_matching(text) -> list[int]:
    """Phiếu có mã (trong bảng) chứa chuỗi tìm — dùng cho ô tìm danh sách / Ctrl+K."""
    q = str(text or '').strip()
    if len(q) < 2 or not table_ready():
        return []
    from app.models import RepairCode

    try:
        return list(RepairCode.objects.filter(code__icontains=q).values_list('repair_id', flat=True)[:500])
    except Exception:
        return []


def plan_backfill() -> list[tuple]:
    """Phiếu chưa có mã nào (không trong bảng, dòng đầu không phải mã cũ) → [(repair, prefix)], theo ngày nhận."""
    from app.models import Repair, RepairCode

    have = set(RepairCode.objects.values_list('repair_id', flat=True))
    out = []
    for repair in Repair.objects.order_by('created_at', 'id'):
        if repair.pk in have or legacy_code(repair.description):
            continue
        out.append((repair, prefix_for(repair)))
    return out


def backfill(apply: bool = False) -> dict:
    rows = plan_backfill()
    next_seq: dict[str, int] = {}
    samples = []
    created = 0
    for repair, prefix in rows:
        if prefix not in next_seq:
            next_seq[prefix] = _next_seq(prefix)
        seq = next_seq[prefix]
        next_seq[prefix] = seq + 1
        code = format_code(prefix, seq)
        if len(samples) < 30:
            samples.append((repair.pk, repair.building_name or '', first_line(repair.description)[:40], code))
        if apply:
            from app.models import RepairCode

            RepairCode.objects.create(repair_id=repair.pk, prefix=prefix, seq=seq, code=code)
            created += 1
    return {'count': len(rows), 'created': created, 'samples': samples}
