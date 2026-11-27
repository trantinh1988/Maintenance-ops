// Mẫu Ngày Thương binh – Liệt sĩ 27/7 (5) — trang nghiêm, tri ân. Thường không có ngày nghỉ:
// khối ngày = ngày kỷ niệm; nếu công ty có khai báo nghỉ thì hiện kỳ nghỉ.
import { T, brand, linesAt, star, wish2 } from './kit'
import { candle, chrysanthemum, laurel, lotus, monument } from './motifs'
import { bigDates } from './blocks'

const QUOTE = 'Tổ quốc ghi công'

/** Dòng ngày dưới tiêu đề: kỳ nghỉ nếu có, không thì ngày kỷ niệm đầy đủ. */
const whenLine = (P) => (P.hasSpan ? P.rangeText : (P.occasion ? `${P.occasion.dow}, ${P.occasion.full}` : ''))

export const MARTYRS_TEMPLATES = [
  {
    key: 'mt-nen', name: 'Ánh nến tri ân', note: 'Nền tối, ba ngọn nến, chữ vàng', bg: '#17161c',
    render(P) {
      const g = '#e8c37a'
      const cream = '#efe7da'
      return `<rect width="1080" height="1350" fill="#17161c"/>
 <ellipse cx="540" cy="1180" rx="420" ry="120" fill="#ffb547" opacity=".07"/>
 ${T(540, 120, P.company, { size: 22, w: 700, fill: g, ls: 6, fit: 900 })}
 ${T(540, 290, 'Tri ân', { f: 'script', w: 700, size: 140, fill: g })}
 ${T(540, 370, P.head, { size: 36, w: 700, fill: cream, ls: 5, fit: 940 })}
 ${T(540, 425, P.sub, { size: 28, w: 500, fill: g, ls: 4, fit: 900 })}
 ${T(540, 610, P.occasion?.dm || '27/07', { f: 'serif', w: 900, size: 160, fill: cream, op: 0.92 })}
 ${T(540, 670, whenLine(P), { size: 28, w: 500, fill: g, fit: 900 })}
 ${T(540, 735, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.8, fit: 880 })}
 ${linesAt(P.lines, 800, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 900, 50, { f: 'gara', it: true, w: 600, size: 42, fill: g, fit: 900 })}
 ${candle(400, 1200, 0.9)}${candle(540, 1180, 1.1)}${candle(680, 1200, 0.9)}
 ${T(540, 1310, P.tagline, { size: 20, fill: cream, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'mt-hoa-cuc', name: 'Hoa cúc trắng', note: 'Nền xanh xám nhạt, hoa cúc trắng và vàng', bg: '#e6ece7',
    render(P) {
      const deep = '#1f3b2d'
      return `<rect width="1080" height="1350" fill="#e6ece7"/>
 ${[[120, 1180, 90], [250, 1260, 70], [60, 1040, 60], [960, 1190, 95], [830, 1270, 70], [1030, 1050, 60]].map(([x, y, r], i) => chrysanthemum(x, y, r, i % 3 === 1 ? '#f3d36b' : '#ffffff', i % 3 === 1 ? '#c99a1e' : '#e8c34a')).join('')}
 ${chrysanthemum(150, 150, 70, '#ffffff')}${chrysanthemum(940, 170, 56, '#f3d36b', '#c99a1e')}
 ${T(540, 120, P.company, { size: 22, w: 700, fill: deep, ls: 6, fit: 640 })}
 ${T(540, 310, 'Tri ân', { f: 'gara', it: true, w: 600, size: 120, fill: deep })}
 ${T(540, 385, P.head, { size: 36, w: 700, fill: deep, ls: 4, fit: 940 })}
 ${T(540, 440, P.sub, { size: 28, w: 600, fill: '#8a2b22', ls: 4, fit: 900 })}
 ${T(540, 520, P.greet, { f: 'lora', it: true, size: 26, fill: deep, op: 0.8, fit: 880 })}
 ${bigDates(P, 700, { big: '#8a2b22', small: deep }, { size: 130 })}
 ${linesAt(P.lines, 840, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: deep, fit: 880 }))}
 ${wish2(P, 960, 50, { f: 'gara', it: true, w: 600, size: 42, fill: deep, fit: 820 })}
 ${T(540, 1310, P.tagline, { size: 20, fill: deep, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'mt-dai', name: 'Đài tưởng niệm', note: 'Bình minh, đài tưởng niệm, bông lúa', bg: '#f4c995',
    render(P) {
      const red = '#6b1a1a'
      const ink = '#3a1e14'
      return `<defs><linearGradient id="ann-mt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdf1dd"/><stop offset="1" stop-color="#f0a868"/></linearGradient></defs>
 <rect width="1080" height="1350" fill="url(#ann-mt)"/>
 <circle cx="540" cy="1120" r="260" fill="#fbd38a" opacity=".7"/>
 ${monument(540, 1240, 430, red, '#ffd23f')}
 ${laurel(540, 1110, 300, '#a8741f')}
 <rect x="0" y="1290" width="1080" height="60" fill="${red}"/>
 ${T(540, 110, P.company, { size: 22, w: 700, fill: ink, ls: 6, fit: 900 })}
 ${T(540, 230, P.head, { f: 'serif', w: 900, size: 60, fill: red, fit: 960 })}
 ${T(540, 290, P.sub, { size: 28, w: 600, fill: ink, ls: 4, fit: 900 })}
 ${T(540, 350, P.greet, { f: 'lora', it: true, size: 26, fill: ink, op: 0.8, fit: 880 })}
 ${T(540, 440, whenLine(P), { size: 30, w: 700, fill: red, fit: 900 })}
 ${linesAt(P.lines, 500, 42, (i) => ({ size: i ? 24 : 27, w: i ? 400 : 600, fill: ink, fit: 900 }))}
 ${wish2(P, 640, 48, { f: 'gara', it: true, w: 600, size: 40, fill: red, fit: 900 })}
 ${T(540, 1330, P.tagline, { size: 20, fill: '#fbe9d2', ls: 2, op: 0.8 })}`
    },
  },
  {
    key: 'mt-trang-trong', name: 'Tổ quốc ghi công', note: 'Nền ngà, khung đỏ, sao trong bông lúa', bg: '#fbf6ee',
    render(P) {
      const red = '#7a1c1c'
      const g = '#b8892e'
      const ink = '#2b2320'
      return `<rect width="1080" height="1350" fill="#fbf6ee"/>
 <rect x="40" y="40" width="1000" height="1270" fill="none" stroke="${red}" stroke-width="5"/>
 <rect x="60" y="60" width="960" height="1230" fill="none" stroke="${g}" stroke-width="1.5"/>
 ${laurel(540, 230, 120, g)}<circle cx="540" cy="220" r="66" fill="${red}"/>${star(540, 226, 44, '#ffd23f')}
 ${T(540, 420, QUOTE.toUpperCase(), { f: 'serif', w: 900, size: 76, fill: red, ls: 4, fit: 900 })}
 ${T(540, 485, P.head, { size: 32, w: 700, fill: ink, ls: 3, fit: 900 })}
 ${T(540, 535, P.sub, { f: 'gara', it: true, w: 600, size: 36, fill: g, fit: 900 })}
 ${T(540, 600, P.greet, { size: 24, w: 500, fill: ink, op: 0.75, fit: 880 })}
 ${bigDates(P, 780, { big: red, small: ink }, { f: 'gara', size: 140 })}
 ${linesAt(P.lines, 920, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: ink, fit: 880 }))}
 ${wish2(P, 1060, 50, { f: 'gara', it: true, w: 600, size: 42, fill: red, fit: 860 })}
 ${brand(P, 540, 1210, 60, red)}
 ${T(540, 1268, P.tagline, { size: 20, fill: ink, ls: 2, op: 0.6 })}`
    },
  },
  {
    key: 'mt-sen', name: 'Sen hồng tưởng nhớ', note: 'Nền xanh thẫm, đóa sen lớn, chữ kem', bg: '#12343b',
    render(P) {
      const cream = '#f4ead9'
      const g = '#e7c27a'
      return `<rect width="1080" height="1350" fill="#12343b"/>
 <circle cx="540" cy="1130" r="300" fill="#174149"/>
 ${lotus(540, 1180, 2.6, '#f2a7bc', '#e07898', '#2c6b5a')}
 ${lotus(250, 1250, 1.1, '#f2a7bc', '#e07898', '#2c6b5a')}${lotus(830, 1255, 1, '#f2a7bc', '#e07898', '#2c6b5a')}
 ${T(540, 110, P.company, { size: 22, w: 700, fill: g, ls: 6, fit: 900 })}
 ${T(540, 250, 'Uống nước nhớ nguồn', { f: 'script', w: 700, size: 84, fill: g })}
 ${T(540, 330, P.head, { size: 36, w: 700, fill: cream, ls: 4, fit: 940 })}
 ${T(540, 385, P.sub, { size: 28, w: 500, fill: g, ls: 4, fit: 900 })}
 ${T(540, 445, P.greet, { f: 'lora', it: true, size: 26, fill: cream, op: 0.8, fit: 880 })}
 ${bigDates(P, 600, { big: cream, small: g }, { size: 120 })}
 ${linesAt(P.lines, 730, 44, (i) => ({ size: i ? 25 : 28, w: i ? 400 : 600, fill: cream, fit: 900 }))}
 ${wish2(P, 840, 48, { f: 'gara', it: true, w: 600, size: 40, fill: g, fit: 900 })}`
    },
  },
]
