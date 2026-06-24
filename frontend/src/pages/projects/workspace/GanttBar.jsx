import { Tooltip } from 'antd'
import { formatDisplayDate } from './ganttUtils'

const GanttBar = ({ node, bar, onSelect }) => {
  if (!bar) return null

  const title = `${node.name}: ${formatDisplayDate(node.startDate)} → ${formatDisplayDate(node.finishDate)} (${node.progressPercent ?? 0}%)`

  return (
    <Tooltip title={title}>
      <div
        className={`gantt-bar${bar.isPhase ? ' phase' : ''}${bar.isOverdue ? ' overdue' : ''}`}
        style={{
          left: `${bar.left}%`,
          width: `${bar.width}%`,
          background: bar.isOverdue ? undefined : bar.color,
        }}
        onClick={() => onSelect?.(node)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
      />
    </Tooltip>
  )
}

export default GanttBar
