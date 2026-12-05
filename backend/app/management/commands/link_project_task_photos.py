"""Gắn ảnh hiện trường cũ của dự án vào đúng Công việc (nhật ký công trình, services/project_daily_log.py).

    python manage.py link_project_task_photos           # chạy thử: chỉ đếm
    python manage.py link_project_task_photos --apply   # ghi

Ảnh gửi từ nút 📷 của một Công việc mang chú thích «Tên việc: …». Lệnh ghi liên kết
ProjectTaskLogLink cho ảnh chưa có liên kết; không sửa ảnh. Chạy lại bao nhiêu lần cũng được.
"""
from collections import defaultdict

from django.core.management.base import BaseCommand, CommandError

from app.models import ProjectTask, ProjectTaskLogLink, WorkPhoto
from app.services.project_daily_log import tables_ready
from app.services.project_overview import _match_task


class Command(BaseCommand):
    help = 'Gắn ảnh hiện trường cũ của dự án vào Công việc theo chú thích'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Ghi (mặc định chỉ chạy thử)')

    def handle(self, *args, **options):
        if not tables_ready():
            raise CommandError('Chưa có bảng project_task_log_links — chạy migrate trước.')
        linked = set(ProjectTaskLogLink.objects.values_list('photo_id', flat=True))
        photos = (
            WorkPhoto.objects.filter(source_type='project', deleted_at__isnull=True)
            .exclude(id__in=linked).values_list('id', 'source_id', 'caption')
        )
        by_project = defaultdict(list)
        for pid, project_id, caption in photos:
            by_project[project_id].append((pid, caption))
        names = defaultdict(list)
        for tid, project_id, name in ProjectTask.objects.filter(project_id__in=by_project).values_list(
            'id', 'project_id', 'name',
        ):
            if (name or '').strip():
                names[project_id].append((name.strip(), tid))
        matched, total = [], 0
        for project_id, items in by_project.items():
            ordered = sorted(names.get(project_id, []), key=lambda x: -len(x[0]))
            for pid, caption in items:
                total += 1
                tid = _match_task(caption, ordered)
                if tid:
                    matched.append(ProjectTaskLogLink(photo_id=pid, task_id=tid))
        if options['apply'] and matched:
            ProjectTaskLogLink.objects.bulk_create(matched, ignore_conflicts=True, batch_size=500)
        verb = 'đã gắn' if options['apply'] else 'sẽ gắn'
        self.stdout.write(f'Ảnh dự án chưa gắn Công việc: {total} · {verb}: {len(matched)} · còn lại (ảnh chung): {total - len(matched)}')
        if not options['apply']:
            self.stdout.write(self.style.WARNING('Chạy thử — thêm --apply để ghi.'))
