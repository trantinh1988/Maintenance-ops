export function createColumnResizeHandler(getWidth, setWidth, minWidth, maxWidth) {
  return (e) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startWidth = getWidth()

    const onMouseMove = (moveEvent) => {
      const delta = moveEvent.clientX - startX
      const next = Math.max(minWidth, Math.min(maxWidth, startWidth + delta))
      setWidth(next)
    }

    const onMouseUp = () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }
}

export function ResizableColumnTitle({ label, ariaLabel, onResizeStart }) {
  return (
    <div className="ws-resizable-col-header">
      <span className="ws-resizable-col-title">{label}</span>
      <span
        className="ws-col-resize-handle"
        onMouseDown={onResizeStart}
        onClick={(e) => e.stopPropagation()}
        role="separator"
        aria-orientation="vertical"
        aria-label={ariaLabel}
      />
    </div>
  )
}
