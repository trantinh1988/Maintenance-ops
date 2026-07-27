import { CheckCircleOutlined, SyncOutlined, SafetyCertificateOutlined, CloseCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import { Tag, Tooltip } from 'antd'
import {
  INCIDENT_PRIORITY_LABELS,
  INCIDENT_STATUS_LABELS,
} from '../../../constants/incidentRepairLabels'

export const getRepairStatusColor = (status) => {
  const colors = {
    received: 'blue',
    in_progress: 'processing',
    completed: 'success',
    returned: 'default',
    cancelled: 'error',
  }
  return colors[status] || 'default'
}

export const getRepairStatusLabel = (status) => {
  const labels = {
    received: 'Đã tiếp nhận',
    in_progress: 'Đang sửa chữa',
    completed: 'Hoàn thành',
    returned: 'Đã trả',
    cancelled: 'Đã hủy',
  }
  return labels[status] || status
}

export const getWarrantyStatusLabel = (status) => {
  const labels = {
    in_warranty: 'Còn bảo hành',
    out_of_warranty: 'Hết bảo hành',
    unknown: 'Không xác định',
  }
  return labels[status] || status || 'Không xác định'
}

export const getWarrantyStatusColor = (status) => {
  if (status === 'in_warranty') return 'green'
  if (status === 'out_of_warranty') return 'red'
  return 'default'
}

export const getRepairTaskTitle = (item) => {
  const fullDesc = item?.description || ''
  if (fullDesc) {
    const parts = String(fullDesc).split('\n\n')
    return (parts[0] || fullDesc.split('\n')[0] || fullDesc).trim() || 'Sửa chữa'
  }
  return `${item?.equipment?.name || item?.equipment_name || 'Sửa chữa'} - ${item?.model || item?.serial_number || ''}`
}

export const getScheduleTaskStatusDisplay = (workType, status) => {
  if (workType === 'repair' && status === 'received') {
    return { label: 'Đang thực hiện', tagColor: 'processing', borderColor: '#1890ff' }
  }
  if (workType === 'project') {
    const projectLabels = {
      planning: 'Lập kế hoạch',
      in_progress: 'Đang thực hiện',
      pending_acceptance: 'Chờ nghiệm thu',
      accepted: 'Đã nghiệm thu',
      closed: 'Đã đóng',
      cancelled: 'Đã hủy',
    }
    const label = projectLabels[status] || status || '-'
    const tagColor = ['accepted', 'completed', 'done'].includes(status)
      ? 'success'
      : status === 'in_progress'
        ? 'processing'
        : status === 'pending_acceptance'
          ? 'gold'
          : 'default'
    return { label, tagColor, borderColor: '#52c41a' }
  }
  // Sự cố: đồng bộ nhãn/icon với các loại khác trên Lịch công tác
  // (Đang thực hiện → SyncOutlined, Hoàn thành → CheckCircleOutlined)
  if (workType === 'incident') {
    const done = ['resolved', 'closed', 'completed', 'done'].includes(status)
    const inProgress = ['in_progress', 'active'].includes(status)
    const pending = ['pending', 'open', 'transferred'].includes(status)
    const label = done
      ? 'Hoàn thành'
      : inProgress
        ? 'Đang thực hiện'
        : pending
          ? 'Chờ xử lý'
          : (INCIDENT_STATUS_LABELS[status] || status || '-')
    const tagColor = done
      ? 'success'
      : inProgress
        ? 'processing'
        : pending
          ? 'warning'
          : 'default'
    const borderColors = {
      open: '#cf1322',
      pending: '#d46b08',
      transferred: '#d46b08',
      in_progress: '#1890ff',
      active: '#1890ff',
      resolved: '#52c41a',
      closed: '#8c8c8c',
      completed: '#52c41a',
      done: '#52c41a',
    }
    return {
      label,
      tagColor,
      borderColor: borderColors[status] || '#666',
    }
  }
  const label =
    status === 'completed' || status === 'done'
      ? 'Hoàn thành'
      : status === 'in_progress' || status === 'active'
        ? 'Đang thực hiện'
        : status === 'pending'
          ? 'Chờ xử lý'
          : status === 'received'
            ? 'Đã tiếp nhận'
            : status === 'returned'
              ? 'Đã trả'
              : status === 'cancelled'
                ? 'Đã hủy'
                : status === 'resolved'
                  ? 'Đã xử lý'
                  : status === 'closed'
                    ? 'Đã đóng'
                    : status || '-'
  const tagColor = ['completed', 'done', 'resolved'].includes(status)
    ? 'success'
    : ['in_progress', 'active'].includes(status)
      ? 'processing'
      : 'warning'
  const borderColors = {
    completed: '#52c41a',
    done: '#52c41a',
    resolved: '#389e0d',
    closed: '#8c8c8c',
    in_progress: '#1890ff',
    active: '#1890ff',
    pending: '#faad14',
    cancelled: '#ff4d4f',
  }
  return { label, tagColor, borderColor: borderColors[status] || '#666' }
}

export const WORK_TYPE_COLORS = {
  maintenance: 'blue',
  incident: 'red',
  construction: 'orange',
  repair: 'purple',
  project: 'green',
}

export const WORK_TYPE_LABELS = {
  maintenance: 'Bảo trì',
  incident: 'Sự cố',
  construction: 'Thi công',
  repair: 'Sửa chữa',
  project: 'Dự án',
}

export const INCIDENT_STATUS_COLORS = {
  open: 'red',
  pending: 'orange',
  in_progress: 'blue',
  resolved: 'green',
  closed: 'default',
  transferred: 'orange',
}

export const INCIDENT_PRIORITY_COLORS = {
  low: 'blue',
  medium: 'orange',
  high: 'red',
  urgent: 'red',
}

export const getIncidentStatusLabel = (status) =>
  INCIDENT_STATUS_LABELS[status] || status || '-'

export const getIncidentPriorityLabel = (priority) =>
  INCIDENT_PRIORITY_LABELS[priority] || priority || '-'

export const renderCompactIconTag = (title, tagColor, icon) => (
  <Tooltip title={title}>
    <Tag color={tagColor} style={{ margin: 0, padding: '0 6px', lineHeight: '20px' }} aria-label={title}>
      {icon}
    </Tag>
  </Tooltip>
)

export const renderScheduleStatusTag = (label, tagColor) => {
  if (label === 'Hoàn thành' || label === 'Đã xử lý' || label === 'Đã đóng') {
    return renderCompactIconTag(label, tagColor, <CheckCircleOutlined />)
  }
  if (label === 'Đang thực hiện' || label === 'Đang xử lý') {
    return renderCompactIconTag(label, tagColor, <SyncOutlined spin />)
  }
  return (
    <Tag color={tagColor} style={{ margin: 0 }}>
      {label}
    </Tag>
  )
}

export const renderRepairStatusTag = (status) => {
  const label = getRepairStatusLabel(status)
  const tagColor = getRepairStatusColor(status)
  if (label === 'Hoàn thành') {
    return renderCompactIconTag('Hoàn thành', tagColor, <CheckCircleOutlined />)
  }
  if (label === 'Đang sửa chữa') {
    return renderCompactIconTag('Đang sửa chữa', tagColor, <SyncOutlined spin />)
  }
  return (
    <Tag color={tagColor} style={{ margin: 0 }}>
      {label}
    </Tag>
  )
}

export const renderRepairWarrantyTag = (warrantyStatus) => {
  const label = getWarrantyStatusLabel(warrantyStatus)
  const tagColor = getWarrantyStatusColor(warrantyStatus)
  if (warrantyStatus === 'in_warranty') {
    return renderCompactIconTag('Còn bảo hành', tagColor, <SafetyCertificateOutlined />)
  }
  if (warrantyStatus === 'out_of_warranty') {
    return renderCompactIconTag('Hết bảo hành', tagColor, <CloseCircleOutlined />)
  }
  if (warrantyStatus === 'unknown') {
    return renderCompactIconTag('Không xác định', tagColor, <QuestionCircleOutlined />)
  }
  return (
    <Tag color={tagColor} style={{ margin: 0 }}>
      {label}
    </Tag>
  )
}

export const sortByFieldsDesc = (fields) => (a, b) => {
  const getTime = (obj) => {
    if (!obj) return 0
    for (const field of fields) {
      const value = obj[field]
      if (value) {
        const t = Date.parse(value)
        if (!Number.isNaN(t)) return t
      }
    }
    return 0
  }
  return getTime(b) - getTime(a)
}
