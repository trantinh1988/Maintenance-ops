import { Card, Empty } from 'antd'
import { RightOutlined } from '@ant-design/icons'

/**
 * Danh sách xếp hạng có thanh tỷ lệ (top công trình, hệ thống lặp lại sự cố, …).
 * items: [{ key, label, sub?, value, display? }]
 */
const RankCard = ({ title, icon, extra, items = [], emptyText, loading, color, onSelect, footer }) => {
  const max = Math.max(1, ...items.map((i) => Number(i.value) || 0))
  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !items.length}
      title={<span className="cov-card-title">{icon} {title}</span>}
      extra={extra}
    >
      {items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
      ) : (
        <ol className="irov-rank">
          {items.map((item, index) => (
            <li key={item.key}>
              <button
                type="button"
                className="irov-rank-row"
                onClick={onSelect ? () => onSelect(item) : undefined}
                disabled={!onSelect}
              >
                <span className="irov-rank-no">{index + 1}</span>
                <span className="irov-rank-body">
                  <span className="irov-rank-label">{item.label}</span>
                  {item.sub && <span className="irov-rank-sub">{item.sub}</span>}
                  <span className="irov-rank-track">
                    <span
                      className="irov-rank-fill"
                      style={{ width: `${Math.round(((Number(item.value) || 0) / max) * 100)}%`, background: color }}
                    />
                  </span>
                </span>
                <span className="irov-rank-value">{item.display ?? item.value}</span>
                {onSelect && <RightOutlined className="irov-row-go" />}
              </button>
            </li>
          ))}
        </ol>
      )}
      {footer}
    </Card>
  )
}

export default RankCard
