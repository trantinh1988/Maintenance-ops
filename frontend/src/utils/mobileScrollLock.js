/**
 * Khóa cuộn trang nền khi đang mở Drawer / Modal / xem ảnh trên điện thoại.
 *
 * antd khóa cuộn bằng `overflow: hidden` trên body, nhưng iOS Safari (cả PWA) vẫn cho
 * vuốt cuộn tài liệu: vuốt trong Drawer dài làm trang bên dưới chạy, Drawer đứng yên.
 * Cách chắc chắn: ghim body bằng `position: fixed` + `top: -scrollY` khi có lớp phủ mở,
 * gỡ ra thì trả lại đúng vị trí cuộn. Chỉ áp cho màn hình cảm ứng; máy tính giữ cách của antd.
 *
 * Gọi một lần ở main.jsx: `installMobileScrollLock()`.
 */

const OVERLAY_SELECTOR = [
  '.ant-drawer-open:not(.ant-drawer-inline)', // Drawer đang mở (đóng thì mất class này)
  '.ant-modal-wrap', // Modal / Modal.confirm (đóng = display: none)
  '.ant-image-preview-wrap', // xem ảnh lớn
].join(',')

let lockedY = null
let saved = null

function isShown(el) {
  if (el.classList.contains('ant-drawer-open')) return true
  if (el.style.display === 'none') return false
  return el.getClientRects().length > 0
}

function overlayOpen() {
  const nodes = document.querySelectorAll(OVERLAY_SELECTOR)
  for (let i = 0; i < nodes.length; i += 1) {
    if (isShown(nodes[i])) return true
  }
  return false
}

function lock() {
  if (lockedY !== null) return
  const { body } = document
  lockedY = window.scrollY || window.pageYOffset || 0
  saved = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
  }
  body.style.position = 'fixed'
  body.style.top = `-${lockedY}px`
  body.style.left = '0'
  body.style.right = '0'
  body.style.width = '100%'
}

function unlock() {
  if (lockedY === null) return
  const { body } = document
  const y = lockedY
  lockedY = null
  Object.assign(body.style, saved || {})
  saved = null
  window.scrollTo(0, y)
  // Thả ghim body xong iOS hay lệch vùng hiển thị → thanh điều hướng dưới đo lại (visualViewportFix.js)
  window.dispatchEvent(new Event('app-scroll-unlock'))
}

function isTouchDevice() {
  if (typeof window === 'undefined') return false
  const coarse = window.matchMedia?.('(pointer: coarse)').matches
  return Boolean(coarse || 'ontouchstart' in window)
}

export function installMobileScrollLock() {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return
  if (!isTouchDevice()) return
  let frame = 0
  const check = () => {
    frame = 0
    if (overlayOpen()) lock()
    else unlock()
  }
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(check)
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  })
}

export default installMobileScrollLock
