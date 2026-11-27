// Mẫu Giỗ Tổ Hùng Vương (5) — trống đồng, đền, núi Nghĩa Lĩnh cách điệu, cuộn thư.
import { T, brand, linesAt, mountains, rowsTable, star, wish2 } from './kit'
import { drum, patternBand, templeRoof } from './motifs'
import { bigDates, dateCards } from './blocks'

const BRONZE = '#7a3b16'
const GOLD = '#e3b35c'

export const HUNG_TEMPLATES = [
  {
    key: 'hung-trong-dong', name: 'Trống đồng', note: 'Mặt trống đồng lớn, nền giấy dó', bg: '#f5ead6',
    render(P) {
      const ink = '#3b2416'
      const c = { bg: '#fffaf0', stroke: BRONZE, sw: 3, rx: 20, lab: BRONZE, labText: '#fff', date: BRONZE, text: ink, muted: '#8a6a50', arrow: GOLD }
      return `<rect width="1080" height="1350" fill="#f5ead6"/>
 ${drum(540, 300, 250, { face: '#8a4f1f', line: '#f0cd85' })}
 ${T(540, 640, P.head, { f: 'serif', w: 900, size: 58, fill: '#7a2e12', fit: 960 })}
 ${T(540, 695, P.sub, { size: 28, w: 700, fill: BRONZE, ls: 6, fit: 900 })}
 ${T(540, 745, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${dateCards(P, 800, c, { h: 230 })}
 ${linesAt(P.lines, 1100, 44, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${T(540, 1215, P.wish.join(' '), { f: 'lora', it: true, size: 27, fill: '#7a2e12', fit: 940 })}
 <rect x="0" y="1260" width="1080" height="90" fill="${BRONZE}"/>
 ${T(540, 1315, [P.company, P.tagline].filter(Boolean).join('  ·  '), { size: 22, w: 600, fill: '#fff', ls: 2, fit: 960 })}`
    },
  },
  {
    key: 'hung-den', name: 'Mái đền', note: 'Nền đỏ son, mái đền vàng, chữ thư pháp', bg: '#8b1e1a',
    render(P) {
      const cream = '#fbead0'
      return `<rect width="1080" height="1350" fill="#8b1e1a"/>
 <circle cx="540" cy="330" r="300" fill="#9c2a22"/>
 ${templeRoof(540, 230, 720, GOLD, '#8b1e1a')}
 ${T(540, 110, P.company, { size: 22, w: 700, fill: GOLD, ls: 5, fit: 900 })}
 ${T(540, 590, 'Giỗ Tổ Hùng Vương', { f: 'script', w: 700, size: 104, fill: GOLD, fit: 960 })}
 ${T(540, 650, P.sub, { size: 28, w: 600, fill: cream, ls: 6, fit: 900 })}
 ${T(540, 705, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.85, fit: 880 })}
 ${bigDates(P, 860, { big: cream, small: GOLD }, { size: 120 })}
 <line x1="200" y1="960" x2="880" y2="960" stroke="${GOLD}" stroke-width="1.5" opacity=".6"/>${star(540, 960, 12, GOLD)}
 ${linesAt(P.lines, 1030, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 1180, 50, { f: 'script', w: 700, size: 42, fill: GOLD, fit: 900 })}
 ${T(540, 1300, P.tagline, { size: 22, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'hung-nui', name: 'Uống nước nhớ nguồn', note: 'Núi đồi xanh, bậc đá lên đền, trời sớm', bg: '#fbead6',
    render(P) {
      const ink = '#3b2416'
      const c = { bg: '#fff', stroke: '#2f6b4f', sw: 3, rx: 20, lab: '#2f6b4f', labText: '#fff', date: '#7a2e12', text: ink, muted: '#6b6b6b', arrow: '#c9962b' }
      return `<defs><linearGradient id="ann-hn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdf3e3"/><stop offset="1" stop-color="#f6d6b0"/></linearGradient></defs>
 <rect width="1080" height="1350" fill="url(#ann-hn)"/>
 ${T(540, 110, P.company, { size: 22, w: 700, fill: ink, ls: 5, fit: 900 })}
 ${T(540, 230, 'Uống nước nhớ nguồn', { f: 'script', w: 700, size: 88, fill: '#7a2e12' })}
 ${T(540, 310, P.head, { f: 'serif', w: 900, size: 52, fill: ink, fit: 960 })}
 ${T(540, 360, P.sub, { size: 26, w: 600, fill: '#2f6b4f', ls: 5, fit: 900 })}
 ${T(540, 410, P.greet, { f: 'lora', it: true, size: 24, fill: ink, op: 0.8, fit: 880 })}
 ${dateCards(P, 455, c, { h: 210 })}
 ${linesAt(P.lines, 725, 40, (i) => ({ size: i ? 24 : 28, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${mountains(980, [
    ['#9cc3a3', [[0, 30], [200, -20], [420, -90], [540, -120], [660, -90], [880, -20], [1080, 10]]],
    ['#5f9a76', [[0, 70], [260, 30], [540, -10], [820, 30], [1080, 60]]],
    ['#2f6b4f', [[0, 130], [300, 100], [540, 80], [780, 100], [1080, 120]]],
  ])}
 ${templeRoof(540, 836, 140, '#7a2e12', GOLD)}
 <path d="M540 1350 L520 1250 L556 1180 L530 1110 L548 1040 L536 980 L540 885" fill="none" stroke="#f6e7c9" stroke-width="7" stroke-dasharray="14 10"/>
 ${T(540, 1240, P.wish.join(' '), { f: 'lora', it: true, size: 26, fill: '#fff', fit: 940 })}
 ${T(540, 1305, P.tagline, { size: 22, fill: '#fff', ls: 2, op: 0.8 })}`
    },
  },
  {
    key: 'hung-cuon-thu', name: 'Cuộn thư', note: 'Cuộn giấy xưa trên nền nâu, ấn son', bg: '#4e2412',
    render(P) {
      const red = '#9b2318'
      const ink = '#3b2416'
      const rows = [...P.dateRows, P.keyRow].filter(Boolean)
      return `<rect width="1080" height="1350" fill="#4e2412"/>
 ${patternBand(0, 60, '#7a4426')}${patternBand(1290, 60, '#7a4426')}
 <rect x="130" y="150" width="820" height="1050" fill="#f4e4c1"/>
 <rect x="100" y="120" width="880" height="50" rx="25" fill="#c9a66b"/><rect x="100" y="1180" width="880" height="50" rx="25" fill="#c9a66b"/>
 <rect x="80" y="130" width="30" height="30" rx="8" fill="#7a4426"/><rect x="970" y="130" width="30" height="30" rx="8" fill="#7a4426"/>
 <rect x="80" y="1190" width="30" height="30" rx="8" fill="#7a4426"/><rect x="970" y="1190" width="30" height="30" rx="8" fill="#7a4426"/>
 ${T(500, 250, P.company, { size: 22, w: 700, fill: ink, ls: 5, fit: 560 })}
 ${T(540, 370, 'Thông báo', { f: 'gara', it: true, w: 600, size: 110, fill: red })}
 ${T(540, 440, P.head, { size: 34, w: 700, fill: ink, ls: 3, fit: 760 })}
 ${T(540, 490, P.sub, { f: 'gara', it: true, w: 600, size: 34, fill: '#8a5a2b', fit: 760 })}
 ${T(540, 550, P.greet, { f: 'lora', it: true, size: 24, fill: ink, op: 0.8, fit: 760 })}
 ${rowsTable(rows, { x: 200, right: 880, y: 620, gap: 120, c: { label: '#8a5a2b', value: ink, note: red, rule: '#e3cfa4' } })}
 ${T(540, 1000, P.aud === 'staff' ? P.dutyLine : P.note, { size: 23, w: 500, fill: ink, op: 0.8, fit: 760 })}
 ${wish2(P, 1060, 46, { f: 'gara', it: true, w: 600, size: 38, fill: red, fit: 640 })}
 <rect x="800" y="210" width="96" height="96" rx="8" fill="${red}" transform="rotate(-6 848 258)"/>
 ${T(848, 272, P.short || 'GB', { f: 'serif', w: 900, size: 34, fill: '#f4e4c1', fit: 80 })}`
    },
  },
  {
    key: 'hung-hoa-van', name: 'Hoa văn trang trọng', note: 'Nền ngà, dải hoa văn, trống đồng nhỏ', bg: '#fbf6ec',
    render(P) {
      const ink = '#2b2320'
      const c = { bg: '#fff', stroke: BRONZE, sw: 2, rx: 14, lab: BRONZE, labText: '#fff', date: '#7a2e12', text: ink, muted: '#8a6a50', arrow: GOLD }
      return `<rect width="1080" height="1350" fill="#fbf6ec"/>
 ${patternBand(0, 70, '#fbf6ec', BRONZE)}<rect x="0" y="1270" width="1080" height="80" fill="${BRONZE}"/>
 ${drum(540, 250, 120, { face: BRONZE, line: '#f0cd85' })}
 ${brand(P, 150, 130, 60, BRONZE)}
 ${T(540, 450, 'Thông báo', { f: 'gara', w: 700, size: 100, fill: '#7a2e12' })}
 ${T(540, 515, P.head, { size: 34, w: 700, fill: ink, ls: 3, fit: 900 })}
 ${T(540, 565, P.sub, { f: 'gara', it: true, w: 600, size: 36, fill: BRONZE, fit: 900 })}
 ${T(540, 625, P.greet, { size: 24, w: 500, fill: ink, op: 0.75, fit: 880 })}
 ${dateCards(P, 690, c, { h: 240 })}
 ${linesAt(P.lines, 1000, 44, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1150, 46, { f: 'gara', it: true, w: 600, size: 38, fill: '#7a2e12', fit: 900 })}
 ${T(540, 1320, [P.company, P.tagline].filter(Boolean).join('  ·  '), { size: 22, w: 600, fill: '#fbf6ec', ls: 2, fit: 960 })}`
    },
  },
]
