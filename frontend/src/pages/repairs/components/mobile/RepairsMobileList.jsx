import { Button, Empty, Popconfirm, Tag } from 'antd'
import { DeleteOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { colorRepairStatus, labelRepairStatus } from '../../../../constants/incidentRepairLabels'

const RepairsMobileList = ({ items = [], canDelete, onOpen, onDelete, getTitle }) => {
  if (!items.length) {
    return <Empty description="Không có dữ liệu sửa chữa" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const title = getTitle?.(record) || record.title || 'Phiếu sửa chữa'
        const status = record.status
        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={
              status === 'completed' || status === 'returned'
                ? '#52c41a'
                : status === 'cancelled'
                  ? '#bfbfbf'
                  : '#1677ff'
            }
            onClick={() => onOpen?.(record)}
            actions={
              <>
                <Button type="text" size="small" onClick={() => onOpen?.(record)}>
                  Mở phiếu
                </Button>
                {canDelete && (
                  <Popconfirm title="Xóa phiếu sửa chữa?" onConfirm={() => onDelete?.(record)} okType="danger">
                    <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                      Xóa
                    </Button>
                  </Popconfirm>
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">{title}</span>
              <Tag color={colorRepairStatus(status)} style={{ margin: 0 }}>
                {labelRepairStatus(status)}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              <HomeOutlined /> {record.building_name || record.equipment?.building_name || '—'}
            </div>
            <div className="mnt-m-card-meta">
              <span>
                <ToolOutlined /> {record.equipment_name || record.equipment?.name || '—'}
              </span>
              <span>
                {record.receive_date ? dayjs(record.receive_date).format('DD/MM/YYYY HH:mm') : '—'}
                {record.repair_location === 'at_company'
                  ? ' · Công ty'
                  : record.repair_location === 'at_site'
                    ? ' · Công trình'
                    : ''}
              </span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default RepairsMobileList
