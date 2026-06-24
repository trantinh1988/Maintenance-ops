import { useCallback, useEffect, useRef, useState } from 'react'

const MIN_LEFT = 280
const MIN_RIGHT = 200

const SplitPane = ({ left, right, defaultRatio = 0.45, minLeft = MIN_LEFT, minRight = MIN_RIGHT }) => {
  const containerRef = useRef(null)
  const [leftWidth, setLeftWidth] = useState(null)
  const dragging = useRef(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container || leftWidth !== null) return
    const w = container.clientWidth
    setLeftWidth(Math.round(w * defaultRatio))
  }, [defaultRatio, leftWidth])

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

  return (
    <div ref={containerRef} className="project-workspace-body">
      <div className="project-workspace-left" style={{ width: leftWidth ?? '45%' }}>
        {left}
      </div>
      <div
        className={`project-workspace-splitter${dragging.current ? ' dragging' : ''}`}
        onMouseDown={onMouseDown}
        role="separator"
        aria-orientation="vertical"
        aria-label="Điều chỉnh tỷ lệ bảng / Gantt"
      />
      <div className="project-workspace-right">{right}</div>
    </div>
  )
}

export default SplitPane
