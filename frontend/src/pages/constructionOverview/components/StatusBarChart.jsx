/**
 * Biểu đồ cột ngang nhẹ — không thêm thư viện chart.
 * fillHeight: các hàng giãn đều theo chiều cao khung.
 */
const StatusBarChart = ({ items = [], fillHeight = false }) => {
  const maxValue = Math.max(1, ...items.map((item) => Number(item.value) || 0))

  return (
    <div
      className={`status-bar-chart${fillHeight ? ' is-fill-height' : ''}`}
      role="img"
      aria-label="So sánh trạng thái"
    >
      {items.map((item) => {
        const value = Number(item.value) || 0
        const pct = Math.round((value / maxValue) * 100)
        return (
          <div key={item.key} className="status-bar-row">
            <div className="status-bar-label" title={item.label}>
              {item.label}
            </div>
            <div className="status-bar-track">
              <div
                className="status-bar-fill"
                style={{
                  width: `${pct}%`,
                  background: item.color,
                }}
              />
            </div>
            <div className="status-bar-value">{value}</div>
          </div>
        )
      })}
    </div>
  )
}

export default StatusBarChart
