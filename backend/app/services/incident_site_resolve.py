"""
Resolve Building for incident create when site comes from Hạng mục nhỏ / Dự án.
Keeps Incident.building required without changing assignment / workflow logic.
"""
from __future__ import annotations

import logging
import uuid

from django.db.models import Q

from app.models import Building, ConstructionWork, Organization, Project

logger = logging.getLogger(__name__)


def _first_organization(preferred=None):
    if preferred is not None:
        return preferred
    return Organization.objects.order_by('id').first()


def _find_building_by_name(name: str):
    key = (name or '').strip()
    if not key:
        return None
    return (
        Building.objects.filter(building_type='building')
        .filter(Q(name__iexact=key))
        .order_by('id')
        .first()
    )


def _ensure_building(*, name: str, address=None, organization=None):
    existing = _find_building_by_name(name)
    if existing:
        return existing

    org = _first_organization(organization)
    if org is None:
        raise ValueError('Không tìm thấy tổ chức để tạo công trình cho sự cố')

    clean_name = (name or '').strip()
    if not clean_name:
        raise ValueError('Thiếu tên công trình để ghi nhận sự cố')

    code = f'SITE-{uuid.uuid4().hex[:10].upper()}'
    building = Building.objects.create(
        organization=org,
        name=clean_name[:255],
        code=code,
        address=(address or '')[:500] if address else None,
        building_type='building',
        status='active',
    )
    logger.info(
        'Created Building id=%s name=%r for incident site (code=%s)',
        building.id,
        building.name,
        code,
    )
    return building


def apply_incident_site_building(data: dict) -> dict:
    """
    Mutates and returns request data for Incident create/update.

    Accepts optional construction_work_id / project_id (stripped before serializer).
    Ensures `building` is set when possible.
    """
    out = dict(data or {})

    def _scalar(value):
        if isinstance(value, (list, tuple)):
            return value[0] if value else None
        return value

    construction_work_id = _scalar(out.pop('construction_work_id', None))
    project_id = _scalar(out.pop('project_id', None))
    building_raw = _scalar(out.get('building'))
    if building_raw not in (None, '', 'null', 'undefined'):
        out['building'] = building_raw
        return out
    out.pop('building', None)

    try:
        cw_id = int(construction_work_id) if construction_work_id not in (None, '') else None
    except (TypeError, ValueError):
        cw_id = None
    try:
        p_id = int(project_id) if project_id not in (None, '') else None
    except (TypeError, ValueError):
        p_id = None

    if p_id:
        project = (
            Project.objects.select_related('building', 'organization')
            .filter(pk=p_id)
            .first()
        )
        if project:
            if project.building_id:
                out['building'] = project.building_id
                if not out.get('address') and project.building and project.building.address:
                    out['address'] = project.building.address
                return out
            name = (project.building_name or project.name or '').strip()
            if not out.get('address') and project.address:
                out['address'] = project.address
            if not out.get('contact_person') and project.contact_person:
                out['contact_person'] = project.contact_person
            if not out.get('contact_phone') and project.contact_phone:
                out['contact_phone'] = project.contact_phone
            building = _ensure_building(
                name=name,
                address=out.get('address') or project.address,
                organization=project.organization,
            )
            out['building'] = building.id
            return out

    if cw_id:
        work = ConstructionWork.objects.filter(pk=cw_id).first()
        if work:
            name = (work.building_name or work.name or '').strip()
            if not out.get('address') and work.address:
                out['address'] = work.address
            if not out.get('contact_person') and work.contact_person:
                out['contact_person'] = work.contact_person
            if not out.get('contact_phone') and work.contact_phone:
                out['contact_phone'] = work.contact_phone
            building = _ensure_building(
                name=name,
                address=out.get('address') or work.address,
                organization=None,
            )
            out['building'] = building.id
            return out

    return out
