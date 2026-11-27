// Xuất poster: SVG → ảnh JPG (canvas, trên trình duyệt) và bản in A4.
// Ảnh SVG vẽ lên canvas không dùng được font của trang → nhúng font Google (chỉ các họ chữ poster dùng,
// bộ chữ Latin + tiếng Việt) dưới dạng data URL vào <style> của SVG. Mạng chặn Google Fonts → vẽ bằng font dự phòng.
import { F, FONT_CSS, H, W, fitText } from './templates/kit'

let fontsReady = null
function ensureStylesheet() {
  let link = document.querySelector(`link[href="${FONT_CSS}"]`)
  if (link?.sheet) return Promise.resolve()
  return new Promise((resolve) => {
    if (!link) {
      link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = FONT_CSS
      document.head.appendChild(link)
    }
    link.addEventListener('load', resolve, { once: true })
    link.addEventListener('error', resolve, { once: true })
  })
}

/** Tải font poster cho trang (đo độ rộng chữ đúng). */
export function loadPosterFonts() {
  if (fontsReady) return fontsReady
  const specs = [
    `700 20px ${F.sans}`, `500 20px ${F.sans}`, `800 20px ${F.sans}`, `400 20px ${F.sans}`, `600 20px ${F.sans}`,
    `900 20px ${F.serif}`, `700 20px ${F.serif}`, `italic 700 20px ${F.serif}`,
    `700 20px ${F.script}`, `700 20px ${F.gara}`, `italic 600 20px ${F.gara}`, `italic 500 20px ${F.lora}`, `italic 600 20px ${F.lora}`,
  ]
  const load = ensureStylesheet().then(() => Promise.all(specs.map((s) => document.fonts?.load(s, 'Aắếữ').catch(() => null))))
  fontsReady = Promise.race([load, new Promise((r) => setTimeout(r, 6000))])
  return fontsReady
}

// ------------------------------------------------------------------ nhúng font

let cssText = null
const fileCache = new Map()

async function fontCss() {
  if (cssText == null) {
    const res = await fetch(FONT_CSS)
    cssText = res.ok ? await res.text() : ''
  }
  return cssText
}

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

async function fetchDataUrl(url) {
  if (!fileCache.has(url)) {
    fileCache.set(url, fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status)))).then(toDataUrl))
  }
  return fileCache.get(url)
}

const KEEP_SUBSETS = new Set(['latin', 'latin-ext', 'vietnamese']) // bỏ Cyrillic / Hy Lạp — poster không dùng

/** @font-face nhúng sẵn cho các họ chữ có trong `svg`. */
async function embeddedFonts(svg) {
  try {
    const css = await fontCss()
    // Google Fonts ghi tên bộ chữ trong chú thích ngay trước mỗi @font-face: /* vietnamese */
    const used = [...css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*(@font-face\s*{[^}]+})/g)]
      .filter(([, subset, block]) => {
        const family = (block.match(/font-family:\s*'([^']+)'/) || [])[1]
        return KEEP_SUBSETS.has(subset) && family && svg.includes(family)
      })
      .map(([, , block]) => block)
    const out = await Promise.all(used.map(async (b) => {
      const url = (b.match(/url\(([^)]+)\)/) || [])[1]
      if (!url) return ''
      try {
        return b.replace(url, await fetchDataUrl(url.replace(/['"]/g, '')))
      } catch {
        return ''
      }
    }))
    return out.join('\n')
  } catch {
    return ''
  }
}

/** Ảnh logo → data URL (ảnh ngoài không vẽ được trong SVG-ảnh). */
export async function logoDataUrl(url) {
  if (!url) return null
  try {
    return await fetchDataUrl(url)
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ dựng / xuất

/** Gắn SVG ngoài màn hình, thu nhỏ chữ quá rộng, trả chuỗi SVG đã chỉnh. */
export function fittedSvg(svg) {
  const host = document.createElement('div')
  host.style.cssText = `position:absolute;left:-20000px;top:0;width:${W}px;height:${H}px;overflow:hidden`
  host.innerHTML = svg
  document.body.appendChild(host)
  try {
    const el = host.querySelector('svg')
    fitText(el)
    return new XMLSerializer().serializeToString(el)
  } finally {
    host.remove()
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Không dựng được ảnh poster'))
    img.src = src
  })
}

/** SVG (đã fit) → Blob JPG theo khổ; phần dư của khổ vuông / story tô màu nền của mẫu. */
export async function svgToJpeg(svg, { w = W, h = H, bg = '#ffffff' } = {}) {
  const fonts = await embeddedFonts(svg)
  const withFonts = fonts ? svg.replace(/<svg([^>]*)>/, `<svg$1><defs><style>${fonts}</style></defs>`) : svg
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(withFonts)}`)
  await new Promise((r) => setTimeout(r, 150)) // Safari: chờ font trong ảnh SVG sẵn sàng
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  const scale = Math.min(w / W, h / H)
  const dw = W * scale
  const dh = H * scale
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Trình duyệt không xuất được ảnh'))), 'image/jpeg', 0.92)
  })
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

const isTouch = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

/** Điện thoại: bảng Chia sẻ (gửi Zalo / Messenger); máy tính / không chia sẻ được: tải xuống. */
export async function deliverImage(blob, name, title) {
  const file = typeof File === 'function' ? new File([blob], name, { type: 'image/jpeg' }) : null
  if (file && isTouch() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return 'shared'
    } catch (err) {
      if (err?.name === 'AbortError') return 'shared'
    }
  }
  saveBlob(blob, name)
  return 'downloaded'
}

/** In / lưu PDF khổ A4 dọc: poster canh giữa trang, lề 10 mm. */
export function printPoster(svg, title) {
  const win = window.open('', '_blank')
  if (!win) return false
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>
<link rel="stylesheet" href="${FONT_CSS}">
<style>@page{size:A4 portrait;margin:10mm}html,body{margin:0;background:#fff}
.page{display:flex;align-items:center;justify-content:center;height:277mm}
.page svg{width:auto;height:100%;max-width:190mm}</style></head>
<body><div class="page">${svg}</div>
<script>(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},300)})<\/script></body></html>`
  win.document.open()
  win.document.write(html)
  win.document.close()
  return true
}
