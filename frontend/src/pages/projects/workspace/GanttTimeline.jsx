import { TIMELINE_ROW_HEIGHT, isWeekendDay } from './ganttUtils'
import { formatDayHeaderLabel } from './ganttZoom'

const GanttTimeline = ({
  days,
  yearSpans,
  monthSpans,
  weekSpans,
  holidayProvider,
  dayWidth,
  zoom,
  chartWidth,
  visibleDays,
  colStart,
  colOffsetPx,
}) => {
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className="gantt-timeline-header" style={{ width: chartWidth }}>
      <div className="gantt-timeline-row year">
        {yearSpans.map((span) => (
          <div
            key={span.key}
            className="gantt-timeline-cell year"
            style={{ width: span.count * dayWidth, height: TIMELINE_ROW_HEIGHT }}
          >
            {span.label}
          </div>
        ))}
      </div>
      <div className="gantt-timeline-row month">
        {monthSpans.map((span) => (
          <div
            key={span.key}
            className="gantt-timeline-cell month"
            style={{ width: span.count * dayWidth, height: TIMELINE_ROW_HEIGHT }}
          >
            {span.label}
          </div>
        ))}
      </div>
      <div className="gantt-timeline-row week">
        {weekSpans.map((span, i) => (
          <div
            key={`${span.year}-${span.week}-${i}`}
            className="gantt-timeline-cell week"
            style={{ width: span.count * dayWidth, height: TIMELINE_ROW_HEIGHT }}
          >
            {span.label}
          </div>
        ))}
      </div>
      <div
        className="gantt-timeline-row days virtual-x"
        style={{ width: chartWidth, height: TIMELINE_ROW_HEIGHT }}
      >
        <div
          className="gantt-timeline-days-window"
          style={{ transform: `translateX(${colOffsetPx}px)` }}
        >
          {visibleDays.map((d, i) => {
            const dayIndex = colStart + i
            const iso = d.format('YYYY-MM-DD')
            const isToday = iso === today
            const isWeekend = isWeekendDay(d)
            const isHoliday = holidayProvider?.isHoliday?.(d) ?? false
            const label = formatDayHeaderLabel(d, zoom)
            const weekday = d.day()
            const classes = [
              'gantt-timeline-cell',
              'day',
              isToday ? 'today-col' : '',
              isWeekend ? 'weekend' : '',
              weekday === 6 ? 'saturday' : '',
              weekday === 0 ? 'sunday' : '',
              isHoliday ? 'holiday' : '',
            ]
              .filter(Boolean)
              .join(' ')

            const title = isHoliday
              ? 'Ngày nghỉ lễ'
              : isWeekend
                ? weekday === 6
                  ? 'Thứ bảy'
                  : 'Chủ nhật'
                : undefined

            return (
              <div
                key={`${iso}-${dayIndex}`}
                className={classes}
                style={{ width: dayWidth, height: TIMELINE_ROW_HEIGHT }}
                title={title}
              >
                {label}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default GanttTimeline
