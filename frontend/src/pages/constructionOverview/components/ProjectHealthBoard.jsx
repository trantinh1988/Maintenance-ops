import { useMemo, useState } from 'react'
import { Card, Empty, Tooltip } from 'antd'
import { HeartOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import {
  HEALTH_META,
  HEALTH_ORDER,
  daysLeftTone,
  formatDaysLeft,
  toneColor,
} from '../overviewModel'

/** Thanh tiến độ: phần tô = thực tế, vạch đứng = kế hoạch hôm nay */
const ProgressVsPlan = ({ actual, planned, tone }) => (
  <Tooltip title={`Thực tế ${actual}% · Kế hoạch ${planned}%`}>
    <div className="cov-progress" aria-label={`Thực tế ${actual}%, kế hoạch ${planned}%`}>
      <div className="cov-progress-track">
        <div
          className="cov-progress-fill"
          style={{ width: `${Math.min(actual, 100)}%`, background: toneColor(tone) }}
        />
        {planned > 0 && (
          <div className="cov-progress-plan" style={{ left: `${Math.min(planned, 100)}%` }} />
        )}
      </div>
      <span className="cov-progress-value">{actual}%</span>
    </div>
  </Tooltip>
)

const Variance = ({ value, status }) => {
  if (status === 'planning') return <span className="cov-muted">—</span>
  const tone = value <= -10 ? 'danger' : value < -5 ? 'warning' : value >= 0 ? 'success' : 'neutral'
  return (
    <span className="cov-variance" style={{ color: toneColor(tone) }}>
      {value > 0 ? `+${value}` : value}%
    </span>
  )
}

/**
 * Sức khỏe danh mục dự án đang chạy: mỗi dòng một dự án, xếp theo mức cần xem trước.
 * Chip phía trên lọc nhanh theo tình trạng (lọc tại chỗ, không gọi lại API).
 */
const ProjectHealthBoard = ({ rows = [], counts = {}, total = 0, loading, onOpenProject, onOpenList }) => {
  const [filter, setFilter] = useState(null)
  const chips = HEALTH_ORDER.filter((key) => counts[key])
  const visible = useMemo(
    () => (filter ? rows.filter((r) => r.health === filter) : rows),
    [rows, filter],
  )

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !rows.length}
      title={
        <span className="cov-card-title">
          <HeartOutlined /> Sức khỏe dự án đang chạy
          <span className="cov-card-count">{total}</span>
        </span>
      }
      extra={
        <a onClick={onOpenList} role="button">
          Danh sách dự án
        </a>
      }
    >
      {chips.length > 0 && (
        <div className="cov-chips" role="group" aria-label="Lọc theo tình trạng">
          <button
            type="button"
            className={`cov-chip${filter == null ? ' is-active' : ''}`}
            onClick={() => setFilter(null)}
          >
            Tất cả <strong>{total}</strong>
          </button>
          {chips.map((key) => {
            const meta = HEALTH_META[key]
            return (
              <Tooltip key={key} title={meta.hint}>
                <button
                  type="button"
                  className={`cov-chip${filter === key ? ' is-active' : ''}`}
                  style={{ '--chip-tone': toneColor(meta.tone) }}
                  onClick={() => setFilter(filter === key ? null : key)}
                >
                  <span className="cov-dot" />
                  {meta.label} <strong>{counts[key]}</strong>
                </button>
              </Tooltip>
            )
          })}
        </div>
      )}

      {visible.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dự án đang chạy trong kỳ" />
      ) : (
        <div className="cov-health" role="table" aria-label="Sức khỏe dự án">
          <div className="cov-health-row is-head" role="row">
            <span role="columnheader">Dự án</span>
            <span role="columnheader">Thực tế / kế hoạch</span>
            <span role="columnheader" className="is-num">Lệch</span>
            <span role="columnheader">Hạn kết thúc</span>
            <span role="columnheader" className="is-num">CV quá hạn</span>
            <span role="columnheader">Tình trạng</span>
          </div>
          {visible.map((row) => {
            const meta = HEALTH_META[row.health] || HEALTH_META.on_track
            return (
              <div
                key={row.id}
                className="cov-health-row"
                role="row"
                tabIndex={0}
                onClick={() => onOpenProject(row)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onOpenProject(row)
                }}
              >
                <span className="cov-health-name" role="cell">
                  <strong>{row.code}</strong>
                  <span>{row.name}</span>
                  {row.manager_name && <em>Phụ trách: {row.manager_name}</em>}
                </span>
                <span role="cell">
                  <ProgressVsPlan actual={row.overall_progress} planned={row.planned_progress} tone={meta.tone} />
                </span>
                <span role="cell" className="is-num">
                  <Variance value={row.variance} status={row.status} />
                </span>
                <span role="cell" style={{ color: toneColor(daysLeftTone(row.days_left)) }}>
                  {row.planned_end_date ? formatDaysLeft(row.days_left) : <span className="cov-muted">Chưa có</span>}
                </span>
                <span role="cell" className="is-num">
                  {row.tasks_overdue > 0 ? (
                    <span style={{ color: toneColor('danger'), fontWeight: 600 }}>{row.tasks_overdue}</span>
                  ) : (
                    <span className="cov-muted">0</span>
                  )}
                  <span className="cov-muted"> / {row.tasks_total}</span>
                </span>
                <span role="cell">
                  <Tooltip title={meta.hint}>
                    <StatusTag tone={meta.tone}>{meta.label}</StatusTag>
                  </Tooltip>
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

export default ProjectHealthBoard
