// Mẫu Tất niên (bộ 2, trang trọng): Thiệp mạ vàng · Ly sâm panh · Khoảnh khắc giao thừa · Đèn lồng xuân · Thành phố lên đèn.
import { bindCommon, brandHTML, dateText, esc, guestName, roleLine, timeText } from '../layouts.js'
import { inviteCard, yearEndContent, yearPair } from './common.js'

const whenLine = (ev) => (ev.start_at ? `${dateText(ev.start_at)} · ${timeText(ev.start_at)}` : '')

// ================================================================= Thiệp mạ vàng
function renderGoldfoil(ctx) {
  const { content: c, guest, event: ev } = ctx
  const corner = '<svg viewBox="0 0 60 60" aria-hidden="true"><path d="M2 58 V14 L14 2 H58 M8 58 V18 L18 8 H58 M2 30 H30 V2" /><circle cx="30" cy="30" r="3"/></svg>'
  return {
    stage: `<section class="gf">${['tl', 'tr', 'bl', 'br'].map((k) => `<span class="gf-c gf-${k}">${corner}</span>`).join('')}
        ${brandHTML(ctx)}${c.eyebrow ? `<div class="gf-kick">${esc(c.eyebrow)}</div>` : ''}
        <h1 class="gf-title">${esc(c.headline || ev.title)}</h1>
        <div class="gf-rule"><i></i><b>◆</b><i></i></div>
        <div class="gf-to">Trân trọng kính mời</div><div class="gf-name">${esc(guestName(guest))}</div>
        ${roleLine(guest) ? `<div class="gf-role">${roleLine(guest)}</div>` : ''}
        ${whenLine(ev) ? `<div class="gf-when">${esc(whenLine(ev))}</div>` : ''}
        ${guest && guest.table_no ? `<div class="gf-seat">${esc(c.seat_label || 'Bàn số')} ${esc(guest.table_no)}</div>` : ''}
        ${c.tagline ? `<p class="gf-tag">${esc(c.tagline)}</p>` : ''}</section>`,
    content: yearEndContent(ctx),
  }
}

// ================================================================= Ly sâm panh
function renderChampagne(ctx) {
  const { content: c, event: ev } = ctx
  const flute = (x, rot) => `<g transform="translate(${x} 20) rotate(${rot} 30 168)">
      <path d="M8 0 H52 L46 92 Q30 110 14 92Z" class="cp-glass"/><path d="M12 30 H48 L44 90 Q30 104 16 90Z" class="cp-wine"/>
      <rect x="28" y="104" width="4" height="62" class="cp-glass-s"/><ellipse cx="30" cy="168" rx="20" ry="5" class="cp-glass-s"/>
      ${[0, 1, 2, 3, 4].map((i) => `<circle cx="${20 + (i * 7) % 22}" cy="80" r="${1.4 + (i % 3) * 0.6}" class="cp-bub" style="--d:${i * 0.45}s"/>`).join('')}</g>`
  return {
    stage: `<section class="cp-hero">${brandHTML(ctx)}<svg viewBox="0 0 240 200" class="cp-svg" aria-hidden="true">
        <g class="cp-spark">${[[118, 18], [104, 30], [134, 28], [120, 6]].map(([x, y], i) => `<path d="M${x} ${y - 5} L${x + 1.5} ${y - 1.5} L${x + 5} ${y} L${x + 1.5} ${y + 1.5} L${x} ${y + 5} L${x - 1.5} ${y + 1.5} L${x - 5} ${y} L${x - 1.5} ${y - 1.5}Z" style="--d:${i * 0.3}s"/>`).join('')}</g>
        ${flute(36, 11)}${flute(144, -11)}</svg>
        ${c.eyebrow ? `<div class="cp-kick">${esc(c.eyebrow)}</div>` : ''}<h1 class="cp-title">${esc(c.headline || ev.title)}</h1>
        ${c.tagline ? `<p class="cp-tag">${esc(c.tagline)}</p>` : ''}</section>${inviteCard(ctx, 'lux-card')}`,
    content: yearEndContent(ctx),
  }
}

// ================================================================= Khoảnh khắc giao thừa
function renderClock(ctx) {
  const { content: c, event: ev } = ctx
  const [, y1] = yearPair(ctx)
  const roman = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
  const nums = roman.map((r, i) => {
    const a = (i * 30 - 90) * (Math.PI / 180)
    return `<text x="${(120 + Math.cos(a) * 82).toFixed(1)}" y="${(124 + Math.sin(a) * 82).toFixed(1)}" text-anchor="middle" class="cl-num">${r}</text>`
  }).join('')
  const ticks = Array.from({ length: 60 }, (_, i) => `<line x1="120" y1="${i % 5 ? 18 : 14}" x2="120" y2="22" transform="rotate(${i * 6} 120 120)" class="cl-tick${i % 5 ? '' : ' big'}"/>`).join('')
  return {
    stage: `<section class="clk">${brandHTML(ctx)}<svg viewBox="0 0 240 240" class="clk-svg" role="img" aria-label="Đồng hồ sắp điểm 12 giờ">
        <circle cx="120" cy="120" r="112" class="cl-ring"/><circle cx="120" cy="120" r="104" class="cl-face"/>${ticks}${nums}
        <text x="120" y="168" text-anchor="middle" class="cl-year">${y1}</text>
        <line x1="120" y1="120" x2="120" y2="64" class="cl-h" transform="rotate(-6 120 120)"/>
        <line x1="120" y1="120" x2="120" y2="36" class="cl-m"/><circle cx="120" cy="120" r="5" class="cl-pin"/></svg>
        ${c.eyebrow ? `<div class="clk-kick">${esc(c.eyebrow)}</div>` : ''}<h1 class="clk-title">${esc(c.headline || ev.title)}</h1>
        ${c.tagline ? `<p class="clk-tag">${esc(c.tagline)}</p>` : ''}</section>${inviteCard(ctx, 'lux-card')}`,
    content: yearEndContent(ctx),
  }
}

// ================================================================= Đèn lồng xuân
function renderLantern(ctx) {
  const { content: c, event: ev } = ctx
  const lantern = (x, len, s, d) => `<g class="ln" style="--d:${d}s;transform-origin:${x}px 0px"><line x1="${x}" y1="0" x2="${x}" y2="${len}" class="ln-str"/>
      <g transform="translate(${x} ${len}) scale(${s})"><rect x="-10" y="0" width="20" height="8" rx="2" class="ln-cap"/>
      <ellipse cx="0" cy="40" rx="30" ry="34" class="ln-body"/><path d="M-18 12 Q-30 40 -18 70 M0 6 V74 M18 12 Q30 40 18 70" class="ln-rib"/>
      <rect x="-10" y="72" width="20" height="8" rx="2" class="ln-cap"/><path d="M-6 80 V108 M0 80 V112 M6 80 V108" class="ln-tas"/></g></g>`
  const flower = (x, y, r) => `<g transform="translate(${x} ${y})" class="mai">${[0, 72, 144, 216, 288].map((a) => `<ellipse rx="${r}" ry="${r * 0.62}" cx="${r}" transform="rotate(${a})"/>`).join('')}<circle r="${r * 0.4}" class="mai-c"/></g>`
  return {
    stage: `<section class="lnt">${brandHTML(ctx)}<svg viewBox="0 0 320 230" class="lnt-svg" aria-hidden="true">
        ${lantern(60, 22, 0.9, 0)}${lantern(160, 6, 1.15, 0.6)}${lantern(260, 30, 0.8, 1.1)}
        <path d="M320 200 C280 190 250 205 220 222 M282 196 C276 180 266 172 252 170" class="mai-br"/>
        ${flower(300, 196, 7)}${flower(262, 208, 6)}${flower(252, 172, 5)}${flower(232, 218, 5)}</svg>
        ${c.eyebrow ? `<div class="lnt-kick">${esc(c.eyebrow)}</div>` : ''}<h1 class="lnt-title">${esc(c.headline || ev.title)}</h1>
        ${c.tagline ? `<p class="lnt-tag">${esc(c.tagline)}</p>` : ''}</section>${inviteCard(ctx, 'lux-card lnt-card')}`,
    content: yearEndContent(ctx),
  }
}

// ================================================================= Thành phố lên đèn
function renderSkyline(ctx) {
  const { content: c, event: ev } = ctx
  const blds = [[0, 120, 40], [42, 80, 34], [78, 140, 26], [106, 60, 44], [152, 100, 30], [184, 40, 40], [226, 90, 36], [264, 130, 24], [290, 70, 30]]
  const windows = []
  blds.forEach(([x, top, w], bi) => {
    for (let y = top + 10; y < 214; y += 12) for (let wx = x + 5; wx < x + w - 6; wx += 9) windows.push(`<rect x="${wx}" y="${y}" width="5" height="6" class="sk-w" data-w="${(bi * 7 + y + wx) % 11}"/>`)
  })
  return {
    stage: `<section class="sky">${brandHTML(ctx)}<div class="sky-scene"><svg viewBox="0 0 320 220" class="sky-svg" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <circle cx="262" cy="46" r="20" class="sk-moon"/><circle cx="270" cy="40" r="18" class="sk-moon-cut"/>
        ${Array.from({ length: 22 }, (_, i) => `<circle cx="${(i * 47) % 320}" cy="${(i * 29) % 90 + 6}" r="${i % 4 ? 0.8 : 1.4}" class="sk-star"/>`).join('')}
        ${blds.map(([x, top, w]) => `<rect x="${x}" y="${top}" width="${w}" height="${220 - top}" class="sk-b"/>`).join('')}${windows.join('')}</svg>
        </div>${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}<h1 class="sky-title">${esc(c.headline || ev.title)}</h1>
        ${c.tagline ? `<p class="muted" style="margin:0">${esc(c.tagline)}</p>` : ''}</section>${inviteCard(ctx, 'lux-card')}`,
    content: yearEndContent(ctx),
  }
}
function initSkyline(ctx) {
  const wins = [...document.querySelectorAll('.sk-w')]
  if (ctx.fx === 'off') wins.forEach((w) => { if (Number(w.dataset.w) < 5) w.classList.add('on') })
  else {
    let step = 0
    const id = setInterval(() => {
      step += 1
      wins.forEach((w) => { if (Number(w.dataset.w) < Math.min(step, 6)) w.classList.add('on') })
      if (ctx.fx === 'strong' && step > 7) {
        const w = wins[Math.floor(Math.random() * wins.length)]
        w.classList.toggle('on')
      }
      if (ctx.fx === 'soft' && step >= 7) clearInterval(id)
    }, 260)
    ctx.timers.push(id)
  }
  bindCommon(ctx)
}

export const YEAR_END2_RENDERERS = {
  goldfoil: [renderGoldfoil, bindCommon],
  champagne: [renderChampagne, bindCommon],
  clock: [renderClock, bindCommon],
  lantern: [renderLantern, bindCommon],
  skyline: [renderSkyline, initSkyline],
}
