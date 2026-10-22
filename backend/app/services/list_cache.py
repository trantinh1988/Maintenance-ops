"""Phiên bản cache danh sách / KPI (sự cố, sửa chữa) — tăng version là mọi cache key cũ hết hiệu lực."""
from django.core.cache import cache
from django.utils import timezone

INCIDENTS_CACHE_VERSION_KEY = 'mo:incidents_cache_ver'
REPAIRS_CACHE_VERSION_KEY = 'mo:repairs_cache_ver'
MAINTENANCE_HISTORY_CACHE_VERSION_KEY = 'mo:history_list_ver'


def _bump(key):
    try:
        try:
            cache.incr(key)
        except Exception:
            cache.set(key, int(timezone.now().timestamp()), timeout=None)
        return True
    except Exception:
        return False


def _version(key):
    try:
        return int(cache.get(key) or 0)
    except Exception:
        return 0


def bump_incidents_cache_version():
    """Làm hết hạn cache list/dashboard sự cố sau khi đổi dữ liệu sự cố."""
    return _bump(INCIDENTS_CACHE_VERSION_KEY)


def incidents_cache_version():
    return _version(INCIDENTS_CACHE_VERSION_KEY)


def bump_repairs_cache_version():
    """Làm hết hạn cache list sửa chữa sau khi đổi phiếu / lưới ngày."""
    return _bump(REPAIRS_CACHE_VERSION_KEY)


def repairs_cache_version():
    return _version(REPAIRS_CACHE_VERSION_KEY)


def bump_maintenance_history_cache_version():
    """Làm hết hạn cache Lịch sử bảo trì sau khi đổi / xóa công việc bảo trì."""
    return _bump(MAINTENANCE_HISTORY_CACHE_VERSION_KEY)


def maintenance_history_cache_version():
    return _version(MAINTENANCE_HISTORY_CACHE_VERSION_KEY)


FROM_SCHEDULES_CACHE_VERSION_KEY = 'mo:from_schedules:ver'


def bump_from_schedules_cache_version():
    """Làm hết hạn cache đợt / kế hoạch bảo trì (tab Tới hạn, Quá hạn, Dashboard) sau khi đổi dữ liệu."""
    return _bump(FROM_SCHEDULES_CACHE_VERSION_KEY)


def from_schedules_cache_version():
    return _version(FROM_SCHEDULES_CACHE_VERSION_KEY)
