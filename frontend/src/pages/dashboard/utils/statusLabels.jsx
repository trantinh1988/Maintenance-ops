import { CheckCircleOutlined, SyncOutlined, SafetyCertificateOutlined, CloseCircleOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import { Tag, Tooltip } from 'antd'
import {
  INCIDENT_PRIORITY_LABELS,
  INCIDENT_STATUS_LABELS,
  REPAIR_STATUS_COLORS,
} from '../../../constants/incidentRepairLabels'

export const getRepairStatusColor = (status) => REPAIR_STATUS_COLORS[status] || 'default'

export const getRepairStatusLabel = (status) => {
  const labels = {
    received: 'Chờ thực hiện',
    in_progress: 'Đang làm',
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
    return { label: 'Chờ thực hiện', tagColor: 'warning', borderColor: '#d48806' }
  }
  if (workType === 'project') {
    // Backend đã quy trạng thái dự án về trạng thái việc trong ngày (services/project_day_display.py):
    // pending · in_progress · pending_acceptance · completed · cancelled — cùng nhãn Lịch công tác.
    const projectLabels = {
      pending: 'Chờ thực hiện',
      planning: 'Chờ thực hiện',
      in_progress: 'Đang làm',
      pending_acceptance: 'Chờ nghiệm thu',
      completed: 'Hoàn thành',
      accepted: 'Hoàn thành',
      closed: 'Hoàn thành',
      cancelled: 'Đã hủy',
    }
    const label = projectLabels[status] || status || '-'
    const tagColor = ['accepted', 'closed', 'completed', 'done'].includes(status)
      ? 'success'
      : status === 'in_progress'
        ? 'processing'
        : status === 'cancelled'
          ? 'default'
          : 'warning'
    return { label, tagColor, borderColor: '#52c41a' }
  }
  // Sự cố: đồng bộ nhãn/icon với các loại khác trên Lịch công tác
  // (Đang thực hiện → SyncOutlined, Hoàn thành → CheckCircleOutlined)
  if (workType === 'incident') {
    const done = ['resolved', 'closed', 'completed', 'done'].includes(status)
    const inProgress = ['in_progress', 'active'].includes(status)
    const pending = ['pending', 'transferred'].includes(status)
    const label = done
      ? 'Hoàn thành'
      : inProgress
        ? 'Đang làm'
        : pending
          ? 'Chờ thực hiện'
          : (INCIDENT_STATUS_LABELS[status] || status || '-')
    const tagColor = done
      ? 'success'
      : inProgress
        ? 'processing'
        : pending
          ? 'warning'
          : 'default'
    const borderColors = {
      open: 'var(--c-tx-cf1322)',
      pending: 'var(--c-tx-d46b08)',
      transferred: 'var(--c-tx-d46b08)',
      in_progress: '#1677ff',
      active: '#1677ff',
      resolved: 'var(--c-tx-52c41a)',
      closed: '#8c8c8c',
      completed: 'var(--c-tx-52c41a)',
      done: 'var(--c-tx-52c41a)',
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
        ? 'Đang làm'
        : status === 'pending'
          ? 'Chờ thực hiện'
          : status === 'received'
            ? 'Chờ thực hiện'
            : status === 'returned'
              ? 'Đã trả'
              : status === 'cancelled'
                ? 'Đã hủy'
                : status === 'resolved'
                  ? 'Hoàn thành'
                  : status === 'closed'
                    ? 'Đã đóng'
                    : status || '-'
  const tagColor = ['completed', 'done', 'resolved'].includes(status)
    ? 'success'
    : ['in_progress', 'active'].includes(status)
      ? 'processing'
      : 'warning'
  const borderColors = {
    completed: 'var(--c-tx-52c41a)',
    done: 'var(--c-tx-52c41a)',
    resolved: 'var(--c-tx-389e0d)',
    closed: '#8c8c8c',
    in_progress: '#1677ff',
    active: '#1677ff',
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
  construction: 'Hạng mục nhỏ',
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
  if (label === 'Đang làm' || label === 'Đang thực hiện' || label === 'Đang xử lý') {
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
  if (label === 'Đang làm') {
    return renderCompactIconTag('Đang làm', tagColor, <SyncOutlined spin />)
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
