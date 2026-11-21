import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CloseOutlined } from '@ant-design/icons'
import useIsMobile from '../../hooks/useIsMobile'
import './mobilePhotoPreview.css'

/**
 * Xem ảnh lớn trên mobile (antd Image preview) — dùng chung mọi trang có ảnh.
 *  - Nút × đỏ (không nền tròn) nằm ngay trên góc phải của ảnh và đi theo ảnh khi
 *    phóng to / kéo / xoay; ảnh to quá màn hình thì × dính mép trên màn hình.
 *  - Vuốt trái / phải để đổi ảnh (chỉ khi chưa phóng to — đang phóng to thì vuốt = kéo ảnh).
 * Nút × và chuyển ảnh bấm hộ nút gốc của antd (đã ẩn bằng CSS) nên dùng được cho cả
 * preview tự quản (`<Image preview>`) lẫn preview điều khiển (`visible` / `current`).
 *
 * Dùng: `const mobilePreview = useMobilePhotoPreview()` rồi `preview={{ ...cấu hình, ...mobilePreview }}`.
 */

const ROOT_CLASS = 'mo-photo-preview'
const BTN = 40 // vùng bấm của nút ×
const GAP = 4 // khoảng cách nút × với mép trên ảnh
const EDGE = 8 // cách mép màn hình tối thiểu
const SWIPE_MIN = 40 // px — vuốt nhanh ngắn nhất để đổi ảnh

function clickPreviewControl(selector) {
  const nodes = document.querySelectorAll(`.${ROOT_CLASS} ${selector}`)
  const node = nodes[nodes.length - 1]
  if (node) node.click()
  return Boolean(node)
}

function MobilePhotoFrame({ node, transform }) {
  const frameRef = useRef(null)
  const touchRef = useRef(null)
  const [pos, setPos] = useState(null)
  const { x = 0, y = 0, scale = 1, rotate = 0 } = transform || {}

  const measure = useCallback(() => {
    const frame = frameRef.current
    if (!frame) return
    const w = frame.offsetWidth
    const h = frame.offsetHeight
    if (!w || !h) return
    const s = Math.abs(scale) || 1
    const turned = Math.abs(rotate) % 180 !== 0
    const halfW = ((turned ? h : w) * s) / 2
    const halfH = ((turned ? w : h) * s) / 2
    const rect = frame.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    // Góc trên-phải của ảnh đang hiển thị (tọa độ trong khung chưa biến đổi)
    let top = h / 2 + y - halfH - BTN - GAP
    let left = w / 2 + x + halfW - BTN
    // Giữ nút trong màn hình
    top = Math.min(Math.max(top, -rect.top + EDGE), vh - rect.top - BTN - EDGE)
    left = Math.min(Math.max(left, -rect.left + EDGE), vw - rect.left - BTN - EDGE)
    setPos({ top, left })
  }, [x, y, scale, rotate])

  useLayoutEffect(() => {
    measure()
    const frame = frameRef.current
    if (!frame || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(() => measure())
    observer.observe(frame)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure])

  // Vuốt đổi ảnh kiểu thư viện ảnh: ảnh đi theo ngón tay, thả ra đủ xa (hoặc vuốt nhanh)
  // thì ảnh cũ trượt ra, ảnh mới trượt vào từ phía bên kia; chưa đủ thì bật về giữa.
  // Nghe trên cả màn hình xem ảnh ở pha capture của window: ảnh của rc-image gọi
  // stopPropagation ở touchstart, và khi chưa phóng to ta chặn luôn touchstart trên ảnh
  // để rc-image không kéo ảnh cùng lúc (kéo đôi + bật về = giật). Chỉ một preview mở một lúc.
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  useEffect(() => {
    let animating = false
    const frameShown = () => {
      const frame = frameRef.current
      return frame && frame.isConnected && frame.getClientRects().length ? frame : null
    }
    const setShift = (frame, px, ms = 0) => {
      frame.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.22, 0.61, 0.36, 1)` : 'none'
      frame.style.transform = px ? `translate3d(${px}px, 0, 0)` : ''
    }
    const hasNeighbor = (next) => Boolean(document.querySelector(
      next
        ? `.${ROOT_CLASS} .ant-image-preview-switch-right:not(.ant-image-preview-switch-right-disabled)`
        : `.${ROOT_CLASS} .ant-image-preview-switch-left:not(.ant-image-preview-switch-left-disabled)`,
    ))

    const onStart = (event) => {
      const touches = event.touches || []
      const frame = frameShown()
      if (!frame || animating) {
        touchRef.current = null
        return
      }
      if (touches.length !== 1 || Math.abs(scaleRef.current) > 1.01) {
        // Hai ngón (phóng to) hoặc đang phóng to: để rc-image xử lý, trả ảnh về giữa
        if (touchRef.current?.lock === 'h') setShift(frame, 0, 200)
        touchRef.current = null
        return
      }
      touchRef.current = {
        x: touches[0].clientX,
        y: touches[0].clientY,
        t: Date.now(),
        lock: null,
        dx: 0,
      }
      if (event.target instanceof Element && event.target.closest('.mo-photo-frame') === frame
        && !event.target.closest('button')) {
        event.stopPropagation()
      }
    }

    const onMove = (event) => {
      const start = touchRef.current
      const frame = frameShown()
      if (!start || !frame) return
      const touches = event.touches || []
      if (touches.length !== 1) return
      const dx = touches[0].clientX - start.x
      const dy = touches[0].clientY - start.y
      if (!start.lock) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        start.lock = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
      }
      if (start.lock !== 'h') return
      // Hết ảnh ở phía đó: kéo nặng tay (một phần ba) rồi bật về
      const edge = !hasNeighbor(dx < 0)
      start.dx = dx
      setShift(frame, edge ? dx / 3 : dx)
    }

    const onEnd = (event) => {
      const start = touchRef.current
      touchRef.current = null
      const frame = frameShown()
      if (!start || !frame || start.lock !== 'h') return
      if ((event.touches || []).length) {
        setShift(frame, 0, 200)
        return
      }
      const dx = start.dx
      const width = window.innerWidth
      const speed = Math.abs(dx) / Math.max(1, Date.now() - start.t)
      const next = dx < 0
      const go = (Math.abs(dx) > width * 0.2 || (Math.abs(dx) > SWIPE_MIN && speed > 0.45)) && hasNeighbor(next)
      if (!go) {
        setShift(frame, 0, 220)
        return
      }
      animating = true
      const out = next ? -width : width
      setShift(frame, out, 180)
      window.setTimeout(() => {
        clickPreviewControl(next
          ? '.ant-image-preview-switch-right:not(.ant-image-preview-switch-right-disabled)'
          : '.ant-image-preview-switch-left:not(.ant-image-preview-switch-left-disabled)')
        // Ảnh mới đứng sẵn ở phía bên kia rồi trượt vào giữa
        window.requestAnimationFrame(() => {
          const shown = frameShown()
          if (!shown) {
            animating = false
            return
          }
          setShift(shown, -out)
          void shown.offsetWidth // ép trình duyệt áp vị trí trước khi chạy hiệu ứng
          setShift(shown, 0, 220)
          window.setTimeout(() => { animating = false }, 230)
        })
      }, 180)
    }

    const onCancel = () => {
      const frame = frameShown()
      if (frame && touchRef.current?.lock === 'h') setShift(frame, 0, 200)
      touchRef.current = null
    }

    const opts = { capture: true, passive: true }
    window.addEventListener('touchstart', onStart, opts)
    window.addEventListener('touchmove', onMove, opts)
    window.addEventListener('touchend', onEnd, opts)
    window.addEventListener('touchcancel', onCancel, opts)
    return () => {
      window.removeEventListener('touchstart', onStart, opts)
      window.removeEventListener('touchmove', onMove, opts)
      window.removeEventListener('touchend', onEnd, opts)
      window.removeEventListener('touchcancel', onCancel, opts)
    }
  }, [])

  return (
    <div
      ref={frameRef}
      className="mo-photo-frame"
    >
      {node}
      <button
        type="button"
        className="mo-photo-frame__close"
        aria-label="Đóng ảnh"
        style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}
        onClick={(event) => {
          event.stopPropagation()
          clickPreviewControl('.ant-image-preview-close')
        }}
      >
        <CloseOutlined />
      </button>
    </div>
  )
}

/** Cấu hình thêm cho `preview` của antd Image / Image.PreviewGroup — rỗng trên máy tính. */
export function useMobilePhotoPreview() {
  const isMobile = useIsMobile()
  return useMemo(() => (isMobile ? {
    rootClassName: ROOT_CLASS,
    imageRender: (node, info) => <MobilePhotoFrame node={node} transform={info?.transform} />,
  } : {}), [isMobile])
}

export default useMobilePhotoPreview
