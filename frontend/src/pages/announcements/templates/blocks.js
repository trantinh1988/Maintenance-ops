// Khối dùng chung của mẫu GĐ2: ngày nghỉ (hai thẻ / một ngày / ngày kỷ niệm) và 3 bố cục ảnh nền.
import { T, arrowDot, brand, card, linesAt, wish2 } from './kit'
import { THEME_STYLE } from './themeStyle'
import { photoLayer } from './motifs'

export const sameDay = (P) => P.hasSpan && P.from.iso && P.from.iso === P.to.iso

/**
 * Thẻ ngày nghỉ: hai thẻ (Nghỉ từ / Đến hết), một thẻ rộng khi nghỉ đúng một ngày, hoặc ngày kỷ niệm chữ lớn
 * khi dịp không có ngày nghỉ. c = màu thẻ (như card()); occ = { date, text } màu chữ ngày kỷ niệm.
 */
export function dateCards(P, y, c, { h = 250, occ = {} } = {}) {
  if (!P.hasSpan) {
    if (!P.occasion) return ''
    return T(540, y + 140, P.occasion.dm, { f: 'serif', w: 900, size: 170, fill: occ.date || c.date })
      + T(540, y + 205, `${P.occasion.dow}, ${P.occasion.full}`, { size: 32, w: 600, fill: occ.text || c.text })
  }
  if (sameDay(P)) {
    return card({ x: 290, y, w: 500, h, label: 'NGHỈ NGÀY', date: P.from.full, dow: P.from.dow, extra: P.from.x, c: { ...c, dateSize: 84 } })
  }
  return card({ x: 110, y, w: 390, h, label: 'NGHỈ TỪ NGÀY', date: P.from.dm, dow: P.from.dow, extra: P.from.x, c })
    + card({ x: 580, y, w: 390, h, label: 'ĐẾN HẾT NGÀY', date: P.to.dm, dow: P.to.dow, extra: P.to.x, c })
    + arrowDot(540, y + h / 2, c.arrow || c.lab, c.arrowInk || '#fff')
}

/** Ngày chữ lớn không khung: «05/02 → 10/02» hoặc một ngày. col = { big, small }; cx / spread = tâm và khoảng cách hai ngày. */
export function bigDates(P, y, col, { f = 'serif', size = 130, cx = 540, spread = 230 } = {}) {
  const sub = (x, text, fit = 420) => T(x, y + 58, text, { size: 26, w: 500, fill: col.small, fit })
  if (!P.hasSpan) {
    if (!P.occasion) return ''
    return T(cx, y, P.occasion.dm, { f, w: 900, size, fill: col.big }) + sub(cx, `${P.occasion.dow}, ${P.occasion.full}`, 800)
  }
  if (sameDay(P)) {
    return T(cx, y, P.from.dm, { f, w: 900, size, fill: col.big })
      + sub(cx, [P.from.dow, P.from.x, 'nghỉ 1 ngày'].filter(Boolean).join(' · '), 800)
  }
  const left = cx - spread
  const right = cx + spread
  return T(left, y, P.from.dm, { f, w: 900, size, fill: col.big, fit: spread * 1.7 })
    + T(right, y, P.to.dm, { f, w: 900, size, fill: col.big, fit: spread * 1.7 })
    + T(cx, y - size * 0.3, '→', { size: size * 0.45, w: 700, fill: col.small })
    + sub(left, [P.from.dow, P.from.x].filter(Boolean).join(' · '), spread * 1.8)
    + sub(right, [P.to.dow, P.to.x].filter(Boolean).join(' · '), spread * 1.8)
}

const styleOf = (P) => THEME_STYLE[P.theme] || THEME_STYLE.custom

/** Mẫu «Ảnh nền»: có ở mọi dịp, dùng ảnh nền tải lên của thông báo. */
export const PHOTO_TEMPLATES = [
  {
    key: 'ph-the', name: 'Ảnh nền · thẻ trắng', note: 'Ảnh phủ kín, thông tin trên thẻ trắng phía dưới', photo: true,
    bg: (P) => styleOf(P).primary,
    render(P) {
      const st = styleOf(P)
      const ink = '#22252b'
      const c = { bg: '#fff', stroke: st.primary, sw: 3, rx: 24, lab: st.primary, labText: '#fff', date: st.primary, text: ink, muted: '#6b6b6b', arrow: st.accent }
      return `${photoLayer(P, { fallback: [st.primary, '#1f2430'] })}
 ${brand(P, 540, 110, 80, '#fff')}
 ${T(540, 260, 'THÔNG BÁO', { size: 36, w: 700, fill: '#fff', ls: 14 })}
 ${T(540, 350, P.head, { f: 'serif', w: 900, size: 72, fill: '#fff', fit: 960 })}
 ${T(540, 410, P.sub, { size: 30, w: 600, fill: '#fff', ls: 3, op: 0.92, fit: 940 })}
 <rect x="50" y="500" width="980" height="800" rx="36" fill="#fff" opacity=".96"/>
 ${T(540, 570, P.greet, { f: 'lora', it: true, size: 28, fill: ink, op: 0.85, fit: 900 })}
 ${dateCards(P, 630, { ...c, dateSize: 92 }, { h: 230 })}
 ${linesAt(P.lines, 950, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1110, 46, { f: 'lora', it: true, w: 600, size: 30, fill: st.primary, fit: 900 })}
 ${T(540, 1250, [P.company, P.tagline].filter(Boolean).join('  ·  '), { size: 22, w: 600, fill: ink, ls: 2, op: 0.7, fit: 920 })}`
    },
  },
  {
    key: 'ph-dai', name: 'Ảnh nền · dải màu', note: 'Ảnh nửa trên, dải màu của dịp nửa dưới', photo: true,
    bg: (P) => styleOf(P).primary,
    render(P) {
      const st = styleOf(P)
      const c = { bg: '#fff', rx: 20, lab: st.accent, labText: '#1d1d1d', date: st.primary, text: '#22252b', muted: '#6b6b6b', arrow: st.accent, arrowInk: '#1d1d1d' }
      return `<rect width="1080" height="1350" fill="${st.primary}"/>
 ${photoLayer(P, { h: 620, fallback: [st.soft, st.primary] })}
 <path d="M0 560 C300 640 780 520 1080 600 L1080 680 L0 680 Z" fill="${st.primary}"/>
 ${T(80, 100, P.company, { size: 24, w: 700, fill: '#fff', ls: 4, anchor: 'start', fit: 900 })}
 ${T(540, 470, P.head, { f: 'serif', w: 900, size: 76, fill: '#fff', fit: 960 })}
 ${T(540, 540, P.sub, { size: 30, w: 700, fill: st.accent, ls: 4, fit: 940 })}
 ${T(540, 690, P.greet, { f: 'lora', it: true, size: 28, fill: '#fff', op: 0.9, fit: 900 })}
 ${dateCards(P, 750, c, { h: 230, occ: { date: '#fff', text: '#fff' } })}
 ${linesAt(P.lines, 1060, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: '#fff', fit: 900 }))}
 ${T(540, 1215, P.wish.join(' '), { f: 'lora', it: true, size: 28, fill: st.accent, fit: 940 })}
 ${T(540, 1295, P.tagline, { size: 22, fill: '#fff', ls: 2, op: 0.75 })}`
    },
  },
  {
    key: 'ph-toan', name: 'Ảnh nền · toàn ảnh', note: 'Ảnh phủ kín, lớp tối, chữ trắng canh giữa', photo: true,
    bg: () => '#111',
    render(P) {
      const st = styleOf(P)
      return `${photoLayer(P, { fallback: ['#3a3f4b', '#121418'] })}
 <rect x="48" y="48" width="984" height="1254" fill="none" stroke="#fff" stroke-width="2" opacity=".55"/>
 ${T(540, 160, P.company, { size: 26, w: 700, fill: '#fff', ls: 6, fit: 900 })}
 ${T(540, 300, 'Thông báo', { f: 'gara', it: true, w: 600, size: 110, fill: '#fff' })}
 ${T(540, 385, P.head, { size: 40, w: 700, fill: '#fff', ls: 5, fit: 940 })}
 ${T(540, 440, P.sub, { size: 28, w: 500, fill: st.accent, ls: 3, fit: 940 })}
 ${T(540, 510, P.greet, { f: 'lora', it: true, size: 28, fill: '#fff', op: 0.9, fit: 900 })}
 ${bigDates(P, 700, { big: '#fff', small: '#f1f1f1' }, { size: 140 })}
 <line x1="240" y1="820" x2="840" y2="820" stroke="#fff" stroke-width="1.5" opacity=".6"/>
 ${linesAt(P.lines, 890, 46, (i) => ({ size: i ? 27 : 31, w: i ? 400 : 600, fill: '#fff', fit: 920 }))}
 ${wish2(P, 1080, 52, { f: 'gara', it: true, w: 600, size: 44, fill: '#fff', fit: 920 })}
 ${T(540, 1250, P.tagline, { size: 22, fill: '#fff', ls: 2, op: 0.75 })}`
    },
  },
]
