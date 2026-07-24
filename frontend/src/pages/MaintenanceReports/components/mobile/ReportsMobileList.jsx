import { Button, Checkbox, Empty, Spin, Tag } from 'antd'
import {
  EditOutlined,
  EyeOutlined,
  FilePdfOutlined,
  HomeOutlined,
  PictureOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const ReportsMobileList = ({
  items = [],
  loading = false,
  selectedRowKeys = [],
  setSelectedRowKeys,
  canEdit,
  canDelete,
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
    return <Empty description="Chưa có biên bản nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const isPdf = String(record.file_type || '').toLowerCase() === 'pdf'
        const selected = selectedRowKeys.includes(record.id)
        const systemLabels = Array.isArray(record.system_type_names)
          ? record.system_type_names
          : record.system_type_name
            ? [record.system_type_name]
            : []

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={isPdf ? '#ff4d4f' : '#1677ff'}
            selected={selected}
            actions={
              <>
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {record.file_url && (
                  <Button
                    type="text"
                    size="small"
                    icon={<EyeOutlined />}
                    onClick={() => window.open(record.file_url, '_blank')}
                  >
                    Xem
                  </Button>
                )}
              </>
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
              <div className="mnt-m-card-main">
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">
                    <HomeOutlined /> {record.building_name || '—'}
                  </span>
                  <Tag color={isPdf ? 'error' : 'processing'} style={{ margin: 0 }}>
                    {isPdf ? (
                      <>
                        <FilePdfOutlined /> PDF
                      </>
                    ) : (
                      <>
                        <PictureOutlined /> Ảnh
                      </>
                    )}
                  </Tag>
                </div>
                <div className="mnt-m-card-subtitle">{record.original_name || '—'}</div>
                <div className="mnt-m-card-meta">
                  <span>
                    {[record.category_name, record.zone_name].filter(Boolean).join(' · ') || '—'}
                  </span>
                  <span>
                    {record.so_thu_tu_dot != null ? `Đợt ${record.so_thu_tu_dot}` : '—'}
                    {record.uploaded_at
                      ? ` · ${dayjs(record.uploaded_at).format('DD/MM/YYYY HH:mm')}`
                      : ''}
                  </span>
                  {systemLabels.length > 0 && (
                    <span>
                      {systemLabels.slice(0, 3).map((name) => (
                        <Tag key={name} style={{ marginBottom: 2 }}>
                          {name}
                        </Tag>
                      ))}
                      {systemLabels.length > 3 ? `+${systemLabels.length - 3}` : null}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default ReportsMobileList
