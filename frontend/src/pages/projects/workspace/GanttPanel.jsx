import { useMemo, useState, useEffect } from 'react'
import { flattenVisibleRows, ROW_HEIGHT } from './buildWbsTree'
import {
  buildGanttRange,
  buildTimelineDays,
  buildYearSpans,
  buildMonthSpans,
  buildWeekSpans,
  calcBarPosition,
  calcTodayPosition,
  DAY_WIDTH,
} from './ganttUtils'
import { defaultHolidayProvider } from './holidayProvider'
import GanttTimeline from './GanttTimeline'
import GanttGridLayers from './GanttGridLayers'
import GanttBar from './GanttBar'
import DependencyArrows from './DependencyArrows'
import { useVirtualRange } from './useVirtualRange'

const GanttPanel = ({
  treeData,
  project,
  expandedRowKeys,
  scrollRef,
  onSelectNode,
  dependencies = [],
  holidayProvider = defaultHolidayProvider,
}) => {
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(480)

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
  const chartWidth = days.length * DAY_WIDTH

  const { start, end, offsetPx, totalSize } = useVirtualRange({
    itemCount: visibleRows.length,
    itemSize: ROW_HEIGHT,
    scrollOffset: scrollTop,
    viewportSize: viewportHeight,
  })

  const windowRows = useMemo(
    () => visibleRows.slice(start, end),
    [visibleRows, start, end]
  )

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

  return (
    <div className="gantt-panel">
      <div className="gantt-h-scroll">
        <div className="gantt-chart-inner" style={{ width: chartWidth, minWidth: '100%' }}>
          <div className="gantt-timeline-fixed">
            <GanttTimeline
              days={days}
              yearSpans={yearSpans}
              monthSpans={monthSpans}
              weekSpans={weekSpans}
              holidayProvider={holidayProvider}
            />
          </div>
          <div ref={scrollRef} className="gantt-panel-scroll">
            <div
              className="gantt-rows-container"
              style={{
                width: chartWidth,
                height: totalSize || ROW_HEIGHT,
                position: 'relative',
                '--day-width': `${DAY_WIDTH}px`,
              }}
            >
              <GanttGridLayers
                days={days}
                chartWidth={chartWidth}
                totalHeight={totalSize || ROW_HEIGHT}
                holidayProvider={holidayProvider}
              />
              <DependencyArrows
                dependencies={dependencies}
                visibleRows={visibleRows}
                rangeStart={rangeStart}
                totalDays={totalDays}
                chartWidth={chartWidth}
                totalHeight={totalSize || ROW_HEIGHT}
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
                  transform: `translateY(${offsetPx}px)`,
                  width: chartWidth,
                }}
              >
                {windowRows.map((node) => {
                  const bar = calcBarPosition(node, rangeStart, totalDays)
                  return (
                    <div
                      key={node.key}
                      className="gantt-row"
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
