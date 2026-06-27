import { useMemo, useState, useEffect, useRef, useCallback } from 'react'
import { flattenVisibleRows, ROW_HEIGHT } from './buildWbsTree'
import {
  buildGanttRange,
  buildTimelineDays,
  buildYearSpans,
  buildMonthSpans,
  buildWeekSpans,
  calcBarPosition,
  calcBaselineBarPosition,
  calcTodayPosition,
} from './ganttUtils'
import {
  DEFAULT_GANTT_ZOOM,
  GANTT_ZOOM_STORAGE_KEY,
  getDayWidth,
} from './ganttZoom'
import { defaultHolidayProvider } from './holidayProvider'
import GanttTimeline from './GanttTimeline'
import GanttGridLayers from './GanttGridLayers'
import GanttBar from './GanttBar'
import DependencyArrows from './DependencyArrows'
import GanttZoomControl from './GanttZoomControl'
import { useVirtualRange } from './useVirtualRange'

const BaselineGhostBar = ({ baselineBar }) => {
  if (!baselineBar) return null
  return (
    <div
      className="gantt-baseline-bar"
      style={{
        left: `${baselineBar.left}%`,
        width: `${baselineBar.width}%`,
      }}
    />
  )
}

const readStoredZoom = () => {
  try {
    const stored = sessionStorage.getItem(GANTT_ZOOM_STORAGE_KEY)
    if (stored && getDayWidth(stored)) return stored
  } catch {
    /* ignore */
  }
  return DEFAULT_GANTT_ZOOM
}

const GanttPanel = ({
  treeData,
  project,
  expandedRowKeys,
  scrollRef,
  onSelectNode,
  dependencies = [],
  holidayProvider = defaultHolidayProvider,
}) => {
  const hScrollRef = useRef(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [scrollLeft, setScrollLeft] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(480)
  const [viewportWidth, setViewportWidth] = useState(800)
  const [zoom, setZoomState] = useState(readStoredZoom)

  const dayWidth = getDayWidth(zoom)

  const { rangeStart, totalDays } = useMemo(
    () => buildGanttRange(project, treeData),
    [project, treeData]
  )

  const days = useMemo(() => buildTimelineDays(rangeStart, totalDays), [rangeStart, totalDays])
  const yearSpans = useMemo(() => buildYearSpans(days), [days])
  const monthSpans = useMemo(() => buildMonthSpans(days), [days])
  const weekSpans = useMemo(() => buildWeekSpans(days), [days])
  const visibleRows = useMemo(
    () => flattenVisibleRows(treeData, expandedRowKeys, true),
    [treeData, expandedRowKeys]
  )
  const todayPos = useMemo(() => calcTodayPosition(rangeStart, totalDays), [rangeStart, totalDays])
  const chartWidth = totalDays * dayWidth

  const rowVirtual = useVirtualRange({
    itemCount: visibleRows.length,
    itemSize: ROW_HEIGHT,
    scrollOffset: scrollTop,
    viewportSize: viewportHeight,
    overscan: 6,
  })

  const colVirtual = useVirtualRange({
    itemCount: totalDays,
    itemSize: dayWidth,
    scrollOffset: scrollLeft,
    viewportSize: viewportWidth,
    overscan: 14,
  })

  const visibleDays = useMemo(
    () => days.slice(colVirtual.start, colVirtual.end),
    [days, colVirtual.start, colVirtual.end]
  )

  const windowRows = useMemo(
    () => visibleRows.slice(rowVirtual.start, rowVirtual.end),
    [visibleRows, rowVirtual.start, rowVirtual.end]
  )

  const setZoom = useCallback((next) => {
    setZoomState(next)
    try {
      sessionStorage.setItem(GANTT_ZOOM_STORAGE_KEY, next)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    const el = scrollRef?.current
    if (!el) return undefined

    const syncViewport = () => setViewportHeight(el.clientHeight || 480)
    const onScroll = () => setScrollTop(el.scrollTop)

    syncViewport()
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncViewport) : null
    ro?.observe(el)

    return () => {
      el.removeEventListener('scroll', onScroll)
      ro?.disconnect()
    }
  }, [scrollRef, visibleRows.length])

  useEffect(() => {
    const el = hScrollRef.current
    if (!el) return undefined

    const syncViewport = () => setViewportWidth(el.clientWidth || 800)
    const onScroll = () => setScrollLeft(el.scrollLeft)

    syncViewport()
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncViewport) : null
    ro?.observe(el)

    return () => {
      el.removeEventListener('scroll', onScroll)
      ro?.disconnect()
    }
  }, [chartWidth, zoom])

  return (
    <div className="gantt-panel">
      <div className="gantt-toolbar">
        <GanttZoomControl value={zoom} onChange={setZoom} />
        <span className="gantt-toolbar-meta">
          {totalDays} ngày · {visibleRows.length} dòng
        </span>
      </div>
      <div ref={hScrollRef} className="gantt-h-scroll">
        <div className="gantt-chart-inner" style={{ width: chartWidth, minWidth: '100%' }}>
          <div className="gantt-timeline-fixed">
            <GanttTimeline
              days={days}
              yearSpans={yearSpans}
              monthSpans={monthSpans}
              weekSpans={weekSpans}
              holidayProvider={holidayProvider}
              dayWidth={dayWidth}
              zoom={zoom}
              chartWidth={chartWidth}
              visibleDays={visibleDays}
              colStart={colVirtual.start}
              colOffsetPx={colVirtual.offsetPx}
            />
          </div>
          <div ref={scrollRef} className="gantt-panel-scroll">
            <div
              className="gantt-rows-container"
              style={{
                width: chartWidth,
                height: rowVirtual.totalSize || ROW_HEIGHT,
                position: 'relative',
                '--day-width': `${dayWidth}px`,
              }}
            >
              <GanttGridLayers
                days={days}
                dayWidth={dayWidth}
                colStart={colVirtual.start}
                colEnd={colVirtual.end}
                chartWidth={chartWidth}
                totalHeight={rowVirtual.totalSize || ROW_HEIGHT}
                holidayProvider={holidayProvider}
              />
              <DependencyArrows
                dependencies={dependencies}
                visibleRows={visibleRows}
                rangeStart={rangeStart}
                totalDays={totalDays}
                chartWidth={chartWidth}
                totalHeight={rowVirtual.totalSize || ROW_HEIGHT}
                dayWidth={dayWidth}
                scrollLeft={scrollLeft}
                viewportWidth={viewportWidth}
              />
              {todayPos != null && (
                <>
                  <div className="gantt-today-line" style={{ left: `${todayPos}%` }} />
                  <div className="gantt-today-label" style={{ left: `${todayPos}%` }}>
                    Hôm nay
                  </div>
                </>
              )}
              <div
                className="gantt-rows-window"
                style={{
                  transform: `translateY(${rowVirtual.offsetPx}px)`,
                  width: chartWidth,
                }}
              >
                {windowRows.map((node) => {
                  const bar = calcBarPosition(node, rangeStart, totalDays)
                  const baselineBar = calcBaselineBarPosition(node, rangeStart, totalDays)
                  const rowClass = node.isCritical ? ' gantt-row-critical' : ''
                  return (
                    <div
                      key={node.key}
                      className={`gantt-row${rowClass}`}
                      style={{
                        width: chartWidth,
                        height: ROW_HEIGHT,
                        minHeight: ROW_HEIGHT,
                        maxHeight: ROW_HEIGHT,
                      }}
                    >
                      <div
                        className="gantt-row-track"
                        style={{ width: chartWidth, height: ROW_HEIGHT }}
                      >
                        <BaselineGhostBar baselineBar={baselineBar} />
                        <GanttBar node={node} bar={bar} onSelect={onSelectNode} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default GanttPanel
