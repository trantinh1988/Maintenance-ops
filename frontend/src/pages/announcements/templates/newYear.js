// Mẫu Tết Dương lịch (5).
import { T, brand, firework, footer, linesAt, rowsTable, sparkles, wish2 } from './kit'
import { clockFace, confetti } from './motifs'
import { dateCards } from './blocks'

export const NEW_YEAR_TEMPLATES = [
  {
    key: 'ny-giao-thua', name: 'Đêm giao thừa', note: 'Nền đêm, pháo hoa, năm mới chữ lớn', bg: '#0d1b3d',
    render(P) {
      const g = '#f5c451'
      const cream = '#f4efe4'
      return `<rect width="1080" height="1350" fill="#0d1b3d"/>
 ${firework(170, 200, 120, g)}${firework(910, 170, 100, '#f27a8a', 16)}${firework(990, 520, 70, '#8fd3ff', 14)}${firework(90, 560, 60, g, 12)}${firework(560, 110, 55, '#8fd3ff', 12)}
 ${sparkles([[330, 300], [760, 330], [430, 180], [990, 380], [60, 400], [690, 220]], cream, 0.7)}
 ${T(540, 260, P.company, { size: 24, w: 700, fill: g, ls: 6, fit: 520 })}
 ${T(540, 330, P.greet, { f: 'lora', it: true, size: 28, fill: cream, op: 0.85, fit: 860 })}
 ${T(540, 590, String(P.year), { f: 'serif', w: 900, size: 280, fill: g })}
 ${T(540, 670, 'CHÚC MỪNG NĂM MỚI', { size: 44, w: 800, fill: cream, ls: 12 })}
 ${T(540, 730, P.head, { size: 30, w: 600, fill: g, ls: 6, fit: 900 })}
 <rect x="150" y="770" width="780" height="88" rx="44" fill="none" stroke="${g}" stroke-width="2"/>
 ${T(540, 826, P.rangeText, { size: 30, w: 600, fill: cream, fit: 720 })}
 ${linesAt(P.lines, 930, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 1090, 52, { f: 'lora', it: true, w: 600, size: 34, fill: g, fit: 900 })}
 ${T(540, 1250, P.tagline, { size: 22, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'ny-hoa-giay', name: 'Hoa giấy', note: 'Nền sáng, hoa giấy nhiều màu, năm mới màu đỏ', bg: '#fffdf8',
    render(P) {
      const red = '#c8102e'
      const ink = '#22252b'
      const c = { bg: '#fff', stroke: red, sw: 3, rx: 28, lab: red, labText: '#fff', date: red, text: ink, muted: '#6b6b6b', arrow: '#c9962b' }
      return `<rect width="1080" height="1350" fill="#fffdf8"/>
 ${confetti(7, ['#c8102e', '#f2b705', '#1d9a8a', '#3a6fd8', '#f27a8a'], [30, 30, 1050, 520], 46)}
 ${T(540, 120, P.company, { size: 24, w: 700, fill: ink, ls: 5, fit: 880 })}
 ${T(540, 410, String(P.year), { size: 230, w: 800, fill: red, ls: 6 })}
 ${T(540, 500, 'Chúc Mừng Năm Mới', { f: 'script', w: 700, size: 76, fill: '#c9962b' })}
 ${T(540, 580, P.head, { size: 38, w: 700, fill: ink, ls: 4, fit: 940 })}
 ${T(540, 630, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${dateCards(P, 700, c)}
 ${linesAt(P.lines, 1020, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${T(540, 1170, P.wish.join(' '), { f: 'lora', it: true, size: 28, fill: red, fit: 940 })}
 <rect x="0" y="1250" width="1080" height="100" fill="${red}"/>
 ${T(540, 1310, P.tagline || P.company, { size: 22, w: 600, fill: '#fff', ls: 2, fit: 960 })}`
    },
  },
  {
    key: 'ny-dong-ho', name: 'Đồng hồ nửa đêm', note: 'Mặt đồng hồ chỉ 12 giờ, xanh đậm và vàng', bg: '#13294b',
    render(P) {
      const g = '#e8c06a'
      const cream = '#f4efe4'
      return `<rect width="1080" height="1350" fill="#13294b"/>
 <circle cx="540" cy="400" r="250" fill="none" stroke="${g}" stroke-width="2" opacity=".35"/>
 <circle cx="540" cy="400" r="290" fill="none" stroke="${g}" stroke-width="1" opacity=".2"/>
 ${clockFace(540, 400, 200, { face: '#f8f4ea', ring: '#13294b', hand: '#13294b', accent: '#c8102e' })}
 ${T(540, 120, P.company, { size: 22, w: 700, fill: g, ls: 5, fit: 900 })}
 ${T(540, 680, P.head, { f: 'serif', w: 900, size: 60, fill: cream, fit: 960 })}
 ${T(540, 735, P.sub, { size: 30, w: 700, fill: g, ls: 10, fit: 900 })}
 ${T(540, 790, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.85, fit: 880 })}
 <rect x="150" y="830" width="780" height="88" rx="12" fill="${g}"/>
 ${T(540, 886, P.rangeText, { size: 30, w: 700, fill: '#13294b', fit: 720 })}
 ${linesAt(P.lines, 990, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 1140, 50, { f: 'lora', it: true, w: 600, size: 32, fill: g, fit: 900 })}
 ${T(540, 1290, P.tagline, { size: 22, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'ny-lich-to', name: 'Tờ lịch đầu năm', note: 'Tờ lịch 1 tháng 1 lớn, nền giấy', bg: '#f3efe7',
    render(P) {
      const red = '#c8102e'
      const ink = '#2a2622'
      const occ = P.occasion || { dow: '', dm: '01/01' }
      return `<rect width="1080" height="1350" fill="#f3efe7"/>
 ${T(540, 110, P.company, { size: 24, w: 700, fill: ink, ls: 5, fit: 900 })}
 <rect x="250" y="190" width="580" height="540" rx="26" fill="#fff"/>
 <path d="M250 216 Q250 190 276 190 L804 190 Q830 190 830 216 L830 330 L250 330 Z" fill="${red}"/>
 <circle cx="390" cy="186" r="16" fill="none" stroke="${ink}" stroke-width="7"/><circle cx="690" cy="186" r="16" fill="none" stroke="${ink}" stroke-width="7"/>
 ${T(540, 282, `THÁNG 1 · ${P.year}`, { size: 44, w: 800, fill: '#fff', ls: 6 })}
 ${T(540, 590, '01', { f: 'serif', w: 900, size: 290, fill: red })}
 ${T(540, 680, occ.dow, { f: 'lora', it: true, w: 600, size: 40, fill: ink })}
 ${T(540, 830, P.head, { f: 'serif', w: 900, size: 58, fill: red, fit: 960 })}
 ${T(540, 885, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${T(540, 945, P.rangeText, { size: 30, w: 700, fill: ink, fit: 920 })}
 ${linesAt(P.lines, 1005, 44, (i) => ({ size: i ? 26 : 29, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${T(540, 1170, P.wish.join(' '), { f: 'lora', it: true, size: 28, fill: red, fit: 940 })}
 ${footer(P, 1255, ink, '#7a746b')}`
    },
  },
  {
    key: 'ny-vang-den', name: 'Vàng đen sang trọng', note: 'Nền đen, khung vàng, năm mới viền chữ', bg: '#141414',
    render(P) {
      const g = '#d4af5a'
      const rows = [...P.dateRows, P.keyRow].filter(Boolean)
      return `<rect width="1080" height="1350" fill="#141414"/>
 <rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${g}" stroke-width="3"/>
 <rect x="58" y="58" width="964" height="1234" fill="none" stroke="${g}" stroke-width="1" opacity=".6"/>
 ${brand(P, 540, 140, 80, g)}
 ${T(540, 420, String(P.year), { f: 'serif', w: 900, size: 260, fill: 'none', stroke: g, sw: 3 })}
 ${T(540, 520, 'Thông báo', { f: 'gara', it: true, w: 600, size: 84, fill: '#f3ead2' })}
 ${T(540, 580, P.head, { size: 32, w: 700, fill: g, ls: 6, fit: 900 })}
 ${T(540, 640, P.greet, { f: 'lora', it: true, size: 26, fill: '#f3ead2', op: 0.8, fit: 860 })}
 ${rowsTable(rows, { x: 200, right: 880, y: 700, gap: 120, c: { label: g, value: '#f3ead2', note: g, rule: '#3a352b' } })}
 ${T(540, 1080, P.aud === 'staff' ? P.dutyLine : P.note, { size: 24, w: 500, fill: '#f3ead2', op: 0.75, fit: 860 })}
 ${wish2(P, 1150, 50, { f: 'gara', it: true, w: 600, size: 42, fill: g, fit: 860 })}
 ${T(540, 1265, P.company, { size: 20, w: 700, fill: g, ls: 5, op: 0.8, fit: 860 })}`
    },
  },
]

