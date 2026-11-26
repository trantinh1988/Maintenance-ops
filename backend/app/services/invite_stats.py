"""Số liệu «Nhìn lại một năm» lấy từ hệ thống cho thiệp mời.

Một dòng số liệu của thiệp = {value, label, source}. `source` trống = số nhập tay; có `source` = số tự tính
theo năm `content.stats_year` mỗi lần mở thiệp (cache `CACHE_SECONDS`), nên số trên thiệp luôn khớp app tới
ngày diễn ra sự kiện. Mỗi chỉ số đếm toàn công ty (không theo người xem), chỉ dữ liệu đã chốt:

- maintenance_rounds — đợt bảo trì đã làm: đợt của Kế hoạch bảo trì (`maintenance_overview.load_batches`, bỏ đợt
  của HĐ cũ đã gia hạn) có Ngày bắt đầu đợt trong năm và trạng thái xong — đúng số «đã làm» của Tổng quan Bảo trì.
  Không dùng `MaintenanceHistory` (bảng gần như trống, 2026-11-26: 3 dòng so với 928 đợt)
- incidents_resolved — sự cố xử lý xong trong năm (`resolved_at`, cùng luật Tổng quan Sự cố & Sửa chữa)
- incidents_on_time — trong số đó, xong trước hạn xử lý (`incident_deadline`: giờ hẹn hoặc SLA theo mức độ)
- incidents_total — sự cố tiếp nhận (báo trong năm)
- repairs_done — phiếu sửa chữa hoàn thành trong năm (ngày hoàn thành, không có thì ngày cập nhật — như Tổng quan)
- projects_done — dự án bàn giao (nghiệm thu / đóng, ngày kết thúc thực tế — không có thì dự kiến — trong năm)
- construction_done — hạng mục nhỏ hoàn thành (kết thúc trong năm)
- photos — ảnh hiện trường đã gửi (ngày làm trong năm)
- buildings — công trình đang bảo trì (hiện tại, không theo năm)
- equipment — thiết bị đang quản lý (tổng Số lượng, hiện tại)
- staff — nhân sự (hồ sơ đang làm, hiện tại)
"""
from datetime import date

from django.core.cache import cache
from django.db.models import Q, Sum

CACHE_SECONDS = 600

METRICS = (
    ('maintenance_rounds', 'lượt bảo trì hệ thống', 'Đợt bảo trì đã làm trong năm'),
    ('incidents_on_time', 'sự cố xử lý kịp thời', 'Sự cố xử lý xong trong năm, trước hạn xử lý'),
    ('incidents_resolved', 'sự cố được xử lý', 'Sự cố xử lý xong trong năm'),
    ('incidents_total', 'sự cố được tiếp nhận', 'Sự cố báo trong năm'),
    ('repairs_done', 'thiết bị sửa chữa hoàn tất', 'Phiếu sửa chữa hoàn thành trong năm'),
    ('projects_done', 'dự án bàn giao', 'Dự án nghiệm thu / đóng trong năm'),
    ('construction_done', 'hạng mục thi công hoàn thành', 'Hạng mục nhỏ hoàn thành trong năm'),
    ('photos', 'ảnh hiện trường được gửi về', 'Ảnh hiện trường trong năm'),
    ('buildings', 'công trình tin tưởng đồng hành', 'Công trình đang bảo trì (hiện tại)'),
    ('equipment', 'thiết bị đang được chăm sóc', 'Tổng số lượng thiết bị đang quản lý (hiện tại)'),
    ('staff', 'thành viên đội ngũ', 'Nhân sự đang làm việc (hiện tại)'),
)
KEYS = {key for key, _, _ in METRICS}


def default_year(event):
    """Tất niên / sự kiện đầu năm (tháng 1–2) nhìn lại năm trước; còn lại là năm diễn ra sự kiện."""
    when = event.start_at or event.created_at
    if when is None:
        return date.today().year
    from django.utils import timezone
    local = timezone.localtime(when) if timezone.is_aware(when) else when
    return local.year - 1 if local.month <= 2 else local.year


def fmt(n):
    return f'{int(n or 0):,}'.replace(',', '.')


def _maintenance_rounds_done(year):
    from app.services import maintenance_overview as mo

    active = [b for b in mo._active_batches(mo.load_batches()) if mo._int(b.get('so_thu_tu_dot')) > 0]
    return sum(
        1 for b in active
        if mo._status(b.get('trang_thai')) == 'done' and mo._in_period(mo._d(b.get('ngay_bat_dau')), year, None)
    )


def _count(key, year):
    from app.models import (
        Building, ConstructionWork, Equipment, Incident, Project, Repair, WorkPhoto,
    )
    from app.services.people import staff_profiles

    if key == 'maintenance_rounds':
        return _maintenance_rounds_done(year)
    if key in ('incidents_resolved', 'incidents_on_time'):
        from app.services.incidents_repairs_kpi import CLOSED_INCIDENT_STATUSES, incident_deadline

        done = Incident.objects.filter(status__in=CLOSED_INCIDENT_STATUSES, resolved_at__year=year)
        if key == 'incidents_resolved':
            return done.count()
        rows = done.only('id', 'reported_at', 'resolved_at', 'execution_end', 'priority')
        return sum(1 for i in rows.iterator() if incident_deadline(i) is None or i.resolved_at <= incident_deadline(i))
    if key == 'incidents_total':
        return Incident.objects.filter(reported_at__year=year).count()
    if key == 'repairs_done':
        from django.db.models.functions import Coalesce

        from app.services.incidents_repairs_kpi import DONE_REPAIR_STATUSES

        return Repair.objects.filter(status__in=DONE_REPAIR_STATUSES).annotate(
            done_at=Coalesce('actual_return_date', 'updated_at'),
        ).filter(done_at__year=year).count()
    if key == 'projects_done':
        return Project.objects.filter(status__in=('accepted', 'closed')).filter(
            Q(actual_end_date__year=year) | Q(actual_end_date__isnull=True, planned_end_date__year=year)
        ).count()
    if key == 'construction_done':
        return ConstructionWork.objects.filter(status='completed', end_date__year=year).count()
    if key == 'photos':
        return WorkPhoto.objects.filter(work_date__year=year, deleted_at__isnull=True).count()
    if key == 'buildings':
        return Building.objects.filter(building_type='building', status='active').count()
    if key == 'equipment':
        return Equipment.objects.filter(status='active').aggregate(n=Sum('quantity'))['n'] or 0
    if key == 'staff':
        return staff_profiles(active=True).count()
    return 0


def values_for(year, keys=None):
    """{key: số} của các chỉ số (cache theo năm)."""
    year = int(year)
    wanted = [k for k in (keys or KEYS) if k in KEYS]
    out = {}
    for key in wanted:
        cache_key = f'invite_stat:{key}:{year}'
        try:
            hit = cache.get(cache_key)
        except Exception:  # noqa: BLE001 — Redis lỗi: tính thẳng
            hit = None
        if hit is None:
            hit = _count(key, year)
            try:
                cache.set(cache_key, hit, CACHE_SECONDS)
            except Exception:  # noqa: BLE001
                pass
        out[key] = hit
    return out


def options(year):
    """Danh sách gợi ý cho trang quản trị: nhãn mặc định + số thật của năm."""
    nums = values_for(year)
    return [{'key': key, 'label': label, 'hint': hint, 'value': fmt(nums.get(key))} for key, label, hint in METRICS]


def fill_stats(content, event):
    """Thay `value` của dòng có `source` bằng số thật (gọi khi dựng thiệp công khai)."""
    rows = content.get('stats') or []
    keys = [r.get('source') for r in rows if r.get('source') in KEYS]
    if not keys:
        return content
    year = content.get('stats_year') or default_year(event)
    try:
        nums = values_for(year, keys)
    except Exception:  # noqa: BLE001 — lỗi đếm không làm hỏng thiệp: giữ số đã lưu
        return content
    for r in rows:
        if r.get('source') in nums:
            r['value'] = fmt(nums[r['source']])
    return content
