"""Công trình của khách hàng — một danh mục cho mọi loại việc (người dùng chốt 2026-12-03).

Mô hình: Khách hàng (thông tin cấp công ty: trụ sở, MST, liên hệ chung) → nhiều Công trình (Building), mỗi công
trình có địa chỉ + người liên hệ tại chỗ riêng (SiteContact). Ví dụ Co.opsmile = 1 khách hàng, 100+ cửa hàng.
  • Công trình có hợp đồng bảo trì = `building_type='building'`, nằm trên cây Danh mục → Khu vực.
  • Công trình chỉ có Sửa chữa / Hạng mục nhỏ / Dự án / Sự cố = `building_type='site'` («Công trình khách hàng»):
    KHÔNG hiện trên cây Công trình bảo trì (BuildingViewSet bỏ khỏi danh sách / cây), quản lý ở trang Khách hàng.
    Sự cố tự tạo công trình (incident_site_resolve) cũng tạo loại này.
Phiếu ↔ công trình:
  • Sự cố, Bảo trì: khóa ngoại `building` sẵn có.
  • Dự án: khóa ngoại `Project.building` sẵn có.
  • Sửa chữa, Hạng mục nhỏ: bảng riêng WorkSite (kind + object_id). `building_name` của phiếu luôn = tên công
    trình (các chức năng cũ khớp theo tên vẫn chạy). Sửa chữa khách lẻ mang máy tới công ty: không có công trình,
    chọn khách hàng trực tiếp.
Khách hàng của phiếu có công trình = khách hàng của công trình (CustomerLink method `site`); công trình chưa có
khách hàng mà phiếu chọn khách hàng → công trình nhận khách hàng đó. Đổi khách hàng của công trình
(`customer_links.set_link('building', …)`) → mọi phiếu Sửa chữa / Hạng mục nhỏ / Dự án của công trình đổi theo
(`propagate_customer`); Sự cố / Bảo trì vốn đã theo công trình.
"""
from __future__ import annotations

import logging
import uuid

from django.db import transaction

from app.services.customers import clean, clean_phone, fold

logger = logging.getLogger(__name__)

SITE = 'site'
SITE_TYPES = ('building', 'site')
WORK_SITE_KINDS = ('repair', 'construction')
SITE_KINDS = ('repair', 'construction', 'project')
MAX_CONTACTS = 10


class SiteError(ValueError):
    pass


def tables_ready() -> bool:
    from django.db import connection

    try:
        return 'work_sites' in connection.introspection.table_names()
    except Exception:  # noqa: BLE001
        return False


# ---------------------------------------------------------------- Đọc

def site_ids_for(kind, ids) -> dict:
    """{object_id: building_id} — công trình của các phiếu (Dự án theo khóa ngoại)."""
    ids = [i for i in ids if i]
    if not ids:
        return {}
    if kind == 'project':
        from app.models import Project

        return dict(Project.objects.filter(pk__in=ids, building__isnull=False).values_list('pk', 'building_id'))
    if kind not in WORK_SITE_KINDS:
        return {}
    from app.models import WorkSite

    return dict(WorkSite.objects.filter(kind=kind, object_id__in=ids).values_list('object_id', 'building_id'))


def work_ids_at(building_ids, kind) -> list[int]:
    """Id phiếu của các công trình."""
    building_ids = list(building_ids)
    if not building_ids:
        return []
    if kind == 'project':
        from app.models import Project

        return list(Project.objects.filter(building_id__in=building_ids).values_list('pk', flat=True))
    from app.models import WorkSite

    return list(WorkSite.objects.filter(kind=kind, building_id__in=building_ids).values_list('object_id', flat=True))


def contacts_of(building_ids) -> dict:
    """{building_id: [liên hệ]} — liên hệ chính đứng đầu."""
    from app.models import SiteContact

    out = {}
    for c in SiteContact.objects.filter(building_id__in=list(building_ids)):
        out.setdefault(c.building_id, []).append(
            {'id': c.id, 'name': c.name, 'position': c.position, 'phone': c.phone, 'note': c.note,
             'is_primary': c.is_primary},
        )
    return out


def customer_fallbacks(customer_ids) -> dict:
    """{customer_id: {address, contact_name, contact_phone}} — thông tin cấp khách hàng dùng khi công trình chưa có
    (người dùng chốt 2026-12-18: liên hệ nhập Excel nằm ở khách hàng, SiteContact còn trống)."""
    from app.models import Customer, CustomerContact

    ids = [i for i in set(customer_ids) if i]
    if not ids:
        return {}
    primary = {}
    for c in CustomerContact.objects.filter(customer_id__in=ids).order_by('-is_primary', 'sort_order', 'id'):
        primary.setdefault(c.customer_id, c)
    out = {}
    for cid, address, phone in Customer.objects.filter(pk__in=ids).values_list('id', 'address', 'phone'):
        c = primary.get(cid)
        out[cid] = {
            'address': (address or '').strip(),
            'contact_name': c.name if c else '',
            'contact_phone': (c.phone if c and c.phone else '') or (phone or '').strip(),
        }
    return out


def fill_values(address, contact_name, contact_phone, fallback) -> dict:
    """Giá trị điền vào form: của công trình trước, thiếu thì của khách hàng. `*_from` = 'site' | 'customer' | ''."""
    fb = fallback or {}
    out = {}
    if address:
        out.update(address=address, address_from='site')
    else:
        out.update(address=fb.get('address') or '', address_from='customer' if fb.get('address') else '')
    if contact_name or contact_phone:
        out.update(contact_name=contact_name or '', contact_phone=contact_phone or '', contact_from='site')
    else:
        name, phone = fb.get('contact_name') or '', fb.get('contact_phone') or ''
        out.update(contact_name=name, contact_phone=phone, contact_from='customer' if name or phone else '')
    return out


def site_payload(building, contacts=None, customer=None, fallback=None) -> dict:
    contacts = contacts or []
    primary = contacts[0] if contacts else None
    contact_name = primary['name'] if primary else ''
    contact_phone = primary['phone'] if primary else ''
    return {
        'id': building.id, 'name': building.name, 'code': building.code, 'type': building.building_type,
        'address': building.address or '', 'status': building.status,
        'zone': building.parent.name if building.parent_id and building.parent else '',
        'contact_name': contact_name,
        'contact_phone': contact_phone,
        'contacts': contacts,
        'customer': customer,
        # Giá trị điền vào phiếu (công trình → khách hàng); các trường trên là của chính công trình
        'fill': fill_values(building.address or '', contact_name, contact_phone, fallback),
    }


def sites_by_id(building_ids) -> dict:
    """{building_id: site_payload} cho ô «Công trình» của phiếu (một lượt truy vấn)."""
    from app.models import Building
    from app.services import customer_links as cl

    ids = [i for i in set(building_ids) if i]
    if not ids:
        return {}
    contacts = contacts_of(ids)
    customers = cl.customers_for('building', ids)
    fallbacks = customer_fallbacks(c['id'] for c in customers.values() if c)
    return {
        b.id: site_payload(
            b, contacts.get(b.id), customers.get(b.id),
            fallbacks.get((customers.get(b.id) or {}).get('id')),
        )
        for b in Building.objects.filter(pk__in=ids).select_related('parent')
    }


def site_options() -> list[dict]:
    """Mọi công trình (bảo trì + công trình khách hàng) cho ô chọn: tên, mã, loại, địa chỉ, liên hệ chính,
    khách hàng. Ngừng hoạt động bỏ qua."""
    from app.models import Building, CustomerLink, SiteContact

    customers = {}
    for bid, cid in CustomerLink.objects.filter(kind='building', customer__isnull=False).values_list('object_id', 'customer_id'):
        customers[bid] = cid
    primary = {}
    for c in SiteContact.objects.order_by('-is_primary', 'sort_order', 'id'):
        primary.setdefault(c.building_id, c)
    fallbacks = customer_fallbacks(customers.values())
    out = []
    for b in (Building.objects.filter(building_type__in=SITE_TYPES).exclude(status='inactive')
              .select_related('parent').order_by('name')):
        c = primary.get(b.id)
        contact_name, contact_phone = (c.name if c else ''), (c.phone if c else '')
        out.append({
            'id': b.id, 'name': b.name, 'code': b.code, 'type': b.building_type,
            'zone': b.parent.name if b.parent_id else '',
            'address': b.address or '',
            'contact_name': contact_name, 'contact_phone': contact_phone,
            'customer_id': customers.get(b.id),
            'fill': fill_values(b.address or '', contact_name, contact_phone, fallbacks.get(customers.get(b.id))),
        })
    return out


# ---------------------------------------------------------------- Ghi công trình

def _organization():
    from app.models import Organization

    return Organization.objects.order_by('id').first()


def set_contacts(building, contacts):
    """Ghi lại cả danh sách liên hệ tại công trình; đúng một người chính (người đầu nếu không chọn)."""
    from app.models import SiteContact

    rows = []
    for item in (contacts or [])[:MAX_CONTACTS]:
        name = clean(item.get('name'))
        if not name:
            continue
        rows.append({
            'name': name[:120], 'position': clean(item.get('position'))[:120],
            'phone': clean_phone(item.get('phone'))[:40], 'note': clean(item.get('note'))[:255],
            'is_primary': bool(item.get('is_primary')),
        })
    if rows and not any(r['is_primary'] for r in rows):
        rows[0]['is_primary'] = True
    seen = False
    for r in rows:
        if r['is_primary'] and seen:
            r['is_primary'] = False
        seen = seen or r['is_primary']
    SiteContact.objects.filter(building=building).delete()
    SiteContact.objects.bulk_create([SiteContact(building=building, sort_order=i, **r) for i, r in enumerate(rows)])


def _check_name(name, customer_id, exclude_id=None):
    """Không trùng tên với công trình khác của CÙNG khách hàng (khác khách hàng thì được — vd. «Kho»)."""
    from app.models import Building
    from app.services import customer_links as cl

    if not customer_id:
        return
    ids = [bid for bid, c in cl.customers_for('building', list(
        Building.objects.filter(building_type__in=SITE_TYPES).exclude(pk=exclude_id).values_list('pk', flat=True),
    )).items() if c and c['id'] == customer_id]
    key = fold(name)
    for other in Building.objects.filter(pk__in=ids).only('name'):
        if fold(other.name) == key:
            raise SiteError(f'Khách hàng đã có công trình «{other.name}».')


def create_site(data, *, customer_id=None, user=None):
    """Tạo công trình khách hàng (không bảo trì). data: name, code?, address?, contacts?"""
    from app.models import Building
    from app.services import customer_links as cl

    name = clean(data.get('name'))[:255]
    if not name:
        raise SiteError('Nhập tên công trình.')
    _check_name(name, customer_id)
    code = clean(data.get('code'))[:50]
    if code and Building.objects.filter(code__iexact=code).exists():
        raise SiteError(f'Mã công trình «{code}» đã dùng.')
    org = _organization()
    if org is None:
        raise SiteError('Chưa có tổ chức để tạo công trình.')
    with transaction.atomic():
        b = Building.objects.create(
            organization=org, name=name, code=code or f'TMP-{uuid.uuid4().hex[:12]}',
            address=clean(data.get('address'))[:500] or None, building_type=SITE, status='active',
        )
        if not code:  # mã theo id — không bao giờ dùng lại
            b.code = f'CT-{b.pk:05d}'
            Building.objects.filter(pk=b.pk).update(code=b.code)
        if 'contacts' in data:
            set_contacts(b, data.get('contacts'))
        if customer_id:
            cl.set_link('building', b.pk, customer_id, method='manual', user=user)
    return b


def update_site(building, data, *, user=None):
    """Sửa tên / mã / địa chỉ / liên hệ / khách hàng của một công trình (mọi loại)."""
    from app.models import Building
    from app.services import customer_links as cl

    fields = []
    customer_id = data['customer_id'] if 'customer_id' in data else cl.customer_id_of('building', building.pk)
    if 'name' in data:
        name = clean(data.get('name'))[:255]
        if not name:
            raise SiteError('Nhập tên công trình.')
        _check_name(name, customer_id, exclude_id=building.pk)
        building.name = name
        fields.append('name')
    if 'code' in data and clean(data.get('code')):
        code = clean(data.get('code'))[:50]
        if Building.objects.filter(code__iexact=code).exclude(pk=building.pk).exists():
            raise SiteError(f'Mã công trình «{code}» đã dùng.')
        building.code = code
        fields.append('code')
    if 'address' in data:
        building.address = clean(data.get('address'))[:500] or None
        fields.append('address')
    with transaction.atomic():
        if fields:
            building.save(update_fields=[*fields, 'updated_at'])
            if 'name' in fields:
                sync_names(building)
        if 'contacts' in data:
            set_contacts(building, data.get('contacts'))
        if 'customer_id' in data:
            cl.set_link('building', building.pk, data['customer_id'], method='manual', user=user)
    return building


def sync_names(building):
    """Đổi tên công trình → tên công trình trên các phiếu Sửa chữa / Hạng mục nhỏ / Dự án của nó."""
    from app.models import ConstructionWork, Project, Repair

    Repair.objects.filter(pk__in=work_ids_at([building.pk], 'repair')).update(building_name=building.name)
    ConstructionWork.objects.filter(pk__in=work_ids_at([building.pk], 'construction')).update(building_name=building.name)
    Project.objects.filter(building=building).update(building_name=building.name)


# ---------------------------------------------------------------- Phiếu ↔ công trình

def set_site(kind, obj, building_id, *, user=None, job_customer_id=None):
    """Gắn phiếu vào công trình (building_id None = bỏ). Đồng bộ tên công trình trên phiếu và khách hàng:
    công trình có khách hàng → phiếu theo khách hàng đó; chưa có mà phiếu có khách hàng → công trình nhận."""
    from app.models import Building, ConstructionWork, Project, Repair, WorkSite
    from app.services import customer_links as cl

    model = {'repair': Repair, 'construction': ConstructionWork, 'project': Project}[kind]
    if building_id is None:
        if kind == 'project':
            Project.objects.filter(pk=obj.pk).update(building=None)
        else:
            WorkSite.objects.filter(kind=kind, object_id=obj.pk).delete()
        return None
    building = Building.objects.filter(pk=building_id, building_type__in=SITE_TYPES).first()
    if building is None:
        raise SiteError('Công trình không tồn tại.')
    with transaction.atomic():
        if kind == 'project':
            Project.objects.filter(pk=obj.pk).update(building=building, building_name=building.name)
        else:
            WorkSite.objects.update_or_create(kind=kind, object_id=obj.pk, defaults={'building': building})
            model.objects.filter(pk=obj.pk).update(building_name=building.name)
        obj.building_name = building.name
        site_customer = cl.customer_id_of('building', building.pk)
        if site_customer:
            cl.set_link(kind, obj.pk, site_customer, method='site', user=user)
        elif job_customer_id:
            cl.set_link('building', building.pk, job_customer_id, method='manual', user=user)
    return building


def propagate_customer(building_id, customer_id):
    """Công trình đổi khách hàng → phiếu Sửa chữa / Hạng mục nhỏ / Dự án của công trình đổi theo."""
    from app.models import CustomerLink

    if not customer_id or not tables_ready():
        return 0
    n = 0
    for kind in SITE_KINDS:
        for oid in work_ids_at([building_id], kind):
            CustomerLink.objects.update_or_create(kind=kind, object_id=oid,
                                                  defaults={'customer_id': customer_id, 'method': 'site'})
            n += 1
    return n


def promote_name(customer, name, *, user=None):
    """Tên công trình chỉ ghi trên phiếu → tạo công trình khách hàng + gắn mọi phiếu Sửa chữa / Hạng mục nhỏ /
    Dự án của khách hàng ghi tên đó (khớp không dấu). Trả (công trình, số phiếu)."""
    from app.models import ConstructionWork, CustomerLink, Project, Repair

    key = fold(name)
    if not key:
        raise SiteError('Thiếu tên công trình.')
    jobs = []
    for kind, model in (('repair', Repair), ('construction', ConstructionWork), ('project', Project)):
        ids = CustomerLink.objects.filter(kind=kind, customer=customer).values_list('object_id', flat=True)
        for obj in model.objects.filter(pk__in=list(ids)).only('id', 'building_name'):
            if fold(obj.building_name) == key and not site_ids_for(kind, [obj.pk]):
                jobs.append((kind, obj))
    with transaction.atomic():
        building = create_site({'name': clean(name)}, customer_id=customer.id, user=user)
        for kind, obj in jobs:
            set_site(kind, obj, building.pk, user=user)
    return building, len(jobs)


def link_existing(apply=False, create=False) -> dict:
    """Phiếu Sửa chữa / Hạng mục nhỏ / Dự án chưa có công trình mà tên trên phiếu trùng (không dấu) tên MỘT công
    trình của cùng khách hàng (hoặc một công trình duy nhất trong danh mục khi phiếu chưa có khách hàng) → gắn.
    `create`: Hạng mục nhỏ / Dự án còn lại đã có khách hàng → tạo công trình khách hàng theo tên trên phiếu (một
    công trình cho mọi phiếu cùng khách hàng + cùng tên). Sửa chữa không bao giờ tự tạo (khách lẻ ghi tên người)."""
    from app.models import Building, ConstructionWork, CustomerLink, Project, Repair

    by_name = {}
    for b in Building.objects.filter(building_type__in=SITE_TYPES).only('id', 'name'):
        by_name.setdefault(fold(b.name), []).append(b.id)
    owner = dict(CustomerLink.objects.filter(kind='building', customer__isnull=False).values_list('object_id', 'customer_id'))
    result = {}
    with transaction.atomic():
        for kind, model in (('repair', Repair), ('construction', ConstructionWork), ('project', Project)):
            linked = set(site_ids_for(kind, list(model.objects.values_list('pk', flat=True))))
            cust = dict(CustomerLink.objects.filter(kind=kind).values_list('object_id', 'customer_id'))
            matched = left = created = 0
            for obj in model.objects.exclude(pk__in=linked).only('id', 'building_name'):
                cands = by_name.get(fold(obj.building_name), [])
                cid = cust.get(obj.pk)
                if cid:
                    cands = [b for b in cands if owner.get(b) in (cid, None)]
                if len(cands) == 1:
                    matched += 1
                    if apply:
                        set_site(kind, obj, cands[0], job_customer_id=cid)
                elif create and kind != 'repair' and cid and not cands and fold(obj.building_name):
                    created += 1
                    if apply:
                        b = create_site({'name': obj.building_name}, customer_id=cid)
                        by_name.setdefault(fold(b.name), []).append(b.id)
                        owner[b.id] = cid
                        set_site(kind, obj, b.id, job_customer_id=cid)
                    else:  # chạy thử: phiếu sau cùng tên + khách hàng dùng chung công trình «sẽ tạo»
                        fake = -(created)
                        by_name.setdefault(fold(obj.building_name), []).append(fake)
                        owner[fake] = cid
                else:
                    left += 1
            result[kind] = {'matched': matched, 'created': created, 'left': left, 'linked_before': len(linked)}
        if not apply:
            transaction.set_rollback(True)
    return result
