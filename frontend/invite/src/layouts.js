// 5 khung thiệp. Mỗi khung trả {stage, content} (HTML, mọi chuỗi đã qua esc) và hàm init gắn hiệu ứng.
import qrcode from 'qrcode-generator'
import { paint, sample } from './led.js'

const TZ = 'Asia/Ho_Chi_Minh'
export const LED_FONT = "'Chakra Petch', sans-serif"

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}
export const pad = (n) => (n < 10 ? '0' : '') + n

export function fmtParts(iso) {
  const d = new Date(iso)
  const get = (opts) => new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, ...opts }).format(d)
  const wd = get({ weekday: 'long' })
  return {
    weekday: wd.charAt(0).toUpperCase() + wd.slice(1),
    date: get({ day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.'),
    dayMonth: get({ day: '2-digit', month: '2-digit' }).replace(/\//g, '.'),
    time: get({ hour: '2-digit', minute: '2-digit', hour12: false }),
  }
}
export function dateText(start, end) {
  if (!start) return ''
  const a = fmtParts(start)
  if (end) {
    const b = fmtParts(end)
    if (b.date !== a.date) return `${a.dayMonth} – ${b.date}`
  }
  return `${a.weekday}, ${a.date}`
}
export function timeText(iso) { return iso ? fmtParts(iso).time : '' }
export function dateTimeText(iso) { if (!iso) return ''; const p = fmtParts(iso); return `${p.time} · ${p.weekday}, ${p.date}` }

export function guestName(guest) {
  if (!guest) return 'Quý khách'
  return [guest.salutation, guest.name].filter(Boolean).join(' ')
}
export function roleLine(guest) {
  if (!guest) return ''
  return [guest.title, guest.company].filter((x) => x && x.trim()).map(esc).join(' · ')
}
export function initials(name) {
  const p = String(name || '').trim().split(/\s+/)
  if (!p[0]) return 'GB'
  return (p.length > 1 ? p[p.length - 2][0] + p[p.length - 1][0] : p[0].slice(0, 2)).toUpperCase()
}
function mapsUrl(ev) {
  if (ev.map_url && /^https?:\/\//i.test(ev.map_url)) return ev.map_url
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([ev.venue, ev.address].filter(Boolean).join(', '))}`
}
function gcalUrl(ev) {
  if (!ev.start_at) return ''
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const end = ev.end_at || new Date(new Date(ev.start_at).getTime() + 3 * 3600e3).toISOString()
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ev.title)}&dates=${z(ev.start_at)}/${z(end)}&location=${encodeURIComponent([ev.venue, ev.address].filter(Boolean).join(', '))}`
}
export function diffParts(iso, skew) {
  const s = Math.floor(Math.max(0, new Date(iso) - (Date.now() + skew)) / 1000)
  return [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60]
}
export const brandShort = (ctx) => esc(ctx.company.short || 'GBC')

// ---------------------------------------------------------------- khối dùng chung
export function brandHTML(ctx) {
  const c = ctx.company
  if (!c.name && !c.logo_url) return ''
  return `<div class="brand">${c.logo_url ? `<span class="brand-logo"><img src="${esc(c.logo_url)}" alt=""></span>` : ''}${c.name ? `<span class="brand-name">${esc(c.name)}</span>` : ''}</div>`
}
export function detailsHTML(ctx, timeLabel = 'Đón khách') {
  const ev = ctx.event
  const show = ctx.content.show
  const rows = []
  if (ev.start_at) {
    rows.push(`<div><div class="d-label">Ngày</div><div class="d-value">${esc(dateText(ev.start_at, ev.end_at))}</div></div>`)
    rows.push(`<div><div class="d-label">${esc(timeLabel)}</div><div class="d-value mono" style="color:var(--accent)">${esc(timeText(ev.start_at))}</div></div>`)
  }
  if (ev.venue || ev.address) rows.push(`<div class="full"><div class="d-label">Địa điểm</div><div class="d-value">${esc(ev.venue)}</div>${ev.address ? `<div class="d-sub">${esc(ev.address)}</div>` : ''}</div>`)
  if (ev.dress_code) rows.push(`<div class="full"><div class="d-label">Trang phục</div><div class="d-value">${esc(ev.dress_code)}</div></div>`)
  if (ctx.content.contact) rows.push(`<div class="full"><div class="d-label">Liên hệ ban tổ chức</div><div class="d-value">${esc(ctx.content.contact)}</div></div>`)
  const buttons = []
  if (show.map && (ev.venue || ev.address || ev.map_url)) buttons.push(`<a class="btn solid" target="_blank" rel="noopener" href="${esc(mapsUrl(ev))}">Chỉ đường</a>`)
  if (show.calendar && ev.start_at) buttons.push(`<a class="btn" target="_blank" rel="noopener" href="${esc(gcalUrl(ev))}">Thêm vào lịch</a>`)
  if (!rows.length && !buttons.length) return ''
  return `<section><div class="details">${rows.join('')}</div>${buttons.length ? `<div class="btn-row">${buttons.join('')}</div>` : ''}</section>`
}
/** Giờ một dòng chương trình: «18:00» hoặc khoảng «18:00 – 18:30» khi có giờ kết thúc. */
export function programTime(i) {
  return i.end ? (i.time ? `${i.time} – ${i.end}` : `→ ${i.end}`) : (i.time || '')
}
export function programHTML(items) {
  const ranged = items.some((i) => i.end)
  return `<ol class="timeline${ranged ? ' ranged' : ''}">${items.map((i) => `<li><div class="tm">${esc(programTime(i))}</div><div><div class="tt">${esc(i.title)}</div>${i.note ? `<div class="td">${esc(i.note)}</div>` : ''}</div></li>`).join('')}</ol>`
}
export function programSection(ctx, title) {
  const items = ctx.content.program || []
  if (!ctx.content.show.program || !items.length) return ''
  return `<section><div class="eyebrow">Chương trình</div><h2 class="sec-title">${esc(title)}</h2>${programHTML(items)}</section>`
}
export function introSection(ctx, label = 'Lời mời') {
  if (!ctx.content.intro) return ''
  return `<section><div class="eyebrow">${esc(label)}</div><p class="prose">${esc(ctx.content.intro)}</p></section>`
}
export function countHTML(ctx) {
  if (!ctx.content.show.countdown || !ctx.event.start_at) return ''
  return `<section><div class="eyebrow">Đếm ngược</div><div class="icount">${['Ngày', 'Giờ', 'Phút', 'Giây'].map((l, i) => `<div class="u"><div class="n" data-cd="${i}">--</div><div class="l">${l}</div></div>`).join('')}</div></section>`
}
export function rsvpSection(ctx) {
  const cfg = ctx.content.rsvp
  if (!ctx.guest || !cfg.enabled) return ''
  const deadline = ctx.event.rsvp_deadline ? `Vui lòng phản hồi trước ${esc(dateTimeText(ctx.event.rsvp_deadline))}` : 'Xác nhận tham dự'
  return `<section id="rsvpSec"><div class="eyebrow">Xác nhận tham dự</div><h2 class="sec-title">${deadline}</h2><div id="rsvpBox"></div></section>`
}
export function qrSection(ctx, label, hint) {
  if (!ctx.guest || !ctx.content.show.qr) return ''
  return `<section><div class="eyebrow">${esc(label)}</div><h2 class="sec-title">Mã của riêng ${esc(guestName(ctx.guest))}</h2>
    <div class="qr-box"><div class="qr-tile"><div id="qr"></div><div class="qr-logo">${brandShort(ctx)}</div></div>
    <div class="qr-text"><p style="margin:0 0 8px">${esc(hint)}</p><div class="qr-code">${esc(ctx.guest.url)}</div></div></div></section>`
}
export function footHTML(ctx) {
  return `<p class="foot">${esc(ctx.company.name || '')}${ctx.guest ? '' : ' · Dùng link riêng trong thiệp của bạn để xác nhận tham dự'}</p>`
}

// ---------------------------------------------------------------- gắn hành vi chung
export function bindQR(ctx) {
  const el = document.getElementById('qr')
  if (!el || !ctx.guest) return
  const q = qrcode(0, 'H')
  q.addData(ctx.guest.url)
  q.make()
  el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })
}
export function bindCount(ctx) {
  const ev = ctx.event
  if (!ev.start_at || !document.querySelector('[data-cd]')) return
  const tick = () => {
    const d = diffParts(ev.start_at, ctx.skew)
    document.querySelectorAll('[data-cd]').forEach((el) => {
      const k = Number(el.dataset.cd)
      el.textContent = k === 0 ? d[0] : pad(d[k])
    })
  }
  tick()
  ctx.timers.push(setInterval(tick, 1000))
}

const FOOD_LABEL = { normal: 'Bình thường', veg: 'Ăn chay' }
function rsvpSummary(guest) {
  const a = guest.rsvp_answers || {}
  const parts = []
  if (a.plus) parts.push(`Đi cùng ${a.plus} người`)
  if (a.food) parts.push(`Món ăn: ${FOOD_LABEL[a.food] || a.food}`)
  if (a.size) parts.push(`Size áo: ${a.size}`)
  if (a.pickup) parts.push(`Điểm đón: ${a.pickup}`)
  return parts.join(' · ')
}
export function bindRSVP(ctx) {
  const box = document.getElementById('rsvpBox')
  if (!box) return
  const guest = ctx.guest
  const cfg = ctx.content.rsvp

  const showDone = () => {
    const yes = guest.rsvp === 'yes'
    box.innerHTML = `<div class="rsvp-done"><b>${yes ? 'Cảm ơn! Bạn đã xác nhận tham dự' : 'Đã ghi nhận: bạn không tham dự'}</b>
      ${yes && rsvpSummary(guest) ? `<div class="small">${esc(rsvpSummary(guest))}</div>` : ''}
      ${guest.rsvp_note ? `<div class="small muted">Lời nhắn: ${esc(guest.rsvp_note)}</div>` : ''}
      ${ctx.data.rsvp_open ? '<button type="button" class="btn" style="margin-top:12px;min-height:38px" id="rsvpEdit">Sửa phản hồi</button>' : ''}</div>`
    const edit = document.getElementById('rsvpEdit')
    if (edit) edit.onclick = showForm
  }

  function showForm() {
    if (!ctx.data.rsvp_open) {
      box.innerHTML = '<p class="muted" style="margin:14px 0 0">Đã hết hạn xác nhận tham dự. Vui lòng liên hệ ban tổ chức nếu cần thay đổi.</p>'
      return
    }
    const a = guest.rsvp_answers || {}
    const plusOpts = Array.from({ length: cfg.plus + 1 }, (_, i) => `<option value="${i}" ${Number(a.plus || 0) === i ? 'selected' : ''}>${i}</option>`).join('')
    const extras = []
    if (cfg.plus) extras.push(`<div class="field"><label for="rPlus">Số người đi cùng</label><select id="rPlus">${plusOpts}</select></div>`)
    if (cfg.food) extras.push(`<div class="field"><label for="rFood">Món ăn</label><select id="rFood"><option value="normal">Bình thường</option><option value="veg" ${a.food === 'veg' ? 'selected' : ''}>Ăn chay</option></select></div>`)
    if (cfg.size) extras.push(`<div class="field"><label for="rSize">Size áo</label><select id="rSize"><option value="">Chọn size</option>${['S', 'M', 'L', 'XL', 'XXL', 'XXXL'].map((s) => `<option ${a.size === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>`)
    if (cfg.pickup && cfg.pickup_options.length) extras.push(`<div class="field"><label for="rPick">Điểm đón</label><select id="rPick"><option value="">Chọn điểm đón</option>${cfg.pickup_options.map((o) => `<option ${a.pickup === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`)
    box.innerHTML = `<form class="rsvp" id="rsvpForm" novalidate>
      <div class="seg"><label><input type="radio" name="go" value="yes" ${guest.rsvp !== 'no' ? 'checked' : ''}><span>Tôi sẽ tham dự</span></label>
      <label><input type="radio" name="go" value="no" ${guest.rsvp === 'no' ? 'checked' : ''}><span>Rất tiếc, không đến được</span></label></div>
      <div class="extras row2">${extras.join('')}</div>
      <div class="field"><label for="rNote">Lời nhắn cho ban tổ chức</label><textarea id="rNote" maxlength="500" placeholder="Ví dụ: tôi đến muộn khoảng 30 phút">${esc(guest.rsvp_note || '')}</textarea></div>
      <p class="form-error" id="rErr" hidden></p>
      <button class="btn solid" type="submit" id="rSend">Gửi phản hồi</button></form>`
    const form = document.getElementById('rsvpForm')
    const extrasEl = form.querySelector('.extras')
    const sync = () => { extrasEl.hidden = form.querySelector('input[name=go]:checked').value !== 'yes' || !extras.length }
    form.querySelectorAll('input[name=go]').forEach((r) => r.addEventListener('change', sync))
    sync()
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const val = (id) => { const el = document.getElementById(id); return el ? el.value : undefined }
      const attend = form.querySelector('input[name=go]:checked').value === 'yes'
      const body = { attend, note: val('rNote') || '' }
      if (attend) {
        if (cfg.plus) body.plus = Number(val('rPlus') || 0)
        if (cfg.food) body.food = val('rFood')
        if (cfg.size) body.size = val('rSize')
        if (cfg.pickup) body.pickup = val('rPick')
      }
      const err = document.getElementById('rErr')
      const send = document.getElementById('rSend')
      err.hidden = true
      send.disabled = true
      try {
        const res = await ctx.postRsvp(body)
        Object.assign(guest, res)
        showDone()
      } catch (ex) {
        err.textContent = ex.message
        err.hidden = false
        send.disabled = false
      }
    })
  }

  if (ctx.data.preview) {
    box.innerHTML = '<p class="muted" style="margin:14px 0 0">Bản xem thử: khách sẽ thấy ô xác nhận tham dự ở đây.</p>'
    return
  }
  if (guest.rsvp !== 'pending') showDone()
  else showForm()
}

export function bindCommon(ctx) {
  bindQR(ctx)
  bindCount(ctx)
  bindRSVP(ctx)
}

// ================================================================= 1. LED
function renderLed(ctx) {
  const { content: c, guest, event: ev } = ctx
  const seatOn = guest && guest.table_no
  const stats = (c.stats || []).filter((s) => s.value)
  const recap = c.show.stats && stats.length
    ? `<section><div class="eyebrow">Nhìn lại một năm</div><h2 class="sec-title">Những con số đáng nhớ</h2><div class="stats">${stats.map((s) => `<div class="stat"><div class="n">${esc(s.value)}</div><div class="l">${esc(s.label)}</div></div>`).join('')}</div></section>`
    : ''
  const countdown = c.show.countdown && ev.start_at
    ? `<section><div class="eyebrow">Đếm ngược</div><h2 class="sec-title">Đèn sẽ bật sau</h2><div class="count">${['Ngày', 'Giờ', 'Phút', 'Giây'].map((l, i) => `<div class="u"><canvas data-led-cd="${i}"></canvas><div class="ul">${l}</div></div>`).join('')}</div>
      <p class="small muted" style="margin:10px 0 0">Đón khách lúc ${esc(timeText(ev.start_at))}, ${esc(dateText(ev.start_at))}, giờ Việt Nam.</p></section>`
    : ''
  return {
    stage: `<header class="led-hero">${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}
        <div class="led-frame"><canvas id="ledHead" aria-label="${esc(c.headline || ev.title)}"></canvas></div>
        ${c.marquee ? `<div class="led-frame" style="padding:8px 0"><canvas id="ledMarquee" aria-label="${esc(c.marquee)}"></canvas></div>` : ''}
        ${c.tagline ? `<div class="led-sub">${esc(c.tagline)}</div>` : ''}</header>
      <section class="led-invite"><div class="who"><div class="kinh">Trân trọng kính mời</div><div class="name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="role">${roleLine(guest)}</div>` : ''}</div>
        ${seatOn ? `<div class="seat"><div class="d-label">${esc(c.seat_label || 'Bàn số')}</div><div class="led-frame" style="padding:8px 10px"><canvas id="ledSeat" aria-label="${esc(guest.table_no)}"></canvas></div></div>` : ''}</section>`,
    content: introSection(ctx) + detailsHTML(ctx) + countdown + recap + programSection(ctx, 'Lịch trình buổi tối')
      + rsvpSection(ctx) + qrSection(ctx, 'Check-in', 'Xuất trình mã này tại quầy đón khách.') + footHTML(ctx),
  }
}
function initLed(ctx) {
  const P = ctx.pal
  const C = { color: P.v.accent, dim: P.dim, glow: P.glow }
  const fx = ctx.fx
  const fw = (el) => el.parentNode.clientWidth - 24
  const head = document.getElementById('ledHead')
  const hm = sample(ctx.content.headline || ctx.event.title, 22, LED_FONT)
  const order = new Float32Array(hm.lit.length)
  for (let i = 0; i < order.length; i++) order[i] = Math.random() * 0.75 + ((i % hm.cols) / hm.cols) * 0.25
  const hp = Math.max(2.5, Math.min(10, fw(head) / hm.cols))
  if (fx === 'off') paint(head, hm, { pitch: hp, ...C })
  else {
    const t0 = performance.now()
    ctx.loop((t, h) => {
      const pr = Math.min(1, (t - t0) / 1300)
      paint(head, hm, { pitch: hp, order, progress: pr, ...C })
      if (pr >= 1) h.stop = true
    })
  }
  const mq = document.getElementById('ledMarquee')
  if (mq) {
    const extra = ctx.guest ? `   ·   ${guestName(ctx.guest).toUpperCase()}` : ''
    const mm = sample(`${ctx.content.marquee}${extra}   ·   `, 14, LED_FONT)
    const view = Math.max(40, Math.floor(fw(mq) / 5))
    const mp = fw(mq) / view
    if (fx === 'strong') {
      let off = 0
      let last = 0
      ctx.loop((t) => {
        if (t - last < 55) return
        last = t
        off = (off + 1) % mm.cols
        paint(mq, mm, { pitch: mp, viewCols: view, offset: off, ...C })
      })
    } else paint(mq, mm, { pitch: mp, viewCols: view, offset: 0, ...C })
  }
  const seat = document.getElementById('ledSeat')
  if (seat) {
    const sm = sample(String(ctx.guest.table_no), 16, LED_FONT)
    paint(seat, sm, { pitch: Math.min(5, 90 / sm.cols), color: P.v.accent2, dim: P.dim2, glow: P.glow2 })
  }
  if (document.querySelector('[data-led-cd]')) {
    const tick = () => {
      const d = diffParts(ctx.event.start_at, ctx.skew)
      document.querySelectorAll('[data-led-cd]').forEach((cv) => {
        const k = Number(cv.dataset.ledCd)
        const m = sample(k === 0 ? String(d[0]) : pad(d[k]), 15, LED_FONT)
        paint(cv, m, { pitch: Math.min(5, (cv.parentNode.clientWidth - 10) / Math.max(m.cols, 11)), ...C })
      })
    }
    tick()
    ctx.timers.push(setInterval(tick, 1000))
  }
  bindCommon(ctx)
}

// ================================================================= 2. ACCESS PASS
function renderPass(ctx) {
  const { content: c, guest, event: ev } = ctx
  const facts = []
  if (guest && guest.table_no) facts.push(`<div class="fact"><div class="v">${esc(guest.table_no)}</div><div class="s">${esc(c.seat_label || 'Xe · phòng')}</div></div>`)
  if (c.team_label && c.show.seat) facts.push(`<div class="fact"><div class="v">${esc(c.team_label)}</div><div class="s">Đội</div></div>`)
  const days = c.show.itinerary && c.itinerary.length
    ? `<section><div class="eyebrow">Lịch trình</div><div style="display:flex;flex-direction:column;gap:18px;margin-top:12px">${c.itinerary.map((d) => `<div>${d.day ? `<div class="day-h">${esc(d.day)}</div>` : ''}${programHTML(d.items)}</div>`).join('')}</div></section>`
    : ''
  const check = c.show.checklist && c.checklist.length
    ? `<section><div class="eyebrow">Đồ cần mang</div><h2 class="sec-title">Chuẩn bị hành lý</h2><div class="checklist">${c.checklist.map((t, i) => `<label><input type="checkbox" data-ck="${i}"><span>${esc(t)}</span></label>`).join('')}</div></section>`
    : ''
  const code = guest ? guest.code.toUpperCase().slice(0, 8) : 'GUEST'
  return {
    stage: `<header class="pass-hero">${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow" style="margin-top:14px">${esc(c.eyebrow)}</div>` : ''}<h1>${esc(c.headline || ev.title)}</h1>
        <div class="where">${esc([ev.venue, dateText(ev.start_at, ev.end_at)].filter(Boolean).join(' · '))}</div></header>
      <section class="gate" id="gate"><div class="reader"><div class="reader-led"></div><div class="reader-msg" id="readerMsg">Chạm thẻ để quẹt</div><div class="slot"></div></div>
        <button type="button" class="badge" id="badge" aria-label="Quẹt thẻ"><span class="badge-hole"></span>
        <span class="badge-top"><span>${brandShort(ctx)} · ACCESS PASS</span><span>${esc(ev.start_at ? fmtParts(ev.start_at).date.slice(-4) : '')}</span></span>
        <span class="badge-avatar">${esc(initials(guest ? guest.name : ''))}</span><span class="badge-name">${esc(guestName(guest))}</span>
        ${roleLine(guest) ? `<span class="badge-role">${roleLine(guest)}</span>` : ''}
        ${c.team_label && c.show.seat ? `<span class="badge-team">${esc(c.team_label)}</span>` : ''}
        <span class="badge-strip"><span>ID ${esc(code)}</span><span class="chip"></span></span></button>
        <div class="gate-hint">Chạm vào thẻ để quẹt</div></section>
      ${facts.length ? `<div class="facts">${facts.join('')}</div>` : ''}`,
    content: introSection(ctx) + detailsHTML(ctx, 'Tập trung') + countHTML(ctx) + days + check + programSection(ctx, 'Chương trình')
      + rsvpSection(ctx) + qrSection(ctx, 'Mã của bạn', 'Đưa mã này khi điểm danh lên xe và khi nhận phòng.') + footHTML(ctx),
  }
}
function initPass(ctx) {
  const gate = document.getElementById('gate')
  const msg = document.getElementById('readerMsg')
  const grant = () => { gate.classList.add('granted'); msg.textContent = `Access granted · Chào ${guestName(ctx.guest)}` }
  const swipe = () => {
    gate.classList.remove('granted')
    gate.classList.add('swipe')
    msg.textContent = 'Đang đọc thẻ…'
    setTimeout(() => { gate.classList.remove('swipe'); grant() }, ctx.fx === 'off' ? 0 : 520)
  }
  document.getElementById('badge').addEventListener('click', swipe)
  if (ctx.fx === 'strong') setTimeout(swipe, 700)
  else if (ctx.fx === 'off') grant()
  const key = `invite_ck:${ctx.guest ? ctx.guest.code : ctx.event.title}`
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') } catch { /* bộ nhớ trình duyệt bị chặn */ }
  document.querySelectorAll('[data-ck]').forEach((cb) => {
    cb.checked = Boolean(saved[cb.dataset.ck])
    cb.addEventListener('change', () => {
      saved[cb.dataset.ck] = cb.checked
      try { localStorage.setItem(key, JSON.stringify(saved)) } catch { /* bỏ qua */ }
    })
  })
  bindCommon(ctx)
}

// ================================================================= 3. IOT
function renderIot(ctx) {
  const { content: c, guest, event: ev } = ctx
  const y = c.years || 10
  const miles = c.show.milestones && c.milestones.length
    ? `<section><div class="eyebrow">Hành trình</div><h2 class="sec-title">${y} năm, từng mốc kết nối</h2><ol class="milestones" id="ms"><span class="signal" id="sig"></span>${c.milestones.map((m) => `<li><div class="y">${esc(m.year)}</div><div class="mt">${esc(m.title)}</div>${m.note ? `<div class="md">${esc(m.note)}</div>` : ''}</li>`).join('')}</ol></section>`
    : ''
  const startYear = ev.start_at ? Number(fmtParts(ev.start_at).date.slice(-4)) : null
  return {
    stage: `<header class="iot-hero">${brandHTML(ctx)}<canvas class="net" id="net" style="margin-top:14px" aria-label="${y}"></canvas>
        <h1><span>${y} năm</span> ${esc(c.headline || 'kết nối')}</h1>
        <div class="sub">${esc(c.eyebrow || '')}${startYear ? ` · ${startYear - y} – ${startYear}` : ''}</div></header>
      <section class="iot-card"><div class="kinh">Trân trọng kính mời</div><div class="name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="role">${roleLine(guest)}</div>` : ''}
        ${guest && guest.table_no ? `<div class="seatline">${esc(c.seat_label || 'Bàn số')} ${esc(guest.table_no)}</div>` : ''}
        ${c.tagline ? `<p style="margin:12px 0 0">${esc(c.tagline)}</p>` : ''}</section>`,
    content: introSection(ctx) + detailsHTML(ctx) + countHTML(ctx) + miles + programSection(ctx, 'Chương trình')
      + rsvpSection(ctx) + qrSection(ctx, 'Check-in', 'Xuất trình mã này tại cửa.') + footHTML(ctx),
  }
}
function initIot(ctx) {
  const P = ctx.pal
  const fx = ctx.fx
  const cv = document.getElementById('net')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = cv.clientWidth
  const H = cv.clientHeight
  cv.width = W * dpr
  cv.height = H * dpr
  const x = cv.getContext('2d')
  x.setTransform(dpr, 0, 0, dpr, 0, 0)
  const m = sample(String(ctx.content.years || 10), 48, LED_FONT)
  const pts = []
  const scale = Math.min((W * 0.7) / m.cols, (H * 0.82) / m.rows)
  const ox = (W - m.cols * scale) / 2
  const oy = (H - m.rows * scale) / 2
  for (let yy = 0; yy < m.rows; yy += 3) for (let xx = 0; xx < m.cols; xx += 3) if (m.lit[yy * m.cols + xx]) pts.push({ tx: ox + xx * scale, ty: oy + yy * scale, gold: Math.random() < 0.12 })
  for (let k = 0; k < 26; k++) pts.push({ tx: Math.random() * W, ty: Math.random() * H, amb: true })
  pts.forEach((p) => { p.x = Math.random() * W; p.y = Math.random() * H; p.ph = Math.random() * 6.28 })
  const link = scale * 4.6
  const t0 = performance.now()
  const still = fx !== 'strong'
  const draw = (t) => {
    const e = fx === 'off' ? 1 : Math.min(1, (t - t0) / 1800)
    const ease = 1 - Math.pow(1 - e, 3)
    const j = still ? 0 : 1
    x.clearRect(0, 0, W, H)
    pts.forEach((p) => {
      const a = p.amb ? 6 : 1.2
      p.cx = p.x + (p.tx - p.x) * ease + Math.sin(t / 900 + p.ph) * a * j
      p.cy = p.y + (p.ty - p.y) * ease + Math.cos(t / 1100 + p.ph) * a * j
    })
    x.lineWidth = 0.8
    for (let i = 0; i < pts.length; i++) {
      const A = pts[i]
      if (A.amb) continue
      for (let q = i + 1; q < pts.length; q++) {
        const B = pts[q]
        if (B.amb) continue
        const dx = A.cx - B.cx
        const dy = A.cy - B.cy
        const d = dx * dx + dy * dy
        if (d < link * link) {
          x.strokeStyle = `rgba(${P.rgb},${(0.5 * (1 - Math.sqrt(d) / link) * ease).toFixed(3)})`
          x.beginPath()
          x.moveTo(A.cx, A.cy)
          x.lineTo(B.cx, B.cy)
          x.stroke()
        }
      }
    }
    pts.forEach((p) => {
      x.fillStyle = p.amb ? 'rgba(160,160,190,.3)' : p.gold ? P.v.accent2 : P.v.accent
      x.beginPath()
      x.arc(p.cx, p.cy, p.amb ? 1.4 : 2.1, 0, 6.2832)
      x.fill()
    })
    return e >= 1
  }
  if (fx === 'off') draw(performance.now())
  else {
    let running = true
    ctx.loop((t, h) => {
      if (!running) return
      if (draw(t) && still) h.stop = true
    })
    const io = new IntersectionObserver((es) => { running = es[0].isIntersecting })
    io.observe(cv)
    ctx.observers.push(io)
  }
  const ms = document.getElementById('ms')
  if (ms) {
    const sig = document.getElementById('sig')
    const items = ms.querySelectorAll('li')
    const onScroll = () => {
      const r = ms.getBoundingClientRect()
      const vh = window.innerHeight
      const pr = Math.max(0, Math.min(1, (vh * 0.7 - r.top) / r.height))
      sig.style.height = `${pr * (r.height - 12)}px`
      items.forEach((li) => li.classList.toggle('on', li.getBoundingClientRect().top < vh * 0.7))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
  }
  bindCommon(ctx)
}

// ================================================================= 4. CLASSIC
function renderClassic(ctx) {
  const { content: c, guest, event: ev } = ctx
  const mono = ctx.company.logo_url ? `<img src="${esc(ctx.company.logo_url)}" alt="">` : brandShort(ctx)
  const company = ctx.company.name ? `<div class="cl-company">${esc(ctx.company.name)}</div>` : ''
  return {
    stage: `<section class="cl-frame"><div class="cl-mono${ctx.company.logo_url ? ' has-img' : ''}">${mono}</div>${company}<div class="cl-kicker">${esc(c.eyebrow || 'Trân trọng kính mời')}</div>
        <div class="cl-name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="cl-role">${roleLine(guest)}</div>` : ''}
        <div class="cl-rule"><span></span>◆<span></span></div><div class="cl-to">tới dự</div>
        <h1 class="cl-title">${esc(c.headline || ev.title)}</h1>
        ${ev.start_at ? `<div class="cl-date">${esc(dateText(ev.start_at, ev.end_at))} · ${esc(timeText(ev.start_at))}</div>` : ''}
        ${guest && guest.table_no ? `<div class="cl-seat">${esc(c.seat_label || 'Bàn số')} ${esc(guest.table_no)}</div>` : ''}</section>`,
    content: introSection(ctx) + detailsHTML(ctx) + countHTML(ctx) + programSection(ctx, 'Trình tự buổi lễ')
      + rsvpSection(ctx) + qrSection(ctx, 'Check-in', 'Quý khách vui lòng xuất trình mã này tại sảnh đón tiếp.') + footHTML(ctx),
  }
}

// ================================================================= 5. MINI
function renderMini(ctx) {
  const { content: c, guest, event: ev } = ctx
  let bars = ''
  for (let i = 0; i < 28; i++) {
    const h = ((Math.sin(i * 1.7) + 1) / 2) * 0.7 + Math.abs(Math.sin(i * 0.45)) * 0.3
    bars += `<i style="--i:${i};--h:${h.toFixed(2)}"></i>`
  }
  return {
    stage: `<section class="mn-hero"><div class="eq" aria-hidden="true">${bars}</div>${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}
        <h1 class="mn-title">${esc(c.headline || ev.title)}</h1>
        ${ev.start_at ? `<div class="mn-when">${esc(dateText(ev.start_at, ev.end_at))} · ${esc(timeText(ev.start_at))}</div>` : ''}
        ${ev.venue ? `<div class="muted small">${esc([ev.venue, ev.address].filter(Boolean).join(', '))}</div>` : ''}
        <div class="mn-who"><span class="mn-av">${esc(initials(guest ? guest.name : ''))}</span><span>Mời ${esc(guestName(guest))}${c.tagline ? ` · ${esc(c.tagline)}` : ''}</span></div></section>`,
    content: introSection(ctx, 'Lời nhắn') + detailsHTML(ctx, 'Có mặt') + countHTML(ctx) + programSection(ctx, 'Chương trình')
      + rsvpSection(ctx) + qrSection(ctx, 'Mã vào cửa', 'Xuất trình mã này khi đến.') + footHTML(ctx),
  }
}

export const BASE_RENDERERS = {
  led: [renderLed, initLed],
  pass: [renderPass, initPass],
  iot: [renderIot, initIot],
  classic: [renderClassic, bindCommon],
  mini: [renderMini, bindCommon],
}
