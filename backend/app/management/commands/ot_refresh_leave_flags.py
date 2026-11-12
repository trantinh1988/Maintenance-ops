"""Tính lại cờ «Trùng ngày nghỉ» của phiếu OT theo bảng công / đơn nghỉ hiện tại.

Dùng một lần sau khi đổi luật 2026-11-11 (nghỉ bù B / BS / BC không còn là ngày nghỉ): phiếu bắt đầu trước đó
vẫn mang cờ cũ. Mặc định chạy thử; --apply để ghi.

    python manage.py ot_refresh_leave_flags [--since 2026-10-01] [--apply]
"""
from datetime import date

from django.core.management.base import BaseCommand
from django.db import transaction

from app.models import OvertimeSession, OvertimeSessionMember
from app.services import ot_lock
from app.services.overtime_sessions import _settle_member, refresh_leave_flags


class Command(BaseCommand):
    help = 'Tính lại cờ Trùng ngày nghỉ của phiếu OT theo bảng công / đơn nghỉ hiện tại.'

    def add_arguments(self, parser):
        parser.add_argument('--since', default='', help='Từ ngày (YYYY-MM-DD), mặc định toàn bộ.')
        parser.add_argument('--apply', action='store_true', help='Ghi thay đổi (mặc định chỉ liệt kê).')

    def handle(self, *args, **options):
        qs = OvertimeSessionMember.objects.select_related('session', 'user').exclude(
            session__status__in=[OvertimeSession.STATUS_PLANNED, OvertimeSession.STATUS_CANCELLED],
        )
        if options['since']:
            qs = qs.filter(session__work_date__gte=date.fromisoformat(options['since']))
        by_day = {}
        for member in qs:
            by_day.setdefault(member.session.work_date, []).append(member)
        changed = 0
        with transaction.atomic():
            for day in sorted(by_day):
                if ot_lock.is_day_locked(day):
                    continue
                for member in refresh_leave_flags(by_day[day], day):
                    changed += 1
                    has = 'on_leave' in (member.flags or [])
                    self.stdout.write(f'{day} · phiếu #{member.session_id} · {member.user.full_name}: '
                                      f'{"gắn" if has else "gỡ"} cờ Trùng ngày nghỉ')
                    if options['apply']:
                        member.save(update_fields=['flags', 'updated_at'])
                        _settle_member(member)
            if not options['apply']:
                transaction.set_rollback(True)
        verb = 'Đã sửa' if options['apply'] else 'Sẽ sửa (chạy lại với --apply để ghi)'
        self.stdout.write(self.style.SUCCESS(f'{verb}: {changed} dòng.'))
