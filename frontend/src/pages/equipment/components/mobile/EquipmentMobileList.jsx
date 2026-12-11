import { Button, Checkbox, Empty, Spin } from 'antd'
import { EditOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../../components/ui'
import { TONE } from '../../../../theme'
import { equipmentSpecText, getEquipmentStatusLabel, getEquipmentStatusTone } from '../../equipmentReportData'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { EquipmentThumb } from '../EquipmentPhotoParts'

const EquipmentMobileList = ({
  items = [],
  loading = false,
  placeOf,
  selectedRowKeys = [],
  setSelectedRowKeys,
  canEdit,
  canDelete,
  onOpenDetail,
  onEdit,
}) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description="Không có thiết bị nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const status = record.status || 'active'
        const selected = selectedRowKeys.includes(record.id)
        const zoneName = placeOf?.(record)?.zoneName
        const tone = getEquipmentStatusTone(status)

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={(TONE[tone] || TONE.neutral).color}
            selected={selected}
            onClick={() => onOpenDetail?.(record)}
            actions={
              canEdit && (
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={(e) => {
                    e.stopPropagation()
                    onEdit?.(record)
                  }}
                >
                  Sửa
                </Button>
              )
            }
          >
            <div className="mnt-m-card-top">
              {canDelete && (
                <Checkbox
                  className="mnt-m-card-check"
                  checked={selected}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setSelectedRowKeys?.((prev) =>
                      checked ? [...prev, record.id] : prev.filter((id) => id !== record.id)
                    )
                  }}
                />
              )}
              {record.cover_photo_id ? (
                <EquipmentThumb equipmentId={record.id} photoId={record.cover_photo_id} size={48} className="eq-m-thumb" />
              ) : null}
              <div className="mnt-m-card-main">
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">{record.name || '—'}</span>
                  <StatusTag tone={tone} style={{ margin: 0 }}>
                    {getEquipmentStatusLabel(status)}
                  </StatusTag>
                </div>
                <div className="mnt-m-card-subtitle">
                  <HomeOutlined /> {record.building_name || '—'}
                  {zoneName ? ` · ${zoneName}` : ''}
                </div>
                <div className="mnt-m-card-meta">
                  <span>
                    <ToolOutlined /> {record.system_type_name || '—'}
                  </span>
                  <span>
                    {[
                      `SL ${record.quantity || 1}`,
                      record.model || null,
                      record.serial_number ? `SN ${record.serial_number}` : null,
                      equipmentSpecText(record) || null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              </div>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default EquipmentMobileList
