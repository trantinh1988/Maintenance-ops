import { Card, Col, Row, Spin } from 'antd'
import {
  HomeOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
  CloseCircleOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons'
import { KPI_FILTER_KEYS } from './constants'

const StatCard = ({ title, value, icon: Icon, color, loading, onClick, active }) => (
  <Card
    className="card-hover fade-in"
    hoverable={!!onClick}
    onClick={onClick}
    style={{
      background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
      borderTop: `4px solid ${color}`,
      borderRadius: 16,
      boxShadow: active
        ? `0 0 0 2px ${color}, 0 4px 12px rgba(0,0,0,0.12)`
        : '0 4px 12px rgba(0,0,0,0.08)',
      height: '100%',
      cursor: onClick ? 'pointer' : undefined,
    }}
    bodyStyle={{ padding: '14px 16px' }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 8, fontWeight: 500, whiteSpace: 'nowrap' }}>
          {title}
        </div>
        {loading ? (
          <Spin size="small" />
        ) : (
          <div style={{ fontSize: 24, fontWeight: 700, color, lineHeight: 1.2 }}>{value}</div>
        )}
      </div>
      {Icon && (
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: `${color}20`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon style={{ fontSize: 18, color }} />
        </div>
      )}
    </div>
  </Card>
)

const WarrantyStatCards = ({ counts, loading, kpiFilter, onKpiClick }) => (
  <Row
    gutter={[12, 12]}
    style={{ marginBottom: 16, flexWrap: 'nowrap', overflowX: 'auto' }}
    className="stats-row warranty-kpi-row"
  >
    <Col flex="1 0 140px" style={{ minWidth: 140 }}>
      <StatCard
        title="Tổng Công Trình"
        value={counts.total}
        icon={HomeOutlined}
        color="#1677ff"
        loading={loading}
        active={kpiFilter === KPI_FILTER_KEYS.ALL}
        onClick={() => onKpiClick(KPI_FILTER_KEYS.ALL)}
      />
    </Col>
    <Col flex="1 0 140px" style={{ minWidth: 140 }}>
      <StatCard
        title="Còn Bảo Hành"
        value={counts.inWarranty}
        icon={SafetyCertificateOutlined}
        color="#52c41a"
        loading={loading}
        active={kpiFilter === KPI_FILTER_KEYS.IN_WARRANTY}
        onClick={() => onKpiClick(KPI_FILTER_KEYS.IN_WARRANTY)}
      />
    </Col>
    <Col flex="1 0 140px" style={{ minWidth: 140 }}>
      <StatCard
        title="Sắp Hết (≤30 ngày)"
        value={counts.expiringSoon}
        icon={WarningOutlined}
        color="#fa8c16"
        loading={loading}
        active={kpiFilter === KPI_FILTER_KEYS.EXPIRING_SOON}
        onClick={() => onKpiClick(KPI_FILTER_KEYS.EXPIRING_SOON)}
      />
    </Col>
    <Col flex="1 0 140px" style={{ minWidth: 140 }}>
      <StatCard
        title="Hết Bảo Hành"
        value={counts.expired}
        icon={CloseCircleOutlined}
        color="#ff4d4f"
        loading={loading}
        active={kpiFilter === KPI_FILTER_KEYS.EXPIRED}
        onClick={() => onKpiClick(KPI_FILTER_KEYS.EXPIRED)}
      />
    </Col>
    <Col flex="1 0 140px" style={{ minWidth: 140 }}>
      <StatCard
        title="Chưa Hiệu Lực"
        value={counts.notStarted}
        icon={ClockCircleOutlined}
        color="#8c8c8c"
        loading={loading}
        active={kpiFilter === KPI_FILTER_KEYS.NOT_STARTED}
        onClick={() => onKpiClick(KPI_FILTER_KEYS.NOT_STARTED)}
      />
    </Col>
  </Row>
)

export default WarrantyStatCards
