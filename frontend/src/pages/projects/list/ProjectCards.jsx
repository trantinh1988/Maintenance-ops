import { Button, Card, Dropdown, Modal, Tooltip, Typography } from 'antd'
import { MoreOutlined, ProjectOutlined, PushpinFilled } from '@ant-design/icons'
import dayjs from 'dayjs'
import { RowActions, StatusTag } from '../../../components/ui'
import { formatRelative } from '../projectInsights'
import ProjectProgress from './ProjectProgress'
import ProjectStatusControl from './ProjectStatusControl'
import { buildingSubtitle, remainingLabel, scheduleLabel, statusTone, toneColor } from './projectListModel'

const { Text } = Typography

const fmt = (d, pattern = 'DD/MM/YYYY') => (d ? dayjs(d).format(pattern) : '—')

/** Chữ tình hình tiến độ (Đúng tiến độ / Chậm 12% …) dưới thanh tiến độ */
export const ScheduleText = ({ project }) => {
  const s = scheduleLabel(project)
  if (!s) return null
  const text = (
    <span className="pl-schedule-text" style={{ color: s.tone === 'neutral' ? undefined : toneColor(s.tone) }}>
      {s.text}
    </span>
  )
  return s.hint ? <Tooltip title={`${s.hint}. Chưa so Chậm / Vượt cho tới khi kế hoạch phủ đủ.`}>{text}</Tooltip> : text
}

/**
 * «Cần chú ý» của một dự án (API danh sách trả `signals`): việc quá hạn, cập nhật trong 24 giờ,
 * lần cập nhật gần nhất của người làm. Cùng định nghĩa tab Tổng quan.
 */
export const ProjectSignals = ({ project, compact = false }) => {
  const sig = project.signals
  if (!sig) return <span className="pl-muted">—</span>
  const finished = ['accepted', 'closed', 'cancelled'].includes(project.status)
  const tags = []
  if (!finished && sig.overdue_tasks > 0) {
    tags.push(<StatusTag key="o" tone="danger">{sig.overdue_tasks} việc quá hạn</StatusTag>)
  }
  if (sig.recent_updates > 0) {
    tags.push(
      <Tooltip key="r" title="Ảnh, ghi chú, đã làm ngày, sửa công việc trong 24 giờ qua">
        <StatusTag tone="info">{sig.recent_updates} cập nhật / 24h</StatusTag>
      </Tooltip>,
    )
  }
  const last = sig.last_update_at
  if (!tags.length && !last) return <span className="pl-muted">{finished ? '—' : 'Chưa có cập nhật'}</span>
  return (
    <div className={`pl-signals${compact ? ' is-compact' : ''}`}>
      {tags.length > 0 && <div className="pl-signals-tags">{tags}</div>}
      {last && (
        <Tooltip title={`Cập nhật gần nhất: ${dayjs(last).format('DD/MM/YYYY HH:mm')}`}>
          <span className="pl-muted pl-signals-last">
            {formatRelative(last)}{sig.last_update_by ? ` · ${sig.last_update_by}` : ''}
          </span>
        </Tooltip>
      )}
    </div>
  )
}

const Remaining = ({ project }) => {
  const r = remainingLabel(project)
  if (r.text === '—') return null
  return (
    <span style={{ color: r.tone === 'neutral' ? undefined : toneColor(r.tone), fontWeight: r.tone === 'danger' ? 600 : undefined }}>
      {r.text}
    </span>
  )
}

/** Menu "⋯" trên mobile — cùng danh sách thao tác với bảng desktop */
const ActionMenu = ({ actions }) => (
  <Dropdown
    trigger={['click']}
    placement="bottomRight"
    menu={{
      items: actions.filter((a) => !a.hidden).map((a) => ({
        key: a.key, label: a.label, icon: a.icon, danger: a.danger,
      })),
      onClick: ({ key, domEvent }) => {
        domEvent.stopPropagation()
        const a = actions.find((x) => x.key === key)
        if (!a) return
        if (a.danger) {
          Modal.confirm({
            title: a.confirm || `${a.label}?`,
            okText: a.label,
            okButtonProps: { danger: true },
            cancelText: 'Hủy',
            onOk: () => a.onClick(),
          })
        } else {
          a.onClick()
        }
      },
    }}
  >
    <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thao tác khác" />
  </Dropdown>
)

/** Thẻ dự án (dạng lưới desktop) */
export const ProjectGridCard = ({ project, canEdit, actions, onOpen, onStatusChange }) => (
  <Card
    size="small"
    className="pl-card"
    style={{ borderTop: `3px solid ${toneColor(statusTone(project.status))}` }}
    actions={[<RowActions key="a" actions={actions} max={5} />]}
  >
    <div className="pl-card-head">
      <Text type="secondary" className="pl-code">
        {project.is_pinned && <PushpinFilled className="pl-pin" />}
        {project.code}
      </Text>
      <ProjectStatusControl project={project} canEdit={canEdit} onChange={onStatusChange} />
    </div>
    <button type="button" className="pl-card-title" onClick={() => onOpen(project)}>
      {project.name}
    </button>
    {buildingSubtitle(project) && <div className="pl-card-sub">{buildingSubtitle(project)}</div>}
    <ProjectProgress project={project} />
    <ScheduleText project={project} />
    <div className="pl-card-meta">
      <span>{fmt(project.start_date)} → {fmt(project.planned_end_date)}</span>
      <Remaining project={project} />
    </div>
    {project.project_manager_name && <div className="pl-card-sub">Phụ trách: {project.project_manager_name}</div>}
    <ProjectSignals project={project} compact />
  </Card>
)

/** Dòng / thẻ dự án trên mobile; `dense` = dạng danh sách gọn */
export const ProjectMobileItem = ({ project, canEdit, actions, dense, onOpen, onOpenWorkspace, onStatusChange }) => (
  <div
    className={`pl-mobile-item${dense ? ' is-dense' : ''}`}
    style={{ borderLeftColor: toneColor(statusTone(project.status)) }}
  >
    <div className="pl-mobile-item__body">
      <div className="pl-mobile-item__head">
        {project.is_pinned && <PushpinFilled className="pl-pin" />}
        <Text type="secondary" className="pl-code">{project.code}</Text>
        <ProjectStatusControl project={project} canEdit={canEdit} onChange={onStatusChange} />
      </div>
      <button type="button" className="pl-mobile-item__title" onClick={() => onOpen(project)}>
        {project.name}
      </button>
      <ProjectProgress project={project} compact />
      {!dense && <ScheduleText project={project} />}
      <div className="pl-mobile-item__meta">
        <span>{fmt(project.start_date, 'DD/MM')} → {fmt(project.planned_end_date)}</span>
        <Remaining project={project} />
        {!dense && project.project_manager_name && <span>Phụ trách: {project.project_manager_name}</span>}
      </div>
      {(project.signals?.overdue_tasks > 0 || project.signals?.recent_updates > 0 || !dense) && (
        <ProjectSignals project={project} compact />
      )}
    </div>
    <div className="pl-mobile-item__actions">
      <Button
        type="text"
        size="small"
        icon={<ProjectOutlined />}
        onClick={() => onOpenWorkspace(project)}
        aria-label="Mở bảng tiến độ"
      />
      <ActionMenu actions={actions} />
    </div>
  </div>
)
