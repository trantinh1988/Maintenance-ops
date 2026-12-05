// Họa tiết GĐ2 (Giỗ Tổ, Quốc khánh, Tết Dương lịch, 27/7, 24/11) + lớp ảnh nền riêng.
import { T, esc, star } from './kit'

const fx = (n) => n.toFixed(1)

/** Trống đồng: vòng đồng tâm, mặt trời 14 cánh ở giữa, chim Lạc cách điệu, chấm răng cưa ở vành. */
export function drum(cx, cy, r, { face = '#8a5a2b', line = '#e3b35c' } = {}) {
  const sw = fx(Math.max(1.5, r * 0.012))
  let s = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${face}"/>`
  ;[0.94, 0.8, 0.66, 0.5, 0.36].forEach((k) => { s += `<circle cx="${cx}" cy="${cy}" r="${fx(r * k)}" fill="none" stroke="${line}" stroke-width="${sw}"/>` })
  const p = []
  for (let i = 0; i < 28; i += 1) {
    const a = (-90 + i * 180 / 14) * Math.PI / 180
    const q = i % 2 ? r * 0.08 : r * 0.3
    p.push(`${fx(cx + q * Math.cos(a))},${fx(cy + q * Math.sin(a))}`)
  }
  s += `<polygon points="${p.join(' ')}" fill="${line}"/>`
  for (let i = 0; i < 12; i += 1) {
    const a = i * 30 * Math.PI / 180
    const x = cx + r * 0.73 * Math.cos(a)
    const y = cy + r * 0.73 * Math.sin(a)
    s += `<path d="M${fx(x - r * 0.05)} ${fx(y)} L${fx(x)} ${fx(y - r * 0.025)} L${fx(x + r * 0.07)} ${fx(y - r * 0.01)}" transform="rotate(${i * 30 + 90} ${fx(x)} ${fx(y)})" fill="none" stroke="${line}" stroke-width="${sw}" stroke-linecap="round"/>`
  }
  for (let i = 0; i < 48; i += 1) {
    const a = i * 7.5 * Math.PI / 180
    s += `<circle cx="${fx(cx + r * 0.87 * Math.cos(a))}" cy="${fx(cy + r * 0.87 * Math.sin(a))}" r="${fx(r * 0.012)}" fill="${line}"/>`
  }
  return s
}

/** Mái đình cong hai tầng (mặt tiền đình). */
export function templeRoof(cx, y, w, color, accent) {
  const h = w * 0.16
  return `<g fill="${color}">
 <path d="M${cx - w / 2} ${y} Q${cx - w * 0.42} ${y - h * 0.2} ${cx - w * 0.36} ${y - h * 0.15} L${cx + w * 0.36} ${y - h * 0.15} Q${cx + w * 0.42} ${y - h * 0.2} ${cx + w / 2} ${y} L${cx + w * 0.4} ${y + h * 0.18} L${cx - w * 0.4} ${y + h * 0.18} Z"/>
 <rect x="${cx - w * 0.3}" y="${y + h * 0.18}" width="${w * 0.6}" height="${h * 0.5}"/>
 <path d="M${cx - w * 0.38} ${y + h * 0.68} Q${cx - w * 0.32} ${y + h * 0.5} ${cx - w * 0.26} ${y + h * 0.55} L${cx + w * 0.26} ${y + h * 0.55} Q${cx + w * 0.32} ${y + h * 0.5} ${cx + w * 0.38} ${y + h * 0.68} L${cx + w * 0.3} ${y + h * 0.82} L${cx - w * 0.3} ${y + h * 0.82} Z"/>
 <rect x="${cx - w * 0.24}" y="${y + h * 0.82}" width="${w * 0.48}" height="${h * 1.1}"/></g>
 <rect x="${cx - w * 0.06}" y="${y + h * 1.2}" width="${w * 0.12}" height="${h * 0.72}" fill="${accent}"/>
 <circle cx="${cx}" cy="${y - h * 0.32}" r="${h * 0.14}" fill="${accent}"/>`
}

export function candle(x, y, s, wax = '#f3ead8', flame = '#ffb547') {
  return `<g transform="translate(${x},${y}) scale(${s})">
 <ellipse cx="0" cy="-118" rx="46" ry="60" fill="${flame}" opacity=".18"/>
 <path d="M0 -150 C-16 -128 -14 -108 0 -98 C14 -108 16 -128 0 -150 Z" fill="${flame}"/>
 <path d="M0 -132 C-7 -120 -6 -108 0 -103 C6 -108 7 -120 0 -132 Z" fill="#fff3c4"/>
 <line x1="0" y1="-98" x2="0" y2="-88" stroke="#333" stroke-width="3"/>
 <rect x="-22" y="-88" width="44" height="150" rx="6" fill="${wax}"/></g>`
}

export function chrysanthemum(x, y, r, petal = '#ffffff', center = '#e8c34a') {
  let s = `<g transform="translate(${x},${y})">`
  for (let i = 0; i < 24; i += 1) s += `<ellipse cx="0" cy="${fx(-r * 0.55)}" rx="${fx(r * 0.12)}" ry="${fx(r * 0.45)}" transform="rotate(${i * 15})" fill="${petal}"/>`
  for (let i = 0; i < 16; i += 1) s += `<ellipse cx="0" cy="${fx(-r * 0.32)}" rx="${fx(r * 0.1)}" ry="${fx(r * 0.3)}" transform="rotate(${i * 22.5 + 7})" fill="${petal}" opacity=".85"/>`
  return `${s}<circle r="${fx(r * 0.18)}" fill="${center}"/></g>`
}

/** Hai nhánh bông lúa ôm quanh tâm (cx, cy). */
export function laurel(cx, cy, r, color) {
  let s = ''
  ;[-1, 1].forEach((side) => {
    s += `<path d="M${cx + side * r * 0.15} ${cy + r} Q${cx + side * r * 1.1} ${cy + r * 0.6} ${cx + side * r * 0.85} ${cy - r * 0.75}" fill="none" stroke="${color}" stroke-width="${fx(r * 0.035)}" stroke-linecap="round"/>`
    for (let i = 0; i < 8; i += 1) {
      const t = (i + 0.5) / 8
      // điểm trên đường cong bậc hai
      const x0 = cx + side * r * 0.15
      const y0 = cy + r
      const x1 = cx + side * r * 1.1
      const y1 = cy + r * 0.6
      const x2 = cx + side * r * 0.85
      const y2 = cy - r * 0.75
      const x = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * x1 + t ** 2 * x2
      const y = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * y1 + t ** 2 * y2
      const deg = side * (20 + t * 40)
      s += `<ellipse cx="${fx(x + side * r * 0.07)}" cy="${fx(y)}" rx="${fx(r * 0.05)}" ry="${fx(r * 0.12)}" transform="rotate(${fx(deg)} ${fx(x + side * r * 0.07)} ${fx(y)})" fill="${color}"/>`
      s += `<ellipse cx="${fx(x - side * r * 0.07)}" cy="${fx(y)}" rx="${fx(r * 0.045)}" ry="${fx(r * 0.1)}" transform="rotate(${fx(-deg)} ${fx(x - side * r * 0.07)} ${fx(y)})" fill="${color}" opacity=".85"/>`
    }
  })
  return s
}

export function sunburst(cx, cy, R, color, n = 24, op = 0.18) {
  let s = ''
  for (let i = 0; i < n; i += 1) {
    const a1 = (i * 360 / n) * Math.PI / 180
    const a2 = ((i + 0.5) * 360 / n) * Math.PI / 180
    s += `<path d="M${cx} ${cy} L${fx(cx + R * Math.cos(a1))} ${fx(cy + R * Math.sin(a1))} L${fx(cx + R * Math.cos(a2))} ${fx(cy + R * Math.sin(a2))} Z" fill="${color}"/>`
  }
  return `<g opacity="${op}">${s}</g>`
}

export function clockFace(cx, cy, r, { face = '#fff', ring = '#1d2a44', hand = '#1d2a44', accent = '#c8102e' } = {}) {
  let s = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${face}" stroke="${ring}" stroke-width="${fx(r * 0.06)}"/>`
  for (let i = 0; i < 12; i += 1) {
    const a = i * 30 * Math.PI / 180
    const k = i % 3 ? 0.84 : 0.76
    s += `<line x1="${fx(cx + r * k * Math.sin(a))}" y1="${fx(cy - r * k * Math.cos(a))}" x2="${fx(cx + r * 0.92 * Math.sin(a))}" y2="${fx(cy - r * 0.92 * Math.cos(a))}" stroke="${ring}" stroke-width="${fx(r * (i % 3 ? 0.02 : 0.045))}" stroke-linecap="round"/>`
  }
  s += `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${fx(cy - r * 0.55)}" stroke="${hand}" stroke-width="${fx(r * 0.06)}" stroke-linecap="round"/>`
  s += `<line x1="${cx}" y1="${cy}" x2="${fx(cx - r * 0.06)}" y2="${fx(cy - r * 0.74)}" stroke="${accent}" stroke-width="${fx(r * 0.03)}" stroke-linecap="round"/>`
  return `${s}<circle cx="${cx}" cy="${cy}" r="${fx(r * 0.06)}" fill="${accent}"/>`
}

/** Hoa giấy rải ngẫu nhiên nhưng cố định theo seed (poster giống nhau mỗi lần dựng). */
export function confetti(seed, colors, box = [0, 0, 1080, 1350], n = 40) {
  let x = seed
  const rnd = () => { x = (x * 9301 + 49297) % 233280; return x / 233280 }
  let s = ''
  for (let i = 0; i < n; i += 1) {
    const px = box[0] + rnd() * (box[2] - box[0])
    const py = box[1] + rnd() * (box[3] - box[1])
    const c = colors[i % colors.length]
    const deg = Math.round(rnd() * 180)
    s += i % 3
      ? `<rect x="${fx(px)}" y="${fx(py)}" width="18" height="8" rx="2" transform="rotate(${deg} ${fx(px)} ${fx(py)})" fill="${c}"/>`
      : `<circle cx="${fx(px)}" cy="${fx(py)}" r="6" fill="${c}"/>`
  }
  return s
}

/** Dải hoa văn kỷ hà (móc vuông) chạy ngang. */
export function patternBand(y, h, color, bg = 'none') {
  let s = bg !== 'none' ? `<rect x="0" y="${y}" width="1080" height="${h}" fill="${bg}"/>` : ''
  const u = h * 0.6
  const top = y + (h - u) / 2
  for (let x = 8; x < 1080; x += u * 1.5) {
    s += `<path d="M${fx(x)} ${fx(top + u)} L${fx(x)} ${fx(top)} L${fx(x + u)} ${fx(top)} L${fx(x + u)} ${fx(top + u * 0.65)} L${fx(x + u * 0.35)} ${fx(top + u * 0.65)} L${fx(x + u * 0.35)} ${fx(top + u * 0.35)}" fill="none" stroke="${color}" stroke-width="${fx(h * 0.08)}"/>`
  }
  return s
}

export function conicalHat(cx, cy, w, color = '#e9d3a0', line = '#b98d43') {
  const h = w * 0.42
  let s = `<path d="M${cx - w / 2} ${cy} L${cx} ${cy - h} L${cx + w / 2} ${cy} Q${cx} ${cy + h * 0.16} ${cx - w / 2} ${cy} Z" fill="${color}"/>`
  for (let i = 1; i < 5; i += 1) {
    const k = i / 5
    s += `<path d="M${fx(cx - w / 2 * k)} ${fx(cy - h * (1 - k))} Q${cx} ${fx(cy - h * (1 - k) + h * 0.06 * k)} ${fx(cx + w / 2 * k)} ${fx(cy - h * (1 - k))}" fill="none" stroke="${line}" stroke-width="2"/>`
  }
  return s
}

/** Đài tưởng niệm (tháp nhọn) có ngôi sao. */
export function monument(cx, base, h, color, starColor) {
  const w = h * 0.16
  return `<path d="M${cx - w / 2} ${base} L${cx - w * 0.3} ${base - h * 0.86} L${cx} ${base - h} L${cx + w * 0.3} ${base - h * 0.86} L${cx + w / 2} ${base} Z" fill="${color}"/>
 <rect x="${cx - w * 1.6}" y="${base}" width="${w * 3.2}" height="${h * 0.06}" fill="${color}"/>
 <rect x="${cx - w * 2.4}" y="${base + h * 0.06}" width="${w * 4.8}" height="${h * 0.06}" fill="${color}"/>
 ${star(cx, base - h * 0.62, w * 0.36, starColor)}`
}

export function lotus(cx, cy, s, petal = '#e88aa6', deep = '#d9597e', leaf = '#2f6b4f') {
  const petals = [-60, -30, 0, 30, 60].map((deg) => `<path d="M0 0 C${-22 * s} ${-40 * s} ${-14 * s} ${-80 * s} 0 ${-96 * s} C${14 * s} ${-80 * s} ${22 * s} ${-40 * s} 0 0 Z" transform="translate(${cx},${cy}) rotate(${deg})" fill="${deg ? petal : deep}"/>`).join('')
  return `<ellipse cx="${cx}" cy="${cy + 4 * s}" rx="${90 * s}" ry="${16 * s}" fill="${leaf}"/>${petals}`
}

/** Ảnh nền riêng phủ kín vùng + lớp phủ tối theo %; chưa có ảnh = nền chuyển màu kèm lời nhắc. */
export function photoLayer(P, { x = 0, y = 0, w = 1080, h = 1350, tint = '#000', fallback = ['#5b6b86', '#2b3446'], id = 'ann-ph' } = {}) {
  const dim = Math.max(0, Math.min(90, P.photoDim ?? 45)) / 100
  if (!P.photo) {
    return `<defs><linearGradient id="${id}-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${fallback[0]}"/><stop offset="1" stop-color="${fallback[1]}"/></linearGradient></defs>
 <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${id}-g)"/>
 ${P.logo // có logo giữa đầu trang → lời nhắc dời sang góc trái
    ? T(x + 30, y + 34, 'Chưa có ảnh nền — tải ở «Ảnh nền»', { size: 18, fill: '#fff', op: 0.7, anchor: 'start', fit: 330 })
    : T(x + w / 2, y + 34, 'Chưa có ảnh nền — tải ảnh ở mục «Ảnh nền»', { size: 18, fill: '#fff', op: 0.7, fit: w - 60 })}`
  }
  return `<defs><clipPath id="${id}-c"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath></defs>
 <g clip-path="url(#${id}-c)"><image href="${esc(P.photo)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"/></g>
 <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${tint}" opacity="${dim}"/>`
}
