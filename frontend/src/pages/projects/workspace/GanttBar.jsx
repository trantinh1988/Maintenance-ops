import { useCallback, useEffect, useRef, useState } from 'react'
import { Tooltip } from 'antd'
import dayjs from 'dayjs'
import { calcBarPosition, formatDisplayDate, getTaskGanttBarVisual } from './ganttUtils'
import {
  calcDurationDays,
  computeDraggedDates,
  pxToDayDelta,
} from './ganttBarDrag'

const DRAG_CLICK_THRESHOLD_PX = 4

const GanttBar = ({
  node,
  bar,
  chartWidth,
  rangeStart,
  totalDays,
  dayWidth,
  canDrag = false,
  onDateRangeChange,
  onSelect,
}) => {
  const dragRef = useRef(null)
  const didDragRef = useRef(false)
  const [dragPreview, setDragPreview] = useState(null)

  const isDragging = dragPreview != null

  const endDrag = useCallback(() => {
    const session = dragRef.current
    dragRef.current = null
    setDragPreview(null)

    if (!session?.dates) return

    const { startDate, finishDate } = session.dates
    if (startDate === session.initialStart && finishDate === session.initialFinish) return

    onDateRangeChange?.(node, {
      startDate,
      finishDate,
      dragMode: session.mode,
    })
  }, [node, onDateRangeChange])

  const onMouseMove = useCallback(
    (e) => {
      const session = dragRef.current
      if (!session) return

      const deltaPx = e.clientX - session.startClientX
      if (Math.abs(deltaPx) > DRAG_CLICK_THRESHOLD_PX) {
        didDragRef.current = true
      }

      const dayDelta = pxToDayDelta(deltaPx, dayWidth)
      if (dayDelta === session.lastDayDelta) return
      session.lastDayDelta = dayDelta

      const dates = computeDraggedDates(node, session.mode, dayDelta)
      if (!dates) return
      session.dates = dates

      const previewNode = { ...node, startDate: dates.startDate, finishDate: dates.finishDate }
      const previewBar = calcBarPosition(previewNode, rangeStart, totalDays)
      setDragPreview({ dates, bar: previewBar })
    },
    [node, dayWidth, rangeStart, totalDays]
  )

  const onMouseUp = useCallback(() => {
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
    endDrag()
  }, [onMouseMove, endDrag])

  const startDrag = useCallback(
    (e, mode) => {
      if (!canDrag || !chartWidth || !bar) return
      e.stopPropagation()
      e.preventDefault()

      const startRaw = node.startDate || node.finishDate
      const endRaw = node.finishDate || node.startDate
      if (!startRaw && !endRaw) return

      didDragRef.current = false
      dragRef.current = {
        mode,
        startClientX: e.clientX,
        lastDayDelta: 0,
        initialStart: node.startDate,
        initialFinish: node.finishDate,
        dates: {
          startDate: dayjs(startRaw).format('YYYY-MM-DD'),
          finishDate: dayjs(endRaw).format('YYYY-MM-DD'),
        },
      }

      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)
    },
    [canDrag, chartWidth, bar, node, onMouseMove, onMouseUp]
  )

  useEffect(
    () => () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    },
    [onMouseMove, onMouseUp]
  )

  useEffect(() => {
    if (!isDragging) return undefined
    const prev = document.body.style.userSelect
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.userSelect = prev
    }
  }, [isDragging])

  if (!bar) return null

  const displayBar =
    isDragging && dragPreview?.bar ? { ...bar, ...dragPreview.bar } : bar
  const tooltipDates = isDragging && dragPreview?.dates ? dragPreview.dates : null
  const progress = displayBar.progress ?? 0
  const statusKey = displayBar.statusKey ?? bar.statusKey

  const title = (() => {
    const start = tooltipDates?.startDate ?? node.startDate
    const finish = tooltipDates?.finishDate ?? node.finishDate
    const days = calcDurationDays(start, finish)
    return `${node.name}: ${formatDisplayDate(start)} → ${formatDisplayDate(finish)} · ${days} ngày (${progress}%)`
  })()

  const handleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false
      return
    }
    onSelect?.(node)
  }

  if (bar.variant === 'milestone') {
    const statusClass = bar.statusKey ? ` status-${bar.statusKey}` : ''
    return (
      <Tooltip title={title} open={isDragging ? true : undefined}>
        <div
          className={`gantt-milestone${statusClass}${canDrag ? ' draggable' : ''}${isDragging ? ' dragging' : ''}`}
          style={{ left: `${displayBar.center}%` }}
          onMouseDown={canDrag ? (e) => startDrag(e, 'move') : undefined}
          onClick={handleClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
        />
      </Tooltip>
    )
  }

  const variantClass =
    bar.variant === 'project'
      ? ' project'
      : bar.variant === 'phase'
        ? ' phase'
        : bar.variant === 'item'
          ? ' item'
          : bar.variant === 'summary'
            ? ' summary'
            : ''

  const dragClass = canDrag ? ' draggable' : ''
  const draggingClass = isDragging ? ' dragging' : ''
  const hasProgressVisual = ['project', 'task', 'item', 'summary', 'phase'].includes(bar.variant)
  const barVisual = hasProgressVisual
    ? getTaskGanttBarVisual(statusKey, progress, bar.variant)
    : null

  return (
    <Tooltip title={title} open={isDragging ? true : undefined}>
      <div
        className={`gantt-bar${variantClass}${dragClass}${draggingClass}`}
        style={{
          left: `${displayBar.left}%`,
          width: `${displayBar.width}%`,
        }}
        onMouseDown={canDrag ? (e) => startDrag(e, 'move') : undefined}
        onClick={handleClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
      >
        {barVisual && (
          <>
            <div
              className="gantt-bar-fill-layer"
              style={{
                background: barVisual.trackBackground,
                border: barVisual.trackBorder,
              }}
            />
            {barVisual.showFill && (
              <div
                className="gantt-bar-progress"
                style={{
                  width: `${barVisual.fillWidth}%`,
                  background: barVisual.fillBackground,
                }}
              />
            )}
            {barVisual.showFill && barVisual.fillWidth > 0 && barVisual.fillWidth < 100 && (
              <div
                className="gantt-bar-progress-edge"
                style={{ left: `${barVisual.fillWidth}%` }}
                aria-hidden
              />
            )}
          </>
        )}
        {canDrag && (
          <>
            <div
              className="gantt-bar-handle start"
              onMouseDown={(e) => startDrag(e, 'resize-start')}
            />
            <div
              className="gantt-bar-handle end"
              onMouseDown={(e) => startDrag(e, 'resize-end')}
            />
          </>
        )}
      </div>
    </Tooltip>
  )
}

export default GanttBar
