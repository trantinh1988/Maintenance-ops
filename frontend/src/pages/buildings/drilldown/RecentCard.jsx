import { Button, Card, Empty } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import { toneColor } from './drilldownModel'

/**
 * Thẻ "gần đây" có liên kết về trang gốc. items: [{ key, title, sub, side, sideTone, onClick }]
 */
const RecentCard = ({ title, icon, items = [], empty, onViewAll, viewAllLabel = 'Xem tất cả', extra, loading }) => (
  <Card
    size="small"
    className="cov-card dd-card"
    loading={loading && !items.length}
    title={
      <span className="cov-card-title">
        {icon} {title}
      </span>
    }
    extra={
      <>
        {extra}
        {onViewAll && (
          <Button type="link" size="small" onClick={onViewAll}>
            {viewAllLabel} <RightOutlined />
          </Button>
        )}
      </>
    }
  >
    {items.length === 0 ? (
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} />
    ) : (
      <div className="mo-rows is-compact" role="list">
        {items.map((it) => (
          <button key={it.key} type="button" role="listitem" className="mo-row" onClick={it.onClick} disabled={!it.onClick}>
            <span className="mo-row-main">
              <strong>{it.title}</strong>
              {it.sub && <span className="mo-row-sub">{it.sub}</span>}
            </span>
            <span className="mo-row-side">
              <span style={it.sideTone ? { color: toneColor(it.sideTone) } : undefined}>{it.side}</span>
              {it.sideSub && <span className="mo-row-sub">{it.sideSub}</span>}
            </span>
          </button>
        ))}
      </div>
    )}
  </Card>
)

export default RecentCard
