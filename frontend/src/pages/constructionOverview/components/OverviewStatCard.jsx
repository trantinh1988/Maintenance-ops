import { Card, Spin } from 'antd'

const OverviewStatCard = ({ title, value, icon: Icon, color, onClick, loading }) => (
  <Card
    className="card-hover construction-overview-stat-card"
    hoverable={!!onClick}
    onClick={onClick}
    style={{
      background: `linear-gradient(135deg, ${color}14 0%, #fff 100%)`,
      borderTop: `3px solid ${color}`,
      borderRadius: 12,
      height: '100%',
      cursor: onClick ? 'pointer' : undefined,
    }}
    styles={{ body: { padding: '12px 14px' } }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12, color: '#666', marginBottom: 6, fontWeight: 500 }}>{title}</div>
        {loading ? (
          <Spin size="small" />
        ) : (
          <div style={{ fontSize: 22, fontWeight: 700, color, lineHeight: 1.2 }}>{value ?? 0}</div>
        )}
      </div>
      {Icon && (
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: 8,
            background: `${color}18`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color,
            flexShrink: 0,
          }}
        >
          <Icon />
        </div>
      )}
    </div>
  </Card>
)

export default OverviewStatCard
