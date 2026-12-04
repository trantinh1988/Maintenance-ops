"""Dựng ảnh thiệp chúc mừng trên máy chủ (Pillow) — người dùng chốt 2026-12-04: nhẹ, đẹp.

Thiệp gửi tự động theo giờ nên không có trình duyệt để vẽ như thiệp mời / poster thông báo. Mỗi mẫu = bảng
màu + hoạ tiết vẽ bằng hình cơ bản (không ảnh nền, không tải gì ngoài mạng), chữ bằng font tiếng Việt kèm sẵn ở
`app/assets/greeting_fonts/` (Crimson Text, Fira Sans, Anton — giấy phép OFL, file OFL-*.txt cùng thư mục).

- Khổ 1080 × 1350 (dọc, hợp Telegram / Zalo), vẽ ở 2× rồi thu nhỏ (cạnh mượt), JPEG chất lượng 86 → ~100–250 KB.
- `render(data)` là hàm thuần (không đụng Django) để test / xem trước: data = {template, eyebrow, headline,
  name, big (số lớn, vd. số năm), message, footer, company, logo (bytes PNG/JPG hoặc None)}.
- `TEMPLATES[key]` = {kind, name, render}. Thêm mẫu: viết hàm vẽ nền + hoạ tiết theo khung `_Canvas`, khai báo vào
  `TEMPLATES` (kind = birthday | anniversary | welcome | commend). FE lấy danh sách qua API (không mirror).
"""
import io
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1350
SCALE = 2
QUALITY = 86
FONT_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'assets', 'greeting_fonts')

_font_cache = {}


def font(name, size):
    key = (name, size)
    if key not in _font_cache:
        path = os.path.join(FONT_DIR, name)
        try:
            _font_cache[key] = ImageFont.truetype(path, size * SCALE)
        except OSError:
            _font_cache[key] = ImageFont.truetype('DejaVuSans.ttf', size * SCALE)
    return _font_cache[key]


SERIF_BOLD = 'CrimsonText-Bold.ttf'
SERIF_ITALIC = 'CrimsonText-Italic.ttf'
SERIF_SEMI_ITALIC = 'CrimsonText-SemiBoldItalic.ttf'
SANS = 'FiraSans-Regular.ttf'
SANS_SEMI = 'FiraSans-SemiBold.ttf'
DISPLAY = 'Anton-Regular.ttf'


def _rgb(hex_color):
    h = hex_color.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def _mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


class _Canvas:
    """Ảnh 2× + các hàm vẽ theo toạ độ 1080 × 1350."""

    def __init__(self, top, bottom=None):
        self.img = Image.new('RGB', (W * SCALE, H * SCALE), _rgb(top))
        self.draw = ImageDraw.Draw(self.img, 'RGBA')
        if bottom and bottom != top:
            a, b = _rgb(top), _rgb(bottom)
            for y in range(H * SCALE):
                self.draw.line([(0, y), (W * SCALE, y)], fill=_mix(a, b, y / (H * SCALE)))

    @staticmethod
    def s(v):
        return round(v * SCALE)

    def box(self, x0, y0, x1, y1):
        return [self.s(x0), self.s(y0), self.s(x1), self.s(y1)]

    def ellipse(self, cx, cy, rx, ry, fill=None, outline=None, width=1):
        self.draw.ellipse(self.box(cx - rx, cy - ry, cx + rx, cy + ry), fill=fill, outline=outline,
                          width=self.s(width) if outline else 0)

    def circle(self, cx, cy, r, **kw):
        self.ellipse(cx, cy, r, r, **kw)

    def rect(self, x0, y0, x1, y1, fill=None, outline=None, width=1, radius=0):
        self.draw.rounded_rectangle(self.box(x0, y0, x1, y1), radius=self.s(radius), fill=fill, outline=outline,
                                    width=self.s(width) if outline else 0)

    def poly(self, pts, fill=None, outline=None, width=1):
        pts = [(self.s(x), self.s(y)) for x, y in pts]
        self.draw.polygon(pts, fill=fill, outline=outline, width=self.s(width) if outline else 0)

    def line(self, pts, fill, width=2):
        self.draw.line([(self.s(x), self.s(y)) for x, y in pts], fill=fill, width=self.s(width), joint='curve')

    def arc(self, cx, cy, r, start, end, fill, width=2):
        self.draw.arc(self.box(cx - r, cy - r, cx + r, cy + r), start, end, fill=fill, width=self.s(width))

    def star(self, cx, cy, r, fill, points=5, inner=0.45, rot=-90):
        pts = []
        for i in range(points * 2):
            rr = r if i % 2 == 0 else r * inner
            a = math.radians(rot + i * 180 / points)
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        self.poly(pts, fill=fill)

    def glow(self, cx, cy, r, color, alpha=90):
        layer = Image.new('RGBA', self.img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        rgb = _rgb(color)
        d.ellipse(self.box(cx - r, cy - r, cx + r, cy + r), fill=rgb + (alpha,))
        layer = layer.filter(ImageFilter.GaussianBlur(self.s(r * 0.45)))
        self.img.paste(layer, (0, 0), layer)
        self.draw = ImageDraw.Draw(self.img, 'RGBA')

    # ------------------------------------------------------------ chữ
    def text_width(self, text, fnt):
        return fnt.getlength(text) / SCALE

    def wrap(self, text, fnt, max_w):
        lines = []
        for para in (text or '').split('\n'):
            words = para.split()
            if not words:
                lines.append('')
                continue
            cur = words[0]
            for w in words[1:]:
                trial = f'{cur} {w}'
                if self.text_width(trial, fnt) <= max_w:
                    cur = trial
                else:
                    lines.append(cur)
                    cur = w
            lines.append(cur)
        return lines

    def balanced(self, text, fnt, max_w):
        """Xuống dòng cân (dòng cuối không còn trơ một chữ): giữ số dòng của cách ngắt tham lam,
        thu hẹp bề rộng tới khi số dòng tăng."""
        lines = self.wrap(text, fnt, max_w)
        if len(lines) < 2 or '\n' in (text or ''):
            return lines
        lo, hi = max_w * 0.5, max_w
        for _ in range(12):
            mid = (lo + hi) / 2
            if len(self.wrap(text, fnt, mid)) > len(lines):
                lo = mid
            else:
                hi = mid
        return self.wrap(text, fnt, hi)

    @staticmethod
    def line_height(fnt):
        ascent, descent = fnt.getmetrics()
        return (ascent + descent) / SCALE

    def block_height(self, text, fnt, max_w=900, spacing=1.0):
        return len(self.balanced(text, fnt, max_w)) * self.line_height(fnt) * spacing

    def text_center(self, y, text, fnt, fill, max_w=900, spacing=1.0, shadow=None):
        """Chữ canh giữa, xuống dòng cân; y = mép trên dòng đầu (theo ascender); trả y dưới cùng."""
        lh = self.line_height(fnt) * spacing
        for ln in self.balanced(text, fnt, max_w):
            if shadow:
                self.draw.text((self.s(W / 2 + 2), self.s(y + 3)), ln, font=fnt, fill=shadow, anchor='ma')
            self.draw.text((self.s(W / 2), self.s(y)), ln, font=fnt, fill=fill, anchor='ma')
            y += lh
        return y

    def fit_font(self, text, name, size, max_w, min_size=28):
        """Cỡ chữ lớn nhất ≤ size để `text` nằm gọn một dòng trong max_w (tên dài)."""
        while size > min_size and self.text_width(text, font(name, size)) > max_w:
            size -= 2
        return font(name, size)

    def finish(self):
        out = self.img.resize((W, H), Image.LANCZOS)
        buf = io.BytesIO()
        out.save(buf, format='JPEG', quality=QUALITY, optimize=True, progressive=True)
        return buf.getvalue()


# ---------------------------------------------------------------- khối nội dung chung

def _brand(c, data, color, y=70):
    """Logo + tên công ty trên cùng (tùy cài đặt). Trả y bắt đầu nội dung."""
    logo = data.get('logo')
    company = (data.get('company') or '').strip()
    if logo:
        try:
            im = Image.open(io.BytesIO(logo)).convert('RGBA')
            h = 92
            w = min(int(im.width * h / max(im.height, 1)), 300)
            im = im.resize((c.s(w), c.s(h)), Image.LANCZOS)
            c.img.paste(im, (c.s((W - w) / 2), c.s(y)), im)
            c.draw = ImageDraw.Draw(c.img, 'RGBA')
            y += h + 18
        except Exception:
            pass
    if company:
        y = c.text_center(y, company.upper(), font(SANS_SEMI, 24), color, max_w=860, spacing=1.3)
        y += 6
    return y


def _content(c, data, theme, top=300, bottom=1180, footer_y=H - 104):
    """Dòng nhỏ · (số lớn) · tiêu đề · gạch · tên · lời chúc, canh giữa theo chiều dọc trong [top, bottom];
    chân thiệp (ngày) cố định ở đáy."""
    items = []  # (loại, chữ, font, màu, spacing, max_w, khoảng sau, bóng)
    if data.get('eyebrow'):
        items.append(('t', data['eyebrow'].upper(), font(SANS_SEMI, 30), theme['accent'], 1.0, 900, 14, None))
    if data.get('big'):
        items.append(('t', str(data['big']), font(DISPLAY, 200), theme['accent'], 0.92, 960, 6, theme.get('shadow')))
    if data.get('headline'):
        items.append(('t', data['headline'], font(SERIF_BOLD, 88), theme['title'], 0.98, 920, 26, theme.get('shadow')))
    items.append(('rule', None, None, theme['accent'], 0, 0, 34, None))
    name = (data.get('name') or '').strip()
    if name:
        items.append(('t', name, c.fit_font(name, SERIF_SEMI_ITALIC, 92, 940), theme['name'], 1.0, 940, 26,
                      theme.get('shadow')))
    def height(it):
        kind, text, fnt, _, spacing, max_w, gap, _ = it
        return (4 if kind == 'rule' else c.block_height(text, fnt, max_w, spacing)) + gap

    if data.get('message'):
        base = sum(height(it) for it in items)
        size = 46
        while True:  # lời chúc dài → chữ nhỏ dần cho vừa khung (≥ 30)
            msg = ('t', data['message'], font(SERIF_ITALIC, size), theme['text'], 1.12, 860, 0, None)
            if size <= 30 or base + height(msg) <= bottom - top:
                break
            size -= 4
        items.append(msg)
    total = sum(height(it) for it in items)
    y = top + max(0, (bottom - top - total) / 2)
    for it in items:
        kind, text, fnt, color, spacing, max_w, gap, shadow = it
        if kind == 'rule':
            c.line([(W / 2 - 80, y), (W / 2 + 80, y)], fill=color, width=4)
            y += 4 + gap
        else:
            y = c.text_center(y, text, fnt, color, max_w=max_w, spacing=spacing, shadow=shadow) + gap
    if data.get('footer'):
        c.text_center(footer_y, data['footer'], font(SANS, 28), theme.get('footer', theme['muted']))
    return y


# ---------------------------------------------------------------- mẫu

def _confetti(c, rng, colors, count=70, area=(0, 0, W, H), avoid=None):
    x0, y0, x1, y1 = area
    for _ in range(count):
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        if avoid and avoid[0] < x < avoid[2] and avoid[1] < y < avoid[3]:
            continue
        col = _rgb(rng.choice(colors)) + (rng.randint(150, 230),)
        kind = rng.random()
        if kind < 0.45:
            c.circle(x, y, rng.uniform(5, 11), fill=col)
        elif kind < 0.8:
            a = math.radians(rng.uniform(0, 180))
            dx, dy = 13 * math.cos(a), 13 * math.sin(a)
            c.line([(x - dx, y - dy), (x + dx, y + dy)], fill=col, width=6)
        else:
            c.star(x, y, rng.uniform(9, 15), col)


def _balloon(c, cx, cy, r, color, string='#8a8a8a'):
    col = _rgb(color)
    c.ellipse(cx, cy, r * 0.82, r, fill=col)
    c.ellipse(cx - r * 0.3, cy - r * 0.4, r * 0.16, r * 0.26, fill=(255, 255, 255, 90))
    c.poly([(cx - 9, cy + r + 10), (cx + 9, cy + r + 10), (cx, cy + r - 2)], fill=col)
    pts = [(cx + 8 * math.sin(t / 8), cy + r + 10 + t) for t in range(0, 170, 6)]
    c.line(pts, fill=_rgb(string) + (180,), width=2)


def _cake(c, cx, base, scale=1.0, colors=('#f6c1cf', '#fff3e6', '#e26d8e')):
    s = scale
    c.rect(cx - 150 * s, base - 120 * s, cx + 150 * s, base, fill=_rgb(colors[0]), radius=18 * s)
    c.rect(cx - 110 * s, base - 210 * s, cx + 110 * s, base - 120 * s, fill=_rgb(colors[1]), radius=16 * s)
    for i in range(7):
        x = cx - 150 * s + 21 * s + i * 43 * s
        c.ellipse(x, base - 120 * s, 22 * s, 14 * s, fill=_rgb(colors[1]))
    for i in range(3):
        x = cx - 60 * s + i * 60 * s
        c.rect(x - 8 * s, base - 270 * s, x + 8 * s, base - 210 * s, fill=_rgb(colors[2]), radius=4 * s)
        c.glow(x, base - 292 * s, 26 * s, '#ffd27a', alpha=120)
        c.ellipse(x, base - 290 * s, 10 * s, 18 * s, fill=_rgb('#ffb84d'))


def _laurel(c, cx, cy, r, color, side):
    col = _rgb(color)
    for i in range(9):
        a = math.radians(110 + i * 16) if side < 0 else math.radians(70 - i * 16)
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        rot = a + (math.pi / 2 if side < 0 else -math.pi / 2)
        dx, dy = 26 * math.cos(rot), 26 * math.sin(rot)
        c.poly([(x, y), (x + dx * 0.5 - dy * 0.35, y + dy * 0.5 + dx * 0.35), (x + dx, y + dy),
                (x + dx * 0.5 + dy * 0.35, y + dy * 0.5 - dx * 0.35)], fill=col)
    c.arc(cx, cy, r, 110 if side < 0 else -58, 238 if side < 0 else 70, fill=col, width=4)


def _frame(c, color, inset=36, width=3, double=True):
    col = _rgb(color)
    c.rect(inset, inset, W - inset, H - inset, outline=col, width=width, radius=10)
    if double:
        c.rect(inset + 14, inset + 14, W - inset - 14, H - inset - 14, outline=col + (120,), width=1, radius=6)


def _bday_confetti(data):
    th = {'title': (122, 38, 66), 'accent': (226, 109, 142), 'name': (60, 40, 60), 'text': (92, 74, 84),
          'muted': (150, 130, 140)}
    c = _Canvas('#fff6ef', '#ffe6ea')
    rng = random.Random(7)
    _confetti(c, rng, ['#e26d8e', '#f6b73c', '#5bc0be', '#8e7dd9', '#ff8a5b'], 110, avoid=(120, 300, 960, 1150))
    top = _brand(c, data, th['muted'])
    _cake(c, W / 2, 1210, 0.62)
    _content(c, data, th, top=top + 30, bottom=990)
    return c.finish()


def _bday_balloons(data):
    th = {'title': (255, 255, 255), 'accent': (255, 214, 102), 'name': (255, 255, 255), 'text': (230, 242, 255),
          'muted': (200, 224, 250), 'shadow': (20, 60, 110, 90)}
    c = _Canvas('#4f8fe0', '#7ec3f0')
    for (x, y, r, col) in [(140, 260, 95, '#ff7a8a'), (250, 170, 80, '#ffd166'), (930, 230, 100, '#7ae1b2'),
                           (830, 140, 72, '#b69cff'), (95, 1120, 70, '#ffd166'), (990, 1060, 82, '#ff7a8a')]:
        _balloon(c, x, y, r, col, string='#ffffff')
    _confetti(c, random.Random(3), ['#ffffff', '#ffd166'], 40, avoid=(120, 300, 960, 1200))
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=1180)
    return c.finish()


def _bday_night(data):
    th = {'title': (247, 223, 160), 'accent': (232, 190, 96), 'name': (255, 255, 255), 'text': (214, 220, 240),
          'muted': (150, 160, 200)}
    c = _Canvas('#141b3d', '#2b1f4f')
    rng = random.Random(11)
    for _ in range(90):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        c.circle(x, y, rng.uniform(1.2, 3.2), fill=(255, 255, 255, rng.randint(90, 220)))
    for (x, y, r) in [(150, 180, 20), (930, 260, 16), (880, 1120, 22), (180, 1060, 14)]:
        c.glow(x, y, r * 3, '#f5d27a', alpha=70)
        c.star(x, y, r, _rgb('#f5d27a'))
    _frame(c, '#e8be60')
    top = _brand(c, data, th['muted'], y=90)
    _content(c, data, th, top=top + 30, bottom=1170)
    return c.finish()


def _anniv_gold(data):
    th = {'title': (245, 226, 178), 'accent': (222, 184, 96), 'name': (255, 255, 255), 'text': (214, 226, 218),
          'muted': (160, 186, 170)}
    c = _Canvas('#0f3b33', '#0a2a25')
    c.glow(W / 2, 600, 380, '#d9b45a', alpha=36)
    _frame(c, '#d9b45a')
    _laurel(c, W / 2, 1150, 72, '#d9b45a', -1)
    _laurel(c, W / 2, 1150, 72, '#d9b45a', 1)
    c.star(W / 2, 1150, 26, _rgb('#d9b45a'))
    top = _brand(c, data, th['muted'], y=90)
    _content(c, data, th, top=top + 20, bottom=1060)
    return c.finish()


def _anniv_ribbon(data):
    th = {'title': (110, 36, 48), 'accent': (190, 60, 72), 'name': (60, 40, 44), 'text': (96, 80, 84),
          'muted': (150, 128, 132)}
    c = _Canvas('#fbf5ec', '#f4e7d6')
    for i, col in enumerate(['#be3c48', '#d9b45a']):
        off = i * 26
        c.poly([(0, 150 + off), (W, 40 + off), (W, 72 + off), (0, 182 + off)], fill=_rgb(col) + (210,))
        c.poly([(0, 1180 - off), (W, 1290 - off), (W, 1322 - off), (0, 1212 - off)], fill=_rgb(col) + (210,))
    top = _brand(c, data, th['muted'], y=200)
    _content(c, data, th, top=top + 20, bottom=1100, footer_y=1110)
    return c.finish()


def _anniv_stars(data):
    th = {'title': (255, 255, 255), 'accent': (255, 204, 92), 'name': (255, 255, 255), 'text': (226, 230, 246),
          'muted': (170, 178, 214), 'shadow': (10, 10, 40, 110)}
    c = _Canvas('#3a2a8a', '#1d1b52')
    rng = random.Random(5)
    for _ in range(26):
        x, y = rng.uniform(40, W - 40), rng.uniform(40, H - 40)
        if 140 < x < 940 and 260 < y < 1180:
            continue
        c.star(x, y, rng.uniform(8, 20), _rgb('#ffcc5c') + (rng.randint(160, 240),))
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=1180)
    return c.finish()


def _welcome_sunrise(data):
    th = {'title': (120, 50, 30), 'accent': (232, 120, 60), 'name': (70, 40, 30), 'text': (110, 80, 66),
          'muted': (160, 128, 110)}
    c = _Canvas('#fff1df', '#ffd6b8')
    c.glow(W / 2, 1260, 360, '#ffb067', alpha=160)
    c.circle(W / 2, 1290, 190, fill=_rgb('#ffa25a'))
    for i in range(13):
        a = math.radians(180 + i * 15)
        c.line([(W / 2 + 230 * math.cos(a), 1290 + 230 * math.sin(a)),
                (W / 2 + 330 * math.cos(a), 1290 + 330 * math.sin(a))], fill=_rgb('#ff9a4d') + (160,), width=8)
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=940)
    return c.finish()


def _welcome_leaf(data):
    th = {'title': (26, 92, 70), 'accent': (54, 160, 120), 'name': (30, 60, 50), 'text': (70, 96, 86),
          'muted': (120, 150, 138)}
    c = _Canvas('#f1faf4', '#dff2e7')
    rng = random.Random(9)
    for (cx, cy, base) in [(0, 0, 0), (W, 0, 90), (0, H, 270), (W, H, 180)]:
        for i in range(7):
            a = math.radians(base + rng.uniform(5, 85))
            d = rng.uniform(60, 220)
            x, y = cx + d * math.cos(a), cy + d * math.sin(a)
            rot = a + rng.uniform(-0.6, 0.6)
            dx, dy = 70 * math.cos(rot), 70 * math.sin(rot)
            col = _rgb(rng.choice(['#3aa27a', '#6cc59a', '#1f7a5c'])) + (200,)
            c.poly([(x, y), (x + dx * 0.5 - dy * 0.3, y + dy * 0.5 + dx * 0.3), (x + dx, y + dy),
                    (x + dx * 0.5 + dy * 0.3, y + dy * 0.5 - dx * 0.3)], fill=col)
    top = _brand(c, data, th['muted'], y=100)
    _content(c, data, th, top=top + 30, bottom=1170)
    return c.finish()


def _welcome_teal(data):
    th = {'title': (255, 255, 255), 'accent': (255, 214, 120), 'name': (255, 255, 255), 'text': (220, 244, 242),
          'muted': (170, 220, 214), 'shadow': (0, 50, 50, 90)}
    c = _Canvas('#127c7a', '#0b4f5c')
    for i in range(6):
        c.arc(W / 2, -260, 520 + i * 70, 30, 150, fill=(255, 255, 255, 26 + i * 6), width=10)
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=1190)
    return c.finish()


def _medal(c, cx, cy, r, gold='#e0b049', ribbon=('#c0392b', '#1f4e8c')):
    c.poly([(cx - r * 0.65, cy - r * 2.1), (cx - r * 0.05, cy - r * 2.1), (cx + r * 0.25, cy - r * 0.7),
            (cx - r * 0.35, cy - r * 0.7)], fill=_rgb(ribbon[0]))
    c.poly([(cx + r * 0.65, cy - r * 2.1), (cx + r * 0.05, cy - r * 2.1), (cx - r * 0.25, cy - r * 0.7),
            (cx + r * 0.35, cy - r * 0.7)], fill=_rgb(ribbon[1]))
    c.glow(cx, cy, r * 1.3, gold, alpha=80)
    c.circle(cx, cy, r, fill=_rgb(gold))
    c.circle(cx, cy, r * 0.8, outline=_rgb('#fff1c2'), width=4)
    c.star(cx, cy, r * 0.55, _rgb('#fff6d8'))


def _commend_medal(data):
    th = {'title': (250, 232, 184), 'accent': (224, 176, 73), 'name': (255, 255, 255), 'text': (214, 222, 238),
          'muted': (150, 164, 196)}
    c = _Canvas('#16264f', '#0c1630')
    _frame(c, '#e0b049')
    _medal(c, W / 2, 1150, 70)
    top = _brand(c, data, th['muted'], y=90)
    _content(c, data, th, top=top + 30, bottom=980)
    return c.finish()


def _commend_rays(data):
    th = {'title': (150, 36, 30), 'accent': (214, 120, 20), 'name': (70, 30, 26), 'text': (110, 76, 60),
          'muted': (160, 124, 104)}
    c = _Canvas('#fff8e6', '#ffe9b8')
    for i in range(24):
        a0 = math.radians(i * 15)
        a1 = math.radians(i * 15 + 7)
        r = 1500
        c.poly([(W / 2, H / 2), (W / 2 + r * math.cos(a0), H / 2 + r * math.sin(a0)),
                (W / 2 + r * math.cos(a1), H / 2 + r * math.sin(a1))], fill=_rgb('#ffd36a') + (60,))
    c.rect(90, 230, W - 90, 1190, fill=(255, 252, 244, 228), radius=30)
    _confetti(c, random.Random(13), ['#d64541', '#f1a208', '#2e86ab'], 50, area=(0, 0, W, 220))
    _confetti(c, random.Random(17), ['#d64541', '#f1a208', '#2e86ab'], 40, area=(0, 1200, W, H), avoid=(300, 1220, 780, 1290))
    top = _brand(c, data, th['muted'], y=270 if not data.get('logo') else 266)
    _content(c, data, th, top=top + 10, bottom=1150)
    return c.finish()


def _commend_trophy(data):
    th = {'title': (255, 255, 255), 'accent': (255, 196, 70), 'name': (255, 255, 255), 'text': (255, 228, 222),
          'muted': (240, 188, 176), 'shadow': (80, 10, 10, 100)}
    c = _Canvas('#b3262e', '#7a1520')
    cx, base = W / 2, 1230
    gold = _rgb('#f2c14e')
    c.rect(cx - 90, base - 40, cx + 90, base, fill=gold, radius=8)
    c.rect(cx - 22, base - 110, cx + 22, base - 40, fill=gold)
    c.poly([(cx - 110, base - 260), (cx + 110, base - 260), (cx + 70, base - 140), (cx - 70, base - 140)], fill=gold)
    c.ellipse(cx, base - 140, 70, 30, fill=gold)
    c.arc(cx - 120, base - 215, 40, 90, 270, fill=gold, width=12)
    c.arc(cx + 120, base - 215, 40, -90, 90, fill=gold, width=12)
    _confetti(c, random.Random(21), ['#f2c14e', '#ffffff'], 60, avoid=(110, 260, 970, 1250))
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=940)
    return c.finish()


# ---------------------------------------------------------------- mẫu bổ sung (2026-12-04, đợt 2)

def _gift(c, cx, base, w, h, box, ribbon):
    c.rect(cx - w / 2, base - h, cx + w / 2, base, fill=_rgb(box), radius=8)
    c.rect(cx - w / 2 - 8, base - h - 34, cx + w / 2 + 8, base - h + 4, fill=_rgb(box), radius=8)
    c.rect(cx - 12, base - h - 34, cx + 12, base, fill=_rgb(ribbon))
    c.ellipse(cx - 30, base - h - 50, 30, 18, outline=_rgb(ribbon), width=9)
    c.ellipse(cx + 30, base - h - 50, 30, 18, outline=_rgb(ribbon), width=9)


def _bday_stripes(data):
    th = {'title': (96, 52, 120), 'accent': (214, 96, 150), 'name': (60, 44, 76), 'text': (96, 82, 106),
          'muted': (150, 132, 160)}
    c = _Canvas('#fdf3f8')
    colors = ['#ffd6e5', '#d8ecff', '#fff1c7', '#dcf5e7', '#eadcff']
    for i in range(-12, 26):
        x = i * 90
        c.poly([(x, 0), (x + 45, 0), (x + 45 - H * 0.6, H), (x - H * 0.6, H)], fill=_rgb(colors[i % len(colors)]))
    c.rect(80, 80, W - 80, H - 80, fill=(255, 255, 255, 238), radius=36)
    _confetti(c, random.Random(31), ['#d6609a', '#f6b73c', '#5bc0be', '#8e7dd9'], 30, area=(110, 1100, W - 110, 1250),
              avoid=(380, 1170, 700, 1220))
    top = _brand(c, data, th['muted'], y=120)
    _content(c, data, th, top=top + 30, bottom=1150, footer_y=H - 150)
    return c.finish()


def _bday_gifts(data):
    th = {'title': (255, 255, 255), 'accent': (255, 226, 140), 'name': (255, 255, 255), 'text': (255, 236, 228),
          'muted': (255, 210, 196), 'shadow': (110, 30, 20, 90)}
    c = _Canvas('#ff7b5c', '#e2475e')
    _confetti(c, random.Random(41), ['#ffe28c', '#ffffff', '#ffb3c1'], 60, area=(0, 0, W, 300), avoid=(200, 30, 880, 300))
    for (cx, w, h, box, rib) in [(250, 170, 130, '#ffe28c', '#e2475e'), (430, 130, 190, '#ffffff', '#ff7b5c'),
                                 (650, 150, 110, '#8fd3c7', '#ffffff'), (830, 180, 160, '#ffc2d1', '#e2475e')]:
        _gift(c, cx, 1300, w, h, box, rib)
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=930, footer_y=970)
    return c.finish()


def _bday_cupcake(data):
    th = {'title': (34, 110, 104), 'accent': (236, 106, 134), 'name': (40, 70, 70), 'text': (84, 104, 104),
          'muted': (130, 156, 152)}
    c = _Canvas('#e9faf6', '#d3f1ea')
    rng = random.Random(51)
    for _ in range(80):
        x, y = rng.uniform(0, W), rng.uniform(0, H)
        if 120 < x < 960 and 240 < y < 1240:
            continue
        a = rng.uniform(0, math.pi)
        col = _rgb(rng.choice(['#ec6a86', '#f6c445', '#6aa9ec', '#9b7ae0'])) + (220,)
        c.line([(x - 9 * math.cos(a), y - 9 * math.sin(a)), (x + 9 * math.cos(a), y + 9 * math.sin(a))], fill=col, width=5)
    cx, base = W / 2, 1290
    c.poly([(cx - 95, base - 120), (cx + 95, base - 120), (cx + 70, base), (cx - 70, base)], fill=_rgb('#ec6a86'))
    for i in range(6):
        x = cx - 75 + i * 30
        c.line([(x, base - 116), (x + 4, base - 4)], fill=(255, 255, 255, 90), width=3)
    for (dy, r) in [(0, 110), (-60, 86), (-112, 58)]:
        c.ellipse(cx, base - 140 + dy, r, 44, fill=_rgb('#fff6f0'))
    c.circle(cx, base - 290, 22, fill=_rgb('#d63a5a'))
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=990)
    return c.finish()


def _corner(c, x, y, sx, sy, color):
    col = _rgb(color)
    c.line([(x, y + sy * 120), (x, y), (x + sx * 120, y)], fill=col, width=4)
    c.line([(x + sx * 18, y + sy * 80), (x + sx * 18, y + sy * 18), (x + sx * 80, y + sy * 18)], fill=col + (150,), width=2)
    c.star(x + sx * 40, y + sy * 40, 12, col, points=4, inner=0.3)


def _anniv_navy(data):
    th = {'title': (240, 222, 176), 'accent': (214, 178, 96), 'name': (255, 255, 255), 'text': (210, 220, 236),
          'muted': (150, 166, 196), 'shadow': (0, 0, 20, 120)}
    c = _Canvas('#13284f', '#0a1730')
    c.glow(W / 2, 520, 420, '#3a5fa8', alpha=70)
    for (x, y, sx, sy) in [(60, 60, 1, 1), (W - 60, 60, -1, 1), (60, H - 60, 1, -1), (W - 60, H - 60, -1, -1)]:
        _corner(c, x, y, sx, sy, '#d6b260')
    top = _brand(c, data, th['muted'], y=110)
    _content(c, data, th, top=top + 30, bottom=1170, footer_y=H - 130)
    return c.finish()


def _anniv_mountain(data):
    th = {'title': (40, 62, 92), 'accent': (230, 126, 60), 'name': (30, 44, 66), 'text': (72, 88, 110),
          'muted': (120, 136, 156)}
    c = _Canvas('#fef4e4', '#dcebf6')
    th['footer'] = (230, 238, 248)
    c.glow(860, 1040, 120, '#ffc07a', alpha=150)
    c.circle(860, 1040, 52, fill=_rgb('#ffb066'))
    c.poly([(0, 1150), (240, 1030), (420, 1110), (640, 1000), (860, 1100), (W, 1050), (W, H), (0, H)], fill=_rgb('#9cb8d6'))
    c.poly([(0, 1210), (300, 1120), (520, 1190), (760, 1110), (W, 1180), (W, H), (0, H)], fill=_rgb('#5f86b1'))
    c.poly([(0, 1280), (360, 1220), (700, 1270), (W, 1230), (W, H), (0, H)], fill=_rgb('#2f5583'))
    c.poly([(640, 1000), (640, 950), (690, 963), (640, 976)], fill=_rgb('#e67e3c'))
    c.line([(640, 1000), (640, 945)], fill=_rgb('#2f3b4c'), width=4)
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 20, bottom=980, footer_y=H - 56)
    return c.finish()


def _rosette(c, cx, cy, r, petals, center, ribbon):
    c.poly([(cx - r * 0.55, cy + r * 0.5), (cx - r * 0.1, cy + r * 0.5), (cx - r * 0.25, cy + r * 1.9),
            (cx - r * 0.45, cy + r * 1.65), (cx - r * 0.7, cy + r * 1.85)], fill=_rgb(ribbon[0]))
    c.poly([(cx + r * 0.55, cy + r * 0.5), (cx + r * 0.1, cy + r * 0.5), (cx + r * 0.25, cy + r * 1.9),
            (cx + r * 0.45, cy + r * 1.65), (cx + r * 0.7, cy + r * 1.85)], fill=_rgb(ribbon[1]))
    c.star(cx, cy, r, _rgb(petals), points=16, inner=0.82)
    c.circle(cx, cy, r * 0.74, fill=_rgb(center))
    c.circle(cx, cy, r * 0.62, outline=(255, 255, 255, 170), width=3)
    c.star(cx, cy, r * 0.36, (255, 255, 255, 235))


def _anniv_rosette(data):
    th = {'title': (60, 46, 30), 'accent': (176, 120, 40), 'name': (44, 34, 24), 'text': (96, 82, 66),
          'muted': (150, 132, 110)}
    c = _Canvas('#faf3e3', '#f1e4c8')
    _frame(c, '#c9a25a', inset=44)
    _rosette(c, W / 2, 1070, 74, '#c9a25a', '#8a1f2d', ('#8a1f2d', '#1f4e8c'))
    top = _brand(c, data, th['muted'], y=100)
    _content(c, data, th, top=top + 20, bottom=970, footer_y=H - 100)
    return c.finish()


def _paper_plane(c, cx, cy, s, color):
    c.poly([(cx - 120 * s, cy + 10 * s), (cx + 120 * s, cy - 70 * s), (cx - 20 * s, cy + 40 * s)], fill=_rgb(color))
    c.poly([(cx - 20 * s, cy + 40 * s), (cx + 120 * s, cy - 70 * s), (cx + 10 * s, cy + 90 * s)],
           fill=_mix(_rgb(color), (0, 0, 0), 0.18))
    c.poly([(cx - 20 * s, cy + 40 * s), (cx + 10 * s, cy + 90 * s), (cx - 10 * s, cy + 50 * s)],
           fill=_mix(_rgb(color), (0, 0, 0), 0.35))


def _welcome_plane(data):
    th = {'title': (28, 70, 130), 'accent': (240, 130, 70), 'name': (24, 44, 80), 'text': (70, 92, 124),
          'muted': (120, 142, 172)}
    c = _Canvas('#eaf4ff', '#fdf6ec')
    for (x, y, r) in [(90, 250, 50), (160, 235, 70), (235, 252, 46), (860, 1240, 50), (930, 1225, 70), (1000, 1242, 48)]:
        c.circle(x, y, r, fill=(255, 255, 255, 230))
    pts = [(40 + t, 1290 - t * 0.12 - 40 * math.sin(t / 90)) for t in range(0, 640, 20)]
    for i in range(0, len(pts) - 1, 2):
        c.line([pts[i], pts[i + 1]], fill=_rgb('#7fa6d8') + (200,), width=5)
    _paper_plane(c, 760, 1180, 0.7, '#f0824a')
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=1080, footer_y=1110)
    return c.finish()


def _welcome_geo(data):
    th = {'title': (40, 40, 70), 'accent': (90, 90, 220), 'name': (30, 30, 50), 'text': (84, 84, 110),
          'muted': (140, 140, 166)}
    c = _Canvas('#ffffff', '#f4f4fb')
    c.circle(80, 140, 180, fill=_rgb('#ffcf5c'))
    c.poly([(W - 300, 0), (W, 0), (W, 300)], fill=_rgb('#5a5adc'))
    c.rect(W - 170, 330, W - 70, 430, fill=_rgb('#ff6b6b'), radius=14)
    c.poly([(0, H - 280), (220, H), (0, H)], fill=_rgb('#2ec4b6'))
    c.circle(W - 140, H - 140, 120, outline=_rgb('#5a5adc'), width=14)
    c.circle(220, H - 230, 26, fill=_rgb('#ff6b6b'))
    for i in range(5):
        for j in range(4):
            c.circle(W - 330 + i * 26, H - 330 + j * 26, 4, fill=_rgb('#5a5adc') + (140,))
    top = _brand(c, data, th['muted'], y=110)
    _content(c, data, th, top=top + 30, bottom=1110)
    return c.finish()


def _welcome_city(data):
    th = {'title': (255, 255, 255), 'accent': (255, 196, 112), 'name': (255, 255, 255), 'text': (230, 222, 246),
          'muted': (186, 176, 220), 'shadow': (20, 10, 50, 110)}
    c = _Canvas('#4b3a8f', '#f08a6c')
    rng = random.Random(61)
    for _ in range(50):
        c.circle(rng.uniform(0, W), rng.uniform(0, 500), rng.uniform(1.2, 2.6), fill=(255, 255, 255, rng.randint(80, 200)))
    x = 0
    while x < W:
        w = rng.uniform(60, 130)
        h = rng.uniform(140, 330)
        c.rect(x, H - h, x + w - 6, H, fill=_rgb('#2a1f54') + (235,))
        for wy in range(int(H - h + 20), H - 20, 34):
            for wx in range(int(x + 12), int(x + w - 20), 24):
                if rng.random() < 0.45:
                    c.rect(wx, wy, wx + 10, wy + 14, fill=_rgb('#ffd27a') + (rng.randint(120, 230),))
        x += w
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=990, footer_y=H - 400)
    return c.finish()


def _commend_starburst(data):
    th = {'title': (255, 255, 255), 'accent': (255, 214, 90), 'name': (255, 255, 255), 'text': (236, 226, 250),
          'muted': (196, 178, 230), 'shadow': (30, 0, 60, 120)}
    c = _Canvas('#5b2a9c', '#2c1460')
    c.star(W / 2, 640, 640, _rgb('#7a3fc2') + (120,), points=24, inner=0.7)
    c.star(W / 2, 640, 470, _rgb('#8e4fd6') + (100,), points=18, inner=0.72)
    c.glow(W / 2, 640, 300, '#ffd65a', alpha=50)
    rng = random.Random(71)
    for _ in range(18):
        x, y = rng.uniform(40, W - 40), rng.uniform(40, H - 40)
        if 120 < x < 960 and 230 < y < 1200:
            continue
        c.star(x, y, rng.uniform(8, 18), _rgb('#ffd65a') + (rng.randint(170, 240),))
    top = _brand(c, data, th['muted'])
    _content(c, data, th, top=top + 30, bottom=1180)
    return c.finish()


def _commend_rosette(data):
    th = {'title': (20, 66, 120), 'accent': (200, 60, 60), 'name': (24, 40, 70), 'text': (74, 90, 116),
          'muted': (128, 144, 170)}
    c = _Canvas('#f4f8fd', '#e3ecf8')
    c.poly([(0, 0), (W, 0), (W, 190), (0, 260)], fill=_rgb('#1f4e8c'))
    c.poly([(0, 260), (W, 190), (W, 214), (0, 284)], fill=_rgb('#c83c3c'))
    _rosette(c, W / 2, 1080, 92, '#e0b049', '#c83c3c', ('#c83c3c', '#1f4e8c'))
    top = _brand(c, data, (220, 232, 250), y=60)
    _content(c, data, th, top=max(top + 20, 320), bottom=960, footer_y=H - 66)
    return c.finish()


def _commend_certificate(data):
    th = {'title': (110, 34, 30), 'accent': (168, 124, 46), 'name': (40, 30, 24), 'text': (90, 76, 64),
          'muted': (140, 124, 104)}
    c = _Canvas('#fffaf0', '#f7eedb')
    col = _rgb('#a87c2e')
    c.rect(40, 40, W - 40, H - 40, outline=col, width=10, radius=4)
    c.rect(64, 64, W - 64, H - 64, outline=col + (170,), width=2, radius=2)
    for (x, y) in [(64, 64), (W - 64, 64), (64, H - 64), (W - 64, H - 64)]:
        c.circle(x, y, 26, fill=_rgb('#fffaf0'), outline=col, width=3)
        c.star(x, y, 15, col, points=4, inner=0.35)
    cx, cy = W - 210, 1120
    c.poly([(cx - 46, cy + 30), (cx - 10, cy + 30), (cx - 30, cy + 140), (cx - 46, cy + 120), (cx - 62, cy + 136)],
           fill=_rgb('#8a1f2d'))
    c.poly([(cx + 46, cy + 30), (cx + 10, cy + 30), (cx + 30, cy + 140), (cx + 46, cy + 120), (cx + 62, cy + 136)],
           fill=_rgb('#8a1f2d'))
    c.star(cx, cy, 72, _rgb('#b3262e'), points=20, inner=0.86)
    c.circle(cx, cy, 52, outline=(255, 230, 200, 200), width=3)
    c.star(cx, cy, 28, (255, 236, 210))
    top = _brand(c, data, th['muted'], y=110)
    _content(c, data, th, top=top + 20, bottom=1040, footer_y=H - 150)
    return c.finish()


TEMPLATES = {
    'bday_confetti': {'kind': 'birthday', 'name': 'Bánh kem & hoa giấy', 'render': _bday_confetti},
    'bday_balloons': {'kind': 'birthday', 'name': 'Bóng bay trời xanh', 'render': _bday_balloons},
    'bday_night': {'kind': 'birthday', 'name': 'Đêm sao vàng', 'render': _bday_night},
    'bday_stripes': {'kind': 'birthday', 'name': 'Sọc pastel', 'render': _bday_stripes},
    'bday_gifts': {'kind': 'birthday', 'name': 'Hộp quà san hô', 'render': _bday_gifts},
    'bday_cupcake': {'kind': 'birthday', 'name': 'Bánh cupcake', 'render': _bday_cupcake},
    'anniv_gold': {'kind': 'anniversary', 'name': 'Vòng nguyệt quế', 'render': _anniv_gold},
    'anniv_ribbon': {'kind': 'anniversary', 'name': 'Ruy băng đỏ vàng', 'render': _anniv_ribbon},
    'anniv_stars': {'kind': 'anniversary', 'name': 'Ngôi sao tím', 'render': _anniv_stars},
    'anniv_navy': {'kind': 'anniversary', 'name': 'Xanh navy viền vàng', 'render': _anniv_navy},
    'anniv_mountain': {'kind': 'anniversary', 'name': 'Hành trình đỉnh núi', 'render': _anniv_mountain},
    'anniv_rosette': {'kind': 'anniversary', 'name': 'Huy hiệu kỷ niệm', 'render': _anniv_rosette},
    'welcome_sunrise': {'kind': 'welcome', 'name': 'Bình minh', 'render': _welcome_sunrise},
    'welcome_leaf': {'kind': 'welcome', 'name': 'Lá xanh', 'render': _welcome_leaf},
    'welcome_teal': {'kind': 'welcome', 'name': 'Sóng ngọc', 'render': _welcome_teal},
    'welcome_plane': {'kind': 'welcome', 'name': 'Máy bay giấy', 'render': _welcome_plane},
    'welcome_geo': {'kind': 'welcome', 'name': 'Khối hình học', 'render': _welcome_geo},
    'welcome_city': {'kind': 'welcome', 'name': 'Thành phố lên đèn', 'render': _welcome_city},
    'commend_medal': {'kind': 'commend', 'name': 'Huy chương', 'render': _commend_medal},
    'commend_rays': {'kind': 'commend', 'name': 'Tia nắng vàng', 'render': _commend_rays},
    'commend_trophy': {'kind': 'commend', 'name': 'Cúp vàng', 'render': _commend_trophy},
    'commend_starburst': {'kind': 'commend', 'name': 'Ngôi sao tỏa sáng', 'render': _commend_starburst},
    'commend_rosette': {'kind': 'commend', 'name': 'Nơ huy hiệu', 'render': _commend_rosette},
    'commend_certificate': {'kind': 'commend', 'name': 'Bằng khen', 'render': _commend_certificate},
}


def templates_for(kind):
    return [k for k, v in TEMPLATES.items() if v['kind'] == kind]


def render(data):
    """JPEG bytes của thiệp. Mẫu lạ → mẫu đầu tiên cùng loại (hoặc mẫu đầu danh sách)."""
    key = data.get('template')
    if key not in TEMPLATES:
        options = templates_for(data.get('kind') or '')
        key = options[0] if options else next(iter(TEMPLATES))
    return TEMPLATES[key]['render'](data)


def render_thumb(data, width=300):
    """Ảnh nhỏ (vd. 300 × 375) cho thư viện mẫu ở trang quản trị."""
    im = Image.open(io.BytesIO(render(data)))
    im = im.resize((width, round(width * H / W)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='JPEG', quality=80, optimize=True)
    return buf.getvalue()
