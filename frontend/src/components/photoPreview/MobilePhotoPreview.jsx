import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
const SWIPE_MIN = 50 // px
const SWIPE_RATIO = 1.5 // ngang phải hơn dọc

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

  const onTouchStart = (event) => {
    const touches = event.touches || []
    touchRef.current = touches.length === 1
      ? { x: touches[0].clientX, y: touches[0].clientY, multi: false }
      : { multi: true }
  }

  const onTouchMove = (event) => {
    if ((event.touches || []).length > 1 && touchRef.current) touchRef.current.multi = true
  }

  const onTouchEnd = (event) => {
    const start = touchRef.current
    touchRef.current = null
    if (!start || start.multi || Math.abs(scale) > 1.01) return
    const touch = (event.changedTouches || [])[0]
    if (!touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * SWIPE_RATIO) return
    // Vuốt sang trái = ảnh sau, sang phải = ảnh trước
    clickPreviewControl(
      dx < 0
        ? '.ant-image-preview-switch-right:not(.ant-image-preview-switch-right-disabled)'
        : '.ant-image-preview-switch-left:not(.ant-image-preview-switch-left-disabled)',
    )
  }

  return (
    <div
      ref={frameRef}
      className="mo-photo-frame"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => { touchRef.current = null }}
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
