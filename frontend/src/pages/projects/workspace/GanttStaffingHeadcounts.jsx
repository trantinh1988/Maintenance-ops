import dayjs from 'dayjs'
import { Tooltip } from 'antd'
import { NODE_TYPES } from './buildWbsTree'

/** Hiển thị số NS/ngày căn giữa trên thanh Gantt (chỉ ngày nằm trong bar). */
const GanttStaffingHeadcounts = ({
  node,
  bar,
  rangeStart,
  dayWidth,
  totalDays,
  onOpenStaffing,
}) => {
  const summary = node.staffingSummary
  const isTask = node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
  if (!isTask || !bar || !summary || summary.staffing_mode !== 'daily') return null
  // Ngày hẹp hơn 16px (xem Tuần / Tháng) thì số chồng lên nhau — bỏ, xem ở cột NS.
  if (!dayWidth || dayWidth < 16) return null

  const byDate = summary.by_date || {}
  const range = dayjs(rangeStart).startOf('day')
  const barLeft = bar.left ?? 0
  const barRight = barLeft + (bar.width ?? 0)

  return (
    <>
      {Object.entries(byDate).map(([dateStr, count]) => {
        const offset = dayjs(dateStr).startOf('day').diff(range, 'day')
        if (offset < 0 || offset >= totalDays || count == null) return null

        const dayLeftPct = (offset / totalDays) * 100
        const dayRightPct = ((offset + 1) / totalDays) * 100
        if (dayRightPct <= barLeft || dayLeftPct >= barRight) return null

        return (
          <Tooltip
            key={dateStr}
            title={`${dayjs(dateStr).format('DD/MM/YYYY')}: ${count} nhân sự — mở Phân công`}
          >
            <div
              className="gantt-staffing-count"
              style={{ left: offset * dayWidth, width: dayWidth }}
              onClick={(e) => {
                e.stopPropagation()
                onOpenStaffing?.(node)
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onOpenStaffing?.(node)
              }}
            >
              <span>{count}</span>
            </div>
          </Tooltip>
        )
      })}
    </>
  )
}

export default GanttStaffingHeadcounts
