"""
Chỉ số máy chủ (CPU, RAM, ổ đĩa) và dung lượng dữ liệu theo từng menu.

Dung lượng module = kích thước bảng database gán cho menu đó
+ file trong MEDIA_ROOT (ảnh, PDF, backup, tài liệu).
Mỗi bảng chỉ được tính một lần.
"""
import logging
import os
import re
import threading
import time

logger = logging.getLogger(__name__)

_TABLE_NAME = re.compile(r'^[A-Za-z0-9_]+$')
_CACHE_SECONDS = 30
_cache_lock = threading.Lock()
_storage_cache = {'at': 0.0, 'data': None}

# Thư mục con của MEDIA_ROOT → module menu.
_MEDIA_DIRS = {
    'maintenance_reports': 'maintenance_reports',
    'incidents': 'incidents',
    'project_tasks': 'projects',
    'project_files': 'projects',
    'personnel': 'assignments_maintenance',
    'repairs': 'repairs',
    'construction_work_files': 'assignments_construction',
    'backups': 'system_backup',
}

_RESOURCE_FILE_CATEGORIES = (
    ('operation', 'resources_operation'),
    ('technical', 'resources_technical'),
    ('system_info', 'resources_system'),
)

# tables: bảng thuộc riêng module. resource_files được chia theo category.
MODULE_SPECS = [
    {'key': 'dashboard', 'label': 'Dashboard', 'group': 'Dashboard', 'tables': ['alerts']},
    {
        'key': 'construction_overview', 'label': 'Tổng quan', 'group': 'Quản lý công trình',
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'projects', 'label': 'Dự án', 'group': 'Quản lý công trình',
        'tables': [
            'projects', 'user_project_pins', 'project_phases', 'project_items',
            'project_assignments', 'project_tasks', 'project_task_assignments',
            'project_task_daily_staffing', 'project_task_documents', 'project_files',
            'project_schedule_dependencies', 'project_schedule_logs', 'project_baselines',
            'project_baseline_items', 'project_acceptances',
        ],
    },
    {
        'key': 'assignments_construction', 'label': 'Hạng mục nhỏ', 'group': 'Quản lý công trình',
        'tables': [
            'construction_works', 'construction_work_files',
            'construction_work_assignments', 'construction_work_daily_staffing',
        ],
    },
    {
        'key': 'maintenance_overview', 'label': 'Tổng quan', 'group': 'Quản lý bảo trì',
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'buildings', 'label': 'Công Trình Bảo Trì', 'group': 'Quản lý bảo trì',
        'tables': ['organizations', 'buildings', 'building_system_types', 'system_types'],
    },
    {'key': 'equipment', 'label': 'Thiết bị bảo trì', 'group': 'Quản lý bảo trì', 'tables': ['equipment']},
    {
        'key': 'maintenance_plans', 'label': 'Kế hoạch bảo trì', 'group': 'Quản lý bảo trì',
        'tables': ['maintenance_schedules', 'maintenance_plans', 'maintenance_plan_items', 'maintenance_cycles'],
    },
    {
        'key': 'maintenance_reports', 'label': 'Biên bản bảo trì', 'group': 'Quản lý bảo trì',
        'tables': ['maintenance_reports'],
    },
    {
        'key': 'maintenance_history', 'label': 'Lịch Sử Bảo Trì', 'group': 'Quản lý bảo trì',
        'tables': ['maintenance_history', 'maintenance_logs'],
    },
    {
        'key': 'maintenance_warranty', 'label': 'Công Trình Bảo Hành', 'group': 'Công Trình Bảo Hành',
        'tables': ['warranty_projects'],
    },
    {
        'key': 'incidents_repairs_overview', 'label': 'Tổng quan', 'group': 'Bảo trì & Sửa chữa',
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'assignments_maintenance', 'label': 'Bảo trì', 'group': 'Bảo trì & Sửa chữa',
        'tables': [
            'personnel_tasks', 'personnel_task_daily_staffing',
            'user_building_assignments', 'work_logs',
        ],
    },
    {
        'key': 'incidents', 'label': 'Sự cố', 'group': 'Bảo trì & Sửa chữa',
        'tables': ['incidents', 'incident_assignments', 'incident_equipment', 'incident_transfers'],
    },
    {
        'key': 'repairs', 'label': 'Sửa chữa', 'group': 'Bảo trì & Sửa chữa',
        'tables': ['repairs', 'repair_daily_staffing'],
    },
    {
        'key': 'repairs_revenue', 'label': 'Doanh thu', 'group': 'Bảo trì & Sửa chữa',
        'tables': [], 'note': 'Dùng chung dữ liệu Sửa chữa',
    },
    {
        'key': 'hr_overview', 'label': 'Tổng quan', 'group': 'Quản lý Nhân sự',
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'hr_employees', 'label': 'Nhân viên', 'group': 'Quản lý Nhân sự',
        'tables': ['users', 'departments', 'employee_evaluations'],
        'note': 'Bảng tài khoản dùng chung với Quản trị viên',
    },
    {
        'key': 'hr_attendance', 'label': 'Chấm Công', 'group': 'Quản lý Nhân sự',
        'tables': ['timesheets', 'leave_requests', 'leave_balances', 'overtime_records', 'public_holidays'],
    },
    {
        'key': 'hr_schedule', 'label': 'Lịch Công Tác', 'group': 'Quản lý Nhân sự',
        'tables': ['work_schedule_settings'],
    },
    {
        'key': 'hr_kpi', 'label': 'KPI', 'group': 'Quản lý Nhân sự',
        'tables': ['employee_kpis'], 'note': 'Menu đang tạm ẩn',
    },
    {
        'key': 'materials', 'label': 'Quản lý vật tư', 'group': 'Quản lý vật tư',
        'tables': ['equipment_asset_categories', 'equipment_assets', 'equipment_movements'],
    },
    {
        'key': 'resources_operation', 'label': 'Hướng dẫn vận hành', 'group': 'Tài nguyên',
        'tables': [],
    },
    {
        'key': 'resources_system', 'label': 'Tài liệu kỹ thuật', 'group': 'Tài nguyên',
        'tables': ['resource_brands'],
    },
    {
        'key': 'resources_technical', 'label': 'Hồ sơ công trình', 'group': 'Tài nguyên',
        'tables': [],
    },
    {
        'key': 'resources_system_config', 'label': 'Tài khoản thiết bị', 'group': 'Tài nguyên',
        'tables': ['system_device_configs'],
    },
    {'key': 'users_admin', 'label': 'Quản trị viên', 'group': 'Hệ thống', 'tables': ['roles']},
    {
        'key': 'system_backup', 'label': 'Backup', 'group': 'Hệ thống',
        'tables': ['backups', 'backup_schedules', 'backup_drive_settings'],
    },
    {
        'key': 'system_log', 'label': 'Log', 'group': 'Hệ thống',
        'tables': [
            'login_history', 'system_logs', 'activity_logs', 'audit_logs',
            'admin_activity_events', 'bell_events',
        ],
    },
    {
        'key': 'system_host', 'label': 'Cấu hình máy chủ', 'group': 'Hệ thống',
        'tables': ['job_runs', 'system_alert_states'],
        'note': 'Nhật ký tác vụ nền và trạng thái cảnh báo',
    },
    {
        'key': 'system_telegram', 'label': 'Telegram', 'group': 'Hệ thống',
        'tables': ['telegram_settings', 'telegram_digest_stamps', 'telegram_message_logs'],
    },    {
        'key': 'system_settings', 'label': 'Cài đặt', 'group': 'Hệ thống',
        'tables': ['gemini_settings'],
        'note': 'Gemini API key (dịch tài liệu)',
    },
]


def _assert_unique_tables():
    seen = {}
    for spec in MODULE_SPECS:
        for table in spec.get('tables') or []:
            if table in seen:
                raise RuntimeError(f'Bảng {table} gán trùng {seen[table]} và {spec["key"]}')
            seen[table] = spec['key']


_assert_unique_tables()


def allocate_ints(total, weights):
    """Chia `total` theo trọng số. Tổng các phần bằng đúng total."""
    total = int(total or 0)
    keys = [key for key, _weight in weights]
    if not keys:
        return {}
    if total <= 0:
        return {key: 0 for key in keys}
    safe = [(key, max(int(weight or 0), 0)) for key, weight in weights]
    weight_sum = sum(weight for _key, weight in safe)
    if weight_sum <= 0:
        out = {key: 0 for key in keys}
        out[keys[0]] = total
        return out
    out = {key: 0 for key in keys}
    running = 0
    positive = [(key, weight) for key, weight in safe if weight > 0]
    for index, (key, weight) in enumerate(positive):
        if index == len(positive) - 1:
            out[key] = total - running
        else:
            part = (total * weight) // weight_sum
            out[key] = part
            running += part
    return out


def _empty_buckets():
    return {
        spec['key']: {'records': 0, 'db_bytes': 0, 'file_bytes': 0}
        for spec in MODULE_SPECS
    }


def _consume_table(remaining, buckets, table, weights):
    stat = remaining.pop(table, None)
    if not stat:
        return
    total_bytes = int(stat.get('data_bytes') or 0) + int(stat.get('index_bytes') or 0)
    byte_parts = allocate_ints(total_bytes, weights)
    row_parts = allocate_ints(int(stat.get('rows') or 0), weights)
    for key, _weight in weights:
        if key not in buckets:
            continue
        buckets[key]['db_bytes'] += byte_parts.get(key, 0)
        buckets[key]['records'] += row_parts.get(key, 0)


def build_storage_report(table_stats, media_dirs, resource_weights):
    """
    table_stats: {table_name: {rows, data_bytes, index_bytes}}
    media_dirs: {folder_name: size_bytes}; '.' là file nằm thẳng ở gốc media
    resource_weights: [(module_key, weight), ...] để chia bảng/thư mục resource_files
    """
    remaining = {str(name).lower(): dict(stat) for name, stat in (table_stats or {}).items()}
    media_left = {str(name): int(size or 0) for name, size in (media_dirs or {}).items()}
    buckets = _empty_buckets()

    for spec in MODULE_SPECS:
        for table in spec.get('tables') or []:
            _consume_table(remaining, buckets, table, [(spec['key'], 1)])

    weights = list(resource_weights or [])
    if not weights:
        weights = [(key, 0) for _cat, key in _RESOURCE_FILE_CATEGORIES]
    _consume_table(remaining, buckets, 'resource_files', weights)

    for folder, module in _MEDIA_DIRS.items():
        buckets[module]['file_bytes'] += media_left.pop(folder, 0)

    resource_dir = media_left.pop('resource_files', 0)
    for module, size in allocate_ints(resource_dir, weights).items():
        if module in buckets:
            buckets[module]['file_bytes'] += size

    modules = []
    for spec in MODULE_SPECS:
        bucket = buckets[spec['key']]
        total = bucket['db_bytes'] + bucket['file_bytes']
        modules.append({
            'key': spec['key'],
            'label': spec['label'],
            'group': spec['group'],
            'records': bucket['records'],
            'db_bytes': bucket['db_bytes'],
            'file_bytes': bucket['file_bytes'],
            'total_bytes': total,
            'note': spec.get('note') or '',
            'kind': 'module',
        })

    platform_rows = _leftover_rows(remaining, media_left)
    modules.extend(platform_rows)

    db_bytes = sum(item['db_bytes'] for item in modules)
    file_bytes = sum(item['file_bytes'] for item in modules)
    return {
        'modules': modules,
        'totals': {
            'db_bytes': db_bytes,
            'file_bytes': file_bytes,
            'total_bytes': db_bytes + file_bytes,
        },
    }


def _leftover_rows(remaining_tables, remaining_media):
    framework = {'records': 0, 'db_bytes': 0, 'file_bytes': 0}
    other = {'records': 0, 'db_bytes': 0, 'file_bytes': 0}
    for name, stat in remaining_tables.items():
        target = framework if name.startswith('django_') or name.startswith('sqlite_') else other
        target['records'] += int(stat.get('rows') or 0)
        target['db_bytes'] += int(stat.get('data_bytes') or 0) + int(stat.get('index_bytes') or 0)
    for _name, size in remaining_media.items():
        other['file_bytes'] += int(size or 0)

    rows = []
    if any(framework.values()):
        rows.append(_platform_row(
            'framework', 'Django / phiên làm việc', 'Nền tảng', framework,
            'Bảng hệ thống của Django, không thuộc menu nghiệp vụ',
        ))
    if any(other.values()):
        rows.append(_platform_row(
            'unmapped', 'Dữ liệu chưa gán menu', 'Nền tảng', other,
            'Bảng hoặc file chưa map vào một menu',
        ))
    return rows


def _platform_row(key, label, group, bucket, note):
    total = bucket['db_bytes'] + bucket['file_bytes']
    return {
        'key': key,
        'label': label,
        'group': group,
        'records': bucket['records'],
        'db_bytes': bucket['db_bytes'],
        'file_bytes': bucket['file_bytes'],
        'total_bytes': total,
        'note': note,
        'kind': 'platform',
    }


def _cpu_model():
    import platform
    name = (platform.processor() or '').strip()
    if name:
        return name
    try:
        with open('/proc/cpuinfo', encoding='utf-8', errors='replace') as handle:
            for line in handle:
                if line.lower().startswith('model name'):
                    return line.split(':', 1)[1].strip()
    except OSError:
        pass
    return platform.machine() or 'Không xác định'


def _mount_contains(mount, path):
    mount_abs = os.path.abspath(mount)
    path_abs = os.path.abspath(path)
    if os.name == 'nt':
        mount_key = mount_abs.lower().rstrip('\\')
        path_key = path_abs.lower()
        return path_key == mount_key or path_key.startswith(mount_key + '\\')
    if mount_abs == os.sep:
        return True
    prefix = mount_abs.rstrip(os.sep)
    return path_abs == prefix or path_abs.startswith(prefix + os.sep)


def _stat_dev(path):
    try:
        return os.stat(path).st_dev
    except OSError:
        return None


def _append_disk(disks, seen_devs, mount, usage, device='', fstype=''):
    if not mount:
        return
    dev = _stat_dev(mount)
    if dev is not None and dev in seen_devs:
        return
    total = int(getattr(usage, 'total', 0) or 0)
    used = int(getattr(usage, 'used', 0) or 0)
    for existing in disks:
        if existing['total_bytes'] == total and existing['used_bytes'] == used:
            return
    if dev is not None:
        seen_devs.add(dev)
    disks.append(_disk_from_usage(mount, usage, device, fstype))


def _collect_disks(psutil_mod, app_path):
    """Bỏ mount là file (Docker gắn /etc/hosts) và thêm ổ gốc cùng ổ chứa ứng dụng."""
    disks = []
    seen_devs = set()
    seen_mounts = set()
    try:
        partitions = psutil_mod.disk_partitions(all=False)
    except Exception:
        partitions = []
    for part in partitions:
        mount = part.mountpoint
        opts = (part.opts or '').lower()
        if not mount or mount in seen_mounts or 'cdrom' in opts:
            continue
        if os.path.isfile(mount) or not os.path.isdir(mount):
            continue
        try:
            usage = psutil_mod.disk_usage(mount)
        except (PermissionError, OSError):
            continue
        seen_mounts.add(mount)
        _append_disk(disks, seen_devs, mount, usage, part.device, part.fstype)

    probes = []
    if os.path.isdir(os.sep):
        probes.append(os.sep)
    if app_path and os.path.exists(app_path):
        probes.append(os.path.abspath(app_path))
    for mount in probes:
        if mount in seen_mounts:
            continue
        try:
            usage = psutil_mod.disk_usage(mount)
        except (PermissionError, OSError):
            continue
        seen_mounts.add(mount)
        _append_disk(disks, seen_devs, mount, usage)

    if not disks:
        return _stdlib_disks(app_path)
    _mark_app_disk(disks, app_path or os.getcwd())
    return disks


def _mark_app_disk(disks, app_path):
    matches = [disk for disk in disks if _mount_contains(disk['mount'], app_path)]
    if not matches:
        return
    chosen = max(matches, key=lambda disk: len(os.path.abspath(disk['mount'])))
    for disk in disks:
        disk['contains_app'] = disk is chosen


def _disk_from_usage(mount, usage, device='', fstype=''):
    total = int(usage.total or 0)
    used = int(usage.used or 0)
    percent = round((used / total) * 100, 1) if total else 0
    return {
        'mount': mount,
        'device': device,
        'fstype': fstype,
        'total_bytes': total,
        'used_bytes': used,
        'free_bytes': int(usage.free or 0),
        'usage_percent': percent,
        'contains_app': False,
    }


def collect_host():
    import platform
    import socket

    from django.conf import settings

    info = {
        'hostname': socket.gethostname(),
        'os': f'{platform.system()} {platform.release()}'.strip(),
        'python': platform.python_version(),
        'cpu': {
            'model': _cpu_model(),
            'physical_cores': os.cpu_count(),
            'logical_cores': os.cpu_count(),
            'frequency_mhz': None,
            'usage_percent': None,
        },
        'memory': None,
        'swap': None,
        'disks': [],
        'uptime_seconds': None,
        'warning': '',
    }
    try:
        import django
        info['django'] = django.get_version()
    except Exception:
        info['django'] = None

    app_path = str(getattr(settings, 'BASE_DIR', '') or os.getcwd())
    try:
        import psutil
    except ImportError:
        info['warning'] = 'Máy chủ chưa cài psutil nên chưa đọc đủ CPU và RAM.'
        info['disks'] = _stdlib_disks(app_path)
        return info

    try:
        freq = psutil.cpu_freq()
        frequency = round(freq.current) if freq and freq.current else None
    except Exception:
        frequency = None
    try:
        usage = psutil.cpu_percent(interval=0.4)
    except Exception:
        usage = None
    info['cpu'] = {
        'model': _cpu_model(),
        'physical_cores': psutil.cpu_count(logical=False) or os.cpu_count(),
        'logical_cores': psutil.cpu_count(logical=True) or os.cpu_count(),
        'frequency_mhz': frequency,
        'usage_percent': usage,
    }

    try:
        mem = psutil.virtual_memory()
        info['memory'] = {
            'total_bytes': int(mem.total),
            'used_bytes': int(mem.used),
            'available_bytes': int(mem.available),
            'usage_percent': mem.percent,
        }
    except Exception:
        info['memory'] = None

    try:
        swap = psutil.swap_memory()
        if swap.total:
            info['swap'] = {
                'total_bytes': int(swap.total),
                'used_bytes': int(swap.used),
                'usage_percent': swap.percent,
            }
    except Exception:
        info['swap'] = None

    info['disks'] = _collect_disks(psutil, app_path)

    try:
        info['uptime_seconds'] = max(0, int(time.time() - psutil.boot_time()))
    except Exception:
        info['uptime_seconds'] = None
    return info


def _stdlib_disks(app_path):
    import shutil
    target = app_path if app_path and os.path.exists(app_path) else os.getcwd()
    try:
        usage = shutil.disk_usage(target)
    except OSError:
        return []
    mount = os.path.splitdrive(os.path.abspath(target))[0] or os.path.abspath(os.sep)
    if mount and not mount.endswith(('\\', '/')):
        mount = mount + ('\\' if os.name == 'nt' else '')
    disk = _disk_from_usage(mount or target, usage)
    disk['contains_app'] = True
    return [disk]


def _quote_table(name, vendor):
    if not _TABLE_NAME.fullmatch(name or ''):
        raise ValueError(name)
    if vendor == 'mysql':
        return f'`{name}`'
    return f'"{name}"'


def _mysql_table_stats(cursor):
    cursor.execute(
        """
        SELECT TABLE_NAME, IFNULL(DATA_LENGTH, 0), IFNULL(INDEX_LENGTH, 0), IFNULL(TABLE_ROWS, 0)
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
        """
    )
    stats = {}
    for name, data_len, index_len, rows in cursor.fetchall():
        stats[str(name).lower()] = {
            'rows': int(rows or 0),
            'data_bytes': int(data_len or 0),
            'index_bytes': int(index_len or 0),
        }
    return stats


def _sqlite_table_stats(cursor):
    sizes = {}
    try:
        cursor.execute('SELECT name, SUM(pgsize) FROM dbstat GROUP BY name')
        sizes = {str(name).lower(): int(size or 0) for name, size in cursor.fetchall()}
    except Exception:
        sizes = {}
    cursor.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    stats = {}
    for (name,) in cursor.fetchall():
        if not name or name.startswith('sqlite_'):
            continue
        try:
            quoted = _quote_table(name, 'sqlite')
        except ValueError:
            continue
        cursor.execute(f'SELECT COUNT(*) FROM {quoted}')
        count = int(cursor.fetchone()[0] or 0)
        key = name.lower()
        stats[key] = {
            'rows': count,
            'data_bytes': int(sizes.get(key) or 0),
            'index_bytes': 0,
        }
    return stats


def _dir_size(path):
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(root, name))
            except OSError:
                continue
    return total


def _media_dir_sizes(media_root):
    sizes = {}
    if not media_root or not os.path.isdir(media_root):
        return sizes
    try:
        entries = list(os.scandir(media_root))
    except OSError:
        return sizes
    for entry in entries:
        try:
            if entry.is_file(follow_symlinks=False):
                sizes['.'] = sizes.get('.', 0) + entry.stat().st_size
            elif entry.is_dir(follow_symlinks=False):
                sizes[entry.name] = _dir_size(entry.path)
        except OSError:
            continue
    return sizes


def _resource_weights():
    from django.db.models import Count, Sum

    from app.models import ResourceFile

    rows = ResourceFile.objects.values('category').annotate(n=Count('id'), sz=Sum('file_size'))
    by_cat = {row['category']: row for row in rows}
    weights = []
    for category, key in _RESOURCE_FILE_CATEGORIES:
        rec = by_cat.get(category) or {}
        weight = int(rec.get('sz') or 0) or int(rec.get('n') or 0)
        weights.append((key, weight))
    return weights


def collect_storage():
    from django.conf import settings
    from django.db import connection

    vendor = connection.vendor
    db_name = ''
    try:
        db_name = str(connection.settings_dict.get('NAME') or '')
    except Exception:
        db_name = ''

    records_estimated = vendor == 'mysql'
    with connection.cursor() as cursor:
        if vendor == 'mysql':
            table_stats = _mysql_table_stats(cursor)
        elif vendor == 'sqlite':
            table_stats = _sqlite_table_stats(cursor)
        else:
            table_stats = {}

    try:
        weights = _resource_weights()
    except Exception:
        weights = [(key, 0) for _cat, key in _RESOURCE_FILE_CATEGORIES]

    media_root = getattr(settings, 'MEDIA_ROOT', None)
    media_dirs = _media_dir_sizes(str(media_root) if media_root else '')
    report = build_storage_report(table_stats, media_dirs, weights)
    engine = {'mysql': 'MySQL', 'sqlite': 'SQLite'}.get(vendor, vendor)
    report['database'] = {
        'engine': engine,
        'name': os.path.basename(db_name) if vendor == 'sqlite' else db_name,
        'size_bytes': report['totals']['db_bytes'],
        'records_estimated': records_estimated,
    }
    report['media'] = {'size_bytes': report['totals']['file_bytes']}
    return report


def build_host_status(force=False):
    from django.utils import timezone

    host = collect_host()
    now = time.monotonic()
    storage_error = ''
    with _cache_lock:
        cached = _storage_cache['data']
        fresh = cached is not None and not force and (now - _storage_cache['at']) < _CACHE_SECONDS
        if not fresh:
            try:
                cached = collect_storage()
                _storage_cache['data'] = cached
                _storage_cache['at'] = now
            except Exception:
                logger.exception('host status storage scan failed')
                storage_error = (
                    'Không đọc được dung lượng dữ liệu.'
                    if cached is None
                    else 'Đang hiển thị số liệu lần đọc trước.'
                )
                cached = _storage_cache['data']
    storage = cached or {}
    return {
        'collected_at': timezone.now().isoformat(),
        'host': host,
        'database': storage.get('database') or {},
        'media': storage.get('media') or {},
        'totals': storage.get('totals') or {'db_bytes': 0, 'file_bytes': 0, 'total_bytes': 0},
        'modules': storage.get('modules') or [],
        'storage_error': storage_error,
    }
