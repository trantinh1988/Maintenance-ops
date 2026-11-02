import { Tooltip } from 'antd'
import { toneColor } from '../overviewModel'

/**
 * Phân bố trạng thái dạng một thanh 100% + chú thích bấm được (mở danh sách lọc theo trạng thái).
 * segments: [{ key, label, tone }], counts: { [key]: n }
 */
const StatusDistribution = ({ title, segments, counts = {}, onSelect }) => {
  const rows = segments.map((s) => ({ ...s, value: Number(counts[s.key]) || 0 }))
  const total = rows.reduce((sum, r) => sum + r.value, 0)

  return (
    <div className="cov-dist">
      <div className="cov-dist-head">
        <span>{title}</span>
        <strong>{total}</strong>
      </div>
      <div className="cov-dist-bar" role="img" aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}`}>
        {total === 0 ? (
          <div className="cov-dist-empty" />
        ) : (
          rows
            .filter((r) => r.value > 0)
            .map((r) => (
              <Tooltip key={r.key} title={`${r.label}: ${r.value} (${Math.round((r.value / total) * 100)}%)`}>
                <div
                  className="cov-dist-seg"
                  style={{ flexGrow: r.value, background: toneColor(r.tone) }}
                  onClick={() => onSelect?.(r.key)}
                />
              </Tooltip>
            ))
        )}
      </div>
      <div className="cov-dist-legend">
        {rows.map((r) => (
          <button key={r.key} type="button" onClick={() => onSelect?.(r.key)} disabled={!r.value}>
            <i style={{ background: toneColor(r.tone) }} />
            {r.label}
            <strong>{r.value}</strong>
          </button>
        ))}
      </div>
    </div>
  )
}

export default StatusDistribution
