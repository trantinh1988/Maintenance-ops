import { DAY_WIDTH, isWeekendDay } from './ganttUtils'

/** Weekend + holiday column shading behind Gantt rows. */
const GanttGridLayers = ({ days, chartWidth, totalHeight, holidayProvider }) => (
  <div
    className="gantt-grid-layers"
    style={{ width: chartWidth, height: totalHeight }}
    aria-hidden
  >
    {days.map((d, i) => {
      const isWeekend = isWeekendDay(d)
      const isHoliday = holidayProvider?.isHoliday?.(d) ?? false
      if (!isWeekend && !isHoliday) return null
      return (
        <div
          key={d.format('YYYY-MM-DD')}
          className={`gantt-grid-col${isWeekend ? ' weekend' : ''}${isHoliday ? ' holiday' : ''}`}
          style={{
            left: i * DAY_WIDTH,
            width: DAY_WIDTH,
            height: totalHeight,
          }}
        />
      )
    })}
  </div>
)

export default GanttGridLayers
