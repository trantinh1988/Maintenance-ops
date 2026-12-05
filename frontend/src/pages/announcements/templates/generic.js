// 3 mẫu dùng chung cho mọi dịp — màu và huy hiệu theo dịp (THEME_STYLE). Dịp không có ngày nghỉ (27/7, 24/11 chưa
// khai báo) thì thay hai thẻ ngày bằng ngày kỷ niệm.
import { T, calendar, firework, linesAt, star, wish2 } from './kit'
import { THEME_STYLE } from './themeStyle'
import { dateCards } from './blocks'

export { THEME_STYLE }
const styleOf = (P) => THEME_STYLE[P.theme] || THEME_STYLE.custom

function rays(cx, cy, R, n, fill) {
  const p = []
  for (let i = 0; i < n * 2; i += 1) {
    const a = (-90 + i * 180 / n) * Math.PI / 180
    const q = i % 2 ? R * 0.45 : R
    p.push(`${(cx + q * Math.cos(a)).toFixed(1)},${(cy + q * Math.sin(a)).toFixed(1)}`)
  }
  return `<polygon points="${p.join(' ')}" fill="${fill}"/>`
}

export function emblem(P, cx, cy, s = 1) {
  const st = styleOf(P)
  const r = 78 * s
  // Logo công ty nằm ở lớp thương hiệu chung (brandLayer) → huy hiệu «logo» của dịp vẽ pháo hoa thay vì lặp logo
  if (st.emblem === 'firework' || st.emblem === 'logo') {
    return firework(cx, cy, r * 1.1, st.accent, 20) + firework(cx, cy, r * 0.6, st.primary, 14)
  }
  if (st.emblem === 'drum') {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${st.primary}"/>`
      + [0.9, 0.72, 0.54].map((k) => `<circle cx="${cx}" cy="${cy}" r="${r * k}" fill="none" stroke="${st.accent}" stroke-width="${3 * s}"/>`).join('')
      + rays(cx, cy, r * 0.42, 12, st.accent)
  }
  if (st.emblem === 'lotus') {
    const petals = [-60, -30, 0, 30, 60].map((deg) => `<path d="M0 0 C-${22 * s} -${40 * s} -${14 * s} -${80 * s} 0 -${96 * s} C${14 * s} -${80 * s} ${22 * s} -${40 * s} 0 0 Z" transform="translate(${cx},${cy + 40 * s}) rotate(${deg})" fill="${deg ? '#e88aa6' : '#d9597e'}"/>`).join('')
    return `<ellipse cx="${cx}" cy="${cy + 44 * s}" rx="${90 * s}" ry="${16 * s}" fill="${st.primary}"/>${petals}`
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${st.primary}"/><circle cx="${cx}" cy="${cy}" r="${r * 0.85}" fill="none" stroke="${st.accent}" stroke-width="${3 * s}"/>${star(cx, cy + 6 * s, r * 0.62, '#ffd23f')}`
}

/** Khối ngày: hai thẻ / một thẻ khi nghỉ 1 ngày / ngày kỷ niệm khi dịp không có ngày nghỉ. */
function dateBlock(P, y, st) {
  const cc = { bg: '#fff', stroke: st.primary, sw: 3, rx: 28, lab: st.primary, labText: '#fff', date: st.primary, text: '#2b2b2b', muted: '#6b6b6b', arrow: st.accent }
  return dateCards(P, y, cc, { occ: { date: st.primary, text: '#3a3a3a' } })
}

export const GENERIC_TEMPLATES = [
  {
    key: 'g-trang-trong', name: 'Trang trọng', note: 'Khung kép, huy hiệu theo dịp, bảng ngày', generic: true, brand: { top: '#2b2320', bottom: '#2b2320', topY: 98, bottomY: 1272, logoTop: 84 },
    bg: (P) => styleOf(P).bg,
    render(P) {
      const st = styleOf(P)
      const ink = '#2b2320'
      const rows = P.hasSpan ? [...P.dateRows, P.keyRow].filter(Boolean) : []
      const tbl = rows.map((r, i) => {
        const yy = 720 + i * 92
        return T(470, yy, r[0], { f: 'gara', it: true, w: 600, size: 38, fill: st.primary, anchor: 'end' })
          + T(510, yy, r[1], { f: 'gara', w: 700, size: 44, fill: ink, anchor: 'start', fit: 480 })
          + `<line x1="200" y1="${yy + 30}" x2="880" y2="${yy + 30}" stroke="${st.soft}" stroke-width="1.5"/>`
      }).join('')
      return `<rect width="1080" height="1350" fill="${st.bg}"/>
 <rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${st.primary}" stroke-width="6"/><rect x="62" y="62" width="956" height="1226" fill="none" stroke="${st.accent}" stroke-width="2"/>
 ${P.brandShift ? emblem(P, 540, 300, 0.7) : emblem(P, 540, 190)}
 ${T(540, 440, 'Thông báo', { f: 'gara', w: 700, size: 104, fill: st.primary })}
 ${T(540, 505, P.head, { size: 32, w: 700, fill: ink, ls: 3, fit: 880 })}
 ${T(540, 555, P.sub, { f: 'gara', it: true, w: 600, size: 36, fill: st.accent, fit: 880 })}
 ${T(540, 625, P.greet, { size: 24, w: 500, fill: ink, ls: 1, op: 0.75, fit: 860 })}
 ${P.hasSpan ? tbl : dateBlock(P, 620, st)}
 ${T(540, 1010, P.hasSpan ? (P.aud === 'staff' ? P.dutyLine : P.note) : P.lines[0], { size: 24, w: 500, fill: ink, op: 0.75, fit: 860 })}
 ${wish2(P, 1090, 50, { f: 'gara', it: true, w: 600, size: 42, fill: st.primary, fit: 860 })}
 `
    },
  },
  {
    key: 'g-the-ngay', name: 'Hai thẻ ngày', note: 'Dải màu đầu và chân, hai thẻ ngày nghỉ', generic: true, brand: { top: '#ffffff', bottom: '#ffffff', bottomY: 1315 },
    bg: (P) => styleOf(P).bg,
    render(P) {
      const st = styleOf(P)
      const ink = '#22252b'
      const d = P.brandShift || 0 // có logo: dải màu dài thêm, logo thay huy hiệu
      return `<rect width="1080" height="1350" fill="${st.bg}"/>
 <rect x="0" y="0" width="1080" height="${250 + d}" fill="${st.primary}"/>
 <path d="M0 ${250 + d} C300 ${300 + d} 780 ${200 + d} 1080 ${260 + d} L1080 ${230 + d} C780 ${170 + d} 300 ${270 + d} 0 ${220 + d} Z" fill="${st.accent}"/>
 ${T(540, 185 + d, 'THÔNG BÁO', { f: 'serif', w: 900, size: 76, fill: '#fff', ls: 6 })}
 ${d ? '' : emblem(P, 540, 370, 0.8)}
 ${T(540, 500, P.head, { f: 'serif', w: 900, size: 64, fill: st.primary, fit: 960 })}
 ${T(540, 555, P.sub, { size: 30, w: 600, fill: ink, ls: 3, fit: 940 })}
 ${T(540, 612, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${dateBlock(P, 680, st)}
 ${linesAt(P.lines, 1000, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1150, 44, { f: 'lora', it: true, w: 600, size: 30, fill: st.primary, fit: 900 })}
 <rect x="0" y="1260" width="1080" height="90" fill="${st.primary}"/>
 `
    },
  },
  {
    key: 'g-lich', name: 'Lịch tháng', note: 'Lịch tuần khoanh ngày nghỉ', generic: true, brand: { top: '#2c2a28', bottom: '#ffffff', topFit: 760, bottomY: 1310 },
    bg: (P) => styleOf(P).bg,
    render(P) {
      const st = styleOf(P)
      const ink = '#2c2a28'
      const hasCal = P.hasSpan && P.cal.days.length
      return `<rect width="1080" height="1350" fill="${st.bg}"/>
 ${emblem(P, 960, 110, 0.55)}
 ${T(540, 260, P.head, { f: 'serif', w: 900, size: 76, fill: st.primary, fit: 960 })}
 ${T(540, 330, P.sub, { size: 30, w: 600, fill: ink, ls: 3, fit: 940 })}
 ${T(540, 395, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${hasCal ? `${T(540, 470, P.calTitle, { size: 26, w: 700, fill: st.primary, ls: 6 })}
 <rect x="110" y="500" width="860" height="330" rx="20" fill="#fff" stroke="${st.soft}" stroke-width="2"/>
 ${calendar(P, { x0: 120, y0: 560, c: { head: ink, sun: st.primary, rule: st.soft, mark: st.primary, markText: '#fff', day: ink } })}
 ${T(540, 890, P.rangeText, { size: 30, w: 700, fill: ink, fit: 900 })}` : dateBlock(P, 520, st)}
 ${linesAt(P.lines, 960, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1120, 46, { f: 'lora', it: true, w: 600, size: 30, fill: st.primary, fit: 900 })}
 <rect x="0" y="1250" width="1080" height="100" fill="${st.primary}"/>
 `
    },
  },
]
