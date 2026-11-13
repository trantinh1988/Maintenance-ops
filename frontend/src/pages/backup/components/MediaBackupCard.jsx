import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Progress, Space, Switch, Tooltip, Typography, message } from 'antd'
import { CloudSyncOutlined, PictureOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { StatusTag } from '../../../components/ui'

const { Text } = Typography

const formatBytes = (bytes) => {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = value / 1024
  let i = 0
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024
    i += 1
  }
  return `${size.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ${units[i]}`
}

const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')

/**
 * Sao lưu ảnh hiện trường, PDF, tài liệu (thư mục media) lên Google Drive — bản backup chỉ có database.
 * Dùng chung kết nối / thư mục của thẻ Google Drive; file đẩy vào thư mục con «media», chỉ file mới / đã đổi.
 * API: GET/PUT /backup-drive/media/, POST /backup-drive/media/sync/.
 */
const MediaBackupCard = ({ canEdit = true, driveReady = false }) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await api.get('/backup-drive/media/')
      setData(getResponseObject(response))
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const toggle = async (checked) => {
    setSaving(true)
    try {
      const response = await api.put('/backup-drive/media/', { is_active: checked })
      setData(getResponseObject(response))
      message.success(checked ? 'Đã bật sao lưu ảnh / file. Lần đầu có thể mất nhiều giờ.' : 'Đã tắt sao lưu ảnh / file')
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không lưu được')
    } finally {
      setSaving(false)
    }
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      await api.post('/backup-drive/media/sync/')
      message.success('Đã bắt đầu sao lưu. Số liệu cập nhật sau ít phút.')
      setTimeout(load, 8000)
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không bắt đầu được')
    } finally {
      setSyncing(false)
    }
  }

  if (!loading && data && data.available === false) {
    return (
      <Card className="fade-in glass" title={<Space size={8}><PictureOutlined /><span>Sao lưu ảnh &amp; file</span></Space>}>
        <Alert type="info" showIcon message="Cần cập nhật cơ sở dữ liệu (migrate) để dùng sao lưu ảnh / file." />
      </Card>
    )
  }

  const active = Boolean(data?.is_active)
  const total = data?.server_files || 0
  const synced = data?.synced_files || 0
  const percent = total ? Math.min(100, Math.floor((synced * 100) / total)) : 0
  const failed = data?.failed_files || 0

  let tag = <StatusTag tone="neutral">Đang tắt</StatusTag>
  if (active && failed) tag = <StatusTag tone="danger">{failed} file lỗi</StatusTag>
  else if (active && data?.last_run_at && data?.pending_files === 0) tag = <StatusTag tone="success">Đã đủ</StatusTag>
  else if (active) tag = <StatusTag tone="info">Đang đẩy</StatusTag>

  return (
    <Card
      className="fade-in glass"
      loading={loading}
      title={(
        <Space size={8} wrap>
          <PictureOutlined />
          <span>Sao lưu ảnh &amp; file</span>
          {tag}
        </Space>
      )}
      extra={(
        <Switch
          checked={active}
          loading={saving}
          disabled={!canEdit || (!active && !driveReady)}
          onChange={toggle}
          checkedChildren="Bật"
          unCheckedChildren="Tắt"
        />
      )}
    >
      <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
        Bản backup chỉ chứa dữ liệu. Ảnh hiện trường, PDF, tài liệu được đẩy riêng vào thư mục «media» trên
        Google Drive — chỉ file mới hoặc đã đổi, mỗi phút một lượt.
      </Text>
      {!driveReady && !active ? (
        <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Bật và kết nối Google Drive ở thẻ trên trước." />
      ) : null}
      {active && data?.last_error ? (
        <Alert type="error" showIcon style={{ marginBottom: 12 }} message={data.last_error} />
      ) : null}
      {data?.last_run_at ? (
        <>
          <Progress percent={percent} size="small" status={failed ? 'exception' : undefined} />
          <div className="bk-media-stats">
            <div>Trên Drive: <strong>{synced.toLocaleString('vi-VN')}</strong> / {total.toLocaleString('vi-VN')} file · {formatBytes(data.synced_bytes)} / {formatBytes(data.server_bytes)}</div>
            {data.pending_files ? <div>Còn chờ: {data.pending_files.toLocaleString('vi-VN')} file</div> : null}
            {data.deleted_kept ? <div>Đã xóa trên máy chủ, giữ trên Drive 30 ngày: {data.deleted_kept}</div> : null}
            <div>Lần chạy cuối: {formatTime(data.last_run_at)}</div>
          </div>
        </>
      ) : (
        active ? <Text type="secondary">Chưa chạy lần nào — đợi tối đa 1 phút.</Text> : null
      )}
      <div className="bk-card-footer">
        <Text type="secondary" style={{ fontSize: 12 }}>
          Khôi phục: <code>python manage.py restore_media_from_drive --apply</code>
        </Text>
        <Tooltip title="Sao lưu ngay">
          <Button icon={<CloudSyncOutlined />} loading={syncing} onClick={syncNow} disabled={!canEdit || !active} aria-label="Sao lưu ngay" />
        </Tooltip>
      </div>
    </Card>
  )
}

export default MediaBackupCard
