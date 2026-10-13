import { Button, Empty, Popconfirm, Tag, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, SafetyOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { isEmployeeTabRole } from '../../../../utils/rolePermissions'
import {
  isSystemRole,
  permissionStats,
  roleDeleteBlockReason,
  roleMissingPermissions,
  roleUsage,
} from '../../userAdminUtils'

/**
 * Card list mobile — vai trò hệ thống.
 */
const RolesMobileList = ({
  items = [],
  users = [],
  canEdit = true,
  canDelete = true,
  onEdit,
  onDelete,
  onToggleStatus,
  onViewAccounts,
  busyRoleId,
  filteredEmpty = false,
}) => {
  if (!items.length) {
    return (
      <Empty
        description={filteredEmpty ? 'Không có vai trò khớp bộ lọc' : 'Chưa có vai trò'}
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const usage = roleUsage(users, record.code)
        const block = roleDeleteBlockReason(record, users)
        const active = (record.status || 'active') !== 'inactive'
        const lockOff = record.code === 'admin' && active
        const locked = record._synthetic || lockOff
        const stats = permissionStats(record.permissions)
        const missing = roleMissingPermissions(record)
        return (
          <MaintenanceMobileCard
            key={record.id ?? record.code}
            borderColor={missing ? '#faad14' : '#1677ff'}
            actions={
              <>
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {canEdit && (
                  locked ? (
                    <Tooltip title={record._synthetic ? 'Lưu vai trò trước khi đổi trạng thái' : 'Vai trò Quản trị viên luôn hoạt động'}>
                      <Button type="text" size="small" disabled>{active ? 'Ngừng' : 'Mở lại'}</Button>
                    </Tooltip>
                  ) : (
                    <Popconfirm
                      title={active ? 'Ngừng vai trò này?' : 'Mở lại vai trò này?'}
                      onConfirm={() => onToggleStatus?.(record)}
                      okText="Xác nhận"
                      cancelText="Hủy"
                      disabled={busyRoleId === record.id}
                    >
                      <Button type="text" size="small">{active ? 'Ngừng' : 'Mở lại'}</Button>
                    </Popconfirm>
                  )
                )}
                {usage.accounts > 0 && !isEmployeeTabRole(record.code) && (
                  <Button type="text" size="small" onClick={() => onViewAccounts?.(record.code)}>
                    Xem tài khoản
                  </Button>
                )}
                {canDelete && (
                  block ? (
                    <Tooltip title={block}>
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} disabled>
                        Xóa
                      </Button>
                    </Tooltip>
                  ) : (
                    <Popconfirm
                      title="Xóa vai trò này?"
                      description="Chỉ xóa được vai trò tùy chỉnh khi không còn người dùng."
                      onConfirm={() => onDelete?.(record)}
                      okText="Xóa"
                      cancelText="Hủy"
                      okType="danger"
                    >
                      <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                        Xóa
                      </Button>
                    </Popconfirm>
                  )
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <SafetyOutlined />{' '}
                <Tag color={record.color || 'default'} style={{ margin: 0 }}>
                  {record.name || '—'}
                </Tag>
              </span>
              <Tag color={active ? 'success' : 'default'} style={{ margin: 0 }}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              {record.code || '—'}
              {isSystemRole(record) ? ' · Hệ thống' : ' · Tùy chỉnh'}
              {record._synthetic ? ' · Chưa lưu' : ''}
            </div>
            <div className="mnt-m-card-meta">
              <span>
                {record.code === 'technician' && stats.granted === 0
                  ? 'Không vào web'
                  : missing
                    ? 'Chưa cấp quyền'
                    : `${stats.granted}/${stats.total} quyền`}
              </span>
              {isEmployeeTabRole(record.code) ? (
                <span>{usage.employees} hồ sơ nhân viên</span>
              ) : (
                <span>
                  {usage.accounts} tài khoản
                  {usage.employees > 0 ? ` · ${usage.employees} nhân viên` : ''}
                </span>
              )}
              {record.description ? <span>{record.description}</span> : null}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default RolesMobileList
