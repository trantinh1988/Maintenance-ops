"""
Đồng bộ migration khi deploy — tránh lệch schema / bảng mới chưa migrate.

Thứ tự:
  1. migrate --noinput
  2. reconcile_migrations (fake nếu cột/bảng đã tồn tại)
  3. makemigrations --check — nếu lệch model:
     - AUTO_MAKEMIGRATIONS=1 → tạo migration + migrate (chỉ máy dev — KHÔNG bật trên máy chủ)
     - ngược lại (mặc định) → báo lỗi rõ ràng

Deploy bằng Docker Compose KHÔNG dùng lệnh này: migrate chạy một lần trong service `migrator`.
Không chạy lệnh này song song với migrator (hai tiến trình migrate cùng lúc = race trên DB).

Chạy:
  python manage.py sync_migrations
"""
import os
import sys

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.core.management.base import CommandError
from django.db.utils import OperationalError


class Command(BaseCommand):
    help = 'Migrate + reconcile + optional auto makemigrations for deploy.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--strict',
            action='store_true',
            help='Thoát mã lỗi nếu model lệch migration và không bật AUTO_MAKEMIGRATIONS.',
        )

    def handle(self, *args, **options):
        strict = options['strict']
        auto = os.environ.get('AUTO_MAKEMIGRATIONS', '0').lower() in ('1', 'true', 'yes')

        self.stdout.write('Step 1/3: migrate --noinput')
        self._migrate_with_merge_fallback()

        self.stdout.write('Step 2/3: reconcile_migrations')
        call_command('reconcile_migrations', verbosity=1)

        self.stdout.write('Step 3/3: kiểm tra model ↔ migration')
        drift = self._has_migration_drift()
        if not drift:
            self.stdout.write(self.style.SUCCESS('Schema đồng bộ — không còn migration pending.'))
            return

        if auto:
            self.stdout.write(self.style.WARNING(
                'Phát hiện thay đổi model chưa có migration — đang tạo tự động (AUTO_MAKEMIGRATIONS=1)...'
            ))
            call_command('makemigrations', '--noinput', verbosity=1)
            call_command('migrate', '--noinput', verbosity=1)
            call_command('reconcile_migrations', verbosity=1)
            if self._has_migration_drift():
                raise CommandError(
                    'Vẫn còn lệch model sau makemigrations. '
                    'Chạy makemigrations trên máy dev, commit file migration, git pull trên VPS.'
                )
            self.stdout.write(self.style.SUCCESS('Đã tạo và apply migration tự động.'))
            return

        msg = (
            'Model có thay đổi chưa được migration ghi nhận.\n'
            '  • Máy dev: python manage.py makemigrations && git add backend/app/migrations && git commit\n'
            '  • VPS: git pull && docker compose run --rm migrator\n'
            '  • Không tạo migration trên máy chủ (AUTO_MAKEMIGRATIONS mặc định tắt).'
        )
        if strict:
            raise CommandError(msg)
        self.stdout.write(self.style.WARNING(msg))

    def _migrate_with_merge_fallback(self):
        """migrate; nếu xung đột nhánh migration thì tự makemigrations --merge rồi migrate lại."""
        try:
            call_command('migrate', '--noinput', verbosity=1)
        except (CommandError, OperationalError) as exc:
            message = self._format_migration_error(exc)
            if 'Conflicting migrations detected' in message:
                self.stdout.write(self.style.WARNING(
                    'Phát hiện xung đột nhánh migration — đang chạy makemigrations --merge ...'
                ))
                call_command('makemigrations', '--merge', '--noinput', verbosity=1)
                call_command('migrate', '--noinput', verbosity=1)
                self.stdout.write(self.style.SUCCESS('Đã merge và apply migration xung đột.'))
                return
            if self._is_missing_index_error(message):
                self.stdout.write(self.style.WARNING(
                    'Index/key thiếu hoặc đã đổi tên — chạy reconcile_migrations rồi migrate lại ...'
                ))
                call_command('reconcile_migrations', verbosity=1)
                call_command('migrate', '--noinput', verbosity=1)
                return
            raise
        except Exception as exc:
            # TransactionManagementError / ProgrammingError từ signal khi bảng chưa sẵn sàng
            message = self._format_migration_error(exc)
            if self._is_migration_signal_poison(message):
                self.stdout.write(self.style.WARNING(
                    'Migrate bị signal/transaction lỗi — thử merge (nếu cần) rồi migrate lại...'
                ))
                try:
                    call_command('makemigrations', '--merge', '--noinput', verbosity=1)
                except Exception:
                    pass
                call_command('migrate', '--noinput', verbosity=1)
                self.stdout.write(self.style.SUCCESS('Đã migrate lại sau lỗi signal.'))
                return
            raise

    @staticmethod
    def _is_migration_signal_poison(message: str) -> bool:
        markers = (
            'TransactionManagementError',
            "You can't execute queries until the end of the 'atomic' block",
            'personnel_task_daily_staffing',
            'construction_work_daily_staffing',
        )
        return any(m in message for m in markers)

    @staticmethod
    def _format_migration_error(exc: BaseException) -> str:
        parts = [str(exc)]
        cause = getattr(exc, '__cause__', None)
        while cause is not None:
            parts.append(str(cause))
            cause = getattr(cause, '__cause__', None)
        return ' '.join(parts)

    @staticmethod
    def _is_missing_index_error(message: str) -> bool:
        markers = (
            '1176',
            '1091',
            'Unknown key',
            "doesn't exist",
            'check that it exists',
        )
        return any(marker in message for marker in markers)

    def _has_migration_drift(self):
        try:
            call_command('makemigrations', '--check', verbosity=0)
            return False
        except SystemExit as exc:
            return exc.code not in (0, None)
