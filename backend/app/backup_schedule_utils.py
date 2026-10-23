"""
Logic dùng chung cho backup tự động theo lịch.
"""
import logging
import os
from datetime import datetime, timedelta, time as dt_time

from django.utils import timezone
from django.utils.timezone import get_current_timezone

from .models import Backup, BackupSchedule

logger = logging.getLogger(__name__)

AUTO_BACKUP_NAME = 'Backup tự động'
# Lần chạy lỗi hoặc đang chạy trong khoảng này thì chưa thử lại (tránh mỗi phút một file dở).
RETRY_GAP = timedelta(minutes=30)
# Bản ghi còn "đang xử lý" quá lâu là do tiến trình bị tắt giữa chừng.
STUCK_AFTER = timedelta(hours=3)
MISSED_GRACE = timedelta(minutes=15)
BACKUP_MAX_FILES = 5
AUTO_BACKUP_MAX_FILES = BACKUP_MAX_FILES

WEEKDAY_LABELS = {
    0: 'Thứ Hai',
    1: 'Thứ Ba',
    2: 'Thứ Tư',
    3: 'Thứ Năm',
    4: 'Thứ Sáu',
    5: 'Thứ Bảy',
    6: 'Chủ Nhật',
}


def get_auto_backup_schedule(created_by=None):
    """Lấy hoặc tạo cấu hình backup tự động duy nhất."""
    schedule, created = BackupSchedule.objects.get_or_create(
        name=AUTO_BACKUP_NAME,
        defaults={
            'frequency': 'weekly',
            'time': dt_time(2, 0),
            'days_of_week': [0, 1, 2, 3, 4],
            'max_backups': AUTO_BACKUP_MAX_FILES,
            'is_active': False,
            'description': 'Cấu hình backup tự động hệ thống',
            'created_by': created_by,
        },
    )
    if created and created_by and not schedule.created_by_id:
        schedule.created_by = created_by
        schedule.save(update_fields=['created_by'])
    return schedule


def get_effective_days_of_week(schedule):
    """Danh sách weekday (0=Mon … 6=Sun) áp dụng cho schedule."""
    days = getattr(schedule, 'days_of_week', None) or []
    if days:
        return sorted({int(d) for d in days if 0 <= int(d) <= 6})
    if schedule.frequency == 'weekly' and schedule.day_of_week is not None:
        return [schedule.day_of_week]
    if schedule.frequency == 'daily':
        return list(range(7))
    return []


def localize_schedule_datetime(schedule_date, schedule_time):
    """Gắn múi giờ hệ thống (Asia/Ho_Chi_Minh) cho ngày + giờ trong lịch backup."""
    naive = datetime.combine(schedule_date, schedule_time)
    return timezone.make_aware(naive, get_current_timezone())


def mark_interrupted_backups(now=None):
    """Đánh dấu lỗi các bản ghi kẹt ở "đang xử lý" (máy chủ tắt hoặc khởi động lại khi đang backup)."""
    now = now or timezone.now()
    stuck = list(Backup.objects.filter(status='in_progress', created_at__lt=now - STUCK_AFTER))
    for backup in stuck:
        note = 'Bị ngắt: tiến trình backup dừng giữa chừng (máy chủ tắt hoặc khởi động lại)'
        backup.status = 'failed'
        backup.description = f'{backup.description} · {note}' if backup.description else note
        backup.save(update_fields=['status', 'description', 'updated_at'])
        logger.warning('[BACKUP] Đánh dấu bản #%s bị ngắt', backup.id)
    return len(stuck)


def _recent_attempt(schedule, now):
    return (
        Backup.objects.filter(schedule_id=schedule.id, created_at__gte=now - RETRY_GAP)
        .exclude(status='completed')
        .order_by('-created_at')
        .first()
    )


def _missed_slot(schedule, now):
    """Khung giờ đã qua mà chưa có bản thành công (máy tắt đúng giờ backup)."""
    slot = schedule.next_run
    # Vừa tới giờ thì để luồng thường xử lý; chỉ coi là lỡ khi đã qua giờ một lúc.
    if not slot or slot > now - MISSED_GRACE:
        return None
    done = Backup.objects.filter(schedule_id=schedule.id, status='completed', created_at__gte=slot).exists()
    return None if done else slot


def should_run_schedule(schedule, now=None):
    """
    Kiểm tra có nên chạy backup ngay bây giờ không.
    Dựa trên: bật/tắt, khung giờ bị lỡ (bù ngay), ngày trong tuần, giờ local,
    chưa có backup completed trong khung giờ hôm nay, lần thử trước chưa quá RETRY_GAP.
    """
    if not schedule.is_active:
        return False, 'Backup tự động đang tắt'

    now = now or timezone.now()
    run, reason = _due_reason(schedule, now)
    if not run:
        return run, reason
    recent = _recent_attempt(schedule, now)
    if recent is not None:
        at = timezone.localtime(recent.created_at).strftime('%H:%M')
        state = 'đang chạy' if recent.status == 'in_progress' else 'lỗi'
        return False, f'Lần chạy lúc {at} {state}, thử lại sau {int(RETRY_GAP.total_seconds() // 60)} phút'
    return True, reason


def _due_reason(schedule, now):
    missed = _missed_slot(schedule, now)
    if missed is not None:
        return True, f'Bù lịch bị lỡ lúc {timezone.localtime(missed).strftime("%H:%M %d/%m/%Y")}'

    local_now = timezone.localtime(now)
    days = get_effective_days_of_week(schedule)
    if not days:
        return False, 'Chưa chọn ngày trong tuần'

    if local_now.weekday() not in days:
        weekday_name = WEEKDAY_LABELS.get(local_now.weekday(), str(local_now.weekday()))
        return False, f'Hôm nay ({weekday_name}) không nằm trong lịch backup'

    if local_now.time() < schedule.time:
        return False, f'Chưa đến giờ backup ({schedule.time.strftime("%H:%M")})'

    slot_start = localize_schedule_datetime(local_now.date(), schedule.time)
    already_ran = Backup.objects.filter(
        schedule_id=schedule.id,
        status='completed',
        created_at__gte=slot_start,
    ).exists()
    if already_ran:
        return False, f'Đã backup thành công trong khung {schedule.time.strftime("%H:%M")} hôm nay'

    return True, f'Đến giờ backup ({schedule.time.strftime("%H:%M")})'


def calculate_next_run(schedule, current_time=None):
    """Tính thời điểm chạy backup tiếp theo."""
    from datetime import date

    if current_time is None:
        current_time = timezone.now()
    if timezone.is_naive(current_time):
        current_time = timezone.make_aware(current_time)

    local_now = timezone.localtime(current_time)
    backup_time = schedule.time
    days = get_effective_days_of_week(schedule)

    if days:
        for offset in range(14):
            candidate_date = local_now.date() + timedelta(days=offset)
            if candidate_date.weekday() not in days:
                continue
            candidate_dt = localize_schedule_datetime(candidate_date, backup_time)
            if candidate_dt > current_time:
                return candidate_dt
        return None

    if schedule.frequency == 'daily':
        next_date = local_now.date() + timedelta(days=1)
        return localize_schedule_datetime(next_date, backup_time)

    if schedule.frequency == 'weekly':
        day_of_week = schedule.day_of_week if schedule.day_of_week is not None else local_now.weekday()
        days_ahead = day_of_week - local_now.weekday()
        if days_ahead <= 0:
            days_ahead += 7
        next_date = local_now.date() + timedelta(days=days_ahead)
        return localize_schedule_datetime(next_date, backup_time)

    if schedule.frequency == 'monthly':
        day_of_month = schedule.day_of_month if schedule.day_of_month is not None else current_time.day
        if current_time.month == 12:
            next_month, next_year = 1, current_time.year + 1
        else:
            next_month, next_year = current_time.month + 1, current_time.year
        try:
            next_date = date(next_year, next_month, day_of_month)
        except ValueError:
            from calendar import monthrange
            last_day = monthrange(next_year, next_month)[1]
            next_date = date(next_year, next_month, last_day)
        return localize_schedule_datetime(next_date, backup_time)

    return None


def cleanup_old_backups(max_backups=None):
    """Giữ lại max_backups file backup completed gần nhất (auto + manual gộp chung)."""
    limit = BACKUP_MAX_FILES if max_backups is None else max_backups
    if limit <= 0:
        return 0

    backups = Backup.objects.filter(
        status='completed',
    ).order_by('-created_at')

    if backups.count() <= limit:
        return 0

    backups_to_delete = list(backups[limit:])
    deleted_count = 0
    for backup in backups_to_delete:
        try:
            if backup.file_path and os.path.exists(backup.file_path):
                os.remove(backup.file_path)
            backup.delete()
            deleted_count += 1
        except Exception as e:
            logger.warning(f"Error deleting backup {backup.id}: {str(e)}")
    return deleted_count


def refresh_schedule_next_run(schedule, current_time=None):
    """Cập nhật next_run và lưu schedule."""
    if current_time is None:
        current_time = timezone.now()
    schedule.next_run = calculate_next_run(schedule, current_time)
    schedule.save(update_fields=['next_run', 'updated_at'])
    return schedule
