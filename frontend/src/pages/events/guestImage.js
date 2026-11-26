// Xuất thiệp thành ảnh JPG: cùng bố cục / màu với thiệp in (guestPrint.js), vẽ bằng canvas ngay trên trình
// duyệt — không gửi gì lên máy chủ, không thư viện ngoài. Một khách = một file .jpg; nhiều khách = một file .zip.
// Điện thoại: một ảnh → bảng Chia sẻ của máy (gửi thẳng vào Zalo / Messenger), không có thì tải xuống.
// Độ nét: «zalo» = rộng 1080 px (gửi tin nhắn) · «print» = 300 dpi (gửi nhà in).
import qrcode from 'qrcode-generator'
import { paletteOf } from '../../../invite/src/palettes.js'
import { COMPANY_NAME } from '../../utils/companyInfo'
import { buildZip } from '../../utils/zipStore'
import { slugify, guestName } from './eventModel'
import { PRINT_SIZES } from './guestPrint'
import { backgroundDim, loadEventBackground } from './eventBackground'

export const IMAGE_QUALITIES = {
  zalo: { label: 'Gửi tin nhắn (rộng 1080 px)' },
  print: { label: 'Nét để in (300 dpi)' },
}
const BLEED = 3
const PT = 25.4 / 72 // 1 pt = 0,3528 mm
const SANS = "'Be Vietnam Pro', Arial, sans-serif"
const SERIF = "'Playfair Display', 'Times New Roman', serif" // Georgia không có chữ Việt dựng sẵn (ế → e + ´)
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;600&family=Playfair+Display:ital,wght@0,600;0,700;1,500&display=swap'

let fontsReady = null
function stylesheet() {
  let link = document.querySelector(`link[href="${FONT_CSS}"]`)
  if (link?.sheet) return Promise.resolve()
  return new Promise((resolve) => {
    if (!link) {
      link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = FONT_CSS
      document.head.appendChild(link)
    }
    link.addEventListener('load', resolve, { once: true })
    link.addEventListener('error', resolve, { once: true })
  })
}
/** Tải font của thiệp (stylesheet phải xong trước, rồi mới nạp từng kiểu chữ — kể cả bộ chữ Việt). */
export function loadFonts() {
  if (fontsReady) return fontsReady
  const specs = [`400 20px ${SANS}`, `600 20px ${SANS}`, `700 20px ${SERIF}`, `600 20px ${SERIF}`, `italic 500 20px ${SERIF}`]
  const load = stylesheet().then(() => Promise.all(specs.map((s) => document.fonts?.load(s, 'Aắếữ').catch(() => null))))
  // Mạng chậm / chặn Google Fonts: vẽ bằng font dự phòng sau 5 giây, lần sau thử lại
  fontsReady = Promise.race([load, new Promise((r) => setTimeout(r, 5000))]).then(() => {
    if (!document.fonts?.check(`700 20px ${SERIF}`, 'ế')) fontsReady = null
  })
  return fontsReady
}

function when(event) {
  if (!event.start_at) return ''
  const d = new Date(event.start_at)
  const fmt = (opts) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...opts }).format(d)
  const wd = fmt({ weekday: 'long' })
  return `${fmt({ hour: '2-digit', minute: '2-digit', hour12: false })} · ${wd.charAt(0).toUpperCase()}${wd.slice(1)}, ${fmt({ day: '2-digit', month: '2-digit', year: 'numeric' })}`
}

/** Đo / vẽ chữ có giãn chữ (letter-spacing) — tự làm vì Safari cũ chưa có ctx.letterSpacing. */
// Tên gõ từ một số bàn phím là dạng tổ hợp (e + dấu rời) → canvas vẽ dấu lệch: luôn chuẩn hóa NFC
const nfc = (s) => String(s == null ? '' : s).normalize('NFC')

function textWidth(ctx, text, spacing) {
  if (!spacing) return ctx.measureText(text).width
  return [...text].reduce((w, ch) => w + ctx.measureText(ch).width + spacing, 0) - spacing
}
function drawText(ctx, text, x, y, spacing) {
  if (!spacing) { ctx.fillText(text, x, y); return }
  let cx = x
  ;[...text].forEach((ch) => { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing })
}
function wrap(ctx, text, maxW, spacing) {
  const lines = []
  let line = ''
  String(text).split(/\s+/).filter(Boolean).forEach((word) => {
    const next = line ? `${line} ${word}` : word
    if (line && textWidth(ctx, next, spacing) > maxW) { lines.push(line); line = word } else line = next
  })
  if (line) lines.push(line)
  return lines
}

export function renderCard(event, guest, { size, bleed, crops, ink, quality, photo = null }) {
  const S = PRINT_SIZES[size] || PRINT_SIZES.a5
  const pad = bleed ? BLEED : 0
  const W = S.w + 2 * pad
  const H = S.h + 2 * pad
  const k = quality === 'print' ? 300 / 25.4 : 1080 / W // px / mm
  const pal = paletteOf(event.layout, event.palette).v
  const white = ink === 'white'
  const bg = white ? '#ffffff' : pal.bg
  const fg = white ? '#1b1b1b' : pal.fg
  const accent = white ? (pal.light ? pal.accent : '#9a7432') : pal.accent
  const muted = white ? '#6b6b6b' : pal.muted
  const narrow = S.w < 120
  const c = event.content || {}

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(W * k)
  canvas.height = Math.round(H * k)
  const ctx = canvas.getContext('2d')
  ctx.scale(k, k) // từ đây mọi số đo theo mm
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  if (photo && !white) {
    // Ảnh nền riêng phủ kín trang (kể cả lề xén), cắt giữa như `background-size: cover`, rồi phủ màu nền theo độ tối
    const r = Math.max(W / photo.width, H / photo.height)
    const dw = photo.width * r
    const dh = photo.height * r
    ctx.drawImage(photo, (W - dw) / 2, (H - dh) / 2, dw, dh)
    ctx.globalAlpha = backgroundDim(event)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    ctx.globalAlpha = 1
  }

  // Khung đôi
  const p = narrow ? 7 : 10
  const fx = pad + p
  const fy = pad + p
  const fw = S.w - 2 * p
  const fh = S.h - 2 * p
  ctx.strokeStyle = accent
  ctx.lineWidth = 0.4
  ctx.strokeRect(fx + 0.2, fy + 0.2, fw - 0.4, fh - 0.4)
  ctx.lineWidth = 0.2
  ctx.strokeRect(fx + 1.7, fy + 1.7, fw - 3.4, fh - 3.4)

  const padY = narrow ? 7 : 10
  const padX = narrow ? 5 : 9
  const innerW = fw - 2 * padX - 0.8
  const cx = fx + fw / 2
  const gap = narrow ? 2.2 : 3
  let y = fy + 0.4 + padY
  let first = true

  // Một khối chữ căn giữa (xuống dòng theo độ rộng), trả về chiều cao đã dùng
  const block = (text, { font, sizePt, color, spacing = 0, lh = 1.3, upper = false, mt = 0 }) => {
    if (!text) return
    const px = sizePt * PT
    ctx.font = font.replace('{s}', `${px}px`)
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    const sp = spacing * px
    const value = upper ? nfc(text).toLocaleUpperCase('vi') : nfc(text)
    if (!first) y += gap
    first = false
    y += mt
    wrap(ctx, value, innerW, sp).forEach((line) => {
      const w = textWidth(ctx, line, sp)
      drawText(ctx, line, cx - w / 2, y + (px * lh) / 2, sp)
      y += px * lh
    })
  }

  block(COMPANY_NAME, { font: `400 {s} ${SANS}`, sizePt: narrow ? 7.5 : 9, color: muted, spacing: 0.12, upper: true })
  block(c.eyebrow, { font: `400 {s} ${SANS}`, sizePt: 8, color: accent, spacing: 0.3, upper: true })
  block(c.headline || event.title, { font: `700 {s} ${SERIF}`, sizePt: narrow ? 22 : 28, color: accent, lh: 1.08, mt: 1 })

  // Đường kẻ ◆
  y += gap
  const ruleW = innerW * 0.6
  const ry = y + 1.2
  ctx.font = `${6 * PT}px ${SANS}`
  ctx.fillStyle = accent
  ctx.textBaseline = 'middle'
  const dia = ctx.measureText('◆').width
  ctx.fillRect(cx - ruleW / 2, ry - 0.125, ruleW / 2 - dia / 2 - 3, 0.25)
  ctx.fillRect(cx + dia / 2 + 3, ry - 0.125, ruleW / 2 - dia / 2 - 3, 0.25)
  ctx.fillText('◆', cx - dia / 2, ry)
  y += 2.4

  block('Trân trọng kính mời', { font: `italic 500 {s} ${SERIF}`, sizePt: 11, color: muted })
  block(guestName(guest), { font: `600 {s} ${SERIF}`, sizePt: narrow ? 18 : 22, color: fg, lh: 1.15 })
  block([guest.title, guest.company].filter(Boolean).join(' · '), { font: `400 {s} ${SANS}`, sizePt: 9, color: muted })
  block(c.tagline, { font: `italic 500 {s} ${SERIF}`, sizePt: 11, color: accent, mt: 3 })

  const infoPt = narrow ? 8.5 : 9.5
  const info = [when(event), [event.venue, event.address].filter(Boolean).join(', '), event.dress_code ? `Trang phục: ${event.dress_code}` : '']
    .filter(Boolean)
  info.forEach((line, i) => {
    if (i) { y -= gap } // các dòng thông tin liền nhau như bản in
    block(line, { font: `400 {s} ${SANS}`, sizePt: infoPt, color: fg, lh: 1.55, mt: i ? 0 : 2 })
  })

  // Ô số bàn
  if (guest.table_no && (c.show?.seat ?? true)) {
    y += gap + 1
    const label = nfc(c.seat_label || 'Bàn số').toLocaleUpperCase('vi')
    const seatNo = nfc(guest.table_no)
    const lp = 7 * PT
    const vp = 16 * PT
    ctx.font = `400 ${lp}px ${SANS}`
    const lw = textWidth(ctx, label, 0.16 * lp)
    ctx.font = `400 ${vp}px ${SERIF}`
    const vw = ctx.measureText(seatNo).width
    const bw = Math.max(lw, vw) + 10
    const bh = 3 + lp * 1.3 + vp * 1.2
    ctx.strokeStyle = accent
    ctx.lineWidth = 0.3
    ctx.strokeRect(cx - bw / 2, y, bw, bh)
    ctx.textBaseline = 'middle'
    ctx.fillStyle = muted
    ctx.font = `400 ${lp}px ${SANS}`
    drawText(ctx, label, cx - lw / 2, y + 1.5 + (lp * 1.3) / 2, 0.16 * lp)
    ctx.fillStyle = accent
    ctx.font = `400 ${vp}px ${SERIF}`
    ctx.fillText(seatNo, cx - vw / 2, y + 1.5 + lp * 1.3 + (vp * 1.2) / 2)
    y += bh
  }

  // QR + chú thích ở đáy khung
  const qrBox = narrow ? 30 : 32
  const tp = 8.5 * PT
  const sp = 7.5 * PT
  const lines = ['Quét mã để xem thiệp', 'và xác nhận tham dự']
  ctx.font = `400 ${tp}px ${SANS}`
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width), (() => { ctx.font = `400 ${sp}px ${SANS}`; return ctx.measureText('Xuất trình mã này khi đến').width })())
  const textH = tp * 1.4 * 2 + 1 + sp * 1.4
  const bottom = fy + fh - 0.4 - padY
  let qx; let qy; let tx; let ty; let align
  if (narrow) {
    qy = bottom - textH - 4 - qrBox
    qx = cx - qrBox / 2
    tx = cx; ty = qy + qrBox + 4; align = 'center'
  } else {
    const rowW = qrBox + 4 + tw
    qy = bottom - qrBox
    qx = cx - rowW / 2
    tx = qx + qrBox + 4; ty = qy + (qrBox - textH) / 2; align = 'left'
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(qx, qy, qrBox, qrBox)
  const q = qrcode(0, 'H')
  q.addData(guest.url)
  q.make()
  const n = q.getModuleCount()
  const cell = (qrBox - 4) / n
  ctx.fillStyle = '#000000'
  for (let r = 0; r < n; r += 1) {
    for (let col = 0; col < n; col += 1) {
      // phủ thêm 0,02 mm để không hở đường mảnh giữa các ô khi phóng to
      if (q.isDark(r, col)) ctx.fillRect(qx + 2 + col * cell, qy + 2 + r * cell, cell + 0.02, cell + 0.02)
    }
  }
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillStyle = fg
  ctx.font = `400 ${tp}px ${SANS}`
  lines.forEach((l, i) => ctx.fillText(l, tx, ty + tp * 1.4 * (i + 0.5)))
  ctx.fillStyle = muted
  ctx.font = `400 ${sp}px ${SANS}`
  ctx.fillText('Xuất trình mã này khi đến', tx, ty + tp * 2.8 + 1 + (sp * 1.4) / 2)
  ctx.textAlign = 'left'

  // Dấu cắt ở lề xén
  if (bleed && crops) {
    ctx.fillStyle = '#000000'
    const t = 0.2
    ctx.fillRect(pad - t, 0, t, pad); ctx.fillRect(0, pad - t, pad, t)
    ctx.fillRect(W - pad, 0, t, pad); ctx.fillRect(W - pad, pad - t, pad, t)
    ctx.fillRect(pad - t, H - pad, t, pad); ctx.fillRect(0, H - pad, pad, t)
    ctx.fillRect(W - pad, H - pad, t, pad); ctx.fillRect(W - pad, H - pad, pad, t)
  }
  return canvas
}

async function loadPhoto(event) {
  const src = await loadEventBackground(event)
  if (!src) return null
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

const toBlob = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh'))), 'image/jpeg', 0.92)
})

function fileName(guest, used) {
  const base = `thiep-${slugify(guestName(guest)) || 'khach'}-${guest.code || guest.id}`
  let name = `${base}.jpg`
  for (let i = 2; used.has(name); i += 1) name = `${base}-${i}.jpg`
  used.add(name)
  return name
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

/**
 * Xuất ảnh thiệp cho danh sách khách. Trả về 'shared' | 'downloaded' | 'zip'.
 * onProgress(done, total) khi vẽ nhiều ảnh.
 */
export async function exportCardImages(event, guests, opts = {}, onProgress) {
  const options = { size: 'a5', bleed: false, crops: true, ink: 'theme', quality: 'zalo', ...opts }
  const [, photo] = await Promise.all([loadFonts(), options.ink === 'white' ? null : loadPhoto(event)])
  options.photo = photo
  const used = new Set()
  if (guests.length === 1) {
    const blob = await toBlob(renderCard(event, guests[0], options))
    const name = fileName(guests[0], used)
    const file = typeof File === 'function' ? new File([blob], name, { type: 'image/jpeg' }) : null
    if (file && isTouch() && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: event.title })
        return 'shared'
      } catch (err) {
        if (err?.name === 'AbortError') return 'shared' // người dùng đóng bảng chia sẻ
        // NotAllowedError (quá lâu sau cú bấm) → tải xuống
      }
    }
    saveBlob(blob, name)
    return 'downloaded'
  }
  const files = []
  for (let i = 0; i < guests.length; i += 1) {
    const blob = await toBlob(renderCard(event, guests[i], options))
    files.push({ name: fileName(guests[i], used), data: new Uint8Array(await blob.arrayBuffer()) })
    onProgress?.(i + 1, guests.length)
    await new Promise((r) => setTimeout(r, 0)) // nhường luồng để thanh tiến trình kịp vẽ
  }
  saveBlob(buildZip(files), `thiep-${slugify(event.title) || 'su-kien'}-${files.length}-khach.zip`)
  return 'zip'
}
