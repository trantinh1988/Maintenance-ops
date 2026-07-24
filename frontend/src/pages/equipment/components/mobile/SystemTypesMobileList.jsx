import { Button, Empty, Popconfirm, Tag } from 'antd'
import { DeleteOutlined, EditOutlined, ToolOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const SystemTypesMobileList = ({
  items = [],
  canEdit,
  canDelete,
  canCreate,
  onEdit,
  onDelete,
  onCreate,
}) => {
  if (!items.length) {
    return (
      <Empty description="Chưa có hệ thống nào" image={Empty.PRESENTED_IMAGE_SIMPLE}>
        {canCreate && (
          <Button type="primary" onClick={onCreate}>
            Tạo hệ thống đầu tiên
          </Button>
        )}
      </Empty>
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => (
        <MaintenanceMobileCard
          key={record.id}
          borderColor="#722ed1"
          actions={
            <>
              {canEdit && (
                <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                  Sửa
                </Button>
              )}
              {canDelete && (
                <Popconfirm
                  title="Xác nhận xóa"
                  description="Bạn có chắc chắn muốn xóa hệ thống này?"
                  onConfirm={() => onDelete?.(record.id)}
                  okText="Xóa"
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
              <ToolOutlined /> {record.name || '—'}
            </span>
            {record.code && (
              <Tag color="purple" style={{ margin: 0 }}>
                {record.code}
              </Tag>
            )}
          </div>
          {record.description ? (
            <div className="mnt-m-card-meta">
              <span className="mnt-m-card-desc">{record.description}</span>
            </div>
          ) : null}
        </MaintenanceMobileCard>
      ))}
    </div>
  )
}

export default SystemTypesMobileList
