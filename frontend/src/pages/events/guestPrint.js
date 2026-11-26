// In thiệp giấy (GĐ3): mỗi khách một trang, QR riêng, màu theo mẫu thiệp. In / Lưu PDF qua cửa sổ in
// của trình duyệt (cùng cách các báo cáo khác: window.open('', '_blank') + document.write).
// Khổ: A5 148×210 mm · 10×20 cm (100×200 mm, đứng). Lề xén (bleed) 3 mm + dấu cắt cho nhà in.
import qrcode from 'qrcode-generator'
import { paletteOf } from '../../../invite/src/palettes.js'
import { COMPANY_NAME } from '../../utils/companyInfo'
import { backgroundDim } from './eventBackground'

export const PRINT_SIZES = {
  a5: { label: 'A5 (148 × 210 mm)', w: 148, h: 210 },
  dl: { label: '10 × 20 cm', w: 100, h: 200 },
}
const BLEED = 3

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function qrSvg(url) {
  const q = qrcode(0, 'H')
  q.addData(url)
  q.make()
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })
}

function when(event) {
  if (!event.start_at) return ''
  const d = new Date(event.start_at)
  const fmt = (opts) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...opts }).format(d)
  const wd = fmt({ weekday: 'long' })
  return `${fmt({ hour: '2-digit', minute: '2-digit', hour12: false })} · ${wd.charAt(0).toUpperCase()}${wd.slice(1)}, ${fmt({ day: '2-digit', month: '2-digit', year: 'numeric' })}`
}

function card(event, guest, opts) {
  const c = event.content || {}
  const seat = guest.table_no && (c.show?.seat ?? true) ? `<div class="seat"><span>${esc(c.seat_label || 'Bàn số')}</span><b>${esc(guest.table_no)}</b></div>` : ''
  const role = [guest.title, guest.company].filter(Boolean).map(esc).join(' · ')
  const place = [event.venue, event.address].filter(Boolean).map(esc).join(', ')
  const crops = opts.bleed && opts.crops ? '<i class="crop tl"></i><i class="crop tr"></i><i class="crop bl"></i><i class="crop br"></i>' : ''
  return `<section class="page">${crops}<div class="paper"><div class="frame">
    <div class="company">${esc(COMPANY_NAME)}</div>
    ${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}
    <h1>${esc(c.headline || event.title)}</h1>
    <div class="rule"><i></i><b>◆</b><i></i></div>
    <div class="to">Trân trọng kính mời</div>
    <div class="name">${esc([guest.salutation, guest.name].filter(Boolean).join(' '))}</div>
    ${role ? `<div class="role">${role}</div>` : ''}
    ${c.tagline ? `<div class="tagline">${esc(c.tagline)}</div>` : ''}
    <div class="info">${when(event) ? `<div>${esc(when(event))}</div>` : ''}${place ? `<div>${place}</div>` : ''}${event.dress_code ? `<div>Trang phục: ${esc(event.dress_code)}</div>` : ''}</div>
    ${seat}
    <div class="qr-row"><div class="qr">${qrSvg(guest.url)}</div><div class="qr-text">Quét mã để xem thiệp<br>và xác nhận tham dự<small>Xuất trình mã này khi đến</small></div></div>
  </div></div></section>`
}

/** `background` = data URL ảnh nền riêng (loadEventBackground — tải trước khi bấm In vì cửa sổ in phải mở ngay). */
export function printCards(event, guests, { size = 'a5', bleed = false, crops = true, ink = 'theme', background = null } = {}) {
  const S = PRINT_SIZES[size] || PRINT_SIZES.a5
  const pad = bleed ? BLEED : 0
  const pal = paletteOf(event.layout, event.palette).v
  const white = ink === 'white'
  const bg = white ? '#ffffff' : pal.bg
  const fg = white ? '#1b1b1b' : pal.fg
  const accent = white ? (pal.light ? pal.accent : '#9a7432') : pal.accent
  const muted = white ? '#6b6b6b' : pal.muted
  const narrow = S.w < 120
  const photo = !white && background && /^data:image\//.test(background) ? background : ''
  const dimPct = Math.round(backgroundDim(event) * 100)
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.open()
  win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Thiệp — ${esc(event.title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600&family=Playfair+Display:ital,wght@0,600;0,700;1,500&display=swap">
<style>
@page { size: ${S.w + 2 * pad}mm ${S.h + 2 * pad}mm; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: 'Be Vietnam Pro', Arial, sans-serif; background: #888; }
.page { position: relative; width: ${S.w + 2 * pad}mm; height: ${S.h + 2 * pad}mm; page-break-after: always; break-after: page; overflow: hidden; background: ${bg}; margin: 0 auto; }
${photo ? `.page { background-image: url("${photo}"); background-size: cover; background-position: center; }
.page::before { content: ""; position: absolute; inset: 0; background: ${bg}; opacity: ${dimPct / 100}; }` : ''}
.paper { position: absolute; inset: ${pad}mm; padding: ${narrow ? 7 : 10}mm; color: ${fg}; }
.frame { height: 100%; border: 0.4mm solid ${accent}; outline: 0.2mm solid ${accent}; outline-offset: -1.6mm; padding: ${narrow ? '7mm 5mm' : '10mm 9mm'}; display: flex; flex-direction: column; align-items: center; text-align: center; gap: ${narrow ? 2.2 : 3}mm; }
.company { font-size: ${narrow ? 7.5 : 9}pt; letter-spacing: .12em; text-transform: uppercase; color: ${muted}; }
.eyebrow { font-size: 8pt; letter-spacing: .3em; text-transform: uppercase; color: ${accent}; }
h1 { font-family: 'Playfair Display', serif; font-weight: 700; font-size: ${narrow ? 22 : 28}pt; line-height: 1.08; margin: 1mm 0 0; color: ${accent}; }
.rule { display: flex; align-items: center; gap: 3mm; width: 60%; color: ${accent}; font-size: 6pt; }
.rule i { flex: 1; height: 0.25mm; background: ${accent}; }
.to { font-family: 'Playfair Display', serif; font-style: italic; color: ${muted}; font-size: 11pt; }
.name { font-family: 'Playfair Display', serif; font-weight: 600; font-size: ${narrow ? 18 : 22}pt; line-height: 1.15; }
.role { font-size: 9pt; color: ${muted}; }
.tagline { font-family: 'Playfair Display', serif; font-style: italic; font-size: 11pt; color: ${accent}; margin-top: 3mm; }
.info { font-size: ${narrow ? 8.5 : 9.5}pt; line-height: 1.55; margin-top: 2mm; }
.seat { border: 0.3mm solid ${accent}; padding: 1.5mm 5mm; margin-top: 1mm; }
.seat span { display: block; font-size: 7pt; letter-spacing: .16em; text-transform: uppercase; color: ${muted}; }
.seat b { font-family: 'Playfair Display', serif; font-size: 16pt; color: ${accent}; }
.qr-row { margin-top: auto; display: flex; ${narrow ? 'flex-direction: column;' : ''} align-items: center; gap: 4mm; }
.qr { width: ${narrow ? 30 : 32}mm; height: ${narrow ? 30 : 32}mm; background: #fff; padding: 2mm; }
.qr svg { width: 100%; height: 100%; display: block; }
.qr-text { font-size: 8.5pt; line-height: 1.4; text-align: ${narrow ? 'center' : 'left'}; }
.qr-text small { display: block; color: ${muted}; font-size: 7.5pt; margin-top: 1mm; }
.crop { position: absolute; width: ${pad}mm; height: ${pad}mm; border: 0 solid #000; }
.crop.tl { top: 0; left: 0; border-right-width: .2mm; border-bottom-width: .2mm; }
.crop.tr { top: 0; right: 0; border-left-width: .2mm; border-bottom-width: .2mm; }
.crop.bl { bottom: 0; left: 0; border-right-width: .2mm; border-top-width: .2mm; }
.crop.br { bottom: 0; right: 0; border-left-width: .2mm; border-top-width: .2mm; }
@media screen { .page { margin: 8mm auto; box-shadow: 0 2mm 6mm rgba(0,0,0,.35); } }
@media print { body { background: none; } }
</style></head><body>${guests.map((g) => card(event, g, { bleed, crops })).join('')}
<script>document.fonts && document.fonts.ready ? document.fonts.ready.then(function () { setTimeout(function () { window.print() }, 300) }) : window.print()</script>
</body></html>`)
  win.document.close()
  return true
}
