"""Chế độ Tối — đổi mã màu viết cứng sang biến "song sinh" (giá trị Sáng = đúng mã cũ).

Chạy:  python scripts/color_twins.py            (chạy thử, in số chỗ đổi theo file)
       python scripts/color_twins.py --apply    (ghi file + cập nhật src/theme/colorTwins.css)

Luật (chế độ Sáng không đổi gì, vì biến Sáng = mã cũ):
- Chỉ đổi màu "hỏng khi tối": nền / viền SÁNG và chữ TỐI. Màu đậm (nút xanh, đỏ…) và chữ trắng trên nền màu giữ nguyên.
- Vai trò theo tên thuộc tính (CSS: background / border / color…; JS: background, bg, borderColor, color…),
  không rõ vai trò thì đoán theo độ sáng (sáng = nền, tối = chữ).
- Mã đã có biến chung (index.css: --app-surface, --app-border-strong…) dùng biến chung; còn lại sinh
  `--c-<vai trò>-<mã>` trong src/theme/colorTwins.css (Sáng = mã cũ, Tối = tính theo sắc độ, giữ tông màu).
- Bỏ qua: file xuất / in (Excel, Html, print, export…), chuỗi template (`…`, thường là HTML cửa sổ in — không có
  biến CSS), chuỗi không phải giá trị CSS thuần, khối @media print, khối :root, file theme và chủ đề Đăng nhập.
"""
import colorsys
import io
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'src'
TWINS_FILE = ROOT / 'theme' / 'colorTwins.css'

# Biến chung đã có trong index.css (giá trị Sáng = đúng mã)
SHARED = {
    'bg': {
        'ffffff': 'var(--app-surface)', 'fafafa': 'var(--app-fill-quaternary)', 'f0f0f0': 'var(--app-fill-secondary)',
        'f5f5f5': 'var(--app-fill)', 'f8fafc': 'var(--app-fill-soft)', 'f1f5f9': 'var(--app-tone-neutral-bg)',
        'fff7e6': 'var(--app-tone-warning-bg)', 'e6f4ff': 'var(--app-tone-info-bg)', 'f6ffed': 'var(--app-tone-success-bg)',
        'f9f0ff': 'var(--app-tone-accent-bg)', 'fff1f0': 'var(--app-tone-danger-bg)', 'f4f6fa': 'var(--app-bg-layout)',
    },
    'bd': {
        'd9d9d9': 'var(--app-border-strong)', 'f0f0f0': 'var(--app-border-split)', 'e8e8e8': 'var(--app-border-light)',
        'e2e8f0': 'var(--app-border-slate)', 'e5e9f0': 'var(--app-border)',
    },
    'tx': {
        '0f172a': 'var(--app-text-strong)', '64748b': 'var(--app-text-secondary)', '1f2937': 'var(--app-text)',
        '475569': 'var(--app-text-slate)', '8c8c8c': 'var(--app-gray-7)', '595959': 'var(--app-gray-8)',
        '666666': 'var(--app-gray-666)', '434343': 'var(--app-text)',
        'rgba(0,0,0,0.88)': 'var(--app-text-88)', 'rgba(0,0,0,0.65)': 'var(--app-text-65)',
        'rgba(0,0,0,0.55)': 'var(--app-text-55)', 'rgba(0,0,0,0.45)': 'var(--app-text-45)',
    },
}

TOKEN = re.compile(r'#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)|\bwhite\b')
SKIP_FILE = re.compile(r'(excel|html|print|xlsx|^export|exportHelpers|exportUtils|exportReportUtils|reportLogo|listReportKit|colorTwins)', re.I)
# theme/ + chủ đề Đăng nhập: bảng màu gốc; themeMode: thẻ meta cần hex thật; ganttUtils + report/: màu dùng cả trong
# báo cáo dự án (Excel / HTML in) — không đổi được sang biến CSS.
SKIP_PREFIXES = (
    'theme/', 'pages/login/themes/', 'utils/themeMode.js', 'pages/projects/workspace/ganttUtils.js',
    'pages/projects/report/',
)
PURE_VALUE = re.compile(r'^[\w\s.#(),%/-]*$')


# ---------------------------------------------------------------- màu

def parse(token):
    t = token.lower().replace(' ', '')
    if t == 'white':
        return (255, 255, 255, 1.0)
    if t.startswith('#'):
        h = t[1:]
        if len(h) == 3:
            h = ''.join(c * 2 for c in h)
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0)
    nums = [float(x) for x in re.findall(r'[\d.]+', t)]
    return (int(nums[0]), int(nums[1]), int(nums[2]), nums[3] if len(nums) > 3 else 1.0)


def key_of(rgba):
    r, g, b, a = rgba
    if a >= 1:
        return f'{r:02x}{g:02x}{b:02x}'
    return f'rgba({r},{g},{b},{a:g})'


def light_css(rgba):
    r, g, b, a = rgba
    return f'#{r:02x}{g:02x}{b:02x}' if a >= 1 else f'rgba({r}, {g}, {b}, {a:g})'


def lightness(rgba):
    r, g, b, _ = rgba
    return colorsys.rgb_to_hls(r / 255, g / 255, b / 255)[1]


def dark_twin(rgba, role):
    r, g, b, a = rgba
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    if s < 0.08:  # xám → xám hơi xanh như bảng màu tối
        h, s = 215 / 360, 0.14
    if role == 'bg':
        nl, ns = min(0.30, max(0.10, 0.10 + (1 - l) * 0.9)), min(0.55, s * 0.5)
    elif role == 'bd':
        nl, ns = min(0.38, max(0.21, 0.21 + (1 - l) * 0.6)), min(0.5, s * 0.45)
    else:
        if (r, g, b) == (0, 0, 0) and a < 1:
            return f'rgba(255, 255, 255, {a:g})'
        nl, ns = min(0.92, max(0.62, 0.90 - l * 0.45)), min(0.75, s * 0.7)
    nr, ng, nb = colorsys.hls_to_rgb(h, nl, ns)
    hexv = f'#{round(nr * 255):02x}{round(ng * 255):02x}{round(nb * 255):02x}'
    if a >= 1:
        return hexv
    return f'rgba({round(nr * 255)}, {round(ng * 255)}, {round(nb * 255)}, {a:g})'


def needs_twin(rgba, role):
    """Chỉ màu hỏng khi tối: nền / viền sáng, chữ tối."""
    l = lightness(rgba)
    a = rgba[3]
    if role in ('bg', 'bd'):
        return l > 0.72 and a >= 0.5
    if (rgba[0], rgba[1], rgba[2]) == (0, 0, 0):
        return True  # rgba(0,0,0,x) / #000 làm chữ
    return l < 0.5 and a >= 0.5


# ---------------------------------------------------------------- vai trò

def custom_prop_role(name):
    """Biến CSS cục bộ của trang (--task-success-bg, --b-text…): vai trò theo tên, không rõ thì đoán theo độ sáng."""
    n = name.lower()
    if re.search(r'(bg|background|surface|fill|tint|soft|stripe)', n):
        return 'bg'
    if re.search(r'(border|line|divider|grid|outline|split)', n):
        return 'bd'
    if re.search(r'(text|fg|ink|muted|faint|label|title|color)', n):
        return 'tx'
    return 'guess'


def css_role(prop):
    p = prop.strip().lower()
    if p.startswith('--'):
        return custom_prop_role(p)
    if p in ('background', 'background-color', 'fill'):
        return 'bg'
    if p.startswith('border') or p.startswith('outline') or p in ('stroke', 'column-rule'):
        return 'bd'
    if p == 'color':
        return 'tx'
    return None


JS_SKIP_KEYS = re.compile(r'^(rgb|argb|fgColor|bgColor|theme|token|boxShadow|textShadow|shadow|filter|dropShadow)$', re.I)


def js_role(key):
    if not key:
        return None
    if JS_SKIP_KEYS.match(key):
        return 'skip'
    k = key.lower()
    if re.search(r'(background|^bg$|bg$|tint|fill|trail|surface)', k):
        return 'bg'
    if re.search(r'(border|outline|stroke|divider|split|^line)', k):
        return 'bd'
    if k == 'color' or k.endswith('color') or k in ('text', 'fg', 'ink'):
        return 'tx'
    return None


# ---------------------------------------------------------------- thay

class Twins:
    def __init__(self):
        self.defs = {}  # name -> (light, dark)
        if TWINS_FILE.exists():
            text = TWINS_FILE.read_text(encoding='utf-8')
            light = dict(re.findall(r'(--c-[\w-]+):\s*([^;]+);', text.split('@media')[0]))
            dark_part = text.split('@media', 1)[1] if '@media' in text else ''
            dark = dict(re.findall(r'(--c-[\w-]+):\s*([^;]+);', dark_part))
            for name, value in light.items():
                self.defs[name] = (value.strip(), dark.get(name, value).strip())

    def var_for(self, token, role):
        rgba = parse(token)
        if role not in ('bg', 'bd', 'tx') or not needs_twin(rgba, role):
            return None
        key = key_of(rgba)
        shared = SHARED[role].get(key)
        if shared:
            return shared
        safe = re.sub(r'[^0-9a-z]+', '-', key).strip('-')
        name = f'--c-{role}-{safe}'
        if name not in self.defs:
            self.defs[name] = (light_css(rgba), dark_twin(rgba, role))
        return f'var({name})'

    def write(self):
        used = set()
        for path in ROOT.rglob('*'):
            if path.suffix in ('.css', '.js', '.jsx') and path != TWINS_FILE:
                used.update(re.findall(r'var\((--c-[\w-]+)\)', path.read_text(encoding='utf-8')))
        names = sorted(n for n in self.defs if n in used)  # bỏ biến không còn dùng
        lines = [
            '/* SINH TỰ ĐỘNG bởi frontend/scripts/color_twins.py — không sửa tay.',
            ' * Biến song sinh cho chế độ Tối: giá trị Sáng = đúng mã màu cũ trong code, Tối = tính theo sắc độ. */',
            ':root {',
            *[f'  {n}: {self.defs[n][0]};' for n in names],
            '}',
            '',
            '@media screen {',
            "  :root[data-theme='dark'] {",
            *[f'    {n}: {self.defs[n][1]};' for n in names],
            '  }',
            '}',
            '',
        ]
        TWINS_FILE.write_text('\n'.join(lines), encoding='utf-8', newline='\n')


def mask_comments_css(text):
    return re.sub(r'/\*.*?\*/', lambda m: ' ' * len(m.group(0)), text, flags=re.S)


def convert_css(text, twins, stats, skip_root=True):
    masked = mask_comments_css(text)
    spans, stack, seg = [], [], 0
    for i, ch in enumerate(masked):
        if ch == '{':
            stack.append(masked[seg:i].strip())
            seg = i + 1
        elif ch in ';}':
            in_print = any(h.startswith('@media') and 'print' in h for h in stack)
            in_root = skip_root and any(':root' in h for h in stack)
            if stack and not stack[-1].startswith('@') and not in_print and not in_root:
                spans.append((seg, i))
            if ch == '}' and stack:
                stack.pop()
            seg = i + 1
    out = text
    for start, end in reversed(spans):
        decl = out[start:end]
        if ':' not in decl:
            continue
        prop, value = decl.split(':', 1)
        role = css_role(prop)
        if not role or 'var(' in value and not TOKEN.search(value):
            continue

        def repl(m, role=role):
            r = role
            if r == 'guess':
                r = 'bg' if lightness(parse(m.group(0))) > 0.72 else 'tx'
            var = twins.var_for(m.group(0), r)
            if var:
                stats[0] += 1
                return var
            return m.group(0)

        new_value = TOKEN.sub(repl, value)
        if new_value != value:
            out = out[:start] + prop + ':' + new_value + out[end:]
    return out


JS_STRING = re.compile(r"""(?P<q>['"])(?P<body>(?:\\.|(?!(?P=q)).)*?)(?P=q)""")
KEY_BEFORE = re.compile(r"""([A-Za-z_$][\w$-]*)['"]?\s*[:=]\s*\{?\s*(?:[^'"`:=,;{}]*\?\s*['"][^'"]*['"]\s*:\s*)?[^'"`:=,;{}]*$""")


def convert_js(text, twins, stats):
    out, last, in_tpl, i = [], 0, False, 0
    # Bỏ qua mọi thứ trong template string (`…`) — HTML cửa sổ in, CSS-in-JS
    regions, start = [], None
    for m in re.finditer(r'`', text):
        if text[m.start() - 1:m.start()] == '\\':
            continue
        if start is None:
            start = m.start()
        else:
            regions.append((start, m.end()))
            start = None

    def in_template(pos):
        return any(a <= pos < b for a, b in regions)

    for m in JS_STRING.finditer(text):
        body = m.group('body')
        if not TOKEN.search(body) or not PURE_VALUE.match(body) or in_template(m.start()):
            continue
        line_start = text.rfind('\n', 0, m.start()) + 1
        prefix = text[line_start:m.start()]
        if prefix.lstrip().startswith(('//', '*')) or 'import ' in prefix:
            continue
        km = KEY_BEFORE.search(prefix)
        role = js_role(km.group(1)) if km else None
        if role == 'skip':
            continue

        def repl(t):
            r = role
            if r is None:  # không rõ vai trò → đoán theo độ sáng
                r = 'bg' if lightness(parse(t.group(0))) > 0.72 else 'tx'
            var = twins.var_for(t.group(0), r)
            if var:
                stats[0] += 1
                return var
            return t.group(0)

        new_body = TOKEN.sub(repl, body)
        if new_body != body:
            q = m.group('q')
            out.append(text[last:m.start()])
            out.append(f'{q}{new_body}{q}')
            last = m.end()
    out.append(text[last:])
    return ''.join(out)


def skip_path(path):
    rel = path.relative_to(ROOT).as_posix()
    if rel.startswith(SKIP_PREFIXES):
        return True
    return bool(SKIP_FILE.search(path.stem))


def main():
    apply = '--apply' in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith('--')]
    twins = Twins()
    before = len(twins.defs)
    total = 0
    for path in sorted(ROOT.rglob('*')):
        if path.suffix not in ('.css', '.js', '.jsx') or skip_path(path):
            continue
        rel = path.relative_to(ROOT).as_posix()
        if only and not any(rel.startswith(o) for o in only):
            continue
        text = io.open(path, encoding='utf-8', newline='').read()
        stats = [0]
        new = (convert_css(text, twins, stats, skip_root=(rel == 'index.css')) if path.suffix == '.css'
               else convert_js(text, twins, stats))
        if stats[0]:
            total += stats[0]
            print(f'{stats[0]:4d} {rel}')
            if apply:
                io.open(path, 'w', encoding='utf-8', newline='').write(new)
    print(f'total {total} · biến mới {len(twins.defs) - before} · {"đã ghi" if apply else "chạy thử"}')
    if apply or '--prune' in sys.argv:
        twins.write()


if __name__ == '__main__':
    main()
