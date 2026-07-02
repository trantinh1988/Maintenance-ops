import { GANTT_LEGEND_ITEMS } from './ganttViewMode'

const GanttLegend = () => (
  <div className="gantt-legend" aria-label="Chú thích màu Gantt">
    {GANTT_LEGEND_ITEMS.map((item) => (
      <span key={item.key} className="gantt-legend-item">
        <span className={`gantt-legend-box ${item.className}`} aria-hidden />
        {item.label}
      </span>
    ))}
  </div>
)

export default GanttLegend
