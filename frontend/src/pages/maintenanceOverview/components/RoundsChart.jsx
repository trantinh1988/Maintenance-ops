import { Card, Empty, Tooltip } from 'antd'
import { BarChartOutlined } from '@ant-design/icons'
import { ROUND_SEGMENTS, toneColor } from '../overviewModel'

/** Trục y "đẹp": 0 → bội số gần nhất của 1/2/5 × 10^n, chia 4 vạch */
function niceMax(value) {
  if (value <= 0) return 4
  const raw = value / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)
  return step * 4
}

/**
 * Số công trình có đợt bắt đầu trong từng tháng (mỗi công trình một lần / tháng), chồng theo trạng thái.
 * Chấm đỏ trên cột = có đợt đã qua ngày bắt đầu mà chưa làm. Bấm cột để xem riêng tháng đó.
 */
const RoundsChart = ({ months = [], year, selectedMonth, loading, onSelectMonth }) => {
  const max = niceMax(Math.max(0, ...months.map((m) => m.total || 0)))
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i)
  const currentMonth = new Date().getFullYear() === year ? new Date().getMonth() + 1 : null
  const grand = months.reduce((sum, m) => sum + (m.total || 0), 0)

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !months.length}
      title={
        <span className="cov-card-title">
          <BarChartOutlined /> Lịch bảo trì theo tháng · {year}
        </span>
      }
      extra={<span className="cov-muted">Số công trình có đợt bắt đầu trong tháng</span>}
    >
      {grand === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có đợt bảo trì trong năm" />
      ) : (
        <>
          <div className="cov-legend" aria-hidden="true">
            {ROUND_SEGMENTS.map((s) => (
              <span key={s.key}>
                <i style={{ background: toneColor(s.tone) }} /> {s.label}
              </span>
            ))}
            <span>
              <i style={{ background: toneColor('danger'), borderRadius: 999 }} /> Có đợt quá hạn
            </span>
          </div>
          <div className="cov-bars" role="img" aria-label="Biểu đồ số công trình bảo trì theo tháng">
            <div className="cov-bars-grid">
              {ticks.slice().reverse().map((t) => (
                <div key={t} className="cov-bars-gridline">
                  <span>{t}</span>
                </div>
              ))}
            </div>
            <div className="cov-bars-cols">
              {months.map((m) => {
                const tip = (
                  <div className="cov-tip">
                    <strong>Tháng {m.month}: {m.total} công trình</strong>
                    {ROUND_SEGMENTS.map((s) => (
                      <div key={s.key}>
                        <i style={{ background: toneColor(s.tone) }} /> {s.label}: {m[s.key] || 0}
                      </div>
                    ))}
                    {m.late > 0 && <div>{m.late} công trình có đợt quá hạn</div>}
                    <div style={{ opacity: 0.75 }}>Bấm để xem riêng tháng này</div>
                  </div>
                )
                const dim = selectedMonth && selectedMonth !== m.month
                return (
                  <Tooltip key={m.month} title={tip}>
                    <div
                      className={`cov-bars-col mo-bars-col${dim ? ' is-dim' : ''}${selectedMonth === m.month ? ' is-selected' : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectMonth?.(selectedMonth === m.month ? null : m.month)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelectMonth?.(selectedMonth === m.month ? null : m.month)
                        }
                      }}
                      aria-label={`Tháng ${m.month}: ${m.total} công trình`}
                    >
                      {m.late > 0 && <span className="mo-late-dot" />}
                      <div className="cov-bars-stack" style={{ height: `${((m.total || 0) / max) * 100}%` }}>
                        {ROUND_SEGMENTS.map((s) => {
                          const v = Number(m[s.key]) || 0
                          if (!v) return null
                          return (
                            <div
                              key={s.key}
                              className="cov-bars-seg"
                              style={{ flexGrow: v, background: toneColor(s.tone) }}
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

export default RoundsChart
