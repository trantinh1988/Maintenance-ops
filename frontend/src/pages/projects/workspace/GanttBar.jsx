import { Tooltip } from 'antd'
import { formatDisplayDate } from './ganttUtils'

const GanttBar = ({ node, bar, onSelect }) => {
  if (!bar) return null

  const progress = bar.progress ?? 0
  const title = `${node.name}: ${formatDisplayDate(node.startDate)} → ${formatDisplayDate(node.finishDate)} (${progress}%)`

  if (bar.variant === 'milestone') {
    return (
      <Tooltip title={title}>
        <div
          className={`gantt-milestone${bar.isOverdue ? ' overdue' : ''}`}
          style={{ left: `${bar.center}%` }}
          onClick={() => onSelect?.(node)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
        />
      </Tooltip>
    )
  }

  const variantClass =
    bar.variant === 'phase'
      ? ' phase'
      : bar.variant === 'summary'
        ? ' summary'
        : ''

  const criticalClass = bar.isCritical ? ' critical' : ''

  return (
    <Tooltip title={title}>
      <div
        className={`gantt-bar${variantClass}${criticalClass}${bar.isOverdue ? ' overdue' : ''}`}
        style={{
          left: `${bar.left}%`,
          width: `${bar.width}%`,
          background: bar.isOverdue ? undefined : bar.color,
        }}
        onClick={() => onSelect?.(node)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node)}
      >
        {progress > 0 && (
          <div
            className="gantt-bar-progress"
            style={{ width: `${progress}%` }}
          />
        )}
      </div>
    </Tooltip>
  )
}

export default GanttBar
