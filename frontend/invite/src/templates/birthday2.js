// Mẫu Sinh nhật công ty (bộ 2, sang trọng): Bóng bay số · Hộp quà · Bầu trời sao · Vòng nguyệt quế.
import { bindCommon, brandHTML, brandShort, esc } from '../layouts.js'
import { sample } from '../led.js'
import { bindMilestones, birthdayContent, confetti, eventYear, inviteCard } from './common.js'

const yearsOf = (ctx) => ctx.content.years || 10
const heading = (ctx) => `${yearsOf(ctx)} năm ${ctx.content.headline || ''}`.trim()
function bindBirthday(ctx) { bindMilestones(); bindCommon(ctx) }
function titleBlock(ctx, cls) {
  const c = ctx.content
  return `${c.eyebrow ? `<div class="bd2-kick">${esc(c.eyebrow)}</div>` : ''}<h1 class="${cls}">${esc(heading(ctx))}</h1>${c.tagline ? `<p class="bd2-tag">${esc(c.tagline)}</p>` : ''}`
}

// ================================================================= Bóng bay số
function renderBalloons(ctx) {
  const digits = String(yearsOf(ctx))
  const w = 300
  const step = Math.min(92, (w - 40) / digits.length)
  const startX = (w - step * digits.length) / 2 + step / 2
  const svg = `<svg viewBox="0 0 300 260" class="bl-svg" role="img" aria-label="Bóng bay số ${digits}">
    <defs><linearGradient id="blFoil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--metal1)"/><stop offset=".5" stop-color="var(--metal2)"/><stop offset="1" stop-color="var(--metal3)"/></linearGradient></defs>
    ${[[34, 60, 22], [268, 80, 18], [52, 150, 14], [252, 170, 16]].map(([x, y, r], i) => `<g class="bl-round" style="--d:${i * 0.5}s"><line x1="${x}" y1="${y + r}" x2="${x + 4}" y2="260" class="bl-str"/><ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.15}" fill="url(#blFoil)" opacity=".85"/></g>`).join('')}
    ${[...digits].map((d, i) => `<g class="bl-num" style="--d:${i * 0.35}s"><line x1="${startX + i * step}" y1="200" x2="${startX + i * step + (i % 2 ? 8 : -8)}" y2="260" class="bl-str"/>
      <text x="${startX + i * step}" y="196" text-anchor="middle" class="bl-digit">${esc(d)}</text></g>`).join('')}
  </svg>`
  return {
    stage: `<section class="bl">${brandHTML(ctx)}${svg}${titleBlock(ctx, 'bl-title')}</section>${inviteCard(ctx, 'lux-card')}`,
    content: birthdayContent(ctx),
  }
}

// ================================================================= Hộp quà
function renderRibbon(ctx) {
  const svg = `<svg viewBox="0 0 260 230" class="gb-svg" role="img" aria-label="Hộp quà">
    <g class="gb-glow"><circle cx="130" cy="112" r="64"/></g>
    <text x="130" y="122" text-anchor="middle" class="gb-num">${yearsOf(ctx)}</text>
    <g class="gb-box"><rect x="50" y="120" width="160" height="100" rx="4" class="gb-b"/><rect x="120" y="120" width="20" height="100" class="gb-r"/></g>
    <g class="gb-lid"><rect x="40" y="96" width="180" height="28" rx="4" class="gb-b l"/><rect x="120" y="96" width="20" height="28" class="gb-r"/>
      <path d="M130 96 C100 60 76 78 96 94 C104 100 120 98 130 96 C140 98 156 100 164 94 C184 78 160 60 130 96Z" class="gb-bow"/><circle cx="130" cy="94" r="6" class="gb-r"/></g>
  </svg>`
  return {
    stage: `<section class="gb" id="gb">${brandHTML(ctx)}${svg}<button type="button" class="btn gb-open" id="gbOpen">Mở quà</button>${titleBlock(ctx, 'gb-title')}</section>${inviteCard(ctx, 'lux-card')}`,
    content: birthdayContent(ctx),
  }
}
function initRibbon(ctx) {
  const gb = document.getElementById('gb')
  const btn = document.getElementById('gbOpen')
  const open = (withConfetti) => {
    gb.classList.add('open')
    btn.hidden = true
    if (withConfetti) confetti(ctx, [ctx.pal.v.accent, ctx.pal.v.accent2, ctx.pal.v.box || ctx.pal.v.fg], { count: 90 })
  }
  btn.addEventListener('click', () => open(true))
  gb.querySelector('svg').addEventListener('click', () => open(true))
  if (ctx.fx === 'off') open(false)
  else if (ctx.fx === 'strong') setTimeout(() => open(true), 1200)
  bindBirthday(ctx)
}

// ================================================================= Bầu trời sao
function renderStarry(ctx) {
  return {
    stage: `<section class="st">${brandHTML(ctx)}<div class="st-sky"><canvas id="stars" aria-hidden="true"></canvas></div>${titleBlock(ctx, 'st-title')}</section>${inviteCard(ctx, 'lux-card')}`,
    content: birthdayContent(ctx),
  }
}
function initStarry(ctx) {
  const cv = document.getElementById('stars')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = cv.clientWidth
  const H = cv.clientHeight
  cv.width = W * dpr
  cv.height = H * dpr
  const x = cv.getContext('2d')
  x.scale(dpr, dpr)
  const rgb = ctx.pal.rgb || '255,233,168'
  const m = sample(String(yearsOf(ctx)), 40, "'Playfair Display', serif")
  const scale = Math.min((W * 0.6) / m.cols, (H * 0.7) / m.rows)
  const ox = (W - m.cols * scale) / 2
  const oy = (H - m.rows * scale) / 2
  const pts = []
  for (let yy = 0; yy < m.rows; yy += 4) for (let xx = 0; xx < m.cols; xx += 4) if (m.lit[yy * m.cols + xx]) pts.push({ x: ox + xx * scale, y: oy + yy * scale })
  const field = Array.from({ length: 120 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.2 + 0.2, p: Math.random() * 6.28 }))
  const link = scale * 6
  const draw = (t, prog) => {
    x.clearRect(0, 0, W, H)
    field.forEach((s) => { x.fillStyle = `rgba(255,255,255,${(0.35 + 0.35 * Math.sin(t / 700 + s.p)).toFixed(2)})`; x.beginPath(); x.arc(s.x, s.y, s.r, 0, 6.2832); x.fill() })
    const n = Math.floor(pts.length * prog)
    x.strokeStyle = `rgba(${rgb},.35)`
    x.lineWidth = 0.7
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = pts[i].x - pts[j].x; const dy = pts[i].y - pts[j].y
      if (dx * dx + dy * dy < link * link) { x.beginPath(); x.moveTo(pts[i].x, pts[i].y); x.lineTo(pts[j].x, pts[j].y); x.stroke() }
    }
    for (let i = 0; i < n; i++) {
      x.fillStyle = `rgba(${rgb},1)`; x.beginPath(); x.arc(pts[i].x, pts[i].y, 1.8, 0, 6.2832); x.fill()
      x.fillStyle = `rgba(${rgb},.18)`; x.beginPath(); x.arc(pts[i].x, pts[i].y, 5, 0, 6.2832); x.fill()
    }
  }
  if (ctx.fx === 'off') draw(0, 1)
  else {
    let running = true
    const io = new IntersectionObserver((es) => { running = es[0].isIntersecting })
    io.observe(cv)
    ctx.observers.push(io)
    const t0 = performance.now()
    ctx.loop((t, h) => {
      if (!running) return
      const prog = Math.min(1, (t - t0) / 2600)
      draw(t, prog)
      if (ctx.fx === 'soft' && prog >= 1) h.stop = true
    })
  }
  bindBirthday(ctx)
}

// ================================================================= Vòng nguyệt quế
function renderLaurel(ctx) {
  const y = eventYear(ctx)
  // Lá xếp dọc hai cung tròn (tọa độ SVG: 90° = đáy, 180° = trái, 270° = đỉnh)
  const leaves = (side) => Array.from({ length: 12 }, (_, i) => {
    const t = side === -1 ? 118 + i * 11.5 : 62 - i * 11.5
    const rad = (t * Math.PI) / 180
    const cx = 130 + Math.cos(rad) * 88
    const cy = 116 + Math.sin(rad) * 88
    const rot = t + 90 + side * 28
    return `<g transform="rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="13" ry="5.2" class="lr-leaf" style="--d:${(i * 0.06).toFixed(2)}s"/></g>`
  }).join('')
  const svg = `<svg viewBox="0 0 260 250" class="lr-svg" role="img" aria-label="Vòng nguyệt quế ${yearsOf(ctx)} năm">
    ${leaves(1)}${leaves(-1)}
    <text x="130" y="140" text-anchor="middle" class="lr-num">${yearsOf(ctx)}</text>
    <text x="130" y="166" text-anchor="middle" class="lr-lbl">NĂM</text>
    <path d="M34 206 H226 L214 222 L226 238 H34 L46 222Z" class="lr-ban"/>
    <text x="130" y="227" text-anchor="middle" class="lr-ban-t">${esc(brandShort(ctx))} · ${y - yearsOf(ctx)} – ${y}</text></svg>`
  return {
    stage: `<section class="lr">${brandHTML(ctx)}${svg}${titleBlock(ctx, 'lr-title')}</section>${inviteCard(ctx, 'lux-card')}`,
    content: birthdayContent(ctx),
  }
}

export const BIRTHDAY2_RENDERERS = {
  balloons: [renderBalloons, bindBirthday],
  ribbon: [renderRibbon, initRibbon],
  starry: [renderStarry, initStarry],
  laurel: [renderLaurel, bindBirthday],
}
