/**
 * Biểu đồ xu hướng theo ngày — 3 cột nhỏ: ngoài CT / văn phòng / nghỉ phép.
 */
function MonthTrendChart({ items = [], fillHeight = false }) {
  const maxValue = Math.max(
    1,
    ...items.flatMap((item) => [
      Number(item.on_site) || 0,
      Number(item.at_office) || 0,
      Number(item.on_leave) || 0,
    ]),
  )

  return (
    <div
      className={`hro-month-trend${fillHeight ? ' is-fill-height' : ''}`}
      role="img"
      aria-label="Xu hướng phân bổ Kỹ thuật theo ngày"
    >
      <div className="hro-month-trend-legend">
        <span><i style={{ background: '#d46b08' }} /> Ngoài CT</span>
        <span><i style={{ background: '#1677ff' }} /> Văn phòng</span>
        <span><i style={{ background: '#cf1322' }} /> Nghỉ phép</span>
      </div>
      <div className="hro-month-trend-bars">
        {items.map((item) => {
          const onSite = Number(item.on_site) || 0
          const atOffice = Number(item.at_office) || 0
          const onLeave = Number(item.on_leave) || 0
          return (
            <div
              key={item.key}
              className={`hro-month-trend-col${item.active ? ' is-active' : ''}`}
              title={`${item.label}: VP ${atOffice} · Ngoài CT ${onSite} · Nghỉ ${onLeave}`}
            >
              <div className="hro-month-trend-group">
                <div className="hro-month-trend-track">
                  <div
                    className="hro-month-trend-fill"
                    style={{ height: `${Math.round((onSite / maxValue) * 100)}%`, background: '#d46b08' }}
                  />
                </div>
                <div className="hro-month-trend-track">
                  <div
                    className="hro-month-trend-fill"
                    style={{ height: `${Math.round((atOffice / maxValue) * 100)}%`, background: '#1677ff' }}
                  />
                </div>
                <div className="hro-month-trend-track">
                  <div
                    className="hro-month-trend-fill"
                    style={{ height: `${Math.round((onLeave / maxValue) * 100)}%`, background: '#cf1322' }}
                  />
                </div>
              </div>
              <div className="hro-month-trend-label">{item.label}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default MonthTrendChart
