import { useState } from 'react'
import { Button, Card, Empty } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import { toneColor } from '../overviewModel'

/**
 * Thẻ danh sách theo dõi có nhiều nhóm (chip). views: [{ key, label, tone, rows, count, empty,
 * renderSide(row) → { text, sub, tone }, onOpenList? }]
 */
const FollowUpCard = ({ title, icon, views, loading, onOpenRow }) => {
  const [active, setActive] = useState(views[0]?.key)
  const view = views.find((v) => v.key === active) || views[0]
  const rows = view?.rows || []

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !views.some((v) => v.rows)}
      title={
        <span className="cov-card-title">
          {icon} {title}
        </span>
      }
      extra={
        view?.onOpenList ? (
          <Button type="link" size="small" onClick={view.onOpenList}>
            Mở danh sách <RightOutlined />
          </Button>
        ) : null
      }
    >
      {views.length > 1 && (
        <div className="cov-chips" role="tablist">
          {views.map((v) => (
            <button
              key={v.key}
              type="button"
              role="tab"
              aria-selected={active === v.key}
              className={`cov-chip${active === v.key ? ' is-active' : ''}`}
              onClick={() => setActive(v.key)}
            >
              <span className="cov-dot" style={{ background: toneColor(v.tone) }} />
              {v.label}
              <strong>{v.count ?? v.rows?.length ?? 0}</strong>
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={view?.empty || 'Không có mục nào'} />
      ) : (
        <div className="mo-rows is-compact" role="list">
          {rows.map((row) => {
            const side = view.renderSide(row)
            return (
              <button
                key={`${row.building_id}-${row.plan_item_id || ''}`}
                type="button"
                role="listitem"
                className="mo-row"
                onClick={() => onOpenRow(row, view.key)}
              >
                <span className="mo-row-main">
                  <strong>{row.building_name}</strong>
                  <span className="mo-row-sub">
                    {[row.zone_name, (row.systems || []).join(', ')].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="mo-row-side">
                  <span style={{ color: toneColor(side.tone) }}>{side.text}</span>
                  {side.sub && <span className="mo-row-sub">{side.sub}</span>}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}

export default FollowUpCard
