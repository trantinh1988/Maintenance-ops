"""Nhập khách mời từ Excel (file mẫu tải ở trang Sự kiện → Khách mời → Nhập Excel).

Cột nhận theo tên tiêu đề (không phân biệt hoa thường / dấu): Danh xưng · Họ tên (bắt buộc) · Chức vụ ·
Công ty · Số điện thoại · Nhóm (Nội bộ / Khách hàng / Đối tác / VIP; trống = Khách hàng) · Số bàn · Ghi chú.
Trùng = cùng họ tên + số điện thoại (không có SĐT thì cùng họ tên + công ty) đã có trong sự kiện hoặc ở dòng
trên của file → bỏ qua. Kiểm tra trước (dry_run) rồi mới tạo; mỗi dòng lỗi / trùng có lý do.
"""
import io

from app.services import invite_events as ie

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 1000


class ImportError_(ValueError):
    pass


def _fold(s):
    from app.text_fold import fold_text

    return ' '.join(fold_text(str(s or '')).lower().split())


HEADERS = {
    'salutation': ('danh xung',),
    'name': ('ho ten', 'ho va ten', 'ten', 'ten khach'),
    'title': ('chuc vu',),
    'company': ('cong ty', 'don vi', 'to chuc'),
    'phone': ('so dien thoai', 'dien thoai', 'sdt'),
    'group': ('nhom',),
    'table_no': ('so ban', 'ban', 'ban so'),
    'internal_note': ('ghi chu', 'ghi chu noi bo'),
}
GROUP_WORDS = {'noi bo': 'internal', 'khach hang': 'customer', 'doi tac': 'partner', 'vip': 'vip', '': 'customer'}
LIMITS = {'salutation': 20, 'name': 150, 'title': 150, 'company': 200, 'phone': 30, 'table_no': 20, 'internal_note': 300}


def _cell(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return ' '.join(str(v).split())


def _dup_key(name, phone, company):
    digits = ''.join(ch for ch in phone if ch.isdigit())
    return (_fold(name), digits) if digits else (_fold(name), '', _fold(company))


def parse(data, event):
    from app.services.office_text import zip_bomb_reason

    bomb = zip_bomb_reason(bytes(data or b''))
    if bomb:
        raise ImportError_(bomb)
    try:
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception:
        raise ImportError_('Không đọc được file. Hãy dùng file Excel (.xlsx) theo mẫu.')
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    header_at, cols = None, {}
    for idx, row in enumerate(rows[:10]):
        found = {}
        for ci, v in enumerate(row):
            key = _fold(v).replace('*', '').strip()
            for field, names in HEADERS.items():
                if key in names and field not in found:
                    found[field] = ci
        if 'name' in found:
            header_at, cols = idx, found
            break
    if header_at is None:
        raise ImportError_('Không thấy cột «Họ tên». Hãy dùng file mẫu.')
    body = [r for r in rows[header_at + 1:] if any(_cell(v) for v in r)]
    if len(body) > MAX_ROWS:
        raise ImportError_(f'Tối đa {MAX_ROWS} khách mỗi lần nhập.')

    seen = {_dup_key(g.name, g.phone, g.company) for g in event.guests.all()}
    out = []
    for offset, raw in enumerate(body):
        line = header_at + 2 + offset
        rec = {f: _cell(raw[ci]) if ci < len(raw) else '' for f, ci in cols.items()}
        item = {f: rec.get(f, '')[:LIMITS[f]] for f in LIMITS}
        item['line'] = line
        errors = []
        if not item['name']:
            errors.append('Thiếu họ tên')
        sal = next((s for s in ie.SALUTATIONS if _fold(s) == _fold(item['salutation'])), None)
        if sal is None:
            errors.append(f'Danh xưng «{item["salutation"]}» không hợp lệ (Anh, Chị, Ông, Bà, Bạn, Em…)')
        else:
            item['salutation'] = sal
        group = GROUP_WORDS.get(_fold(rec.get('group', '')))
        if group is None:
            errors.append(f'Nhóm «{rec.get("group")}» không hợp lệ (Nội bộ, Khách hàng, Đối tác, VIP)')
        item['group'] = group or 'customer'
        key = _dup_key(item['name'], item['phone'], item['company'])
        if errors:
            item.update(status='error', message='; '.join(errors))
        elif key in seen:
            item.update(status='duplicate', message='Trùng khách đã có (cùng họ tên + SĐT / công ty) — bỏ qua')
        else:
            seen.add(key)
            item.update(status='ok', message='')
        out.append(item)
    return out


def commit(rows, event):
    from app.models import InviteGuest

    created = 0
    for item in rows:
        if item.get('status') != 'ok':
            continue
        InviteGuest.objects.create(
            event=event, code=ie.new_code(), **{f: item[f] for f in ('salutation', 'name', 'title', 'company', 'phone', 'group', 'table_no', 'internal_note')},
        )
        created += 1
    return created
