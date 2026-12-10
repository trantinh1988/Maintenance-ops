"""Ảnh bảng số liệu của Báo cáo tổng hợp gửi qua bot (chủ app chốt 2026-12-10).

Khối chữ đều cột `<pre>` của Telegram chữ mảnh, không in đậm / tô màu được → gửi bảng dạng ảnh JPEG (Pillow, font
Fira Sans kèm sẵn ở `app/assets/greeting_fonts/`, cùng bộ font thiệp chúc mừng).

- Dòng = loại việc (đơn vị nhỏ dưới tên khi khác tên: phiếu / công trình / hạng mục), cột KHÔNG chồng nhau, tại
  cuối kỳ (`work_report._finish_block`): Tổng = Lên lịch + Đang làm + Đã xong + Quá hạn, rồi % Đúng hạn.
  Việc của kỳ = mới + từ trước chưa xong → dưới số Tổng ghi «gồm N từ trước» khi có.
- Mỗi dòng có thanh tỉ lệ xanh lá (đã xong) · xanh dương (đang làm) · xám (lên lịch) · đỏ (quá hạn).
- Dự án có thêm dòng «Tiến độ X% · KH Y%» dưới tên (chủ app chốt 2026-12-10) = % trung bình các dự án đang
  thực hiện (`avg_percent` / `avg_planned` của khối Dự án), cam khi chậm hơn kế hoạch > 5 điểm.
- Không chú thích / so kỳ (chủ app: chỉ cần số liệu).
"""
import io
import os

from PIL import Image, ImageDraw, ImageFont

FONT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'assets', 'greeting_fonts')
REGULAR = 'FiraSans-Regular.ttf'
BOLD = 'FiraSans-SemiBold.ttf'
SCALE = 2  # vẽ gấp đôi rồi thu nhỏ → chữ mịn
W = 1080

NAMES = {'incident': 'Sự cố', 'repair': 'Sửa chữa', 'maintenance': 'Bảo trì',
         'construction': 'Hạng mục nhỏ', 'project': 'Dự án'}
UNITS = {'incident': 'sự cố', 'repair': 'phiếu', 'maintenance': 'công trình',
         'construction': 'hạng mục', 'project': 'dự án'}

INK = (31, 41, 55)
MUTED = (107, 114, 128)
LINE = (229, 231, 235)
HEAD_BG = (243, 244, 246)
TITLE_BG = (22, 78, 160)
GREEN = (22, 163, 74)
BLUE = (37, 99, 235)
GREY = (148, 163, 184)
RED = (220, 38, 38)
ORANGE = (217, 119, 6)
TRACK = (229, 231, 235)

COLS = [('Tổng', 'total'), ('Lên lịch', 'pending'), ('Đang làm', 'doing'), ('Đã xong', 'done'),
        ('Quá hạn', 'overdue'), ('Đúng hạn', 'rate')]
BAR = (('done', GREEN), ('doing', BLUE), ('pending', GREY), ('overdue', RED))
NAME_W = 270
TITLE_H = 120
HEAD_H = 64
ROW_H = 108

_fonts = {}


def _font(name, size):
    key = (name, size)
    if key not in _fonts:
        try:
            _fonts[key] = ImageFont.truetype(os.path.join(FONT_DIR, name), size * SCALE)
        except OSError:
            _fonts[key] = ImageFont.truetype('DejaVuSans.ttf', size * SCALE)
    return _fonts[key]


def table_rows(report: dict) -> list:
    rows = []
    for kind in report.get('kinds') or []:
        block = (report.get('blocks') or {}).get(kind)
        if not block:
            continue
        s = block['summary']
        st = s.get('status') or {}
        rows.append({
            'kind': kind, 'name': NAMES.get(kind, kind), 'unit': UNITS.get(kind, ''),
            'rate': s.get('on_time_rate'), 'carried': int(st.get('carried') or 0),
            'progress': _progress_text(kind, block),
            **{k: int(st.get(k) or 0) for k in ('total', 'pending', 'doing', 'done', 'overdue')},
        })
    return rows


def _progress_text(kind, block):
    """(chữ, chậm?) tiến độ tổng của Dự án; None khi không có dự án đang thực hiện."""
    if kind != 'project' or block.get('avg_percent') is None:
        return None
    running = [r for r in block.get('rows') or [] if r.get('planned') is not None]
    pct, plan = block['avg_percent'], block.get('avg_planned')
    head = f"Tiến độ{' TB' if len(running) > 1 else ''} {pct}%"
    # Cùng luật cột Tiến độ danh sách Dự án: kế hoạch chưa đủ thì không so với kế hoạch
    if any(r.get('verdict') == 'Kế hoạch chưa đủ' for r in running):
        return f'{head} · KH chưa đủ', True
    return head + (f' · KH {plan}%' if plan is not None else ''), plan is not None and plan - pct > 5


def _rate_color(rate):
    if rate is None:
        return MUTED
    return GREEN if rate >= 80 else ORANGE if rate >= 50 else RED


def render(report: dict, title: str, subtitle: str = '') -> bytes:
    """JPEG bảng số liệu; b'' khi không có loại việc nào xem được."""
    rows = table_rows(report)
    if not rows:
        return b''
    s = SCALE
    height = TITLE_H + HEAD_H + ROW_H * len(rows) + 24
    img = Image.new('RGB', (W * s, height * s), (255, 255, 255))
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W * s, TITLE_H * s], fill=TITLE_BG)
    d.text((40 * s, 26 * s), title, font=_font(BOLD, 40), fill=(255, 255, 255))
    if subtitle:
        d.text((40 * s, 78 * s), subtitle, font=_font(REGULAR, 22), fill=(219, 234, 254))

    col_w = (W - 40 - NAME_W) / len(COLS)

    def col_right(i):
        return (NAME_W + col_w * (i + 1)) * s

    y = TITLE_H
    d.rectangle([0, y * s, W * s, (y + HEAD_H) * s], fill=HEAD_BG)
    head_font = _font(BOLD, 23)
    d.text((40 * s, (y + 19) * s), 'Loại việc', font=head_font, fill=MUTED)
    for i, (label, _key) in enumerate(COLS):
        d.text((col_right(i), (y + 19) * s), label, font=head_font, fill=MUTED, anchor='ra')
    y += HEAD_H

    num_font = _font(BOLD, 34)
    small = _font(REGULAR, 19)
    for row in rows:
        d.text((40 * s, (y + 16) * s), row['name'], font=_font(BOLD, 30), fill=INK)
        if row['progress']:
            text, behind = row['progress']
            d.text((40 * s, (y + 54) * s), text, font=_font(BOLD, 20), fill=ORANGE if behind else BLUE)
        elif row['unit'] != row['name'].lower():  # «Sự cố / sự cố» thừa
            d.text((40 * s, (y + 54) * s), row['unit'], font=_font(REGULAR, 20), fill=MUTED)
        colors = {'total': INK, 'pending': INK if row['pending'] else MUTED,
                  'doing': BLUE if row['doing'] else MUTED, 'done': GREEN if row['done'] else MUTED,
                  'overdue': RED if row['overdue'] else MUTED, 'rate': _rate_color(row['rate'])}
        for i, (_label, key) in enumerate(COLS):
            value = row[key]
            text = ('—' if value is None else f'{value}%') if key == 'rate' else str(value)
            d.text((col_right(i), (y + 12) * s), text, font=num_font, fill=colors[key], anchor='ra')
        if row['carried']:
            d.text((col_right(0), (y + 52) * s), f"gồm {row['carried']} từ trước", font=small, fill=MUTED, anchor='ra')
        # Thanh tỉ lệ đã xong / đang làm / lên lịch / quá hạn
        x0, x1 = (NAME_W + 30) * s, col_right(len(COLS) - 2)
        by0, by1 = (y + 80) * s, (y + 92) * s
        d.rectangle([x0, by0, x1, by1], fill=TRACK)
        total = sum(row[k] for k, _c in BAR)
        if total:
            x = x0
            for key, color in BAR:
                if not row[key]:
                    continue
                w = (x1 - x0) * row[key] / total
                d.rectangle([x, by0, x + w, by1], fill=color)
                x += w
        y += ROW_H
        d.line([(40 * s, y * s), ((W - 40) * s, y * s)], fill=LINE, width=2 * s)

    out = img.resize((W, height), Image.LANCZOS)
    buf = io.BytesIO()
    out.save(buf, 'JPEG', quality=90, optimize=True)
    return buf.getvalue()
