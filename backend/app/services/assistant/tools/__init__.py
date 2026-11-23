"""Danh sách hàm ĐỌC dữ liệu cố định mà Gemini được gọi (function calling).

- Không có hàm thêm / sửa / xóa, không có hàm nhận SQL hay tên bảng: Gemini chỉ chọn hàm + tham số
  trong schema. Tên hàm lạ, tham số lạ, sai kiểu → trả lỗi cho Gemini, không chạy gì.
- Mỗi hàm chạy trong `readonly.read_only()` và tự kiểm quyền của người hỏi (`allowed` + lọc phạm vi).
- Kết quả: `data` (số liệu tóm tắt + định nghĩa, gửi Gemini) và `table` (các dòng chi tiết). Gemini chỉ nhận
  MODEL_ROWS dòng đầu; giao diện hiện bảng dựng thẳng từ `table` — số liệu trong bảng không đi qua Gemini.
- Chữ người dùng nhập (tiêu đề, mô tả…) được cắt ngắn (`text.clip`) và chỉ nằm trong functionResponse
  dưới dạng dữ liệu JSON; system instruction dặn Gemini không làm theo chỉ thị nằm trong dữ liệu.
"""
import logging
import time
from dataclasses import dataclass, field
from typing import Callable, Optional

from app.services.assistant.periods import PeriodError
from app.services.assistant.readonly import ReadOnlyViolation, read_only

logger = logging.getLogger(__name__)

MODEL_ROWS = 30
TABLE_MAX_ROWS = 2000
STRING_ARG_LIMIT = 200
ARRAY_ARG_LIMIT = 20


class ToolError(Exception):
    """Lỗi trả về cho Gemini (Gemini diễn giải lại cho người dùng)."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class Table:
    title: str
    # [{'key', 'label', 'type'?: text|date|number|money, 'hide_if_uniform'?: True}]
    # Cột toàn ô trống luôn bị bỏ; cột `hide_if_uniform` bị bỏ khi mọi dòng cùng một giá trị.
    columns: list
    rows: list
    # Cột / khóa đường dẫn mở bản ghi trên trang gốc (không gửi Gemini).
    link_key: str = 'link'
    # Số liệu chính trả lời câu hỏi: [{'label', 'value', 'tone'?: danger|warning|success|info}].
    # Gửi Gemini (dùng đúng nhãn này khi trả lời) và hiện thành dải số trên bảng.
    headline: list = field(default_factory=list)
    # Bảng cùng merge_key trong một câu trả lời được gộp làm một (vd. nguồn tài liệu của nhiều lần tìm).
    merge_key: str = ''
    # Không hiện bảng dưới câu trả lời (vẫn gửi xuống để giao diện biến trích dẫn trong câu trả lời thành link).
    hidden: bool = False


@dataclass
class ToolResult:
    data: dict
    table: Optional[Table] = None


@dataclass
class Tool:
    name: str
    description: str
    params: dict
    handler: Callable
    required: tuple = ()
    allowed: Callable = field(default=lambda user: True)


REGISTRY = {}


def register(name, description, params=None, *, required=(), allowed=None):
    def decorator(handler):
        REGISTRY[name] = Tool(
            name=name,
            description=description,
            params=params or {},
            handler=handler,
            required=tuple(required),
            allowed=allowed or (lambda user: True),
        )
        return handler
    return decorator


def _load():
    # Import để đăng ký hàm (thứ tự = thứ tự Gemini thấy: tìm người / công trình trước).
    from app.services.assistant.tools import lookup  # noqa: F401
    from app.services.assistant.tools import documents  # noqa: F401
    from app.services.assistant.tools import schedule  # noqa: F401
    from app.services.assistant.tools import maintenance  # noqa: F401
    from app.services.assistant.tools import equipment  # noqa: F401
    from app.services.assistant.tools import incidents  # noqa: F401
    from app.services.assistant.tools import repairs  # noqa: F401
    from app.services.assistant.tools import construction  # noqa: F401
    from app.services.assistant.tools import warranty  # noqa: F401
    from app.services.assistant.tools import hr  # noqa: F401


def allowed_tools(user):
    _load()
    out = []
    for tool in REGISTRY.values():
        try:
            if tool.allowed(user):
                out.append(tool)
        except Exception:
            logger.exception('assistant tool permission check failed: %s', tool.name)
    return out


def declarations(user):
    """functionDeclarations cho Gemini — chỉ hàm người hỏi có quyền dùng."""
    return [
        {
            'name': tool.name,
            'description': tool.description,
            'parameters': {
                'type': 'object',
                'properties': tool.params,
                **({'required': list(tool.required)} if tool.required else {}),
            },
        }
        for tool in allowed_tools(user)
    ]


def _check(name, spec, value):
    kind = spec.get('type')
    if kind == 'string':
        if not isinstance(value, str):
            raise ToolError('bad_args', f'Tham số {name} phải là chuỗi.')
        value = value.strip()[:STRING_ARG_LIMIT]
    elif kind == 'integer':
        if isinstance(value, bool) or not isinstance(value, (int, float)) or int(value) != value:
            raise ToolError('bad_args', f'Tham số {name} phải là số nguyên.')
        value = int(value)
    elif kind == 'boolean':
        if not isinstance(value, bool):
            raise ToolError('bad_args', f'Tham số {name} phải là true / false.')
    elif kind == 'array':
        if not isinstance(value, list) or len(value) > ARRAY_ARG_LIMIT:
            raise ToolError('bad_args', f'Tham số {name} phải là danh sách (tối đa {ARRAY_ARG_LIMIT}).')
        return [_check(name, spec.get('items') or {'type': 'string'}, item) for item in value]
    if 'enum' in spec and value not in spec['enum']:
        raise ToolError('bad_args', f'Tham số {name} không hợp lệ: {value}. Chọn một trong: {", ".join(map(str, spec["enum"]))}.')
    return value


def validate(tool, args):
    if args is None:
        args = {}
    if not isinstance(args, dict):
        raise ToolError('bad_args', 'Tham số phải là object.')
    unknown = sorted(set(args) - set(tool.params))
    if unknown:
        raise ToolError('bad_args', f'Hàm {tool.name} không có tham số: {", ".join(unknown)}.')
    clean = {}
    for name, value in args.items():
        if value is None or value == '':
            continue
        clean[name] = _check(name, tool.params[name], value)
    missing = [name for name in tool.required if name not in clean]
    if missing:
        raise ToolError('bad_args', f'Thiếu tham số: {", ".join(missing)}.')
    return clean


def _blank(value):
    return value is None or value == ''


def prune_columns(table):
    """Bỏ cột không mang thông tin: toàn ô trống, hoặc (cột `hide_if_uniform`) mọi dòng cùng giá trị."""
    rows = table.rows
    keep = []
    for col in table.columns:
        values = [row.get(col['key']) for row in rows]
        if rows and all(_blank(v) for v in values):
            continue
        if col.get('hide_if_uniform') and len(rows) > 1 and len({str(v) for v in values}) == 1:
            continue
        keep.append({k: v for k, v in col.items() if k != 'hide_if_uniform'})
    table.columns = keep


def sort_by_site(rows, site_key='site', *then):
    """Danh sách sắp theo công trình (A→Z, không dấu), rồi theo các khóa phụ. Dòng không có công trình xếp cuối."""
    from app.services.assistant.text import fold

    def key(row):
        site = fold(row.get(site_key) or '')
        return (not site, site, *[str(row.get(k) if row.get(k) is not None else '') for k in then])
    return sorted(rows, key=key)


def _model_rows(table):
    keys = [col['key'] for col in table.columns if col['key'] != table.link_key]
    return [{key: row.get(key) for key in keys if row.get(key) not in (None, '')} for row in table.rows[:MODEL_ROWS]]


def run(user, name, args):
    """Chạy một hàm Gemini yêu cầu. Không bao giờ raise: lỗi nằm trong payload để Gemini báo lại."""
    _load()
    started = time.monotonic()
    blocked = []
    outcome = {'name': name, 'args': args if isinstance(args, dict) else {}, 'table': None, 'rows': 0, 'error': ''}
    tool = REGISTRY.get(name)
    try:
        if tool is None:
            raise ToolError('unknown_tool', 'Không có hàm này. Trợ lý chỉ có các hàm xem / thống kê dữ liệu, không thêm / sửa / xóa được.')
        if not tool.allowed(user):
            raise ToolError('forbidden', 'Người dùng không có quyền xem dữ liệu này (theo phân quyền vai trò).')
        clean = validate(tool, args)
        outcome['args'] = clean
        with read_only(blocked):
            result = tool.handler(user, clean)
        payload = dict(result.data)
        table = result.table
        if table is not None:
            rows = table.rows[:TABLE_MAX_ROWS]
            table.rows = rows
            prune_columns(table)
            if table.headline:
                payload['headline'] = [{'label': h['label'], 'value': h['value']} for h in table.headline]
            outcome['table'] = table
            outcome['rows'] = len(rows)
            payload['rows'] = _model_rows(table)
            payload['rows_total'] = len(rows)
            if len(rows) > MODEL_ROWS:
                payload['rows_note'] = (
                    f'Chỉ gửi {MODEL_ROWS}/{len(rows)} dòng đầu; giao diện hiện bảng đầy đủ bên dưới câu trả lời.'
                )
        outcome['payload'] = payload
    except ToolError as exc:
        outcome['error'] = exc.code
        outcome['payload'] = {'error': exc.code, 'message': exc.message}
    except PeriodError as exc:
        outcome['error'] = 'bad_args'
        outcome['payload'] = {'error': 'bad_args', 'message': str(exc)}
    except ReadOnlyViolation:
        logger.error('assistant tool %s tried to write: %s', name, blocked[:3])
        outcome['error'] = 'blocked_write'
        outcome['payload'] = {'error': 'internal', 'message': 'Không đọc được dữ liệu này lúc này.'}
    except Exception:
        logger.exception('assistant tool %s failed', name)
        outcome['error'] = 'internal'
        outcome['payload'] = {'error': 'internal', 'message': 'Không đọc được dữ liệu này lúc này.'}
    outcome['blocked'] = len(blocked)
    outcome['ms'] = int((time.monotonic() - started) * 1000)
    return outcome


# ---------- Tiện ích dùng chung cho các hàm ----------

def date_text(value):
    """'2026-10-29' / date / datetime → '29/10/2026' (giờ địa phương)."""
    from datetime import date, datetime

    from django.utils import timezone

    if not value:
        return ''
    if isinstance(value, str):
        try:
            value = date.fromisoformat(value[:10])
        except ValueError:
            return value
    if isinstance(value, datetime):
        if timezone.is_aware(value):
            value = timezone.localtime(value)
        return value.strftime('%d/%m/%Y %H:%M') if (value.hour or value.minute) else value.strftime('%d/%m/%Y')
    return value.strftime('%d/%m/%Y')


def day_range(period):
    """(đầu ngày bắt đầu, đầu ngày sau ngày kết thúc) theo giờ địa phương — lọc cột datetime không cần `__date`."""
    from datetime import datetime, time, timedelta

    from django.utils import timezone

    tz = timezone.get_current_timezone()
    start = timezone.make_aware(datetime.combine(period.date_from, time.min), tz)
    end = timezone.make_aware(datetime.combine(period.date_to + timedelta(days=1), time.min), tz)
    return start, end


def counts(rows, key, labels=None):
    """[{'key', 'label', 'count'}] theo thứ tự nhiều → ít."""
    tally = {}
    for row in rows:
        value = row.get(key) if isinstance(row, dict) else key(row)
        tally[value] = tally.get(value, 0) + 1
    items = sorted(tally.items(), key=lambda kv: (-kv[1], str(kv[0])))
    return [{'key': k, 'label': (labels or {}).get(k, k if k not in (None, '') else 'Không rõ'), 'count': n} for k, n in items]


def user_names(ids):
    from app.models import User

    ids = {int(i) for i in ids if i}
    if not ids:
        return {}
    return dict(User.objects.filter(id__in=ids).values_list('id', 'full_name'))


def resolve_building_name(building_id):
    from app.models import Building

    return Building.objects.filter(pk=building_id).values_list('name', flat=True).first()
