"""
Chỉ số máy chủ (CPU, RAM, ổ đĩa) và dung lượng dữ liệu theo từng menu.

Dung lượng một trang menu = kích thước các bảng database của trang đó (dữ liệu + chỉ mục)
+ file trong MEDIA_ROOT (ảnh, PDF, backup, tài liệu) + file tạm của trang (nếu có).

- Mỗi bảng chỉ được tính một lần. Bảng dùng chung nhiều trang (`SHARED_TABLES`)
  được chia theo trọng số thật: `resource_files` theo dung lượng file từng loại tài liệu,
  `work_photos` theo số ảnh của từng loại việc.
- File trong `resource_files/` và `work_photos/` được gán đúng trang theo đường dẫn lưu
  trong database; file không còn bản ghi ("mồ côi") chia theo trọng số và được đánh dấu.
- MySQL: số bản ghi đếm chính xác bằng COUNT(*) trong giới hạn thời gian; bảng chưa
  kịp đếm dùng số ước lượng của InnoDB (`rows_exact = False`).
- `free_bytes` = vùng trống bên trong file bảng (DATA_FREE, thu hồi được bằng OPTIMIZE
  TABLE) — chỉ để tham khảo, không cộng vào tổng.
"""
import logging
import os
import re
import tempfile
import threading
import time

logger = logging.getLogger(__name__)

_TABLE_NAME = re.compile(r'^[A-Za-z0-9_]+$')
_CACHE_SECONDS = 30
_cache_lock = threading.Lock()
_storage_cache = {'at': 0.0, 'data': None}

# Đếm chính xác số bản ghi (MySQL): tổng thời gian tối đa, bỏ qua bảng ước lượng quá lớn.
_EXACT_COUNT_BUDGET_SECONDS = 4.0
_EXACT_COUNT_MAX_ROWS = 5_000_000

# Thứ tự mục menu trên sidebar (navigationConfig.js).
SECTIONS = ['Hằng ngày', 'Tổng quan', 'Công trình & tài sản', 'Quản lý', 'Hệ thống']

# Thư mục con của MEDIA_ROOT → trang menu.
_MEDIA_DIRS = {
    'maintenance_reports': 'maintenance_reports',
    'incidents': 'incidents',
    'project_tasks': 'projects',
    'project_files': 'projects',
    'personnel': 'assignments_maintenance',
    'repairs': 'repairs',
    'construction_work_files': 'assignments_construction',
    'equipment_photos': 'equipment',
    'backups': 'system_backup',
}

# Thư mục media dùng chung: file gán theo đường dẫn trong DB, còn lại chia theo trọng số bảng.
_SHARED_MEDIA = {
    'resource_files': 'resource_files',
    'work_photos': 'work_photos',
}

_RESOURCE_FILE_CATEGORIES = (
    ('operation', 'resources_operation'),
    ('technical', 'resources_technical'),
    ('system_info', 'resources_system'),
)

# Ảnh hiện trường (WorkPhoto.source_type) → trang nguồn của việc.
_WORK_PHOTO_SOURCES = (
    ('incident', 'incidents'),
    ('repair', 'repairs'),
    ('maintenance', 'assignments_maintenance'),
    ('construction', 'assignments_construction'),
    ('project', 'projects'),
)

SHARED_TABLES = {
    'resource_files': [key for _cat, key in _RESOURCE_FILE_CATEGORIES],
    'work_photos': [key for _src, key in _WORK_PHOTO_SOURCES],
}

# Bảng nền tảng (Django, phân quyền nội bộ) — không thuộc menu nghiệp vụ.
_FRAMEWORK_PREFIXES = ('django_', 'auth_', 'sqlite_')

_DAILY, _OVERVIEW, _ASSETS, _MANAGE, _SYSTEM = SECTIONS

# Thứ tự = thứ tự menu. tables = bảng thuộc riêng trang (mỗi bảng chỉ một trang).
MODULE_SPECS = [
    # ---------- Hằng ngày ----------
    {
        'key': 'dashboard', 'label': 'Hôm nay', 'section': _DAILY,
        'tables': ['alerts'],
        'note': 'Số liệu tổng hợp từ các trang khác; chỉ lưu bảng cảnh báo cũ',
    },
    {
        'key': 'hr_schedule', 'label': 'Lịch công tác', 'section': _DAILY,
        'tables': ['work_schedule_settings', 'kpi_staff_groups', 'work_plan_settings', 'work_plan_baselines', 'work_plan_targets'],
        'note': 'Đọc lưới phân công của các trang việc; nhóm KPI (quản lý không chấm điểm)',
    },
    {
        'key': 'tasks', 'label': 'Bảng công việc', 'section': _DAILY,
        'tables': ['staff_tasks', 'work_daily_notes', 'work_completions'],
        'note': 'Ảnh hiện trường tính vào trang nguồn của việc',
    },
    {
        'key': 'incidents', 'label': 'Sự cố', 'section': _DAILY,
        'tables': ['incidents', 'incident_assignments', 'incident_equipment', 'incident_transfers'],
    },
    {
        'key': 'repairs', 'label': 'Sửa chữa', 'section': _DAILY,
        'tables': ['repairs', 'repair_daily_staffing', 'repair_codes', 'repair_cost_notes'],
    },
    {
        'key': 'repairs_revenue', 'label': 'Doanh thu', 'section': _DAILY, 'subgroup': 'Sửa chữa',
        'tables': [], 'note': 'Dùng chung dữ liệu Sửa chữa',
    },
    {
        'key': 'assignments_maintenance', 'label': 'Điều phối bảo trì', 'section': _DAILY,
        'tables': [
            'personnel_tasks', 'personnel_task_daily_staffing',
            'user_building_assignments', 'work_logs',
        ],
    },
    {
        'key': 'assignments_construction', 'label': 'Hạng mục nhỏ', 'section': _DAILY,
        'tables': [
            'construction_works', 'construction_work_files',
            'construction_work_assignments', 'construction_work_daily_staffing',
            'construction_work_progress',
        ],
    },
    {
        'key': 'projects', 'label': 'Dự án', 'section': _DAILY,
        'tables': [
            'projects', 'user_project_pins', 'project_phases', 'project_items',
            'project_assignments', 'project_tasks', 'project_task_assignments',
            'project_task_daily_staffing', 'project_task_logs', 'project_task_log_links',
            'project_task_documents', 'project_files',
            'project_schedule_dependencies', 'project_schedule_logs', 'project_baselines',
            'project_baseline_items', 'project_acceptances',
        ],
    },
    {
        'key': 'data_assistant', 'label': 'Trợ lý tra cứu', 'section': _DAILY,
        'tables': ['assistant_query_logs'], 'note': 'Nhật ký câu hỏi (giữ 90 ngày)',
    },
    # ---------- Tổng quan ----------
    {
        'key': 'construction_overview', 'label': 'Dự án & Hạng mục nhỏ', 'section': _OVERVIEW,
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'maintenance_overview', 'label': 'Bảo trì', 'section': _OVERVIEW,
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'incidents_repairs_overview', 'label': 'Sự cố & Sửa chữa', 'section': _OVERVIEW,
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    {
        'key': 'work_report', 'label': 'Báo cáo tổng hợp', 'section': _OVERVIEW,
        'tables': ['work_report_bot_settings'], 'note': 'Trang tổng hợp; chỉ lưu cài đặt gửi tự động qua bot',
    },
    {
        'key': 'hr_overview', 'label': 'Nhân sự', 'section': _OVERVIEW,
        'tables': [], 'note': 'Trang tổng hợp, không lưu dữ liệu riêng',
    },
    # ---------- Công trình & tài sản ----------
    {
        'key': 'customers', 'label': 'Khách hàng', 'section': _ASSETS,
        'tables': ['customers', 'customer_groups', 'customer_contacts', 'customer_links', 'site_contacts', 'work_sites'],
    },
    {
        'key': 'buildings', 'label': 'Công trình bảo trì', 'section': _ASSETS,
        'tables': ['organizations', 'buildings', 'building_system_types', 'system_types'],
    },
    {'key': 'equipment', 'label': 'Thiết bị bảo trì', 'section': _ASSETS, 'tables': ['equipment', 'equipment_photos']},
    {
        'key': 'maintenance_warranty', 'label': 'Công trình bảo hành', 'section': _ASSETS,
        'tables': ['warranty_projects'],
    },
    {
        'key': 'maintenance_plans', 'label': 'Kế hoạch bảo trì', 'section': _ASSETS,
        'subgroup': 'Hồ sơ bảo trì',
        'tables': ['maintenance_schedules', 'maintenance_plans', 'maintenance_plan_items', 'maintenance_cycles', 'maintenance_round_waivers', 'maintenance_makeup_rounds'],
    },
    {
        'key': 'maintenance_reports', 'label': 'Biên bản bảo trì', 'section': _ASSETS,
        'subgroup': 'Hồ sơ bảo trì', 'tables': ['maintenance_reports'],
    },
    {
        'key': 'maintenance_history', 'label': 'Lịch sử bảo trì', 'section': _ASSETS,
        'subgroup': 'Hồ sơ bảo trì', 'tables': ['maintenance_history', 'maintenance_logs'],
    },
    # ---------- Quản lý ----------
    {
        'key': 'hr_employees', 'label': 'Nhân viên', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': ['users', 'departments', 'employee_evaluations'],
        'note': 'Bảng người dùng dùng chung với Quản trị viên',
    },
    {
        'key': 'hr_attendance', 'label': 'Chấm công', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': ['timesheets', 'leave_requests', 'leave_balances', 'public_holidays'],
    },
    {
        'key': 'ot_review', 'label': 'Duyệt OT', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': [
            'overtime_sessions', 'overtime_session_members', 'overtime_session_events',
            'overtime_plan_cells',
        ],
        'note': 'Phiếu OT và ô Tăng ca trên lưới',
    },
    {
        'key': 'ot_board', 'label': 'Bảng OT', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': ['overtime_records', 'overtime_month_locks'],
    },
    {
        'key': 'travel_allowance', 'label': 'Công tác phí', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': ['travel_allowance_rates', 'travel_site_profiles', 'travel_site_distances', 'travel_day_overrides',
                   'travel_allowance_bot_settings', 'travel_day_amounts'],
    },
    {
        'key': 'ot_settings', 'label': 'Cài đặt OT', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': [
            'overtime_settings', 'overtime_policies', 'overtime_pay_rates',
            'overtime_policy_changes', 'overtime_reviewers',
        ],
    },
    {
        'key': 'hr_kpi', 'label': 'KPI', 'section': _MANAGE, 'subgroup': 'Nhân sự',
        'tables': ['employee_kpis'], 'note': 'Menu đang tạm ẩn',
    },
    {
        'key': 'materials', 'label': 'Công cụ - Dụng cụ', 'section': _MANAGE,
        'tables': [
            'equipment_asset_categories', 'equipment_assets', 'equipment_movements',
            'equipment_movement_events', 'warehouse_settings',
        ],
    },
    {
        'key': 'events', 'label': 'Sự kiện', 'section': _MANAGE,
        'tables': ['invite_events', 'invite_guests', 'invite_templates', 'invite_album_photos',
                   'greeting_settings', 'greeting_cards'],
        'note': 'Thiệp mời, khách mời, phản hồi, check-in, mẫu của công ty, album ảnh, thiệp chúc mừng (ảnh lưu trong CSDL)',
    },
    {
        'key': 'announcements', 'label': 'Thông báo', 'section': _MANAGE,
        'tables': ['announcements', 'announcement_templates', 'announcement_sends'],
        'note': 'Thông báo nghỉ lễ / sự kiện, mẫu của công ty, lượt gửi Telegram (ảnh nền + ảnh poster lưu trong CSDL)',
    },
    {
        'key': 'resources_operation', 'label': 'Hướng dẫn vận hành', 'section': _MANAGE,
        'subgroup': 'Tài nguyên', 'tables': [],
    },
    {
        'key': 'resources_system', 'label': 'Tài liệu kỹ thuật', 'section': _MANAGE,
        'subgroup': 'Tài nguyên', 'tables': ['resource_brands', 'resource_doc_index', 'resource_doc_chunks'],
        'note': 'Gồm nội dung đã đọc của Hướng dẫn vận hành + Tài liệu kỹ thuật (Trợ lý tra cứu)',
    },
    {
        'key': 'resources_technical', 'label': 'Hồ sơ công trình', 'section': _MANAGE,
        'subgroup': 'Tài nguyên', 'tables': [],
    },
    {
        'key': 'resources_system_config', 'label': 'Tài khoản thiết bị', 'section': _MANAGE,
        'subgroup': 'Tài nguyên', 'tables': ['system_device_configs'],
    },
    {
        'key': 'resources_tools', 'label': 'Công cụ kỹ thuật', 'section': _MANAGE,
        'subgroup': 'Tài nguyên', 'tables': [],
    },
    {
        'key': 'resources_pdf', 'label': 'Chuyển đổi tài liệu', 'section': _MANAGE,
        'subgroup': 'Tài nguyên', 'tables': [],
        'note': 'File tạm của chuyển đổi PDF / dịch (tự xóa khi hết hạn)',
    },
    # ---------- Hệ thống ----------
    {
        'key': 'users_admin', 'label': 'Quản trị viên', 'section': _SYSTEM,
        'tables': [
            'roles', 'user_password_states', 'user_avatars',
            'token_blacklist_outstandingtoken', 'token_blacklist_blacklistedtoken',
        ],
        'note': 'Vai trò, phiên đăng nhập, mật khẩu tạm, ảnh đại diện',
    },
    {
        'key': 'system_backup', 'label': 'Backup', 'section': _SYSTEM,
        'tables': ['backups', 'backup_schedules', 'backup_drive_settings', 'media_drive_state', 'media_drive_files'],
    },
    {
        'key': 'system_log', 'label': 'Log', 'section': _SYSTEM,
        'tables': [
            'login_history', 'system_logs', 'activity_logs', 'audit_logs',
            'admin_activity_events', 'bell_events',
        ],
    },
    {
        'key': 'system_host', 'label': 'Cấu hình máy chủ', 'section': _SYSTEM,
        'tables': ['job_runs', 'system_alert_states'],
        'note': 'Nhật ký tác vụ nền và trạng thái cảnh báo',
    },
    {
        'key': 'system_telegram', 'label': 'Telegram', 'section': _SYSTEM,
        'tables': [
            'telegram_settings', 'telegram_digest_stamps', 'telegram_message_logs',
            'telegram_watchers', 'telegram_watch_events', 'telegram_sent_messages', 'telegram_cleanup_settings', 'telegram_reminder_settings',
            'zalo_settings', 'zalo_chats', 'zalo_message_logs', 'messaging_settings',
        ],
    },
    {
        'key': 'system_settings', 'label': 'Cài đặt', 'section': _SYSTEM,
        'tables': [
            'gemini_settings', 'web_push_settings', 'web_push_subscriptions',
            'company_profile', 'login_theme_settings', 'login_themes',
        ],
        'note': 'Gemini, Thông báo đẩy, Liên hệ (logo), ảnh nền trang Đăng nhập',
    },
]

_SPEC_BY_KEY = {spec['key']: spec for spec in MODULE_SPECS}

# File tạm ngoài MEDIA_ROOT: (trang, nhãn hiển thị, hàm trả đường dẫn).
_TEMP_DIRS = (
    ('resources_pdf', 'tmp/mnt_pdf_convert', lambda: os.path.join(tempfile.gettempdir(), 'mnt_pdf_convert')),
)


def _assert_unique_tables():
    seen = {}
    for spec in MODULE_SPECS:
        for table in spec.get('tables') or []:
            if table in seen or table in SHARED_TABLES:
                raise RuntimeError(f'Bảng {table} gán trùng {seen.get(table, "bảng dùng chung")} và {spec["key"]}')
            seen[table] = spec['key']
    for table, keys in SHARED_TABLES.items():
        for key in keys:
            if key not in _SPEC_BY_KEY:
                raise RuntimeError(f'Bảng dùng chung {table} trỏ tới trang lạ {key}')
    for folder, key in _MEDIA_DIRS.items():
        if key not in _SPEC_BY_KEY:
            raise RuntimeError(f'Thư mục {folder} trỏ tới trang lạ {key}')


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


def _share_percent(weights, key):
    total = sum(max(int(w or 0), 0) for _k, w in weights)
    if not total:
        return None
    weight = dict(weights).get(key) or 0
    return round(max(int(weight), 0) / total * 100, 1)


def _empty_bucket():
    return {
        'records': 0, 'db_bytes': 0, 'file_bytes': 0, 'free_bytes': 0, 'files': 0,
        'tables': [], 'folders': [],
    }


def _table_row(name, stat, labels, share=None, rows=None, data=None, index=None, free=None):
    data_bytes = int(stat.get('data_bytes') or 0) if data is None else int(data)
    index_bytes = int(stat.get('index_bytes') or 0) if index is None else int(index)
    return {
        'name': name,
        'label': (labels or {}).get(name, ''),
        'rows': int(stat.get('rows') or 0) if rows is None else int(rows),
        'rows_exact': bool(stat.get('rows_exact', True)),
        'data_bytes': data_bytes,
        'index_bytes': index_bytes,
        'free_bytes': int(stat.get('free_bytes') or 0) if free is None else int(free),
        'total_bytes': data_bytes + index_bytes,
        'shared': share,
    }


def _add_table(bucket, row):
    bucket['tables'].append(row)
    bucket['records'] += row['rows']
    bucket['db_bytes'] += row['total_bytes']
    bucket['free_bytes'] += row['free_bytes']


def _consume_table(remaining, buckets, table, weights, labels):
    stat = remaining.pop(table, None)
    if not stat:
        return
    weights = [(key, weight) for key, weight in weights if key in buckets]
    if not weights:
        return
    if len(weights) == 1:
        _add_table(buckets[weights[0][0]], _table_row(table, stat, labels))
        return
    data_parts = allocate_ints(int(stat.get('data_bytes') or 0), weights)
    index_parts = allocate_ints(int(stat.get('index_bytes') or 0), weights)
    free_parts = allocate_ints(int(stat.get('free_bytes') or 0), weights)
    row_parts = allocate_ints(int(stat.get('rows') or 0), weights)
    for key, _weight in weights:
        row = _table_row(
            table, stat, labels,
            share=_share_percent(weights, key),
            rows=row_parts.get(key, 0),
            data=data_parts.get(key, 0),
            index=index_parts.get(key, 0),
            free=free_parts.get(key, 0),
        )
        if row['total_bytes'] or row['rows']:
            _add_table(buckets[key], row)


def _add_folder(bucket, folder, size, files, orphan=False, share=None):
    size = int(size or 0)
    files = int(files or 0)
    if not size and not files:
        return
    bucket['file_bytes'] += size
    bucket['files'] += files
    for existing in bucket['folders']:
        if existing['path'] == folder and existing['orphan'] == orphan:
            existing['bytes'] += size
            existing['files'] += files
            return
    bucket['folders'].append({
        'path': folder, 'bytes': size, 'files': files, 'orphan': orphan, 'shared': share,
    })


def _legacy_media_entries(media_dirs):
    """{thư mục: byte} → danh sách mục media (khi không có dữ liệu chi tiết từng file)."""
    entries = []
    for folder, size in (media_dirs or {}).items():
        folder = str(folder)
        entry = {'folder': folder, 'bytes': int(size or 0), 'files': 0, 'module': None, 'split': None}
        if folder in _MEDIA_DIRS:
            entry['module'] = _MEDIA_DIRS[folder]
        elif folder in _SHARED_MEDIA:
            entry['split'] = _SHARED_MEDIA[folder]
        entries.append(entry)
    return entries


def build_storage_report(
    table_stats, media_dirs=None, resource_weights=None, *,
    table_weights=None, media_entries=None, table_labels=None,
):
    """
    table_stats: {table_name: {rows, data_bytes, index_bytes, [free_bytes], [rows_exact]}}
    media_dirs: {folder_name: size_bytes}; '.' là file nằm thẳng ở gốc media
        (chỉ dùng khi không truyền media_entries)
    resource_weights: [(module_key, weight), ...] để chia bảng / thư mục resource_files
    table_weights: {bảng dùng chung: [(module_key, weight), ...]} (ưu tiên hơn resource_weights)
    media_entries: [{folder, bytes, files, module | None, split: bảng dùng chung | None, orphan}]
    table_labels: {table_name: tên tiếng Việt của model}
    """
    remaining = {str(name).lower(): dict(stat) for name, stat in (table_stats or {}).items()}
    buckets = {spec['key']: _empty_bucket() for spec in MODULE_SPECS}
    labels = table_labels or {}

    weights_by_table = {table: [(key, 0) for key in keys] for table, keys in SHARED_TABLES.items()}
    if resource_weights:
        weights_by_table['resource_files'] = list(resource_weights)
    for table, weights in (table_weights or {}).items():
        if weights:
            weights_by_table[table] = list(weights)

    for spec in MODULE_SPECS:
        for table in spec.get('tables') or []:
            _consume_table(remaining, buckets, table, [(spec['key'], 1)], labels)
    for table in SHARED_TABLES:
        _consume_table(remaining, buckets, table, weights_by_table[table], labels)

    entries = media_entries if media_entries is not None else _legacy_media_entries(media_dirs)
    leftover_media = []
    for entry in entries:
        size = int(entry.get('bytes') or 0)
        files = int(entry.get('files') or 0)
        folder = entry.get('folder') or '.'
        orphan = bool(entry.get('orphan'))
        module = entry.get('module')
        split = entry.get('split')
        if module in buckets:
            _add_folder(buckets[module], folder, size, files, orphan)
        elif split in weights_by_table:
            weights = weights_by_table[split]
            size_parts = allocate_ints(size, weights)
            file_parts = allocate_ints(files, weights)
            for key, _weight in weights:
                _add_folder(
                    buckets[key], folder, size_parts.get(key, 0), file_parts.get(key, 0),
                    orphan, _share_percent(weights, key),
                )
        else:
            leftover_media.append({'folder': folder, 'bytes': size, 'files': files})

    modules = [
        _module_row(
            spec['key'], spec['label'], spec['section'], buckets[spec['key']],
            spec.get('note') or '', 'module', spec.get('subgroup') or '',
        )
        for spec in MODULE_SPECS
    ]
    modules.extend(_leftover_rows(remaining, leftover_media, labels))

    db_bytes = sum(item['db_bytes'] for item in modules)
    file_bytes = sum(item['file_bytes'] for item in modules)
    table_names = {table['name'] for item in modules for table in item['tables']}
    return {
        'modules': modules,
        'sections': list(SECTIONS),
        'totals': {
            'db_bytes': db_bytes,
            'file_bytes': file_bytes,
            'total_bytes': db_bytes + file_bytes,
            'free_bytes': sum(item['free_bytes'] for item in modules),
            'records': sum(item['records'] for item in modules),
            'files': sum(item['files'] for item in modules),
            'tables': len(table_names),
        },
    }


def _module_row(key, label, section, bucket, note, kind, subgroup=''):
    return {
        'key': key,
        'label': label,
        'group': section,
        'section': section,
        'subgroup': subgroup,
        'records': bucket['records'],
        'db_bytes': bucket['db_bytes'],
        'file_bytes': bucket['file_bytes'],
        'total_bytes': bucket['db_bytes'] + bucket['file_bytes'],
        'free_bytes': bucket['free_bytes'],
        'files': bucket['files'],
        'tables': sorted(bucket['tables'], key=lambda row: (-row['total_bytes'], row['name'])),
        'folders': sorted(bucket['folders'], key=lambda row: (-row['bytes'], row['path'])),
        'note': note,
        'kind': kind,
    }


def _leftover_rows(remaining_tables, remaining_media, labels):
    framework = _empty_bucket()
    other = _empty_bucket()
    for name, stat in remaining_tables.items():
        target = framework if name.startswith(_FRAMEWORK_PREFIXES) else other
        _add_table(target, _table_row(name, stat, labels))
    for entry in remaining_media:
        _add_folder(other, entry['folder'], entry['bytes'], entry['files'])

    rows = []
    if framework['tables'] or framework['folders']:
        rows.append(_module_row(
            'framework', 'Django / phiên làm việc', 'Nền tảng', framework,
            'Bảng hệ thống của Django, không thuộc menu nghiệp vụ', 'platform',
        ))
    if other['tables'] or other['folders']:
        rows.append(_module_row(
            'unmapped', 'Dữ liệu chưa gán menu', 'Nền tảng', other,
            'Bảng hoặc file chưa map vào một menu', 'platform',
        ))
    return rows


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


def _mysql_table_stats(cursor, exact=True):
    cursor.execute(
        """
        SELECT TABLE_NAME, IFNULL(DATA_LENGTH, 0), IFNULL(INDEX_LENGTH, 0),
               IFNULL(TABLE_ROWS, 0), IFNULL(DATA_FREE, 0)
        FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
        """
    )
    stats = {}
    for name, data_len, index_len, rows, data_free in cursor.fetchall():
        stats[str(name).lower()] = {
            'name': str(name),
            'rows': int(rows or 0),
            'rows_exact': False,
            'data_bytes': int(data_len or 0),
            'index_bytes': int(index_len or 0),
            'free_bytes': int(data_free or 0),
        }
    if exact:
        _mysql_exact_counts(cursor, stats)
    for stat in stats.values():
        stat.pop('name', None)
    return stats


def _mysql_exact_counts(cursor, stats):
    """COUNT(*) từng bảng (bảng nhỏ trước) trong giới hạn thời gian; còn lại giữ số ước lượng."""
    deadline = time.monotonic() + _EXACT_COUNT_BUDGET_SECONDS
    for key, stat in sorted(stats.items(), key=lambda item: item[1]['rows']):
        if time.monotonic() >= deadline:
            break
        if stat['rows'] > _EXACT_COUNT_MAX_ROWS:
            continue
        try:
            quoted = _quote_table(stat['name'], 'mysql')
            cursor.execute(f'SELECT COUNT(*) FROM {quoted}')
            stat['rows'] = int(cursor.fetchone()[0] or 0)
            stat['rows_exact'] = True
        except Exception:
            logger.debug('host status: không đếm được bảng %s', key, exc_info=True)


def _sqlite_table_stats(cursor):
    sizes = {}
    try:
        cursor.execute('SELECT name, SUM(pgsize) FROM dbstat GROUP BY name')
        sizes = {str(name).lower(): int(size or 0) for name, size in cursor.fetchall()}
    except Exception:
        sizes = {}
    index_owner = {}
    try:
        cursor.execute("SELECT name, tbl_name FROM sqlite_master WHERE type = 'index'")
        index_owner = {str(name).lower(): str(tbl).lower() for name, tbl in cursor.fetchall()}
    except Exception:
        index_owner = {}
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
            'rows_exact': True,
            'data_bytes': int(sizes.get(key) or 0),
            'index_bytes': 0,
            'free_bytes': 0,
        }
    for index_name, table in index_owner.items():
        if table in stats:
            stats[table]['index_bytes'] += int(sizes.get(index_name) or 0)
    return stats


def _folder_label(rel_parts):
    """Hai cấp đầu của đường dẫn: 'work_photos/2026', 'repairs/before'; file ở gốc = '.'."""
    if len(rel_parts) <= 1:
        return '.'
    if len(rel_parts) == 2:
        return rel_parts[0]
    return f'{rel_parts[0]}/{rel_parts[1]}'


def _db_path_maps():
    """Đường dẫn file (tương đối MEDIA_ROOT) → trang, cho các thư mục dùng chung."""
    maps = {'resource_files': {}, 'work_photos': {}}
    try:
        from app.models import ResourceFile
        category_key = dict(_RESOURCE_FILE_CATEGORIES)
        for path, category in ResourceFile.objects.values_list('file', 'category').iterator():
            key = category_key.get(category)
            if path and key:
                maps['resource_files'][_norm_rel(path)] = key
    except Exception:
        logger.debug('host status: không đọc được resource_files', exc_info=True)
    try:
        from app.models import WorkPhoto
        source_key = dict(_WORK_PHOTO_SOURCES)
        for path, thumb, source in WorkPhoto.objects.values_list('file', 'thumb', 'source_type').iterator():
            key = source_key.get(source)
            if not key:
                continue
            for item in (path, thumb):
                if item:
                    maps['work_photos'][_norm_rel(item)] = key
    except Exception:
        logger.debug('host status: không đọc được work_photos', exc_info=True)
    return maps


def _norm_rel(path):
    return str(path).replace('\\', '/').lstrip('/')


def _scan_media(media_root, path_maps):
    """
    Duyệt từng file trong MEDIA_ROOT → danh sách mục (thư mục 2 cấp × trang) có số byte + số file.
    File của thư mục dùng chung gán theo đường dẫn trong DB; không có bản ghi = mồ côi (chia trọng số).
    """
    groups = {}
    if not media_root or not os.path.isdir(media_root):
        return []
    for root, dirs, files in os.walk(media_root):
        dirs[:] = [name for name in dirs if not os.path.islink(os.path.join(root, name))]
        for name in files:
            full = os.path.join(root, name)
            try:
                if os.path.islink(full):
                    continue
                size = os.path.getsize(full)
            except OSError:
                continue
            rel = _norm_rel(os.path.relpath(full, media_root))
            parts = rel.split('/')
            top = parts[0] if len(parts) > 1 else '.'
            module = None
            split = None
            orphan = False
            if top in _MEDIA_DIRS:
                module = _MEDIA_DIRS[top]
            elif top in _SHARED_MEDIA:
                module = path_maps.get(top, {}).get(rel)
                if not module:
                    split = _SHARED_MEDIA[top]
                    orphan = True
            folder = _folder_label(parts)
            key = (folder, module, split, orphan)
            entry = groups.get(key)
            if entry is None:
                entry = groups[key] = {
                    'folder': folder, 'bytes': 0, 'files': 0,
                    'module': module, 'split': split, 'orphan': orphan,
                }
            entry['bytes'] += size
            entry['files'] += 1
    return list(groups.values())


def _scan_temp_dirs():
    entries = []
    for module, label, resolve in _TEMP_DIRS:
        try:
            path = resolve()
        except Exception:
            continue
        if not path or not os.path.isdir(path):
            continue
        total = 0
        count = 0
        for root, _dirs, files in os.walk(path):
            for name in files:
                try:
                    total += os.path.getsize(os.path.join(root, name))
                    count += 1
                except OSError:
                    continue
        entries.append({'folder': label, 'bytes': total, 'files': count, 'module': module, 'split': None})
    return entries


def _shared_weights():
    """Trọng số chia bảng dùng chung: tài liệu theo dung lượng file (không có thì số file), ảnh theo số ảnh."""
    from django.db.models import Count, Sum

    from app.models import ResourceFile, WorkPhoto

    weights = {}
    try:
        rows = ResourceFile.objects.values('category').annotate(n=Count('id'), sz=Sum('file_size'))
        by_cat = {row['category']: row for row in rows}
        resource = []
        for category, key in _RESOURCE_FILE_CATEGORIES:
            rec = by_cat.get(category) or {}
            resource.append((key, int(rec.get('sz') or 0) or int(rec.get('n') or 0)))
        weights['resource_files'] = resource
    except Exception:
        logger.debug('host status: không tính được trọng số resource_files', exc_info=True)
    try:
        rows = WorkPhoto.objects.values('source_type').annotate(n=Count('id'))
        by_source = {row['source_type']: int(row['n'] or 0) for row in rows}
        weights['work_photos'] = [(key, by_source.get(source, 0)) for source, key in _WORK_PHOTO_SOURCES]
    except Exception:
        logger.debug('host status: không tính được trọng số work_photos', exc_info=True)
    return weights


def _table_labels():
    """db_table → tên model (verbose_name) để bảng chi tiết dễ đọc."""
    labels = {}
    try:
        from django.apps import apps
        for model in apps.get_models(include_auto_created=True):
            meta = model._meta
            labels[str(meta.db_table).lower()] = str(meta.verbose_name_plural or meta.verbose_name or '')
    except Exception:
        return {}
    return labels


def collect_storage():
    from django.conf import settings
    from django.db import connection

    vendor = connection.vendor
    db_name = ''
    try:
        db_name = str(connection.settings_dict.get('NAME') or '')
    except Exception:
        db_name = ''

    with connection.cursor() as cursor:
        if vendor == 'mysql':
            table_stats = _mysql_table_stats(cursor)
        elif vendor == 'sqlite':
            table_stats = _sqlite_table_stats(cursor)
        else:
            table_stats = {}

    try:
        weights = _shared_weights()
    except Exception:
        weights = {}

    media_root = getattr(settings, 'MEDIA_ROOT', None)
    media_root = str(media_root) if media_root else ''
    media_entries = _scan_media(media_root, _db_path_maps()) + _scan_temp_dirs()
    report = build_storage_report(
        table_stats,
        table_weights=weights,
        media_entries=media_entries,
        table_labels=_table_labels(),
    )
    engine = {'mysql': 'MySQL', 'sqlite': 'SQLite'}.get(vendor, vendor)
    estimated = sum(1 for stat in table_stats.values() if not stat.get('rows_exact', True))
    orphan_files = sum(e['files'] for e in media_entries if e.get('orphan'))
    orphan_bytes = sum(e['bytes'] for e in media_entries if e.get('orphan'))
    report['database'] = {
        'engine': engine,
        'name': os.path.basename(db_name) if vendor == 'sqlite' else db_name,
        'size_bytes': report['totals']['db_bytes'],
        'data_bytes': sum(int(s.get('data_bytes') or 0) for s in table_stats.values()),
        'index_bytes': sum(int(s.get('index_bytes') or 0) for s in table_stats.values()),
        'free_bytes': report['totals']['free_bytes'],
        'tables': len(table_stats),
        'records_estimated': estimated > 0,
        'estimated_tables': estimated,
    }
    report['media'] = {
        'size_bytes': report['totals']['file_bytes'],
        'files': report['totals']['files'],
        'root': media_root,
        'orphan_files': orphan_files,
        'orphan_bytes': orphan_bytes,
    }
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
                started = time.monotonic()
                cached = collect_storage()
                cached['scan_seconds'] = round(time.monotonic() - started, 2)
                cached['scanned_at'] = timezone.now().isoformat()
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
        'sections': storage.get('sections') or list(SECTIONS),
        'storage_scanned_at': storage.get('scanned_at'),
        'storage_scan_seconds': storage.get('scan_seconds'),
        'storage_error': storage_error,
    }
