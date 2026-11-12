/**
 * Biểu đồ donut SVG nhẹ — không thêm thư viện chart.
 * fillHeight: giãn theo chiều cao khung chứa.
 */
const StatusDonutChart = ({
  items = [],
  size = 180,
  thickness = 28,
  centerLabel,
  centerValue,
  fillHeight = false,
  stackedLegend = false,
}) => {
  const total = items.reduce((sum, item) => sum + (Number(item.value) || 0), 0)
  const radius = (size - thickness) / 2
  const cx = size / 2
  const cy = size / 2
  const circumference = 2 * Math.PI * radius

  let offset = 0
  const segments = total
    ? items
        .filter((item) => Number(item.value) > 0)
        .map((item) => {
          const value = Number(item.value) || 0
          const length = (value / total) * circumference
          const seg = {
            ...item,
            dasharray: `${length} ${circumference - length}`,
            dashoffset: -offset,
          }
          offset += length
          return seg
        })
    : []

  return (
    <div
      className={`status-donut-wrap${fillHeight ? ' is-fill-height' : ''}${stackedLegend ? ' is-stacked-legend' : ''}`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Biểu đồ trạng thái"
      >
        <circle
          cx={cx}
          cy={cy}
          r={radius}
          fill="none"
          stroke="var(--app-border-split)"
          strokeWidth={thickness}
        />
        {segments.map((seg) => (
          <circle
            key={seg.key}
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={seg.color}
            strokeWidth={thickness}
            strokeDasharray={seg.dasharray}
            strokeDashoffset={seg.dashoffset}
            strokeLinecap="butt"
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        ))}
        <text x={cx} y={cy - 8} textAnchor="middle" className="status-donut-value">
          {centerValue ?? total}
        </text>
        <text x={cx} y={cy + 16} textAnchor="middle" className="status-donut-label">
          {centerLabel || 'Tổng'}
        </text>
      </svg>
      <div className="status-donut-legend">
        {items.map((item) => (
          <div key={item.key} className="status-donut-legend-item">
            <span className="status-donut-dot" style={{ background: item.color }} />
            <span className="status-donut-legend-label">{item.label}</span>
            <span className="status-donut-legend-value">{item.value ?? 0}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default StatusDonutChart
