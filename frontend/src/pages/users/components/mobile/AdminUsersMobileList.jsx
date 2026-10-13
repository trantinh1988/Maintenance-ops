import { Avatar, Button, Empty, Popconfirm, Space, Tag, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, UserOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import {
  accountActionBlock,
  formatLastLogin,
  roleMissingPermissions,
} from '../../userAdminUtils'

/**
 * Card list mobile — tài khoản quản trị viên.
 */
const AdminUsersMobileList = ({
  items = [],
  loading = false,
  roles = [],
  users = [],
  currentUserId,
  canEdit = true,
  canDelete = true,
  onEdit,
  onDelete,
  onToggleStatus,
  busyUserId,
  filteredEmpty = false,
}) => {
  const getRole = (code) => roles.find((role) => role.code === code)
  const getRoleColor = (code) => getRole(code)?.color || 'default'
  const getRoleLabel = (code) => getRole(code)?.name || code

  if (!loading && !items.length) {
    return (
      <Empty
        description={filteredEmpty ? 'Không có tài khoản khớp bộ lọc' : 'Chưa có quản trị viên'}
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const active = record.status === 'active'
        const self = currentUserId != null && String(record.id) === String(currentUserId)
        const block = accountActionBlock(record, users, currentUserId)
        const missing = roleMissingPermissions(getRole(record.role))
        const lastLogin = formatLastLogin(record.last_login)
        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={active ? '#52c41a' : '#bfbfbf'}
            actions={
              <>
                {canEdit && (
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => onEdit?.(record)}
                  >
                    Sửa
                  </Button>
                )}
                {canEdit && (
                  block ? (
                    <Tooltip title={block}>
                      <Button type="text" size="small" disabled>
                        {active ? 'Ngừng' : 'Mở lại'}
                      </Button>
                    </Tooltip>
                  ) : (
                    <Popconfirm
                      title={active ? 'Ngừng tài khoản này?' : 'Mở lại tài khoản này?'}
                      onConfirm={() => onToggleStatus?.(record)}
                      okText="Xác nhận"
                      cancelText="Hủy"
                      disabled={busyUserId === record.id}
                    >
                      <Button type="text" size="small">
                        {active ? 'Ngừng' : 'Mở lại'}
                      </Button>
                    </Popconfirm>
                  )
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
                      title="Xóa tài khoản này?"
                      description="Chỉ xóa được khi tài khoản không còn phân công liên kết."
                      onConfirm={() => onDelete?.(record.id)}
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
                <Space size={8}>
                  <Avatar size="small" icon={<UserOutlined />} style={{ backgroundColor: '#667eea' }} />
                  {record.full_name || record.username || '—'}
                </Space>
              </span>
              <Tag color={active ? 'success' : 'default'} style={{ margin: 0 }}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </Tag>
            </div>
            {record.username && (
              <div className="mnt-m-card-subtitle">
                @{record.username}
                {self ? ' · Bạn' : ''}
              </div>
            )}
            <div className="mnt-m-card-meta">
              <span>
                <Tag color={getRoleColor(record.role)} style={{ margin: 0 }}>
                  {getRoleLabel(record.role)}
                </Tag>
                {missing ? ' · Chưa có quyền' : ''}
              </span>
              {record.department && <span>{record.department}</span>}
              {record.phone && <span>{record.phone}</span>}
              <span>{lastLogin || 'Chưa đăng nhập'}</span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default AdminUsersMobileList
