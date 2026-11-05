"""Tác vụ nền và cảnh báo hệ thống qua Telegram."""
import os
import tempfile
from collections import namedtuple
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from app.models import Backup, GeminiSettings, JobRun, SystemAlertState, TelegramMessageLog, TelegramSettings, User
from app.secret_box import encrypt_secret
from app.services import job_runs
from app.services.system_alerts import run_watch
from app.services.telegram_service import apply_settings, bot_token, get_settings, settings_payload

DiskUsage = namedtuple('DiskUsage', 'total used free')
LOW_DISK = DiskUsage(100, 10, 90)


def _user(role='admin', chat_id=None):
    suffix = uuid4().hex[:8]
    return User.objects.create_user(
        username=f'{role}_{suffix}',
        email=f'{role}_{suffix}@test.com',
        password='test',
        full_name=f'{role} {suffix}',
        role=role,
        telegram_chat_id=chat_id,
    )


class RecordJobTests(TestCase):
    def test_success_and_failure_are_recorded(self):
        with job_runs.record_job('telegram_tick') as run:
            run['detail'] = 'gửi 3 tin'
        with self.assertRaises(RuntimeError):
            with job_runs.record_job('telegram_tick'):
                raise RuntimeError('mất mạng')

        rows = list(JobRun.objects.filter(job='telegram_tick').order_by('id'))
        self.assertEqual([r.status for r in rows], [JobRun.STATUS_OK, JobRun.STATUS_FAILED])
        self.assertEqual(rows[0].detail, 'gửi 3 tin')
        self.assertEqual(rows[1].detail, 'mất mạng')
        self.assertIsNotNone(rows[1].duration_ms)

    def test_keeps_only_recent_runs_per_job(self):
        with patch.object(job_runs, 'KEEP_PER_JOB', 3):
            for _ in range(5):
                with job_runs.record_job('plan_warm'):
                    pass
            with job_runs.record_job('telegram_tick'):
                pass
        self.assertEqual(JobRun.objects.filter(job='plan_warm').count(), 3)
        self.assertEqual(JobRun.objects.filter(job='telegram_tick').count(), 1)

    def test_summary_flags_stale_and_fail_streak(self):
        old = timezone.now() - timedelta(hours=2)
        for _ in range(3):
            JobRun.objects.create(job='telegram_tick', status=JobRun.STATUS_FAILED, started_at=old, detail='lỗi')
        summary = {row['job']: row for row in job_runs.job_summaries()}
        self.assertTrue(summary['telegram_tick']['stale'])
        self.assertEqual(summary['telegram_tick']['fail_streak'], 3)
        self.assertIsNone(summary['backup']['last_run'])
        self.assertFalse(summary['backup']['stale'])


@override_settings(REDIS_URL='')
@patch('app.services.system_alerts.shutil.disk_usage', return_value=LOW_DISK)
@patch('app.services.telegram_service.send_text')
class SystemWatchTests(TestCase):
    def setUp(self):
        self.admin = _user('admin', chat_id=901)
        self.manager = _user('manager', chat_id=902)
        row = get_settings()
        row.bot_token = encrypt_secret('123:test')
        row.alert_enabled = True
        row.alert_user_ids = [self.admin.id, self.manager.id]
        row.save()

    def _failed_backup(self):
        return Backup.objects.create(filename='backup_x.zip', status='failed', description='mysqldump lỗi')

    def test_new_problem_is_sent_once_then_resolved(self, send_text, _disk):
        backup = self._failed_backup()
        result = run_watch()
        self.assertIn('backup_failed', result['raised'])
        self.assertEqual(send_text.call_count, 2)
        self.assertIn('Backup thất bại', send_text.call_args.args[2])
        self.assertIn('mysqldump lỗi', send_text.call_args.args[2])

        send_text.reset_mock()
        run_watch()
        send_text.assert_not_called()

        handle, path = tempfile.mkstemp(suffix='.zip')
        os.close(handle)
        self.addCleanup(os.remove, path)
        backup.status = 'completed'
        backup.file_path = path
        backup.save()
        result = run_watch()
        self.assertEqual(result['resolved'], ['backup_failed'])
        self.assertIn('Đã ổn', send_text.call_args.args[2])
        state = SystemAlertState.objects.get(key='backup_failed')
        self.assertFalse(state.active)
        self.assertEqual(
            TelegramMessageLog.objects.filter(kind=TelegramMessageLog.KIND_ALERT, status='sent').count(), 4,
        )

    def test_reminds_after_cooldown(self, send_text, _disk):
        self._failed_backup()
        run_watch()
        send_text.reset_mock()
        later = timezone.now() + timedelta(hours=7)
        result = run_watch(now=later)
        self.assertEqual(result['raised'], ['backup_failed'])
        self.assertEqual(send_text.call_count, 2)

    def test_unreadable_bot_token_is_tracked_without_sending(self, send_text, _disk):
        with override_settings(SECRET_KEY='khoa-cu-truoc-khi-doi'):
            stale = encrypt_secret('123:test')
        row = get_settings()
        row.bot_token = stale
        row.is_active = True
        row.save()
        result = run_watch()
        self.assertIn('telegram_token_unreadable', result['active'])
        send_text.assert_not_called()
        self.assertTrue(SystemAlertState.objects.get(key='telegram_token_unreadable').active)

        row.is_active = False
        row.save()
        self.assertNotIn('telegram_token_unreadable', run_watch()['active'])

    def test_unreadable_gemini_key_is_sent_while_bot_works(self, send_text, _disk):
        with override_settings(SECRET_KEY='khoa-cu-truoc-khi-doi'):
            stale = encrypt_secret('AIza-test-key')
        GeminiSettings.objects.update_or_create(pk=1, defaults={'api_key': stale})
        result = run_watch()
        self.assertIn('gemini_key_unreadable', result['raised'])
        self.assertIn('Gemini API key không giải mã được', send_text.call_args.args[2])

        GeminiSettings.objects.filter(pk=1).update(api_key=encrypt_secret('AIza-test-key'))
        self.assertEqual(run_watch()['resolved'], ['gemini_key_unreadable'])

    def test_disabled_alerts_track_state_without_sending(self, send_text, _disk):
        row = get_settings()
        row.alert_enabled = False
        row.save()
        self._failed_backup()
        result = run_watch()
        send_text.assert_not_called()
        self.assertEqual(result['active'], ['backup_failed'])
        self.assertTrue(SystemAlertState.objects.get(key='backup_failed').active)

        row.alert_enabled = True
        row.save()
        run_watch()
        self.assertEqual(send_text.call_count, 2)

    def test_stale_job_and_full_disk(self, send_text, disk):
        disk.return_value = DiskUsage(100, 92, 8)
        JobRun.objects.create(
            job='telegram_tick', status=JobRun.STATUS_OK,
            started_at=timezone.now() - timedelta(hours=1),
        )
        result = run_watch()
        self.assertIn('disk_high', result['active'])
        self.assertIn('job_stale:telegram_tick', result['active'])
        text = send_text.call_args.args[2]
        self.assertIn('Ổ đĩa sắp đầy', text)
        self.assertIn('backup-cron', text)

    def test_completed_backup_without_file_is_reported(self, send_text, _disk):
        Backup.objects.create(
            filename='backup_old.zip', status='completed', file_path='/khong/ton/tai/backup_old.zip',
        )
        result = run_watch()
        self.assertIn('backup_file_missing', result['active'])
        self.assertIn('backup_old.zip', send_text.call_args.args[2])

    def test_failed_delivery_retries_after_half_hour(self, send_text, _disk):
        send_text.side_effect = RuntimeError('Telegram 502')
        self._failed_backup()
        run_watch()
        self.assertEqual(TelegramMessageLog.objects.filter(kind='alert', status='failed').count(), 2)
        send_text.reset_mock()
        run_watch(now=timezone.now() + timedelta(minutes=10))
        send_text.assert_not_called()
        run_watch(now=timezone.now() + timedelta(minutes=31))
        self.assertEqual(send_text.call_count, 2)


class TelegramTokenTests(TestCase):
    def test_token_is_encrypted_at_rest(self):
        row = apply_settings(get_settings(), {'bot_token': '123456:ABC-def'})
        row.refresh_from_db()
        self.assertNotIn('ABC-def', row.bot_token)
        self.assertEqual(bot_token(row), '123456:ABC-def')
        self.assertEqual(settings_payload(row)['bot_token_masked'], '••••-def')

    def test_legacy_plain_token_still_works(self):
        row = get_settings()
        row.bot_token = '123:legacy'
        row.save()
        self.assertEqual(bot_token(row), '123:legacy')

    def test_alert_settings_validation(self):
        user = _user('manager', chat_id=777)
        row = apply_settings(get_settings(), {'alert_user_ids': [user.id, str(user.id)], 'alert_disk_percent': 90})
        self.assertEqual(row.alert_user_ids, [user.id])
        self.assertEqual(row.alert_disk_percent, 90)
        candidates = settings_payload(row)['alert_candidates']
        self.assertIn(user.id, [c['id'] for c in candidates])
        with self.assertRaises(ValueError):
            apply_settings(get_settings(), {'alert_disk_percent': 30})


class SystemJobsApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_admin_reads_jobs_and_technician_is_denied(self):
        self.client.force_authenticate(user=_user('admin'))
        res = self.client.get('/api/system/jobs/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual({row['job'] for row in res.data['jobs']}, set(job_runs.JOBS))
        self.assertEqual(res.data['alerts'], [])

        self.client.force_authenticate(user=_user('technician'))
        self.assertEqual(self.client.get('/api/system/jobs/').status_code, 403)

    def test_backup_job_is_not_runnable_by_hand(self):
        self.client.force_authenticate(user=_user('admin'))
        res = self.client.post('/api/system/jobs/backup/run/')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.client.post('/api/system/jobs/nope/run/').status_code, 404)

    def test_running_job_is_not_started_twice(self):
        JobRun.objects.create(job='plan_warm', status=JobRun.STATUS_RUNNING, started_at=timezone.now())
        self.client.force_authenticate(user=_user('admin'))
        self.assertEqual(self.client.post('/api/system/jobs/plan_warm/run/').status_code, 409)

    def test_alert_test_requires_recipients(self):
        row = get_settings()
        row.bot_token = encrypt_secret('123:test')
        row.save()
        self.client.force_authenticate(user=_user('admin'))
        res = self.client.post('/api/system/telegram/alert-test/')
        self.assertEqual(res.status_code, 400)
        self.assertIn('người nhận', res.data['detail'])
