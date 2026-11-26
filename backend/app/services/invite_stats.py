"""Số liệu «Nhìn lại một năm» lấy từ hệ thống cho thiệp mời.

Một dòng số liệu của thiệp = {value, label, source}. `source` trống = số nhập tay; có `source` = số tự tính
theo năm `content.stats_year` mỗi lần mở thiệp (cache `CACHE_SECONDS`), nên số trên thiệp luôn khớp app tới
ngày diễn ra sự kiện. Mỗi chỉ số đếm toàn công ty (không theo người xem), chỉ dữ liệu đã chốt:

- maintenance_rounds — đợt bảo trì đã làm (`MaintenanceHistory.ngay_thuc_hien` trong năm)
- incidents_resolved — sự cố đã xử lý (báo trong năm, trạng thái resolved / closed)
- incidents_total — sự cố tiếp nhận (báo trong năm)
- repairs_done — phiếu sửa chữa hoàn thành (bắt đầu trong năm, completed / returned)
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
    ('incidents_resolved', 'sự cố xử lý kịp thời', 'Sự cố báo trong năm đã xử lý xong'),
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


def _count(key, year):
    from app.models import (
        Building, ConstructionWork, Equipment, Incident, MaintenanceHistory, Project, Repair, WorkPhoto,
    )
    from app.services.people import staff_profiles

    if key == 'maintenance_rounds':
        return MaintenanceHistory.objects.filter(ngay_thuc_hien__year=year).count()
    if key == 'incidents_resolved':
        return Incident.objects.filter(reported_at__year=year, status__in=('resolved', 'closed')).count()
    if key == 'incidents_total':
        return Incident.objects.filter(reported_at__year=year).count()
    if key == 'repairs_done':
        return Repair.objects.filter(receive_date__year=year, status__in=('completed', 'returned')).count()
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
