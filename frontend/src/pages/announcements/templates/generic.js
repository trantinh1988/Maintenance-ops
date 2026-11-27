// 3 mẫu dùng chung cho mọi dịp — màu và huy hiệu theo dịp (THEME_STYLE). Dịp không có ngày nghỉ (27/7, 24/11 chưa
// khai báo) thì thay hai thẻ ngày bằng ngày kỷ niệm.
import { T, brand, calendar, card, firework, linesAt, star, wish2 } from './kit'

export const THEME_STYLE = {
  new_year: { primary: '#1d4fa3', accent: '#d4a017', bg: '#f6f8fc', soft: '#dde6f5', emblem: 'firework' },
  tet: { primary: '#a3161a', accent: '#d4a017', bg: '#fffaf1', soft: '#f3dfc4', emblem: 'star' },
  hung: { primary: '#8a3b12', accent: '#c9962b', bg: '#fbf5ea', soft: '#efdcc0', emblem: 'drum' },
  reunify: { primary: '#c8102e', accent: '#f2b705', bg: '#fffaf2', soft: '#f6dcd0', emblem: 'star' },
  martyrs: { primary: '#7a1c1c', accent: '#b8892e', bg: '#faf6f0', soft: '#ead9c8', emblem: 'star' },
  national_day: { primary: '#c8102e', accent: '#f2b705', bg: '#fffaf2', soft: '#f6dcd0', emblem: 'star' },
  culture_day: { primary: '#2f6b4f', accent: '#c49a2c', bg: '#f7f6ef', soft: '#dbe6d6', emblem: 'lotus' },
  team_building: { primary: '#0b6e8a', accent: '#f2a541', bg: '#f2f9fb', soft: '#d3ebf1', emblem: 'logo' },
  custom: { primary: '#1f3b73', accent: '#c49a2c', bg: '#f8f8f6', soft: '#dfe3ec', emblem: 'logo' },
}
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
  if (st.emblem === 'logo') return brand(P, cx, cy, 110 * s, st.primary)
  if (st.emblem === 'firework') {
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

/** Khối ngày: hai thẻ nếu có kỳ nghỉ, không thì ngày kỷ niệm chữ lớn. */
function dateBlock(P, y, st) {
  if (!P.hasSpan) {
    const occ = P.occasion
    if (!occ) return ''
    return T(540, y + 130, occ.dm, { f: 'serif', w: 900, size: 170, fill: st.primary })
      + T(540, y + 200, `${occ.dow}, ${occ.full}`, { size: 32, w: 600, fill: '#3a3a3a' })
  }
  const cc = { bg: '#fff', stroke: st.primary, sw: 3, rx: 28, lab: st.primary, labText: '#fff', date: st.primary, text: '#2b2b2b', muted: '#6b6b6b' }
  return card({ x: 110, y, w: 390, h: 250, label: 'NGHỈ TỪ NGÀY', date: P.from.dm, dow: P.from.dow, extra: P.from.x, c: cc })
    + card({ x: 580, y, w: 390, h: 250, label: 'ĐẾN HẾT NGÀY', date: P.to.dm, dow: P.to.dow, extra: P.to.x, c: cc })
    + `<circle cx="540" cy="${y + 125}" r="30" fill="${st.accent}"/><path d="M530 ${y + 110} L548 ${y + 125} L530 ${y + 140}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
}

export const GENERIC_TEMPLATES = [
  {
    key: 'g-trang-trong', name: 'Trang trọng', note: 'Khung kép, huy hiệu theo dịp, bảng ngày', generic: true,
    bg: (P) => styleOf(P).bg,
    render(P) {
      const st = styleOf(P)
      const ink = '#2b2320'
      const rows = P.hasSpan ? [['Nghỉ từ', `${P.from.dow}, ${P.from.full}`], ['Đến hết', `${P.to.dow}, ${P.to.full}`], P.keyRow].filter(Boolean) : []
      const tbl = rows.map((r, i) => {
        const yy = 720 + i * 92
        return T(470, yy, r[0], { f: 'gara', it: true, w: 600, size: 38, fill: st.primary, anchor: 'end' })
          + T(510, yy, r[1], { f: 'gara', w: 700, size: 44, fill: ink, anchor: 'start', fit: 480 })
          + `<line x1="200" y1="${yy + 30}" x2="880" y2="${yy + 30}" stroke="${st.soft}" stroke-width="1.5"/>`
      }).join('')
      return `<rect width="1080" height="1350" fill="${st.bg}"/>
 <rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${st.primary}" stroke-width="6"/><rect x="62" y="62" width="956" height="1226" fill="none" stroke="${st.accent}" stroke-width="2"/>
 ${emblem(P, 540, 190)}
 ${T(540, 330, P.company, { size: 24, w: 700, fill: ink, ls: 6, fit: 880 })}
 ${T(540, 440, 'Thông báo', { f: 'gara', w: 700, size: 104, fill: st.primary })}
 ${T(540, 505, P.head, { size: 32, w: 700, fill: ink, ls: 3, fit: 880 })}
 ${T(540, 555, P.sub, { f: 'gara', it: true, w: 600, size: 36, fill: st.accent, fit: 880 })}
 ${T(540, 625, P.greet, { size: 24, w: 500, fill: ink, ls: 1, op: 0.75, fit: 860 })}
 ${P.hasSpan ? tbl : dateBlock(P, 620, st)}
 ${T(540, 1010, P.hasSpan ? (P.aud === 'staff' ? P.dutyLine : P.note) : P.lines[0], { size: 24, w: 500, fill: ink, op: 0.75, fit: 860 })}
 ${wish2(P, 1090, 50, { f: 'gara', it: true, w: 600, size: 42, fill: st.primary, fit: 860 })}
 ${T(540, 1250, P.tagline, { size: 20, fill: ink, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'g-the-ngay', name: 'Hai thẻ ngày', note: 'Dải màu đầu và chân, hai thẻ ngày nghỉ', generic: true,
    bg: (P) => styleOf(P).bg,
    render(P) {
      const st = styleOf(P)
      const ink = '#22252b'
      return `<rect width="1080" height="1350" fill="${st.bg}"/>
 <rect x="0" y="0" width="1080" height="250" fill="${st.primary}"/>
 <path d="M0 250 C300 300 780 200 1080 260 L1080 230 C780 170 300 270 0 220 Z" fill="${st.accent}"/>
 ${T(540, 100, P.company, { size: 26, w: 700, fill: '#fff', ls: 5, fit: 940 })}
 ${T(540, 180, 'THÔNG BÁO', { f: 'serif', w: 900, size: 76, fill: '#fff', ls: 6 })}
 ${emblem(P, 540, 370, 0.8)}
 ${T(540, 500, P.head, { f: 'serif', w: 900, size: 64, fill: st.primary, fit: 960 })}
 ${T(540, 555, P.sub, { size: 30, w: 600, fill: ink, ls: 3, fit: 940 })}
 ${T(540, 612, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${dateBlock(P, 680, st)}
 ${linesAt(P.lines, 1000, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1150, 44, { f: 'lora', it: true, w: 600, size: 30, fill: st.primary, fit: 900 })}
 <rect x="0" y="1260" width="1080" height="90" fill="${st.primary}"/>
 ${T(540, 1315, P.tagline || P.company, { size: 22, w: 600, fill: '#fff', ls: 2, fit: 960 })}`
    },
  },
  {
    key: 'g-lich', name: 'Lịch tháng', note: 'Lịch tuần khoanh ngày nghỉ', generic: true,
    bg: (P) => styleOf(P).bg,
    render(P) {
      const st = styleOf(P)
      const ink = '#2c2a28'
      const hasCal = P.hasSpan && P.cal.days.length
      return `<rect width="1080" height="1350" fill="${st.bg}"/>
 ${T(90, 110, P.company, { size: 24, w: 700, fill: ink, ls: 4, anchor: 'start', fit: 700 })}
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
 ${T(540, 1310, P.tagline || P.company, { size: 22, w: 600, fill: '#fff', ls: 2, fit: 960 })}`
    },
  },
]
