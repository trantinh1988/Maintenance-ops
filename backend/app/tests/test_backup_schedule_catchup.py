"""Backup theo lịch: bù khung giờ bị lỡ, giãn thử lại khi lỗi, đánh dấu bản bị ngắt."""
from datetime import datetime, time as dt_time, timedelta

from django.test import TestCase
from django.utils import timezone

from app.backup_schedule_utils import mark_interrupted_backups, should_run_schedule
from app.models import Backup, BackupSchedule


def _local(year, month, day, hour, minute=0):
    return timezone.make_aware(datetime(year, month, day, hour, minute))


class BackupCatchUpTests(TestCase):
    def setUp(self):
        # Hằng ngày 23:00; lần chạy kế tiếp là 23:00 ngày 21/10 (đã lỡ vì máy tắt).
        self.schedule = BackupSchedule.objects.create(
            name='Backup tự động',
            frequency='daily',
            time=dt_time(23, 0),
            days_of_week=[0, 1, 2, 3, 4, 5, 6],
            is_active=True,
            next_run=_local(2026, 10, 21, 23),
        )

    def test_missed_slot_runs_next_morning(self):
        run, reason = should_run_schedule(self.schedule, _local(2026, 10, 23, 8, 10))
        self.assertTrue(run)
        self.assertIn('Bù lịch bị lỡ lúc 23:00 21/10/2026', reason)

    def test_no_catch_up_when_slot_already_done(self):
        Backup.objects.create(schedule=self.schedule, status='completed', filename='b.zip')
        Backup.objects.filter(schedule=self.schedule).update(created_at=_local(2026, 10, 21, 23, 4))
        run, reason = should_run_schedule(self.schedule, _local(2026, 10, 22, 8, 0))
        self.assertFalse(run)
        self.assertIn('Chưa đến giờ', reason)

    def test_at_scheduled_time_uses_normal_reason(self):
        self.schedule.next_run = _local(2026, 10, 23, 23)
        self.schedule.save()
        run, reason = should_run_schedule(self.schedule, _local(2026, 10, 23, 23, 1))
        self.assertTrue(run)
        self.assertIn('Đến giờ backup', reason)

    def test_failed_attempt_waits_before_retry(self):
        now = _local(2026, 10, 23, 8, 10)
        failed = Backup.objects.create(schedule=self.schedule, status='failed', description='lỗi')
        Backup.objects.filter(pk=failed.pk).update(created_at=now - timedelta(minutes=5))
        run, reason = should_run_schedule(self.schedule, now)
        self.assertFalse(run)
        self.assertIn('thử lại sau 30 phút', reason)
        run, _ = should_run_schedule(self.schedule, now + timedelta(minutes=31))
        self.assertTrue(run)


class InterruptedBackupTests(TestCase):
    def test_old_in_progress_is_marked_failed(self):
        now = timezone.now()
        old = Backup.objects.create(status='in_progress', description='Manual backup')
        fresh = Backup.objects.create(status='in_progress', description='Manual backup')
        Backup.objects.filter(pk=old.pk).update(created_at=now - timedelta(hours=5))

        self.assertEqual(mark_interrupted_backups(now), 1)
        old.refresh_from_db()
        fresh.refresh_from_db()
        self.assertEqual(old.status, 'failed')
        self.assertIn('Bị ngắt', old.description)
        self.assertEqual(fresh.status, 'in_progress')
