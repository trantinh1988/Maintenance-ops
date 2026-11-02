import { Card, Empty } from 'antd'
import { BarChartOutlined } from '@ant-design/icons'
import { toneColor } from '../../constructionOverview/overviewModel'

const SERIES = [
  { key: 'on_site', label: 'Ngoài công trình', tone: 'info' },
  { key: 'at_office', label: 'Văn phòng', tone: 'neutral' },
  { key: 'on_leave', label: 'Nghỉ phép', tone: 'warning' },
]

/**
 * Phân bổ Kỹ thuật từng ngày trong tháng — cột chồng (ngoài CT / văn phòng / nghỉ).
 * Chủ nhật, ngày lễ để nhạt (không có ô công, không tính vào trung bình).
 * Bấm một cột để xem danh sách của ngày đó.
 */
const MonthTrendChart = ({ series = [], total = 0, focusDate, loading, onSelectDay }) => {
  const max = Math.max(1, total, ...series.map((d) => SERIES.reduce((n, s) => n + (d.ky_thuat?.[s.key] || 0), 0)))
  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !series.length}
      title={<span className="cov-card-title"><BarChartOutlined /> Kỹ thuật theo ngày</span>}
      extra={(
        <span className="hro-legend">
          {SERIES.map((s) => (
            <span key={s.key}><i className="cov-dot" style={{ background: toneColor(s.tone) }} />{s.label}</span>
          ))}
        </span>
      )}
    >
      {series.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có dữ liệu tháng" />
      ) : (
        <div className="hro-trend" role="img" aria-label="Phân bổ Kỹ thuật theo ngày trong tháng">
          {series.map((d) => {
            const kt = d.ky_thuat || {}
            const off = !d.is_working_day
            const title = off
              ? `${d.day}: ${d.holiday_name || 'Chủ nhật'}`
              : `${d.day}: ngoài CT ${kt.on_site || 0} · văn phòng ${kt.at_office || 0} · nghỉ ${kt.on_leave || 0}`
            return (
              <button
                key={d.date}
                type="button"
                className={`hro-trend-col${off ? ' is-off' : ''}${d.date === focusDate ? ' is-active' : ''}`}
                title={title}
                onClick={() => onSelectDay?.(d.date)}
              >
                <span className="hro-trend-stack">
                  {SERIES.map((s) => (
                    <span
                      key={s.key}
                      style={{
                        height: `${((kt[s.key] || 0) / max) * 100}%`,
                        background: toneColor(s.tone),
                      }}
                    />
                  ))}
                </span>
                <span className="hro-trend-label">{d.day}</span>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}

export default MonthTrendChart
