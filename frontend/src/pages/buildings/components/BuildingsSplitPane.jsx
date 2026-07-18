import { useCallback, useEffect, useRef, useState } from 'react'

const MIN_LEFT = 360
const MIN_RIGHT = 280

/**
 * Resizable master | detail pane for buildings Split-View.
 * When showRight is false, master fills the available width.
 */
const BuildingsSplitPane = ({
  left,
  right,
  showRight = false,
  defaultRatio = 0.62,
  minLeft = MIN_LEFT,
  minRight = MIN_RIGHT,
}) => {
  const containerRef = useRef(null)
  const [leftWidth, setLeftWidth] = useState(null)
  const dragging = useRef(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container || leftWidth !== null) return
    const w = container.clientWidth
    setLeftWidth(Math.round(w * defaultRatio))
  }, [defaultRatio, leftWidth])

  useEffect(() => {
    if (!showRight) return
    const container = containerRef.current
    if (!container) return
    const w = container.clientWidth
    setLeftWidth((prev) => {
      if (prev == null) return Math.round(w * defaultRatio)
      const maxLeft = w - minRight - 5
      return Math.max(minLeft, Math.min(prev, maxLeft))
    })
  }, [showRight, defaultRatio, minLeft, minRight])

  const onMouseDown = useCallback((e) => {
    e.preventDefault()
    dragging.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  useEffect(() => {
    const onMouseMove = (e) => {
      if (!dragging.current || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const newLeft = e.clientX - rect.left
      const maxLeft = rect.width - minRight - 5
      setLeftWidth(Math.max(minLeft, Math.min(newLeft, maxLeft)))
    }

    const onMouseUp = () => {
      if (!dragging.current) return
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [minLeft, minRight])

  if (!showRight) {
    return (
      <div ref={containerRef} className="buildings-split-pane buildings-split-pane--single">
        <div className="buildings-split-pane__master">{left}</div>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="buildings-split-pane">
      <div
        className="buildings-split-pane__master"
        style={{ width: leftWidth ?? `${defaultRatio * 100}%` }}
      >
        {left}
      </div>
      <div
        className="buildings-split-pane__splitter"
        onMouseDown={onMouseDown}
        role="separator"
        aria-orientation="vertical"
        aria-label="Điều chỉnh tỷ lệ danh sách / chi tiết"
      />
      <div className="buildings-split-pane__detail">{right}</div>
    </div>
  )
}

export default BuildingsSplitPane
