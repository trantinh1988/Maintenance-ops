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


def _norm(value) -> str:
    """Khóa so tên: không dấu, thường, bỏ dấu câu, gộp khoảng trắng («Co.opmart X» = «Coopmart X»)."""
    import re

    from app.services.customers import fold

    key = re.sub(r'[^a-z0-9]+', ' ', fold(value)).strip()
    return re.sub(r'^co op ?mart\b', 'coopmart', key)


def _pick(candidates):
    """Ưu tiên công trình đã xếp khu vực (hiện trên trang Công trình bảo trì), rồi id nhỏ nhất."""
    candidates = sorted(candidates, key=lambda b: (b.parent_id is None, b.id))
    return candidates[0] if candidates else None


def _find_building_by_name(name: str, customer_id=None):
    """Tìm công trình đã có trước khi tạo mới (2026-11-28 — trước chỉ khớp đúng tên, sinh công trình trùng):
      1. tên trùng sau khi bỏ dấu / dấu câu / hoa thường;
      2. công trình của khách hàng gắn với hạng mục / dự án nguồn (1 công trình → dùng luôn, nhiều → trùng tên);
      3. tên = tên / tên khác của MỘT khách hàng chỉ có 1 công trình.
    """
    key = _norm(name)
    if not key:
        return None
    buildings = list(Building.objects.filter(building_type__in=('building', 'site')).only('id', 'name', 'parent_id'))
    same = [b for b in buildings if _norm(b.name) == key]
    if same:
        return _pick(same)
    try:
        from app.models import CustomerLink
        from app.services import customer_links as cl

        def customer_buildings(cid):
            ids = set(CustomerLink.objects.filter(kind='building', customer_id=cid).values_list('object_id', flat=True))
            return [b for b in buildings if b.id in ids]

        if customer_id:
            own = customer_buildings(customer_id)
            if len(own) == 1:
                return own[0]
        cid = cl.match(name)
        if cid:
            own = customer_buildings(cid)
            if len(own) == 1:
                return own[0]
    except Exception:  # noqa: BLE001 — bảng khách hàng chưa migrate: chỉ dùng bước 1
        logger.warning('Không dò được công trình theo khách hàng', exc_info=True)
    return None


def _ensure_building(*, name: str, address=None, organization=None, customer_id=None):
    existing = _find_building_by_name(name, customer_id)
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
        # Công trình khách hàng (không bảo trì) — không lên cây Công trình bảo trì (services/customer_sites.py)
        building_type='site',
        status='active',
    )
    if customer_id:  # công trình mới thuộc khách hàng của hạng mục / dự án nguồn
        try:
            from app.services import customer_links as cl

            cl.set_link('building', building.id, customer_id, method='auto')
        except Exception:  # noqa: BLE001
            logger.warning('Không gắn được khách hàng cho công trình mới %s', building.id, exc_info=True)
    logger.info(
        'Created Building id=%s name=%r for incident site (code=%s)',
        building.id,
        building.name,
        code,
    )
    return building


def _customer_of(kind, object_id):
    try:
        from app.services.customer_links import customer_id_of

        return customer_id_of(kind, object_id)
    except Exception:  # noqa: BLE001
        return None


def _site_of(kind, object_id):
    try:
        from app.services.customer_sites import site_ids_for

        return site_ids_for(kind, [object_id]).get(object_id)
    except Exception:  # noqa: BLE001 — bảng chưa migrate
        return None


def _remember_site(kind, obj, building):
    """Phiếu nguồn chưa có công trình → gắn luôn công trình vừa tìm / tạo (lần sau không phải dò tên)."""
    try:
        from app.services.customer_sites import set_site

        set_site(kind, obj, building.id, job_customer_id=_customer_of(kind, obj.id))
    except Exception:  # noqa: BLE001
        logger.warning('Không gắn được công trình cho %s #%s', kind, obj.id, exc_info=True)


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
                customer_id=_customer_of('project', project.id),
            )
            out['building'] = building.id
            _remember_site('project', project, building)
            return out

    if cw_id:
        work = ConstructionWork.objects.filter(pk=cw_id).first()
        site_id = _site_of('construction', cw_id) if work else None
        if site_id:  # hạng mục đã gắn công trình (customer_sites) → dùng đúng công trình đó
            out['building'] = site_id
            return out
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
                customer_id=_customer_of('construction', work.id),
            )
            out['building'] = building.id
            _remember_site('construction', work, building)
            return out

    return out
