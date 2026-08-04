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
  GANTT_ZOOM_LEVELS,
  headerZoomForDayWidth,
  nearestPresetZoom,
  readStoredGanttScale,
  scaleDayWidth,
  writeStoredGanttScale,
} from './ganttZoom'
import { defaultHolidayProvider } from './holidayProvider'
import GanttTimeline from './GanttTimeline'
import GanttGridLayers from './GanttGridLayers'
import GanttDependencyLayers from './GanttDependencyLayers'
import GanttBar from './GanttBar'
import GanttStaffingHeadcounts from './GanttStaffingHeadcounts'
import { canDragGanttBar } from './ganttBarDrag'
import GanttZoomControl from './GanttZoomControl'
import GanttViewModeControl from './GanttViewModeControl'
import GanttLegend from './GanttLegend'
import GanttToolbarActions from './GanttToolbarActions'
import {
  GANTT_VIEW_MODES,
  calcScrollLeftForToday,
  readStoredGanttShowStaffing,
  writeStoredGanttShowStaffing,
} from './ganttViewMode'
import { useVirtualRange } from './useVirtualRange'

const readStoredZoom = () => readStoredGanttScale()

const GanttPanel = ({
  treeData,
  project,
  expandedRowKeys,
  scrollRef,
  onSelectNode,
  canEditNode,
  onGanttDateChange,
  onOpenStaffing,
  viewMode = 'overview',
  onViewModeChange,
  holidayProvider = defaultHolidayProvider,
  dependencies = [],
}) => {
  const hScrollRef = useRef(null)
  const timelineRef = useRef(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [scrollLeft, setScrollLeft] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(480)
  const [viewportWidth, setViewportWidth] = useState(800)
  const [ganttScale, setGanttScale] = useState(readStoredZoom)
  const [showStaffing, setShowStaffing] = useState(readStoredGanttShowStaffing)

  const dayWidth = ganttScale.dayWidth
  const zoomPreset = ganttScale.preset
  const headerZoom = headerZoomForDayWidth(dayWidth)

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

  const setZoomPreset = useCallback((preset) => {
    const level = GANTT_ZOOM_LEVELS[preset]
    if (!level) return
    const next = { dayWidth: level.dayWidth, preset }
    setGanttScale(next)
    writeStoredGanttScale(next.dayWidth, next.preset)
  }, [])

  useEffect(() => {
    const zoomPreset = GANTT_VIEW_MODES[viewMode]?.zoomPreset
    if (zoomPreset) setZoomPreset(zoomPreset)
  }, [viewMode, setZoomPreset])

  const handleShowStaffingChange = useCallback((checked) => {
    setShowStaffing(checked)
    writeStoredGanttShowStaffing(checked)
  }, [])

  const scrollToToday = useCallback(() => {
    const container = hScrollRef.current
    if (!container || todayPos == null) return
    const nextLeft = calcScrollLeftForToday(todayPos, chartWidth, container.clientWidth)
    if (nextLeft == null) return
    container.scrollLeft = nextLeft
  }, [todayPos, chartWidth])

  const applyWheelZoom = useCallback(
    (e) => {
      const container = hScrollRef.current
      if (!container || !e.deltaY) return

      const nextDayWidth = scaleDayWidth(dayWidth, e.deltaY)
      if (nextDayWidth === dayWidth) return

      e.preventDefault()

      const rect = container.getBoundingClientRect()
      const pointerX = e.clientX - rect.left
      const anchorScrollX = container.scrollLeft + pointerX
      const oldChartWidth = totalDays * dayWidth
      const anchorRatio = oldChartWidth > 0 ? anchorScrollX / oldChartWidth : 0

      const newChartWidth = totalDays * nextDayWidth
      const nextScrollLeft = anchorRatio * newChartWidth - pointerX
      const nextPreset = nearestPresetZoom(nextDayWidth)
      const nextScale = { dayWidth: nextDayWidth, preset: nextPreset }

      setGanttScale(nextScale)
      writeStoredGanttScale(nextDayWidth, nextPreset)

      requestAnimationFrame(() => {
        const maxScroll = Math.max(0, newChartWidth - rect.width)
        container.scrollLeft = Math.min(Math.max(0, nextScrollLeft), maxScroll)
      })
    },
    [dayWidth, totalDays]
  )

  useEffect(() => {
    const hEl = hScrollRef.current
    const timelineEl = timelineRef.current
    if (!hEl) return undefined

    const onWheelPanel = (e) => {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey) return
      applyWheelZoom(e)
    }

    const onWheelTimeline = (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return
      applyWheelZoom(e)
    }

    hEl.addEventListener('wheel', onWheelPanel, { passive: false })
    timelineEl?.addEventListener('wheel', onWheelTimeline, { passive: false })

    return () => {
      hEl.removeEventListener('wheel', onWheelPanel)
      timelineEl?.removeEventListener('wheel', onWheelTimeline)
    }
  }, [applyWheelZoom])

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
  }, [chartWidth, dayWidth])

  return (
    <div className="gantt-panel">
      <div className="gantt-toolbar">
        <GanttViewModeControl value={viewMode} onChange={onViewModeChange} />
        <GanttZoomControl value={zoomPreset} onChange={setZoomPreset} />
        <GanttToolbarActions
          showStaffing={showStaffing}
          onShowStaffingChange={handleShowStaffingChange}
          onScrollToToday={scrollToToday}
          todayInRange={todayPos != null}
        />
        <GanttLegend />
        <span
          className="gantt-toolbar-meta"
          title="Lăn chuột trên dòng thời gian hoặc Ctrl+lăn để zoom"
        >
          {totalDays} ngày · {visibleRows.length} dòng
        </span>
      </div>
      <div ref={hScrollRef} className="gantt-h-scroll">
        <div className="gantt-chart-inner" style={{ width: chartWidth, minWidth: '100%' }}>
          <div ref={timelineRef} className="gantt-timeline-fixed">
            <GanttTimeline
              days={days}
              yearSpans={yearSpans}
              monthSpans={monthSpans}
              weekSpans={weekSpans}
              holidayProvider={holidayProvider}
              dayWidth={dayWidth}
              zoom={headerZoom}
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
              <GanttDependencyLayers
                dependencies={dependencies}
                windowRows={windowRows}
                rowOffsetPx={rowVirtual.offsetPx}
                rangeStart={rangeStart}
                totalDays={totalDays}
                chartWidth={chartWidth}
                totalHeight={rowVirtual.totalSize || ROW_HEIGHT}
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
                        <GanttBar
                          node={node}
                          bar={bar}
                          baselineBar={baselineBar}
                          chartWidth={chartWidth}
                          rangeStart={rangeStart}
                          totalDays={totalDays}
                          dayWidth={dayWidth}
                          canDrag={canDragGanttBar(node, canEditNode)}
                          onDateRangeChange={onGanttDateChange}
                          onSelect={onSelectNode}
                        />
                        {showStaffing && (
                          <GanttStaffingHeadcounts
                            node={node}
                            bar={bar}
                            rangeStart={rangeStart}
                            dayWidth={dayWidth}
                            totalDays={totalDays}
                            onOpenStaffing={onOpenStaffing}
                          />
                        )}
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
