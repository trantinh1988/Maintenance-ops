"""
Dấu hiệu có mặt hiện trường (chỉ đọc) cho Lịch công tác / trang Hôm nay:
số ảnh hiện trường trong ngày, giờ ảnh đầu tiên và «Đã làm ngày này» (WorkDailyNote.done_at).

Không có bảng / trường mới: đọc WorkPhoto + WorkDailyNote theo (loại việc, id phiếu, ngày) —
cùng khóa mà Bảng công việc và nút Telegram (📷 Ảnh, 🗓️ Đã làm hôm nay) ghi vào.
Dự án dùng id dự án (giống WorkPhoto / WorkDailyNote của dự án).
"""
from __future__ import annotations

from collections import defaultdict
from datetime import date

from django.db.models import Count, Min
from django.utils import timezone

SOURCE_TYPES = ('maintenance', 'incident', 'repair', 'construction', 'project')

# task_refs của /dashboard/schedule-today/ → (loại việc, khóa id trong ref)
_SCHEDULE_REF_KEYS = {
    'personnel_task': ('maintenance', 'task_id'),
    'incident': ('incident', 'incident_id'),
    'construction_work': ('construction', 'source_id'),
    'repair': ('repair', 'source_id'),
    'project_task': ('project', 'project_id'),
}


def presence_marks(keys, date_from: date, date_to: date | None = None) -> dict:
    """
    keys: tập (source_type, source_id). Trả {(source_type, source_id, iso): {photos, first_photo_at, day_done}}
    chỉ cho ngày có ảnh hoặc đã đánh dấu đã làm.
    """
    from app.models import WorkDailyNote, WorkPhoto

    date_to = date_to or date_from
    ids_by_type: dict[str, set] = defaultdict(set)
    for source_type, source_id in keys or ():
        if source_type in SOURCE_TYPES and source_id:
            ids_by_type[source_type].add(int(source_id))
    out: dict = {}

    def mark(st, sid, d):
        return out.setdefault((st, sid, d.isoformat()), {'photos': 0, 'first_photo_at': None, 'day_done': False})

    for source_type, ids in ids_by_type.items():
        photos = (
            WorkPhoto.objects.filter(
                source_type=source_type, source_id__in=ids, deleted_at__isnull=True,
                work_date__gte=date_from, work_date__lte=date_to,
            )
            .values('source_id', 'work_date')
            .annotate(n=Count('id'), first=Min('created_at'))
        )
        for row in photos:
            m = mark(source_type, row['source_id'], row['work_date'])
            m['photos'] = row['n']
            if row['first']:
                m['first_photo_at'] = timezone.localtime(row['first']).strftime('%H:%M')
        done = WorkDailyNote.objects.filter(
            source_type=source_type, source_id__in=ids, done_at__isnull=False,
            work_date__gte=date_from, work_date__lte=date_to,
        ).values_list('source_id', 'work_date')
        for sid, d in done:
            mark(source_type, sid, d)['day_done'] = True
    return out


def merge_marks(marks: dict, keys, iso: str) -> dict:
    """Gộp dấu của nhiều phiếu thuộc cùng một việc trong ngày (bảo trì nhiều hệ thống, dự án nhiều Công việc)."""
    photos = 0
    first = None
    done = False
    for source_type, source_id in keys:
        m = marks.get((source_type, source_id, iso))
        if not m:
            continue
        photos += m['photos']
        if m['first_photo_at'] and (first is None or m['first_photo_at'] < first):
            first = m['first_photo_at']
        done = done or m['day_done']
    return {'photos': photos, 'first_photo_at': first, 'day_done': done}


def schedule_ref_keys(task_refs) -> set:
    """(source_type, source_id) từ task_refs của một dòng lịch hôm nay."""
    keys = set()
    for ref in task_refs or ():
        spec = _SCHEDULE_REF_KEYS.get(ref.get('source'))
        if not spec:
            continue
        if ref.get('source') == 'personnel_task' and ref.get('work_type') not in (None, 'maintenance'):
            continue
        source_id = ref.get(spec[1])
        if source_id:
            keys.add((spec[0], int(source_id)))
    return keys
