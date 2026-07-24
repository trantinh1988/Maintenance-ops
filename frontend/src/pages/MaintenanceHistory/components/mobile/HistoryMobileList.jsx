import { Button, Empty, Popconfirm, Spin, Tag } from 'antd'
import {
  CalendarOutlined,
  DeleteOutlined,
  EyeOutlined,
  HomeOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const HistoryMobileList = ({
  items = [],
  loading = false,
  canDelete,
  onView,
  onDelete,
}) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description="Không có lịch sử bảo trì" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const personnel = Array.isArray(record.personnel_list) ? record.personnel_list : []

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor="#1677ff"
            onClick={() => onView?.(record)}
            actions={
              <>
                <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                  Chi tiết
                </Button>
                {canDelete && (
                  <Popconfirm
                    title="Xóa bản ghi lịch sử này?"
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
                <HomeOutlined /> {record.building_name || '—'}
              </span>
              {record.so_thu_tu_dot != null && (
                <Tag color="blue" style={{ margin: 0 }}>
                  Đợt {record.so_thu_tu_dot}
                </Tag>
              )}
            </div>
            <div className="mnt-m-card-subtitle">
              <ToolOutlined /> {record.system_type_name || '—'}
            </div>
            <div className="mnt-m-card-meta">
              {record.zone_name && <span>{record.zone_name}</span>}
              <span>
                <CalendarOutlined />{' '}
                {record.ngay_thuc_hien ? dayjs(record.ngay_thuc_hien).format('DD/MM/YYYY') : '—'}
                {' → '}
                {record.ngay_ket_thuc ? dayjs(record.ngay_ket_thuc).format('DD/MM/YYYY') : '—'}
              </span>
              {record.leader_name && (
                <span>
                  <UserOutlined /> {record.leader_name}
                </span>
              )}
              {personnel.length > 0 && (
                <span>
                  NV:{' '}
                  {personnel
                    .slice(0, 2)
                    .map((p) => p.user_name)
                    .join(', ')}
                  {personnel.length > 2 ? ` +${personnel.length - 2}` : ''}
                </span>
              )}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default HistoryMobileList
