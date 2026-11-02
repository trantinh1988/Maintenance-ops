import { Card, Empty, Tooltip } from 'antd'
import { BarChartOutlined } from '@ant-design/icons'
import { CHART_SERIES } from '../../../theme'
import { formatPersonDays } from '../overviewModel'

const SERIES = [
  { key: 'project_days', label: 'Dự án', color: CHART_SERIES.project },
  { key: 'construction_days', label: 'Hạng mục nhỏ', color: CHART_SERIES.construction },
]

/** Trục y "đẹp": 0 → bội số gần nhất của 1/2/5 × 10^n, chia 4 vạch */
function niceMax(value) {
  if (value <= 0) return 4
  const raw = value / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)
  return step * 4
}

/**
 * Ngày công theo tháng (ca sáng/chiều = 0,5) trên lưới phân công của Dự án và Hạng mục nhỏ.
 * Cột chồng 2 chuỗi; rê chuột vào tháng để xem số; tháng đang chọn ở bộ lọc được tô đậm.
 */
const WorkloadChart = ({ workload, visibleSeries, loading, selectedMonth }) => {
  const months = workload?.months || []
  const series = SERIES.filter((s) => visibleSeries.includes(s.key))
  const totals = months.map((m) => series.reduce((sum, s) => sum + (Number(m[s.key]) || 0), 0))
  const max = niceMax(Math.max(0, ...totals))
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i)
  const currentMonth = new Date().getFullYear() === workload?.year ? new Date().getMonth() + 1 : null
  const grand = totals.reduce((a, b) => a + b, 0)

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !months.length}
      title={
        <span className="cov-card-title">
          <BarChartOutlined /> Ngày công theo tháng {workload?.year ? `· ${workload.year}` : ''}
        </span>
      }
      extra={<span className="cov-muted">Tổng {formatPersonDays(grand)} ngày công</span>}
    >
      {grand === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có phân công theo ngày trong năm" />
      ) : (
        <>
          {series.length > 1 && (
            <div className="cov-legend" aria-hidden="true">
              {series.map((s) => (
                <span key={s.key}>
                  <i style={{ background: s.color }} /> {s.label}
                </span>
              ))}
            </div>
          )}
          <div className="cov-bars" role="img" aria-label="Biểu đồ ngày công theo tháng">
            <div className="cov-bars-grid">
              {ticks.slice().reverse().map((t) => (
                <div key={t} className="cov-bars-gridline">
                  <span>{formatPersonDays(t)}</span>
                </div>
              ))}
            </div>
            <div className="cov-bars-cols">
              {months.map((m, idx) => {
                const total = totals[idx]
                const tip = (
                  <div className="cov-tip">
                    <strong>Tháng {m.month}</strong>
                    {series.map((s) => (
                      <div key={s.key}>
                        <i style={{ background: s.color }} /> {s.label}: {formatPersonDays(m[s.key])}
                      </div>
                    ))}
                    {series.length > 1 && <div>Tổng: {formatPersonDays(total)}</div>}
                  </div>
                )
                const dim = selectedMonth && selectedMonth !== m.month
                return (
                  <Tooltip key={m.month} title={tip}>
                    <div className={`cov-bars-col${dim ? ' is-dim' : ''}`}>
                      <div className="cov-bars-stack" style={{ height: `${(total / max) * 100}%` }}>
                        {series.map((s) => {
                          const v = Number(m[s.key]) || 0
                          if (!v) return null
                          return (
                            <div
                              key={s.key}
                              className="cov-bars-seg"
                              style={{ flexGrow: v, background: s.color }}
                            />
                          )
                        })}
                      </div>
                      <span className={`cov-bars-label${m.month === currentMonth ? ' is-current' : ''}`}>
                        T{m.month}
                      </span>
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

export default WorkloadChart
