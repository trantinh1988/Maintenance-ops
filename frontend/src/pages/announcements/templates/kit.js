// Bộ vẽ poster thông báo (SVG 1080 × 1350). Mỗi mẫu = hàm render(P) trả chuỗi SVG nội dung, dùng chung cho
// xem trước, ảnh JPG (posterExport.js) và bản in A4 — một nguồn duy nhất.
// Mọi chữ đi qua esc(). <text data-fit="W"> = chữ tự thu nhỏ khi rộng hơn W (fitText chạy sau khi gắn vào trang).
export const W = 1080
export const H = 1350

export const F = {
  serif: "'Playfair Display', Georgia, serif",
  sans: "'Be Vietnam Pro', 'Segoe UI', sans-serif",
  script: "'Dancing Script', cursive",
  gara: "'Cormorant Garamond', Georgia, serif",
  lora: "'Lora', Georgia, serif",
}
export const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&family=Cormorant+Garamond:ital,wght@0,600;0,700;1,600&family=Dancing+Script:wght@600;700&family=Lora:ital,wght@0,500;0,600;1,500;1,600&family=Playfair+Display:ital,wght@0,700;0,900;1,700&display=swap'

export const esc = (s) => String(s ?? '').normalize('NFC')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function T(x, y, s, o = {}) {
  if (s == null || s === '') return ''
  const size = o.size || 32
  const a = [
    `x="${x}"`, `y="${y}"`, `font-size="${size}"`, `font-family="${F[o.f || 'sans']}"`, `font-weight="${o.w || 400}"`,
    `fill="${o.fill || '#222'}"`, `text-anchor="${o.anchor || 'middle'}"`,
  ]
  if (o.ls) a.push(`letter-spacing="${o.ls}"`)
  if (o.it) a.push('font-style="italic"')
  if (o.op != null) a.push(`opacity="${o.op}"`)
  if (o.stroke) a.push(`stroke="${o.stroke}" stroke-width="${o.sw || 2}"`)
  a.push(`data-fit="${o.fit || 980}" data-size="${size}"`)
  return `<text ${a.join(' ')}>${esc(s)}</text>`
}

/** Thu nhỏ chữ quá rộng (sau khi font đã tải). */
export function fitText(root) {
  root.querySelectorAll('text[data-fit]').forEach((el) => {
    const size = Number(el.dataset.size)
    const max = Number(el.dataset.fit)
    el.setAttribute('font-size', size)
    try {
      const len = el.getComputedTextLength()
      if (len > max) el.setAttribute('font-size', (size * max / len).toFixed(1))
    } catch { /* phần tử ẩn */ }
  })
}

const fx = (n) => n.toFixed(1)

function starPts(cx, cy, R, rot = -90) {
  const r = R * 0.382
  const p = []
  for (let i = 0; i < 10; i += 1) {
    const a = (rot + i * 36) * Math.PI / 180
    const q = i % 2 ? r : R
    p.push(`${fx(cx + q * Math.cos(a))},${fx(cy + q * Math.sin(a))}`)
  }
  return p.join(' ')
}
export const star = (cx, cy, R, fill, op = 1) => `<polygon points="${starPts(cx, cy, R)}" fill="${fill}" opacity="${op}"/>`

export function blossom(x, y, r, fill, center = '#b3121b', rot = 0) {
  let s = `<g transform="translate(${x},${y}) rotate(${rot})">`
  for (let i = 0; i < 5; i += 1) {
    const a = (i * 72 - 90) * Math.PI / 180
    s += `<circle cx="${fx(Math.cos(a) * r * 0.55)}" cy="${fx(Math.sin(a) * r * 0.55)}" r="${fx(r * 0.5)}" fill="${fill}"/>`
  }
  s += `<circle r="${fx(r * 0.22)}" fill="${center}"/>`
  for (let i = 0; i < 5; i += 1) {
    const a = (i * 72 - 54) * Math.PI / 180
    s += `<circle cx="${fx(Math.cos(a) * r * 0.32)}" cy="${fx(Math.sin(a) * r * 0.32)}" r="${fx(r * 0.06)}" fill="${center}"/>`
  }
  return `${s}</g>`
}
export const bud = (x, y, r, fill) => `<ellipse cx="${x}" cy="${y}" rx="${r * 0.55}" ry="${r * 0.75}" fill="${fill}"/>`
export const branch = (d, w, color, blooms) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>${blooms.join('')}`

export function lantern(x, top, s, body = '#d62828', gold = '#f2c14e') {
  return `<line x1="${x}" y1="0" x2="${x}" y2="${top}" stroke="${gold}" stroke-width="2"/>
 <g transform="translate(${x},${top}) scale(${s})"><rect x="-24" y="-4" width="48" height="16" rx="3" fill="${gold}"/>
 <ellipse cx="0" cy="62" rx="58" ry="56" fill="${body}"/><ellipse cx="0" cy="62" rx="34" ry="56" fill="none" stroke="#9e1414" stroke-width="3"/>
 <ellipse cx="0" cy="62" rx="12" ry="56" fill="none" stroke="#9e1414" stroke-width="3"/>
 <rect x="-24" y="112" width="48" height="16" rx="3" fill="${gold}"/>
 <path d="M-10 128 L-14 182 M-4 128 L-5 186 M4 128 L5 186 M10 128 L14 182" stroke="${gold}" stroke-width="3"/>
 <text x="0" y="76" text-anchor="middle" font-family="${F.serif}" font-weight="900" font-size="40" fill="${gold}">Phúc</text></g>`
}

export function firework(cx, cy, r, color, n = 18) {
  let s = ''
  for (let i = 0; i < n; i += 1) {
    const a = i * 2 * Math.PI / n
    const c = Math.cos(a)
    const si = Math.sin(a)
    s += `<line x1="${fx(cx + c * r * 0.28)}" y1="${fx(cy + si * r * 0.28)}" x2="${fx(cx + c * r * 0.88)}" y2="${fx(cy + si * r * 0.88)}" stroke="${color}" stroke-width="3" stroke-linecap="round"/><circle cx="${fx(cx + c * r)}" cy="${fx(cy + si * r)}" r="4" fill="${color}"/>`
  }
  return `<g opacity=".9">${s}</g>`
}

export function dove(x, y, s, fill = '#fff') {
  return `<g transform="translate(${x},${y}) scale(${s})">
 <path d="M0 0 C25 -18 60 -20 82 -6 L118 -26 C110 4 96 14 74 18 C50 28 18 22 0 0 Z" fill="${fill}"/>
 <path d="M30 -6 C38 -54 70 -78 104 -84 C88 -56 76 -24 58 -3 Z" fill="${fill}" opacity=".92"/>
 <path d="M-2 0 L-16 6 L-2 6 Z" fill="#f2a33a"/><circle cx="8" cy="-3" r="2.5" fill="#1d2a44"/></g>`
}

/** Logo công ty (ảnh) — chưa tải xong thì vẽ chữ viết tắt trong vòng tròn. */
export function brand(P, cx, cy, h, color) {
  if (P.logo) {
    // Logo đã cắt viền trong suốt (posterExport.trimLogo): cao h, rộng theo tỉ lệ thật, tối đa 3h
    const aspect = P.logoAspect || 1
    const box = aspect > 3 ? [h * 3, (h * 3) / aspect] : [h * aspect, h]
    return `<image href="${esc(P.logo)}" x="${fx(cx - box[0] / 2)}" y="${fx(cy - box[1] / 2)}" width="${fx(box[0])}" height="${fx(box[1])}" preserveAspectRatio="xMidYMid meet"/>`
  }
  const r = h / 2
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="3"/>${T(cx, cy + r * 0.36, P.short || 'GB', { f: 'serif', w: 900, size: r, fill: color, fit: r * 1.6 })}`
}

/** Thẻ ngày (Nghỉ từ / Đến hết). */
export function card({ x, y, w, h, label, date, dow, extra, c }) {
  return `<g>
 <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${c.rx ?? 18}" fill="${c.bg}" stroke="${c.stroke || 'none'}" stroke-width="${c.sw || 0}"/>
 <rect x="${x + w * 0.16}" y="${y - 24}" width="${w * 0.68}" height="48" rx="${c.labRx ?? 24}" fill="${c.lab}"/>
 ${T(x + w / 2, y + 9, label, { size: 24, w: 700, fill: c.labText, ls: 3, fit: w * 0.62 })}
 ${T(x + w / 2, y + h * 0.53, date, { f: c.dateFont || 'serif', size: c.dateSize || 100, w: 900, fill: c.date, fit: w - 30 })}
 ${T(x + w / 2, y + h * 0.74, dow, { size: 32, w: 600, fill: c.text, it: c.dowIt })}
 ${extra ? T(x + w / 2, y + h * 0.89, extra, { f: 'lora', it: true, size: 24, fill: c.muted, fit: w - 30 }) : ''}</g>`
}

export function arrowDot(cx, cy, fill, stroke) {
  return `<circle cx="${cx}" cy="${cy}" r="30" fill="${fill}"/><path d="M${cx - 10} ${cy - 15} L${cx + 8} ${cy} L${cx - 10} ${cy + 15}" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
}

/** Lịch tuần (T2 → CN) khoanh ngày nghỉ. Nhận P.cal = { days, rows }. */
export function calendar(P, { x0, y0, cw = 120, height = 236, c }) {
  const dows = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
  const { days, rows } = P.cal
  if (!days.length) return ''
  const rh = Math.min(118, height / rows)
  const rad = Math.min(44, rh * 0.38)
  const big = Math.min(44, rh * 0.38)
  let s = ''
  dows.forEach((d, i) => { s += T(x0 + i * cw + cw / 2, y0, d, { size: 24, w: 700, fill: i === 6 ? c.sun : c.head, ls: 1 }) })
  s += `<line x1="${x0}" y1="${y0 + 18}" x2="${x0 + 7 * cw}" y2="${y0 + 18}" stroke="${c.rule}" stroke-width="2"/>`
  days.forEach((d, i) => {
    const col = i % 7
    const row = Math.floor(i / 7)
    const cx = x0 + col * cw + cw / 2
    const cy = y0 + 18 + rh * 0.55 + row * rh
    if (d.fill) s += `<circle cx="${cx}" cy="${fx(cy - big * 0.32)}" r="${fx(rad)}" fill="${c.mark}"/>`
    else if (d.off) s += `<circle cx="${cx}" cy="${fx(cy - big * 0.32)}" r="${fx(rad)}" fill="none" stroke="${c.mark}" stroke-width="4"/>`
    s += T(cx, cy, d.n, { size: big, w: 700, fill: d.fill ? c.markText : (d.off ? c.mark : (col === 6 ? c.sun : c.day)), op: d.off || d.fill ? 1 : 0.55 })
    if (d.sub && rh >= 90) s += T(cx, fx(cy + big * 1.1), d.sub, { size: 20, w: 500, fill: d.off || d.fill ? c.mark : c.head, op: d.off || d.fill ? 1 : 0.6 })
  })
  return s
}

/**
 * Thương hiệu: logo (giữa) → tên công ty ngay dưới (trên cùng) + website (dưới cùng), luôn canh giữa —
 * người dùng chốt 2026-11-27 (tên + website), 2026-12-05 (logo nằm giữa trên tên công ty, cỡ chỉnh được), áp cho mọi mẫu.
 * Mỗi mẫu khai báo `brand: { top, bottom, topY?, bottomY?, topFit?, logoTop? }` (màu hợp nền); mẫu không tự vẽ
 * logo / tên công ty / website. `topY` = dòng tên khi không có logo; có logo thì tên dời xuống vừa đủ chỗ cho logo
 * (logo không cao hơn `logoTop`, mặc định 26 — mẫu có khung đặt bên trong khung). Cỡ logo = LOGO_H × P.logoScale
 * (50–120 %; tên công ty giữ vị trí của cỡ chuẩn, logo to hơn lấn vào lề trên tối đa 18 px).
 * Chữ tên công ty màu sáng (nền tối / đỏ) → logo có nền trắng bo góc phía sau (`logoPlate`: màu khác / false = tắt).
 * `P.brandShift` (posterSvg gắn) = số px tên công ty bị dời xuống → mẫu có tiêu đề sát đầu trang dời theo.
 */
export const BRAND_TOP_Y = 80
export const BRAND_BOTTOM_Y = 1308
export const LOGO_H = 72
const LOGO_GAP = 34 // từ đáy logo tới dòng chân chữ của tên công ty (chữ 26 px + khoảng trống)
export const LOGO_SCALE_MAX = 1.2 // poster cao cố định: logo chỉ lớn thêm vào lề trên, không đẩy nội dung
export function brandLayout(P, b = {}) {
  const topY = b.topY ?? BRAND_TOP_Y
  if (!P.logo) return { nameY: topY, logo: null }
  const logoTop = b.logoTop ?? 26
  // Tên công ty luôn ở vị trí của cỡ chuẩn → đổi cỡ logo không làm xô lệch mẫu; đáy logo bám sát tên
  const nameY = Math.max(topY, logoTop + LOGO_H + LOGO_GAP)
  const bottom = nameY - LOGO_GAP
  const h = Math.min(Math.round(LOGO_H * Math.max(0.5, Math.min(LOGO_SCALE_MAX, P.logoScale || 1))), bottom - (logoTop - 18))
  return { nameY, logo: { cy: bottom - h / 2, h } }
}
/** Màu sáng (chữ tên công ty sáng = nền tối) → logo cần nền sáng phía sau để không chìm (logo đỏ trên nền đỏ…). */
function isLight(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return false
  const n = parseInt(m[1], 16)
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 160
}
function logoPlate(P, logo, b) {
  const plate = b.logoPlate ?? (isLight(b.top) ? '#ffffff' : null)
  if (!plate || !P.logo) return ''
  const aspect = P.logoAspect || 1
  const w = Math.min(logo.h * aspect, logo.h * 3) + 32
  const h = (aspect > 3 ? (logo.h * 3) / aspect : logo.h) + 20
  return `<rect x="${fx(540 - w / 2)}" y="${fx(logo.cy - h / 2)}" width="${fx(w)}" height="${fx(h)}" rx="${fx(Math.min(16, h / 4))}" fill="${plate}" opacity=".96"/>`
}
export function brandLayer(P, b = {}) {
  const { nameY, logo } = brandLayout(P, b)
  return (logo ? logoPlate(P, logo, b) + brand(P, 540, logo.cy, logo.h, b.top || '#222') : '')
    + T(540, nameY, P.company, { size: 26, w: 700, fill: b.top || '#222', ls: 5, fit: b.topFit || 900 })
    + T(540, b.bottomY ?? BRAND_BOTTOM_Y, P.website, { size: 22, w: 600, fill: b.bottom || '#222', ls: 1, op: b.bottomOp ?? 0.9, fit: 900 })
}
export const linesAt = (lines, y, gap, o) => lines.map((l, i) => T(540, y + i * gap, l, o(i))).join('')
export const wish2 = (P, y, gap, o) => T(540, y, P.wish[0], o) + T(540, y + gap, P.wish[1], o)

export function flagWave(y, base = '#c8102e', hi = '#e0303f') {
  return `<path d="M0 ${y + 60} C180 ${y - 20} 380 ${y + 120} 600 ${y + 40} C780 ${y - 25} 940 ${y + 20} 1080 ${y - 30} L1080 1350 L0 1350 Z" fill="${base}"/>
 <path d="M0 ${y + 120} C200 ${y + 50} 400 ${y + 170} 640 ${y + 100} C820 ${y + 50} 960 ${y + 80} 1080 ${y + 40} L1080 ${y + 70} C960 ${y + 110} 820 ${y + 80} 640 ${y + 130} C400 ${y + 200} 200 ${y + 80} 0 ${y + 150} Z" fill="${hi}" opacity=".7"/>`
}

export function skyline(y, color, k = 1) {
  const b = [[0, 90], [60, 140], [110, 70], [150, 180], [200, 120], [250, 210], [300, 100], [340, 160], [390, 240], [450, 130], [500, 90], [560, 200], [620, 150], [670, 260], [730, 120], [780, 170], [830, 90], [880, 220], [940, 140], [990, 180], [1040, 110]]
  let s = ''
  b.forEach(([x, h], i) => {
    const w = (b[i + 1] ? b[i + 1][0] : 1080) - x
    s += `<rect x="${x}" y="${y - h * k}" width="${w + 1}" height="${h * k}" fill="${color}"/>`
  })
  s += `<path d="M470 ${y - 130 * k} Q530 ${y - 230 * k} 590 ${y - 130 * k} Z" fill="${color}"/><rect x="527" y="${y - 262 * k}" width="6" height="${40 * k}" fill="${color}"/>`
  return `${s}<rect x="0" y="${y}" width="1080" height="${1350 - y}" fill="${color}"/>`
}

export function tear(x, y, w, h, label, date, dow, c) {
  return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="22" fill="${c.bg}"/>
 <rect x="${x}" y="${y}" width="${w}" height="70" rx="22" fill="${c.band}"/><rect x="${x}" y="${y + 40}" width="${w}" height="30" fill="${c.band}"/>
 <circle cx="${x + w * 0.28}" cy="${y - 4}" r="13" fill="none" stroke="${c.ring}" stroke-width="6"/><circle cx="${x + w * 0.72}" cy="${y - 4}" r="13" fill="none" stroke="${c.ring}" stroke-width="6"/>
 ${T(x + w / 2, y + 46, label, { size: 26, w: 800, fill: c.bandText, ls: 3, it: true, fit: w - 30 })}
 ${T(x + w / 2, y + h * 0.62, date, { size: 104, w: 800, fill: c.date, fit: w - 30 })}
 ${T(x + w / 2, y + h * 0.86, dow, { f: 'lora', it: true, size: 34, w: 600, fill: c.dow })}</g>`
}

/** Bảng dòng «nhãn — giá trị — ghi chú» (mẫu thanh lịch). rows = [[nhãn, giá trị, ghi chú]]. */
export function rowsTable(rows, { x, right, y, gap, c }) {
  return rows.map((r, i) => {
    const yy = y + i * gap
    return T(x, yy, String(r[0]).toUpperCase(), { size: 22, w: 700, fill: c.label, ls: 4, anchor: 'start' })
      + T(x, yy + 50, r[1], { f: 'gara', w: 700, size: 50, fill: c.value, anchor: 'start', fit: right - x - (r[2] ? 290 : 0) })
      + (r[2] ? T(right, yy + 50, r[2], { f: 'gara', it: true, w: 600, size: 30, fill: c.note, anchor: 'end', fit: 280 }) : '')
      + `<line x1="${x}" y1="${yy + 82}" x2="${right}" y2="${yy + 82}" stroke="${c.rule}" stroke-width="1.5"/>`
  }).join('')
}

export function waves(y, colors) {
  return colors.map((color, i) => {
    const yy = y + i * 70
    const k = i % 2 ? 1 : -1
    return `<path d="M0 ${yy} C180 ${yy + 40 * k} 360 ${yy - 40 * k} 540 ${yy} C720 ${yy + 40 * k} 900 ${yy - 40 * k} 1080 ${yy} L1080 1350 L0 1350 Z" fill="${color}"/>`
  }).join('')
}

export function palm(x, y, s, color) {
  return `<g transform="translate(${x},${y}) scale(${s})" fill="${color}">
 <path d="M0 0 C10 -90 20 -180 50 -260 L62 -256 C36 -176 26 -90 18 0 Z"/>
 <path d="M56 -258 C10 -300 -60 -300 -100 -260 C-50 -282 0 -276 56 -258 Z"/>
 <path d="M56 -258 C100 -300 170 -296 200 -250 C150 -276 100 -276 56 -258 Z"/>
 <path d="M56 -258 C40 -320 -10 -350 -60 -340 C-10 -330 26 -300 56 -258 Z"/>
 <path d="M56 -258 C90 -330 150 -350 190 -330 C140 -326 92 -300 56 -258 Z"/>
 <path d="M56 -258 C20 -250 -30 -210 -40 -160 C-14 -204 20 -236 56 -258 Z"/>
 <path d="M56 -258 C100 -246 150 -206 160 -160 C130 -204 96 -236 56 -258 Z"/></g>`
}

export function mountains(y, layers) {
  return layers.map(([color, pts], i) => {
    const d = `M0 1350 L0 ${y + i * 60} ${pts.map(([px, py]) => `L${px} ${y + i * 60 + py}`).join(' ')} L1080 ${y + i * 60} L1080 1350 Z`
    return `<path d="${d}" fill="${color}"/>`
  }).join('')
}

export function pine(x, y, s, color) {
  return `<g transform="translate(${x},${y}) scale(${s})" fill="${color}"><path d="M0 -150 L40 -80 L22 -80 L56 -20 L32 -20 L70 40 L-70 40 L-32 -20 L-56 -20 L-22 -80 L-40 -80 Z"/><rect x="-7" y="40" width="14" height="24"/></g>`
}

export function sparkles(points, color, op = 0.8) {
  return points.map(([x, y, r = 3]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${op}"/>`).join('')
}
