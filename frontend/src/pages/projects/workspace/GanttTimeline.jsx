import { DAY_WIDTH } from './ganttUtils'

const GanttTimeline = ({ days, monthSpans, weekSpans }) => {
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div className="gantt-timeline-header" style={{ width: days.length * DAY_WIDTH }}>
      <div className="gantt-timeline-row">
        {monthSpans.map((span) => (
          <div
            key={span.key}
            className="gantt-timeline-cell month"
            style={{ width: span.count * DAY_WIDTH }}
          >
            {span.label}
          </div>
        ))}
      </div>
      <div className="gantt-timeline-row">
        {weekSpans.map((span, i) => (
          <div
            key={`${span.year}-${span.week}-${i}`}
            className="gantt-timeline-cell week"
            style={{ width: span.count * DAY_WIDTH }}
          >
            {span.label}
          </div>
        ))}
      </div>
      <div className="gantt-timeline-row days">
        {days.map((d) => {
          const iso = d.format('YYYY-MM-DD')
          const isToday = iso === today
          const isWeekend = d.day() === 0 || d.day() === 6
          return (
            <div
              key={iso}
              className={`gantt-timeline-cell${isToday ? ' today-col' : ''}${isWeekend ? ' weekend' : ''}`}
              style={{ width: DAY_WIDTH }}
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
