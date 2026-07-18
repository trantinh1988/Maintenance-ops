import { Card, Col, Row } from 'antd'
import {
  DollarOutlined,
  FileTextOutlined,
  RiseOutlined,
} from '@ant-design/icons'
import { formatVnd, formatVndCompact } from '../utils'

const CARDS = [
  {
    key: 'count',
    title: 'Số phiếu doanh thu',
    icon: FileTextOutlined,
    color: '#0958d9',
    getValue: (s) => s.count ?? 0,
    format: (v) => String(v),
  },
  {
    key: 'total',
    title: 'Tổng doanh thu',
    icon: DollarOutlined,
    color: '#389e0d',
    getValue: (s) => s.totalCost ?? 0,
    format: (v) => formatVnd(v),
    compact: (v) => formatVndCompact(v),
  },
  {
    key: 'avg',
    title: 'Trung bình / phiếu',
    icon: RiseOutlined,
    color: '#d48806',
    getValue: (s) => (s.count > 0 ? (s.totalCost || 0) / s.count : 0),
    format: (v) => formatVnd(v),
    compact: (v) => formatVndCompact(v),
  },
]

export default function RevenueKpiCards({ count = 0, totalCost = 0, loading = false }) {
  const summary = { count, totalCost }

  return (
    <Row gutter={[12, 12]} className="revenue-kpi-row">
      {CARDS.map((card) => {
        const Icon = card.icon
        const raw = card.getValue(summary)
        return (
          <Col key={card.key} xs={24} sm={8}>
            <Card
              size="small"
              loading={loading}
              className="revenue-kpi-card"
              style={{
                borderTop: `3px solid ${card.color}`,
                background: `linear-gradient(135deg, ${card.color}12 0%, #fff 55%)`,
              }}
              styles={{ body: { padding: '12px 14px' } }}
            >
              <div className="revenue-kpi-inner">
                <div>
                  <div className="revenue-kpi-label">{card.title}</div>
                  <div className="revenue-kpi-value" style={{ color: card.color }} title={card.format(raw)}>
                    {card.compact ? card.compact(raw) : card.format(raw)}
                  </div>
                  {card.compact ? (
                    <div className="revenue-kpi-hint">{card.format(raw)}</div>
                  ) : null}
                </div>
                <div className="revenue-kpi-icon" style={{ background: `${card.color}18`, color: card.color }}>
                  <Icon />
                </div>
              </div>
            </Card>
          </Col>
        )
      })}
    </Row>
  )
}
