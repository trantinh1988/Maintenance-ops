import { Badge, Button, Empty, Popconfirm, Tag } from 'antd'
import { DeleteOutlined, EditOutlined, SafetyOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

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
}) => {
  if (!items.length) {
    return <Empty description="Không có vai trò nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const count = (users || []).filter((u) => u.role === record.code).length
        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor="#1677ff"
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
                    title="Bạn có chắc chắn muốn xóa vai trò này?"
                    description="Chỉ có thể xóa vai trò khi không có người dùng nào sử dụng"
                    onConfirm={() => onDelete?.(record)}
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
                <SafetyOutlined />{' '}
                <Tag color={record.color || 'default'} style={{ margin: 0 }}>
                  {record.name || '—'}
                </Tag>
              </span>
              <Badge count={count} showZero style={{ backgroundColor: '#52c41a' }} title="Số người dùng" />
            </div>
            <div className="mnt-m-card-subtitle">{record.code || '—'}</div>
            {record.description ? (
              <div className="mnt-m-card-meta">
                <span>{record.description}</span>
              </div>
            ) : null}
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default RolesMobileList
