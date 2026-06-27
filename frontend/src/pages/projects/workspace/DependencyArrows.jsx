import { useMemo } from 'react'
import { ROW_HEIGHT } from './buildWbsTree'
import { calcBarFinishPx, calcBarStartPx, entityRefToNodeKey } from './ganttUtils'

const buildArrowPath = (x1, y1, x2, y2) => {
  if (Math.abs(y2 - y1) < 2) {
    return `M ${x1} ${y1} L ${Math.max(x1 + 4, x2 - 6)} ${y2}`
  }
  const elbowX = x1 + Math.max(10, (x2 - x1) * 0.45)
  return `M ${x1} ${y1} H ${elbowX} V ${y2} H ${Math.max(x1 + 8, x2 - 6)}`
}

const isArrowInViewport = (x1, x2, visMin, visMax) => {
  const minX = Math.min(x1, x2)
  const maxX = Math.max(x1, x2)
  return maxX >= visMin && minX <= visMax
}

const DependencyArrows = ({
  dependencies = [],
  visibleRows,
  rangeStart,
  totalDays,
  chartWidth,
  totalHeight,
  dayWidth,
  scrollLeft = 0,
  viewportWidth = 0,
}) => {
  const rowByKey = useMemo(() => {
    const map = new Map()
    visibleRows.forEach((node, index) => map.set(node.key, index))
    return map
  }, [visibleRows])

  const nodeByKey = useMemo(() => {
    const map = new Map()
    visibleRows.forEach((node) => map.set(node.key, node))
    return map
  }, [visibleRows])

  const visMin = Math.max(0, scrollLeft - dayWidth * 7)
  const visMax = scrollLeft + viewportWidth + dayWidth * 7

  const paths = useMemo(() => {
    if (!dependencies.length || !visibleRows.length) return []

    return dependencies
      .filter((dep) => (dep.dependency_type || 'FS') === 'FS')
      .map((dep) => {
        const predKey = entityRefToNodeKey(dep.predecessor_type, dep.predecessor_id)
        const succKey = entityRefToNodeKey(dep.successor_type, dep.successor_id)
        const predRow = rowByKey.get(predKey)
        const succRow = rowByKey.get(succKey)
        if (predRow == null || succRow == null) return null

        const predNode = nodeByKey.get(predKey)
        const succNode = nodeByKey.get(succKey)
        if (!predNode || !succNode) return null

        const lagDays = dep.lag_days || 0
        const x1 = calcBarFinishPx(predNode, rangeStart, totalDays, chartWidth)
        let x2 = calcBarStartPx(succNode, rangeStart, totalDays, chartWidth)
        if (x1 == null || x2 == null) return null

        if (lagDays) {
          x2 = Math.max(x2, x1 + lagDays * dayWidth)
        }

        if (viewportWidth > 0 && !isArrowInViewport(x1, x2, visMin, visMax)) {
          return null
        }

        const y1 = predRow * ROW_HEIGHT + ROW_HEIGHT / 2
        const y2 = succRow * ROW_HEIGHT + ROW_HEIGHT / 2

        return {
          id: dep.id || `${predKey}-${succKey}`,
          d: buildArrowPath(x1, y1, x2, y2),
        }
      })
      .filter(Boolean)
  }, [
    dependencies,
    visibleRows,
    rowByKey,
    nodeByKey,
    rangeStart,
    totalDays,
    chartWidth,
    dayWidth,
    visMin,
    visMax,
    viewportWidth,
  ])

  if (!paths.length) return null

  return (
    <svg
      className="gantt-deps-svg"
      width={chartWidth}
      height={totalHeight}
      viewBox={`0 0 ${chartWidth} ${totalHeight}`}
      preserveAspectRatio="none"
    >
      <defs>
        <marker
          id="gantt-arrowhead"
          markerWidth="6"
          markerHeight="6"
          refX="5"
          refY="3"
          orient="auto"
        >
          <polygon points="0 0, 6 3, 0 6" className="gantt-dep-arrowhead" />
        </marker>
      </defs>
      {paths.map((p) => (
        <path
          key={p.id}
          d={p.d}
          className="gantt-dep-arrow"
          markerEnd="url(#gantt-arrowhead)"
        />
      ))}
    </svg>
  )
}

export default DependencyArrows
