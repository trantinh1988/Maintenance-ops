import { Button, Empty, Popconfirm, Tag } from 'antd'
import {
  CloudUploadOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileZipOutlined,
  HistoryOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const STATUS_MAP = {
  completed: { color: 'success', text: 'Hoàn thành', border: '#52c41a' },
  in_progress: { color: 'processing', text: 'Đang xử lý', border: '#1677ff' },
  failed: { color: 'error', text: 'Thất bại', border: '#ff4d4f' },
}

const formatFileSize = (bytes) => {
  if (!bytes) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${Math.round((bytes / k ** i) * 100) / 100} ${sizes[i]}`
}

const getDescriptionLabel = (record) => {
  if (record?.status === 'failed' && record?.description?.startsWith('Lỗi:')) {
    return record.description
  }
  if (record?.schedule) return 'Auto backup'
  return 'Manual backup'
}

const RESTORE_CONFIRM = (
  <div>
    <p style={{ marginBottom: 8, fontWeight: 'bold', color: '#ff4d4f' }}>
      ⚠️ Cảnh báo: Hành động này sẽ thay thế toàn bộ dữ liệu hiện tại!
    </p>
    <p style={{ marginBottom: 4 }}>• Dữ liệu hiện tại sẽ bị ghi đè</p>
    <p style={{ marginBottom: 4 }}>• Hãy đảm bảo bạn đã tạo backup dữ liệu hiện tại trước</p>
    <p style={{ marginBottom: 0 }}>• Server có thể cần khởi động lại sau khi restore</p>
    <p style={{ marginTop: 8, fontWeight: 'bold' }}>Bạn có chắc chắn muốn tiếp tục?</p>
  </div>
)

/**
 * Card list mobile — danh sách file backup.
 */
const BackupMobileList = ({
  items = [],
  loading = false,
  restoring = false,
  canDelete = false,
  onViewDetail,
  onDownload,
  onRestore,
  onDelete,
}) => {
  if (!loading && !items.length) {
    return <Empty description="Chưa có backup nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const statusInfo = STATUS_MAP[record.status] || {
          color: 'default',
          text: record.status,
          border: '#d9d9d9',
        }
        const completed = record.status === 'completed'

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={statusInfo.border}
            onClick={() => onViewDetail?.(record.id)}
            actions={
              <>
                <Button
                  type="text"
                  size="small"
                  icon={<HistoryOutlined />}
                  onClick={() => onViewDetail?.(record.id)}
                >
                  Chi tiết
                </Button>
                {completed && (
                  <>
                    <Button
                      type="text"
                      size="small"
                      icon={<DownloadOutlined />}
                      onClick={() => onDownload?.(record.id, record.filename)}
                    >
                      Tải
                    </Button>
                    <Popconfirm
                      title="Xác nhận khôi phục dữ liệu"
                      description={RESTORE_CONFIRM}
                      onConfirm={() => onRestore?.(record.id)}
                      okText="Khôi phục"
                      cancelText="Hủy"
                      okButtonProps={{ danger: true }}
                    >
                      <Button
                        type="text"
                        size="small"
                        danger
                        icon={<CloudUploadOutlined />}
                        loading={restoring}
                      >
                        Restore
                      </Button>
                    </Popconfirm>
                  </>
                )}
                {canDelete && (
                  <Popconfirm
                    title="Bạn có chắc chắn muốn xóa backup này?"
                    onConfirm={() => onDelete?.(record.id)}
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
                <FileZipOutlined /> {record.filename || `backup_${record.id}.zip`}
              </span>
              <Tag color={statusInfo.color} style={{ margin: 0 }}>
                {statusInfo.text}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">{getDescriptionLabel(record)}</div>
            <div className="mnt-m-card-meta">
              <span>{formatFileSize(record.file_size)}</span>
              <span>
                {record.created_at
                  ? dayjs(record.created_at).format('DD/MM/YYYY HH:mm:ss')
                  : '—'}
              </span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default BackupMobileList
