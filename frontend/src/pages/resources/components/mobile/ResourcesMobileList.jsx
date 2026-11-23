import { Button, Empty, Popconfirm, Tag } from 'antd'
import { DeleteOutlined, DownloadOutlined, EditOutlined, EyeOutlined, ReloadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { BRAND } from '../../../../theme'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { formatFileSize, resourceKindLabel } from '../../constants'
import ResourceKindIcon from '../ResourceKindIcon'
import DocIndexBadge, { canReindex } from '../DocIndexBadge'

export default function ResourcesMobileList({
  items = [],
  loading = false,
  filtering = false,
  hint = '',
  canEdit = false,
  canDelete = false,
  onView,
  onDownload,
  onEdit,
  onDelete,
  onReindex,
  byBrand = false,
}) {
  if (!items.length) {
    if (loading) return <div style={{ minHeight: 120 }} />
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={filtering ? 'Không có tài liệu phù hợp bộ lọc' : (hint ? `Chưa có tài liệu. ${hint}` : 'Chưa có tài liệu')}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => (
        <MaintenanceMobileCard
          key={record.id}
          borderColor={BRAND.primary}
          onClick={() => onView?.(record)}
          actions={
            <>
              <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                Xem
              </Button>
              <Button type="text" size="small" icon={<DownloadOutlined />} onClick={() => onDownload?.(record)}>
                Tải
              </Button>
              {canEdit && (
                <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                  Sửa
                </Button>
              )}
              {canEdit && onReindex && canReindex(record.doc_index) && record.doc_index.status !== 'ready' && (
                <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => onReindex(record)}>
                  Đọc lại
                </Button>
              )}
              {canDelete && (
                <Popconfirm
                  title="Xóa tài liệu này?"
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
            <span className="mnt-m-card-title">
              <ResourceKindIcon name={record.name} /> {record.name}
            </span>
            <Tag style={{ margin: 0 }}>{resourceKindLabel(record.name)}</Tag>
          </div>
          <div className="mnt-m-card-subtitle">
            {byBrand ? (record.brand_name || '—') : (record.building_name || '—')}
          </div>
          <div className="mnt-m-card-meta">
            <span>{record.system_type_name || '—'}</span>
            <span>{formatFileSize(record.file_size)}</span>
            <span>{record.created_at ? dayjs(record.created_at).format('DD/MM/YYYY') : '—'}</span>
          </div>
          {record.doc_index ? <div className="res-m-index"><DocIndexBadge index={record.doc_index} /></div> : null}
        </MaintenanceMobileCard>
      ))}
    </div>
  )
}
