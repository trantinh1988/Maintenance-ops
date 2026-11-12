import { Card, Spin } from 'antd'

const OverviewStatCard = ({ title, value, icon: Icon, color, onClick, loading, compact }) => (
  <Card
    className={`card-hover construction-overview-stat-card${compact ? ' is-compact' : ''}`}
    hoverable={!!onClick}
    onClick={onClick}
    style={{
      background: `linear-gradient(135deg, color-mix(in srgb, ${color} 8%, transparent) 0%, var(--app-surface) 100%)`,
      borderTop: `2px solid ${color}`,
      borderRadius: 8,
      height: '100%',
      cursor: onClick ? 'pointer' : undefined,
    }}
    styles={{ body: { padding: compact ? '6px 6px' : '8px 10px' } }}
  >
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: compact ? 4 : 6,
        minWidth: 0,
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="construction-overview-stat-title" title={title}>
          {title}
        </div>
        {loading ? (
          <Spin size="small" />
        ) : (
          <div className="construction-overview-stat-value" style={{ color }}>
            {value ?? 0}
          </div>
        )}
      </div>
      {Icon && !compact && (
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            background: `color-mix(in srgb, ${color} 9%, transparent)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color,
            flexShrink: 0,
            fontSize: 12,
          }}
        >
          <Icon />
        </div>
      )}
    </div>
  </Card>
)

export default OverviewStatCard
