"""
Gắn việc làm bù đợt nợ tạo TRƯỚC khi có tính năng «Làm bù» về đúng HĐ cũ (services/round_debts.py).

Việc đợt N làm sau ngày hết HĐ cũ từng bị tính cho đợt N của HĐ gia hạn (ngày rơi vào kỳ HĐ mới) →
HĐ mới hiện đợt N «Đang làm / Đã xong», HĐ cũ vẫn báo nợ. Lệnh này tìm các việc đó theo
`round_debts.infer_makeup`, gắn về HĐ cũ và trả đợt N của HĐ mới về «chưa làm».

    python manage.py link_makeup_rounds            # chạy thử: chỉ liệt kê
    python manage.py link_makeup_rounds --apply    # ghi
"""
from django.core.management.base import BaseCommand

from app.models import MaintenanceMakeupRound, PersonnelTask
from app.services import round_debts


class Command(BaseCommand):
    help = 'Gắn việc làm bù đợt nợ (tạo trước khi có «Làm bù») về đúng HĐ cũ. Mặc định chạy thử.'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi thật (mặc định chỉ liệt kê)')

    def handle(self, *args, **opts):
        if not round_debts.table_ready():
            self.stderr.write('Chưa có bảng maintenance_makeup_rounds — chạy migrate trước.')
            return
        linked = set(MaintenanceMakeupRound.objects.values_list('task_id', flat=True))
        tasks = (
            PersonnelTask.objects.filter(work_type='maintenance', so_thu_tu_dot__gt=0)
            .exclude(status__in=('cancelled', 'deleted', 'inactive'))
            .exclude(pk__in=linked)
            .select_related('building', 'system_type')
            .order_by('execution_date')
        )
        found = 0
        for task in tasks.iterator(chunk_size=200):
            hit = round_debts.infer_makeup(task)
            if not hit:
                continue
            schedule, dot = hit
            found += 1
            self.stdout.write(
                f'Việc #{task.pk} · {getattr(task.building, "name", "")} · '
                f'{getattr(task.system_type, "name", "")} · đợt {dot} · '
                f'{task.execution_date:%d/%m/%Y} · {task.status} → làm bù HĐ #{schedule.pk}'
            )
            if opts['apply']:
                round_debts.link_makeup(task, schedule, dot)
                round_debts.release_wrong_round(task)
        verb = 'Đã gắn' if opts['apply'] else 'Tìm thấy (chạy thử, thêm --apply để ghi)'
        self.stdout.write(self.style.SUCCESS(f'{verb}: {found} việc.'))
