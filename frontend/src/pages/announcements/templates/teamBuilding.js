// Mẫu Team Building hằng năm (5) — thông báo văn phòng tạm nghỉ trong những ngày đi (người dùng thêm 2026-11-27).
import {
  T, arrowDot, brand, card, linesAt, mountains, palm, pine, sparkles, waves, wish2,
} from './kit'

const placeOr = (P) => P.place || P.sub

export const TEAM_TEMPLATES = [
  {
    key: 'tb-bien', name: 'Biển xanh', note: 'Trời biển, mặt trời, sóng nhiều lớp', bg: '#cdeef7',
    render(P) {
      const navy = '#0b3a63'
      const cc = { bg: '#fff', lab: '#0e8fa8', labText: '#fff', date: navy, text: '#12355b', muted: '#5f7d8f' }
      return `<defs><linearGradient id="ann-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd3ee"/><stop offset=".7" stop-color="#e6f6fb"/></linearGradient></defs>
 <rect width="1080" height="1350" fill="url(#ann-sky)"/>
 <circle cx="880" cy="200" r="130" fill="#ffd166" opacity=".35"/><circle cx="880" cy="200" r="88" fill="#ffd166"/>
 <path d="M170 190 q22 -22 44 0 q22 -22 44 0 M250 250 q16 -16 32 0 q16 -16 32 0" fill="none" stroke="${navy}" stroke-width="4" stroke-linecap="round"/>
 ${T(90, 110, P.company, { size: 24, w: 700, fill: navy, ls: 4, anchor: 'start', fit: 620 })}
 ${T(540, 300, 'THÔNG BÁO', { size: 34, w: 700, fill: navy, ls: 14 })}
 ${T(540, 420, 'TEAM BUILDING', { f: 'serif', w: 900, size: 120, fill: navy, fit: 960 })}
 <rect x="220" y="455" width="640" height="64" rx="32" fill="#fff" opacity=".9"/>
 ${T(540, 498, placeOr(P), { size: 30, w: 600, fill: '#0b6e8a', fit: 600 })}
 ${T(540, 590, P.greet, { f: 'lora', it: true, size: 28, fill: navy, op: 0.85, fit: 880 })}
 ${card({ x: 110, y: 660, w: 390, h: 240, label: 'NGHỈ TỪ NGÀY', date: P.from.dm, dow: P.from.dow, c: cc })}
 ${card({ x: 580, y: 660, w: 390, h: 240, label: 'ĐẾN HẾT NGÀY', date: P.to.dm, dow: P.to.dow, c: cc })}
 ${arrowDot(540, 780, '#ffb703', '#fff')}
 ${linesAt(P.lines, 960, 44, (i) => ({ size: i ? 26 : 30, w: i ? 500 : 700, fill: navy, fit: 900 }))}
 ${T(540, 1110, P.wish.join(' '), { f: 'lora', it: true, size: 28, fill: '#0b6e8a', fit: 920 })}
 ${palm(960, 1210, 0.75, '#0b4f63')}
 ${waves(1160, ['#7fd3e3', '#2a9dbb', '#0b6e8a'])}
 ${T(540, 1322, [P.company, P.tagline].filter(Boolean).join('  ·  '), { size: 22, w: 600, fill: '#fff', ls: 2, fit: 960 })}`
    },
  },
  {
    key: 'tb-nui', name: 'Núi rừng bình minh', note: 'Bình minh, núi nhiều lớp, rừng thông', bg: '#2f5a48',
    render(P) {
      const deep = '#2f5a48'
      const cream = '#fff6e8'
      return `<defs><linearGradient id="ann-dawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde9cf"/><stop offset="1" stop-color="#f7bf8c"/></linearGradient></defs>
 <rect width="1080" height="1350" fill="url(#ann-dawn)"/>
 <circle cx="540" cy="790" r="200" fill="#f6a04d" opacity=".9"/>
 ${mountains(760, [
    ['#8fb39a', [[0, 40], [160, -120], [300, 10], [470, -170], [640, 20], [820, -130], [1000, 0], [1080, -20]]],
    ['#5a8a71', [[0, 80], [200, -60], [380, 60], [560, -90], [760, 70], [920, -40], [1080, 40]]],
    [deep, [[0, 120], [240, 40], [420, 110], [640, 30], [860, 120], [1080, 60]]],
  ])}
 ${pine(90, 905, 0.8, '#1f3f33')}${pine(170, 930, 0.6, '#1f3f33')}${pine(960, 935, 0.75, '#1f3f33')}${pine(1030, 960, 0.55, '#1f3f33')}
 ${T(540, 110, P.company, { size: 24, w: 700, fill: deep, ls: 5, fit: 940 })}
 ${T(540, 210, 'THÔNG BÁO', { size: 32, w: 700, fill: '#c0562b', ls: 14 })}
 ${T(540, 340, 'Team Building', { f: 'script', w: 700, size: 150, fill: deep, fit: 960 })}
 ${T(540, 410, P.sub, { size: 30, w: 700, fill: '#c0562b', ls: 8, fit: 900 })}
 ${T(540, 470, P.place, { f: 'lora', it: true, w: 600, size: 34, fill: deep, fit: 900 })}
 ${T(540, 530, P.greet, { size: 24, w: 500, fill: deep, op: 0.8, fit: 880 })}
 ${T(310, 965, 'NGHỈ TỪ NGÀY', { size: 24, w: 700, fill: '#ffd8a8', ls: 4 })}${T(770, 965, 'ĐẾN HẾT NGÀY', { size: 24, w: 700, fill: '#ffd8a8', ls: 4 })}
 ${T(310, 1060, P.from.dm, { f: 'serif', w: 900, size: 104, fill: cream, fit: 400 })}${T(770, 1060, P.to.dm, { f: 'serif', w: 900, size: 104, fill: cream, fit: 400 })}
 ${T(540, 1040, '→', { size: 60, w: 700, fill: '#ffd8a8' })}
 ${T(310, 1100, P.from.dow, { size: 26, w: 500, fill: cream })}${T(770, 1100, P.to.dow, { size: 26, w: 500, fill: cream })}
 ${linesAt(P.lines.slice(0, 2), 1165, 40, (i) => ({ size: i ? 24 : 27, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${T(540, 1262, P.wish.join(' '), { f: 'lora', it: true, size: 26, fill: '#ffd8a8', fit: 920 })}
 ${T(540, 1315, P.tagline, { size: 20, fill: cream, ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'tb-ve', name: 'Vé hành trình', note: 'Tấm vé lên đường: điểm đi, điểm đến, ngày đi – về', bg: '#12304f',
    render(P) {
      const navy = '#12304f'
      const orange = '#f2a541'
      const paper = '#fdfaf3'
      const key = P.keyRow || ['', '']
      let bars = ''
      for (let i = 0; i < 34; i += 1) {
        const w = [3, 6, 2, 4][i % 4]
        bars += `<rect x="${760 + i * 5}" y="880" width="${w}" height="170" fill="${navy}"/>`
      }
      return `<rect width="1080" height="1350" fill="${navy}"/>
 <path d="M60 140 C300 40 700 260 1020 120" fill="none" stroke="#3c6a96" stroke-width="3" stroke-dasharray="4 14" stroke-linecap="round"/>
 ${T(540, 160, P.company, { size: 24, w: 700, fill: '#dbe6f2', ls: 5, fit: 900 })}
 <rect x="90" y="230" width="900" height="920" rx="36" fill="${paper}"/>
 <path d="M90 266 Q90 230 126 230 L954 230 Q990 230 990 266 L990 350 L90 350 Z" fill="${orange}"/>
 ${T(540, 305, `TEAM BUILDING ${P.year}`, { size: 40, w: 800, fill: navy, ls: 8, fit: 820 })}
 ${T(150, 420, 'KHỞI HÀNH', { size: 22, w: 700, fill: '#8a93a3', ls: 4, anchor: 'start' })}
 ${T(150, 485, 'VĂN PHÒNG', { size: 56, w: 800, fill: navy, anchor: 'start', fit: 320 })}
 ${T(930, 420, 'ĐIỂM ĐẾN', { size: 22, w: 700, fill: '#8a93a3', ls: 4, anchor: 'end' })}
 ${T(930, 485, (P.place || 'Đang cập nhật').toUpperCase(), { size: 56, w: 800, fill: navy, anchor: 'end', fit: 380 })}
 <g transform="translate(540,462) rotate(90)"><path d="M0 -38 L8 -10 L36 4 L36 12 L8 4 L6 28 L16 36 L16 42 L0 37 L-16 42 L-16 36 L-6 28 L-8 4 L-36 12 L-36 4 L-8 -10 Z" fill="${orange}"/></g>
 <line x1="150" y1="545" x2="930" y2="545" stroke="#e7e0d0" stroke-width="2"/>
 ${[['NGÀY ĐI', P.from.dm, P.from.dow, 240], ['NGÀY VỀ', P.to.dm, P.to.dow, 540], ['SỐ NGÀY', P.days ? `${P.days}` : '—', 'ngày nghỉ', 840]]
    .map(([l, v, s, x]) => T(x, 600, l, { size: 22, w: 700, fill: '#8a93a3', ls: 4 }) + T(x, 668, v, { size: 60, w: 800, fill: navy, fit: 260 }) + T(x, 710, s, { size: 24, w: 500, fill: '#5d6677' })).join('')}
 ${T(540, 775, P.greet, { f: 'lora', it: true, size: 26, fill: navy, op: 0.8, fit: 820 })}
 <circle cx="90" cy="820" r="30" fill="${navy}"/><circle cx="990" cy="820" r="30" fill="${navy}"/>
 <line x1="130" y1="820" x2="950" y2="820" stroke="#cfc6b3" stroke-width="3" stroke-dasharray="10 10"/>
 ${T(150, 895, String(key[0]).toUpperCase(), { size: 22, w: 700, fill: '#8a93a3', ls: 4, anchor: 'start' })}
 ${T(150, 960, key[1], { size: 48, w: 800, fill: navy, anchor: 'start', fit: 580 })}
 ${T(150, 1005, key[2] || '', { size: 24, w: 500, fill: '#5d6677', anchor: 'start', fit: 580 })}
 ${T(150, 1075, P.aud === 'staff' ? P.dutyLine : P.note, { size: 24, w: 500, fill: navy, anchor: 'start', fit: 580 })}
 ${bars}
 ${wish2(P, 1225, 46, { f: 'lora', it: true, w: 600, size: 32, fill: '#ffd79a', fit: 900 })}
 ${T(540, 1318, P.tagline, { size: 20, fill: '#dbe6f2', ls: 2, op: 0.7 })}`
    },
  },
  {
    key: 'tb-lua-trai', name: 'Lửa trại', note: 'Đêm sao, trăng, lều và lửa trại', bg: '#1b1736',
    render(P) {
      const cream = '#fff1dc'
      const gold = '#ffc93c'
      return `<rect width="1080" height="1350" fill="#1b1736"/>
 ${sparkles([[120, 160, 3], [260, 90, 2], [420, 200, 2], [640, 80, 3], [760, 230, 2], [1010, 320, 3], [70, 420, 2], [980, 520, 2], [180, 620, 2], [880, 700, 3]], cream, 0.75)}
 <circle cx="900" cy="170" r="62" fill="#f6e7b0"/><circle cx="928" cy="150" r="56" fill="#1b1736"/>
 ${T(540, 120, P.company, { size: 24, w: 700, fill: cream, ls: 6, fit: 680 })}
 ${T(540, 300, 'Team Building', { f: 'script', w: 700, size: 140, fill: gold, fit: 960 })}
 ${T(540, 370, P.sub, { size: 28, w: 700, fill: cream, ls: 10, fit: 900 })}
 ${T(540, 430, P.place, { f: 'lora', it: true, w: 600, size: 34, fill: cream, fit: 900 })}
 ${T(540, 495, P.greet, { size: 24, w: 500, fill: cream, op: 0.75, fit: 880 })}
 ${T(300, 575, 'NGHỈ TỪ NGÀY', { size: 22, w: 700, fill: gold, ls: 4 })}${T(780, 575, 'ĐẾN HẾT NGÀY', { size: 22, w: 700, fill: gold, ls: 4 })}
 ${T(300, 680, P.from.dm, { f: 'serif', w: 900, size: 116, fill: cream, fit: 400 })}${T(780, 680, P.to.dm, { f: 'serif', w: 900, size: 116, fill: cream, fit: 400 })}
 ${T(540, 660, '→', { size: 60, w: 700, fill: gold })}
 ${T(300, 725, P.from.dow, { size: 26, w: 500, fill: cream })}${T(780, 725, P.to.dow, { size: 26, w: 500, fill: cream })}
 ${linesAt(P.lines, 810, 44, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 960, 54, { f: 'script', w: 700, size: 46, fill: gold, fit: 900 })}
 <path d="M0 1350 L0 1150 C200 1110 360 1170 540 1140 C720 1110 880 1160 1080 1120 L1080 1350 Z" fill="#120f26"/>
 <path d="M120 1200 L250 1040 L380 1200 Z" fill="#2d2852"/><path d="M250 1040 L225 1200 L275 1200 Z" fill="#1b1736"/>
 <path d="M500 1222 L580 1190 M500 1190 L580 1222" stroke="#6b3d1f" stroke-width="16" stroke-linecap="round"/>
 <path d="M540 1060 C500 1120 498 1170 540 1200 C582 1170 580 1120 540 1060 Z" fill="#ff7a29"/>
 <path d="M540 1110 C520 1145 520 1175 540 1196 C560 1175 560 1145 540 1110 Z" fill="${gold}"/>
 ${sparkles([[520, 1040, 3], [566, 1020, 2], [548, 990, 2]], gold, 0.9)}
 ${T(540, 1318, P.tagline, { size: 20, fill: cream, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'tb-nang-dong', name: 'Năng động', note: 'Vàng cam rực rỡ, chữ khối lớn, ô ngày đen', bg: '#ffb703',
    render(P) {
      const ink = '#1d1d1d'
      const confetti = [[880, 120, '#023047'], [980, 260, '#219ebc'], [720, 80, '#fb8500'], [60, 700, '#023047'], [1010, 600, '#219ebc'], [940, 980, '#023047'], [70, 1060, '#fb8500']]
        .map(([x, y, c], i) => (i % 2 ? `<circle cx="${x}" cy="${y}" r="14" fill="${c}"/>` : `<rect x="${x}" y="${y}" width="26" height="26" transform="rotate(25 ${x} ${y})" fill="${c}"/>`)).join('')
      return `<rect width="1080" height="1350" fill="#ffb703"/>
 <path d="M640 0 L1080 0 L1080 440 Z" fill="#fb8500"/>
 ${[0, 1, 2, 3].map((i) => `<path d="M${760 + i * 70} 0 L1080 ${320 - i * 70}" stroke="#ffb703" stroke-width="10"/>`).join('')}
 ${confetti}
 ${T(80, 110, P.company, { size: 24, w: 800, fill: ink, ls: 4, anchor: 'start', fit: 620 })}
 ${T(80, 190, 'THÔNG BÁO', { size: 36, w: 800, fill: ink, ls: 10, anchor: 'start' })}
 ${T(80, 350, 'TEAM', { size: 190, w: 800, fill: ink, anchor: 'start', ls: 4 })}
 ${T(80, 520, 'BUILDING', { size: 190, w: 800, fill: ink, anchor: 'start', fit: 920 })}
 <rect x="80" y="560" width="920" height="64" rx="10" fill="${ink}"/>
 ${T(540, 604, [P.year, P.place].filter(Boolean).join('  ·  '), { size: 32, w: 700, fill: '#ffb703', fit: 880 })}
 ${T(80, 690, P.greet, { size: 26, w: 600, fill: ink, anchor: 'start', fit: 920 })}
 <rect x="80" y="730" width="440" height="220" rx="16" fill="${ink}"/><rect x="560" y="730" width="440" height="220" rx="16" fill="${ink}"/>
 ${T(300, 785, 'NGHỈ TỪ NGÀY', { size: 24, w: 800, fill: '#ffb703', ls: 4 })}${T(780, 785, 'ĐẾN HẾT NGÀY', { size: 24, w: 800, fill: '#ffb703', ls: 4 })}
 ${T(300, 880, P.from.dm, { size: 96, w: 800, fill: '#fff', fit: 400 })}${T(780, 880, P.to.dm, { size: 96, w: 800, fill: '#fff', fit: 400 })}
 ${T(300, 925, P.from.dow, { size: 26, w: 600, fill: '#ffd78a' })}${T(780, 925, P.to.dow, { size: 26, w: 600, fill: '#ffd78a' })}
 ${linesAt(P.lines, 1010, 44, (i) => ({ size: i ? 26 : 30, w: i ? 600 : 800, fill: ink, fit: 920 }))}
 ${T(540, 1170, P.wish.join(' '), { size: 28, w: 700, fill: '#7a3b00', fit: 920 })}
 <rect x="0" y="1250" width="1080" height="100" fill="${ink}"/>
 ${T(540, 1310, P.tagline || P.company, { size: 24, w: 700, fill: '#ffb703', ls: 3, fit: 960 })}`
    },
  },
]
