"""Cảnh báo hệ thống qua Telegram cho người được chọn ở trang Hệ thống → Telegram.

Mỗi lần `system_watch` chạy:
1. Kiểm tra các quy tắc (backup, tác vụ nền, ổ đĩa, Redis, khóa không giải mã được) → danh sách sự cố đang có.
2. So với `SystemAlertState` để chỉ gửi sự cố mới, nhắc lại sau COOLDOWN,
   và gửi tin "đã ổn" khi sự cố đã từng được báo nay hết.
Cả hai worker đều chạy lệnh này; khóa dòng TelegramSettings tránh gửi trùng.
"""
import html
import logging
import os
import shutil
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from app.backup_schedule_utils import STUCK_AFTER as BACKUP_STUCK
from app.models import Backup, BackupSchedule, JobRun, SystemAlertState, TelegramMessageLog, TelegramSettings, User
from app.services import job_runs
from app.services.telegram_service import _deliver, app_base_url, bot_token, get_settings

logger = logging.getLogger(__name__)

COOLDOWN = timedelta(hours=6)
RETRY_FAILED = timedelta(minutes=30)
# Số bản backup thành công gần nhất được kiểm tra file còn trên đĩa.
MISSING_FILE_CHECK = 5
# Bản backup mới nhất chưa lên Google Drive sau khoảng này thì cảnh báo.
DRIVE_LAG = timedelta(hours=2)
BACKUP_GRACE = timedelta(hours=2)


def _fmt(dt):
    return timezone.localtime(dt).strftime('%H:%M %d/%m/%Y') if dt else '—'


def _problem(key, title, message):
    return {'key': key, 'title': title, 'message': message}


def _backup_problems(now):
    problems = []
    for schedule in BackupSchedule.objects.filter(is_active=True):
        if schedule.next_run and schedule.next_run < now - BACKUP_GRACE:
            problems.append(_problem(
                f'backup_overdue:{schedule.id}',
                'Backup trễ lịch',
                f'Lịch «{schedule.name}» lẽ ra chạy lúc {_fmt(schedule.next_run)} '
                f'nhưng chưa có bản thành công. Lần chạy được gần nhất: {_fmt(schedule.last_run)}.',
            ))
    latest = Backup.objects.order_by('-created_at', '-id').first()
    if latest is not None:
        if latest.status == 'failed':
            problems.append(_problem(
                'backup_failed',
                'Backup thất bại',
                f'Bản {latest.filename or f"#{latest.id}"} lúc {_fmt(latest.created_at)} lỗi: '
                f'{(latest.description or "không rõ nguyên nhân")[:300]}',
            ))
        elif latest.status == 'in_progress' and latest.created_at < now - BACKUP_STUCK:
            problems.append(_problem(
                'backup_stuck',
                'Backup treo',
                f'Bản #{latest.id} bắt đầu lúc {_fmt(latest.created_at)} vẫn chưa xong.',
            ))
    missing = [
        backup for backup in Backup.objects.filter(status='completed').order_by('-created_at')[:MISSING_FILE_CHECK]
        if not backup.file_path or not os.path.isfile(backup.file_path)
    ]
    if missing:
        names = ', '.join(backup.filename or f'#{backup.id}' for backup in missing[:5])
        problems.append(_problem(
            'backup_file_missing',
            'Mất file backup',
            f'{len(missing)} bản ghi "hoàn thành" không còn file trên máy chủ: {names}. '
            'Không thể khôi phục từ các bản này.',
        ))
    return problems


def _drive_problems(now):
    from app.services import gdrive_backup

    row = gdrive_backup.get_settings()
    if not row.is_active:
        return []
    problems = []
    if not row.last_check_ok and row.last_error:
        problems.append(_problem('drive_connection', 'Google Drive lỗi kết nối', row.last_error[:300]))
    # Bản mất file đã có cảnh báo "Mất file backup" riêng, không báo trùng ở đây.
    gave_up = [
        backup for backup in Backup.objects.filter(
            status='completed',
            drive_status=Backup.DRIVE_FAILED,
            drive_attempts__gte=gdrive_backup.MAX_ATTEMPTS,
        ).order_by('-created_at')[:10]
        if backup.file_path and os.path.isfile(backup.file_path)
    ][:5]
    if gave_up:
        names = ', '.join(backup.filename or f'#{backup.id}' for backup in gave_up)
        problems.append(_problem(
            'drive_upload_failed',
            'Không đẩy được lên Google Drive',
            f'{names} — đã thử {gdrive_backup.MAX_ATTEMPTS} lần. Lỗi: {gave_up[0].drive_error[:200]}',
        ))
    problems.extend(_media_problems())
    newest = Backup.objects.filter(status='completed').order_by('-created_at').first()
    if (
        newest is not None
        and newest.created_at < now - DRIVE_LAG
        and newest.drive_status not in (Backup.DRIVE_UPLOADED, Backup.DRIVE_FAILED)
    ):
        problems.append(_problem(
            'drive_lagging',
            'Bản backup chưa lên Google Drive',
            f'Bản {newest.filename or f"#{newest.id}"} tạo lúc {_fmt(newest.created_at)} vẫn chưa có trên Drive. '
            'Kiểm tra tác vụ "Đẩy backup lên Google Drive".',
        ))
    return problems


def _media_problems():
    """Ảnh / file không đẩy được lên Drive sau nhiều lần thử (services/gdrive_media)."""
    from app.services import gdrive_media

    state = gdrive_media.get_state()
    if state is None or not state.is_active:
        return []
    failed = gdrive_media.failed_records()
    if not failed:
        return []
    names = ', '.join(record.path for record in failed[:3])
    return [_problem(
        'media_upload_failed',
        'Không sao lưu được ảnh / file lên Google Drive',
        f'{names} — đã thử {gdrive_media.FAILED_ALERT_ATTEMPTS} lần trở lên. Lỗi: {failed[0].error[:200]}',
    )]


def _restore_check_problems():
    last = JobRun.objects.filter(job='restore_check').exclude(status=JobRun.STATUS_RUNNING).first()
    if last is None or last.status != JobRun.STATUS_FAILED:
        return []
    return [_problem(
        'restore_check_failed',
        'Bản backup mới nhất không khôi phục được',
        f'Kiểm tra lúc {_fmt(last.started_at)}: {last.detail[:300]}',
    )]


def _job_problems(now):
    problems = []
    for job, spec in job_runs.JOBS.items():
        last = JobRun.objects.filter(job=job).order_by('-started_at', '-id').first()
        if last is None:
            # Chưa từng chạy (môi trường dev không bật worker) thì không báo.
            continue
        if now - last.started_at > job_runs.stale_after(job):
            problems.append(_problem(
                f'job_stale:{job}',
                'Tác vụ nền ngừng chạy',
                f'«{spec["label"]}» không chạy từ {_fmt(last.started_at)}. '
                f'Kiểm tra container {spec["worker"]}.',
            ))
        streak = job_runs.fail_streak(job)
        if streak >= job_runs.FAIL_STREAK_ALERT:
            failed = JobRun.objects.filter(job=job, status=JobRun.STATUS_FAILED).order_by('-started_at', '-id').first()
            problems.append(_problem(
                f'job_failing:{job}',
                'Tác vụ nền lỗi liên tục',
                f'«{spec["label"]}» lỗi {streak} lần liên tiếp. '
                f'Lỗi gần nhất: {(failed.detail if failed else "")[:300]}',
            ))
    return problems


def _disk_problems(row):
    path = str(getattr(settings, 'MEDIA_ROOT', '') or settings.BASE_DIR)
    try:
        usage = shutil.disk_usage(path)
    except OSError:
        logger.warning('disk usage failed path=%s', path, exc_info=True)
        return []
    if not usage.total:
        return []
    percent = usage.used * 100 / usage.total
    limit = row.alert_disk_percent or 85
    if percent < limit:
        return []
    free_gb = usage.free / (1024 ** 3)
    return [_problem(
        'disk_high',
        'Ổ đĩa sắp đầy',
        f'Ổ chứa dữ liệu đã dùng {percent:.0f}% (ngưỡng {limit}%), còn trống {free_gb:.1f} GB.',
    )]


def _redis_problems():
    if not getattr(settings, 'REDIS_URL', ''):
        return []
    from django.core.cache import cache

    marker = timezone.now().isoformat()
    try:
        cache.set('system_watch:ping', marker, 120)
        ok = cache.get('system_watch:ping') == marker
    except Exception as exc:
        logger.warning('redis ping failed: %s', exc)
        ok = False
    if ok:
        return []
    return [_problem('redis_down', 'Redis không phản hồi', 'Cache Redis không đọc/ghi được. Trang Kế hoạch bảo trì sẽ chậm.')]


ROTATE_HINT = 'Thường do đổi SECRET_KEY mà chưa chạy rotate_secret_key (OLD_SECRET_KEY=<khóa cũ>), hoặc nhập lại ở trang Cài đặt.'


def _secret_problems(row):
    """Khóa đã lưu nhưng không giải mã được bằng SECRET_KEY hiện tại: bot / Trợ lý im lặng, không tự báo lỗi.

    Token bot hỏng thì không gửi Telegram được (`can_deliver` = False) — cảnh báo chỉ hiện ở trang Cấu hình máy chủ.
    """
    from app.services import gemini_translate

    problems = []
    if row is not None and row.is_active and (row.bot_token or '').strip() and not bot_token(row):
        problems.append(_problem(
            'telegram_token_unreadable',
            'Token bot Telegram không giải mã được',
            f'Bot đang bật nhưng token đã lưu không đọc được: không gửi tin, nút bấm trên bot không phản hồi. {ROTATE_HINT}',
        ))
    gemini = gemini_translate.get_settings()
    if gemini is not None and (gemini.api_key or '').strip() and not gemini_translate.api_key(gemini):
        problems.append(_problem(
            'gemini_key_unreadable',
            'Gemini API key không giải mã được',
            f'Trợ lý tra cứu, dịch và OCR tài liệu không chạy được. {ROTATE_HINT}',
        ))
    return problems


def evaluate(row, now=None):
    now = now or timezone.now()
    problems = []
    for check in (
        lambda: _backup_problems(now),
        lambda: _drive_problems(now),
        _restore_check_problems,
        lambda: _job_problems(now),
        lambda: _disk_problems(row),
        _redis_problems,
        lambda: _secret_problems(row),
    ):
        try:
            problems.extend(check())
        except Exception:
            logger.exception('system alert rule failed')
    return problems


def recipients(row):
    ids = [int(uid) for uid in (row.alert_user_ids or []) if str(uid).isdigit()]
    if not ids:
        return []
    return list(User.objects.filter(pk__in=ids, status='active'))


def can_deliver(row):
    from app.services.messaging import any_channel

    return bool(row.alert_enabled and any_channel(row) and row.alert_user_ids)


def _header(row):
    base = app_base_url(row)
    return f'<b>Hệ thống bảo trì</b>{f" · {html.escape(base)}" if base else ""}'


def _broadcast(row, lines):
    text = '\n'.join([_header(row), ''] + lines)
    sent = 0
    for user in recipients(row):
        if _deliver(row, user, text, kind=TelegramMessageLog.KIND_ALERT, source_type='system'):
            sent += 1
    return sent


def run_watch(now=None):
    now = now or timezone.now()
    with transaction.atomic():
        # Khóa dòng cài đặt: hai worker chạy cùng lúc không gửi trùng.
        row = TelegramSettings.objects.select_for_update().filter(pk=get_settings().pk).first()
        problems = {item['key']: item for item in evaluate(row, now)}
        states = {state.key: state for state in SystemAlertState.objects.select_for_update()}
        deliver = can_deliver(row)
        raised = []
        resolved = []
        for key, item in problems.items():
            state = states.get(key) or SystemAlertState(key=key)
            if not state.active:
                state.first_seen_at = now
                state.resolved_at = None
                state.last_sent_at = None
            state.active = True
            state.message = f'{item["title"]}: {item["message"]}'
            if deliver and (state.last_sent_at is None or now - state.last_sent_at >= COOLDOWN):
                raised.append(state)
            state.save()
        for key, state in states.items():
            if state.active and key not in problems:
                state.active = False
                state.resolved_at = now
                state.save()
                if deliver and state.last_sent_at:
                    resolved.append(state)

        lines = [f'⚠️ {html.escape(state.message)}' for state in raised]
        lines += [f'✅ Đã ổn: {html.escape(state.message)}' for state in resolved]
        sent = _broadcast(row, lines) if lines else 0
        if raised:
            # Gửi hỏng (Telegram lỗi mạng…) thì thử lại sau RETRY_FAILED thay vì mỗi phút.
            stamp = now if sent else now - COOLDOWN + RETRY_FAILED
            SystemAlertState.objects.filter(pk__in=[state.pk for state in raised]).update(last_sent_at=stamp)

    return {
        'active': sorted(problems),
        'raised': [state.key for state in raised],
        'resolved': [state.key for state in resolved],
        'sent': sent,
    }


def active_alerts():
    return [
        {
            'key': state.key,
            'message': state.message,
            'first_seen_at': state.first_seen_at.isoformat() if state.first_seen_at else None,
            'last_sent_at': state.last_sent_at.isoformat() if state.last_sent_at else None,
        }
        for state in SystemAlertState.objects.filter(active=True).order_by('first_seen_at', 'key')
    ]


def send_test_alert():
    from app.services.messaging import any_channel

    row = get_settings()
    if not any_channel(row):
        raise RuntimeError('Chưa có token bot')
    if not recipients(row):
        raise RuntimeError('Chưa chọn người nhận cảnh báo, hoặc đã chọn nhưng chưa bấm Lưu')
    sent = _broadcast(row, ['🔔 Tin thử cảnh báo hệ thống. Bạn sẽ nhận cảnh báo backup, tác vụ nền, ổ đĩa tại đây.'])
    if not sent:
        raise RuntimeError('Không gửi được. Xem Nhật ký gửi để biết lý do.')
    return {'sent': sent}
