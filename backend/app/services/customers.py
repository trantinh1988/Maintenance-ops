"""Khách hàng (2026-11-28, GĐ1) — Nhóm khách hàng → Khách hàng → Công trình.

Người dùng chốt:
  • Mỗi siêu thị Co.opmart là một khách hàng riêng; nhóm «Siêu thị Co.opmart» gom lại để lọc.
  • Khách lẻ: mỗi người một khách hàng (kind = person).
  • Một khách hàng có nhiều công trình (BAT, Mobifone, Shell…); nhà thầu làm tại công trình của người khác
    («Nam Việt – CM Nguyễn Đình Chiểu») → khách hàng là nhà thầu, công trình là siêu thị.
  • GĐ1 chỉ có bảng Khách hàng; liên kết công trình / phiếu ở GĐ2 (dùng `Customer.aliases`).

Luật:
  • Mã `KH-0001` do máy chủ cấp (tăng dần, không dùng lại), không sửa qua API.
  • Tên không trùng (so không dấu, không phân biệt hoa thường, gộp khoảng trắng).
  • Nhập Excel (`parse` → xem trước, `commit` → tạo): cột nhận theo tên tiêu đề, kể cả file
    DANH_SACH_KHACH_HANG_NHAP.xlsx do GĐ0 sinh — dòng có «Bỏ» bị bỏ qua, dòng có «Gộp vào mã KH»
    gộp vào dòng mang mã tạm đó (tên cũ thành tên khác / alias, SĐT + người liên hệ khác thành liên hệ phụ).
"""
from __future__ import annotations

import io
import re

from django.db import transaction

from app.text_fold import fold_text

CODE_PREFIX = 'KH-'
CODE_RE = re.compile(r'^KH-(\d+)$')
MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 2000
MAX_ALIASES = 30

# Nhóm tạo sẵn khi migrate (người dùng sửa / thêm / bớt ở trang Khách hàng)
DEFAULT_GROUPS = [
    ('Siêu thị Co.opmart', '#1677ff'),
    ('Cửa hàng Co.op Smile / Co.op Food', '#4096ff'),
    ('Siêu thị GO! / Big C', '#d4380d'),
    ('Siêu thị Finelife', '#08979c'),
    ('Siêu thị khác', '#13a8a8'),
    ('Trung tâm thương mại', '#722ed1'),
    ('Khách sạn', '#c41d7f'),
    ('Bệnh viện', '#cf1322'),
    ('Ngân hàng', '#d48806'),
    ('Trường học', '#389e0d'),
    ('Cơ quan / Ngoại giao', '#531dab'),
    ('Văn phòng / Tòa nhà / Chung cư', '#2f54eb'),
    ('Doanh nghiệp / Nhà máy / Kho', '#595959'),
    ('Khách lẻ', '#fa8c16'),
]
PERSON_GROUP = 'khach le'


def fold(value) -> str:
    return ' '.join(fold_text(str(value or '')).lower().split())


def clean(value, limit=None) -> str:
    text = ' '.join(str(value or '').split())
    return text[:limit] if limit else text


def clean_phone(value) -> str:
    """Giữ số điện thoại như người dùng nhập, chỉ gộp khoảng trắng; +84… → 0…"""
    text = clean(value, 50)
    digits = re.sub(r'\D', '', text)
    if text.startswith('+84') and len(digits) >= 11:
        return '0' + digits[2:]
    return text


def valid_email(value) -> bool:
    return bool(re.match(r'^[^@\s]+@[^@\s]+\.[^@\s]+$', value or ''))


def find_duplicate(name, exclude_id=None):
    """Khách hàng khác có cùng tên (không dấu / hoa thường) — trả (id, code, name) hoặc None."""
    from app.models import Customer

    key = fold(name)
    if not key:
        return None
    for row in Customer.objects.exclude(pk=exclude_id).values_list('id', 'code', 'name'):
        if fold(row[2]) == key:
            return row
    return None


def format_code(number: int) -> str:
    return f'{CODE_PREFIX}{number:04d}'


def create_customer(fields: dict, contacts=None, user=None):
    """Tạo khách hàng; mã = KH-<id>. Id tự tăng của MySQL không cấp lại sau khi xóa, nên mã của khách
    hàng đã xóa không bao giờ thành mã của người khác (lỗi bản đầu: lấy max mã còn lại + 1 → cấp lại)."""
    from uuid import uuid4

    from app.models import Customer

    with transaction.atomic():
        row = Customer.objects.create(
            code=f'TMP-{uuid4().hex[:14]}',
            created_by=user if getattr(user, 'is_authenticated', False) else None,
            **fields,
        )
        row.code = format_code(row.pk)
        Customer.objects.filter(pk=row.pk).update(code=row.code)
        set_contacts(row, contacts or [])
        return row


def set_contacts(customer, contacts):
    """Ghi lại toàn bộ người liên hệ (giữ thứ tự gửi lên; đúng một người chính nếu có ai)."""
    from app.models import CustomerContact

    rows = []
    for idx, item in enumerate(contacts or []):
        name = clean(item.get('name'), 150)
        phone = clean_phone(item.get('phone'))
        email = clean(item.get('email'), 254)
        if not (name or phone or email):
            continue
        rows.append(CustomerContact(
            customer=customer,
            name=name or phone or email,
            position=clean(item.get('position'), 100),
            phone=phone,
            email=email,
            note=clean(item.get('note'), 255),
            is_primary=bool(item.get('is_primary')),
            sort_order=idx,
        ))
    if rows and not any(r.is_primary for r in rows):
        rows[0].is_primary = True
    seen_primary = False
    for r in rows:
        if r.is_primary and seen_primary:
            r.is_primary = False
        seen_primary = seen_primary or r.is_primary
    customer.contacts.all().delete()
    CustomerContact.objects.bulk_create(rows)


def ensure_default_groups(apps=None):
    model = (apps.get_model('app', 'CustomerGroup') if apps else None)
    if model is None:
        from app.models import CustomerGroup as model  # noqa: N813
    for idx, (name, color) in enumerate(DEFAULT_GROUPS):
        model.objects.get_or_create(name=name, defaults={'color': color, 'sort_order': (idx + 1) * 10})


# ---------------------------------------------------------------- Nhập Excel

class ImportFileError(ValueError):
    pass


HEADERS = {
    'temp_code': ('ma kh (tam)', 'ma kh', 'ma khach hang'),
    'name': ('ten khach hang', 'ten cong ty', 'khach hang', 'ten'),
    'group': ('nhom', 'nhom khach hang'),
    'kind': ('loai', 'loai khach hang'),
    'address': ('dia chi',),
    'contact': ('nguoi lien he',),
    'position': ('chuc vu',),
    'phone': ('sdt', 'so dien thoai', 'dien thoai'),
    'other_phones': ('sdt khac',),
    'email': ('email', 'e-mail'),
    'tax_code': ('ma so thue', 'mst'),
    'note': ('ghi chu',),
    'merge_into': ('gop vao ma kh',),
    'skip': ('bo',),
}
ALIAS_HEADER = 'cac cach viet'


def _cell(value) -> str:
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).strip()


def _spellings(text) -> list[str]:
    """«Coopmart X (3)\\nCo.opmart X (1)» → ['Coopmart X', 'Co.opmart X']"""
    out = []
    for line in str(text or '').splitlines():
        name = clean(re.sub(r'\s*\(\d+\)\s*$', '', line))
        if name:
            out.append(name)
    return out


def _read_rows(data):
    try:
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception:
        raise ImportFileError('Không đọc được file. Hãy dùng file Excel (.xlsx).')
    ws = next((s for s in wb.worksheets if fold(s.title) == 'khach hang'), wb.worksheets[0])
    rows = list(ws.iter_rows(values_only=True))
    for idx, row in enumerate(rows[:10]):
        cols = {}
        for ci, value in enumerate(row):
            key = fold(value).replace('*', '').strip()
            if key.startswith(ALIAS_HEADER):
                cols.setdefault('aliases', ci)
            for field, names in HEADERS.items():
                if key in names and field not in cols:
                    cols[field] = ci
        if 'name' in cols:
            body = []
            for offset, raw in enumerate(rows[idx + 1:]):
                rec = {f: _cell(raw[ci]) if ci < len(raw) else '' for f, ci in cols.items()}
                if any(rec.values()):
                    rec['line'] = idx + 2 + offset
                    body.append(rec)
            return body
    raise ImportFileError('Không thấy cột «Tên khách hàng». Hãy dùng file mẫu.')


def parse(data):
    """Xem trước: mỗi dòng file một kết quả (ok · merged · duplicate · skipped · error)."""
    from app.models import Customer, CustomerGroup

    body = _read_rows(data)
    if len(body) > MAX_IMPORT_ROWS:
        raise ImportFileError(f'Tối đa {MAX_IMPORT_ROWS} dòng mỗi lần nhập.')

    groups = {fold(g.name): g.name for g in CustomerGroup.objects.all()}
    existing = {fold(n): c for c, n in Customer.objects.values_list('code', 'name')}
    by_temp = {}
    for rec in body:
        if rec.get('temp_code') and not rec.get('skip'):
            by_temp.setdefault(rec['temp_code'].upper(), rec)

    # Gộp: dòng có «Gộp vào mã KH» trỏ tới dòng đích (đi theo chuỗi A → B → C)
    def target_of(rec):
        seen = set()
        cur = rec
        while cur.get('merge_into'):
            code = cur['merge_into'].upper()
            if code in seen or code not in by_temp:
                return None
            seen.add(code)
            cur = by_temp[code]
        return cur

    out, members = [], {}
    for rec in body:
        if rec.get('skip'):
            out.append({'line': rec['line'], 'name': clean(rec.get('name')), 'status': 'skipped',
                        'message': 'Đánh dấu «Bỏ»'})
            continue
        if rec.get('merge_into'):
            target = target_of(rec)
            if target is None:
                out.append({'line': rec['line'], 'name': clean(rec.get('name')), 'status': 'error',
                            'message': f'Không thấy dòng có mã «{rec["merge_into"]}» để gộp vào'})
            else:
                members.setdefault(id(target), []).append(rec)
                out.append({'line': rec['line'], 'name': clean(rec.get('name')), 'status': 'merged',
                            'message': f'Gộp vào «{clean(target.get("name"))}» (dòng {target["line"]})'})
            continue
        out.append({'line': rec['line'], '_rec': rec})

    seen_names = {}
    for item in out:
        rec = item.pop('_rec', None)
        if rec is None:
            continue
        merged = members.get(id(rec), [])
        built, errors = _build(rec, merged, groups)
        item.update(built)
        key = fold(built['name'])
        if errors:
            item.update(status='error', message='; '.join(errors))
        elif key in existing:
            item.update(status='duplicate', message=f'Đã có khách hàng {existing[key]} cùng tên — bỏ qua')
        elif key in seen_names:
            item.update(status='duplicate', message=f'Trùng tên với dòng {seen_names[key]} — bỏ qua')
        else:
            seen_names[key] = rec['line']
            note = f'Gộp {len(merged)} dòng' if merged else ''
            if built['new_group']:
                note = '; '.join(x for x in (note, f'Tạo nhóm mới «{built["group"]}»') if x)
            item.update(status='ok', message=note)
    return out


def _build(rec, merged, groups):
    errors = []
    name = clean(rec.get('name'), 255)
    if not name:
        errors.append('Thiếu tên khách hàng')
    group_name = clean(rec.get('group'), 100)
    if fold(group_name).startswith('khac (can chon'):
        group_name = ''
    group_label = groups.get(fold(group_name), group_name)
    kind_text = fold(rec.get('kind'))
    is_person = kind_text in ('ca nhan', 'person') or (not kind_text and fold(group_label) == PERSON_GROUP)

    def first(field):
        for r in [rec, *merged]:
            v = clean(r.get(field))
            if v:
                return v
        return ''

    email = first('email')
    if email and not valid_email(email):
        errors.append(f'Email «{email}» không hợp lệ')

    contacts, phones_seen = [], set()
    main_phone = clean_phone(first('phone'))
    for r in [rec, *merged]:
        person = clean(r.get('contact'), 150)
        phone = clean_phone(r.get('phone'))
        if not person and (not phone or phone == main_phone):
            continue
        key = (fold(person), re.sub(r'\D', '', phone))
        if key in phones_seen:
            continue
        phones_seen.add(key)
        contacts.append({
            'name': person or phone,
            'position': clean(r.get('position'), 100) if r is rec else '',
            'phone': phone,
            'note': '' if r is rec else f'Từ «{clean(r.get("name"))}»',
        })
    other = []
    for r in [rec, *merged]:
        for p in re.split(r'[,;/]', r.get('other_phones') or ''):
            p = clean_phone(p)
            if p and p != main_phone and p not in other:
                other.append(p)
    note = clean(rec.get('note'))
    if other:
        note = '\n'.join(x for x in (note, f'SĐT khác: {", ".join(other[:8])}') if x)

    aliases = []
    for r in [rec, *merged]:
        for alias in [clean(r.get('name'))] + _spellings(r.get('aliases')):
            if alias and fold(alias) != fold(name) and fold(alias) not in {fold(a) for a in aliases}:
                aliases.append(alias)

    return {
        'name': name,
        'group': group_label,
        'new_group': bool(group_label) and fold(group_label) not in groups,
        'kind': 'person' if is_person else 'company',
        'address': first('address'),
        'phone': main_phone,
        'email': email,
        'tax_code': clean(first('tax_code'), 30),
        'note': note,
        'contacts': contacts,
        'aliases': aliases[:MAX_ALIASES],
        'merged_count': len(merged),
    }, errors


def commit(rows, user=None) -> dict:
    from app.models import CustomerGroup

    created = groups_created = 0
    with transaction.atomic():
        group_cache = {fold(g.name): g for g in CustomerGroup.objects.all()}
        top = max((g.sort_order for g in group_cache.values()), default=0)
        for item in rows:
            if item.get('status') != 'ok':
                continue
            group = None
            if item.get('group'):
                key = fold(item['group'])
                group = group_cache.get(key)
                if group is None:
                    top += 10
                    group = CustomerGroup.objects.create(name=item['group'], sort_order=top)
                    group_cache[key] = group
                    groups_created += 1
            create_customer({
                'name': item['name'], 'kind': item['kind'], 'group': group,
                'address': item['address'], 'phone': item['phone'], 'email': item['email'],
                'tax_code': item['tax_code'], 'note': item['note'], 'aliases': item['aliases'],
            }, item['contacts'], user=user)
            created += 1
    return {'created': created, 'groups_created': groups_created}


# ---------------------------------------------------------------- Gộp khách hàng trùng

MERGE_FIELDS = ('address', 'phone', 'email', 'tax_code')


def merge_customers(target, sources) -> int:
    """Gộp `sources` vào `target`: tên + tên khác của nguồn thành tên khác của đích, ô trống của đích lấy
    từ nguồn, người liên hệ chuyển sang (bỏ trùng tên + SĐT), ghi chú nối thêm; xóa nguồn.
    Công trình / phiếu đã gắn của nguồn chuyển sang đích (customer_links.move_links)."""
    from app.models import CustomerContact

    sources = [s for s in sources if s.pk != target.pk]
    if not sources:
        return 0
    with transaction.atomic():
        aliases = list(target.aliases or [])
        known = {fold(target.name)} | {fold(a) for a in aliases}
        notes = [target.note] if target.note else []
        contacts = list(target.contacts.all())
        keys = {(fold(c.name), re.sub(r'\D', '', c.phone)) for c in contacts}
        order = len(contacts)
        for src in sources:
            for alias in [src.name, *(src.aliases or [])]:
                if alias and fold(alias) not in known:
                    known.add(fold(alias))
                    aliases.append(alias)
            for field in MERGE_FIELDS:
                if not getattr(target, field) and getattr(src, field):
                    setattr(target, field, getattr(src, field))
            if target.group_id is None and src.group_id:
                target.group_id = src.group_id
            if src.note:
                notes.append(f'[{src.code} {src.name}] {src.note}')
            for c in src.contacts.all():
                key = (fold(c.name), re.sub(r'\D', '', c.phone))
                if key in keys:
                    continue
                keys.add(key)
                CustomerContact.objects.create(
                    customer=target, name=c.name, position=c.position, phone=c.phone, email=c.email,
                    note=c.note, is_primary=False, sort_order=order,
                )
                order += 1
        target.aliases = aliases[:MAX_ALIASES * 2]
        target.note = '\n'.join(notes)
        target.save()
        # Công trình + phiếu đã gắn của bản gộp chuyển sang bản giữ lại (xóa trước thì CASCADE mất liên kết)
        from app.services.customer_links import move_links

        move_links([src.pk for src in sources], target.pk)
        for src in sources:
            src.delete()
    return len(sources)
