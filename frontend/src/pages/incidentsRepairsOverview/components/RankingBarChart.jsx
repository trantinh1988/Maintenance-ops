/**
 * Bar xếp hạng ngang nhẹ — Top N công trình (không thêm thư viện chart).
 */
const RankingBarChart = ({
  items = [],
  fillHeight = false,
  emptyText = 'Chưa có dữ liệu',
  valueFormatter,
  onItemClick,
}) => {
  const maxValue = Math.max(1, ...items.map((item) => Number(item.value) || 0))

  if (!items.length) {
    return (
      <div className="ir-overview-rank-empty" role="status">
        {emptyText}
      </div>
    )
  }

  return (
    <div
      className={`status-bar-chart ir-overview-rank-chart${fillHeight ? ' is-fill-height' : ''}`}
      role="img"
      aria-label="Xếp hạng công trình"
    >
      {items.map((item, index) => {
        const value = Number(item.value) || 0
        const pct = Math.round((value / maxValue) * 100)
        const display = valueFormatter ? valueFormatter(value) : value
        const clickable = typeof onItemClick === 'function'
        return (
          <div
            key={item.key}
            className={`status-bar-row ir-overview-rank-row${clickable ? ' is-clickable' : ''}`}
            onClick={clickable ? () => onItemClick(item) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onItemClick(item)
                    }
                  }
                : undefined
            }
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
          >
            <div className="ir-overview-rank-badge" style={{ background: item.color }}>
              {index + 1}
            </div>
            <div className="status-bar-label" title={item.label}>
              {item.label}
            </div>
            <div className="status-bar-track">
              <div
                className="status-bar-fill"
                style={{ width: `${pct}%`, background: item.color }}
              />
            </div>
            <div className="status-bar-value">{display}</div>
          </div>
        )
      })}
    </div>
  )
}

export default RankingBarChart
