/**
 * Giữ thanh điều hướng dưới (MobileBottomNav) dính đáy màn hình trên điện thoại (2026-11-27).
 *
 * Lỗi iOS (rõ nhất khi mở app từ Màn hình chính): sau khi bàn phím đóng, hoặc sau khi trang vừa bị ghim
 * `position: fixed` rồi thả (khóa cuộn khi mở Drawer / xem ảnh — mobileScrollLock.js), vùng hiển thị thật
 * (visualViewport) lệch khỏi khung bố cục; phần tử `position: fixed; bottom: 0` bám khung bố cục nên
 * nổi lơ lửng giữa màn hình tới khi người dùng cuộn.
 *
 * Cách sửa: đo độ lệch giữa đáy vùng hiển thị thật và đáy khung bố cục, ghi vào biến CSS
 * `--app-vv-shift` trên <html> (thanh dịch xuống / lên đúng bằng đó). Bàn phím đang mở → class
 * `app-keyboard-open` (thanh ẩn đi, không che ô nhập). Phóng to bằng hai ngón (scale ≠ 1) → không dịch.
 *
 * Gọi một lần ở main.jsx: `installVisualViewportFix()`.
 */

const KEYBOARD_MIN = 120 // px — vùng hiển thị thấp hơn khung bố cục từng này trở lên khi đang gõ = bàn phím mở

function isTyping() {
  const el = document.activeElement
  if (!el || el === document.body) return false
  if (el.isContentEditable) return true
  const tag = el.tagName
  if (tag === 'TEXTAREA') return true
  if (tag !== 'INPUT') return false
  const type = (el.getAttribute('type') || 'text').toLowerCase()
  return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color', 'image'].includes(type)
}

function isTouchDevice() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches
  return Boolean(coarse || 'ontouchstart' in window)
}

export function installVisualViewportFix() {
  if (typeof window === 'undefined' || !window.visualViewport || !isTouchDevice()) return
  const vv = window.visualViewport
  const root = document.documentElement
  let frame = 0
  let lastShift = null
  let lastKeyboard = null

  const apply = () => {
    frame = 0
    // innerHeight = khung mà phần tử fixed bám vào (Safari: đổi theo thanh địa chỉ, bình thường = vv.height)
    const layoutH = window.innerHeight
    const fullH = Math.max(layoutH, root.clientHeight)
    const zoomed = Math.abs((vv.scale || 1) - 1) > 0.01
    const keyboard = isTyping() && fullH - vv.height >= KEYBOARD_MIN
    let shift = 0
    if (!zoomed && !keyboard) {
      // Đáy vùng hiển thị thật − đáy khung fixed; bình thường = 0
      shift = Math.round(vv.offsetTop + vv.height - layoutH)
      if (Math.abs(shift) < 2 || Math.abs(shift) > layoutH) shift = 0
    }
    if (shift !== lastShift) {
      lastShift = shift
      if (shift) root.style.setProperty('--app-vv-shift', `${shift}px`)
      else root.style.removeProperty('--app-vv-shift')
    }
    if (keyboard !== lastKeyboard) {
      lastKeyboard = keyboard
      root.classList.toggle('app-keyboard-open', keyboard)
    }
  }
  const schedule = () => {
    if (!frame) frame = window.requestAnimationFrame(apply)
  }
  // Bàn phím đóng / Drawer đóng: iOS cập nhật vùng hiển thị trễ một nhịp → đo lại thêm vài lần
  const settle = () => {
    schedule()
    window.setTimeout(schedule, 150)
    window.setTimeout(schedule, 400)
  }

  vv.addEventListener('resize', schedule)
  vv.addEventListener('scroll', schedule)
  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('orientationchange', settle)
  document.addEventListener('focusin', settle)
  document.addEventListener('focusout', settle)
  document.addEventListener('visibilitychange', settle)
  window.addEventListener('app-scroll-unlock', settle)
  schedule()
}

export default installVisualViewportFix
