import { useMemo } from 'react'
import { flattenVisibleRows, ROW_HEIGHT } from './buildWbsTree'
import {
  buildGanttRange,
  buildTimelineDays,
  buildMonthSpans,
  buildWeekSpans,
  calcBarPosition,
  calcTodayPosition,
  DAY_WIDTH,
} from './ganttUtils'
import GanttTimeline from './GanttTimeline'
import GanttBar from './GanttBar'

const GanttPanel = ({
  treeData,
  project,
  expandedRowKeys,
  scrollRef,
  onSelectNode,
}) => {
  const { rangeStart, totalDays } = useMemo(
    () => buildGanttRange(project, treeData),
    [project, treeData]
  )

  const days = useMemo(() => buildTimelineDays(rangeStart, totalDays), [rangeStart, totalDays])
  const monthSpans = useMemo(() => buildMonthSpans(days), [days])
  const weekSpans = useMemo(() => buildWeekSpans(days), [days])
  const visibleRows = useMemo(
    () => flattenVisibleRows(treeData, expandedRowKeys, true),
    [treeData, expandedRowKeys]
  )
  const todayPos = useMemo(() => calcTodayPosition(rangeStart, totalDays), [rangeStart, totalDays])
  const chartWidth = days.length * DAY_WIDTH

  return (
    <div className="gantt-panel">
      {/* Cuộn ngang chung: Timeline + Rows trượt cùng nhau */}
      <div className="gantt-h-scroll">
        <div className="gantt-chart-inner" style={{ width: chartWidth, minWidth: '100%' }}>
          <div className="gantt-timeline-fixed">
            <GanttTimeline days={days} monthSpans={monthSpans} weekSpans={weekSpans} />
          </div>
          <div ref={scrollRef} className="gantt-panel-scroll">
            <div
              className="gantt-rows-container"
              style={{
                width: chartWidth,
                position: 'relative',
                '--day-width': `${DAY_WIDTH}px`,
              }}
            >
              {todayPos != null && (
                <>
                  <div className="gantt-today-line" style={{ left: `${todayPos}%` }} />
                  <div className="gantt-today-label" style={{ left: `${todayPos}%` }}>
                    Hôm nay
                  </div>
                </>
              )}
              {visibleRows.map((node) => {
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
  )
}

export default GanttPanel
