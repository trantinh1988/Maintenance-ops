"""Sinh mã sự cố: [Viết tắt]-[YY]-[STT 3 số].

Đồng bộ logic với frontend/src/pages/incidents/utils.js
"""
from __future__ import annotations

import re
import unicodedata
from collections import defaultdict

from django.db import transaction
from django.utils import timezone

CODE_PATTERN = re.compile(r'^[A-Z0-9_]+-\d{2}-\d{3}$')

# Brand cố định: Co.opmart / Coopmart / Co,opmart → COP
_COOPMART_BRAND_RE = re.compile(
    r'^(co[.,\s_-]*opmart|coopmart)\b',
    re.IGNORECASE,
)


def remove_diacritics(value: str) -> str:
    text = str(value or '')
    text = unicodedata.normalize('NFD', text)
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Mn')
    return text.replace('đ', 'd').replace('Đ', 'D')


def split_syllables(word: str) -> list[str]:
    """Tách âm tiết đơn giản: Melinh → Me + linh (không gộp Mel+inh)."""
    w = re.sub(r'[^a-zA-Z0-9]', '', remove_diacritics(word))
    if not w:
        return []
    # Tách trước phụ âm đứng giữa hai nguyên âm: ...e|linh
    parts = re.split(r'(?<=[aeiouyAEIOUY])(?=[bcdfghjklmnpqrstvwxyzBCDFGHJKLMNPQRSTVWXYZ]+[aeiouyAEIOUY])', w)
    return [p for p in parts if p] or [w]


def _abbreviate_special_token(token: str) -> str:
    raw = remove_diacritics(token)
    # Co.opmart / Coopmart đứng một mình trong token
    if _COOPMART_BRAND_RE.match(raw):
        return 'COP'

    dot_parts = [p for p in re.split(r'[^a-zA-Z0-9]+', raw) if p]
    if not dot_parts:
        return 'XX'

    chunks: list[str] = []
    for idx, part in enumerate(dot_parts):
        if idx == 0:
            chunks.append(part)
            continue
        if len(part) > 2:
            chunks.append(part[:2])
            chunks.append(part[2:])
        else:
            chunks.append(part)

    if len(chunks) >= 2:
        return f'{chunks[0][:1].upper()}{chunks[1].upper()}'
    return ''.join(c[:1].upper() for c in chunks) or 'XX'


def _location_initials(words: list[str]) -> str:
    return ''.join(
        re.sub(r'[^a-zA-Z0-9]', '', remove_diacritics(w))[:1].upper()
        for w in words
        if re.sub(r'[^a-zA-Z0-9]', '', remove_diacritics(w))
    )


def abbreviate_location_name(name: str) -> str:
    trimmed = re.sub(r'\s+', ' ', str(name or '').strip())
    if not trimmed:
        return 'XX'

    # Ưu tiên brand Co.opmart / Coopmart → COP_[địa điểm]
    coop_match = _COOPMART_BRAND_RE.match(remove_diacritics(trimmed))
    if coop_match:
        rest = trimmed[coop_match.end():].strip(' -–,')
        location = _location_initials([w for w in rest.split(' ') if w]) if rest else ''
        return f'COP_{location}' if location else 'COP'

    words = [w for w in trimmed.split(' ') if w]
    has_special = any(re.search(r'[^a-zA-ZÀ-ỹà-ỹ0-9]', w) or '.' in w for w in words)

    if has_special:
        brand = _abbreviate_special_token(words[0])
        location = _location_initials(words[1:])
        return f'{brand}_{location}' if location else brand

    letters: list[str] = []
    for word in words:
        clean = re.sub(r'[^a-zA-Z0-9]', '', remove_diacritics(word))
        for syl in split_syllables(clean):
            if syl:
                letters.append(syl[0].upper())
    return ''.join(letters) or 'XX'


def generate_project_code(name: str, year: int | None = None, sequence: int = 1) -> str:
    if year is None:
        year = timezone.now().year
    abbrev = abbreviate_location_name(name)
    yy = str(year)[-2:].zfill(2)
    stt = str(max(1, int(sequence or 1))).zfill(3)
    return f'{abbrev}-{yy}-{stt}'


def build_incident_code_prefix(name: str, year: int | None = None) -> str:
    if year is None:
        year = timezone.now().year
    abbrev = abbreviate_location_name(name)
    yy = str(year)[-2:].zfill(2)
    return f'{abbrev}-{yy}-'


def is_incident_code(value: str) -> bool:
    return bool(CODE_PATTERN.match(str(value or '').strip()))


def _incident_year(incident) -> int:
    dt = incident.reported_at or incident.created_at
    if dt is None:
        return timezone.now().year
    if timezone.is_aware(dt):
        dt = timezone.localtime(dt)
    return dt.year


def _replace_title_in_description(description: str | None, old_title: str, new_title: str) -> str | None:
    if not description:
        return description
    if not old_title or old_title == new_title:
        return description
    # Thường dạng: "{title}" hoặc "{title} | Chuyển giao: ..."
    if description == old_title:
        return new_title
    if description.startswith(f'{old_title} |'):
        return f'{new_title} |{description[len(old_title) + 2:]}'
    if description.startswith(old_title):
        return new_title + description[len(old_title):]
    return description.replace(old_title, new_title, 1)


def _bump_incidents_cache() -> None:
    try:
        from django.core.cache import cache

        key = 'mo:incidents_cache_ver'
        try:
            cache.incr(key)
        except Exception:
            cache.set(key, int(timezone.now().timestamp()), timeout=None)
    except Exception:
        pass


@transaction.atomic
def backfill_incident_codes(*, dry_run: bool = False) -> dict:
    """
    Đánh lại mã sự cố cho toàn bộ Incident theo công trình + năm báo cáo,
    STT tăng dần theo thời gian (reported_at, id).
    Đồng bộ description của PersonnelTask work_type=incident liên quan.
    """
    from app.models import Incident, PersonnelTask

    incidents = list(
        Incident.objects.select_related('building')
        .order_by('reported_at', 'id')
    )

    groups: dict[tuple[str, int], list] = defaultdict(list)
    for incident in incidents:
        building_name = getattr(incident.building, 'name', None) or 'Unknown'
        year = _incident_year(incident)
        abbrev = abbreviate_location_name(building_name)
        groups[(abbrev, year)].append(incident)

    updates: list[tuple] = []  # (incident, old_title, new_title)
    for (_abbrev, year), group in groups.items():
        for idx, incident in enumerate(group, start=1):
            building_name = getattr(incident.building, 'name', None) or 'Unknown'
            new_title = generate_project_code(building_name, year, idx)
            old_title = incident.title or ''
            if old_title == new_title:
                continue
            updates.append((incident, old_title, new_title))

    task_updated = 0
    if not dry_run and updates:
        incident_ids = [inc.id for inc, _, _ in updates]
        tasks = list(
            PersonnelTask.objects.filter(
                incident_id__in=incident_ids,
                work_type='incident',
            )
        )
        tasks_by_incident: dict[int, list] = defaultdict(list)
        for task in tasks:
            tasks_by_incident[task.incident_id].append(task)

        for incident, old_title, new_title in updates:
            incident.title = new_title
            incident.save(update_fields=['title', 'updated_at'])
            for task in tasks_by_incident.get(incident.id, []):
                new_desc = _replace_title_in_description(task.description, old_title, new_title)
                if new_desc != task.description:
                    # Dùng QuerySet.update để không kích hoạt post_save (prune daily staffing, activity log…)
                    # — an toàn khi chạy trong migration trước khi bảng daily staffing tồn tại.
                    PersonnelTask.objects.filter(pk=task.id).update(
                        description=new_desc,
                        updated_at=timezone.now(),
                    )
                    task_updated += 1

        _bump_incidents_cache()

    return {
        'total_incidents': len(incidents),
        'updated_incidents': len(updates),
        'updated_tasks': task_updated,
        'dry_run': dry_run,
        'samples': [
            {'id': inc.id, 'old': old, 'new': new}
            for inc, old, new in updates[:20]
        ],
    }
