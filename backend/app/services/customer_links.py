"""Gắn công trình / phiếu vào khách hàng (GĐ2 + GĐ3, 2026-11-28).

Mô hình (người dùng chốt): Nhóm → Khách hàng → Công trình. Lưu ở bảng riêng CustomerLink (kind + object_id):
  • building     — Công trình bảo trì. Sự cố + Bảo trì (Điều phối, Kế hoạch) KHÔNG có liên kết riêng:
                   khách hàng = khách hàng của công trình (`customer_of_buildings`).
  • repair / construction / warranty — phiếu chỉ có tên công trình gõ tay → gắn trực tiếp.
  • project      — dự án có công trình đã gắn → theo công trình; không thì theo tên.
Dòng liên kết có `customer = None` = người dùng đã xác nhận «không thuộc khách hàng nào» → không tự gắn lại.

Tự gắn theo tên (`match`): tên trên phiếu (không dấu, không phân biệt hoa thường, gộp khoảng trắng) trùng đúng
tên khách hàng hoặc một «tên khác» (`Customer.aliases`) của đúng MỘT khách hàng. Không khớp / khớp nhiều →
màn «Chưa gắn khách hàng» (`unlinked`) với gợi ý gần giống (`suggest`). Phiếu mới / sửa chưa có liên kết tự gắn
ở post_save (signals_customer_links.py) — không bao giờ làm hỏng việc lưu phiếu.
"""
from __future__ import annotations

import difflib
import logging

from django.db import transaction

from app.services.customers import clean, fold

logger = logging.getLogger(__name__)

KINDS = ('building', 'repair', 'construction', 'project', 'warranty')
KIND_LABEL = {
    'building': 'Công trình',  # bảo trì + công trình khách hàng (customer_sites) — tách số trong summary()
    'repair': 'Sửa chữa',
    'construction': 'Hạng mục nhỏ',
    'project': 'Dự án',
    'warranty': 'Công trình bảo hành',
}
SUGGEST_LIMIT = 3


def _model(kind):
    from app import models as m

    return {
        'building': m.Building,
        'repair': m.Repair,
        'construction': m.ConstructionWork,
        'project': m.Project,
        'warranty': m.WarrantyProject,
    }[kind]


def kind_of(instance):
    from app import models as m

    for kind, cls in (('building', m.Building), ('repair', m.Repair), ('construction', m.ConstructionWork),
                      ('project', m.Project), ('warranty', m.WarrantyProject)):
        if isinstance(instance, cls):
            return kind
    return None


def base_queryset(kind):
    """Bản ghi được gắn: công trình = loại «Công trình» (bỏ Danh mục / Khu vực)."""
    qs = _model(kind).objects.all()
    if kind == 'building':  # công trình bảo trì + công trình khách hàng (services/customer_sites.py)
        qs = qs.filter(building_type__in=('building', 'site'))
    return qs


def display_name(kind, obj) -> str:
    """Tên dùng để khớp khách hàng (tên công trình trên phiếu)."""
    if kind == 'building':
        return clean(obj.name)
    if kind in ('repair', 'construction'):
        return clean(obj.building_name)
    if kind == 'project':
        return clean(obj.building_name or (obj.building.name if obj.building_id else '') or obj.name)
    if kind == 'warranty':
        return clean(obj.name)
    return ''


def _subtitle(kind, obj) -> str:
    if kind == 'building':
        return obj.code or ''
    if kind == 'repair':
        first = (obj.description or '').strip().splitlines()
        return ' · '.join(x for x in [first[0][:60] if first else '', obj.equipment_name or ''] if x)
    if kind == 'construction':
        return obj.name or ''
    if kind == 'project':
        return f'{obj.code} · {obj.name}'
    if kind == 'warranty':
        return obj.code or ''
    return ''


def _date(kind, obj):
    value = {
        'repair': getattr(obj, 'receive_date', None),
        'construction': getattr(obj, 'start_date', None),
        'project': getattr(obj, 'start_date', None),
        'warranty': getattr(obj, 'start_date', None),
    }.get(kind) or getattr(obj, 'created_at', None)
    return value.date().isoformat() if hasattr(value, 'date') and callable(value.date) else (value.isoformat() if value else None)


# ---------------------------------------------------------------- Khớp tên

def name_index():
    """{tên không dấu: {customer_id}} từ tên + tên khác của mọi khách hàng."""
    from app.models import Customer

    index = {}
    for cid, name, aliases in Customer.objects.values_list('id', 'name', 'aliases'):
        for value in [name, *(aliases or [])]:
            key = fold(value)
            if key:
                index.setdefault(key, set()).add(cid)
    return index


def match(name, index=None):
    """Id khách hàng khi tên khớp đúng một khách hàng, không thì None."""
    key = fold(name)
    if not key:
        return None
    ids = (index if index is not None else name_index()).get(key) or set()
    return next(iter(ids)) if len(ids) == 1 else None


def suggest(name, customers, limit=SUGGEST_LIMIT):
    """Gợi ý khách hàng gần giống tên (chứa nhau hoặc giống ≥ 75%), xếp giống nhất trước."""
    key = fold(name)
    if not key:
        return []
    scored = []
    for c in customers:
        best = 0.0
        for value in [c['name'], *(c['aliases'] or [])]:
            other = fold(value)
            if not other:
                continue
            if other == key:
                score = 1.0
            elif len(min(key, other, key=len)) >= 4 and (key in other or other in key):
                score = 0.9
            else:
                score = difflib.SequenceMatcher(None, key, other).ratio()
            best = max(best, score)
        if best >= 0.75:
            scored.append((best, c))
    scored.sort(key=lambda t: (-t[0], fold(t[1]['name'])))
    return [{'id': c['id'], 'code': c['code'], 'name': c['name'], 'score': round(s, 2)} for s, c in scored[:limit]]


# ---------------------------------------------------------------- Đọc

def _payload(customer):
    return {'id': customer.id, 'code': customer.code, 'name': customer.name} if customer else None


def customers_for(kind, ids):
    """{object_id: {id, code, name} | None} cho các bản ghi có dòng liên kết (None = đã xác nhận không thuộc KH)."""
    from app.models import CustomerLink

    ids = [i for i in ids if i]
    if not ids:
        return {}
    rows = CustomerLink.objects.filter(kind=kind, object_id__in=ids).select_related('customer')
    return {row.object_id: _payload(row.customer) for row in rows}


def customer_of_buildings(building_ids):
    """{building_id: {id, code, name}} — dùng cho Sự cố / Bảo trì (theo công trình)."""
    return {bid: c for bid, c in customers_for('building', building_ids).items() if c}


def customer_id_of(kind, object_id):
    from app.models import CustomerLink

    return CustomerLink.objects.filter(kind=kind, object_id=object_id).values_list('customer_id', flat=True).first()


# ---------------------------------------------------------------- Ghi

def set_link(kind, object_id, customer_id, *, method='manual', user=None):
    """Gắn (customer_id) / xác nhận không thuộc KH (customer_id=None). Trả dòng liên kết."""
    from app.models import CustomerLink

    row, _ = CustomerLink.objects.update_or_create(
        kind=kind, object_id=object_id,
        defaults={
            'customer_id': customer_id,
            'method': method,
            'linked_by': user if getattr(user, 'is_authenticated', False) else None,
        },
    )
    if kind == 'building' and customer_id:  # phiếu của công trình đổi khách hàng theo (customer_sites)
        from app.services.customer_sites import propagate_customer

        propagate_customer(object_id, customer_id)
    return row


def clear_link(kind, object_id):
    """Bỏ liên kết hẳn (quay về «chưa gắn»)."""
    from app.models import CustomerLink

    CustomerLink.objects.filter(kind=kind, object_id=object_id).delete()


def guess_customer(kind, obj, index=None):
    """Khách hàng tự gắn cho một bản ghi: phiếu có công trình (Dự án: khóa ngoại; Sửa chữa / Hạng mục nhỏ:
    WorkSite) theo khách hàng của công trình, còn lại theo tên."""
    if kind in ('repair', 'construction', 'project'):
        from app.services.customer_sites import site_ids_for, tables_ready

        bid = obj.building_id if kind == 'project' else (
            site_ids_for(kind, [obj.pk]).get(obj.pk) if tables_ready() else None)
        if bid:
            cid = customer_id_of('building', bid)
            if cid:
                return cid
    return match(display_name(kind, obj), index)


def auto_link_one(kind, obj):
    """Gọi ở post_save: bản ghi chưa có dòng liên kết + tên khớp đúng một KH → gắn (method auto)."""
    from app.models import CustomerLink

    if CustomerLink.objects.filter(kind=kind, object_id=obj.pk).exists():
        return None
    cid = guess_customer(kind, obj)
    if cid:
        set_link(kind, obj.pk, cid, method='auto')
    return cid


def auto_link_all(apply=False):
    """Gắn mọi bản ghi chưa có liên kết mà tên khớp đúng một khách hàng. Trả số theo loại."""
    from app.models import CustomerLink

    index = name_index()
    result = {}
    with transaction.atomic():
        for kind in KINDS:
            linked = set(CustomerLink.objects.filter(kind=kind).values_list('object_id', flat=True))
            qs = base_queryset(kind).exclude(pk__in=linked)
            if kind == 'project':
                qs = qs.select_related('building')
            matched = left = 0
            for obj in qs.iterator():
                cid = guess_customer(kind, obj, index)
                if cid:
                    matched += 1
                    if apply:
                        set_link(kind, obj.pk, cid, method='auto')
                else:
                    left += 1
            result[kind] = {'matched': matched, 'left': left, 'linked_before': len(linked)}
        if not apply:
            transaction.set_rollback(True)
    return result


def assign_many(kind, ids, customer_id, user=None):
    """Gắn tay nhiều bản ghi cùng loại (customer_id None = không thuộc khách hàng nào)."""
    if kind not in KINDS:
        raise ValueError('Loại không hợp lệ.')
    valid = set(base_queryset(kind).filter(pk__in=ids).values_list('pk', flat=True))
    with transaction.atomic():
        for oid in valid:
            set_link(kind, oid, customer_id, method='manual', user=user)
    return len(valid)


def set_customer_buildings(customer, building_ids, user=None):
    """Danh sách công trình của khách hàng = building_ids: công trình mới gắn vào, công trình bỏ ra → chưa gắn."""
    from app.models import CustomerLink

    from app.models import Building

    # Chỉ công trình BẢO TRÌ (ô chọn ở form khách hàng); công trình khách hàng (loại site) quản lý ở tab Công trình
    maint = Building.objects.filter(building_type='building')
    wanted = set(maint.filter(pk__in=building_ids).values_list('pk', flat=True))
    current = set(maint.filter(pk__in=CustomerLink.objects.filter(kind='building', customer=customer)
                               .values_list('object_id', flat=True)).values_list('pk', flat=True))
    with transaction.atomic():
        CustomerLink.objects.filter(kind='building', customer=customer, object_id__in=current - wanted).delete()
        for bid in wanted - current:
            set_link('building', bid, customer.id, method='manual', user=user)
    return {'added': len(wanted - current), 'removed': len(current - wanted)}


def move_links(source_ids, target_id):
    """Gộp khách hàng: chuyển mọi liên kết của khách hàng nguồn sang khách hàng giữ lại."""
    from app.models import CustomerLink

    return CustomerLink.objects.filter(customer_id__in=source_ids).update(customer_id=target_id)


# ---------------------------------------------------------------- Màn «Chưa gắn khách hàng»

def unlinked(kind, limit=500):
    """Bản ghi chưa có dòng liên kết, kèm gợi ý. Nhóm theo tên để gắn một lần cho mọi phiếu cùng tên."""
    from app.models import Customer, CustomerLink

    linked = set(CustomerLink.objects.filter(kind=kind).values_list('object_id', flat=True))
    qs = base_queryset(kind).exclude(pk__in=linked).order_by('-pk')
    if kind == 'project':
        qs = qs.select_related('building')
    customers = list(Customer.objects.values('id', 'code', 'name', 'aliases'))
    groups = {}
    total = 0
    for obj in qs.iterator():
        total += 1
        name = display_name(kind, obj) or '(chưa ghi tên)'
        key = fold(name)
        group = groups.get(key)
        if group is None:
            if len(groups) >= limit:
                continue
            group = groups[key] = {'name': name, 'ids': [], 'items': [], 'suggestions': None}
        group['ids'].append(obj.pk)
        if len(group['items']) < 5:
            group['items'].append({'id': obj.pk, 'label': _subtitle(kind, obj), 'date': _date(kind, obj)})
    out = []
    for key, group in groups.items():
        group['suggestions'] = suggest(group['name'], customers)
        group['count'] = len(group['ids'])
        out.append(group)
    out.sort(key=lambda g: (-g['count'], fold(g['name'])))
    return {'kind': kind, 'total': total, 'groups': out}


def summary():
    """Số bản ghi đã gắn / đã xác nhận không thuộc KH / chưa gắn theo loại."""
    from app.models import CustomerLink
    from django.db.models import Count, Q

    out = {}
    for kind in KINDS:
        total = base_queryset(kind).count()
        agg = CustomerLink.objects.filter(kind=kind).aggregate(
            linked=Count('id', filter=Q(customer__isnull=False)),
            none=Count('id', filter=Q(customer__isnull=True)),
        )
        out[kind] = {
            'label': KIND_LABEL[kind], 'total': total, 'linked': agg['linked'], 'none': agg['none'],
            'unlinked': max(total - agg['linked'] - agg['none'], 0),
        }
        if kind == 'building':  # số khớp trang Công trình bảo trì: bảo trì (hoạt động / ngừng) tách khỏi công trình KH
            from app.models import Building

            maint = Building.objects.filter(building_type='building')
            out[kind]['parts'] = {
                'maintenance_active': maint.exclude(status='inactive').count(),
                'maintenance_inactive': maint.filter(status='inactive').count(),
                'site': Building.objects.filter(building_type='site').count(),
            }
    return out


def stats_by_customer():
    """{customer_id: {building, repair, construction, project, warranty, incident}} cho danh sách khách hàng."""
    from app.models import CustomerLink, Incident
    from django.db.models import Count

    stats = {}
    for row in (CustomerLink.objects.filter(customer__isnull=False)
                .values('customer_id', 'kind').annotate(n=Count('id'))):
        stats.setdefault(row['customer_id'], {})[row['kind']] = row['n']
    buildings = {}
    for bid, cid in CustomerLink.objects.filter(kind='building', customer__isnull=False).values_list('object_id', 'customer_id'):
        buildings[bid] = cid
    if buildings:
        for row in Incident.objects.filter(building_id__in=buildings).values('building_id').annotate(n=Count('id')):
            cid = buildings[row['building_id']]
            stats.setdefault(cid, {})
            stats[cid]['incident'] = stats[cid].get('incident', 0) + row['n']
    return stats


def customer_buildings(customer_id):
    from app.models import Building, CustomerLink

    ids = CustomerLink.objects.filter(kind='building', customer_id=customer_id).values_list('object_id', flat=True)
    return [
        {'id': b.id, 'name': b.name, 'code': b.code, 'zone': b.parent.name if b.parent_id else '',
         'address': b.address or '', 'status': b.status, 'type': b.building_type}
        for b in Building.objects.filter(pk__in=list(ids)).select_related('parent').order_by('name')
    ]


def picker_options():
    """Khách hàng đang hợp tác cho ô chọn: tên, mã, nhóm, địa chỉ, liên hệ chính, tên khác, công trình đã gắn."""
    from app.models import Building, Customer, CustomerLink

    links = list(CustomerLink.objects.filter(kind='building', customer__isnull=False).values_list('object_id', 'customer_id'))
    info = {pk: (name, address) for pk, name, address in
            Building.objects.filter(pk__in=[b for b, _ in links]).values_list('pk', 'name', 'address')}
    buildings = {}
    for bid, cid in links:
        if bid in info:
            buildings.setdefault(cid, []).append({'id': bid, 'name': info[bid][0], 'address': info[bid][1] or ''})
    out = []
    qs = Customer.objects.filter(status='active').select_related('group').prefetch_related('contacts').order_by('name')
    for c in qs:
        contacts = list(c.contacts.all())
        primary = next((x for x in contacts if x.is_primary), contacts[0] if contacts else None)
        out.append({
            'id': c.id, 'code': c.code, 'name': c.name, 'kind': c.kind,
            'group_id': c.group_id,
            'group_name': c.group.name if c.group_id else '',
            'address': c.address, 'phone': c.phone,
            'contact_name': primary.name if primary else '',
            'contact_phone': (primary.phone if primary else '') or '',
            'aliases': c.aliases or [],
            'buildings': sorted(buildings.get(c.id, []), key=lambda b: fold(b['name'])),
        })
    return out
