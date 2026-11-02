import { Card, Empty } from 'antd'
import { CHART_SERIES } from '../../../theme'
import { formatVndCompact } from '../utils'

/**
 * Top công trình theo doanh thu (revenue-summary.by_building) — bấm để lọc, bấm lại để bỏ lọc.
 */
export default function RevenueTopBuildings({ items = [], onSelect, activeName = null, loading = false }) {
  const max = Math.max(1, ...items.map((i) => Number(i.total_cost) || 0))

  return (
    <Card size="small" className="revenue-side-card" title="Top công trình" loading={loading && !items.length}>
      {!items.length ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có doanh thu theo công trình" />
      ) : (
        <div className="revenue-top-list">
          {items.map((row, index) => {
            const value = Number(row.total_cost) || 0
            const active = activeName && activeName === row.building_name
            return (
              <button
                key={row.building_name || index}
                type="button"
                className={`revenue-top-row${active ? ' is-active' : ''}`}
                onClick={() => onSelect?.(row.building_name)}
                title={active ? 'Bỏ lọc công trình' : `Lọc theo ${row.building_name}`}
              >
                <span className="revenue-top-rank">{index + 1}</span>
                <span className="revenue-top-name">{row.building_name}</span>
                <span className="revenue-top-track">
                  <span
                    className="revenue-top-fill"
                    style={{ width: `${Math.round((value / max) * 100)}%`, background: CHART_SERIES.repair }}
                  />
                </span>
                <span className="revenue-top-value">
                  <strong>{formatVndCompact(value)}</strong>
                  <span className="revenue-muted"> ({row.count || 0})</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </Card>
  )
}
