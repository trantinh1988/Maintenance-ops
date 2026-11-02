import { Button, Empty, Popconfirm, Tag } from 'antd'
import { CheckOutlined, DeleteOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { colorRepairStatus, labelRepairStatus } from '../../../../constants/incidentRepairLabels'
import { TONE } from '../../../../theme'
import { workStatusColor } from '../../../../constants/statusTones'
import { describeRepairDue, isChargeableRepair } from '../../utils'

const RepairsMobileList = ({
  items = [],
  canEdit = false,
  canDelete,
  onOpen,
  onComplete,
  onDelete,
  getTitle,
}) => {
  if (!items.length) {
    return <Empty description="Không có dữ liệu sửa chữa" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const title = getTitle?.(record) || record.title || 'Phiếu sửa chữa'
        const status = record.status
        const due = describeRepairDue(record)
        return (
          <MaintenanceMobileCard
            key={record.id}
            className={isChargeableRepair(record) ? 'task-card-chargeable' : ''}
            borderColor={due?.tone === 'danger' ? TONE.danger.color : workStatusColor(status)}
            onClick={() => onOpen?.(record)}
            actions={
              <>
                <Button type="text" size="small" onClick={() => onOpen?.(record)}>
                  Mở phiếu
                </Button>
                {canEdit && status === 'in_progress' && (
                  <Popconfirm
                    title="Xác nhận hoàn thành"
                    description="Đánh dấu phiếu sửa chữa này là hoàn thành?"
                    onConfirm={() => onComplete?.(record)}
                    okText="Hoàn thành"
                    cancelText="Hủy"
                  >
                    <Button type="text" size="small" icon={<CheckOutlined />} style={{ color: TONE.success.color }}>
                      Hoàn thành
                    </Button>
                  </Popconfirm>
                )}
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
              {due && (
                <span className={`repairs-due is-${due.tone}`} title={due.title}>{due.text}</span>
              )}
            </div>
            {Array.isArray(record.assigned_to_names) && record.assigned_to_names.filter(Boolean).length > 0 && (
              <div className="mnt-m-card-subtitle" style={{ marginTop: 4 }}>
                NV: {record.assigned_to_names.filter(Boolean).join(', ')}
              </div>
            )}
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default RepairsMobileList
