"""Nhật ký tác vụ nền: backup, Telegram, nạp cache, theo dõi hệ thống.

Mỗi management command chạy trong worker bọc phần việc bằng `record_job`.
Trang Cấu hình máy chủ đọc `job_summaries()`; cảnh báo hệ thống đọc cùng dữ liệu.
"""
import logging
import threading
import time
from contextlib import contextmanager
from datetime import timedelta

from django.core.management import call_command
from django.db import close_old_connections, connection
from django.utils import timezone

from app.models import JobRun

logger = logging.getLogger(__name__)

# interval: số giây giữa hai lần chạy theo vòng lặp worker trong docker-compose.
JOBS = {
    'backup': {
        'label': 'Backup theo lịch',
        'command': 'run_scheduled_backups',
        'interval': 60,
        'worker': 'backup-cron',
        'runnable': False,
        'note': 'Tạo backup thủ công ở trang Backup',
    },
    'telegram_tick': {
        'label': 'Telegram: nhận liên kết, gửi việc theo giờ',
        'command': 'telegram_tick',
        'interval': 60,
        'worker': 'backup-cron',
        'runnable': True,
    },
    'system_watch': {
        'label': 'Theo dõi hệ thống và gửi cảnh báo',
        'command': 'system_watch',
        'interval': 60,
        'worker': 'backup-cron, plan-cache-warmer',
        'runnable': True,
    },
    'drive_sync': {
        'label': 'Đẩy backup lên Google Drive',
        'command': 'sync_backups_to_drive',
        'interval': 60,
        'worker': 'backup-cron',
        'runnable': True,
    },
    'media_sync': {
        'label': 'Sao lưu ảnh / file lên Google Drive',
        'command': 'sync_media_to_drive',
        'interval': 60,
        'worker': 'backup-cron',
        'runnable': True,
    },
    'resource_index': {
        'label': 'Đọc nội dung tài liệu cho Trợ lý tra cứu',
        'command': 'index_resource_docs',
        'interval': 60,
        'worker': 'backup-cron',
        'runnable': True,
        'note': 'Hướng dẫn vận hành + Tài liệu kỹ thuật; PDF scan OCR bằng Tesseract',
    },
    'restore_check': {
        'label': 'Kiểm tra bản backup khôi phục được',
        'command': 'backup_restore_check',
        'interval': 86400,
        'worker': 'backup-cron',
        'runnable': True,
        'note': 'Mỗi ngày một lần',
    },
    'project_recalc': {
        'label': 'Tính lại tiến độ dự án đang chạy',
        'command': 'recalculate_active_projects',
        'interval': 86400,
        'worker': 'backup-cron',
        'runnable': True,
        'note': 'Mỗi ngày một lần (kế hoạch theo ngày, công việc quá hạn)',
    },
    'plan_warm': {
        'label': 'Nạp cache Kế hoạch bảo trì',
        'command': 'warm_from_schedules',
        'interval': 240,
        'worker': 'plan-cache-warmer',
        'runnable': True,
    },
}

KEEP_PER_JOB = 500
STALE_FACTOR = 5
# Một bản backup lớn chặn vòng lặp backup-cron vài chục phút; đừng báo nhầm là worker chết.
MIN_STALE = timedelta(minutes=30)
# Lần chạy còn ghi "đang chạy" quá lâu là do worker bị tắt giữa chừng.
STUCK_AFTER = timedelta(hours=1)
FAIL_STREAK_ALERT = 3


def stale_after(job):
    spec = JOBS.get(job) or {}
    return max(MIN_STALE, timedelta(seconds=int(spec.get('interval') or 60) * STALE_FACTOR))


def _clip(text, limit=2000):
    text = str(text or '').strip()
    return text if len(text) <= limit else text[:limit - 1] + '…'


def _prune(job):
    # Cắt theo id: nhiều lần chạy có thể trùng started_at (đồng hồ thô), cắt theo thời gian sẽ lệch số dòng.
    cutoff = list(
        JobRun.objects.filter(job=job).order_by('-id')
        .values_list('id', flat=True)[KEEP_PER_JOB:KEEP_PER_JOB + 1]
    )
    if cutoff:
        JobRun.objects.filter(job=job, id__lte=cutoff[0]).delete()


@contextmanager
def record_job(job, trigger=JobRun.TRIGGER_SCHEDULE):
    """Ghi một lần chạy. Gán `run['detail']` trong khối để lưu tóm tắt kết quả."""
    run = JobRun.objects.create(job=job, trigger=trigger, started_at=timezone.now())
    holder = {'detail': ''}
    started = time.monotonic()
    status = JobRun.STATUS_FAILED
    try:
        yield holder
    except BaseException as exc:
        holder['detail'] = str(exc) or exc.__class__.__name__
        raise
    else:
        status = JobRun.STATUS_OK
    finally:
        run.status = status
        run.finished_at = timezone.now()
        run.duration_ms = int((time.monotonic() - started) * 1000)
        run.detail = _clip(holder.get('detail'))
        try:
            run.save(update_fields=['status', 'finished_at', 'duration_ms', 'detail'])
            _prune(job)
        except Exception:
            logger.exception('job run save failed job=%s', job)


def _effective_status(run, now):
    if run.status == JobRun.STATUS_RUNNING and now - run.started_at > STUCK_AFTER:
        return 'interrupted'
    return run.status


def serialize_run(run, now=None):
    now = now or timezone.now()
    return {
        'id': run.id,
        'job': run.job,
        'status': _effective_status(run, now),
        'trigger': run.trigger,
        'started_at': run.started_at.isoformat() if run.started_at else None,
        'finished_at': run.finished_at.isoformat() if run.finished_at else None,
        'duration_ms': run.duration_ms,
        'detail': run.detail,
    }


def fail_streak(job, limit=FAIL_STREAK_ALERT):
    """Số lần lỗi liên tiếp gần nhất (tối đa `limit`), bỏ qua lần đang chạy."""
    streak = 0
    finished = JobRun.objects.filter(job=job).exclude(status=JobRun.STATUS_RUNNING).order_by('-started_at', '-id')
    for status in finished.values_list('status', flat=True)[:limit]:
        if status != JobRun.STATUS_FAILED:
            break
        streak += 1
    return streak


def job_summaries(now=None):
    now = now or timezone.now()
    since = now - timedelta(hours=24)
    rows = []
    for job, spec in JOBS.items():
        runs = JobRun.objects.filter(job=job)
        last = runs.order_by('-started_at', '-id').first()
        last_ok = runs.filter(status=JobRun.STATUS_OK).order_by('-started_at', '-id').first()
        last_failed = runs.filter(status=JobRun.STATUS_FAILED).order_by('-started_at', '-id').first()
        recent = runs.filter(started_at__gte=since)
        stale = bool(last and now - last.started_at > stale_after(job))
        rows.append({
            'job': job,
            'label': spec['label'],
            'worker': spec['worker'],
            'interval_seconds': spec['interval'],
            'runnable': spec['runnable'],
            'note': spec.get('note', ''),
            'last_run': serialize_run(last, now) if last else None,
            'last_ok_at': last_ok.started_at.isoformat() if last_ok else None,
            'last_error': (
                {'at': last_failed.started_at.isoformat(), 'detail': last_failed.detail}
                if last_failed else None
            ),
            'runs_24h': recent.count(),
            'failed_24h': recent.filter(status=JobRun.STATUS_FAILED).count(),
            'fail_streak': fail_streak(job),
            'stale': stale,
        })
    return rows


def recent_runs(job, limit=50):
    now = timezone.now()
    runs = JobRun.objects.filter(job=job).order_by('-started_at', '-id')[:limit]
    return [serialize_run(run, now) for run in runs]


def is_running(job):
    return JobRun.objects.filter(
        job=job,
        status=JobRun.STATUS_RUNNING,
        started_at__gte=timezone.now() - STUCK_AFTER,
    ).exists()


def start_manual_run(job):
    """Chạy job trong thread nền. Trả về False nếu job đang chạy."""
    spec = JOBS.get(job)
    if not spec or not spec['runnable']:
        raise ValueError('Tác vụ này không chạy tay được')
    if is_running(job):
        return False

    def _target():
        close_old_connections()
        try:
            call_command(spec['command'], trigger=JobRun.TRIGGER_MANUAL)
        except Exception:
            logger.exception('manual job failed job=%s', job)
        finally:
            connection.close()

    threading.Thread(target=_target, name=f'job-{job}', daemon=True).start()
    return True
