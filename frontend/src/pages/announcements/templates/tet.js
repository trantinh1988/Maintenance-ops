// Mẫu Tết Nguyên đán (5) — người dùng duyệt bản xem thử 2026-11-27.
import {
  T, arrowDot, blossom, branch, brand, bud, calendar, card, firework, footer, lantern, linesAt, rowsTable, sparkles, star, wish2,
} from './kit'

export const TET_TEMPLATES = [
  {
    key: 'tet-doi', name: 'Câu đối đỏ', note: 'Nền đỏ, khung kép vàng, mai vàng hai góc', bg: '#9b1c1c',
    render(P) {
      const g = '#e9bd5e'
      const cream = '#fff3dc'
      const cc = { bg: cream, stroke: g, sw: 3, lab: g, labText: '#7a1212', date: '#a3161a', text: '#4a1a12', muted: '#7d5a45' }
      return `<rect width="1080" height="1350" fill="#9b1c1c"/>
 <rect x="36" y="36" width="1008" height="1278" fill="none" stroke="${g}" stroke-width="4"/>
 <rect x="54" y="54" width="972" height="1242" fill="none" stroke="${g}" stroke-width="1.5" opacity=".8"/>
 ${[[54, 54], [1026, 54], [54, 1296], [1026, 1296]].map(([x, y]) => `<rect x="${x - 12}" y="${y - 12}" width="24" height="24" transform="rotate(45 ${x} ${y})" fill="${g}"/>`).join('')}
 <g transform="translate(36 36) scale(0.75) translate(-36 -36)">${branch('M60 330 C140 260 200 210 330 170 M150 262 C170 220 170 190 200 150', 9, '#4a240b', [blossom(330, 170, 34, '#f7c948'), blossom(250, 205, 28, '#f7c948', '#b3121b', 20), blossom(200, 150, 24, '#f7c948', '#b3121b', 40), blossom(120, 290, 30, '#f7c948', '#b3121b', 10), bud(290, 150, 14, '#f7c948')])}</g>
 ${branch('M1026 1010 C990 1040 960 1062 912 1080', 9, '#4a240b', [blossom(990, 1040, 30, '#f7c948', '#b3121b', 15), blossom(940, 1066, 24, '#f7c948', '#b3121b', 30), bud(908, 1084, 12, '#f7c948')])}
 ${brand(P, 540, 135, 100, g)}
 ${T(540, 232, P.greet, { f: 'lora', it: true, size: 30, fill: cream, fit: 600 })}
 ${T(540, 330, 'THÔNG BÁO', { f: 'serif', w: 900, size: 104, fill: g, ls: 4 })}
 ${T(540, 415, P.head, { f: 'serif', w: 700, size: 62, fill: cream, fit: 900 })}
 ${T(540, 478, P.sub, { size: 28, w: 600, fill: g, ls: 10, fit: 880 })}
 ${card({ x: 120, y: 570, w: 380, h: 270, label: 'NGHỈ TỪ NGÀY', date: P.from.dm, dow: P.from.dow, extra: P.from.x, c: cc })}
 ${card({ x: 580, y: 570, w: 380, h: 270, label: 'ĐẾN HẾT NGÀY', date: P.to.dm, dow: P.to.dow, extra: P.to.x, c: cc })}
 ${arrowDot(540, 705, g, '#9b1c1c')}
 ${linesAt(P.lines, 918, 50, (i) => ({ size: i ? 28 : 32, w: i ? 400 : 600, fill: cream, fit: 860 }))}
 ${wish2(P, 1068, 60, { f: 'script', w: 700, size: 50, fill: g, fit: 680 })}
 ${footer(P, 1222, g, '#f1d9b5')}`
    },
  },
  {
    key: 'tet-lich', name: 'Lịch Tết', note: 'Giấy ngà, lịch khoanh ngày nghỉ kèm ngày âm, hoa đào', bg: '#fbf4e8',
    render(P) {
      const red = '#b3121b'
      const ink = '#3b2320'
      return `<rect width="1080" height="1350" fill="#fbf4e8"/>
 <g transform="translate(1080 0) scale(0.7) translate(-1080 0)">${branch('M1080 60 C990 90 930 150 860 250 M960 110 C1000 160 1010 200 1000 250 M900 190 C860 180 820 190 790 210', 8, '#5b3020', [blossom(860, 250, 30, '#f4a6b8', '#c2185b'), blossom(1000, 250, 26, '#f7b9c7', '#c2185b', 30), blossom(790, 210, 24, '#f4a6b8', '#c2185b', 15), blossom(960, 110, 28, '#f7b9c7', '#c2185b', 40), blossom(1040, 80, 22, '#f4a6b8', '#c2185b'), bud(900, 300, 12, '#f4a6b8'), bud(930, 160, 11, '#f7b9c7')])}</g>
 ${branch('M0 1120 C70 1100 120 1060 160 1000', 7, '#5b3020', [blossom(160, 1000, 24, '#f4a6b8', '#c2185b'), blossom(90, 1085, 20, '#f7b9c7', '#c2185b', 20), bud(130, 1040, 10, '#f4a6b8')])}
 ${T(90, 120, P.company, { size: 24, w: 700, fill: ink, ls: 4, anchor: 'start', fit: 640 })}
 ${T(540, 262, 'Lịch nghỉ Tết', { f: 'script', w: 700, size: 132, fill: red })}
 ${T(540, 338, P.subTitle, { f: 'serif', it: true, w: 700, size: 44, fill: ink, fit: 900 })}
 ${T(540, 410, P.greet, { size: 26, w: 500, fill: ink, op: 0.8, fit: 900 })}
 ${T(540, 478, P.calTitle, { size: 26, w: 700, fill: red, ls: 6 })}
 ${calendar(P, { x0: 120, y0: 540, c: { head: ink, sun: red, rule: '#e3cdb3', mark: red, markText: '#fff', day: ink } })}
 <rect x="150" y="840" width="780" height="92" rx="46" fill="${red}"/>
 ${T(540, 898, P.rangeText, { size: 30, w: 600, fill: '#fff', fit: 720 })}
 ${linesAt(P.lines, 1000, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: ink, fit: 860 }))}
 ${T(540, 1150, P.wish.join(' '), { f: 'lora', it: true, size: 28, fill: red, fit: 900 })}
 <rect x="0" y="1250" width="1080" height="100" fill="${red}"/>
 ${T(540, 1310, [P.company, P.tagline].filter(Boolean).join('  ·  '), { size: 24, w: 600, fill: '#fff', ls: 2, fit: 980 })}`
    },
  },
  {
    key: 'tet-den-long', name: 'Đèn lồng', note: 'Nền nâu đỏ, đèn lồng treo, ngày nghỉ chữ lớn', bg: '#5a0f14',
    render(P) {
      const g = '#f2c14e'
      const cream = '#fbe9cf'
      return `<rect width="1080" height="1350" fill="#5a0f14"/>
 <circle cx="540" cy="560" r="420" fill="#6e161b"/>
 ${lantern(110, 150, 0.95)}${lantern(270, 70, 0.7)}${lantern(810, 80, 0.72)}${lantern(970, 170, 1)}
 ${T(540, 440, P.subTitle, { f: 'script', w: 700, size: 116, fill: g, fit: 900 })}
 ${T(540, 520, 'THÔNG BÁO NGHỈ TẾT', { size: 40, w: 700, fill: cream, ls: 8 })}
 ${T(540, 568, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.85, fit: 860 })}
 ${T(310, 730, P.from.dm, { f: 'serif', w: 900, size: 140, fill: cream, fit: 400 })}${T(770, 730, P.to.dm, { f: 'serif', w: 900, size: 140, fill: cream, fit: 400 })}
 <path d="M500 690 L580 690 M560 670 L582 690 L560 710" fill="none" stroke="${g}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
 ${T(310, 790, [P.from.dow, P.from.x].filter(Boolean).join(' · '), { size: 26, w: 500, fill: g, fit: 420 })}${T(770, 790, [P.to.dow, P.to.x].filter(Boolean).join(' · '), { size: 26, w: 500, fill: g, fit: 420 })}
 <line x1="200" y1="860" x2="880" y2="860" stroke="${g}" stroke-width="1.5" opacity=".6"/>${star(540, 860, 12, g)}
 ${linesAt(P.lines, 935, 48, (i) => ({ size: i ? 27 : 31, w: i ? 400 : 600, fill: cream, fit: 880 }))}
 ${wish2(P, 1090, 58, { f: 'script', w: 700, size: 48, fill: g, fit: 860 })}
 ${T(540, 1240, P.company, { size: 24, w: 700, fill: g, ls: 5, fit: 900 })}${T(540, 1278, P.tagline, { size: 22, fill: cream, ls: 2, op: 0.75 })}`
    },
  },
  {
    key: 'tet-mai', name: 'Mai vàng thanh lịch', note: 'Nền trắng ngà, cành mai dọc trái, bảng ngày gọn', bg: '#fffcf5',
    render(P) {
      const red = '#8e1b1b'
      const ink = '#2b2522'
      const g = '#c9a227'
      const rows = [['Nghỉ từ', `${P.from.dow}, ${P.from.full}`, P.from.x], ['Đến hết', `${P.to.dow}, ${P.to.full}`, P.to.x], P.keyRow].filter(Boolean)
      return `<rect width="1080" height="1350" fill="#fffcf5"/>
 <rect x="0" y="0" width="330" height="1350" fill="#fbf1dc"/>
 ${branch('M160 1350 C170 1180 120 1050 180 900 C230 780 170 640 220 500 C250 410 230 320 270 220 M180 900 C240 870 280 850 320 800 M200 640 C150 610 110 600 70 560 M230 400 C280 380 300 350 320 320', 10, '#4a2a12',
    [blossom(270, 220, 34, '#f6c32f', '#a0521a'), blossom(320, 320, 28, '#f8cf4a', '#a0521a', 25), blossom(220, 500, 30, '#f6c32f', '#a0521a', 10), blossom(70, 560, 28, '#f8cf4a', '#a0521a', 35), blossom(140, 600, 22, '#f6c32f', '#a0521a'), blossom(320, 800, 32, '#f6c32f', '#a0521a', 15), blossom(250, 860, 24, '#f8cf4a', '#a0521a'), blossom(180, 1000, 28, '#f6c32f', '#a0521a', 40), blossom(150, 1160, 26, '#f8cf4a', '#a0521a'), bud(230, 300, 13, '#f6c32f'), bud(100, 580, 12, '#f8cf4a'), bud(200, 760, 13, '#f6c32f'), bud(130, 1080, 12, '#f8cf4a')])}
 ${T(400, 150, P.company, { size: 24, w: 700, fill: ink, ls: 5, anchor: 'start', fit: 610 })}
 ${T(400, 280, 'Thông báo', { f: 'gara', it: true, w: 600, size: 128, fill: red, anchor: 'start' })}
 ${T(400, 350, P.head, { size: 30, w: 700, fill: ink, ls: 4, anchor: 'start', fit: 610 })}
 ${T(400, 400, P.subTitle, { f: 'gara', it: true, w: 600, size: 38, fill: g, anchor: 'start', fit: 610 })}
 <line x1="400" y1="450" x2="560" y2="450" stroke="${g}" stroke-width="3"/>
 ${T(400, 530, P.greet, { f: 'lora', it: true, size: 26, fill: ink, anchor: 'start', op: 0.8, fit: 600 })}
 ${rowsTable(rows, { x: 400, right: 1000, y: 620, gap: 130, c: { label: g, value: ink, note: red, rule: '#e8dcc4' } })}
 ${T(400, 1060, P.aud === 'staff' ? P.dutyLine : P.note, { size: 24, w: 500, fill: ink, anchor: 'start', op: 0.8, fit: 600 })}
 ${T(400, 1130, P.wish[0], { f: 'gara', it: true, w: 600, size: 38, fill: red, anchor: 'start', fit: 600 })}${T(400, 1178, P.wish[1], { f: 'gara', it: true, w: 600, size: 38, fill: red, anchor: 'start', fit: 600 })}
 ${T(400, 1270, P.tagline, { size: 20, fill: ink, ls: 2, anchor: 'start', op: 0.6 })}`
    },
  },
  {
    key: 'tet-phao-hoa', name: 'Pháo hoa giao thừa', note: 'Nền đêm, pháo hoa, số ngày nghỉ làm tâm điểm', bg: '#101a3a',
    render(P) {
      const g = '#f5c451'
      const cream = '#f4efe4'
      return `<rect width="1080" height="1350" fill="#101a3a"/>
 ${firework(180, 190, 120, '#f5c451')}${firework(900, 150, 95, '#f27a8a', 16)}${firework(960, 520, 70, '#f5c451', 14)}${firework(110, 620, 60, '#8fd3ff', 12)}${firework(540, 90, 50, '#f27a8a', 12)}
 ${sparkles([[300, 330], [760, 300], [640, 210], [420, 170], [980, 360], [70, 420]], cream, 0.7)}
 ${T(540, 330, P.greet, { f: 'lora', it: true, size: 28, fill: cream, op: 0.85, fit: 860 })}
 ${T(540, 640, P.days ? String(P.days) : '—', { f: 'serif', w: 900, size: 360, fill: g })}
 ${T(540, 720, 'NGÀY NGHỈ TẾT', { size: 44, w: 800, fill: cream, ls: 12 })}
 ${T(540, 780, P.subTitle, { f: 'serif', it: true, w: 700, size: 40, fill: g, fit: 900 })}
 <rect x="170" y="830" width="740" height="96" rx="14" fill="none" stroke="${g}" stroke-width="2"/>
 ${T(540, 893, `${P.from.dow} ${P.from.dm}  →  ${P.to.dow} ${P.to.full}`, { size: 34, w: 600, fill: cream, fit: 700 })}
 ${linesAt(P.lines, 1000, 46, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: cream, fit: 880 }))}
 ${T(540, 1150, P.wish.join(' '), { f: 'lora', it: true, size: 28, fill: g, fit: 920 })}
 ${footer(P, 1240, g, '#b9c2dd')}`
    },
  },
]
