import { Button, Empty, Popconfirm, Tag } from 'antd'
import { ClockCircleOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import MaintenanceMobileCard from './MaintenanceMobileCard'

const CyclesMobileList = ({
  items = [],
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}) => {
  if (!items.length) {
    return <Empty description="Chưa có chu kỳ nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const active = record.trang_thai === 'active'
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
                    title="Bạn có chắc chắn muốn xóa chu kỳ này?"
                    onConfirm={() => onDelete?.(record.id)}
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
                <ClockCircleOutlined /> {record.ten_chu_ky || '—'}
              </span>
              <Tag color={active ? 'success' : 'default'} style={{ margin: 0 }}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </Tag>
            </div>
            <div className="mnt-m-card-meta">
              <span>
                <Tag color="blue">{record.so_thang_moi_dot} tháng</Tag>
                <Tag color="green">{record.so_dot_trong_nam} đợt/năm</Tag>
              </span>
              {record.mo_ta_chi_tiet ? (
                <span className="mnt-m-card-desc">{record.mo_ta_chi_tiet}</span>
              ) : null}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default CyclesMobileList
