// Mẫu Sinh nhật công ty: Thổi nến · Bảng mạch · Ảnh kỷ niệm · Số báo đặc biệt · Kỷ niệm chương.
import { bindCommon, brandHTML, brandShort, dateText, esc, guestName, roleLine, timeText } from '../layouts.js'
import { bindMilestones, birthdayContent, confetti, eventYear } from './common.js'

const yearsOf = (ctx) => ctx.content.years || 10
const seatLine = (ctx, cls = 'seatline') => (ctx.guest && ctx.guest.table_no ? `<div class="${cls}">${esc(ctx.content.seat_label || 'Bàn số')} ${esc(ctx.guest.table_no)}</div>` : '')
function inviteCard(ctx, cls) {
  const { guest, content: c } = ctx
  return `<section class="${cls}"><div class="kinh">Trân trọng kính mời</div><div class="bd-name">${esc(guestName(guest))}</div>
    ${roleLine(guest) ? `<div class="role">${roleLine(guest)}</div>` : ''}${seatLine(ctx)}${c.tagline ? `<p class="bd-tag">${esc(c.tagline)}</p>` : ''}</section>`
}
function bindBirthday(ctx) { bindMilestones(); bindCommon(ctx) }
const heading = (ctx) => `${yearsOf(ctx)} năm ${ctx.content.headline || ''}`.trim()

// ================================================================= Thổi nến
function renderCake(ctx) {
  const n = Math.max(1, Math.min(10, yearsOf(ctx)))
  const top = { x: 92, w: 156 }
  const candles = Array.from({ length: n }, (_, i) => top.x + ((i + 0.5) * top.w) / n)
  const svg = `<svg viewBox="0 0 340 280" class="ck-svg" role="img" aria-label="Bánh sinh nhật ${n} nến">
    <ellipse cx="170" cy="252" rx="150" ry="18" class="ck-plate"/>
    <rect x="52" y="160" width="236" height="88" rx="10" class="ck-sponge"/>
    <path d="M52 172 q0 -14 14 -14 h208 q14 0 14 14 v6 q-10 12 -20 0 q-10 14 -22 0 q-12 12 -22 0 q-12 14 -24 0 q-10 12 -22 0 q-12 14 -24 0 q-10 12 -22 0 q-12 14 -22 0 q-10 12 -22 0 q-10 12 -18 0Z" class="ck-frost"/>
    <rect x="${top.x}" y="98" width="${top.w}" height="66" rx="9" class="ck-sponge"/>
    <path d="M${top.x} 108 q0 -12 12 -12 h${top.w - 24} q12 0 12 12 v4 q-9 10 -18 0 q-10 12 -20 0 q-10 10 -20 0 q-10 12 -20 0 q-10 10 -20 0 q-10 12 -20 0 q-10 10 -20 0 q-8 10 -14 0Z" class="ck-frost"/>
    ${candles.map((cx, i) => `<g class="ck-candle" style="--d:${(i * 0.13).toFixed(2)}s"><rect x="${cx - 4}" y="60" width="8" height="38" rx="2"/>
      <path class="ck-flame" d="M${cx} 36 q9 12 0 22 q-9 -10 0 -22Z"/><path class="ck-smoke" d="M${cx} 54 q-6 -10 0 -18 q6 -8 0 -16"/></g>`).join('')}
  </svg>`
  return {
    stage: `<header class="ck-hero">${brandHTML(ctx)}${ctx.content.eyebrow ? `<div class="eyebrow">${esc(ctx.content.eyebrow)}</div>` : ''}
        <h1 class="ck-title"><span>${yearsOf(ctx)}</span> năm ${esc(ctx.content.headline || '')}</h1></header>
      <section class="ck" id="ck">${svg}
        <button type="button" class="btn solid ck-blow" id="ckBlow">Thổi nến &amp; ước một điều</button>
        <p class="ck-wish" id="ckWish" hidden>Chúc mừng ${yearsOf(ctx)} năm ${esc(brandShort(ctx))}! Điều ước đã được gửi đi.</p></section>
      ${inviteCard(ctx, 'bd-card')}`,
    content: birthdayContent(ctx),
  }
}
function initCake(ctx) {
  const ck = document.getElementById('ck')
  const blow = () => {
    if (ck.classList.contains('blown')) {
      ck.classList.remove('blown')
      document.getElementById('ckWish').hidden = true
      document.getElementById('ckBlow').textContent = 'Thổi nến & ước một điều'
      return
    }
    ck.classList.add('blown')
    document.getElementById('ckWish').hidden = false
    document.getElementById('ckBlow').textContent = 'Thắp lại nến'
    confetti(ctx, [ctx.pal.v.accent, ctx.pal.v.accent2, ctx.pal.v.frost || ctx.pal.v.fg])
  }
  document.getElementById('ckBlow').addEventListener('click', blow)
  ck.querySelector('svg').addEventListener('click', blow)
  bindBirthday(ctx)
}

// ================================================================= Bảng mạch
function renderCircuit(ctx) {
  const traces = [
    'M0 40 H70 L96 66 H130', 'M0 120 H130', 'M0 200 H60 L90 170 H130', 'M360 30 H290 L262 58 H230',
    'M360 120 H230', 'M360 210 H300 L272 182 H230', 'M150 0 V60 L160 70 V84', 'M210 240 V176',
  ]
  const pads = [[130, 66], [130, 120], [130, 170], [230, 58], [230, 120], [230, 182], [160, 84], [210, 176]]
  const svg = `<svg viewBox="0 0 360 240" class="cc-svg" role="img" aria-label="Bảng mạch ${yearsOf(ctx)} năm">
    <rect width="360" height="240" rx="12" class="cc-board"/>
    ${Array.from({ length: 12 }, (_, i) => `<circle cx="${20 + (i % 6) * 64}" cy="${i < 6 ? 14 : 228}" r="3" class="cc-via"/>`).join('')}
    ${traces.map((d, i) => `<path d="${d}" class="cc-trace" style="--d:${(i * 0.18).toFixed(2)}s"/>`).join('')}
    ${pads.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" class="cc-pad"/>`).join('')}
    <rect x="130" y="84" width="100" height="92" rx="6" class="cc-chip"/>
    ${[0, 1, 2, 3, 4].map((i) => `<rect x="${138 + i * 18}" y="78" width="8" height="6" class="cc-pin"/><rect x="${138 + i * 18}" y="176" width="8" height="6" class="cc-pin"/>`).join('')}
    <text x="180" y="128" text-anchor="middle" class="cc-num">${yearsOf(ctx)}</text>
    <text x="180" y="150" text-anchor="middle" class="cc-lbl">NĂM · ${esc(brandShort(ctx))}</text>
  </svg>`
  return {
    stage: `<header>${brandHTML(ctx)}${ctx.content.eyebrow ? `<div class="eyebrow" style="margin-top:12px">${esc(ctx.content.eyebrow)}</div>` : ''}
        <h1 class="cc-title">${esc(heading(ctx))}</h1></header><section class="cc">${svg}</section>${inviteCard(ctx, 'bd-card cc-card')}`,
    content: birthdayContent(ctx),
  }
}

// ================================================================= Ảnh kỷ niệm
function renderPolaroid(ctx) {
  const ms = (ctx.content.milestones || []).filter((m) => m.year || m.title).slice(0, 5)
  const y = eventYear(ctx)
  const items = ms.length ? ms : [{ year: String(y - yearsOf(ctx)), title: 'Ngày đầu tiên' }, { year: String(y - 1), title: 'Cùng nhau' }, { year: String(y), title: 'Hôm nay' }]
  const rot = [-6, 4, -3, 7, -5]
  return {
    stage: `<header>${brandHTML(ctx)}<h1 class="pl-title">${esc(heading(ctx))}</h1></header>
      <section class="pl-wall">${items.map((m, i) => `<figure class="pl" style="--r:${rot[i % rot.length]}deg;--d:${(i * 0.15).toFixed(2)}s">
          <span class="pl-tape" aria-hidden="true"></span><div class="pl-photo" style="--k:${i}"><b>${esc(m.year)}</b></div><figcaption>${esc(m.title)}</figcaption></figure>`).join('')}</section>
      <section class="pl-invite"><div class="pl-me"><div class="pl-photo" style="--k:3"><b>${esc((ctx.guest ? ctx.guest.name : 'Bạn').split(/\s+/).pop())}</b></div></div>
        <div><div class="kinh">Thân mời</div><div class="bd-name">${esc(guestName(ctx.guest))}</div>${roleLine(ctx.guest) ? `<div class="role">${roleLine(ctx.guest)}</div>` : ''}${seatLine(ctx)}
        <p class="bd-tag">${esc(ctx.content.tagline || 'Cùng góp một tấm ảnh vào hành trình tiếp theo.')}</p></div></section>`,
    content: birthdayContent(ctx),
  }
}

// ================================================================= Số báo đặc biệt
function renderNewspaper(ctx) {
  const { content: c, guest, event: ev } = ctx
  const ms = (c.milestones || []).filter((m) => m.title).slice(0, 3)
  return {
    stage: `<section class="np" aria-label="Trang nhất">
        <div class="np-mast">${esc(brandShort(ctx))} <span>TIMES</span></div>
        <div class="np-strip"><span>Số đặc biệt · ${yearsOf(ctx)} năm</span><span>${esc(ev.start_at ? dateText(ev.start_at) : '')}</span></div>
        <h1 class="np-head">${esc(heading(ctx))}</h1>
        <p class="np-deck">Trân trọng kính mời <b>${esc(guestName(guest))}</b>${roleLine(guest) ? ` (${roleLine(guest)})` : ''} dự lễ kỷ niệm ${yearsOf(ctx)} năm thành lập.</p>
        <div class="np-cols">
          <div class="np-lead">${esc(c.tagline || c.intro || 'Một chặng đường cùng nhau kết nối từng công trình, từng khách hàng và từng đồng đội.')}</div>
          <div class="np-side">${ms.length ? `<div class="np-sub">Dấu mốc</div>${ms.map((m) => `<p><b>${esc(m.year)}</b> ${esc(m.title)}</p>`).join('')}` : ''}
            <div class="np-box"><div class="np-sub">Thông tin</div>${ev.start_at ? `<p>${esc(timeText(ev.start_at))} · ${esc(dateText(ev.start_at))}</p>` : ''}${ev.venue ? `<p>${esc(ev.venue)}</p>` : ''}${guest && guest.table_no ? `<p>${esc(c.seat_label || 'Bàn số')} <b>${esc(guest.table_no)}</b></p>` : ''}</div></div>
        </div>
      </section>`,
    content: birthdayContent(ctx),
  }
}

// ================================================================= Kỷ niệm chương
function renderMedal(ctx) {
  const y = eventYear(ctx)
  const ring = `${brandShort(ctx)} · ${y - yearsOf(ctx)} – ${y} · ${brandShort(ctx)} · KỶ NIỆM ·`
  const svg = `<svg viewBox="0 0 300 330" class="md-svg" role="img" aria-label="Kỷ niệm chương ${yearsOf(ctx)} năm">
    <defs><linearGradient id="mdMetal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--metal1)"/><stop offset=".55" stop-color="var(--metal2)"/><stop offset="1" stop-color="var(--metal3)"/></linearGradient>
      <path id="mdRing" d="M150 214 m-78 0 a78 78 0 1 1 156 0 a78 78 0 1 1 -156 0"/><clipPath id="mdClip"><circle cx="150" cy="214" r="96"/></clipPath></defs>
    <path d="M88 0 H138 L170 120 H120Z" class="md-rib a"/><path d="M212 0 H162 L130 120 H180Z" class="md-rib b"/>
    <circle cx="150" cy="214" r="96" fill="url(#mdMetal)"/><circle cx="150" cy="214" r="84" class="md-inner"/>
    <text class="md-ring"><textPath href="#mdRing" startOffset="0">${esc(ring)}</textPath></text>
    <text x="150" y="232" text-anchor="middle" class="md-num">${yearsOf(ctx)}</text><text x="150" y="258" text-anchor="middle" class="md-lbl">NĂM</text>
    <g clip-path="url(#mdClip)"><rect x="-60" y="100" width="40" height="240" class="md-shine" transform="rotate(20 150 214)"/></g>
  </svg>`
  return {
    stage: `<header>${brandHTML(ctx)}${ctx.content.eyebrow ? `<div class="eyebrow" style="margin-top:12px">${esc(ctx.content.eyebrow)}</div>` : ''}</header>
      <section class="md">${svg}<h1 class="md-title">${esc(heading(ctx))}</h1></section>${inviteCard(ctx, 'bd-card md-card')}`,
    content: birthdayContent(ctx),
  }
}

export const BIRTHDAY_RENDERERS = {
  cake: [renderCake, initCake],
  circuit: [renderCircuit, bindBirthday],
  polaroid: [renderPolaroid, bindBirthday],
  newspaper: [renderNewspaper, bindBirthday],
  medal: [renderMedal, bindBirthday],
}
