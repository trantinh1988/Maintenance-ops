import { Alert, Empty, Segmented, Tooltip } from 'antd'
import dayjs from 'dayjs'
import { StatusTag } from '../../components/ui'
import { TONE } from '../../theme'
import { ATTENTION_GROUPS, formatDaysLeft } from './projectInsights'

const fmt = (d) => (d ? dayjs(d).format('DD/MM') : '—')

/**
 * Danh sách công việc cần xử lý của dự án, chia nhóm: Quá hạn / Đến hạn / Chưa phân công / Thiếu ngày.
 * Bấm một dòng → `onOpenTask(task)` (mở form công việc hoặc bảng tiến độ).
 */
const ProjectAttentionPanel = ({
  insights, group, onGroupChange, onOpenTask, onOpenLog, maxHeight = 360, hideAlerts = false, hideZero = false,
}) => {
  // hideZero (tab Tổng quan, 2026-12-06): chỉ hiện nhóm có việc
  const shown = hideZero ? ATTENTION_GROUPS.filter((g) => insights?.counts?.[g.key]) : ATTENTION_GROUPS
  const current = shown.find((g) => g.key === group) || shown[0] || ATTENTION_GROUPS[0]
  const rows = insights?.groups?.[current.key] || []

  const plan = hideAlerts ? null : insights?.planIncomplete
  return (
    <div className="pa-panel">
      {plan ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 8 }}
          message={plan.label}
          description={plan.empty_phases?.length
            ? `Chưa có công việc: ${plan.empty_phases.join(', ')}. Tiến độ kế hoạch chưa đáng tin tới khi lập đủ công việc.`
            : 'Tiến độ kế hoạch chưa đáng tin tới khi lập đủ công việc.'}
        />
      ) : null}
      {!hideAlerts && insights?.logMissing > 0 ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 8 }}
          message={`${insights.logMissing} lượt công việc 14 ngày qua có người làm mà chưa có nhật ký`}
          action={onOpenLog ? <a onClick={onOpenLog}>Mở nhật ký</a> : null}
        />
      ) : null}
      <Segmented
        size="small"
        value={current.key}
        onChange={onGroupChange}
        options={shown.map((g) => ({
          value: g.key,
          label: (
            <span className="pa-seg">
              {g.label}
              <strong style={{ color: insights?.counts?.[g.key] ? TONE[g.tone].color : undefined }}>
                {insights?.counts?.[g.key] ?? 0}
              </strong>
            </span>
          ),
        }))}
      />
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={current.empty} />
      ) : (
        <ul className="pa-list" style={{ maxHeight }}>
          {rows.map((r) => (
            <li key={r.id}>
              <button type="button" className="pa-row" onClick={() => onOpenTask?.(r.task)}>
                <span className="pa-row-main">
                  <span className="pa-row-name">{r.name}</span>
                  <span className="pa-row-sub">
                    {[r.phaseName, r.itemName].filter(Boolean).join(' › ') || 'Chưa gắn giai đoạn'}
                    {r.assignees.length > 0 && ` · ${r.assignees.slice(0, 3).join(', ')}${r.assignees.length > 3 ? '…' : ''}`}
                  </span>
                </span>
                <span className="pa-row-dates">{fmt(r.startDate)} → {fmt(r.dueDate)}</span>
                <span className="pa-row-progress">{r.progress}%</span>
                {current.key === 'overdue' || current.key === 'dueSoon' ? (
                  <StatusTag tone={r.daysLeft < 0 ? 'danger' : 'warning'}>{formatDaysLeft(r.daysLeft)}</StatusTag>
                ) : (
                  <Tooltip title={r.dueDate ? `Hạn ${dayjs(r.dueDate).format('DD/MM/YYYY')}` : 'Chưa có hạn'}>
                    <StatusTag tone={current.tone}>{current.label}</StatusTag>
                  </Tooltip>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default ProjectAttentionPanel
