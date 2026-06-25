import { Row, Col, Statistic, Tag } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, MinusOutlined } from '@ant-design/icons'

const statusColor = (status) => {
  if (status === 'behind') return '#cf1322'
  if (status === 'ahead') return '#389e0d'
  return '#1677ff'
}

const statusLabel = (status) => {
  if (status === 'behind') return 'Chậm tiến độ'
  if (status === 'ahead') return 'Vượt kế hoạch'
  return 'Đúng tiến độ'
}

const DashboardScheduleKpi = ({ stats, loading = false }) => {
  if (!stats) return null

  const variance = stats.variance_percent ?? 0
  const spi = stats.spi
  const scheduleStatus = stats.schedule_status || 'on_track'

  return (
    <div className="project-schedule-kpi">
      <Row gutter={[16, 12]}>
        <Col xs={12} sm={6}>
          <Statistic
            loading={loading}
            title="Kế hoạch (Planned)"
            value={stats.planned_progress ?? 0}
            suffix="%"
            valueStyle={{ color: '#8c8c8c' }}
          />
        </Col>
        <Col xs={12} sm={6}>
          <Statistic
            loading={loading}
            title="Thực tế (Actual)"
            value={stats.overall_progress ?? 0}
            suffix="%"
          />
        </Col>
        <Col xs={12} sm={6}>
          <Statistic
            loading={loading}
            title="Lệch (Variance)"
            value={variance > 0 ? `+${variance}` : variance}
            suffix="%"
            valueStyle={{ color: variance < 0 ? '#cf1322' : variance > 0 ? '#389e0d' : undefined }}
            prefix={
              variance < 0 ? (
                <ArrowDownOutlined />
              ) : variance > 0 ? (
                <ArrowUpOutlined />
              ) : (
                <MinusOutlined />
              )
            }
          />
        </Col>
        <Col xs={12} sm={6}>
          <Statistic
            loading={loading}
            title="SPI"
            value={spi != null ? spi : '—'}
            valueStyle={{ color: spi != null && spi < 1 ? '#cf1322' : '#389e0d' }}
          />
        </Col>
      </Row>
      <div style={{ marginTop: 8 }}>
        <Tag color={statusColor(scheduleStatus)}>{statusLabel(scheduleStatus)}</Tag>
      </div>
    </div>
  )
}

export default DashboardScheduleKpi
