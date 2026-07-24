import { Avatar, Button, Empty, Popconfirm, Space, Tag } from 'antd'
import { DeleteOutlined, EditOutlined, UserOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

/**
 * Card list mobile — tài khoản quản trị viên.
 */
const AdminUsersMobileList = ({
  items = [],
  loading = false,
  roles = [],
  canEdit = true,
  canDelete = true,
  onEdit,
  onDelete,
}) => {
  const getRoleColor = (code) => roles.find((r) => r.code === code)?.color || 'default'
  const getRoleLabel = (code) => roles.find((r) => r.code === code)?.name || code

  if (!loading && !items.length) {
    return <Empty description="Không có quản trị viên nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const active = record.status === 'active'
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
                {canDelete && (
                  <Popconfirm
                    title="Bạn có chắc chắn muốn xóa người dùng này?"
                    onConfirm={() => onDelete?.(record.id)}
                    okText="Xóa"
                    cancelText="Hủy"
                    okType="danger"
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
              <div className="mnt-m-card-subtitle">@{record.username}</div>
            )}
            <div className="mnt-m-card-meta">
              <span>
                <Tag color={getRoleColor(record.role)} style={{ margin: 0 }}>
                  {getRoleLabel(record.role)}
                </Tag>
              </span>
              {record.department && <span>{record.department}</span>}
              {record.email && <span>{record.email}</span>}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default AdminUsersMobileList
