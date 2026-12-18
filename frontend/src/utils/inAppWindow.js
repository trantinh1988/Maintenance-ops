/**
 * Cửa sổ in / xem PDF ngay trong app trên điện thoại.
 *
 * Vấn đề: app mở từ Màn hình chính (PWA, display: standalone) không có thanh
 * trình duyệt. Mọi báo cáo «In / PDF» gọi `window.open('', '_blank')` rồi
 * `document.write(html)` → điện thoại mở một cửa sổ mới không có nút quay lại,
 * người dùng phải tắt hẳn app (Bảng OT, Chấm công, Sự cố, Dự án…).
 *
 * Cách làm (một chỗ cho mọi trang): trên điện thoại / PWA, `window.open` được
 * thay bằng một **màn phủ trong app** (iframe) giả lập đủ phần cửa sổ mà các
 * hàm xuất báo cáo dùng: `document.open|write|writeln|close`, `print()`,
 * `close()`, `focus()`, `onload`, `location.href = …`, `closed`. Thanh trên có
 * «‹ Quay lại» (cả nút Back của Android / vuốt lùi), «In / Lưu PDF» (in nội dung
 * iframe — bấm tay là cử chỉ người dùng nên điện thoại không chặn) và
 * «Tải xuống» khi xem một file (PDF, ảnh…).
 *
 * - `window.open('')` / about:blank → màn phủ, nội dung = HTML được ghi vào.
 * - blob: / data: / file cùng máy chủ (`/media/`, `/api/`, có đuôi file) → màn phủ xem file.
 * - Đường dẫn trang của app (`/repairs?id=…`) → chuyển trang ngay trong app
 *   (`listenInAppNavigate` gắn ở AppLayout), không mở cửa sổ mới.
 * - Link ngoài (t.me, Google Drive…) → giữ nguyên `window.open` gốc (điện thoại
 *   tự mở trình duyệt có nút Xong).
 * Máy tính (không phải PWA, màn hình ≥ 768px hoặc chuột) không đổi gì.
 */
import './inAppWindow.css'

const NAV_EVENT = 'mo:in-app-navigate'
const FILE_EXT_RE = /\.(pdf|png|jpe?g|webp|gif|xlsx?|docx?|zip|csv|txt)$/i

let installed = false
let navListeners = 0
let seq = 0

export function isStandaloneApp() {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
  } catch {
    return false
  }
}

function isPhoneLike() {
  try {
    return window.innerWidth < 768 && Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  } catch {
    return false
  }
}

export function shouldUseInAppWindow() {
  return isStandaloneApp() || isPhoneLike()
}

function titleOf(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html || '')
  if (!m) return ''
  const box = document.createElement('textarea')
  box.innerHTML = m[1]
  return box.value.trim()
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

/** Màn phủ + đối tượng giả lập cửa sổ. */
function createInAppWindow() {
  const id = `w${Date.now()}${++seq}`
  let buffer = ''
  let renderTimer = null
  let loaded = false
  let pendingPrint = false
  let currentUrl = 'about:blank'
  let isClosed = false
  let onloadHandler = null
  const loadListeners = []

  // ---- DOM ----
  const root = el('div', 'mo-inapp')
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  const bar = el('div', 'mo-inapp-bar')
  const backBtn = el('button', 'mo-inapp-btn mo-inapp-back', '‹ Quay lại')
  backBtn.type = 'button'
  const titleEl = el('div', 'mo-inapp-title', 'Đang tải…')
  const actions = el('div', 'mo-inapp-actions')
  const printBtn = el('button', 'mo-inapp-btn mo-inapp-primary', 'In / Lưu PDF')
  printBtn.type = 'button'
  const downloadLink = el('a', 'mo-inapp-btn', 'Tải xuống')
  downloadLink.hidden = true
  downloadLink.rel = 'noopener'
  actions.append(downloadLink, printBtn)
  bar.append(backBtn, titleEl, actions)

  const body = el('div', 'mo-inapp-body')
  const loading = el('div', 'mo-inapp-loading', 'Đang tải…')
  const frame = el('iframe', 'mo-inapp-frame')
  frame.title = 'Xem trước'
  body.append(loading, frame)
  root.append(bar, body)

  const prevOverflow = document.body.style.overflow
  document.body.append(root)
  document.body.style.overflow = 'hidden'

  // Nút Back của Android / vuốt lùi iOS = đóng màn phủ, không rời trang.
  try {
    window.history.pushState({ ...(window.history.state || {}), moInApp: id }, '')
  } catch {
    // Không đẩy được lịch sử: vẫn đóng bằng nút Quay lại.
  }
  const onPop = () => {
    if (window.history.state?.moInApp !== id) teardown()
  }
  window.addEventListener('popstate', onPop)

  function teardown() {
    if (isClosed) return
    isClosed = true
    clearTimeout(renderTimer)
    window.removeEventListener('popstate', onPop)
    root.remove()
    document.body.style.overflow = prevOverflow
  }

  function close() {
    if (isClosed) return
    if (window.history.state?.moInApp === id) {
      window.history.back() // popstate → teardown
      // Phòng khi trình duyệt không phát popstate.
      setTimeout(teardown, 400)
    } else {
      teardown()
    }
  }

  function doPrint() {
    pendingPrint = false
    try {
      frame.contentWindow?.focus()
      frame.contentWindow?.print()
    } catch (err) {
      console.warn('[inAppWindow] print failed', err)
    }
  }

  function print() {
    if (isClosed) return
    if (loaded) doPrint()
    else pendingPrint = true
  }

  frame.addEventListener('load', () => {
    if (isClosed) return
    // Lần load đầu của iframe rỗng (about:blank) khi gắn vào trang: bỏ qua.
    if (!frame.hasAttribute('srcdoc') && !frame.getAttribute('src')) return
    loaded = true
    loading.hidden = true
    const cw = frame.contentWindow
    try {
      // Trang bên trong gọi window.close() / window.opener (vd. trang xem PDF
      // có nút Quay lại riêng) → đóng màn phủ.
      cw.close = close
      cw.opener = window
      const t = cw.document?.title
      if (t) titleEl.textContent = t
    } catch {
      // iframe khác nguồn (không xảy ra với blob / srcdoc / cùng máy chủ).
    }
    try {
      onloadHandler?.call(fakeWindow, new Event('load'))
    } catch (err) {
      console.warn('[inAppWindow] onload failed', err)
    }
    loadListeners.forEach((fn) => {
      try { fn.call(fakeWindow, new Event('load')) } catch { /* bỏ qua */ }
    })
    if (pendingPrint) setTimeout(doPrint, 150)
  })

  function render() {
    clearTimeout(renderTimer)
    renderTimer = null
    if (isClosed) return
    loaded = false
    loading.hidden = false
    printBtn.hidden = false
    downloadLink.hidden = true
    currentUrl = 'about:blank'
    const t = titleOf(buffer)
    titleEl.textContent = t || 'Xem trước'
    frame.removeAttribute('src')
    frame.srcdoc = buffer
  }

  function scheduleRender() {
    clearTimeout(renderTimer)
    renderTimer = setTimeout(render, 60)
  }

  function showUrl(url) {
    if (isClosed) return
    const href = String(url || '')
    clearTimeout(renderTimer)
    loaded = false
    loading.hidden = false
    currentUrl = href
    frame.removeAttribute('srcdoc')
    frame.src = href
    downloadLink.href = href
    downloadLink.setAttribute('download', '')
    downloadLink.hidden = false
    // File (PDF…) trên điện thoại thường không in được từ iframe → để Tải xuống.
    printBtn.hidden = true
    let name = ''
    try {
      const u = new URL(href, window.location.href)
      if (u.protocol === 'http:' || u.protocol === 'https:') name = decodeURIComponent(u.pathname.split('/').pop() || '')
    } catch { /* bỏ qua */ }
    titleEl.textContent = name || 'Tài liệu'
  }

  backBtn.addEventListener('click', close)
  printBtn.addEventListener('click', () => {
    if (loaded) doPrint()
    else pendingPrint = true
  })

  const fakeDocument = {
    open() {
      buffer = ''
      return fakeDocument
    },
    write(...parts) {
      buffer += parts.join('')
      scheduleRender()
    },
    writeln(...parts) {
      buffer += `${parts.join('')}\n`
      scheduleRender()
    },
    close() {
      render()
    },
    get title() {
      return titleEl.textContent
    },
    set title(value) {
      titleEl.textContent = String(value || '')
    },
  }

  const fakeLocation = {
    get href() {
      return currentUrl
    },
    set href(value) {
      showUrl(value)
    },
    assign: showUrl,
    replace: showUrl,
    reload() {},
    toString() {
      return currentUrl
    },
  }

  const fakeWindow = {
    document: fakeDocument,
    get location() {
      return fakeLocation
    },
    set location(value) {
      showUrl(value)
    },
    get closed() {
      return isClosed
    },
    get onload() {
      return onloadHandler
    },
    set onload(fn) {
      onloadHandler = typeof fn === 'function' ? fn : null
    },
    opener: window,
    print,
    close,
    focus() {},
    blur() {},
    moveTo() {},
    resizeTo() {},
    addEventListener(type, fn) {
      if (type === 'load' && typeof fn === 'function') loadListeners.push(fn)
    },
    removeEventListener(type, fn) {
      const i = loadListeners.indexOf(fn)
      if (i >= 0) loadListeners.splice(i, 1)
    },
    showUrl,
  }

  return fakeWindow
}

/** Mở một file / trang HTML trong màn phủ (dùng trực tiếp khi cần). */
export function openInAppViewer(url) {
  const win = createInAppWindow()
  if (url) win.showUrl(url)
  return win
}

function navigateInApp(path) {
  if (navListeners > 0) {
    window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: { path } }))
  } else {
    window.location.assign(path)
  }
}

/** Gắn ở AppLayout: `window.open('/trang-cua-app')` trên điện thoại = chuyển trang trong app. */
export function listenInAppNavigate(navigate) {
  const handler = (event) => {
    const path = event?.detail?.path
    if (typeof path === 'string' && path.startsWith('/')) navigate(path)
  }
  window.addEventListener(NAV_EVENT, handler)
  navListeners += 1
  return () => {
    window.removeEventListener(NAV_EVENT, handler)
    navListeners -= 1
  }
}

/**
 * Máy tính: cửa sổ báo cáo không tự bật hộp In.
 *
 * Cửa sổ mở bằng `window.open('')` cùng nguồn với tab app nên Chrome cho hai tab
 * chạy chung một luồng; `print()` dừng luồng đó tới khi hộp In đóng. Báo cáo cũ
 * tự gọi `print()` → người dùng quay về tab app khi hộp In còn mở ở tab báo cáo
 * thì tab app trắng, quay tải mãi (2026-12-18). Nay mọi lời gọi `print()` của cửa
 * sổ báo cáo (từ trang gọi hoặc script trong HTML) chỉ hiện thanh «In / Lưu PDF»
 * trên đầu cửa sổ; hộp In mở khi bấm nút đó — lúc người dùng đang ở chính tab báo
 * cáo. Thanh ẩn khi in. Ctrl+P vẫn như cũ.
 */
const PRINT_BAR_ID = 'mo-print-bar'

function showPrintBar(win, nativePrint) {
  let doc
  try {
    doc = win.document
  } catch {
    return
  }
  if (!doc || win.closed) return
  const mount = () => {
    if (!doc.body || doc.getElementById(PRINT_BAR_ID)) return
    const style = doc.createElement('style')
    style.textContent = `
#${PRINT_BAR_ID}{position:sticky;top:0;z-index:2147483647;display:flex;align-items:center;gap:12px;flex-wrap:wrap;
padding:10px 16px;margin:0 0 12px;background:#e6f4ff;border-bottom:1px solid #91caff;
font:14px/1.4 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f1e3c}
#${PRINT_BAR_ID} button{font:600 14px/1 inherit;padding:9px 16px;border-radius:6px;cursor:pointer;border:1px solid #1677ff}
#${PRINT_BAR_ID} .mo-pb-main{background:#1677ff;color:#fff}
#${PRINT_BAR_ID} .mo-pb-close{background:#fff;color:#1677ff}
#${PRINT_BAR_ID} span{flex:1;min-width:220px;color:#45556c}
@media print{#${PRINT_BAR_ID}{display:none!important}}`
    const bar = doc.createElement('div')
    bar.id = PRINT_BAR_ID
    const main = doc.createElement('button')
    main.type = 'button'
    main.className = 'mo-pb-main'
    main.textContent = 'In / Lưu PDF'
    main.addEventListener('click', () => nativePrint())
    const closeBtn = doc.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'mo-pb-close'
    closeBtn.textContent = 'Đóng'
    closeBtn.addEventListener('click', () => win.close())
    const note = doc.createElement('span')
    note.textContent = 'Khi hộp In đang mở, tab ứng dụng tạm dừng — bấm In / Lưu hoặc Hủy xong rồi hãy quay lại.'
    bar.append(main, closeBtn, note)
    ;(doc.head || doc.body).appendChild(style)
    doc.body.insertBefore(bar, doc.body.firstChild)
    try { win.focus() } catch { /* bỏ qua */ }
  }
  if (doc.body && doc.readyState !== 'loading') mount()
  else doc.addEventListener('DOMContentLoaded', mount, { once: true })
}

function guardPrintWindow(win) {
  if (!win) return win
  try {
    const nativePrint = win.print.bind(win)
    // document.open/write giữ nguyên đối tượng window → script `window.print()`
    // trong HTML ghi vào cũng gọi hàm này.
    win.print = () => showPrintBar(win, nativePrint)
  } catch {
    // Không ghi đè được (không xảy ra với about:blank cùng nguồn): giữ như cũ.
  }
  return win
}

/** Thay window.open (gọi một lần trong main.jsx). */
export function installInAppWindow() {
  if (installed || typeof window === 'undefined') return
  installed = true
  const nativeOpen = window.open.bind(window)

  window.open = function inAppOpen(url, target, features) {
    if (!shouldUseInAppWindow()) {
      const raw = url == null ? '' : String(url).trim()
      const win = nativeOpen(url, target, features)
      return !raw || raw === 'about:blank' ? guardPrintWindow(win) : win
    }

    const raw = url == null ? '' : String(url).trim()
    if (!raw || raw === 'about:blank') return createInAppWindow()

    let parsed
    try {
      parsed = new URL(raw, window.location.href)
    } catch {
      return nativeOpen(url, target, features)
    }

    if (parsed.protocol === 'blob:' || parsed.protocol === 'data:') return openInAppViewer(raw)

    if (parsed.origin === window.location.origin) {
      const isFile =
        parsed.pathname.startsWith('/media/') ||
        parsed.pathname.startsWith('/api/') ||
        FILE_EXT_RE.test(parsed.pathname)
      if (isFile) return openInAppViewer(parsed.href)
      navigateInApp(`${parsed.pathname}${parsed.search}${parsed.hash}`)
      return null
    }

    return nativeOpen(url, target, features)
  }
}
