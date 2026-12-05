// Mẫu 30/4 – 1/5 (5) — người dùng duyệt bản xem thử 2026-11-27.
import {
  T, arrowDot, calendar, card, dove, flagWave, linesAt, skyline, star, tear, wish2,
} from './kit'

/** «GIẢI PHÓNG MIỀN NAM & QUỐC TẾ LAO ĐỘNG» → hai dòng tách ở dấu &. */
export function splitSub(sub) {
  const i = (sub || '').indexOf('&')
  if (i < 1) return [sub || '', '']
  return [sub.slice(0, i).trim(), sub.slice(i).trim()]
}

export const REUNIFY_TEMPLATES = [
  {
    key: 'le-co', name: 'Cờ tung bay', note: 'Nền trắng, cờ đỏ sao vàng uốn lượn ở chân', bg: '#fbf8f2', brand: { top: '#b3121b', bottom: '#ffffff', topY: 88, bottomY: 1295, logoTop: 48 },
    render(P) {
      const red = '#b3121b'
      const navy = '#1f2a44'
      const [s1, s2] = splitSub(P.sub)
      const cc = { bg: '#fff', stroke: red, sw: 3, rx: 40, lab: red, labText: '#fff', date: red, text: navy, muted: '#6b6f7a' }
      return `<rect width="1080" height="1350" fill="#fbf8f2"/>
 <rect x="30" y="30" width="1020" height="1290" rx="18" fill="none" stroke="#1d5c3a" stroke-width="3"/>
 ${T(540, 256, P.greet, { f: 'lora', it: true, size: 26, fill: navy, op: 0.85, fit: 880 })}
 ${T(540, 334, 'THÔNG BÁO NGHỈ LỄ', { f: 'serif', w: 900, size: 84, fill: red, fit: 960 })}
 ${T(540, 394, s1, { size: 32, w: 700, fill: navy, ls: 2, fit: 940 })}${T(540, 438, s2, { size: 32, w: 700, fill: navy, ls: 2, fit: 940 })}
 ${card({ x: 110, y: 500, w: 390, h: 250, label: 'NGHỈ TỪ NGÀY', date: P.from.dm, dow: P.from.dow, extra: P.from.x, c: cc })}
 ${card({ x: 580, y: 500, w: 390, h: 250, label: 'ĐẾN HẾT NGÀY', date: P.to.dm, dow: P.to.dow, extra: P.to.x, c: cc })}
 ${arrowDot(540, 625, red, '#fff')}
 ${linesAt(P.lines, 820, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 600, fill: navy, fit: 880 }))}
 ${T(540, 970, P.wish.join(' '), { f: 'lora', it: true, size: 27, fill: red, fit: 900 })}
 ${flagWave(1030)}${star(880, 1195, 62, '#ffd23f')}
 `
    },
  },
  {
    key: 'le-lich', name: 'Lịch tháng', note: 'Nền kem, lịch khoanh ngày nghỉ, dải phố đỏ', bg: '#f6eee3', brand: { top: '#3a2a24', bottom: '#ffe3e3', bottomY: 1320 },
    render(P) {
      const red = '#c8102e'
      const ink = '#3a2a24'
      return `<rect width="1080" height="1350" fill="#f6eee3"/>
 ${star(990, 100, 26, red)}
 ${T(540, P.brandShift ? 252 : 230, 'Lịch nghỉ lễ', { f: 'script', w: 700, size: P.brandShift ? 96 : 112, fill: red })}
 ${T(540, 350, '30/4 – 1/5', { f: 'serif', w: 900, size: 130, fill: red })}
 ${T(540, 410, 'Giải phóng miền Nam & Quốc tế Lao động', { size: 30, w: 600, fill: ink, fit: 900 })}
 ${T(540, 458, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 <rect x="110" y="500" width="860" height="330" rx="20" fill="#fffaf2" stroke="#e6d3bd" stroke-width="2"/>
 ${calendar(P, { x0: 120, y0: 560, c: { head: ink, sun: red, rule: '#e6d3bd', mark: red, markText: '#fff', day: ink } })}
 ${T(540, 890, P.rangeText, { size: 30, w: 700, fill: ink, fit: 900 })}
 ${linesAt(P.lines, 945, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${T(540, 1100, P.wish.join(' '), { f: 'lora', it: true, size: 26, fill: red, fit: 900 })}
 ${skyline(1265, red, 0.5)}`
    },
  },
  {
    key: 'le-sao', name: 'Ngôi sao vàng', note: 'Nền đỏ cam, ngôi sao lớn chìm, hai tờ lịch xé vàng', bg: '#e03f1b', brand: { top: '#ffd23f', bottom: '#ffffff' },
    render(P) {
      const y = '#ffd23f'
      const w = '#fff'
      const [s1, s2] = splitSub(P.sub)
      const tc = { bg: '#fff8e0', band: y, ring: '#7a1010', bandText: '#b3121b', date: '#c8102e', dow: '#3b1a12' }
      return `<defs><linearGradient id="ann-ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d4231a"/><stop offset="1" stop-color="#ee5a1c"/></linearGradient></defs>
 <rect width="1080" height="1350" fill="url(#ann-ga)"/>${star(540, 560, 520, y, 0.13)}
 ${T(540, 215, 'Lịch Nghỉ Lễ', { f: 'lora', it: true, w: 600, size: 60, fill: w })}
 ${T(540, 300, s1, { size: 58, w: 800, fill: y, fit: 960 })}${T(540, 370, s2, { size: 58, w: 800, fill: y, fit: 960 })}
 ${T(540, 428, P.greet, { f: 'lora', it: true, size: 26, fill: w, op: 0.9, fit: 880 })}
 ${T(540, 560, `${P.from.dm} – ${P.to.dm}`, { size: 118, w: 800, fill: w, fit: 960 })}
 ${tear(150, 640, 340, 300, 'Nghỉ từ ngày', P.from.dm, P.from.dow, tc)}
 ${tear(590, 640, 340, 300, 'Đến hết ngày', P.to.dm, P.to.dow, tc)}
 ${linesAt(P.lines, 1030, 44, (i) => ({ size: i ? 26 : 30, w: i ? 400 : 700, fill: w, fit: 900 }))}
 ${wish2(P, 1180, 42, { size: 28, w: 500, fill: y, fit: 900 })}
 `
    },
  },
  {
    key: 'le-bo-cau', name: 'Bồ câu hòa bình', note: 'Nền xanh trời, bồ câu, chữ số chìm phía sau', bg: '#eaf3fb', brand: { top: '#1d4fa3', bottom: '#1d4fa3', topFit: 560 },
    render(P) {
      const red = '#c8102e'
      const blue = '#1d4fa3'
      const [s1, s2] = splitSub(P.sub)
      const cc = { bg: 'none', rx: 0, lab: blue, labRx: 0, labText: '#fff', date: red, text: red, muted: blue, dateFont: 'serif', dowIt: true }
      return `<rect width="1080" height="1350" fill="#eaf3fb"/>
 ${T(560, 400, '30/4·1/5', { f: 'serif', w: 900, size: 300, fill: 'none', stroke: '#c3d8ee', sw: 3, fit: 1100 })}
 ${dove(820, 170, 1.25)}${dove(690, 250, 0.8)}${dove(950, 290, 0.65)}
 ${T(540, 470, 'Lịch Nghỉ Lễ', { f: 'lora', it: true, w: 600, size: 56, fill: blue })}
 ${T(540, 560, s1, { f: 'serif', w: 900, size: 68, fill: red, fit: 960 })}${T(540, 640, s2, { f: 'serif', w: 900, size: 68, fill: red, fit: 960 })}
 ${T(540, 700, P.greet, { f: 'lora', it: true, size: 26, fill: blue, op: 0.85, fit: 880 })}
 ${card({ x: 140, y: 780, w: 360, h: 230, label: 'Nghỉ Từ Ngày', date: P.from.dm.replace('/', '.'), dow: P.from.dow, c: cc })}
 ${card({ x: 580, y: 780, w: 360, h: 230, label: 'Đến Hết Ngày', date: P.to.dm.replace('/', '.'), dow: P.to.dow, c: cc })}
 <line x1="140" y1="1040" x2="940" y2="1040" stroke="${blue}" stroke-width="2"/><rect x="510" y="1012" width="60" height="56" fill="#eaf3fb"/>${star(540, 1040, 22, '#f2b705')}
 ${linesAt(P.lines, 1105, 42, (i) => ({ size: i ? 25 : 29, w: i ? 400 : 600, fill: blue, fit: 760 }))}
 ${T(540, 1250, P.wish.join(' '), { f: 'lora', it: true, size: 25, fill: red, fit: 760 })}
 <path d="M930 1350 L930 1180" stroke="#6b4a2b" stroke-width="5"/><path d="M932 1180 C980 1165 1020 1200 1070 1185 L1070 1265 C1020 1280 980 1245 932 1260 Z" fill="${red}"/>${star(995, 1222, 18, '#ffd23f')}`
    },
  },
  {
    key: 'le-trang-trong', name: 'Trang trọng', note: 'Nền ngà, khung đỏ vàng, huy hiệu sao, dải lụa', bg: '#fffaf1', brand: { top: '#2b2320', bottom: '#2b2320', topY: 98, bottomY: 1276, logoTop: 84 },
    render(P) {
      const red = '#a3161a'
      const g = '#c49a2c'
      const ink = '#2b2320'
      const rows = [...P.dateRows, P.keyRow].filter(Boolean)
      const tbl = rows.map((r, i) => {
        const yy = 720 + i * 92
        return T(470, yy, r[0], { f: 'gara', it: true, w: 600, size: 38, fill: red, anchor: 'end' })
          + T(510, yy, r[1], { f: 'gara', w: 700, size: 44, fill: ink, anchor: 'start', fit: 480 })
          + `<line x1="200" y1="${yy + 30}" x2="880" y2="${yy + 30}" stroke="#eadcc0" stroke-width="1.5"/>`
      }).join('')
      return `<rect width="1080" height="1350" fill="#fffaf1"/>
 <rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${red}" stroke-width="6"/><rect x="62" y="62" width="956" height="1226" fill="none" stroke="${g}" stroke-width="2"/>
 <g${P.brandShift ? ' transform="translate(540 300) scale(.7) translate(-540 -190)"' : ''}><circle cx="540" cy="190" r="78" fill="${red}"/><circle cx="540" cy="190" r="66" fill="none" stroke="${g}" stroke-width="3"/>${star(540, 196, 48, '#ffd23f')}</g>
 ${T(540, 440, 'Thông báo nghỉ lễ', { f: 'gara', w: 700, size: 96, fill: red })}
 ${T(540, 505, 'Giải phóng miền Nam 30/4 & Quốc tế Lao động 1/5', { f: 'gara', it: true, w: 600, size: 38, fill: ink, fit: 880 })}
 ${T(540, 600, P.greet, { size: 24, w: 500, fill: ink, ls: 1, op: 0.75, fit: 860 })}
 ${tbl}
 ${T(540, 1000, P.aud === 'staff' ? P.dutyLine : P.note, { size: 24, w: 500, fill: ink, op: 0.75, fit: 860 })}
 ${wish2(P, 1070, 48, { f: 'gara', it: true, w: 600, size: 40, fill: red, fit: 860 })}
 <g transform="translate(0,-34)"><path d="M62 1200 C300 1140 520 1260 760 1190 C880 1155 960 1170 1018 1150 L1018 1215 C960 1235 880 1220 760 1255 C520 1320 300 1205 62 1265 Z" fill="${red}"/>
 <path d="M62 1236 C300 1176 520 1296 760 1226 C880 1191 960 1206 1018 1186" fill="none" stroke="${g}" stroke-width="3"/></g>
 `
    },
  },
]
