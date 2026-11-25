// Mẫu Team building: Bản đồ kho báu · Hộ chiếu đồng đội · Màn chơi · Bưu thiếp biển · Radar nhiệm vụ.
import { bindCommon, brandHTML, brandShort, dateText, esc, fmtParts, guestName, initials, roleLine, timeText } from '../layouts.js'
import { bindChecklist, eventYear, teamContent } from './common.js'

function stops(ctx, max = 5) {
  const days = (ctx.content.itinerary || []).map((d) => d.day).filter(Boolean)
  if (days.length) return days.slice(0, max)
  return ['Xuất phát', 'Thử thách', 'Gala', 'Về đích'].slice(0, max)
}
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
function bindTeam(ctx) { bindChecklist(ctx); bindCommon(ctx) }

// ================================================================= Bản đồ kho báu
const MAP_POINTS = [[44, 196], [112, 132], [196, 172], [262, 100], [318, 52]]
function renderTreasure(ctx) {
  const { content: c, guest, event: ev } = ctx
  const labels = stops(ctx)
  const pts = MAP_POINTS.slice(MAP_POINTS.length - labels.length)
  const d = pts.map(([x, y], i) => (i ? `Q ${(pts[i - 1][0] + x) / 2 + (i % 2 ? 26 : -26)} ${(pts[i - 1][1] + y) / 2 + (i % 2 ? 20 : -20)} ${x} ${y}` : `M ${x} ${y}`)).join(' ')
  const last = pts[pts.length - 1]
  const svg = `<svg viewBox="0 0 360 240" class="tr-svg" role="img" aria-label="Bản đồ hành trình">
    <path d="M18 70 C40 30 110 26 128 58 C146 90 92 110 60 104 C30 98 6 96 18 70Z" class="tr-land"/>
    <path d="M170 210 C190 178 262 180 286 204 C300 222 250 236 214 234 C186 232 160 226 170 210Z" class="tr-land"/>
    <path d="M230 40 C250 18 300 16 330 30 C352 42 344 76 318 82 C290 88 250 72 232 64 C222 58 224 48 230 40Z" class="tr-land"/>
    <g class="tr-waves"><path d="M60 150 q8 -6 16 0 t16 0"/><path d="M250 150 q8 -6 16 0 t16 0"/><path d="M140 80 q8 -6 16 0 t16 0"/><path d="M20 226 q8 -6 16 0 t16 0"/></g>
    <path id="trRoute" d="${d}" class="tr-route"/>
    ${pts.map(([x, y], i) => `<g class="tr-stop"><circle cx="${x}" cy="${y}" r="5"/><text x="${x + (x > 280 ? -8 : 8)}" y="${y - 9}" text-anchor="${x > 280 ? 'end' : 'start'}">${esc(short(labels[i], 16))}</text></g>`).join('')}
    <g class="tr-x" transform="translate(${last[0]} ${last[1]})"><path d="M-9 -9 L9 9 M9 -9 L-9 9"/></g>
    <g class="tr-compass" transform="translate(40 40)"><circle r="16"/><path d="M0 -14 L4 0 L0 14 L-4 0Z"/><text y="-19" text-anchor="middle">B</text></g>
    ${ctx.fx === 'off' ? '' : `<circle r="4.5" class="tr-ship"><animateMotion dur="${ctx.fx === 'strong' ? '6s' : '3s'}" ${ctx.fx === 'strong' ? 'repeatCount="indefinite"' : 'fill="freeze"'}><mpath href="#trRoute"/></animateMotion></circle>`}
  </svg>`
  return {
    stage: `<header class="tr-hero">${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow">${esc(c.eyebrow)}</div>` : ''}<h1 class="tr-title">${esc(c.headline || ev.title)}</h1>
        <div class="muted small">${esc([ev.venue, dateText(ev.start_at, ev.end_at)].filter(Boolean).join(' · '))}</div></header>
      <section class="tr-map">${svg}
        <div class="tr-letter"><div class="tr-to">Gửi nhà thám hiểm</div><div class="tr-name">${esc(guestName(guest))}</div>
        ${roleLine(guest) ? `<div class="tr-role">${roleLine(guest)}</div>` : ''}
        <div class="tr-facts">${c.team_label && c.show.seat ? `<span>Đội: <b>${esc(c.team_label)}</b></span>` : ''}${guest && guest.table_no ? `<span>${esc(c.seat_label || 'Xe · phòng')}: <b>${esc(guest.table_no)}</b></span>` : ''}</div>
        ${c.tagline ? `<p class="tr-msg">${esc(c.tagline)}</p>` : ''}</div></section>`,
    content: teamContent(ctx),
  }
}

// ================================================================= Hộ chiếu đồng đội
function mrz(ctx) {
  const name = fold(ctx.guest ? ctx.guest.name : 'KHACH MOI').toUpperCase().replace(/[^A-Z ]/g, '').trim().split(/\s+/)
  const surname = name[0] || 'KHACH'
  const given = name.slice(1).join('<') || 'MOI'
  const code = (ctx.guest ? ctx.guest.code : 'guest0000').toUpperCase()
  const l1 = `P<${brandShort(ctx).replace(/[^A-Z]/gi, '').toUpperCase().slice(0, 3).padEnd(3, '<')}${surname}<<${given}`.padEnd(40, '<').slice(0, 40)
  const l2 = `${code}<${eventYear(ctx)}<<TEAM<BUILDING`.padEnd(40, '<').slice(0, 40)
  return [l1, l2]
}
function renderPassport(ctx) {
  const { content: c, guest, event: ev } = ctx
  const [l1, l2] = mrz(ctx)
  const stamps = stops(ctx, 4)
  const field = (label, value) => (value ? `<div class="pp-f"><span>${esc(label)}</span><b>${esc(value)}</b></div>` : '')
  return {
    stage: `<header>${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow" style="margin-top:12px">${esc(c.eyebrow)}</div>` : ''}<h1 class="pp-title">${esc(c.headline || ev.title)}</h1></header>
      <section class="pp" id="pp">
        <div class="pp-page" aria-label="Trang thông tin hộ chiếu">
          <div class="pp-top"><span>HỘ CHIẾU ĐỒNG ĐỘI · TEAM PASSPORT</span><span>${eventYear(ctx)}</span></div>
          <div class="pp-body"><div class="pp-photo">${esc(initials(guest ? guest.name : ''))}</div>
            <div class="pp-fields">${field('Họ tên', guestName(guest))}${field('Đơn vị', [guest && guest.title, guest && guest.company].filter(Boolean).join(' · '))}
              ${c.show.seat ? field('Đội', c.team_label) : ''}${guest && guest.table_no ? field(c.seat_label || 'Xe · phòng', guest.table_no) : ''}
              ${field('Điểm đến', ev.venue)}${field('Ngày đi', ev.start_at ? dateText(ev.start_at, ev.end_at) : '')}</div></div>
          <div class="pp-stamps">${stamps.map((s, i) => `<span class="pp-stamp" style="--r:${(i % 2 ? 1 : -1) * (6 + i * 4)}deg">${esc(short(s, 14))}</span>`).join('')}</div>
          <div class="pp-mrz">${esc(l1)}<br>${esc(l2)}</div>
        </div>
        <button type="button" class="pp-cover" id="ppCover" aria-label="Mở hộ chiếu"><span class="pp-emblem">${esc(brandShort(ctx))}</span>
          <span class="pp-c1">HỘ CHIẾU ĐỒNG ĐỘI</span><span class="pp-c2">TEAM PASSPORT</span><span class="pp-c3">Chạm để mở</span></button>
      </section>`,
    content: teamContent(ctx),
  }
}
function initPassport(ctx) {
  const pp = document.getElementById('pp')
  const open = () => pp.classList.add('open')
  document.getElementById('ppCover').addEventListener('click', open)
  if (ctx.fx === 'off') open()
  else if (ctx.fx === 'strong') setTimeout(open, 900)
  bindTeam(ctx)
}

// ================================================================= Màn chơi
function renderGame(ctx) {
  const { content: c, guest, event: ev } = ctx
  const quests = stops(ctx, 5)
  return {
    stage: `<header>${brandHTML(ctx)}</header>
      <section class="gm" aria-label="Màn chơi">
        <div class="gm-top"><span>PLAYER 1</span><span>LV ${eventYear(ctx)}</span></div>
        <div class="gm-name">${esc(guestName(guest))}</div>${roleLine(guest) ? `<div class="gm-role">${roleLine(guest)}</div>` : ''}
        <div class="gm-bars"><div class="gm-bar"><span>HP</span><i style="--w:100%"></i></div><div class="gm-bar xp"><span>XP</span><i style="--w:72%"></i></div></div>
        <div class="gm-mission"><small>NHIỆM VỤ CHÍNH</small><b>${esc(c.headline || ev.title)}</b></div>
        <ol class="gm-quests">${quests.map((q, i) => `<li><span class="gm-box">${i === 0 ? '▶' : ''}</span>${esc(q)}</li>`).join('')}</ol>
        <div class="gm-foot">${c.show.seat && c.team_label ? `<span>ĐỘI ${esc(c.team_label.toUpperCase())}</span>` : '<span></span>'}${guest && guest.table_no ? `<span>${esc((c.seat_label || 'XE').toUpperCase())} ${esc(guest.table_no)}</span>` : ''}</div>
        <a class="gm-start" href="#rsvpSec">PRESS START ▶</a>
      </section>`,
    content: teamContent(ctx),
  }
}

// ================================================================= Bưu thiếp biển
function renderPostcard(ctx) {
  const { content: c, guest, event: ev } = ctx
  const date = ev.start_at ? fmtParts(ev.start_at).date : ''
  return {
    stage: `<header>${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow" style="margin-top:12px">${esc(c.eyebrow)}</div>` : ''}<h1 class="pc-title">${esc(c.headline || ev.title)}</h1></header>
      <section class="pc" aria-label="Bưu thiếp">
        <div class="pc-art"><svg viewBox="0 0 300 220" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
          <rect width="300" height="220" fill="var(--sky)"/><circle cx="220" cy="70" r="34" fill="var(--accent)" class="pc-sun"/>
          <g class="pc-sea"><path d="M-40 130 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V220 H-40Z" fill="var(--sea)"/>
          <path d="M-40 150 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 V220 H-40Z" fill="var(--sea)" opacity=".7"/></g>
          <path d="M0 190 C80 170 200 176 300 196 V220 H0Z" fill="var(--sand)"/>
          <g class="pc-palm" fill="var(--ink)"><path d="M58 196 C60 160 66 132 76 110 L80 112 C70 136 66 162 66 196Z"/><path d="M78 110 C60 98 40 100 30 112 C46 104 62 106 78 114Z"/><path d="M78 110 C90 92 110 88 122 96 C106 94 92 100 80 114Z"/><path d="M78 110 C70 90 74 76 84 68 C80 82 82 96 82 112Z"/></g>
          <text x="16" y="34" class="pc-hello">${esc(ev.venue && ev.venue.length <= 16 ? ev.venue : 'Xin chào!')}</text></svg></div>
        <div class="pc-back">
          <div class="pc-stamp"><span>${esc(brandShort(ctx))}</span><b>${eventYear(ctx)}</b></div>
          ${date ? `<div class="pc-mark"><span>${esc(date)}</span></div>` : ''}
          <p class="pc-msg">${esc(c.tagline || 'Hẹn gặp cả đội ở chuyến đi này!')}</p>
          <div class="pc-lines"><div><small>Gửi</small> <b>${esc(guestName(guest))}</b></div>
            ${roleLine(guest) ? `<div class="pc-sub">${roleLine(guest)}</div>` : ''}
            ${guest && guest.table_no ? `<div><small>${esc(c.seat_label || 'Xe · phòng')}</small> <b>${esc(guest.table_no)}</b></div>` : ''}
            ${c.show.seat && c.team_label ? `<div><small>Đội</small> <b>${esc(c.team_label)}</b></div>` : ''}</div>
        </div>
      </section>`,
    content: teamContent(ctx),
  }
}

// ================================================================= Radar nhiệm vụ
function renderRadar(ctx) {
  const { content: c, guest, event: ev } = ctx
  return {
    stage: `<header>${brandHTML(ctx)}${c.eyebrow ? `<div class="eyebrow" style="margin-top:12px">${esc(c.eyebrow)}</div>` : ''}<h1 class="rd-title">${esc(c.headline || ev.title)}</h1></header>
      <section class="rd"><canvas id="radar" aria-hidden="true"></canvas>
        <div class="rd-panel"><div class="rd-line"><span>ĐẶC VỤ</span><b>${esc(guestName(guest))}</b></div>
          ${roleLine(guest) ? `<div class="rd-line"><span>ĐƠN VỊ</span><b class="sm">${roleLine(guest)}</b></div>` : ''}
          ${ev.venue ? `<div class="rd-line"><span>MỤC TIÊU</span><b>${esc(ev.venue)}</b></div>` : ''}
          ${ev.start_at ? `<div class="rd-line"><span>XUẤT KÍCH</span><b>${esc(timeText(ev.start_at))} · ${esc(dateText(ev.start_at, ev.end_at))}</b></div>` : ''}
          ${c.show.seat && c.team_label ? `<div class="rd-line"><span>ĐỘI</span><b>${esc(c.team_label)}</b></div>` : ''}
          ${guest && guest.table_no ? `<div class="rd-line"><span>${esc((c.seat_label || 'Xe · phòng').toUpperCase())}</span><b>${esc(guest.table_no)}</b></div>` : ''}
        </div></section>`,
    content: teamContent(ctx),
  }
}
function initRadar(ctx) {
  const cv = document.getElementById('radar')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const S = Math.min(cv.parentNode.clientWidth, 380)
  cv.style.width = `${S}px`
  cv.style.height = `${S}px`
  cv.width = S * dpr
  cv.height = S * dpr
  const x = cv.getContext('2d')
  x.scale(dpr, dpr)
  const rgb = ctx.pal.rgb || '60,255,143'
  const R = S / 2 - 8
  const cx = S / 2
  const labels = stops(ctx, 5)
  const blips = labels.map((l, i) => ({ l, a: -Math.PI / 2 + (i + 0.6) * ((Math.PI * 2) / labels.length), r: R * (0.42 + (i % 3) * 0.17) }))
  const fold2 = (s) => short(s, 14)
  const draw = (sweep) => {
    x.clearRect(0, 0, S, S)
    x.strokeStyle = `rgba(${rgb},.28)`
    x.lineWidth = 1
    for (let k = 1; k <= 4; k++) { x.beginPath(); x.arc(cx, cx, (R * k) / 4, 0, 6.2832); x.stroke() }
    x.beginPath(); x.moveTo(cx - R, cx); x.lineTo(cx + R, cx); x.moveTo(cx, cx - R); x.lineTo(cx, cx + R); x.stroke()
    if (sweep != null) {
      for (let i = 0; i < 40; i++) {
        const a = sweep - i * 0.02
        x.strokeStyle = `rgba(${rgb},${(0.5 * (1 - i / 40)).toFixed(3)})`
        x.beginPath(); x.moveTo(cx, cx); x.lineTo(cx + Math.cos(a) * R, cx + Math.sin(a) * R); x.stroke()
      }
    }
    x.font = `600 11px ${getComputedStyle(document.body).getPropertyValue('--f-mono') || 'monospace'}`
    blips.forEach((b) => {
      const bx = cx + Math.cos(b.a) * b.r
      const by = cx + Math.sin(b.a) * b.r
      let glow = 1
      if (sweep != null) {
        const diff = ((sweep - b.a) % 6.2832 + 6.2832) % 6.2832
        glow = Math.max(0.25, 1 - diff / 4)
      }
      x.fillStyle = `rgba(${rgb},${glow.toFixed(2)})`
      x.beginPath(); x.arc(bx, by, 4 + glow * 2, 0, 6.2832); x.fill()
      const right = bx > cx + R * 0.2
      x.textAlign = right ? 'right' : 'left'
      x.fillText(fold2(b.l), right ? bx - 9 : bx + 9, by + 4)
    })
    x.fillStyle = ctx.pal.v.accent2
    x.beginPath(); x.arc(cx, cx, 4, 0, 6.2832); x.fill()
  }
  if (ctx.fx === 'off') draw(null)
  else {
    let running = true
    const io = new IntersectionObserver((es) => { running = es[0].isIntersecting })
    io.observe(cv)
    ctx.observers.push(io)
    const t0 = performance.now()
    ctx.loop((t, h) => {
      if (!running) return
      const turns = (t - t0) / 3200
      draw(-Math.PI / 2 + turns * 6.2832)
      if (ctx.fx === 'soft' && turns >= 1) { draw(null); h.stop = true }
    })
  }
  bindTeam(ctx)
}

export const TEAM_RENDERERS = {
  treasure: [renderTreasure, bindTeam],
  passport: [renderPassport, initPassport],
  game: [renderGame, bindTeam],
  postcard: [renderPostcard, bindTeam],
  radar: [renderRadar, initRadar],
}
