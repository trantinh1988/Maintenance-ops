import { DAY_WIDTH, TIMELINE_ROW_HEIGHT, isWeekendDay } from './ganttUtils'

const GanttTimeline = ({ days, yearSpans, monthSpans, weekSpans, holidayProvider }) => {
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className="gantt-timeline-header" style={{ width: days.length * DAY_WIDTH }}>
      <div className="gantt-timeline-row year">
        {yearSpans.map((span) => (
          <div
            key={span.key}
            className="gantt-timeline-cell year"
            style={{ width: span.count * DAY_WIDTH, height: TIMELINE_ROW_HEIGHT }}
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
            style={{ width: span.count * DAY_WIDTH, height: TIMELINE_ROW_HEIGHT }}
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
            style={{ width: span.count * DAY_WIDTH, height: TIMELINE_ROW_HEIGHT }}
          >
            {span.label}
          </div>
        ))}
      </div>
      <div className="gantt-timeline-row days">
        {days.map((d) => {
          const iso = d.format('YYYY-MM-DD')
          const isToday = iso === today
          const isWeekend = isWeekendDay(d)
          const isHoliday = holidayProvider?.isHoliday?.(d) ?? false
          const classes = [
            'gantt-timeline-cell',
            'day',
            isToday ? 'today-col' : '',
            isWeekend ? 'weekend' : '',
            isHoliday ? 'holiday' : '',
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <div
              key={iso}
              className={classes}
              style={{ width: DAY_WIDTH, height: TIMELINE_ROW_HEIGHT }}
              title={isHoliday ? 'Ngày nghỉ (placeholder)' : undefined}
            >
              {d.format('DD')}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default GanttTimeline
