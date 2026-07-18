import { Card, Col, Row } from 'antd'
import { WarningOutlined } from '@ant-design/icons'

const MaterialsStats = ({ stats, categoryCount }) => {
  const statCards = [
    {
      title: 'Loại',
      value: stats?.category_count ?? categoryCount,
      color: '#0f766e',
      border: '#0f766e',
      bg: 'linear-gradient(135deg, #0f766e18 0%, #fff 100%)',
    },
    {
      title: 'Trong kho',
      value: stats?.in_stock ?? 0,
      color: '#15803d',
      border: '#22c55e',
      bg: 'linear-gradient(135deg, #22c55e18 0%, #fff 100%)',
    },
    {
      title: 'Dự án',
      value: stats?.allocated_project ?? 0,
      color: '#1d4ed8',
      border: '#3b82f6',
      bg: 'linear-gradient(135deg, #3b82f618 0%, #fff 100%)',
    },
    {
      title: 'Bảo trì',
      value: stats?.allocated_maintenance ?? 0,
      color: '#0e7490',
      border: '#06b6d4',
      bg: 'linear-gradient(135deg, #06b6d418 0%, #fff 100%)',
    },
    {
      title: 'Sự cố',
      value: stats?.allocated_incident ?? 0,
      color: '#6d28d9',
      border: '#8b5cf6',
      bg: 'linear-gradient(135deg, #8b5cf618 0%, #fff 100%)',
    },
    {
      title: 'Thi công',
      value: stats?.allocated_construction ?? 0,
      color: '#1e40af',
      border: '#6366f1',
      bg: 'linear-gradient(135deg, #6366f118 0%, #fff 100%)',
    },
    {
      title: 'Cá nhân',
      value: stats?.allocated_personal ?? 0,
      color: '#65a30d',
      border: '#84cc16',
      bg: 'linear-gradient(135deg, #84cc1618 0%, #fff 100%)',
    },
    {
      title: 'Sửa chữa',
      value: stats?.under_repair ?? 0,
      color: '#c2410c',
      border: '#f97316',
      bg: 'linear-gradient(135deg, #f9731618 0%, #fff 100%)',
    },
    {
      title: 'Chờ TT',
      value: stats?.pending_replacement ?? 0,
      color: '#be185d',
      border: '#ec4899',
      bg: 'linear-gradient(135deg, #ec489918 0%, #fff 100%)',
    },
    {
      title: 'Quá hạn',
      value: stats?.overdue ?? 0,
      color: '#b91c1c',
      border: '#ef4444',
      bg: 'linear-gradient(135deg, #ef444418 0%, #fff 100%)',
      prefix: <WarningOutlined />,
      overdue: true,
    },
  ]

  return (
    <Row gutter={[10, 10]} className="materials-stats" wrap>
      {statCards.map((card) => (
        <Col key={card.title} flex="1 1 110px" style={{ maxWidth: 180, minWidth: 110 }}>
          <Card
            className={`materials-stat-card card-hover${card.overdue ? ' is-overdue' : ''}`}
            size="small"
            style={{
              borderTop: `4px solid ${card.border}`,
              background: card.bg,
            }}
          >
            <div className="mat-stat-label">{card.title}</div>
            <div className="mat-stat-value" style={{ color: card.color }}>
              {card.prefix}
              {card.value}
            </div>
          </Card>
        </Col>
      ))}
    </Row>
  )
}

export default MaterialsStats
