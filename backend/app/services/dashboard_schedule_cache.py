"""Cache version helpers for Dashboard schedule-today."""
from django.core.cache import cache
from django.utils import timezone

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
