import { isWeekendDay } from './ganttUtils'

/** Weekend + holiday column shading — horizontal virtual window only. */
const GanttGridLayers = ({
  days,
  dayWidth,
  colStart,
  colEnd,
  chartWidth,
  totalHeight,
  holidayProvider,
}) => (
  <div
    className="gantt-grid-layers"
    style={{ width: chartWidth, height: totalHeight }}
    aria-hidden
  >
    {days.slice(colStart, colEnd).map((d, i) => {
      const dayIndex = colStart + i
      const isWeekend = isWeekendDay(d)
      const isHoliday = holidayProvider?.isHoliday?.(d) ?? false
      if (!isWeekend && !isHoliday) return null
      const weekday = d.day()
      const weekendClass =
        weekday === 6 ? ' weekend saturday' : weekday === 0 ? ' weekend sunday' : ''
      return (
        <div
          key={d.format('YYYY-MM-DD')}
          className={`gantt-grid-col${weekendClass}${isHoliday ? ' holiday' : ''}`}
          style={{
            left: dayIndex * dayWidth,
            width: dayWidth,
            height: totalHeight,
          }}
        />
      )
    })}
  </div>
)

export default GanttGridLayers
