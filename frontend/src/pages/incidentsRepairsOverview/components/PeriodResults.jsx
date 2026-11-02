import { Card, Progress, Tooltip } from 'antd'
import { AlertOutlined, CalendarOutlined, ToolOutlined, TrophyOutlined } from '@ant-design/icons'
import { formatHours, toneColor } from '../overviewModel'

const rateTone = (rate) => (rate == null ? 'neutral' : rate >= 85 ? 'success' : rate >= 60 ? 'warning' : 'danger')

const Metric = ({ label, value, hint, onClick }) => (
  <button type="button" className="irov-metric" onClick={onClick} disabled={!onClick}>
    <span className="irov-metric-value">{value ?? '—'}</span>
    <span className="irov-metric-label">{label}</span>
    {hint && <span className="irov-metric-hint">{hint}</span>}
  </button>
)

const Rate = ({ label, rate, tip }) => (
  <Tooltip title={tip}>
    <div className="irov-rate">
      <span className="irov-rate-label">{label}</span>
      <Progress
        percent={rate ?? 0}
        size="small"
        showInfo={false}
        strokeColor={toneColor(rateTone(rate))}
        style={{ flex: 1, margin: 0 }}
      />
      <strong style={{ color: toneColor(rateTone(rate)) }}>{rate == null ? '—' : `${rate}%`}</strong>
    </div>
  </Tooltip>
)

/**
 * Kết quả trong kỳ đang xem: nhận bao nhiêu, xong bao nhiêu, nhanh hay chậm, đúng hạn bao nhiêu.
 * Số bấm được mở danh sách nguồn theo kỳ.
 */
const PeriodResults = ({ period, incidents, repairs, maintenance, loading, onOpen }) => (
  <Card
    size="small"
    className="cov-card"
    loading={loading && !incidents && !repairs && !maintenance}
    title={<span className="cov-card-title"><TrophyOutlined /> Kết quả {period}</span>}
  >
    <div className="irov-results">
      {incidents && (
        <section>
          <h4><AlertOutlined /> Sự cố</h4>
          <div className="irov-metrics">
            <Metric label="Phát sinh" value={incidents.received} onClick={() => onOpen('incidents')} />
            <Metric label="Đã xử lý" value={incidents.resolved} onClick={() => onOpen('incidents', 'resolved')} />
            <Metric label="Xử lý (trung vị)" value={formatHours(incidents.median_hours)} />
          </div>
          <Rate
            label="Đúng hạn"
            rate={incidents.on_time_rate}
            tip="Xong trước giờ kết thúc đã hẹn, hoặc trong thời hạn theo mức độ (Khẩn cấp 4 giờ · Cao 8 giờ · Trung bình 24 giờ · Thấp 72 giờ)"
          />
        </section>
      )}
      {repairs && (
        <section>
          <h4><ToolOutlined /> Sửa chữa</h4>
          <div className="irov-metrics">
            <Metric label="Tiếp nhận" value={repairs.received} onClick={() => onOpen('repairs')} />
            <Metric label="Hoàn thành" value={repairs.done} />
            <Metric label="Thời gian TB" value={repairs.avg_days == null ? '—' : `${String(repairs.avg_days).replace('.', ',')} ngày`} />
          </div>
          <Rate
            label="Đúng hẹn"
            rate={repairs.on_time_rate}
            tip="Phiếu xong trong kỳ có ngày dự kiến kết thúc: tỷ lệ xong trước hoặc đúng ngày hẹn"
          />
        </section>
      )}
      {maintenance && (
        <section>
          <h4><CalendarOutlined /> Bảo trì (Điều phối)</h4>
          <div className="irov-metrics">
            <Metric label="CT bắt đầu" value={maintenance.started_buildings} onClick={() => onOpen('maintenance')} />
            <Metric label="CT bảo trì xong" value={maintenance.completed_buildings} onClick={() => onOpen('maintenance', 'completed')} />
            <Metric
              label="CT đang làm"
              value={maintenance.rounds?.in_progress_buildings}
              hint={maintenance.tasks ? `${maintenance.tasks.active} việc` : null}
              onClick={() => onOpen('maintenance', 'in_progress')}
            />
          </div>
        </section>
      )}
    </div>
  </Card>
)

export default PeriodResults
