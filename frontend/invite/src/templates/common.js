// Khối nội dung dùng chung cho các mẫu thiệp mới (mẫu chỉ khác phần «sân khấu» và trang trí).
import {
  countHTML, detailsHTML, esc, fmtParts, footHTML, introSection, programHTML, programSection, qrSection, rsvpSection,
} from '../layouts.js'

export function eventYear(ctx) {
  return ctx.event.start_at ? Number(fmtParts(ctx.event.start_at).date.slice(-4)) : new Date().getFullYear()
}

/** Tất niên tổ chức tháng 1–2 năm sau vẫn là «năm cũ → năm mới» đúng năm. */
export function yearPair(ctx) {
  const ev = ctx.event
  if (!ev.start_at) { const y = new Date().getFullYear(); return [y, y + 1] }
  const month = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Ho_Chi_Minh', month: 'numeric' }).format(new Date(ev.start_at)))
  const y = eventYear(ctx)
  return month <= 2 ? [y - 1, y] : [y, y + 1]
}

export function statsSection(ctx, title = 'Những con số đáng nhớ') {
  const stats = (ctx.content.stats || []).filter((s) => s.value)
  if (!ctx.content.show.stats || !stats.length) return ''
  return `<section><div class="eyebrow">Nhìn lại một năm</div><h2 class="sec-title">${esc(title)}</h2>
    <div class="stats">${stats.map((s) => `<div class="stat"><div class="n">${esc(s.value)}</div><div class="l">${esc(s.label)}</div></div>`).join('')}</div></section>`
}

export function itinerarySection(ctx, title = 'Lịch trình') {
  const c = ctx.content
  if (!c.show.itinerary || !c.itinerary.length) return ''
  return `<section><div class="eyebrow">${esc(title)}</div><div style="display:flex;flex-direction:column;gap:18px;margin-top:12px">${c.itinerary.map((d) => `<div>${d.day ? `<div class="day-h">${esc(d.day)}</div>` : ''}${programHTML(d.items)}</div>`).join('')}</div></section>`
}

export function checklistSection(ctx) {
  const c = ctx.content
  if (!c.show.checklist || !c.checklist.length) return ''
  return `<section><div class="eyebrow">Đồ cần mang</div><h2 class="sec-title">Chuẩn bị hành lý</h2><div class="checklist">${c.checklist.map((t, i) => `<label><input type="checkbox" data-ck="${i}"><span>${esc(t)}</span></label>`).join('')}</div></section>`
}

export function bindChecklist(ctx) {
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
}

export function milestonesSection(ctx, title) {
  const c = ctx.content
  if (!c.show.milestones || !c.milestones.length) return ''
  return `<section><div class="eyebrow">Hành trình</div><h2 class="sec-title">${esc(title || `${c.years || ''} năm, từng mốc đáng nhớ`)}</h2>
    <ol class="milestones" id="ms"><span class="signal" id="sig"></span>${c.milestones.map((m) => `<li><div class="y">${esc(m.year)}</div><div class="mt">${esc(m.title)}</div>${m.note ? `<div class="md">${esc(m.note)}</div>` : ''}</li>`).join('')}</ol></section>`
}

export function bindMilestones() {
  const ms = document.getElementById('ms')
  if (!ms) return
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

/** Phần nội dung chuẩn theo loại sự kiện. `middle` = khối riêng của mẫu chèn sau đếm ngược. */
export function standardContent(ctx, { timeLabel, programTitle = 'Chương trình', middle = '', qrLabel = 'Check-in', qrHint = 'Xuất trình mã này tại quầy đón khách.', count = true } = {}) {
  return introSection(ctx) + detailsHTML(ctx, timeLabel) + (count ? countHTML(ctx) : '') + middle + programSection(ctx, programTitle)
    + rsvpSection(ctx) + qrSection(ctx, qrLabel, qrHint) + footHTML(ctx)
}

export function teamContent(ctx, extra = {}) {
  return standardContent(ctx, {
    timeLabel: 'Tập trung', qrLabel: 'Mã của bạn', qrHint: 'Đưa mã này khi điểm danh lên xe và khi nhận phòng.',
    middle: itinerarySection(ctx) + checklistSection(ctx), ...extra,
  })
}

export function birthdayContent(ctx, extra = {}) {
  return standardContent(ctx, { qrHint: 'Xuất trình mã này tại cửa.', middle: milestonesSection(ctx), ...extra })
}

export function yearEndContent(ctx, extra = {}) {
  return standardContent(ctx, { programTitle: 'Lịch trình buổi tối', middle: statsSection(ctx), ...extra })
}

/** Hạt pháo giấy rơi trên toàn trang (thổi nến, pháo hoa…). Trả hàm dừng. */
export function confetti(ctx, colors, { count = 120, duration = 4200 } = {}) {
  if (ctx.fx === 'off') return () => {}
  const cv = document.createElement('canvas')
  cv.className = 'fx-confetti'
  document.body.appendChild(cv)
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const W = window.innerWidth
  const H = window.innerHeight
  cv.width = W * dpr
  cv.height = H * dpr
  const x = cv.getContext('2d')
  x.scale(dpr, dpr)
  const parts = Array.from({ length: count }, () => ({
    x: Math.random() * W, y: -20 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 3,
    r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4,
    c: colors[Math.floor(Math.random() * colors.length)],
  }))
  const t0 = performance.now()
  const h = ctx.loop((t, handle) => {
    x.clearRect(0, 0, W, H)
    parts.forEach((p) => {
      p.x += p.vx; p.y += p.vy; p.r += p.vr
      x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); x.restore()
    })
    if (t - t0 > duration) { handle.stop = true; cv.remove() }
  })
  return () => { h.stop = true; cv.remove() }
}

/** Thẻ lời mời dùng chung cho các mẫu sang trọng: «Trân trọng kính mời» + tên + chức vụ + số bàn. */
export function inviteCard(ctx, cls = 'lux-card', kicker = 'Trân trọng kính mời') {
  const g = ctx.guest
  const seat = g && g.table_no ? `<div class="lux-seat"><span>${esc(ctx.content.seat_label || 'Bàn số')}</span><b>${esc(g.table_no)}</b></div>` : ''
  const name = g ? [g.salutation, g.name].filter(Boolean).join(' ') : 'Quý khách'
  const role = g ? [g.title, g.company].filter((x) => x && x.trim()).map(esc).join(' · ') : ''
  return `<section class="${cls}"><div class="lux-main"><div class="lux-kick">${esc(kicker)}</div><div class="lux-name">${esc(name)}</div>${role ? `<div class="lux-role">${role}</div>` : ''}</div>${seat}</section>`
}
