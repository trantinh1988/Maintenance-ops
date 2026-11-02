import { Tooltip } from 'antd'
import { progressTone, toneColor } from './projectListModel'
import './projectProgress.css'

/** Thanh tiến độ: phần tô = đã xong, vạch đứng = kế hoạch tới hôm nay. */
const ProjectProgress = ({ project, compact = false }) => {
  const actual = project.overall_progress ?? 0
  const planned = project.planned_progress ?? 0
  const color = toneColor(progressTone(project))
  const showPlan = planned > 0 && project.status !== 'planning'
  return (
    <Tooltip title={showPlan ? `Đã xong ${actual}% · Kế hoạch ${planned}%` : `Đã xong ${actual}%`}>
      <div className={`pl-progress${compact ? ' is-compact' : ''}`}>
        <div className="pl-progress-track">
          <div className="pl-progress-fill" style={{ width: `${Math.min(actual, 100)}%`, background: color }} />
          {showPlan && <div className="pl-progress-plan" style={{ left: `${Math.min(planned, 100)}%` }} />}
        </div>
        <span className="pl-progress-value" style={{ color }}>{actual}%</span>
      </div>
    </Tooltip>
  )
}

export default ProjectProgress
