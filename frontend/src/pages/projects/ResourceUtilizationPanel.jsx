import { useEffect, useState } from 'react'
import { Spin, Tooltip } from 'antd'
import dayjs from 'dayjs'
import { fetchProjectResourceUtilization } from './api/projectApi'
import './resourceUtilization.css'

const utilClass = (pct) => {
  if (pct >= 100) return 'util-over'
  if (pct >= 75) return 'util-high'
  if (pct >= 40) return 'util-mid'
  if (pct > 0) return 'util-low'
  return 'util-none'
}

const ResourceUtilizationPanel = ({ projectId }) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!projectId) return
    setLoading(true)
    fetchProjectResourceUtilization(projectId)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false))
  }, [projectId])

  if (loading) {
    return (
      <div className="resource-util-panel" style={{ textAlign: 'center', padding: 24 }}>
        <Spin />
      </div>
    )
  }

  if (!data?.users?.length) {
    return (
      <div className="resource-util-panel">
        <div className="project-overview-section-title">Phân bổ nguồn lực (heatmap)</div>
        <p style={{ color: '#666' }}>Chưa có công việc được phân công với lịch hợp lệ.</p>
      </div>
    )
  }

  const weeks = data.weeks || []

  return (
    <div className="resource-util-panel">
      <div className="project-overview-section-title">
        Phân bổ nguồn lực (heatmap)
        <span className="resource-util-meta">
          {' '}
          — capacity {data.weekly_capacity_hours}h/tuần
        </span>
      </div>
      <div className="resource-util-scroll">
        <table className="resource-util-table">
          <thead>
            <tr>
              <th className="resource-util-name-col">Thành viên</th>
              {weeks.map((w) => (
                <th key={w} className="resource-util-week-col">
                  {dayjs(w).format('DD/MM')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.users.map((user) => (
              <tr key={user.user_id}>
                <th className="resource-util-name-col">{user.name}</th>
                {user.cells.map((cell) => (
                  <td key={cell.week_start}>
                    <Tooltip
                      title={`${cell.allocated_hours}h (${cell.utilization_percent}%) — ${cell.task_count} CV`}
                    >
                      <div
                        className={`resource-util-cell ${utilClass(cell.utilization_percent)}`}
                        aria-label={`${user.name} tuần ${cell.week_start}: ${cell.utilization_percent}%`}
                      >
                        {cell.utilization_percent > 0 ? `${Math.round(cell.utilization_percent)}%` : ''}
                      </div>
                    </Tooltip>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="resource-util-legend">
        <span className="resource-util-cell util-low"> &lt;40%</span>
        <span className="resource-util-cell util-mid"> 40–74%</span>
        <span className="resource-util-cell util-high"> 75–99%</span>
        <span className="resource-util-cell util-over"> ≥100%</span>
      </div>
    </div>
  )
}

export default ResourceUtilizationPanel
