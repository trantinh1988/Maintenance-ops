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

function brand(company) {
  if (!company || (!company.name && !company.logo_url)) return ''
  return `<div class="brand">${company.logo_url ? `<img src="${esc(company.logo_url)}" alt="">` : ''}<span>${esc(company.name)}</span></div>`
}

function statePage(html) {
  app.innerHTML = `<main class="state-page"><div class="state-card">${html}</div></main>`
}

function renderNotFound() {
  document.title = 'Không tìm thấy thiệp mời'
  statePage(`<div class="kicker">Thiệp mời</div><h1>Không tìm thấy thiệp</h1>
    <p>Link có thể đã sai, đã bị thu hồi hoặc chương trình đã tạm dừng. Vui lòng kiểm tra lại link trong tin nhắn / thiệp giấy, hoặc liên hệ ban tổ chức.</p>`)
}

function renderError() {
  statePage(`<div class="kicker">Thiệp mời</div><h1>Chưa mở được thiệp</h1><p>Kết nối mạng đang chậm. Vui lòng thử lại sau ít phút.</p>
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
  const name = data.guest ? [data.guest.salutation, data.guest.name].filter(Boolean).join(' ') : ''
  statePage(`${previewBar(data)}${brand(data.company)}<div class="kicker">${esc(data.event.title)}</div><h1>${esc(t.title || 'Cảm ơn bạn')}</h1>
    <div class="state-rule"></div>${name ? `<p style="color:var(--fg)">Gửi ${esc(name)},</p>` : ''}<p>${esc(t.message || '')}</p>`)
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
  document.body.className = `t-${layout} fx-${fx}`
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
