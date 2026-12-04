import UserAvatar from '../../../../components/UserAvatar'
import { Button, Empty, Popconfirm, Tag } from 'antd'
import {
  DeleteOutlined,
  EditOutlined,
  StopOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const CONTRACT_TYPE_LABELS = {
  FULL_TIME: 'Chính thức',
  PART_TIME: 'Bán thời gian',
  PROBATION: 'Thử việc',
  CONTRACTOR: 'Thời vụ',
}
const CONTRACT_TYPE_COLORS = {
  FULL_TIME: 'blue',
  PART_TIME: 'cyan',
  PROBATION: 'gold',
  CONTRACTOR: 'orange',
}

const formatDayCount = (value) => {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  return n % 1 === 0 ? String(n) : n.toFixed(1)
}

const EmployeesMobileList = ({
  items = [],
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  onTerminate,
  onReinstate,
  yearAttendance,
  attendanceLoading = false,
}) => {
  if (!items.length) {
    return <Empty description="Không có nhân viên" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const borderColor = record.is_terminated
          ? '#ff4d4f'
          : record.status === 'active'
            ? 'var(--c-tx-52c41a)'
            : '#faad14'
        const statusTag = record.is_terminated
          ? { color: 'error', label: 'Đã nghỉ việc' }
          : record.status === 'active'
            ? { color: 'success', label: 'Đang làm' }
            : { color: 'default', label: 'Tạm ngưng' }

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={borderColor}
            actions={
              <>
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {canEdit && !record.is_terminated ? (
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<StopOutlined />}
                    onClick={() => onTerminate?.(record)}
                  >
                    Nghỉ việc
                  </Button>
                ) : canEdit && record.is_terminated ? (
                  <Popconfirm
                    title="Khôi phục tài khoản và đánh dấu đang làm?"
                    onConfirm={() => onReinstate?.(record)}
                    okText="Khôi phục"
                  >
                    <Button type="text" size="small" icon={<UndoOutlined />} style={{ color: 'var(--c-tx-52c41a)' }}>
                      Khôi phục
                    </Button>
                  </Popconfirm>
                ) : null}
                {canDelete && (
                  <Popconfirm
                    title="Xóa nhân viên này?"
                    onConfirm={() => onDelete?.(record.id)}
                    okText="Xóa"
                    okButtonProps={{ danger: true }}
                  >
                    <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                      Xóa
                    </Button>
                  </Popconfirm>
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <UserAvatar user={record} size={28} className="app-user-avatar" />
                {record.full_name || record.username || '—'}
              </span>
              <Tag color={statusTag.color} style={{ margin: 0 }}>
                {statusTag.label}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              {record.employee_code || record.username || '—'}
              {' · '}
              {record.message_channel === 'zalo' ? 'Nhận tin qua Zalo' : record.message_channel === 'telegram' ? 'Nhận tin qua Telegram' : 'Chưa liên kết Telegram / Zalo'}
              {record.login_account ? ` · Đăng nhập @${record.login_account.username}` : ''}
            </div>
            <div className="mnt-m-card-meta">
              {record.department ? <span>{record.department}</span> : <span>—</span>}
              {yearAttendance !== undefined ? (
                <span>
                  {attendanceLoading
                    ? 'Ngày công…'
                    : `Đi làm ${formatDayCount(yearAttendance[String(record.id)]?.work_days ?? 0)} · Nghỉ phép ${formatDayCount(yearAttendance[String(record.id)]?.leave_days ?? 0)}`}
                </span>
              ) : record.contract_type ? (
                <span>
                  <Tag color={CONTRACT_TYPE_COLORS[record.contract_type] || 'default'} style={{ margin: 0 }}>
                    {CONTRACT_TYPE_LABELS[record.contract_type] || record.contract_type}
                  </Tag>
                </span>
              ) : null}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default EmployeesMobileList
