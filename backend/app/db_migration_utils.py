"""
Đổi tên index MySQL chỉ khi index cũ thực sự tồn tại.

Django RenameIndex gọi Options.get_index_by_name() và ném
`ValueError: No index named ...` khi tên cũ không có trong state hoặc trên DB
(index tự sinh dài hơn 30 ký tự, hoặc đã được đổi tên ở lần migrate trước).
"""
import logging
import re

logger = logging.getLogger(__name__)

_IDENT = re.compile(r'^[A-Za-z0-9_]+$')


def _assert_ident(name):
    text = str(name)
    if not _IDENT.match(text):
        raise ValueError(f'Invalid SQL identifier: {name!r}')
    return text


def _index_names(cursor, table):
    cursor.execute(f'SHOW INDEX FROM `{table}`')
    # SHOW INDEX: 0 Table, 1 Non_unique, 2 Key_name, ...
    return {row[2] for row in cursor.fetchall()}


def rename_mysql_index_if_exists(schema_editor, *, table, old_name, new_name, create_columns=None):
    """
    - new_name đã có: không làm gì.
    - old_name có, new_name chưa có: RENAME INDEX.
    - cả hai đều không có và create_columns được truyền: CREATE INDEX new_name.
    SQLite / vendor khác: no-op (state migration vẫn được SeparateDatabaseAndState cập nhật).
    """
    connection = schema_editor.connection
    if connection.vendor != 'mysql':
        return 'skipped-vendor'

    table = _assert_ident(table)
    old_name = _assert_ident(old_name)
    new_name = _assert_ident(new_name)

    try:
        with connection.cursor() as cursor:
            names = _index_names(cursor, table)
    except Exception as exc:
        logger.warning('Skip index rename on %s: %s', table, exc)
        return 'no-table'

    if new_name in names:
        return 'exists'

    if old_name in names:
        with connection.cursor() as cursor:
            cursor.execute(
                f'ALTER TABLE `{table}` RENAME INDEX `{old_name}` TO `{new_name}`'
            )
        logger.info('Renamed index %s -> %s on %s', old_name, new_name, table)
        return 'renamed'

    if not create_columns:
        return 'missing'

    cols = ', '.join(f'`{_assert_ident(col)}`' for col in create_columns)
    try:
        with connection.cursor() as cursor:
            cursor.execute(f'CREATE INDEX `{new_name}` ON `{table}` ({cols})')
    except Exception as exc:
        message = str(exc)
        if '1061' in message or 'Duplicate' in message:
            logger.info('Index on %s(%s) already exists under another name', table, cols)
            return 'duplicate-columns'
        raise
    logger.info('Created index %s on %s', new_name, table)
    return 'created'


def ensure_projects_warranty_index(apps, schema_editor):
    """
    Chuẩn hóa index projects.converted_to_warranty về projects_conv_warranty_idx.

    Tên cũ projects_converted_warranty_idx (32 ký tự) không nằm trong migration state
    của 0091 — RenameIndex trên tên đó ném ValueError trước cả khi chạm DB.
    """
    desired = 'projects_conv_warranty_idx'
    for old_name in (
        'projects_converted_warranty_idx',
        'projects_convert_215bcd_idx',
    ):
        result = rename_mysql_index_if_exists(
            schema_editor,
            table='projects',
            old_name=old_name,
            new_name=desired,
        )
        if result in ('exists', 'renamed'):
            return result
    return rename_mysql_index_if_exists(
        schema_editor,
        table='projects',
        old_name='projects_converted_warranty_idx',
        new_name=desired,
        create_columns=('converted_to_warranty',),
    )
