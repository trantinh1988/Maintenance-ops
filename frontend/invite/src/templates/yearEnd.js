// Mẫu Tất niên: Chuyến bay năm mới · Pháo hoa giao thừa · Bảng giờ lật · Đêm vinh quang.
import {
  bindCommon, brandHTML, brandShort, dateText, diffParts, esc, fmtParts, guestName, pad, roleLine, timeText,
} from '../layouts.js'
import { yearEndContent, yearPair } from './common.js'

const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21 15.5v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V8.5l-8 5v2l8-2.5V18l-2 1.5V21l3.5-1 3.5 1v-1.5L13 18v-5z" transform="rotate(90 12 12)"/></svg>'

function seatHTML(ctx, cls) {
  const g = ctx.guest
  return g && g.table_no ? `<div class="${cls}"><span>${esc(ctx.content.seat_label || 'Bàn số')}</span><b>${esc(g.table_no)}</b></div>` : ''
}

// ================================================================= Chuyến bay năm mới
function renderBoarding(ctx) {
  const { content: c, guest, event: ev } = ctx
  const [y0, y1] = yearPair(ctx)
  const code = guest ? guest.code.toUpperCase().slice(0, 6) : 'GUEST'
  const flight = `${brandShort(ctx)} ${ev.start_at ? fmtParts(ev.start_at).dayMonth.replace('.', '') : y1}`
  const cell = (label, value, cls = '') => `<div class="bp-cell ${cls}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`
  return {
    stage: `<header class="bp-hero">${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}
        <h1 class="bp-title">${esc(c.headline || ev.title)}</h1></header>
      <section class="bp" aria-label="Thẻ lên máy bay">
        <div class="bp-head"><span>BOARDING PASS</span><span>${esc(flight)}</span></div>
        <div class="bp-route">
          <div class="bp-city"><b>${y0}</b><small>${esc(c.marquee ? 'Năm cũ' : 'Khởi hành')}</small></div>
          <div class="bp-path"><span class="bp-plane">${PLANE}</span></div>
          <div class="bp-city r"><b>${y1}</b><small>Năm mới</small></div>
        </div>
        ${c.tagline ? `<p class="bp-tag">${esc(c.tagline)}</p>` : ''}
        <div class="bp-grid">
          ${cell('Hành khách', guestName(guest), 'wide')}
          ${roleLine(guest) ? `<div class="bp-cell wide"><span>Đơn vị</span><b class="sm">${roleLine(guest)}</b></div>` : ''}
          ${ev.start_at ? cell('Ngày', dateText(ev.start_at)) + cell('Lên máy bay', timeText(ev.start_at), 'accent') : ''}
          ${guest && guest.table_no ? cell(c.seat_label || 'Bàn số', guest.table_no, 'accent') : ''}
          ${cell('Chuyến bay', flight)}
        </div>
        <div class="bp-tear" aria-hidden="true"></div>
        <div class="bp-stub"><div class="bp-bars" aria-hidden="true"></div><span>${esc(code)}</span></div>
      </section>`,
    content: yearEndContent(ctx),
  }
}

// ================================================================= Pháo hoa
function renderFireworks(ctx) {
  const { content: c, guest, event: ev } = ctx
  const [, y1] = yearPair(ctx)
  return {
    stage: `<section class="fw-hero">${brandHTML(ctx)}<div class="fw-sky"><canvas id="fw" aria-hidden="true"></canvas>
        <div class="fw-over">${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}<div class="fw-year">${y1}</div>
        <div class="fw-head">${esc(c.headline || ev.title)}</div>${c.tagline ? `<div class="fw-tag">${esc(c.tagline)}</div>` : ''}</div></div></section>
      <section class="fw-card"><div class="kinh">Trân trọng kính mời</div><div class="fw-name">${esc(guestName(guest))}</div>
        ${roleLine(guest) ? `<div class="role">${roleLine(guest)}</div>` : ''}${seatHTML(ctx, 'fw-seat')}</section>`,
    content: yearEndContent(ctx),
  }
}

function initFireworks(ctx) {
  const cv = document.getElementById('fw')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = cv.clientWidth
  const H = cv.clientHeight
  cv.width = W * dpr
  cv.height = H * dpr
  const x = cv.getContext('2d')
  x.scale(dpr, dpr)
  const colors = [ctx.pal.v.accent, ctx.pal.v.accent2, ctx.pal.v.fg]
  const sparks = []
  const rockets = []
  const burst = (bx, by) => {
    const col = colors[Math.floor(Math.random() * colors.length)]
    const n = 46 + Math.floor(Math.random() * 20)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const sp = 1.4 + Math.random() * 2.2
      sparks.push({ x: bx, y: by, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, col })
    }
  }
  const launch = () => rockets.push({ x: W * (0.15 + Math.random() * 0.7), y: H, vy: -(4.2 + Math.random() * 1.6), ty: H * (0.18 + Math.random() * 0.3) })
  if (ctx.fx === 'off') {
    for (let i = 0; i < 70; i++) {
      x.fillStyle = colors[i % colors.length]
      x.globalAlpha = 0.3 + Math.random() * 0.6
      x.beginPath(); x.arc(Math.random() * W, Math.random() * H * 0.7, Math.random() * 1.6 + 0.4, 0, 6.2832); x.fill()
    }
    x.globalAlpha = 1
    bindCommon(ctx)
    return
  }
  let launched = 0
  let last = 0
  const maxRockets = ctx.fx === 'soft' ? 4 : Infinity
  let running = true
  const io = new IntersectionObserver((es) => { running = es[0].isIntersecting })
  io.observe(cv)
  ctx.observers.push(io)
  ctx.loop((t, h) => {
    if (!running) return
    if (launched < maxRockets && t - last > (ctx.fx === 'soft' ? 450 : 750)) { launch(); launched += 1; last = t }
    x.globalCompositeOperation = 'destination-out'
    x.fillStyle = 'rgba(0,0,0,.22)'
    x.fillRect(0, 0, W, H)
    x.globalCompositeOperation = 'lighter'
    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i]
      r.y += r.vy
      x.fillStyle = colors[0]
      x.fillRect(r.x - 1, r.y, 2, 6)
      if (r.y <= r.ty) { burst(r.x, r.y); rockets.splice(i, 1) }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]
      s.x += s.vx; s.y += s.vy; s.vy += 0.035; s.vx *= 0.985; s.vy *= 0.985; s.life -= 0.012
      if (s.life <= 0) { sparks.splice(i, 1); continue }
      x.globalAlpha = s.life
      x.fillStyle = s.col
      x.beginPath(); x.arc(s.x, s.y, 1.7, 0, 6.2832); x.fill()
    }
    x.globalAlpha = 1
    x.globalCompositeOperation = 'source-over'
    if (launched >= maxRockets && !rockets.length && !sparks.length) h.stop = true
  })
  bindCommon(ctx)
}

// ================================================================= Bảng giờ lật
const FLAP_CHARS = 'ABCDEFGHIKLMNOPQRSTUVXY0123456789'
const tiles = (text, cls = '') => [...String(text)].map((ch) => `<span class="fc-tile ${cls}" data-final="${esc(ch)}">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')

function renderFlip(ctx) {
  const { content: c, guest, event: ev } = ctx
  const head = (c.headline || ev.title).toUpperCase().slice(0, 16)
  const rows = [['SỰ KIỆN', head]]
  if (ev.start_at) {
    const p = fmtParts(ev.start_at)
    rows.push(['NGÀY', p.date.slice(0, 6) + p.date.slice(-2)], ['GIỜ', p.time])
  }
  if (guest && guest.table_no) rows.push([(c.seat_label || 'BÀN SỐ').toUpperCase(), guest.table_no.toUpperCase().slice(0, 8)])
  const count = c.show.countdown && ev.start_at
    ? `<div class="fc-count">${['NGÀY', 'GIỜ', 'PHÚT', 'GIÂY'].map((l, i) => `<div class="fc-unit"><div class="fc-tiles" data-cd-flap="${i}">${tiles(i === 0 ? '000' : '00')}</div><small>${l}</small></div>`).join('')}</div>`
    : ''
  return {
    stage: `<header>${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow" style="margin-top:12px">${esc(c.eyebrow)}</div>` : ''}</header>
      <section class="fc-board" aria-label="${esc(head)}"><div class="fc-top"><span>KHỞI HÀNH · DEPARTURES</span><span class="fc-dot"></span></div>
        ${rows.map(([l, v]) => `<div class="fc-row"><div class="fc-label">${esc(l)}</div><div class="fc-tiles">${tiles(v)}</div></div>`).join('')}
        ${count}</section>
      <section class="fc-invite"><div class="kinh">Trân trọng kính mời</div><div class="fc-name">${esc(guestName(guest))}</div>
        ${roleLine(guest) ? `<div class="role">${roleLine(guest)}</div>` : ''}${c.tagline ? `<p class="muted" style="margin:10px 0 0">${esc(c.tagline)}</p>` : ''}</section>`,
    content: yearEndContent(ctx, { count: false }),
  }
}

function scramble(el, rounds) {
  const final = el.dataset.final
  if (final === ' ' || rounds <= 0) return
  let n = 0
  const id = setInterval(() => {
    n += 1
    if (n >= rounds) { el.textContent = final; clearInterval(id); return }
    el.textContent = FLAP_CHARS[Math.floor(Math.random() * FLAP_CHARS.length)]
  }, 55)
}

function initFlip(ctx) {
  const rounds = ctx.fx === 'strong' ? 12 : ctx.fx === 'soft' ? 5 : 0
  document.querySelectorAll('.fc-board .fc-row .fc-tile').forEach((el, i) => setTimeout(() => scramble(el, rounds + (i % 6)), rounds ? i * 18 : 0))
  const groups = document.querySelectorAll('[data-cd-flap]')
  if (groups.length) {
    const tick = () => {
      const d = diffParts(ctx.event.start_at, ctx.skew)
      groups.forEach((g) => {
        const k = Number(g.dataset.cdFlap)
        const text = k === 0 ? String(d[0]).padStart(3, '0') : pad(d[k])
        const cells = g.querySelectorAll('.fc-tile')
        ;[...text].forEach((ch, i) => {
          const cell = cells[i]
          if (!cell || cell.textContent === ch) return
          cell.textContent = ch
          if (ctx.fx !== 'off') { cell.classList.remove('flip'); void cell.offsetWidth; cell.classList.add('flip') }
        })
      })
    }
    tick()
    ctx.timers.push(setInterval(tick, 1000))
  }
  bindCommon(ctx)
}

// ================================================================= Đêm vinh quang
function renderRedCarpet(ctx) {
  const { content: c, guest, event: ev } = ctx
  const serial = guest ? guest.code.toUpperCase().slice(0, 6) : '000000'
  return {
    stage: `<section class="rc-stage">${brandHTML(ctx)}<div class="rc-beams" aria-hidden="true"><i></i><i></i></div>
        ${c.eyebrow ? `<div class="rc-kicker">${esc(c.eyebrow)}</div>` : ''}<h1 class="rc-title">${esc(c.headline || ev.title)}</h1>
        ${c.tagline ? `<p class="rc-tag">${esc(c.tagline)}</p>` : ''}</section>
      <section class="rc-ticket" aria-label="Vé mời">
        <div class="rc-main"><div class="rc-admit">ADMIT ONE · VÉ MỜI</div><div class="rc-name">${esc(guestName(guest))}</div>
          ${roleLine(guest) ? `<div class="rc-role">${roleLine(guest)}</div>` : ''}
          <div class="rc-meta">${esc([ev.start_at ? `${dateText(ev.start_at)} · ${timeText(ev.start_at)}` : '', ev.venue].filter(Boolean).join(' — '))}</div></div>
        <div class="rc-stub"><span>${esc(c.seat_label || 'Bàn số')}</span><b>${esc(guest && guest.table_no ? guest.table_no : '★')}</b><small>Nº ${esc(serial)}</small></div>
      </section>`,
    content: yearEndContent(ctx),
  }
}

export const YEAR_END_RENDERERS = {
  boarding: [renderBoarding, bindCommon],
  fireworks: [renderFireworks, initFireworks],
  flipclock: [renderFlip, initFlip],
  redcarpet: [renderRedCarpet, bindCommon],
}
