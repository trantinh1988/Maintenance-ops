// Mẫu Ngày Văn hóa Việt Nam 24/11 (5) — hoa văn, nón lá, đèn lồng, sen, trống đồng.
import { T, brand, lantern, linesAt, rowsTable, wish2 } from './kit'
import { conicalHat, drum, lotus, patternBand } from './motifs'
import { bigDates, dateCards } from './blocks'

const TERRA = '#b5532c'
const JADE = '#2f6b4f'
const INDIGO = '#23395b'
const GOLD = '#c49a2c'

export const CULTURE_TEMPLATES = [
  {
    key: 'cd-hoa-van', name: 'Hoa văn truyền thống', note: 'Nền kem, dải hoa văn đất nung, trống đồng chìm', bg: '#fbf3e6',
    render(P) {
      const ink = '#2c2420'
      const c = { bg: '#fff', stroke: TERRA, sw: 3, rx: 18, lab: TERRA, labText: '#fff', date: TERRA, text: ink, muted: '#7a6a5e', arrow: GOLD }
      return `<rect width="1080" height="1350" fill="#fbf3e6"/>
 <g opacity=".12">${drum(540, 560, 470, { face: '#fbf3e6', line: TERRA })}</g>
 ${patternBand(0, 80, '#fbf3e6', TERRA)}${patternBand(1270, 80, '#fbf3e6', TERRA)}
 ${T(540, 160, P.company, { size: 22, w: 700, fill: ink, ls: 6, fit: 900 })}
 ${T(540, 300, 'Ngày Văn hóa', { f: 'serif', w: 900, size: 104, fill: TERRA })}
 ${T(540, 400, 'Việt Nam', { f: 'script', w: 700, size: 96, fill: JADE })}
 ${T(540, 465, P.sub, { size: 28, w: 700, fill: ink, ls: 6, fit: 900 })}
 ${T(540, 525, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${dateCards(P, 600, c, { occ: { date: TERRA, text: ink } })}
 ${linesAt(P.lines, 930, 44, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 1100, 50, { f: 'gara', it: true, w: 600, size: 42, fill: JADE, fit: 900 })}
 ${T(540, 1235, P.tagline, { size: 20, fill: ink, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'cd-non-la', name: 'Nón lá', note: 'Nền xanh ngọc, hàng nón lá, chữ kem', bg: JADE,
    render(P) {
      const cream = '#f7efdc'
      return `<rect width="1080" height="1350" fill="${JADE}"/>
 <path d="M0 1050 C240 1000 520 1090 780 1030 C900 1004 1000 1010 1080 1030 L1080 1350 L0 1350 Z" fill="#245a41"/>
 ${conicalHat(200, 1180, 300)}${conicalHat(540, 1150, 360)}${conicalHat(880, 1185, 290)}
 ${T(540, 120, P.company, { size: 22, w: 700, fill: cream, ls: 6, fit: 900 })}
 ${T(540, 270, 'Ngày Văn hóa Việt Nam', { f: 'script', w: 700, size: 96, fill: '#f3d27a', fit: 960 })}
 ${T(540, 345, P.head, { size: 34, w: 700, fill: cream, ls: 5, fit: 940 })}
 ${T(540, 400, P.sub, { size: 28, w: 500, fill: '#f3d27a', ls: 4, fit: 900 })}
 ${T(540, 460, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.85, fit: 880 })}
 ${bigDates(P, 640, { big: cream, small: '#f3d27a' }, { size: 130 })}
 ${linesAt(P.lines, 780, 44, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 900, 50, { f: 'gara', it: true, w: 600, size: 42, fill: '#f3d27a', fit: 900 })}
 ${T(540, 1320, P.tagline, { size: 20, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'cd-den-long', name: 'Phố đèn lồng', note: 'Đêm chàm, đèn lồng nhiều màu', bg: INDIGO,
    render(P) {
      const cream = '#f7efdc'
      return `<rect width="1080" height="1350" fill="${INDIGO}"/>
 <path d="M0 60 Q540 160 1080 60" fill="none" stroke="#f3d27a" stroke-width="2" opacity=".6"/>
 ${lantern(120, 110, 0.75, '#d62828')}${lantern(300, 140, 0.6, '#f2a541', '#fff1c2')}${lantern(780, 140, 0.6, '#7b4fd6', '#f3d27a')}${lantern(960, 110, 0.75, '#1d9a8a', '#f3d27a')}${lantern(540, 160, 0.5, '#e05297', '#f3d27a')}
 ${T(540, 470, 'Ngày Văn hóa', { f: 'serif', w: 900, size: 96, fill: '#f3d27a' })}
 ${T(540, 560, 'Việt Nam', { f: 'script', w: 700, size: 92, fill: cream })}
 ${T(540, 625, P.sub, { size: 28, w: 600, fill: cream, ls: 6, fit: 900 })}
 ${T(540, 680, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.85, fit: 880 })}
 <rect x="150" y="720" width="780" height="88" rx="44" fill="none" stroke="#f3d27a" stroke-width="2"/>
 ${T(540, 776, P.hasSpan ? P.rangeText : (P.occasion ? `${P.occasion.dow}, ${P.occasion.full}` : ''), { size: 30, w: 600, fill: cream, fit: 720 })}
 ${linesAt(P.lines, 880, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 1040, 52, { f: 'gara', it: true, w: 600, size: 44, fill: '#f3d27a', fit: 900 })}
 ${T(540, 1230, P.company, { size: 24, w: 700, fill: '#f3d27a', ls: 5, fit: 900 })}${T(540, 1268, P.tagline, { size: 20, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'cd-sen', name: 'Đầm sen', note: 'Nền hồng nhạt, sen và lá sen', bg: '#fcf1ef',
    render(P) {
      const ink = '#2c2420'
      const c = { bg: '#fff', stroke: '#d9597e', sw: 3, rx: 24, lab: JADE, labText: '#fff', date: '#b33a62', text: ink, muted: '#7a6a5e', arrow: '#d9597e' }
      const leaves = [[120, 1240, 150], [380, 1290, 120], [700, 1280, 140], [960, 1235, 150]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.36}" fill="${JADE}"/><path d="M${x} ${y} L${x + r * 0.9} ${y - r * 0.12}" stroke="#245a41" stroke-width="4"/>`).join('')
      return `<rect width="1080" height="1350" fill="#fcf1ef"/>
 ${leaves}${lotus(260, 1200, 1.4)}${lotus(820, 1190, 1.6)}${lotus(560, 1250, 1)}
 ${T(540, 120, P.company, { size: 22, w: 700, fill: ink, ls: 6, fit: 900 })}
 ${T(540, 260, 'Ngày Văn hóa Việt Nam', { f: 'gara', it: true, w: 700, size: 92, fill: '#b33a62', fit: 960 })}
 ${T(540, 330, P.head, { size: 32, w: 700, fill: ink, ls: 4, fit: 940 })}
 ${T(540, 380, P.sub, { size: 28, w: 600, fill: JADE, ls: 4, fit: 900 })}
 ${T(540, 440, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${dateCards(P, 510, c, { occ: { date: '#b33a62', text: ink } })}
 ${linesAt(P.lines, 830, 44, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 970, 50, { f: 'gara', it: true, w: 600, size: 42, fill: JADE, fit: 900 })}`
    },
  },
  {
    key: 'cd-trang-trong', name: 'Trang trọng', note: 'Nền ngà, trống đồng nhỏ, bảng ngày', bg: '#fbf7f0',
    render(P) {
      const ink = '#2b2320'
      const rows = P.hasSpan
        ? [...P.dateRows, P.keyRow].filter(Boolean)
        : [['Ngày', P.occasion ? `${P.occasion.dow}, ${P.occasion.full}` : '', '']]
      return `<rect width="1080" height="1350" fill="#fbf7f0"/>
 <rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${INDIGO}" stroke-width="5"/><rect x="60" y="60" width="960" height="1230" fill="none" stroke="${GOLD}" stroke-width="1.5"/>
 ${drum(540, 210, 110, { face: INDIGO, line: '#f0cd85' })}
 ${T(540, 390, P.company, { size: 22, w: 700, fill: ink, ls: 6, fit: 880 })}
 ${T(540, 490, 'Thông báo', { f: 'gara', w: 700, size: 100, fill: INDIGO })}
 ${T(540, 550, P.head, { size: 32, w: 700, fill: ink, ls: 3, fit: 880 })}
 ${T(540, 600, P.sub, { f: 'gara', it: true, w: 600, size: 34, fill: GOLD, fit: 880 })}
 ${T(540, 655, P.greet, { size: 24, w: 500, fill: ink, op: 0.75, fit: 860 })}
 ${rowsTable(rows, { x: 200, right: 880, y: 720, gap: 120, c: { label: GOLD, value: ink, note: TERRA, rule: '#e6dccb' } })}
 ${T(540, 1090, P.aud === 'staff' ? P.dutyLine : P.note, { size: 23, w: 500, fill: ink, op: 0.75, fit: 860 })}
 ${wish2(P, 1155, 48, { f: 'gara', it: true, w: 600, size: 40, fill: INDIGO, fit: 860 })}
 ${brand(P, 540, 1250, 40, INDIGO)}`
    },
  },
]
