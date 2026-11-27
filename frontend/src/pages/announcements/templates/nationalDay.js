// Mẫu Quốc khánh 2/9 (5).
import { T, brand, calendar, firework, linesAt, sparkles, star, tear, wish2 } from './kit'
import { laurel, lotus, sunburst } from './motifs'
import { bigDates, dateCards } from './blocks'

const RED = '#c8102e'
const YELLOW = '#ffd23f'

export const NATIONAL_DAY_TEMPLATES = [
  {
    key: 'nd-sao-vang', name: 'Sao vàng tỏa sáng', note: 'Nền đỏ, tia nắng, sao vàng lớn, tờ lịch vàng', bg: RED,
    render(P) {
      const tc = { bg: '#fff8e0', band: YELLOW, ring: '#7a1010', bandText: '#b3121b', date: RED, dow: '#3b1a12' }
      const single = P.hasSpan && P.from.iso === P.to.iso
      return `<rect width="1080" height="1350" fill="${RED}"/>
 ${sunburst(540, 260, 900, YELLOW, 28, 0.1)}
 ${star(540, 260, 150, YELLOW)}
 ${T(540, 90, P.company, { size: 22, w: 700, fill: YELLOW, ls: 5, fit: 900 })}
 ${T(540, 530, 'QUỐC KHÁNH', { f: 'serif', w: 900, size: 116, fill: YELLOW })}
 ${T(540, 595, P.sub, { size: 30, w: 600, fill: '#fff', ls: 4, fit: 900 })}
 ${T(540, 650, P.greet, { f: 'lora', it: true, size: 26, fill: '#fff', op: 0.9, fit: 880 })}
 ${T(540, 715, 'THÔNG BÁO NGHỈ LỄ', { size: 32, w: 800, fill: '#fff', ls: 10 })}
 ${single ? tear(370, 770, 340, 290, 'Nghỉ ngày', P.from.dm, P.from.dow, tc)
    : tear(150, 770, 340, 290, 'Nghỉ từ ngày', P.from.dm, P.from.dow, tc) + tear(590, 770, 340, 290, 'Đến hết ngày', P.to.dm, P.to.dow, tc)}
 ${linesAt(P.lines, 1120, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 700, fill: '#fff', fit: 900 }))}
 ${T(540, 1255, P.wish.join(' '), { size: 27, w: 600, fill: YELLOW, fit: 940 })}
 ${T(540, 1310, P.tagline, { size: 20, fill: '#fff', ls: 2, op: 0.8 })}`
    },
  },
  {
    key: 'nd-co-dai', name: 'Dải cờ trên đầu', note: 'Nền trắng, dải cờ uốn lượn phía trên, huy hiệu bông lúa', bg: '#fffaf3',
    render(P) {
      const ink = '#1f2a44'
      const c = { bg: '#fff', stroke: RED, sw: 3, rx: 36, lab: RED, labText: '#fff', date: RED, text: ink, muted: '#6b6f7a', arrow: RED }
      return `<rect width="1080" height="1350" fill="#fffaf3"/>
 <path d="M0 0 L1080 0 L1080 230 C860 300 620 180 400 250 C230 300 100 260 0 290 Z" fill="${RED}"/>
 <path d="M0 290 C100 260 230 300 400 250 C620 180 860 300 1080 230 L1080 250 C860 320 620 200 400 270 C230 320 100 280 0 310 Z" fill="${YELLOW}" opacity=".85"/>
 ${star(170, 130, 70, YELLOW)}
 ${T(620, 120, P.company, { size: 24, w: 700, fill: '#fff', ls: 4, fit: 700 })}
 ${T(620, 175, 'THÔNG BÁO NGHỈ LỄ', { size: 34, w: 800, fill: YELLOW, ls: 8, fit: 700 })}
 ${laurel(540, 420, 90, '#c9962b')}${star(540, 420, 46, RED)}
 ${T(540, 590, P.head, { f: 'serif', w: 900, size: 72, fill: RED, fit: 960 })}
 ${T(540, 645, P.sub, { size: 30, w: 600, fill: ink, ls: 4, fit: 900 })}
 ${T(540, 700, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.85, fit: 880 })}
 ${dateCards(P, 770, c)}
 ${linesAt(P.lines, 1090, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${T(540, 1230, P.wish.join(' '), { f: 'lora', it: true, size: 27, fill: RED, fit: 940 })}
 ${T(540, 1300, P.tagline, { size: 20, fill: ink, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'nd-phao-hoa', name: 'Pháo hoa mừng Quốc khánh', note: 'Đêm đỏ thẫm, pháo hoa, «2/9» chữ lớn', bg: '#2a0b12',
    render(P) {
      const cream = '#fbeee0'
      return `<rect width="1080" height="1350" fill="#2a0b12"/>
 ${firework(180, 210, 120, YELLOW)}${firework(900, 180, 105, '#ff5a5f', 16)}${firework(980, 560, 70, YELLOW, 14)}${firework(100, 600, 64, '#ff5a5f', 12)}${firework(560, 120, 50, '#fff1a8', 12)}
 ${sparkles([[330, 330], [760, 320], [440, 200], [990, 400], [60, 430], [700, 240]], cream, 0.7)}
 ${T(540, 300, P.company, { size: 22, w: 700, fill: YELLOW, ls: 5, fit: 560 })}
 ${T(540, 580, '2/9', { f: 'serif', w: 900, size: 300, fill: YELLOW })}
 ${T(540, 660, 'MỪNG QUỐC KHÁNH', { size: 46, w: 800, fill: cream, ls: 10 })}
 ${T(540, 715, P.sub, { size: 28, w: 600, fill: YELLOW, ls: 3, fit: 900 })}
 ${T(540, 770, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.85, fit: 880 })}
 <rect x="150" y="810" width="780" height="88" rx="44" fill="${RED}"/>
 ${T(540, 866, P.rangeText, { size: 30, w: 700, fill: '#fff', fit: 720 })}
 ${linesAt(P.lines, 970, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 1130, 50, { f: 'lora', it: true, w: 600, size: 32, fill: YELLOW, fit: 900 })}
 ${T(540, 1290, P.tagline, { size: 22, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'nd-lich', name: 'Lịch nghỉ lễ', note: 'Lịch tuần khoanh ngày nghỉ, đầu trang đỏ có sao', bg: '#fff8f0',
    render(P) {
      const ink = '#2c2a28'
      return `<rect width="1080" height="1350" fill="#fff8f0"/>
 <rect x="0" y="0" width="1080" height="330" fill="${RED}"/>
 ${sunburst(940, 110, 400, YELLOW, 20, 0.12)}
 ${star(940, 110, 64, YELLOW)}
 ${T(90, 100, P.company, { size: 24, w: 700, fill: '#fff', ls: 4, anchor: 'start', fit: 700 })}
 ${T(90, 215, 'Lịch nghỉ lễ', { f: 'script', w: 700, size: 96, fill: YELLOW, anchor: 'start' })}
 ${T(90, 285, P.head, { size: 34, w: 800, fill: '#fff', ls: 4, anchor: 'start', fit: 760 })}
 ${T(540, 400, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${T(540, 470, P.calTitle, { size: 26, w: 700, fill: RED, ls: 6 })}
 <rect x="110" y="500" width="860" height="330" rx="20" fill="#fff" stroke="#f0d6c8" stroke-width="2"/>
 ${calendar(P, { x0: 120, y0: 560, c: { head: ink, sun: RED, rule: '#f0d6c8', mark: RED, markText: '#fff', day: ink } })}
 ${T(540, 890, P.rangeText, { size: 30, w: 700, fill: ink, fit: 900 })}
 ${linesAt(P.lines, 950, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1115, 46, { f: 'lora', it: true, w: 600, size: 30, fill: RED, fit: 900 })}
 <rect x="0" y="1250" width="1080" height="100" fill="${RED}"/>
 ${T(540, 1310, P.sub, { size: 24, w: 700, fill: YELLOW, ls: 4, fit: 960 })}`
    },
  },
  {
    key: 'nd-sen-co', name: 'Sen và cờ', note: 'Nền ngà, hoa sen, cột cờ, chữ trang trọng', bg: '#fbf6ee',
    render(P) {
      const ink = '#2b2320'
      return `<rect width="1080" height="1350" fill="#fbf6ee"/>
 <path d="M900 1240 L900 140" stroke="#6b4a2b" stroke-width="7"/>
 <path d="M903 140 C960 120 1010 165 1070 145 L1070 265 C1010 285 960 240 903 260 Z" fill="${RED}"/>${star(985, 203, 28, YELLOW)}
 ${brand(P, 160, 120, 70, RED)}
 ${T(470, 300, 'Thông báo', { f: 'gara', w: 700, size: 110, fill: RED })}
 ${T(470, 370, P.head, { size: 34, w: 700, fill: ink, ls: 3, fit: 760 })}
 ${T(470, 420, P.sub, { f: 'gara', it: true, w: 600, size: 36, fill: '#c9962b', fit: 760 })}
 ${T(470, 480, P.greet, { size: 24, w: 500, fill: ink, op: 0.75, fit: 760 })}
 ${bigDates(P, 650, { big: RED, small: ink }, { size: 110, cx: 470, spread: 200 })}
 ${P.lines.map((l, i) => T(470, 800 + i * 44, l, { size: i ? 25 : 29, w: i ? 400 : 600, fill: ink, fit: 760 })).join('')}
 ${P.wish.map((l, i) => T(470, 960 + i * 48, l, { f: 'gara', it: true, w: 600, size: 40, fill: RED, fit: 760 })).join('')}
 ${lotus(470, 1170, 1.5)}
 ${lotus(250, 1210, 0.9, '#f2a7bc', '#e07898')}${lotus(700, 1215, 0.8, '#f2a7bc', '#e07898')}
 <rect x="0" y="1260" width="1080" height="90" fill="#2f6b4f"/>
 ${T(540, 1315, [P.company, P.tagline].filter(Boolean).join('  ·  '), { size: 22, w: 600, fill: '#fff', ls: 2, fit: 960 })}`
    },
  },
]
