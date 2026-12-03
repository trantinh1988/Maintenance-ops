"""Mã phiếu Sửa chữa (2026-12-03, người dùng chốt — GĐ5 kế hoạch Khách hàng).

Luật
- Dạng `SC-<viết tắt>-<YY>-<STT 3 số>`, vd. `SC-COP_CS-26-001`.
- Viết tắt theo **tên công trình** của phiếu (`Repair.building_name` — có công trình trong danh mục thì đã là
  tên công trình đó), cùng hàm với mã sự cố (`incident_code.abbreviate_location_name`). Phiếu không có công trình
  (khách lẻ mang máy tới công ty) → tên khách hàng của phiếu; không có cả hai → `KL`.
- **Mỗi công trình một viết tắt riêng** (người dùng chốt 2026-12-03 — trước đó «Nhà Anh Tuấn», «Nhà Anh Thịnh» cùng
  NAT nên chung một dãy số): công trình (`site_key` = tên bỏ dấu / dấu câu) giữ viết tắt từ lần đầu, mọi năm; viết
  tắt gốc đã thuộc công trình khác → thêm dần chữ của từ cuối (NAT → NATH → NATHI…), hết chữ → thêm số (NAT2…).
  `Allocator` (dòng RepairCode lưu `abbrev`, `site_key`, migration `0228`).
- YY = năm nhận phiếu (`created_at`, giờ VN). STT đếm riêng theo viết tắt + năm (= theo công trình + năm).
- **Máy tự cấp lúc tạo phiếu** (`ensure_code`: cuối `RepairViewSet.perform_create` + on_commit của signal
  post_save — mọi đường tạo phiếu đều có mã), không gõ tay, không đổi khi sửa tên công trình về sau.
- Lưu ở bảng riêng `RepairCode` (`repair_codes`), đọc qua `table_ready()`.
- **Phiếu cũ**: mã gõ tay ở dòng đầu mô tả (`SC26-T11-123E`, `LEGACY_RE`) giữ nguyên, không cấp lại — mã hiển thị
  (`codes_for`) = mã trong bảng, không có thì mã cũ. Phiếu cũ không có mã nào: `python manage.py
  assign_repair_codes [--apply]` cấp theo thứ tự ngày nhận (mặc định chạy thử); `--rebuild` cấp lại mọi mã máy
  đã cấp theo luật hiện tại (chỉ khi mã chưa gửi ra ngoài).
"""
from __future__ import annotations

import re
import unicodedata

from django.db import IntegrityError, transaction
from django.utils import timezone

from app.services.incident_code import abbreviate_location_name, remove_diacritics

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


def site_name_of(repair) -> str:
    """Tên dùng để viết tắt: công trình trên phiếu → khách hàng → '' (khách lẻ = KL)."""
    return (repair.building_name or '').strip() or _customer_name(repair)


def site_key(name) -> str:
    """Khóa nhận ra «cùng một công trình»: bỏ dấu, chữ thường, bỏ dấu câu («Co.opmart» = «Coopmart»)."""
    text = unicodedata.normalize('NFD', str(name or ''))
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn').replace('đ', 'd').replace('Đ', 'D')
    text = re.sub(r'[^a-z0-9 ]', '', text.lower())
    return ' '.join(text.split())[:255]


def base_abbrev(name) -> str:
    if not str(name or '').strip():
        return NO_SITE
    abbrev = abbreviate_location_name(name)
    if not abbrev or abbrev == 'XX':
        return NO_SITE
    return abbrev[:ABBREV_MAX]


def abbrev_candidates(name):
    """Viết tắt thử lần lượt (người dùng chốt 2026-12-03): gốc → thêm dần chữ của từ cuối (NAT → NATH → NATHI…)
    → thêm số (NAT2, NAT3…)."""
    base = base_abbrev(name)
    yield base
    if not str(name or '').strip():
        return
    words = re.sub(r'[^A-Za-z0-9 ]', ' ', remove_diacritics(name)).upper().split()
    tail = words[-1][1:] if words else ''
    for k in range(1, len(tail) + 1):
        cand = f'{base}{tail[:k]}'
        if len(cand) > ABBREV_MAX:
            break
        yield cand
    for n in range(2, 1000):
        yield f'{base[:ABBREV_MAX - 4]}{n}'


def abbrev_for(repair) -> str:
    """Viết tắt gốc (chưa xét trùng) — dùng để xem trước / test."""
    return base_abbrev(site_name_of(repair))


def year_of(repair) -> int:
    dt = repair.created_at or repair.receive_date or timezone.now()
    if timezone.is_aware(dt):
        dt = timezone.localtime(dt)
    return dt.year


def format_code(prefix: str, seq: int) -> str:
    return f'{prefix}-{int(seq):03d}'


class Allocator:
    """Mỗi công trình (site_key) một viết tắt giữ mãi qua các năm; viết tắt đã thuộc công trình khác thì thử tiếp
    `abbrev_candidates`. STT = lớn nhất của (viết tắt, năm) + 1. `rows` = dòng RepairCode hiện có."""

    def __init__(self, rows=()):
        self.by_site: dict[str, str] = {}
        self.owner: dict[str, str] = {}
        self.top: dict[str, int] = {}
        for row in rows:
            self._remember(row['site_key'] or '', row['abbrev'] or '', row['prefix'], row['seq'])

    @classmethod
    def from_db(cls):
        from app.models import RepairCode

        return cls(RepairCode.objects.order_by('id').values('site_key', 'abbrev', 'prefix', 'seq'))

    def _remember(self, key, abbrev, prefix, seq):
        if abbrev:
            self.by_site.setdefault(key, abbrev)
            self.owner.setdefault(abbrev, key)
        self.top[prefix] = max(self.top.get(prefix, 0), int(seq or 0))

    def abbrev(self, name) -> tuple[str, str]:
        key = site_key(name)
        if key in self.by_site:
            return key, self.by_site[key]
        for cand in abbrev_candidates(name):
            if self.owner.get(cand, key) == key:
                return key, cand
        return key, base_abbrev(name)

    def take(self, name, year) -> dict:
        key, abbrev = self.abbrev(name)
        prefix = f'{PREFIX}-{abbrev}-{str(year)[-2:]}'
        seq = self.top.get(prefix, 0) + 1
        self._remember(key, abbrev, prefix, seq)
        return {'site_key': key, 'abbrev': abbrev, 'prefix': prefix, 'seq': seq, 'code': format_code(prefix, seq)}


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
        name, year = site_name_of(repair), year_of(repair)
        for _ in range(attempts):
            row = Allocator.from_db().take(name, year)
            try:
                with transaction.atomic():
                    RepairCode.objects.create(repair_id=repair_id, **row)
                return row['code']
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


def backfill(apply: bool = False, rebuild: bool = False) -> dict:
    """Cấp mã cho phiếu chưa có mã (bỏ phiếu có mã gõ tay đời cũ), theo thứ tự ngày nhận.
    rebuild=True: cấp lại TẤT CẢ mã máy đã cấp theo luật hiện tại (xóa mã cũ trong bảng) — chỉ dùng khi mã chưa
    gửi ra ngoài."""
    from app.models import Repair, RepairCode

    alloc = Allocator() if rebuild else Allocator.from_db()
    have = set() if rebuild else set(RepairCode.objects.values_list('repair_id', flat=True))
    old_codes = dict(RepairCode.objects.values_list('repair_id', 'code')) if rebuild else {}
    rows = []
    for repair in Repair.objects.order_by('created_at', 'id'):
        if repair.pk in have or legacy_code(repair.description):
            continue
        rows.append((repair, alloc.take(site_name_of(repair), year_of(repair))))
    samples = [
        (r.pk, r.building_name or '', first_line(r.description)[:40], row['code'], old_codes.get(r.pk, ''))
        for r, row in rows if not rebuild or old_codes.get(r.pk) != row['code']
    ]
    changed = len(samples) if rebuild else len(rows)
    if apply:
        if rebuild:
            RepairCode.objects.all().delete()
        RepairCode.objects.bulk_create([RepairCode(repair_id=r.pk, **row) for r, row in rows])
    return {'count': len(rows), 'changed': changed, 'created': len(rows) if apply else 0, 'samples': samples[:40]}
