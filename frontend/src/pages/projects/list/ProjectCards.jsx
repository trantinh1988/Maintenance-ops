import { Button, Card, Dropdown, Modal, Typography } from 'antd'
import { MoreOutlined, ProjectOutlined, PushpinFilled } from '@ant-design/icons'
import dayjs from 'dayjs'
import { RowActions } from '../../../components/ui'
import ProjectProgress from './ProjectProgress'
import ProjectStatusControl from './ProjectStatusControl'
import { remainingLabel, statusTone, toneColor } from './projectListModel'

const { Text } = Typography

const fmt = (d, pattern = 'DD/MM/YYYY') => (d ? dayjs(d).format(pattern) : '—')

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
    {project.building_name && <div className="pl-card-sub">{project.building_name}</div>}
    <ProjectProgress project={project} />
    <div className="pl-card-meta">
      <span>{fmt(project.start_date)} → {fmt(project.planned_end_date)}</span>
      <Remaining project={project} />
    </div>
    {project.project_manager_name && <div className="pl-card-sub">QL: {project.project_manager_name}</div>}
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
      <div className="pl-mobile-item__meta">
        <span>{fmt(project.start_date, 'DD/MM')} → {fmt(project.planned_end_date)}</span>
        <Remaining project={project} />
        {!dense && project.project_manager_name && <span>QL: {project.project_manager_name}</span>}
      </div>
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
