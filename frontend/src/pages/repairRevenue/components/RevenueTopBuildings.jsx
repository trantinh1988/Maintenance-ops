import { Card, Empty, Typography } from 'antd'
import { formatVndCompact } from '../utils'

const { Text } = Typography
const COLORS = ['#0958d9', '#389e0d', '#d48806', '#d4380d', '#531dab']

/**
 * Top công trình theo doanh thu — data từ revenue-summary.by_building (đã có sẵn).
 */
export default function RevenueTopBuildings({ items = [], onSelect, loading = false }) {
  const max = Math.max(1, ...items.map((i) => Number(i.total_cost) || 0))

  return (
    <Card
      size="small"
      className="revenue-top-card"
      title="Top công trình theo doanh thu"
      loading={loading}
      styles={{ body: { padding: items.length ? '10px 14px 12px' : '24px' } }}
    >
      {!items.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có phân bổ theo công trình" />
      ) : (
        <div className="revenue-top-list">
          {items.map((row, index) => {
            const value = Number(row.total_cost) || 0
            const pct = Math.round((value / max) * 100)
            const color = COLORS[index] || '#0958d9'
            return (
              <button
                key={row.building_name || index}
                type="button"
                className="revenue-top-row"
                onClick={() => onSelect?.(row.building_name)}
                title={`Lọc theo ${row.building_name}`}
              >
                <span className="revenue-top-rank" style={{ background: color }}>
                  {index + 1}
                </span>
                <span className="revenue-top-name">{row.building_name}</span>
                <span className="revenue-top-track">
                  <span className="revenue-top-fill" style={{ width: `${pct}%`, background: color }} />
                </span>
                <span className="revenue-top-value">
                  <Text strong style={{ color }}>
                    {formatVndCompact(value)}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 11, marginLeft: 4 }}>
                    ({row.count || 0})
                  </Text>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}
