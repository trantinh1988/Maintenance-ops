import { Button, Empty, Popconfirm } from 'antd'
import { DeleteOutlined, EditOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import ConfigSecret from '../ConfigSecret'

export default function SystemConfigMobileList({
  items = [],
  loading = false,
  canEdit = false,
  canDelete = false,
  revealed,
  onToggleSecret,
  onEdit,
  onDelete,
}) {
  if (!items.length) {
    if (loading) return <div style={{ minHeight: 120 }} />
    return <Empty description="Chưa có cấu hình" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => (
        <MaintenanceMobileCard
          key={record.id}
          borderColor="#1f4e79"
          onClick={canEdit ? () => onEdit?.(record) : undefined}
          actions={
            <>
              {canEdit && (
                <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                  Sửa
                </Button>
              )}
              {canDelete && (
                <Popconfirm
                  title="Xóa cấu hình này?"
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
            <span className="mnt-m-card-title">{record.device_name}</span>
          </div>
          <div className="mnt-m-card-subtitle">{record.building_name || '—'}</div>
          <div className="mnt-m-card-meta">
            <span>{record.system_type_name || '—'}</span>
            <span>{record.host}{record.port ? `:${record.port}` : ''}</span>
            <span>{record.username}</span>
            {record.note ? <span>{record.note}</span> : null}
          </div>
          <div style={{ marginTop: 6 }}>
            <ConfigSecret
              value={record.password}
              revealed={revealed?.has(record.id)}
              onToggle={() => onToggleSecret?.(record.id)}
            />
          </div>
        </MaintenanceMobileCard>
      ))}
    </div>
  )
}
