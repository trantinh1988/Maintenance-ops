import { Card, Spin } from 'antd'

const OverviewStatCard = ({ title, value, icon: Icon, color, onClick, loading, compact }) => (
  <Card
    className={`card-hover construction-overview-stat-card${compact ? ' is-compact' : ''}`}
    hoverable={!!onClick}
    onClick={onClick}
    style={{
      background: `linear-gradient(135deg, ${color}14 0%, #fff 100%)`,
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
        <div
          style={{
            fontSize: compact ? 10 : 11,
            color: '#666',
            marginBottom: 2,
            fontWeight: 500,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
          title={title}
        >
          {title}
        </div>
        {loading ? (
          <Spin size="small" />
        ) : (
          <div
            style={{
              fontSize: compact ? 16 : 18,
              fontWeight: 700,
              color,
              lineHeight: 1.15,
            }}
          >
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
            background: `${color}18`,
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
