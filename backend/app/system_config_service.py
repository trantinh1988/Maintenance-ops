"""Đặt cấu hình thiết bị vào công trình và hệ thống."""
from .models import Building, SystemDeviceConfig, SystemType
from .secret_box import encrypt_secret
from .text_fold import fold_text

PORT_ERROR = 'Port phải là số từ 1 đến 65535.'


def clean_text(value, limit=255):
    return ' '.join(str(value or '').replace('\u00a0', ' ').split())[:limit]


def clean_password(value):
    return str(value or '').strip()


def clean_note(value, limit=2000):
    text = str(value or '').replace('\u00a0', ' ').replace('\r\n', '\n').replace('\r', '\n')
    lines = [' '.join(line.split()) for line in text.split('\n')]
    return '\n'.join(lines).strip()[:limit]


def parse_port(value):
    if value is None or value is False:
        return None, None
    if isinstance(value, bool):
        return None, PORT_ERROR
    if isinstance(value, float):
        if value != value or not value.is_integer():
            return None, PORT_ERROR
        value = int(value)
    if isinstance(value, int):
        if value < 1 or value > 65535:
            return None, PORT_ERROR
        return value, None
    text = str(value).strip()
    if not text:
        return None, None
    if text.endswith('.0') and text[:-2].isdigit():
        text = text[:-2]
    if not text.isdigit():
        return None, PORT_ERROR
    port = int(text)
    if port < 1 or port > 65535:
        return None, PORT_ERROR
    return port, None


def load_catalog():
    from .resource_views import build_resource_sites

    sites = build_resource_sites()
    return {
        'buildings': list(Building.objects.filter(building_type='building').only('id', 'name')),
        'systems': list(SystemType.objects.all().only('id', 'name', 'code')),
        'free_sites': {
            fold_text(item.get('name'))
            for item in sites
            if item.get('name') and not item.get('in_catalog')
        },
    }


def _buildings_named(label, catalog):
    key = fold_text(label)
    if not key:
        return []
    return [item for item in catalog['buildings'] if fold_text(item.name) == key]


def find_system(name, catalog):
    label = clean_text(name, 255)
    if not label:
        return None, 'Vui lòng nhập hệ thống.'
    key = fold_text(label)
    matches = [
        item for item in catalog['systems']
        if fold_text(item.name) == key or fold_text(item.code) == key
    ]
    if not matches:
        return None, 'Không tìm thấy hệ thống.'
    for item in matches:
        if fold_text(item.name) == key and item.name.casefold() == label.casefold():
            return item, None
    name_matches = [item for item in matches if fold_text(item.name) == key]
    if len(name_matches) == 1:
        return name_matches[0], None
    if len(name_matches) > 1:
        return None, 'Có nhiều hệ thống trùng tên.'
    if len(matches) == 1:
        return matches[0], None
    return None, 'Có nhiều hệ thống trùng mã.'


def resolve_placement(site_label, system, catalog):
    label = clean_text(site_label, 255)
    if not label:
        return None, '', 'Vui lòng chọn công trình.'
    if system is None:
        return None, '', 'Vui lòng chọn hệ thống.'
    matches = _buildings_named(label, catalog)
    if matches:
        return matches[0], '', None
    if fold_text(label) in catalog.get('free_sites', set()):
        return None, label, None
    return None, '', 'Không tìm thấy công trình.'


def save_prepared(prepared, user):
    existing = prepared['existing']
    password = prepared['password']
    if existing is None:
        item = SystemDeviceConfig(
            building=prepared['building'],
            site_name=prepared['site_name'],
            system_type=prepared['system'],
            device_name=prepared['device_name'],
            host=prepared['host'],
            port=prepared['port'],
            username=prepared['username'],
            note=prepared.get('note') or '',
            password_encrypted=encrypt_secret(password),
            created_by=user if getattr(user, 'is_authenticated', False) else None,
            updated_by=user if getattr(user, 'is_authenticated', False) else None,
        )
        item.save()
        return item, 'create'

    existing.building = prepared['building']
    existing.site_name = prepared['site_name']
    existing.system_type = prepared['system']
    existing.device_name = prepared['device_name']
    existing.host = prepared['host']
    existing.port = prepared['port']
    existing.username = prepared['username']
    existing.note = prepared.get('note') or ''
    if password:
        existing.password_encrypted = encrypt_secret(password)
    if getattr(user, 'is_authenticated', False):
        existing.updated_by = user
    existing.save()
    return existing, 'update'
