import { Button, Empty, Popconfirm } from 'antd'
import {
  CloudSyncOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileZipOutlined,
  HistoryOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { StatusTag } from '../../../../components/ui'
import { TONE } from '../../../../theme'

const STATUS_MAP = {
  completed: { tone: 'success', text: 'Hoàn thành' },
  in_progress: { tone: 'info', text: 'Đang xử lý' },
  failed: { tone: 'danger', text: 'Thất bại' },
}

const DRIVE_MAP = {
  '': { tone: 'neutral', text: 'Chưa lên Drive' },
  pending: { tone: 'warning', text: 'Chờ đẩy Drive' },
  uploaded: { tone: 'success', text: 'Đã lên Drive' },
  failed: { tone: 'danger', text: 'Lỗi đẩy Drive' },
  removed: { tone: 'neutral', text: 'Đã dọn trên Drive' },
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
    <p style={{ marginBottom: 8, fontWeight: 'bold', color: 'var(--app-danger)' }}>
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
  driveReady = false,
  onDriveUpload,
}) => {
  if (!loading && !items.length) {
    return <Empty description="Chưa có backup nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const statusInfo = STATUS_MAP[record.status] || { tone: 'neutral', text: record.status }
        const completed = record.status === 'completed'
        const drive = DRIVE_MAP[record.drive_status || ''] || DRIVE_MAP['']

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={(TONE[statusInfo.tone] || TONE.neutral).color}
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
                    {driveReady && record.id && record.drive_status !== 'uploaded' && (
                      <Button
                        type="text"
                        size="small"
                        icon={<CloudSyncOutlined />}
                        onClick={() => onDriveUpload?.(record.id)}
                      >
                        Lên Drive
                      </Button>
                    )}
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
              <StatusTag tone={statusInfo.tone} style={{ margin: 0 }}>
                {statusInfo.text}
              </StatusTag>
            </div>
            <div className="mnt-m-card-subtitle">
              {getDescriptionLabel(record)}
              {completed && record.id ? (
                <StatusTag tone={drive.tone} style={{ marginLeft: 8 }}>{drive.text}</StatusTag>
              ) : null}
            </div>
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
