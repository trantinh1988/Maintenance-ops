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

const baselineVarianceClass = (node) => {
  const v = node?.baselineFinishVarianceDays
  if (v == null) return ''
  if (v > 0) return ' delayed'
  if (v < 0) return ' early'
  return ' on-plan'
}

const BaselineLayer = ({ baselineBar, node }) => {
  if (!baselineBar) return null
  const varianceClass = baselineVarianceClass(node)
  if (baselineBar.variant === 'milestone') {
    return (
      <div
        className={`gantt-baseline-milestone${varianceClass}`}
        style={{ left: `${baselineBar.center}%` }}
        aria-hidden
      />
    )
  }
  return (
    <div
      className={`gantt-baseline-bar${varianceClass}`}
      style={{
        left: `${baselineBar.left}%`,
        width: `${baselineBar.width}%`,
      }}
      aria-hidden
    />
  )
}

const GanttBar = ({
  node,
  bar,
  baselineBar = null,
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
  const isCritical = !!node?.isCritical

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

  if (!bar && !baselineBar) return null

  const displayBar =
    isDragging && dragPreview?.bar ? { ...bar, ...dragPreview.bar } : bar
  const tooltipDates = isDragging && dragPreview?.dates ? dragPreview.dates : null
  const progress = displayBar?.progress ?? 0
  const statusKey = displayBar?.statusKey ?? bar?.statusKey

  const title = (() => {
    const start = tooltipDates?.startDate ?? node.startDate
    const finish = tooltipDates?.finishDate ?? node.finishDate
    const days = calcDurationDays(start, finish)
    const parts = [
      `${node.name}: ${formatDisplayDate(start)} → ${formatDisplayDate(finish)} · ${days} ngày (${progress}%)`,
    ]
    if (isCritical) {
      const floatLabel = node.totalFloat != null ? ` · float tổng ${node.totalFloat}` : ''
      parts.push(`Đường găng${floatLabel}`)
    }
    if (node.baselineStart || node.baselineFinish) {
      const fv = node.baselineFinishVarianceDays
      const fvLabel =
        fv == null
          ? ''
          : fv > 0
            ? ` (trễ ${fv} ngày)`
            : fv < 0
              ? ` (sớm ${Math.abs(fv)} ngày)`
              : ' (đúng hạn)'
      parts.push(
        `Mốc chuẩn: ${formatDisplayDate(node.baselineStart)} → ${formatDisplayDate(node.baselineFinish)}${fvLabel}`,
      )
    }
    if (node.totalFloat != null || node.freeFloat != null) {
      parts.push(`Float tổng ${node.totalFloat ?? '—'} / Float tự do ${node.freeFloat ?? '—'}`)
    }
    return parts.join(' | ')
  })()

  const handleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false
      return
    }
    onSelect?.(node)
  }

  if (!bar) {
    return <BaselineLayer baselineBar={baselineBar} node={node} />
  }

  if (bar.variant === 'milestone') {
    const statusClass = bar.statusKey ? ` status-${bar.statusKey}` : ''
    const criticalClass = isCritical ? ' critical' : ''
    return (
      <>
        <BaselineLayer baselineBar={baselineBar} node={node} />
        <Tooltip title={title} open={isDragging ? true : undefined}>
          <div
            className={`gantt-milestone${statusClass}${criticalClass}${canDrag ? ' draggable' : ''}${isDragging ? ' dragging' : ''}`}
            style={{ left: `${displayBar.center}%` }}
            onMouseDown={canDrag ? (e) => startDrag(e, 'move') : undefined}
            onClick={handleClick}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
          />
        </Tooltip>
      </>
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
  const criticalClass = isCritical ? ' critical' : ''
  const hasProgressVisual = ['project', 'task', 'item', 'summary', 'phase'].includes(bar.variant)
  const barVisual = hasProgressVisual
    ? getTaskGanttBarVisual(statusKey, progress, bar.variant)
    : null

  return (
    <>
      <BaselineLayer baselineBar={baselineBar} node={node} />
      <Tooltip title={title} open={isDragging ? true : undefined}>
        <div
          className={`gantt-bar${variantClass}${dragClass}${draggingClass}${criticalClass}`}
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
    </>
  )
}

export default GanttBar
