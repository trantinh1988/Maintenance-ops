import { Badge, Button, Empty, Popconfirm, Tag } from 'antd'
import { ApartmentOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const DepartmentsMobileList = ({
  items = [],
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}) => {
  if (!items.length) {
    return <Empty description="Chưa có phòng ban" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const active = record.status === 'active'
        const count = record.employee_count || 0

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={active ? '#52c41a' : 'var(--c-bd-bfbfbf)'}
            actions={
              <>
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {canDelete && (
                  <Popconfirm
                    title="Xóa phòng ban này?"
                    description="Chỉ xóa được khi không có nhân viên nào thuộc phòng ban"
                    onConfirm={() => onDelete?.(record)}
                    okText="Xóa"
                    cancelText="Hủy"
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
                <ApartmentOutlined /> {record.name || '—'}
              </span>
              <Tag color={active ? 'success' : 'default'} style={{ margin: 0 }}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </Tag>
            </div>
            {record.description ? (
              <div className="mnt-m-card-subtitle">{record.description}</div>
            ) : null}
            <div className="mnt-m-card-meta">
              <span>
                Nhân viên:{' '}
                <Badge
                  count={count}
                  showZero
                  style={{ backgroundColor: count > 0 ? '#52c41a' : 'var(--c-bg-d9d9d9)' }}
                />
              </span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default DepartmentsMobileList
