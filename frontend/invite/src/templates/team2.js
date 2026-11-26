// Mẫu Team building (bộ 2): Chinh phục đỉnh núi · Lửa trại · Nhiệt đới · Ra khơi.
import { bindCommon, brandHTML, dateText, esc } from '../layouts.js'
import { bindChecklist, inviteCard, teamContent } from './common.js'

function stops(ctx, max) {
  const days = (ctx.content.itinerary || []).map((d) => d.day).filter(Boolean)
  return (days.length ? days : ['Xuất phát', 'Chặng giữa', 'Về đích']).slice(0, max)
}
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const where = (ev) => [ev.venue, dateText(ev.start_at, ev.end_at)].filter(Boolean).join(' · ')
function bindTeam(ctx) { bindChecklist(ctx); bindCommon(ctx) }
function titleBlock(ctx, cls) {
  const { content: c, event: ev } = ctx
  return `${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}<h1 class="${cls}">${esc(c.headline || ev.title)}</h1><div class="muted small">${esc(where(ev))}</div>`
}

// ================================================================= Chinh phục đỉnh núi
function renderMountain(ctx) {
  const labels = stops(ctx, 4)
  const trail = [[40, 214], [110, 176], [170, 134], [224, 82]].slice(4 - labels.length)
  return {
    stage: `<header>${brandHTML(ctx)}</header><section class="mt"><svg viewBox="0 -14 320 254" class="mt-svg" role="img" aria-label="Dãy núi và các chặng">
        <circle cx="236" cy="94" r="30" class="mt-sun"/>
        <path d="M0 150 L60 96 L110 130 L170 70 L230 120 L290 84 L320 104 V240 H0Z" class="mt-m3"/>
        <path d="M0 190 L70 128 L130 170 L224 60 L280 130 L320 112 V240 H0Z" class="mt-m2"/>
        <path d="M224 60 L238 78 L230 76 L222 84 L214 76 L208 80Z" class="mt-snow"/>
        <path d="M0 240 V214 L60 186 L130 200 L200 176 L260 196 L320 180 V240Z" class="mt-m1"/>
        <polyline points="${trail.map((p) => p.join(',')).join(' ')}" class="mt-trail"/>
        ${trail.map(([x, y], i) => `<g class="mt-stop"><circle cx="${x}" cy="${y}" r="4"/><text x="${x + 7}" y="${y + 4}">${esc(short(labels[i], 16))}</text></g>`).join('')}
        <g transform="translate(224 60)" class="mt-flag"><line x1="0" y1="0" x2="0" y2="-26"/><path d="M0 -26 L18 -20 L0 -14Z"/></g></svg>
</section><div class="mt-head">${titleBlock(ctx, 'mt-title')}</div>${inviteCard(ctx, 'lux-card')}`,
    content: teamContent(ctx),
  }
}

// ================================================================= Lửa trại
function renderCamping(ctx) {
  const trees = [[10, 150, 34], [44, 130, 40], [250, 140, 36], [286, 120, 40], [300, 156, 30]]
  return {
    stage: `<header>${brandHTML(ctx)}</header><section class="cpg"><svg viewBox="0 0 320 230" class="cpg-svg" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        ${Array.from({ length: 34 }, (_, i) => `<circle cx="${(i * 53) % 320}" cy="${(i * 31) % 110 + 4}" r="${i % 5 ? 0.8 : 1.5}" class="cpg-star" style="--d:${(i % 7) * 0.4}s"/>`).join('')}
        <circle cx="62" cy="40" r="14" class="cpg-moon"/>
        <path d="M0 200 Q160 176 320 200 V230 H0Z" class="cpg-ground"/>
        ${trees.map(([x, y, w]) => `<path d="M${x} ${y} L${x + w / 2} ${y - w * 1.6} L${x + w} ${y}Z M${x + w * 0.12} ${y + 22} L${x + w / 2} ${y - w * 0.9} L${x + w * 0.88} ${y + 22}Z" class="cpg-tree"/>`).join('')}
        <path d="M96 200 L136 140 L176 200Z" class="cpg-tent"/><path d="M136 140 L128 200 H144Z" class="cpg-door"/>
        <g class="cpg-fire" transform="translate(214 196)"><path d="M-16 4 L16 -2 M-16 -2 L16 4" class="cpg-log"/>
          <path d="M0 -36 C12 -22 12 -8 0 0 C-12 -8 -12 -22 0 -36Z" class="cpg-f1"/><path d="M0 -24 C7 -15 7 -6 0 0 C-7 -6 -7 -15 0 -24Z" class="cpg-f2"/>
          ${[0, 1, 2, 3].map((i) => `<circle cx="${(i - 1.5) * 5}" cy="-38" r="1.3" class="cpg-spark" style="--d:${i * 0.5}s"/>`).join('')}</g></svg>
        <div class="cpg-over">${titleBlock(ctx, 'cpg-title')}</div></section>${inviteCard(ctx, 'lux-card')}`,
    content: teamContent(ctx),
  }
}

// ================================================================= Nhiệt đới
function renderTropical(ctx) {
  const { content: c } = ctx
  const leaf = (tr, cls) => `<g transform="${tr}" class="tp-leaf ${cls}"><path d="M0 0 C40 -10 90 0 130 30 C90 34 40 26 0 0Z"/><path d="M0 0 C46 4 90 14 130 30" class="tp-vein"/></g>`
  const hib = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})" class="tp-hib">${[0, 72, 144, 216, 288].map((a) => `<path d="M0 0 C10 -18 26 -18 26 0 C26 14 10 16 0 0Z" transform="rotate(${a})"/>`).join('')}<circle r="4" class="tp-hib-c"/></g>`
  return {
    stage: `<section class="tp">${brandHTML(ctx)}<svg viewBox="0 0 320 220" class="tp-svg" aria-hidden="true">
        <circle cx="160" cy="118" r="62" class="tp-sun"/>
        ${leaf('translate(-10 10) rotate(18)', 'a')}${leaf('translate(-6 60) rotate(-8)', 'b')}${leaf('translate(330 4) scale(-1 1) rotate(22)', 'a')}${leaf('translate(326 70) scale(-1 1) rotate(-6)', 'b')}
        ${leaf('translate(-4 216) rotate(-38)', 'b')}${leaf('translate(324 216) scale(-1 1) rotate(-38)', 'a')}
        ${hib(46, 40, 0.9)}${hib(280, 176, 1)}${hib(270, 46, 0.7)}</svg>
        <div class="tp-title-wrap">${c.eyebrow ? `<div class="tp-kick">${esc(c.eyebrow)}</div>` : ''}<h1 class="tp-title">${esc(c.headline || ctx.event.title)}</h1>
        <div class="tp-where">${esc(where(ctx.event))}</div></div></section>${inviteCard(ctx, 'lux-card tp-card', 'Thân mời')}`,
    content: teamContent(ctx),
  }
}

// ================================================================= Ra khơi
function renderSail(ctx) {
  const flagColors = ['var(--accent)', 'var(--accent2)', 'var(--sail)', 'var(--sea)', 'var(--accent)', 'var(--accent2)', 'var(--sail)', 'var(--sea)']
  return {
    stage: `<header>${brandHTML(ctx)}</header><section class="sl"><svg viewBox="0 0 320 230" class="sl-svg" aria-hidden="true">
        <path d="M0 14 Q160 40 320 14" class="sl-rope"/>${flagColors.map((c, i) => { const x = 20 + i * 38; const y = 14 + Math.sin((x / 320) * Math.PI) * 22; return `<path d="M${x} ${y} h16 l-8 16Z" fill="${c}" class="sl-flag" style="--d:${i * 0.2}s"/>` }).join('')}
        <g class="sl-house"><rect x="262" y="96" width="18" height="78" class="sl-tower"/><rect x="262" y="112" width="18" height="10" class="sl-band"/><rect x="262" y="140" width="18" height="10" class="sl-band"/>
          <path d="M258 96 H284 L276 84 H266Z" class="sl-band"/><path d="M271 90 L330 70 L330 100Z" class="sl-beam"/></g>
        <g class="sl-boat"><path d="M110 70 V160" class="sl-mast"/><path d="M114 72 Q170 110 160 156 H114Z" class="sl-sail"/><path d="M106 80 Q70 120 80 156 H106Z" class="sl-sail b"/>
          <path d="M66 162 H176 L162 182 H82Z" class="sl-hull"/><path d="M110 70 l14 6 l-14 6Z" class="sl-pennant"/></g>
        <g class="sl-sea"><path d="M-40 184 q20 -8 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V230 H-40Z"/><path d="M-40 198 q20 -8 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V230 H-40Z" class="b"/></g></svg>
        ${titleBlock(ctx, 'sl-title')}</section>${inviteCard(ctx, 'lux-card')}`,
    content: teamContent(ctx),
  }
}

export const TEAM2_RENDERERS = {
  mountain: [renderMountain, bindTeam],
  camping: [renderCamping, bindTeam],
  tropical: [renderTropical, bindTeam],
  sail: [renderSail, bindTeam],
}
