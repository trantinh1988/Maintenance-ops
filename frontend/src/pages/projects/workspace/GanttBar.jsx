import { useCallback, useEffect, useRef, useState } from 'react'
import { Tooltip } from 'antd'
import dayjs from 'dayjs'
import { calcBarPosition, formatDisplayDate } from './ganttUtils'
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

  const displayBar =
    isDragging && dragPreview?.bar
      ? { ...bar, ...dragPreview.bar }
      : bar

  const tooltipDates = isDragging && dragPreview?.dates ? dragPreview.dates : null
  const progress = bar.progress ?? 0

  const buildTitle = () => {
    const start = tooltipDates?.startDate ?? node.startDate
    const finish = tooltipDates?.finishDate ?? node.finishDate
    const days = calcDurationDays(start, finish)
    return `${node.name}: ${formatDisplayDate(start)} → ${formatDisplayDate(finish)} · ${days} ngày (${progress}%)`
  }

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
      if (!canDrag || !chartWidth) return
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
    [canDrag, chartWidth, node, onMouseMove, onMouseUp]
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

  const handleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false
      return
    }
    onSelect?.(node)
  }

  if (!bar) return null

  const title = buildTitle()

  if (bar.variant === 'milestone') {
    return (
      <Tooltip title={title} open={isDragging ? true : undefined}>
        <div
          className={`gantt-milestone${bar.isOverdue ? ' overdue' : ''}${canDrag ? ' draggable' : ''}${isDragging ? ' dragging' : ''}`}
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
    bar.variant === 'phase'
      ? ' phase'
      : bar.variant === 'summary'
        ? ' summary'
        : ''

  const criticalClass = bar.isCritical ? ' critical' : ''
  const dragClass = canDrag ? ' draggable' : ''
  const draggingClass = isDragging ? ' dragging' : ''

  return (
    <Tooltip title={title} open={isDragging ? true : undefined}>
      <div
        className={`gantt-bar${variantClass}${criticalClass}${dragClass}${draggingClass}${bar.isOverdue ? ' overdue' : ''}`}
        style={{
          left: `${displayBar.left}%`,
          width: `${displayBar.width}%`,
          background: bar.isOverdue ? undefined : bar.color,
        }}
        onMouseDown={canDrag ? (e) => startDrag(e, 'move') : undefined}
        onClick={handleClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
      >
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
        {progress > 0 && (
          <div className="gantt-bar-progress" style={{ width: `${progress}%` }} />
        )}
      </div>
    </Tooltip>
  )
}

export default GanttBar
