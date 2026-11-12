import { Button, Empty, Popconfirm, Progress, Tag } from 'antd'
import { DeleteOutlined, EditOutlined, EyeOutlined, HomeOutlined, PaperClipOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { getDisplayStatus, getWarrantyProgress } from '../../utils'

const hasSourceFiles = (record) =>
  Boolean(record?.source_project_id || record?.source_construction_work_id)

const BORDER = {
  expired: '#ff4d4f',
  expiring_soon: '#faad14',
  in_warranty: 'var(--c-tx-52c41a)',
  not_started: 'var(--c-bg-bfbfbf)',
}

const WarrantyMobileList = ({
  items = [],
  loading = false,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onOpenSourceFiles,
}) => {
  if (!loading && !items.length) {
    return <Empty description="Không có công trình bảo hành" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const status = getDisplayStatus(record.start_date, record.end_date)
        const progress = getWarrantyProgress(record.start_date, record.end_date)

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={BORDER[status.key] || 'var(--app-border-strong)'}
            onClick={() => onView?.(record)}
            actions={
              <>
                <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                  Xem
                </Button>
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {canDelete && (
                  <Popconfirm title="Xóa công trình này?" onConfirm={() => onDelete?.(record.id)} okType="danger">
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
                <HomeOutlined /> {record.name || '—'}
              </span>
              <Tag color={status.color} style={{ margin: 0 }}>
                {status.label}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              {hasSourceFiles(record) ? (
                <Button
                  type="link"
                  size="small"
                  icon={<PaperClipOutlined />}
                  style={{ padding: 0, height: 'auto' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenSourceFiles?.(record)
                  }}
                >
                  {record.code || '—'}
                </Button>
              ) : (
                record.code || '—'
              )}
            </div>
            <div className="mnt-m-card-meta">
              {record.address && <span>{record.address}</span>}
              {(record.contact_person || record.contact_phone) && (
                <span>
                  {[record.contact_person, record.contact_phone].filter(Boolean).join(' · ')}
                </span>
              )}
              <span>
                BH {record.warranty_months != null ? `${record.warranty_months} tháng` : '—'}
                {' · '}
                {record.start_date ? dayjs(record.start_date).format('DD/MM/YYYY') : '—'}
                {' → '}
                {record.end_date ? dayjs(record.end_date).format('DD/MM/YYYY') : '—'}
              </span>
              <Progress percent={Math.min(100, Math.max(0, progress))} size="small" showInfo={false} />
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default WarrantyMobileList
