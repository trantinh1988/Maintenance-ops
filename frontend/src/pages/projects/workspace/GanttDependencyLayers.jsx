import { useMemo } from 'react'
import { calcBarPosition } from './ganttUtils'
import { NODE_TYPES, ROW_HEIGHT } from './buildWbsTree'

const entityKey = (type, id) => `${type}:${id}`

const nodeEntityKey = (node) => {
  if (!node?.entityId) return null
  if (node.nodeType === NODE_TYPES.SUBTASK || node.nodeType === NODE_TYPES.TASK) {
    return entityKey('task', node.entityId)
  }
  if (node.nodeType === NODE_TYPES.PHASE) return entityKey('phase', node.entityId)
  if (node.nodeType === NODE_TYPES.ITEM) return entityKey('item', node.entityId)
  if (node.nodeType === NODE_TYPES.PROJECT) return entityKey('project', node.entityId)
  return null
}

const barAnchor = (bar, side) => {
  if (!bar) return null
  if (bar.variant === 'milestone') {
    return { xPct: bar.center, yMid: true }
  }
  if (side === 'end') {
    return { xPct: bar.left + bar.width, yMid: true }
  }
  return { xPct: bar.left, yMid: true }
}

/**
 * SVG dependency links for visible Gantt rows (Sprint 4).
 * Critical links use red stroke; others muted gray.
 */
const GanttDependencyLayers = ({
  dependencies = [],
  windowRows = [],
  rowOffsetPx = 0,
  rangeStart,
  totalDays,
  chartWidth,
  totalHeight,
}) => {
  const paths = useMemo(() => {
    if (!dependencies.length || !windowRows.length || !chartWidth || !totalDays) return []

    const indexByKey = new Map()
    windowRows.forEach((node, idx) => {
      const key = nodeEntityKey(node)
      if (key) indexByKey.set(key, { node, idx })
    })

    const out = []
    dependencies.forEach((dep) => {
      const predKey = entityKey(dep.predecessorType, dep.predecessorId)
      const succKey = entityKey(dep.successorType, dep.successorId)
      const pred = indexByKey.get(predKey)
      const succ = indexByKey.get(succKey)
      if (!pred || !succ) return

      const predBar = calcBarPosition(pred.node, rangeStart, totalDays)
      const succBar = calcBarPosition(succ.node, rangeStart, totalDays)
      if (!predBar || !succBar) return

      const from = barAnchor(predBar, 'end')
      const to = barAnchor(succBar, 'start')
      if (!from || !to) return

      const x1 = (from.xPct / 100) * chartWidth
      const x2 = (to.xPct / 100) * chartWidth
      const y1 = rowOffsetPx + pred.idx * ROW_HEIGHT + ROW_HEIGHT / 2
      const y2 = rowOffsetPx + succ.idx * ROW_HEIGHT + ROW_HEIGHT / 2
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.35)
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`

      out.push({
        id: dep.id,
        d,
        critical: !!dep.isCritical,
        x2,
        y2,
      })
    })
    return out
  }, [dependencies, windowRows, rowOffsetPx, rangeStart, totalDays, chartWidth])

  if (!paths.length) return null

  return (
    <svg
      className="gantt-dependency-layer"
      width={chartWidth}
      height={totalHeight || ROW_HEIGHT}
      aria-hidden
    >
      <defs>
        <marker
          id="gantt-dep-arrow"
          markerWidth="8"
          markerHeight="8"
          refX="6"
          refY="3"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6 Z" fill="#64748b" />
        </marker>
        <marker
          id="gantt-dep-arrow-critical"
          markerWidth="8"
          markerHeight="8"
          refX="6"
          refY="3"
          orient="auto"
        >
          <path d="M0,0 L6,3 L0,6 Z" fill="#dc2626" />
        </marker>
      </defs>
      {paths.map((p) => (
        <path
          key={p.id}
          d={p.d}
          className={p.critical ? 'gantt-dep-link critical' : 'gantt-dep-link'}
          fill="none"
          markerEnd={p.critical ? 'url(#gantt-dep-arrow-critical)' : 'url(#gantt-dep-arrow)'}
        />
      ))}
    </svg>
  )
}

export default GanttDependencyLayers
