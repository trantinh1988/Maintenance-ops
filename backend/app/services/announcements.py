"""Thông báo nghỉ lễ / sự kiện trong năm (trang Thông báo, module `announcements`, 2026-11-27).

Người dùng chốt:
- Dịp: Tết Dương lịch, Tết Nguyên đán, Giỗ Tổ Hùng Vương, 30/4 – 1/5, 27/7, Quốc khánh 2/9,
  Ngày Văn hóa Việt Nam 24/11, Team building hằng năm, chủ đề tự do.
- Gửi cho nhân viên và khách hàng: một thông báo = một poster, hai bản dựng từ cùng dữ liệu
  (nhân viên: ngày đi làm lại + người trực; khách hàng: hotline trực + lời chúc).
- Hotline và người trực nhập tay trên từng thông báo.

Ngày nghỉ (`prefill`):
1. Có ngày trong mục Ngày lễ (PublicHoliday) quanh ngày của dịp → lấy cụm ngày lễ đó (HR đã khai cả nghỉ bù).
2. Chưa khai → ngày theo Điều 112 Bộ luật Lao động 2019 (`law_dates`); ngày lễ rơi vào ngày nghỉ hằng tuần
   thì cộng một ngày nghỉ bù ngay sau (khoản 3 Điều 112). Kết quả kèm `source = 'law'` để giao diện nhắc HR khai báo.
3. Cả hai cách đều nới sang ngày nghỉ hằng tuần liền kề (theo Cài đặt OT của ngày đó — `ot_policy.day_kind`):
   «Nghỉ từ Thứ Sáu 30/04 đến hết Chủ Nhật 02/05».
Ngày làm việc lại = ngày đầu tiên sau kỳ nghỉ không phải ngày lễ / nghỉ tuần.

27/7 không phải ngày nghỉ theo luật; 24/11 nghỉ hay không tùy mục Ngày lễ — hai dịp này mặc định là
thông báo dạng tri ân / lời chúc, có ngày nghỉ khi HR đã khai báo.
"""
import re
from datetime import date, timedelta

from django.utils import timezone

from app.models import Announcement, PublicHoliday

from . import ot_policy
from .lunar_calendar import lunar_to_solar, solar_to_lunar


class AnnouncementError(ValueError):
    pass


GREET_STAFF = 'Kính gửi: Toàn thể Cán bộ – Nhân viên'
GREET_CUST = 'Kính gửi: Quý khách hàng'
NOTE_CUST = 'Hệ thống của Quý khách vẫn được hỗ trợ suốt kỳ nghỉ'

# kind: holiday = ngày nghỉ theo luật · observance = kỷ niệm (nghỉ khi HR khai báo) · event = công ty tự tổ chức
THEMES = {
    'new_year': {
        'name': 'Tết Dương lịch', 'kind': 'holiday', 'calendar': 'solar', 'month': 1, 'day': 1,
        'law': 'Điều 112 BLLĐ 2019: nghỉ 1 ngày (01/01).',
        'head': 'NGHỈ TẾT DƯƠNG LỊCH', 'sub': 'NĂM {year}',
        'wish_cust': ['Kính chúc Quý khách hàng năm mới', 'An khang – Thịnh vượng – Thành công'],
        'wish_staff': ['Chúc toàn thể anh chị em năm mới', 'nhiều sức khỏe và thắng lợi mới'],
    },
    'tet': {
        'name': 'Tết Nguyên đán', 'kind': 'holiday', 'calendar': 'lunar', 'month': 1, 'day': 1,
        'law': 'Điều 112 BLLĐ 2019: nghỉ 5 ngày; lịch cụ thể theo thông báo hằng năm của Chính phủ.',
        'head': 'NGHỈ TẾT NGUYÊN ĐÁN', 'sub': 'XUÂN {can_chi} {year}',
        'wish_cust': ['Kính chúc Quý khách hàng năm mới', 'An khang – Thịnh vượng – Vạn sự như ý'],
        'wish_staff': ['Chúc toàn thể anh chị em', 'một cái Tết đầm ấm, an lành bên gia đình'],
    },
    'hung': {
        'name': 'Giỗ Tổ Hùng Vương', 'kind': 'holiday', 'calendar': 'lunar', 'month': 3, 'day': 10,
        'law': 'Điều 112 BLLĐ 2019: nghỉ 1 ngày (10/3 âm lịch).',
        'head': 'NGHỈ LỄ GIỖ TỔ HÙNG VƯƠNG', 'sub': 'MÙNG 10 THÁNG 3 ÂM LỊCH',
        'wish_cust': ['Uống nước nhớ nguồn —', 'kính chúc Quý khách hàng an khang, hạnh phúc'],
        'wish_staff': ['Dù ai đi ngược về xuôi,', 'nhớ ngày Giỗ Tổ mùng mười tháng ba'],
    },
    'reunify': {
        'name': '30/4 – 1/5', 'kind': 'holiday', 'calendar': 'solar', 'month': 4, 'day': 30,
        'law': 'Điều 112 BLLĐ 2019: 30/4 nghỉ 1 ngày, 1/5 nghỉ 1 ngày.',
        'head': 'NGHỈ LỄ 30/4 – 1/5', 'sub': 'GIẢI PHÓNG MIỀN NAM & QUỐC TẾ LAO ĐỘNG',
        'wish_cust': ['Kính chúc Quý khách hàng kỳ nghỉ lễ', 'vui vẻ, an lành bên gia đình và người thân'],
        'wish_staff': ['Chúc anh chị em kỳ nghỉ lễ vui vẻ,', 'nạp đầy năng lượng cho chặng đường mới'],
    },
    'martyrs': {
        'name': 'Ngày Thương binh – Liệt sĩ', 'kind': 'observance', 'calendar': 'solar', 'month': 7, 'day': 27,
        'law': 'Không phải ngày nghỉ theo Điều 112 — thông báo dạng tri ân.',
        'head': 'TRI ÂN THƯƠNG BINH – LIỆT SĨ', 'sub': '27/7/1947 – 27/7/{year}',
        'wish_cust': ['Uống nước nhớ nguồn —', 'đời đời nhớ ơn các anh hùng liệt sĩ'],
        'wish_staff': ['Uống nước nhớ nguồn —', 'đời đời nhớ ơn các anh hùng liệt sĩ'],
    },
    'national_day': {
        'name': 'Quốc khánh 2/9', 'kind': 'holiday', 'calendar': 'solar', 'month': 9, 'day': 2,
        'law': 'Điều 112 BLLĐ 2019: nghỉ 2 ngày (02/9 và 1 ngày liền kề trước hoặc sau, theo Chính phủ).',
        'head': 'NGHỈ LỄ QUỐC KHÁNH', 'sub': '2/9/1945 – 2/9/{year}',
        'wish_cust': ['Kính chúc Quý khách hàng kỳ nghỉ lễ', 'vui vẻ, an lành bên gia đình và người thân'],
        'wish_staff': ['Chúc anh chị em kỳ nghỉ lễ', 'thật vui và nhiều năng lượng'],
    },
    'culture_day': {
        'name': 'Ngày Văn hóa Việt Nam', 'kind': 'observance', 'calendar': 'solar', 'month': 11, 'day': 24,
        'law': 'Nghỉ hay không theo mục Ngày lễ ở Chấm công; chưa khai báo = thông báo dạng lời chúc.',
        'head': 'NGÀY VĂN HÓA VIỆT NAM', 'sub': '24/11/{year}',
        'wish_cust': ['Chung tay gìn giữ', 'và lan tỏa giá trị văn hóa Việt'],
        'wish_staff': ['Chung tay gìn giữ', 'và lan tỏa giá trị văn hóa Việt'],
    },
    'team_building': {
        'name': 'Team Building', 'kind': 'event', 'calendar': None,
        'law': 'Công ty tổ chức hằng năm — văn phòng tạm nghỉ trong những ngày đi.',
        'head': 'THÔNG BÁO TEAM BUILDING', 'sub': 'NĂM {year}',
        'wish_cust': ['Rất mong Quý khách hàng thông cảm', 'vì sự bất tiện trong những ngày này'],
        'wish_staff': ['Cùng nhau gắn kết —', 'một chuyến đi thật vui và đáng nhớ!'],
    },
    'custom': {
        'name': 'Chủ đề tự do', 'kind': 'custom', 'calendar': None,
        'law': '',
        'head': 'THÔNG BÁO', 'sub': '',
        'wish_cust': ['Trân trọng cảm ơn', 'sự đồng hành của Quý khách hàng'],
        'wish_staff': ['Trân trọng thông báo', 'đến toàn thể anh chị em'],
    },
}
# Các dịp có ngày cố định trong năm (Lịch năm); team_building / custom là thông báo tự thêm
DATED_THEMES = [key for key, t in THEMES.items() if t['calendar']]

_CAN = ['Canh', 'Tân', 'Nhâm', 'Quý', 'Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ']
_CHI = ['Thân', 'Dậu', 'Tuất', 'Hợi', 'Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi']
_LUNAR_MONTHS = ['Giêng', 'Hai', 'Ba', 'Tư', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười', 'Mười một', 'Chạp']
_WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật']
HOLIDAY_WINDOW = {'tet': 15}  # ngày quanh dịp tìm ngày lễ đã khai; còn lại 7
MAX_SPAN_DAYS = 16
LAYOUT_RE = re.compile(r'^[a-z0-9][a-z0-9_-]{0,29}$')


def can_chi(year):
    return f'{_CAN[year % 10]} {_CHI[year % 12]}'


def theme_of(key):
    theme = THEMES.get(key)
    if theme is None:
        raise AnnouncementError('Dịp thông báo không hợp lệ.')
    return theme


def occurrence(key, year):
    """Ngày của dịp trong năm dương lịch `year` (âm lịch quy đổi); None với team building / tự do."""
    theme = theme_of(key)
    if theme['calendar'] == 'solar':
        return date(year, theme['month'], theme['day'])
    if theme['calendar'] == 'lunar':
        return lunar_to_solar(theme['day'], theme['month'], year)
    return None


def law_dates(key, year):
    """Ngày nghỉ theo Điều 112 BLLĐ 2019 khi mục Ngày lễ chưa khai báo."""
    occ = occurrence(key, year)
    if key in ('new_year', 'hung'):
        return [occ]
    if key == 'tet':  # 5 ngày: 1 ngày cuối năm + mùng 1–4 (Chính phủ có thể chia khác)
        return [occ + timedelta(days=i) for i in range(-1, 4)]
    if key == 'reunify':
        return [date(year, 4, 30), date(year, 5, 1)]
    if key == 'national_day':  # 2/9 + ngày liền kề nối với cuối tuần: Thứ Ba → 1/9, còn lại → 3/9
        extra = date(year, 9, 1) if occ.weekday() == 1 else date(year, 9, 3)
        return sorted([occ, extra])
    return []


# ---------------------------------------------------------------- ngày nghỉ

def _is_workday(day, holidays):
    return ot_policy.day_kind(day, holidays) == 'weekday'


def _expand(start, end, holidays):
    """Nới kỳ nghỉ sang ngày lễ / nghỉ tuần liền kề."""
    for _ in range(MAX_SPAN_DAYS):
        if _is_workday(start - timedelta(days=1), holidays):
            break
        start -= timedelta(days=1)
    for _ in range(MAX_SPAN_DAYS):
        if _is_workday(end + timedelta(days=1), holidays):
            break
        end += timedelta(days=1)
    return start, end


def next_workday(day, holidays=None):
    """Ngày làm việc đầu tiên sau `day`."""
    holidays = holidays if holidays is not None else _holidays_near(day, day + timedelta(days=MAX_SPAN_DAYS))
    cur = day + timedelta(days=1)
    for _ in range(MAX_SPAN_DAYS):
        if _is_workday(cur, holidays):
            return cur
        cur += timedelta(days=1)
    return day + timedelta(days=1)


def _holidays_near(start, end):
    return frozenset(PublicHoliday.objects.filter(
        date__gte=start - timedelta(days=MAX_SPAN_DAYS), date__lte=end + timedelta(days=MAX_SPAN_DAYS),
    ).values_list('date', flat=True))


def _cluster(days, occ, holidays):
    """Cụm ngày lễ gần ngày của dịp nhất (hai ngày lễ chung cụm khi giữa chúng không có ngày làm việc)."""
    days = sorted(days)
    groups, current = [], [days[0]]
    for day in days[1:]:
        gap = [current[-1] + timedelta(days=i) for i in range(1, (day - current[-1]).days)]
        if all(not _is_workday(g, holidays) for g in gap):
            current.append(day)
        else:
            groups.append(current)
            current = [day]
    groups.append(current)

    def distance(group):
        if group[0] <= occ <= group[-1]:
            return 0
        return min(abs((group[0] - occ).days), abs((group[-1] - occ).days))

    return min(groups, key=distance)


def holiday_span(key, year):
    """Kỳ nghỉ của dịp: {start, end, return_date, source ('holidays' | 'law' | None), names}."""
    occ = occurrence(key, year)
    if occ is None:
        return {'start': None, 'end': None, 'return_date': None, 'source': None, 'names': []}
    window = HOLIDAY_WINDOW.get(key, 7)
    rows = list(PublicHoliday.objects.filter(
        date__gte=occ - timedelta(days=window), date__lte=occ + timedelta(days=window),
    ).values_list('date', 'name'))
    holidays = set(_holidays_near(occ, occ))
    if rows:
        group = _cluster([d for d, _ in rows], occ, holidays)
        names = sorted({name for d, name in rows if d in group and name})
        source = 'holidays'
    else:
        group = law_dates(key, year)
        names = []
        source = 'law' if group else None
        if not group:
            return {'start': None, 'end': None, 'return_date': None, 'source': None, 'names': []}
        holidays |= set(group)
        # Ngày lễ trùng ngày nghỉ hằng tuần → nghỉ bù ngày làm việc kế tiếp (khoản 3 Điều 112)
        compensate = sum(1 for d in group if ot_policy.day_kind(d, frozenset()) == 'rest_day')
        end = max(group)
        for _ in range(compensate):
            end = next_workday(end, frozenset(holidays))
            holidays.add(end)
        group = sorted(set(group) | {end})
    holidays = frozenset(holidays)
    start, end = _expand(min(group), max(group), holidays)
    return {'start': start, 'end': end, 'return_date': next_workday(end, holidays), 'source': source, 'names': names}


# ---------------------------------------------------------------- nhãn ngày / lịch

def lunar_label(day):
    lday, lmonth, _, leap = solar_to_lunar(day)
    month = _LUNAR_MONTHS[lmonth - 1] + (' nhuận' if leap else '')
    if lmonth == 1 and lday <= 7:
        return f'Mùng {lday} Tết'
    if lday <= 10:
        return f'Mùng {lday} tháng {month}'
    return f'{lday} tháng {month}'


def date_label(day):
    if not day:
        return None
    lday, lmonth, _, _ = solar_to_lunar(day)
    return {
        'iso': day.isoformat(),
        'dm': day.strftime('%d/%m'),
        'full': day.strftime('%d/%m/%Y'),
        'dow': _WEEKDAYS[day.weekday()],
        'lunar': lunar_label(day),
        'lunar_short': f'{lday}/{lmonth}',
    }


def calendar_info(start, end, return_date=None):
    """Lịch tuần (Thứ Hai → Chủ nhật) bao kỳ nghỉ, tối thiểu 2 tuần, tối đa 6 tuần — cho mẫu poster có lịch."""
    if not start:
        return {'weeks': [], 'dates': {}}
    end = end or start
    last = max(end, return_date or end)
    first = start - timedelta(days=start.weekday())
    stop = last + timedelta(days=6 - last.weekday())
    if (stop - first).days < 13:
        stop = first + timedelta(days=13)
    stop = min(stop, first + timedelta(days=41))
    holidays = frozenset(PublicHoliday.objects.filter(date__gte=first, date__lte=stop).values_list('date', flat=True))
    weeks, day = [], first
    while day <= stop:
        week = []
        for _ in range(7):
            lday, lmonth, _, _ = solar_to_lunar(day)
            week.append({
                'iso': day.isoformat(), 'day': day.day, 'month': day.month, 'weekday': day.weekday(),
                'lunar': f'{lday}/{lmonth}', 'lunar_day': lday, 'lunar_month': lmonth,
                'off': start <= day <= end, 'holiday': day in holidays,
                'return': day == return_date,
            })
            day += timedelta(days=1)
        weeks.append(week)
    return {
        'weeks': weeks,
        'dates': {'start': date_label(start), 'end': date_label(end), 'return': date_label(return_date)},
    }


# ---------------------------------------------------------------- nội dung

TEXT_LIMITS = {
    'head': 80, 'sub': 120, 'greet_staff': 120, 'greet_cust': 120,
    'note_staff': 160, 'note_cust': 160, 'hotline': 40, 'place': 120, 'occasion_date': 60,
}


def _text(value, limit):
    return re.sub(r'\s+', ' ', str(value or '')).strip()[:limit]


# Poster cao cố định → logo tối đa 120 % (FE templates/kit.js LOGO_SCALE_MAX)
LOGO_SIZE_DEFAULT, LOGO_SIZE_MIN, LOGO_SIZE_MAX = 100, 50, 120


def clean_content(raw):
    """Chỉ giữ khóa đã biết, cắt độ dài (poster vẽ bằng SVG, không chèn HTML)."""
    raw = raw if isinstance(raw, dict) else {}
    content = {key: _text(raw.get(key), limit) for key, limit in TEXT_LIMITS.items()}
    for key in ('wish_staff', 'wish_cust'):
        lines = raw.get(key) if isinstance(raw.get(key), list) else []
        content[key] = [_text(line, 80) for line in lines[:2]]
    duty = raw.get('duty') if isinstance(raw.get('duty'), list) else []
    content['duty'] = [
        {'name': _text(row.get('name'), 60), 'phone': _text(row.get('phone'), 30)}
        for row in duty[:4] if isinstance(row, dict) and (row.get('name') or row.get('phone'))
    ]
    # Cỡ logo công ty trên poster, % cỡ chuẩn (logo nằm giữa, trên tên công ty) — 2026-12-05
    try:
        logo = int(raw.get('logo_size') or LOGO_SIZE_DEFAULT)
    except (TypeError, ValueError):
        logo = LOGO_SIZE_DEFAULT
    content['logo_size'] = max(LOGO_SIZE_MIN, min(LOGO_SIZE_MAX, logo))
    return content


def default_content(key, year):
    theme = theme_of(key)
    fmt = {'year': year, 'can_chi': can_chi(year).upper()}
    return clean_content({
        'head': theme['head'],
        'sub': theme['sub'].format(**fmt) if theme['sub'] else '',
        'greet_staff': GREET_STAFF,
        'greet_cust': GREET_CUST,
        'wish_staff': theme['wish_staff'],
        'wish_cust': theme['wish_cust'],
        'note_cust': NOTE_CUST if theme['kind'] in ('holiday', 'event') else '',
    })


def default_title(key, year):
    theme = theme_of(key)
    if key == 'tet':
        return f'Thông báo nghỉ Tết Nguyên đán {can_chi(year)} {year}'
    if theme['kind'] == 'holiday':
        return f'Thông báo nghỉ {theme["name"]} {year}'
    if key == 'custom':
        return f'Thông báo {year}'
    return f'Thông báo {theme["name"]} {year}'


def prefill(key, year):
    """Dữ liệu điền sẵn khi tạo thông báo cho một dịp."""
    theme = theme_of(key)
    span = holiday_span(key, year)
    return {
        'theme': key, 'theme_name': theme['name'], 'year': year, 'title': default_title(key, year), 'layout': '',
        'start_date': span['start'], 'end_date': span['end'], 'return_date': span['return_date'],
        'content': default_content(key, year),
        'source': span['source'], 'holiday_names': span['names'], 'law': theme['law'],
        'occurrence': occurrence(key, year),
    }


def theme_catalog():
    return [
        {'key': key, 'name': t['name'], 'kind': t['kind'], 'law': t['law'], 'calendar': t['calendar']}
        for key, t in THEMES.items()
    ]


def _brief(row):
    return {
        'id': row.id, 'title': row.title, 'status': row.status, 'layout': row.layout, 'theme': row.theme,
        'start_date': row.start_date, 'end_date': row.end_date, 'updated_at': row.updated_at,
    }


def year_overview(year):
    """Lịch năm: mỗi dịp có ngày cố định + kỳ nghỉ dự kiến + thông báo đã tạo; cuối = thông báo tự thêm."""
    today = timezone.localdate()
    rows = list(Announcement.objects.filter(year=year).order_by('start_date', 'id'))
    by_theme = {}
    for row in rows:
        by_theme.setdefault(row.theme, []).append(_brief(row))
    items = []
    for key in DATED_THEMES:
        theme = THEMES[key]
        occ = occurrence(key, year)
        span = holiday_span(key, year)
        items.append({
            'theme': key, 'name': theme['name'], 'kind': theme['kind'], 'law': theme['law'],
            'date': date_label(occ), 'days_until': (occ - today).days,
            'span': {
                'start': date_label(span['start']), 'end': date_label(span['end']),
                'return': date_label(span['return_date']), 'source': span['source'],
            },
            'announcements': by_theme.get(key, []),
        })
    items.sort(key=lambda it: it['date']['iso'])
    others = [_brief(r) for r in rows if r.theme not in DATED_THEMES]
    return {'year': year, 'items': items, 'others': others, 'themes': theme_catalog()}


def clean_layout(value):
    value = (value or '').strip()
    if value and not LAYOUT_RE.match(value):
        raise AnnouncementError('Mã mẫu poster không hợp lệ.')
    return value


# ---------------------------------------------------------------- GĐ2: dùng lại nội dung, «Mẫu của công ty»

# Khóa nội dung chép từ mẫu / thông báo năm trước. Tiêu đề poster (head, sub) theo năm → lấy mặc định của năm mới.
REUSABLE_KEYS = ('greet_staff', 'greet_cust', 'wish_staff', 'wish_cust', 'note_staff', 'note_cust', 'hotline', 'duty', 'place', 'logo_size')
MAX_TEMPLATES = 50


def reuse_content(base, source):
    """Nội dung mặc định `base` + các khóa dùng lại được của `source` (bỏ ô trống)."""
    out = dict(base or {})
    source = source or {}
    for key in REUSABLE_KEYS:
        value = source.get(key)
        if value not in (None, '', []):
            out[key] = value
    return clean_content(out)


def previous_announcement(theme, year):
    """Thông báo cùng dịp năm trước (bản cập nhật gần nhất) — gợi ý «Dùng lại thông báo năm trước»."""
    return (Announcement.objects.defer('background')
            .filter(theme=theme, year=year - 1).order_by('-updated_at').first())


def copy_background(src, dst):
    """Chép ảnh nền (đọc lại nguồn vì danh sách đã defer cột ảnh)."""
    row = type(src).objects.only('background', 'background_version', 'background_dim').get(pk=src.pk)
    dst.background = row.background
    dst.background_version = row.background_version
    dst.background_dim = row.background_dim
    dst.save(update_fields=['background', 'background_version', 'background_dim'])


def save_template(ann, name, user, template=None, all_themes=False):
    from app.models import AnnouncementTemplate

    name = ' '.join((name or '').split())[:100]
    if not name:
        raise AnnouncementError('Nhập tên mẫu.')
    if template is None and AnnouncementTemplate.objects.count() >= MAX_TEMPLATES:
        raise AnnouncementError(f'Tối đa {MAX_TEMPLATES} mẫu của công ty. Xóa bớt mẫu cũ.')
    obj = template or AnnouncementTemplate(created_by=user if getattr(user, 'pk', None) else None)
    obj.name = name
    obj.theme = '' if all_themes else ann.theme
    obj.layout = ann.layout
    obj.content = {key: (ann.content or {}).get(key) for key in REUSABLE_KEYS if (ann.content or {}).get(key) not in (None, '', [])}
    obj.save()
    copy_background(ann, obj)
    return obj


# ---------------------------------------------------------------- GĐ4: dải trên trang Hôm nay, trang Đăng nhập

BANNER_DAYS_BEFORE = 10  # hiện trên trang Hôm nay từ 10 ngày trước kỳ nghỉ (hoặc ngày kỷ niệm) tới hết ngày cuối
# Chủ đề trang Đăng nhập (login_theme.BUILTIN) ↔ dịp thông báo
LOGIN_THEME_MAP = {'tet': 'tet', 'hung': 'hung', 'reunify': 'reunify', 'national': 'national_day', 'culture': 'culture_day'}


def _window(row):
    """(từ, đến) hiển thị thông báo: kỳ nghỉ, không có thì ngày của dịp."""
    first = row.start_date
    last = row.end_date or row.start_date
    if not first and row.theme in THEMES:
        first = last = occurrence(row.theme, row.year)
    if not first:
        return None, None
    return first - timedelta(days=BANNER_DAYS_BEFORE), last


def short_span(row):
    """«Nghỉ 30/04 → 02/05 · đi làm lại Thứ Hai 03/05» (hoặc một ngày / ngày kỷ niệm)."""
    if row.start_date:
        start = date_label(row.start_date)
        end = date_label(row.end_date or row.start_date)
        text = f"Nghỉ {start['dow']} {start['dm']}" if start['iso'] == end['iso'] else f"Nghỉ {start['dm']} → {end['dm']}"
        if row.return_date:
            ret = date_label(row.return_date)
            text += f" · đi làm lại {ret['dow']} {ret['dm']}"
        return text
    occ = date_label(occurrence(row.theme, row.year)) if row.theme in THEMES else None
    return f"{occ['dow']}, {occ['full']}" if occ else ''


def banner_rows(today=None):
    """Thông báo «Đã chốt» đang trong khoảng hiển thị hôm nay (mới nhất trước, tối đa 3)."""
    today = today or timezone.localdate()
    rows = (Announcement.objects.defer('background', 'image_staff', 'image_cust')
            .filter(status='ready', year__in=(today.year - 1, today.year, today.year + 1)))
    out = []
    for row in rows:
        first, last = _window(row)
        if first and first <= today <= last:
            out.append(row)
    out.sort(key=lambda r: (r.start_date or occurrence(r.theme, r.year) or today))
    return out[:3]


def banner_payload(row):
    c = row.content or {}
    duty = '; '.join(' · '.join(x for x in (d.get('name'), d.get('phone')) if x) for d in (c.get('duty') or []))
    wish = ' '.join(w for w in (c.get('wish_staff') or []) if w)
    return {
        'id': row.id, 'title': row.title, 'theme': row.theme, 'theme_name': THEMES.get(row.theme, {}).get('name', ''),
        'span': short_span(row), 'duty': duty, 'note': c.get('note_staff') or '', 'wish': wish,
        'has_poster': bool(row.image_version), 'image_version': row.image_version,
        'start_date': row.start_date, 'end_date': row.end_date,
    }


def login_overlay(login_key, event_date):
    """Lời chúc + dòng lịch nghỉ của thông báo «Đã chốt» cho chủ đề trang Đăng nhập đang chạy (None nếu không có)."""
    theme = LOGIN_THEME_MAP.get(login_key)
    if not theme or not event_date:
        return None
    try:
        row = (Announcement.objects.defer('background', 'image_staff', 'image_cust')
               .filter(theme=theme, year=event_date.year, status='ready').order_by('-updated_at').first())
    except Exception:  # bảng chưa migrate
        return None
    if row is None:
        return None
    wish = ' '.join(w for w in ((row.content or {}).get('wish_staff') or []) if w)
    return {'greeting': wish, 'notice': short_span(row)}
