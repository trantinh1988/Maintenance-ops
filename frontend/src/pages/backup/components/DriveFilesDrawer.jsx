import { useCallback, useEffect, useState } from 'react'
import { Alert, Drawer, Table, message } from 'antd'
import { CloudDownloadOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import useIsMobile from '../../../hooks/useIsMobile'
import { PageToolbar, ReloadButton, RowActions, StatusTag } from '../../../components/ui'

const formatSize = (bytes) => {
  const value = Number(bytes)
  if (!value) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)))
  return `${Math.round((value / 1024 ** index) * 100) / 100} ${units[index]}`
}

/**
 * Danh sách bản backup đang có trên Google Drive.
 * "Tải về máy chủ" đưa bản đó vào danh sách backup để khôi phục bằng nút Khôi phục quen thuộc.
 */
const DriveFilesDrawer = ({ open, onClose, onDownloaded, canEdit = true }) => {
  const isMobile = useIsMobile()
  const [loading, setLoading] = useState(false)
  const [files, setFiles] = useState([])
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api.get('/backup-drive/files/')
      setFiles(getResponseObject(response)?.results || [])
    } catch (err) {
      setError(err?.response?.data?.detail || 'Không đọc được danh sách trên Google Drive')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  const download = async (row) => {
    setBusyId(row.id)
    try {
      const response = await api.post(`/backup-drive/files/${row.id}/download/`)
      const data = getResponseObject(response)
      message.success(data?.downloaded
        ? 'Đã tải về máy chủ. Bản này đã có trong danh sách backup để khôi phục.'
        : 'Bản này đã có sẵn trên máy chủ')
      onDownloaded?.()
      load()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không tải được từ Google Drive')
    } finally {
      setBusyId('')
    }
  }

  const columns = [
    { title: 'Tên file', dataIndex: 'name', ellipsis: true },
    { title: 'Kích thước', dataIndex: 'size', width: 110, render: formatSize },
    {
      title: 'Ngày lên Drive',
      dataIndex: 'created_time',
      width: 150,
      render: (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—'),
    },
    {
      title: 'Trên máy chủ',
      dataIndex: 'on_server',
      width: 120,
      render: (value) => (value
        ? <StatusTag tone="success">Có</StatusTag>
        : <StatusTag tone="neutral">Không</StatusTag>),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 90,
      align: 'center',
      render: (_, row) => (
        <RowActions
          actions={[{
            key: 'download',
            label: 'Tải về máy chủ',
            icon: <CloudDownloadOutlined />,
            hidden: !canEdit || row.on_server,
            disabled: Boolean(busyId),
            onClick: () => download(row),
          }]}
        />
      ),
    },
  ]

  return (
    <Drawer open={open} onClose={onClose} title="Bản backup trên Google Drive" width={isMobile ? '100%' : 760}>
      <PageToolbar
        left={<span>Mới nhất ở trên. Muốn khôi phục bản chưa có trên máy chủ: tải về rồi bấm Khôi phục ở danh sách backup.</span>}
        right={<ReloadButton onClick={load} loading={loading} />}
      />
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table
        rowKey="id"
        size="small"
        loading={loading || Boolean(busyId)}
        columns={columns}
        dataSource={files}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 620 }}
        locale={{ emptyText: 'Chưa có bản nào trên Drive' }}
      />
    </Drawer>
  )
}

export default DriveFilesDrawer
