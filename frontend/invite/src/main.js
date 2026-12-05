// Thiệp mời công khai: đọc mã trong đường dẫn (/<mã>), gọi /api/public/invite/<mã>/, dựng đúng khung.
// Không đăng nhập, không cookie; chỉ gọi 2 API công khai của thiệp.
import './style.css'
import { LAYOUTS, paletteOf } from './palettes.js'
import { dateTimeText, esc } from './layouts.js'
import { RENDERERS } from './registry.js'

const app = document.getElementById('app')
const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches
const CODE_RE = /^[A-Za-z0-9-]{3,60}$/

function readCode() {
  const parts = window.location.pathname.split('/').filter(Boolean)
  const code = parts[parts.length - 1] || ''
  return CODE_RE.test(code) ? code : ''
}

function applyPalette(layout, key) {
  const pal = paletteOf(layout, key)
  Object.entries(pal.v).forEach(([k, v]) => document.body.style.setProperty(`--${k}`, v))
  document.body.style.colorScheme = pal.light ? 'light' : 'dark'
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', pal.v.bg)
  return pal
}

/** Ảnh nền riêng của sự kiện (GĐ3): lớp cố định sau trang + lớp phủ màu nền theo độ tối. */
function applyBackground(ev) {
  let layer = document.getElementById('bgPhoto')
  if (!ev.background_url) { if (layer) layer.remove(); return }
  if (!layer) {
    layer = document.createElement('div')
    layer.id = 'bgPhoto'
    layer.className = 'bg-photo'
    layer.setAttribute('aria-hidden', 'true')
    document.body.prepend(layer)
  }
  const dim = Math.max(0, Math.min(90, Number(ev.background_dim ?? 55)))
  layer.style.setProperty('--dim', `${dim}%`)
  layer.style.backgroundImage = `url("${ev.background_url.replace(/"/g, '%22')}")`
  document.body.classList.add('has-bg-photo')
}

/** Cỡ logo công ty (% cỡ chuẩn, Cài đặt thiệp). Xem thử mẫu nhận thêm ?logo= để chỉnh trước khi lưu. */
function applyLogoSize(ev) {
  const raw = Number(new URLSearchParams(window.location.search).get('logo') || ev.logo_size || 100)
  const pct = Number.isFinite(raw) ? Math.max(50, Math.min(200, raw)) : 100
  document.body.style.setProperty('--logo-scale', String(pct / 100))
}

function brand(company) {
  if (!company || (!company.name && !company.logo_url)) return ''
  return `<div class="brand">${company.logo_url ? `<span class="brand-logo"><img src="${esc(company.logo_url)}" alt=""></span>` : ''}${company.name ? `<span class="brand-name">${esc(company.name)}</span>` : ''}</div>`
}

/** Tên công ty dùng đúng font tiêu đề của mẫu đang mở (serif cho gala, chữ kỹ thuật cho LED…). */
function syncBrandFont() {
  const head = app.querySelector('.stage h1, .stage [class$="-title"], .stage .cl-name, .stage .name')
  if (head) document.body.style.setProperty('--f-brand', getComputedStyle(head).fontFamily)
  else document.body.style.removeProperty('--f-brand')
}

function statePage(html) {
  app.innerHTML = `<main class="state-page"><div class="state-card">${html}</div></main>`
}

function renderNotFound() {
  // Tên miền dùng chung cho Thiệp mời và Thông báo (sukien.…) — lời báo không nhắc riêng thiệp
  document.title = 'Không tìm thấy nội dung'
  statePage(`<div class="kicker">Sự kiện · Thông báo</div><h1>Không tìm thấy nội dung</h1>
    <p>Đường link có thể chưa đúng, đã hết hạn hoặc đã được tạm ẩn. Vui lòng kiểm tra lại link trong tin nhắn, mã QR trên thiệp / thông báo, hoặc liên hệ người đã gửi cho bạn.</p>`)
}

function renderError() {
  statePage(`<div class="kicker">Sự kiện · Thông báo</div><h1>Chưa mở được trang</h1><p>Kết nối mạng đang chậm. Vui lòng thử lại sau ít phút.</p>
    <button class="btn" type="button" id="retry">Thử lại</button>`)
  document.getElementById('retry').onclick = () => window.location.reload()
}

function previewBar(data) {
  // ?bare=1: ảnh thu nhỏ trong trang quản trị — bỏ dải «Bản xem thử»
  if (!data.preview || new URLSearchParams(window.location.search).get('bare') === '1') return ''
  return '<div class="preview-bar">Bản xem thử của ban tổ chức · khách chưa thấy trang này · phản hồi không được ghi</div>'
}

function renderUpcoming(data) {
  const ev = data.event
  statePage(`${previewBar(data)}${brand(data.company)}<div class="kicker">Sắp mở thiệp</div><h1>${esc(ev.title)}</h1><div class="state-rule"></div>
    <p>${esc(data.message || '')}</p>${ev.valid_from ? `<div class="when">Mở lúc ${esc(dateTimeText(ev.valid_from))}</div>` : ''}`)
}

function renderEnded(data) {
  const t = data.thanks || {}
  const g = data.guest
  const name = g ? [g.salutation, g.name].filter(Boolean).join(' ') : ''
  const personal = g && g.checked_in ? `<p class="thanks-personal">Cảm ơn ${esc(name)} đã có mặt cùng chúng tôi.</p>` : (name ? `<p style="color:var(--fg)">Gửi ${esc(name)},</p>` : '')
  const photos = t.album || []
  const album = photos.length
    ? `<div class="album">${photos.map((p, i) => `<button type="button" class="album-item" data-i="${i}" aria-label="Xem ảnh ${i + 1}"><img src="${esc(p.thumb_url)}" alt="${esc(p.caption || '')}" loading="lazy"></button>`).join('')}</div>`
    : ''
  const link = t.album_url && /^https?:\/\//i.test(t.album_url) ? `<a class="btn solid" href="${esc(t.album_url)}" target="_blank" rel="noopener">Xem toàn bộ album</a>` : ''
  app.innerHTML = `${previewBar(data)}<main class="thanks-page"><div class="state-card thanks-card">${brand(data.company)}<div class="kicker">${esc(data.event.title)}</div>
    <h1>${esc(t.title || 'Cảm ơn bạn')}</h1><div class="state-rule"></div>${personal}<p>${esc(t.message || '')}</p>${link}</div>${album}</main>`
  if (!photos.length) return
  const box = document.createElement('div')
  box.className = 'lightbox'
  box.hidden = true
  box.innerHTML = '<button type="button" class="lb-close" aria-label="Đóng">×</button><button type="button" class="lb-prev" aria-label="Ảnh trước">‹</button><figure><img alt=""><figcaption></figcaption></figure><button type="button" class="lb-next" aria-label="Ảnh sau">›</button>'
  document.body.appendChild(box)
  let at = 0
  const show = (i) => {
    at = (i + photos.length) % photos.length
    box.querySelector('img').src = photos[at].url
    box.querySelector('figcaption').textContent = photos[at].caption || `${at + 1} / ${photos.length}`
    box.hidden = false
  }
  app.querySelectorAll('.album-item').forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.i))))
  box.querySelector('.lb-close').onclick = () => { box.hidden = true }
  box.querySelector('.lb-prev').onclick = () => show(at - 1)
  box.querySelector('.lb-next').onclick = () => show(at + 1)
  box.addEventListener('click', (e) => { if (e.target === box) box.hidden = true })
  document.addEventListener('keydown', (e) => {
    if (box.hidden) return
    if (e.key === 'Escape') box.hidden = true
    if (e.key === 'ArrowLeft') show(at - 1)
    if (e.key === 'ArrowRight') show(at + 1)
  })
  let x0 = null
  box.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX }, { passive: true })
  box.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(at + (dx < 0 ? 1 : -1)); x0 = null })
}

function makeLoop(handles) {
  return (fn) => {
    const h = { stop: false }
    const step = (t) => {
      if (h.stop) return
      fn(t, h)
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
    handles.push(h)
    return h
  }
}

let cleanup = () => {}

function renderOpen(data, code, preview) {
  const ev = data.event
  const layout = RENDERERS[ev.layout] ? ev.layout : 'led'
  const pal = applyPalette(layout, ev.palette)
  // ?fx= (xem thử / ảnh thu nhỏ ở trang quản trị) — khách cũng có thể tắt hiệu ứng, vô hại
  const fxParam = new URLSearchParams(window.location.search).get('fx')
  const fx = REDUCED ? 'off' : (['strong', 'soft', 'off'].includes(fxParam) ? fxParam : (ev.effects || 'strong'))
  document.body.className = `t-${layout} fx-${fx}${ev.background_url ? ' has-bg-photo' : ''}`
  document.title = data.guest ? `${ev.title} · ${[data.guest.salutation, data.guest.name].filter(Boolean).join(' ')}` : ev.title

  const timers = []
  const loops = []
  const observers = []
  const skew = data.server_now ? new Date(data.server_now).getTime() - Date.now() : 0
  const ctx = {
    data, event: ev, content: ev.content, guest: data.guest || null, company: data.company || {}, pal, fx, skew,
    timers, observers, loop: makeLoop(loops),
    postRsvp: async (body) => {
      const res = await fetch(`/api/public/invite/${encodeURIComponent(code)}/rsvp/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      let json = {}
      try { json = await res.json() } catch { /* bỏ qua */ }
      if (res.status === 429) throw new Error('Bạn gửi quá nhiều lần. Vui lòng thử lại sau ít phút.')
      if (!res.ok) throw new Error(json.detail || 'Chưa gửi được phản hồi. Vui lòng thử lại.')
      return json
    },
  }
  const [render, init] = RENDERERS[layout]
  const parts = render(ctx)
  app.innerHTML = `${previewBar(data)}<div class="layout"><div class="stage">${parts.stage}</div><div class="content">${parts.content}</div></div>`
  syncBrandFont()
  const start = () => { try { init(ctx) } catch (e) { console.error(e) } }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(start)
  else start()
  cleanup = () => {
    timers.forEach(clearInterval)
    loops.forEach((h) => { h.stop = true })
    observers.forEach((o) => o.disconnect())
  }
  void preview
}

async function load() {
  const code = readCode()
  if (!code) { renderNotFound(); return }
  const params = new URLSearchParams(window.location.search)
  const q = new URLSearchParams()
  if (params.get('preview')) q.set('preview', params.get('preview'))
  ;['as', 'layout', 'palette'].forEach((k) => { if (params.get(k)) q.set(k, params.get(k)) })
  let res
  try {
    res = await fetch(`/api/public/invite/${encodeURIComponent(code)}/${q.toString() ? `?${q}` : ''}`, { cache: 'no-store' })
  } catch {
    renderError()
    return
  }
  if (res.status === 404) { renderNotFound(); return }
  if (!res.ok) { renderError(); return }
  const data = await res.json()
  const layout = LAYOUTS[data.event.layout] ? data.event.layout : 'led'
  applyPalette(layout, data.event.palette)
  applyBackground(data.event)
  applyLogoSize(data.event)
  if (data.state === 'upcoming') renderUpcoming(data)
  else if (data.state === 'ended') renderEnded(data)
  else renderOpen(data, code, params.get('preview'))
}

let lastWidth = window.innerWidth
let resizeTimer
window.addEventListener('resize', () => {
  if (Math.abs(window.innerWidth - lastWidth) < 60) return
  lastWidth = window.innerWidth
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => { cleanup(); load() }, 400)
})

load()
