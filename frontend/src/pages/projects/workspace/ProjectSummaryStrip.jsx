import { Tooltip } from 'antd'
import {
  CalendarOutlined,
  ClockCircleOutlined,
  HistoryOutlined,
  EnvironmentOutlined,
  UserDeleteOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { TONE } from '../../../theme'
import ProjectProgress from '../list/ProjectProgress'
import { formatDaysLeft, formatRelative } from '../projectInsights'
import { SCHEDULE_STATUS_OPTIONS, getOptionLabel } from '../constants'

const Metric = ({ icon, label, value, tone = 'neutral', hint, onClick }) => {
  const color = tone === 'neutral' ? undefined : TONE[tone].color
  const body = (
    <button
      type="button"
      className={`pss-metric${onClick ? ' is-clickable' : ''}`}
      onClick={onClick}
      disabled={!onClick}
    >
      <span className="pss-metric-icon" style={{ color }}>{icon}</span>
      <span className="pss-metric-body">
        <span className="pss-metric-label">{label}</span>
        <span className="pss-metric-value" style={{ color }}>{value}</span>
      </span>
    </button>
  )
  return hint ? <Tooltip title={hint}>{body}</Tooltip> : body
}

/**
 * Dải tóm tắt luôn hiện ở đầu trang dự án (mọi tab):
 * tiến độ thực tế so với kế hoạch, hạn kết thúc, việc quá hạn / sắp đến hạn / chưa có người,
 * số người tại công trình hôm nay, lần cập nhật gần nhất của người làm.
 * Số liệu từ API overview (cùng tab Tổng quan). Bấm số để mở danh sách tương ứng.
 */
const ProjectSummaryStrip = ({ project, stats, insights, overview, onOpenAttention, onOpenStaffing, onOpenOverview }) => {
  if (!project) return null
  const finished = ['accepted', 'closed', 'cancelled'].includes(project.status)
  const daysLeft = stats?.days_remaining
  const schedule = project.status === 'planning' ? 'upcoming' : stats?.schedule_status
  const counts = insights?.counts || {}
  const next = insights?.nextDeadline

  return (
    <div className="pss-strip">
      <div className="pss-progress">
        <div className="pss-progress-head">
          <span>Đã xong / kế hoạch</span>
          {!finished && insights?.planIncomplete && project.status !== 'planning' ? (
            <strong title={insights.planIncomplete.label} style={{ color: TONE.warning.color }}>Kế hoạch chưa đủ</strong>
          ) : !finished && schedule && <strong>{getOptionLabel(SCHEDULE_STATUS_OPTIONS, schedule)}</strong>}
        </div>
        <ProjectProgress
          project={{
            status: project.status,
            overall_progress: stats?.overall_progress ?? project.overall_progress ?? 0,
            planned_progress: stats?.planned_progress ?? project.planned_progress ?? 0,
          }}
        />
      </div>
      <Metric
        icon={<CalendarOutlined />}
        label="Hạn kết thúc"
        value={
          finished
            ? '—'
            : daysLeft == null
              ? 'Chưa có'
              : formatDaysLeft(daysLeft)
        }
        tone={daysLeft != null && daysLeft < 0 ? 'danger' : daysLeft != null && daysLeft <= 7 ? 'warning' : 'neutral'}
        hint={project.planned_end_date ? `Kết thúc dự kiến ${dayjs(project.planned_end_date).format('DD/MM/YYYY')}` : null}
      />
      <Metric
        icon={<WarningOutlined />}
        label="Quá hạn"
        value={counts.overdue ?? 0}
        tone={counts.overdue ? 'danger' : 'neutral'}
        onClick={() => onOpenAttention('overdue')}
      />
      <Metric
        icon={<ClockCircleOutlined />}
        label="Đến hạn 7 ngày"
        value={counts.dueSoon ?? 0}
        tone={counts.dueSoon ? 'warning' : 'neutral'}
        hint={next ? `Gần nhất: ${next.name} — ${formatDaysLeft(next.daysLeft)}` : null}
        onClick={() => onOpenAttention('dueSoon')}
      />
      <Metric
        icon={<UserDeleteOutlined />}
        label="Chưa có người"
        value={counts.unassigned ?? 0}
        tone={counts.unassigned ? 'warning' : 'neutral'}
        hint={`Công việc đang mở chưa có ai trên lưới Phân công lẫn danh sách người thực hiện${counts.lateStart ? ` · ${counts.lateStart} việc trễ ngày bắt đầu` : ''}`}
        onClick={() => onOpenAttention('unassigned')}
      />
      <Metric
        icon={<EnvironmentOutlined />}
        label="Tại công trình hôm nay"
        value={`${insights?.onsiteToday ?? 0} người`}
        hint={overview?.labor?.today_names?.length ? overview.labor.today_names.join(', ') : 'Theo lưới Phân công hôm nay'}
        onClick={onOpenStaffing}
      />
      <Metric
        icon={<HistoryOutlined />}
        label="Cập nhật gần nhất"
        value={overview?.updates?.last_at ? formatRelative(overview.updates.last_at) : 'Chưa có'}
        tone={overview?.updates?.today_count ? 'success' : 'neutral'}
        hint={
          overview?.updates?.last_at
            ? `${overview.updates.last_by || 'Không rõ'} — ảnh, ghi chú, đã làm ngày, sửa công việc${overview.updates.today_count ? ` · hôm nay ${overview.updates.today_count} cập nhật` : ''}`
            : 'Chưa có ảnh / ghi chú / cập nhật công việc trong 30 ngày'
        }
        onClick={onOpenOverview}
      />
    </div>
  )
}

export default ProjectSummaryStrip
