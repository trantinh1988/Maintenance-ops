"""
Phiên bản cache Dashboard: thẻ Lịch công tác (`schedule-today`) và số liệu `overview`.
Tăng phiên bản = mọi cache key cũ hết hiệu lực ngay, không phải chờ hết TTL.
"""
import logging

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

DASHBOARD_SCHEDULE_CACHE_VERSION_KEY = 'mo:dashboard_schedule_ver'


def bump_dashboard_schedule_cache_version():
    """Invalidate cache card Lịch công tác sau khi đổi task / staffing / repair."""
    try:
        try:
            cache.incr(DASHBOARD_SCHEDULE_CACHE_VERSION_KEY)
        except Exception:
            cache.set(
                DASHBOARD_SCHEDULE_CACHE_VERSION_KEY,
                int(timezone.now().timestamp()),
                timeout=None,
            )
        return True
    except Exception:
        return False


def dashboard_schedule_cache_version():
    try:
        return int(cache.get(DASHBOARD_SCHEDULE_CACHE_VERSION_KEY) or 0)
    except Exception:
        return 0


DASHBOARD_OVERVIEW_CACHE_VERSION_KEY = 'mo:dashboard_overview_ver'


def _bump(key):
    try:
        try:
            cache.incr(key)
        except Exception:
            cache.set(key, int(timezone.now().timestamp()), timeout=None)
        return True
    except Exception:
        return False


def bump_dashboard_overview_cache_version():
    """Làm hết hạn cache `/dashboard/overview/` của mọi người dùng."""
    return _bump(DASHBOARD_OVERVIEW_CACHE_VERSION_KEY)


def dashboard_overview_cache_version():
    try:
        return int(cache.get(DASHBOARD_OVERVIEW_CACHE_VERSION_KEY) or 0)
    except Exception:
        return 0


def _bump_all_dashboard():
    try:
        bump_dashboard_overview_cache_version()
        bump_dashboard_schedule_cache_version()
    except Exception:
        logger.debug('[dashboard] cache bump skipped', exc_info=True)


def mark_dashboard_changed():
    """
    Gọi khi dữ liệu Dashboard đổi (signals, lưu lưới phân công). Chạy sau commit để không làm hết
    hạn cache khi transaction bị rollback; lỗi cache không bao giờ làm hỏng thao tác lưu.
    """
    try:
        transaction.on_commit(_bump_all_dashboard)
    except Exception:
        logger.debug('[dashboard] mark changed skipped', exc_info=True)
