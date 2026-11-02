import { Dropdown, Modal, Tooltip } from 'antd'
import { DownOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import { STATUS_CHANGE_CONFIRM, nextStatusOptions, statusLabel, statusTone } from './projectListModel'

/**
 * Thẻ trạng thái dự án; người có quyền sửa bấm vào để chuyển sang bước hợp lệ tiếp theo.
 * Chuyển sang Nghiệm thu / Đóng / Hủy luôn hỏi lại.
 */
const ProjectStatusControl = ({ project, canEdit, onChange }) => {
  const tag = (
    <StatusTag tone={statusTone(project.status)}>
      {statusLabel(project.status)}
      {canEdit && nextStatusOptions(project.status).length > 0 && (
        <DownOutlined style={{ fontSize: 9, marginLeft: 4 }} />
      )}
    </StatusTag>
  )
  const options = nextStatusOptions(project.status)
  if (!canEdit || options.length === 0) return tag

  const pick = (status) => {
    const question = STATUS_CHANGE_CONFIRM[status]
    if (!question) {
      onChange(project, status)
      return
    }
    Modal.confirm({
      title: `${statusLabel(project.status)} → ${statusLabel(status)}`,
      content: question,
      okText: 'Đồng ý',
      cancelText: 'Hủy',
      okButtonProps: status === 'cancelled' ? { danger: true } : undefined,
      onOk: () => onChange(project, status),
    })
  }

  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: options.map((o) => ({
          key: o.value,
          label: <StatusTag tone={o.tone}>{o.label}</StatusTag>,
        })),
        onClick: ({ key, domEvent }) => {
          domEvent.stopPropagation()
          pick(key)
        },
      }}
    >
      <Tooltip title="Đổi trạng thái">
        <span className="pl-status-trigger" role="button" tabIndex={0} onClick={(e) => e.stopPropagation()}>
          {tag}
        </span>
      </Tooltip>
    </Dropdown>
  )
}

export default ProjectStatusControl
