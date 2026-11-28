"""Dọn việc trên Bảng công việc bị trùng (cùng phiếu + cùng người, nhiều dòng đang mở).

Trùng sinh ra khi hai lượt đồng bộ chạy cùng lúc (trước khóa SYNC_LOCK_KEY 2026-11-28, staff_task_views.py).
Giữ một dòng / nhóm: «Đang làm» trước «Chờ thực hiện», rồi dòng cũ nhất; các dòng còn lại → Đã hủy.
Ghi bằng update (không chạy signal / Telegram). Ảnh, ghi chú, phiếu OT gắn theo phiếu nguồn nên không mất.

    python manage.py dedupe_staff_tasks            # chạy thử: chỉ in
    python manage.py dedupe_staff_tasks --apply    # ghi
"""
from collections import defaultdict

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from app.models import StaffTask


class Command(BaseCommand):
    help = 'Hủy StaffTask đang mở bị trùng (cùng phiếu + cùng người). Mặc định chạy thử.'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi thay đổi (mặc định chỉ in)')

    def handle(self, *args, **options):
        apply = options['apply']
        groups = defaultdict(list)
        rows = StaffTask.objects.filter(status__in=StaffTask.OPEN_STATUSES).values(
            'id', 'source_type', 'source_id', 'assignee_id', 'status', 'created_at',
        )
        for row in rows:
            groups[(row['source_type'], row['source_id'], row['assignee_id'])].append(row)

        rank = {StaffTask.STATUS_IN_PROGRESS: 0, StaffTask.STATUS_ASSIGNED: 1}
        drop_ids = []
        for key, items in groups.items():
            if len(items) < 2:
                continue
            items.sort(key=lambda r: (rank.get(r['status'], 9), r['created_at'], r['id']))
            keep, extra = items[0], items[1:]
            drop_ids.extend(r['id'] for r in extra)
            self.stdout.write(
                f'{key[0]} #{key[1]} người {key[2]}: giữ #{keep["id"]} ({keep["status"]}), '
                f'hủy {", ".join("#%s" % r["id"] for r in extra)}'
            )

        if not drop_ids:
            self.stdout.write(self.style.SUCCESS('Không có việc trùng.'))
            return
        if not apply:
            self.stdout.write(self.style.WARNING(f'Chạy thử: sẽ hủy {len(drop_ids)} dòng. Thêm --apply để ghi.'))
            return
        with transaction.atomic():
            done = StaffTask.objects.filter(id__in=drop_ids, status__in=StaffTask.OPEN_STATUSES).update(
                status=StaffTask.STATUS_CANCELLED, updated_at=timezone.now(),
            )
        self.stdout.write(self.style.SUCCESS(f'Đã hủy {done} dòng trùng.'))
