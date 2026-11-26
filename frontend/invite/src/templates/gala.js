// Mẫu Gala & tiệc khác: Art Deco · Đá cẩm thạch · Hoa trang nhã · Nhung & ánh nến · Khai trương · Đêm nhạc Jazz · Tiệc vườn · Tối giản.
import { bindCommon, brandHTML, brandShort, dateText, esc, fmtParts, guestName, roleLine, timeText } from '../layouts.js'
import { confetti, inviteCard, standardContent } from './common.js'

const galaContent = (ctx) => standardContent(ctx, { programTitle: 'Trình tự buổi lễ' })
const whenLine = (ev) => (ev.start_at ? `${dateText(ev.start_at)} · ${timeText(ev.start_at)}` : '')
const head = (ctx) => esc(ctx.content.headline || ctx.event.title)
const kicker = (ctx, cls) => (ctx.content.eyebrow ? `<div class="${cls}">${esc(ctx.content.eyebrow)}</div>` : '')
const tagline = (ctx, cls = 'ga-tag') => (ctx.content.tagline ? `<p class="${cls}">${esc(ctx.content.tagline)}</p>` : '')

// ================================================================= Art Deco
function renderArtDeco(ctx) {
  const rays = Array.from({ length: 13 }, (_, i) => `<line x1="150" y1="130" x2="${(150 + Math.cos(Math.PI + (i * Math.PI) / 12) * 140).toFixed(1)}" y2="${(130 + Math.sin(Math.PI + (i * Math.PI) / 12) * 140).toFixed(1)}"/>`).join('')
  return {
    stage: `<section class="ad"><svg viewBox="0 0 300 140" class="ad-fan" aria-hidden="true"><g class="ad-rays">${rays}</g>
        <path d="M60 130 A90 90 0 0 1 240 130" class="ad-arc"/><path d="M96 130 A54 54 0 0 1 204 130" class="ad-arc"/><circle cx="150" cy="130" r="16" class="ad-sun"/></svg>
        <div class="ad-frame">${brandHTML(ctx)}${kicker(ctx, 'ad-kick')}<h1 class="ad-title">${head(ctx)}</h1>
        <div class="ad-steps" aria-hidden="true"><i></i><i></i><i></i></div>
        ${whenLine(ctx.event) ? `<div class="ad-when">${esc(whenLine(ctx.event))}</div>` : ''}${tagline(ctx)}</div></section>${inviteCard(ctx, 'lux-card')}`,
    content: galaContent(ctx),
  }
}

// ================================================================= Đá cẩm thạch
function renderMarble(ctx) {
  const { guest, event: ev } = ctx
  return {
    stage: `<section class="mb">${brandHTML(ctx)}<div class="mb-mono">${esc(brandShort(ctx))}</div>${kicker(ctx, 'mb-kick')}
        <h1 class="mb-title">${head(ctx)}</h1><div class="mb-line"></div><div class="mb-to">Trân trọng kính mời</div>
        <div class="mb-name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="mb-role">${roleLine(guest)}</div>` : ''}
        ${whenLine(ev) ? `<div class="mb-when">${esc(whenLine(ev))}</div>` : ''}
        ${guest && guest.table_no ? `<div class="mb-seat">${esc(ctx.content.seat_label || 'Bàn số')} ${esc(guest.table_no)}</div>` : ''}${tagline(ctx)}</section>`,
    content: galaContent(ctx),
  }
}

// ================================================================= Hoa trang nhã
function peony(x, y, s, rot) {
  const petals = [0, 60, 120, 180, 240, 300].map((a) => `<path d="M0 0 C-14 -10 -12 -30 0 -34 C12 -30 14 -10 0 0Z" transform="rotate(${a})" class="fl-p"/>`).join('')
  const inner = [30, 150, 270].map((a) => `<path d="M0 0 C-8 -6 -7 -18 0 -20 C7 -18 8 -6 0 0Z" transform="rotate(${a})" class="fl-p2"/>`).join('')
  const leaves = `<path d="M0 0 C30 -6 58 6 70 24 C44 26 20 18 0 0Z" class="fl-l" transform="rotate(${rot})"/><path d="M0 0 C26 6 48 26 52 48 C30 40 12 24 0 0Z" class="fl-l" transform="rotate(${rot + 70})"/>`
  return `<g transform="translate(${x} ${y}) scale(${s})">${leaves}${petals}${inner}<circle r="5" class="fl-c"/></g>`
}
function renderFloral(ctx) {
  const { guest, event: ev } = ctx
  return {
    stage: `<section class="fl"><svg class="fl-corner tl" viewBox="0 0 160 160" aria-hidden="true">${peony(44, 44, 1, 20)}${peony(102, 22, 0.6, 60)}${peony(20, 104, 0.55, -10)}</svg>
        <svg class="fl-corner br" viewBox="0 0 160 160" aria-hidden="true">${peony(116, 116, 1, 200)}${peony(58, 138, 0.6, 240)}${peony(140, 56, 0.55, 170)}</svg>
        <div class="fl-body">${brandHTML(ctx)}${kicker(ctx, 'fl-kick')}<h1 class="fl-title">${head(ctx)}</h1><div class="fl-to">trân trọng kính mời</div>
        <div class="fl-name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="fl-role">${roleLine(guest)}</div>` : ''}
        ${whenLine(ev) ? `<div class="fl-when">${esc(whenLine(ev))}</div>` : ''}
        ${guest && guest.table_no ? `<div class="fl-seat">${esc(ctx.content.seat_label || 'Bàn số')} ${esc(guest.table_no)}</div>` : ''}${tagline(ctx, 'fl-tag')}</div></section>`,
    content: galaContent(ctx),
  }
}

// ================================================================= Nhung & ánh nến
function renderVelvet(ctx) {
  return {
    stage: `<section class="vv"><canvas id="bokeh" aria-hidden="true"></canvas><div class="vv-over">${brandHTML(ctx)}${kicker(ctx, 'vv-kick')}
        <h1 class="vv-title">${head(ctx)}</h1>${whenLine(ctx.event) ? `<div class="vv-when">${esc(whenLine(ctx.event))}</div>` : ''}${tagline(ctx)}</div></section>${inviteCard(ctx, 'lux-card')}`,
    content: galaContent(ctx),
  }
}
function initVelvet(ctx) {
  const cv = document.getElementById('bokeh')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = cv.clientWidth
  const H = cv.clientHeight
  cv.width = W * dpr
  cv.height = H * dpr
  const x = cv.getContext('2d')
  x.scale(dpr, dpr)
  const rgb = ctx.pal.rgb || '243,207,134'
  const dots = Array.from({ length: 26 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 8 + Math.random() * 26, a: 0.06 + Math.random() * 0.18, v: 0.1 + Math.random() * 0.25, p: Math.random() * 6.28 }))
  const draw = (t) => {
    x.clearRect(0, 0, W, H)
    dots.forEach((d) => {
      const yy = ((d.y - (t / 1000) * d.v * 10) % (H + 60) + H + 60) % (H + 60) - 30
      const g = x.createRadialGradient(d.x, yy, 0, d.x, yy, d.r)
      const a = d.a * (0.75 + 0.25 * Math.sin(t / 900 + d.p))
      g.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`)
      g.addColorStop(1, `rgba(${rgb},0)`)
      x.fillStyle = g
      x.beginPath(); x.arc(d.x, yy, d.r, 0, 6.2832); x.fill()
    })
  }
  if (ctx.fx !== 'strong') draw(0)
  else {
    let running = true
    const io = new IntersectionObserver((es) => { running = es[0].isIntersecting })
    io.observe(cv)
    ctx.observers.push(io)
    ctx.loop((t) => { if (running) draw(t) })
  }
  bindCommon(ctx)
}

// ================================================================= Khai trương
function renderOpening(ctx) {
  return {
    stage: `<section class="op" id="op">${brandHTML(ctx)}${kicker(ctx, 'op-kick')}<h1 class="op-title">${head(ctx)}</h1>
        <svg viewBox="0 0 320 120" class="op-svg" role="img" aria-label="Dải băng khai trương">
          <g class="op-left"><path d="M0 52 H150 V70 H0Z" class="op-rb"/></g><g class="op-right"><path d="M170 52 H320 V70 H170Z" class="op-rb"/></g>
          <g class="op-bow"><path d="M160 61 C130 30 118 50 128 66 C136 78 150 70 160 61 C170 70 184 78 192 66 C202 50 190 30 160 61Z" class="op-rb"/>
            <path d="M160 61 L146 104 L156 98 L160 108 Z M160 61 L174 104 L164 98 L160 108Z" class="op-rb"/><circle cx="160" cy="61" r="8" class="op-knot"/></g></svg>
        <button type="button" class="btn solid" id="opCut">Cắt băng khánh thành</button>
        ${whenLine(ctx.event) ? `<div class="op-when">${esc(whenLine(ctx.event))}</div>` : ''}${tagline(ctx)}</section>${inviteCard(ctx, 'lux-card')}`,
    content: galaContent(ctx),
  }
}
function initOpening(ctx) {
  const op = document.getElementById('op')
  const btn = document.getElementById('opCut')
  const cut = (fx) => {
    if (op.classList.contains('cut')) return
    op.classList.add('cut')
    btn.hidden = true
    if (fx) confetti(ctx, [ctx.pal.v.accent, ctx.pal.v.ribbon, ctx.pal.v.fg], { count: 110 })
  }
  btn.addEventListener('click', () => cut(true))
  if (ctx.fx === 'off') cut(false)
  bindCommon(ctx)
}

// ================================================================= Đêm nhạc Jazz
function renderJazz(ctx) {
  const notes = ['♪', '♫', '♩', '♬']
  return {
    stage: `<section class="jz">${brandHTML(ctx)}<div class="jz-stage"><svg viewBox="0 0 240 240" class="jz-rec" aria-hidden="true">
          <g class="jz-disc"><circle cx="120" cy="120" r="110" class="jz-v"/>${[96, 82, 68, 54].map((r) => `<circle cx="120" cy="120" r="${r}" class="jz-groove"/>`).join('')}
          <circle cx="120" cy="120" r="34" class="jz-label"/><text x="120" y="117" text-anchor="middle" class="jz-lt">${esc(brandShort(ctx))}</text>
          <text x="120" y="132" text-anchor="middle" class="jz-ls">${esc(ctx.event.start_at ? fmtParts(ctx.event.start_at).date : 'LIVE')}</text><circle cx="120" cy="120" r="3" class="jz-hole"/></g>
          <path d="M226 20 L196 120 L172 138" class="jz-arm"/><circle cx="226" cy="20" r="8" class="jz-pivot"/></svg>
          ${notes.map((n, i) => `<span class="jz-note" style="--i:${i}">${n}</span>`).join('')}</div>
        ${kicker(ctx, 'jz-kick')}<h1 class="jz-title">${head(ctx)}</h1>${tagline(ctx)}</section>${inviteCard(ctx, 'lux-card')}`,
    content: galaContent(ctx),
  }
}

// ================================================================= Tiệc vườn
function renderGarden(ctx) {
  const bulbs = Array.from({ length: 11 }, (_, i) => {
    const x = 10 + i * 30
    const y = 20 + Math.sin((i / 10) * Math.PI) * 34
    return `<g class="gd-bulb" style="--d:${(i % 4) * 0.4}s"><line x1="${x}" y1="${y}" x2="${x}" y2="${y + 8}" class="gd-wire"/><circle cx="${x}" cy="${y + 14}" r="6"/></g>`
  }).join('')
  const leaves = Array.from({ length: 14 }, (_, i) => `<path d="M${i * 24} 120 C${i * 24 + 6} ${96 - (i % 3) * 8} ${i * 24 + 22} ${98 - (i % 2) * 10} ${i * 24 + 26} 120Z" class="gd-leaf${i % 2 ? ' b' : ''}"/>`).join('')
  return {
    stage: `<section class="gd"><svg viewBox="0 0 320 120" class="gd-svg" preserveAspectRatio="none" aria-hidden="true"><path d="M0 18 Q160 90 320 18" class="gd-wire"/>${bulbs}</svg>
        <div class="gd-body">${brandHTML(ctx)}${kicker(ctx, 'gd-kick')}<h1 class="gd-title">${head(ctx)}</h1>
        ${whenLine(ctx.event) ? `<div class="gd-when">${esc(whenLine(ctx.event))}${ctx.event.venue ? ` · ${esc(ctx.event.venue)}` : ''}</div>` : ''}${tagline(ctx)}</div>
        <svg viewBox="0 0 320 120" class="gd-hedge" preserveAspectRatio="none" aria-hidden="true">${leaves}</svg></section>${inviteCard(ctx, 'lux-card', 'Thân mời')}`,
    content: galaContent(ctx),
  }
}

// ================================================================= Tối giản sang trọng
function renderMinimal(ctx) {
  const { guest, event: ev } = ctx
  const p = ev.start_at ? fmtParts(ev.start_at) : null
  return {
    stage: `<section class="mn2">${brandHTML(ctx)}${kicker(ctx, 'mn2-kick')}<h1 class="mn2-title">${head(ctx)}</h1>
        ${p ? `<div class="mn2-date"><b>${esc(p.date.slice(0, 2))}</b><span>${esc(p.date.slice(3))}<br>${esc(p.weekday)} · ${esc(p.time)}</span></div>` : ''}
        <div class="mn2-to">Kính mời</div><div class="mn2-name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="mn2-role">${roleLine(guest)}</div>` : ''}
        ${guest && guest.table_no ? `<div class="mn2-seat">${esc(ctx.content.seat_label || 'Bàn số')} — ${esc(guest.table_no)}</div>` : ''}${tagline(ctx, 'mn2-tag')}</section>`,
    content: galaContent(ctx),
  }
}

export const GALA_RENDERERS = {
  artdeco: [renderArtDeco, bindCommon],
  marble: [renderMarble, bindCommon],
  floral: [renderFloral, bindCommon],
  velvet: [renderVelvet, initVelvet],
  opening: [renderOpening, initOpening],
  jazz: [renderJazz, bindCommon],
  garden: [renderGarden, bindCommon],
  minimal: [renderMinimal, bindCommon],
}
