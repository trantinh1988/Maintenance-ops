import { Card, Empty, Tooltip } from 'antd'
import { BarChartOutlined } from '@ant-design/icons'

/** Trục y "đẹp": 0 → bội số gần nhất của 1/2/5 × 10^n, chia 4 vạch */
function niceMax(value) {
  if (value <= 0) return 4
  const raw = value / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)
  return step * 4
}

/**
 * Cột nhóm theo tháng (mỗi chuỗi một cột cạnh nhau — các chuỗi khác đơn vị việc nên không chồng).
 * series: [{ key, label, color, months: [{month, count}] }]. Tháng đang lọc tô đậm, tháng khác mờ.
 */
const TrendChart = ({ year, series = [], loading, selectedMonth, onSelectMonth }) => {
  const visible = series.filter((s) => Array.isArray(s.months) && s.months.length === 12)
  const max = niceMax(Math.max(0, ...visible.flatMap((s) => s.months.map((m) => m.count || 0))))
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i)
  const now = new Date()
  const currentMonth = now.getFullYear() === year ? now.getMonth() + 1 : null
  // Chuỗi có `total` riêng (vd. số công trình khác nhau trong năm) thì không cộng các tháng
  const totals = visible.map((s) => s.total ?? s.months.reduce((sum, m) => sum + (m.count || 0), 0))
  const grand = totals.reduce((a, b) => a + b, 0)

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && visible.length === 0}
      title={<span className="cov-card-title"><BarChartOutlined /> Khối lượng việc theo tháng · {year}</span>}
      extra={<span className="cov-muted">Bấm cột để xem tháng đó</span>}
    >
      {grand === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có việc trong năm" />
      ) : (
        <>
          <div className="cov-legend">
            {visible.map((s, i) => (
              <span key={s.key} title={s.totalHint}>
                <i style={{ background: s.color }} /> {s.label} <strong>{totals[i]}</strong>
              </span>
            ))}
          </div>
          <div className="cov-bars" role="img" aria-label={`Khối lượng việc theo tháng năm ${year}`}>
            <div className="cov-bars-grid">
              {ticks.slice().reverse().map((t) => (
                <div key={t} className="cov-bars-gridline"><span>{t}</span></div>
              ))}
            </div>
            <div className="cov-bars-cols">
              {Array.from({ length: 12 }, (_, idx) => {
                const month = idx + 1
                const tip = (
                  <div className="cov-tip">
                    <strong>Tháng {month}</strong>
                    {visible.map((s) => (
                      <div key={s.key}>
                        <i style={{ background: s.color }} /> {s.label}: {s.months[idx].count || 0}
                      </div>
                    ))}
                  </div>
                )
                const dim = selectedMonth && selectedMonth !== month
                return (
                  <Tooltip key={month} title={tip}>
                    <div
                      className={`cov-bars-col irov-trend-col${dim ? ' is-dim' : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectMonth?.(month)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelectMonth?.(month)
                        }
                      }}
                    >
                      <div className="irov-trend-group">
                        {visible.map((s) => {
                          const v = s.months[idx].count || 0
                          return (
                            <div
                              key={s.key}
                              className="irov-trend-bar"
                              style={{ height: `${(v / max) * 100}%`, background: s.color }}
                            />
                          )
                        })}
                      </div>
                      <span className={`cov-bars-label${month === currentMonth ? ' is-current' : ''}`}>T{month}</span>
                    </div>
                  </Tooltip>
                )
              })}
            </div>
          </div>
        </>
      )}
    </Card>
  )
}

export default TrendChart
