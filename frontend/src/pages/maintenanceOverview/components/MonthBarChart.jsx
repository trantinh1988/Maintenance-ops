/**
 * Biểu đồ cột theo tháng (T1–T12) — không thêm thư viện chart.
 */
const MonthBarChart = ({ items = [], fillHeight = false, onMonthClick }) => {
  const maxValue = Math.max(1, ...items.map((item) => Number(item.value) || 0))

  return (
    <div
      className={`mo-month-bar-chart${fillHeight ? ' is-fill-height' : ''}`}
      role="img"
      aria-label="Thống kê đợt bảo trì theo tháng"
    >
      {items.map((item) => {
        const value = Number(item.value) || 0
        const pct = Math.round((value / maxValue) * 100)
        const clickable = typeof onMonthClick === 'function'
        return (
          <div
            key={item.key}
            className={`mo-month-bar-col${item.active ? ' is-active' : ''}${clickable ? ' is-clickable' : ''}`}
            onClick={clickable ? () => onMonthClick(item.month) : undefined}
            title={`${item.label}: ${value}`}
          >
            <div className="mo-month-bar-value">{value || ''}</div>
            <div className="mo-month-bar-track">
              <div
                className="mo-month-bar-fill"
                style={{
                  height: `${pct}%`,
                  background: item.color || '#1677ff',
                }}
              />
            </div>
            <div className="mo-month-bar-label">{item.label}</div>
          </div>
        )
      })}
    </div>
  )
}

export default MonthBarChart
