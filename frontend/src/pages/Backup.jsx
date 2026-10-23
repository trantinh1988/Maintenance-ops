import { useEffect, useState, useRef, useCallback } from 'react'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Drawer,
  Form,
  message,
  Popconfirm,
  Tooltip,
  Row,
  Col,
  Alert,
  Descriptions,
  Badge,
  Upload,
  Switch,
  Checkbox,
  TimePicker,
} from 'antd'
import { RowActions, StatCards, StatusTag } from '../components/ui'
import {
  DatabaseOutlined,
  DownloadOutlined,
  DeleteOutlined,
  PlusOutlined,
  CloudUploadOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileZipOutlined,
  HistoryOutlined,
  ScheduleOutlined,
  SaveOutlined,
  ReloadOutlined,
  CloudSyncOutlined,
} from '@ant-design/icons'
import api, { getResponseData, getResponseObject } from '../utils/api'
import dayjs from 'dayjs'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import { useModulePermission } from '../hooks/useModulePermission'
import useIsMobile from '../hooks/useIsMobile'
import BackupMobileList from './backup/components/mobile/BackupMobileList'
import DriveBackupCard from './backup/components/DriveBackupCard'
import DriveFilesDrawer from './backup/components/DriveFilesDrawer'
import './Maintenance/maintenance.css'

dayjs.extend(customParseFormat)

const WEEKDAY_OPTIONS = [
  { label: 'Thứ Hai', value: 0 },
  { label: 'Thứ Ba', value: 1 },
  { label: 'Thứ Tư', value: 2 },
  { label: 'Thứ Năm', value: 3 },
  { label: 'Thứ Sáu', value: 4 },
  { label: 'Thứ Bảy', value: 5 },
  { label: 'Chủ Nhật', value: 6 },
]

const parseAutoSettingsTime = (timeStr) => {
  if (!timeStr) return dayjs('02:00', 'HH:mm')
  const parsed = dayjs(timeStr, ['HH:mm:ss', 'HH:mm'], true)
  return parsed.isValid() ? parsed : dayjs('02:00', 'HH:mm')
}

const applyAutoSettingsToForm = (form, data) => {
  form.setFieldsValue({
    is_active: Boolean(data?.is_active),
    days_of_week: Array.isArray(data?.days_of_week) ? data.days_of_week : [0, 1, 2, 3, 4],
    time: parseAutoSettingsTime(data?.time),
  })
}

const getBackupDescriptionLabel = (record) => {
  if (record?.status === 'failed' && record?.description?.startsWith('Lỗi:')) {
    return record.description
  }
  if (record?.schedule) return 'Auto backup'
  return 'Manual backup'
}

/** Trạng thái bản backup → tông màu theo ý nghĩa */
const BACKUP_STATUS = {
  completed: { tone: 'success', text: 'Hoàn thành' },
  in_progress: { tone: 'info', text: 'Đang xử lý' },
  failed: { tone: 'danger', text: 'Thất bại' },
}

/** Trạng thái bản sao trên Google Drive */
const DRIVE_STATUS = {
  '': { tone: 'neutral', text: 'Chưa đẩy' },
  pending: { tone: 'warning', text: 'Chờ đẩy' },
  uploaded: { tone: 'success', text: 'Đã lên Drive' },
  failed: { tone: 'danger', text: 'Lỗi đẩy' },
  removed: { tone: 'neutral', text: 'Đã dọn trên Drive' },
}

const RESTORE_CONFIRM = (
  <div>
    <p style={{ marginBottom: 8, fontWeight: 'bold', color: 'var(--app-danger)' }}>
      ⚠️ Cảnh báo: Hành động này sẽ thay thế toàn bộ dữ liệu hiện tại!
    </p>
    <p style={{ marginBottom: 4 }}>• Dữ liệu hiện tại sẽ bị ghi đè</p>
    <p style={{ marginBottom: 4 }}>• Hãy đảm bảo bạn đã tạo backup dữ liệu hiện tại trước</p>
    <p style={{ marginBottom: 0 }}>• Server có thể cần khởi động lại sau khi restore</p>
    <p style={{ marginTop: 8, fontWeight: 'bold' }}>
      Bạn có chắc chắn muốn tiếp tục?
    </p>
  </div>
)

const Backup = () => {
  const isMobile = useIsMobile()
  const { canCreate, canDelete } = useModulePermission('system_backup')
  const [backups, setBackups] = useState([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoringFromFile, setRestoringFromFile] = useState(false)
  const [detailModalVisible, setDetailModalVisible] = useState(false)
  const [uploadModalVisible, setUploadModalVisible] = useState(false)
  const [selectedBackup, setSelectedBackup] = useState(null)
  const [uploadForm] = Form.useForm()
  const [autoSettings, setAutoSettings] = useState(null)
  const [autoSettingsLoading, setAutoSettingsLoading] = useState(false)
  const [autoSettingsSaving, setAutoSettingsSaving] = useState(false)
  const [autoForm] = Form.useForm()
  const [driveSettings, setDriveSettings] = useState(null)
  const [driveFilesOpen, setDriveFilesOpen] = useState(false)

  // Guard: tránh gọi fetchBackups() đồng thời nhiều lần (gây spam API)
  const fetchingRef = useRef(false)
  // AbortController ref: hủy request khi component unmount
  const abortControllerRef = useRef(null)

  useEffect(() => {
    fetchBackups()
    fetchAutoSettings()
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fetchBackups = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    abortControllerRef.current = new AbortController()
    try {
      setLoading(true)
      const response = await api.get('/backups/', {
        signal: abortControllerRef.current.signal,
      })
      const list = getResponseData(response) || []
      const sorted = [...list].sort((a, b) => {
        const tA = a.created_at ? new Date(a.created_at).getTime() : 0
        const tB = b.created_at ? new Date(b.created_at).getTime() : 0
        if (tB !== tA) return tB - tA
        return (b.id || 0) - (a.id || 0)
      })
      setBackups(sorted)
    } catch (error) {
      if (error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') return
      console.error('Error fetching backups:', error)
      message.error('Lỗi khi tải danh sách backup')
      setBackups([])
    } finally {
      setLoading(false)
      fetchingRef.current = false
    }
  }, [])

  const fetchAutoSettings = async () => {
    try {
      setAutoSettingsLoading(true)
      const response = await api.get('/backup-schedules/auto-settings/')
      const data = getResponseObject(response)
      if (!data) {
        message.error('Không đọc được cấu hình backup tự động')
        return
      }
      setAutoSettings(data)
      applyAutoSettingsToForm(autoForm, data)
    } catch (error) {
      console.error('Error fetching auto backup settings:', error)
      message.error('Lỗi khi tải cấu hình backup tự động')
    } finally {
      setAutoSettingsLoading(false)
    }
  }

  const handleSaveAutoSettings = async () => {
    try {
      const values = await autoForm.validateFields()
      setAutoSettingsSaving(true)
      const payload = {
        is_active: values.is_active,
        days_of_week: values.days_of_week || [],
        time: values.time ? values.time.format('HH:mm:ss') : '02:00:00',
      }
      const response = await api.put('/backup-schedules/auto-settings/', payload)
      const data = getResponseObject(response)
      if (!data) {
        message.error('Lưu thành công nhưng không đọc được phản hồi từ server')
        return
      }
      setAutoSettings(data)
      applyAutoSettingsToForm(autoForm, data)
      message.success('Đã lưu cấu hình backup tự động')
    } catch (error) {
      if (error?.errorFields) return
      console.error('Error saving auto backup settings:', error)
      const detail = error.response?.data?.days_of_week?.[0]
        || error.response?.data?.detail
        || 'Lỗi khi lưu cấu hình backup tự động'
      message.error(detail)
    } finally {
      setAutoSettingsSaving(false)
    }
  }

  const handleCreateBackup = async () => {
    try {
      setCreating(true)
      const response = await api.post('/backups/create_backup/')
      const data = response.data && typeof response.data === 'object' && !Array.isArray(response.data)
        ? response.data
        : getResponseData(response)
      // 202 Accepted: backup chạy nền, poll đến khi completed/failed
      if (response.status === 202 && data?.id) {
        message.loading('Backup đang được tạo...', 0)
        const pollInterval = 2000
        const maxAttempts = 300 // ~10 phút
        let attempts = 0
        const checkStatus = async () => {
          try {
            const res = await api.get(`/backups/${data.id}/`)
            const b = res.data?.id ? res.data : getResponseData(res)
            if (b?.status === 'completed') {
              message.destroy()
              message.success('Tạo backup thành công!')
              await fetchBackups()
              return
            }
            if (b?.status === 'failed') {
              message.destroy()
              message.error(b?.description || 'Tạo backup thất bại')
              await fetchBackups()
              return
            }
          } catch (e) {
            message.destroy()
            message.error('Lỗi khi kiểm tra trạng thái backup')
            await fetchBackups()
            return
          }
          attempts++
          if (attempts < maxAttempts) setTimeout(checkStatus, pollInterval)
          else {
            message.destroy()
            message.warning('Backup đang xử lý. Vui lòng làm mới danh sách sau.')
            await fetchBackups()
          }
        }
        setTimeout(checkStatus, pollInterval)
        setBackups((prev) => {
          const merged = [data, ...prev.filter((b) => b.id !== data.id)]
          return merged.sort((a, b) => {
            const tA = a.created_at ? new Date(a.created_at).getTime() : 0
            const tB = b.created_at ? new Date(b.created_at).getTime() : 0
            if (tB !== tA) return tB - tA
            return (b.id || 0) - (a.id || 0)
          })
        })
      } else {
        message.success('Tạo backup thành công!')
        if (data?.id) {
          setBackups((prev) => {
            const merged = [data, ...prev.filter((b) => b.id !== data.id)]
            return merged.sort((a, b) => {
              const tA = a.created_at ? new Date(a.created_at).getTime() : 0
              const tB = b.created_at ? new Date(b.created_at).getTime() : 0
              if (tB !== tA) return tB - tA
              return (b.id || 0) - (a.id || 0)
            })
          })
        }
        await fetchBackups()
      }
    } catch (error) {
      console.error('Error creating backup:', error)
      message.error(error.response?.data?.detail || 'Lỗi khi tạo backup')
    } finally {
      setCreating(false)
    }
  }

  const handleRestore = async (backupId) => {
    try {
      setRestoring(true)
      const response = await api.post(`/backups/${backupId}/restore/`)
      const data = getResponseData(response)
      const detail = data?.detail || response.data?.detail || 'Khôi phục dữ liệu thành công!'

      message.success(detail, 5)

      if (detail.includes('khởi động lại server') || detail.includes('restart')) {
        message.warning('Vui lòng khởi động lại server để áp dụng thay đổi!', 8)
      }

      fetchBackups()
    } catch (error) {
      console.error('Error restoring backup:', error)
      const errorMsg = error.response?.data?.detail || 'Lỗi khi khôi phục dữ liệu'
      message.error(errorMsg, 5)
    } finally {
      setRestoring(false)
    }
  }

  const handleRestoreFromFile = async (file) => {
    try {
      setRestoringFromFile(true)

      if (!file) {
        message.error('Vui lòng chọn file backup')
        return
      }

      if (!file.name || !file.name.toLowerCase().endsWith('.zip')) {
        message.error('File phải có định dạng .zip')
        return
      }

      const formData = new FormData()
      formData.append('file', file)

      const response = await api.post('/backups/restore_from_file/', formData, {
        headers: {
          'Content-Type': undefined,
        },
      })

      const data = response.data
      const detail = data?.detail || 'Khôi phục dữ liệu từ file thành công!'

      message.success(detail, 5)

      if (detail.includes('khởi động lại server') || detail.includes('restart')) {
        message.warning('Vui lòng khởi động lại server để áp dụng thay đổi!', 8)
      }

      setUploadModalVisible(false)
      uploadForm.resetFields()
      fetchBackups()
    } catch (error) {
      console.error('[RESTORE] Error restoring from file:', error)
      const errorMsg = error.response?.data?.detail || error.response?.data?.message || error.message || 'Lỗi khi khôi phục dữ liệu từ file'
      message.error(errorMsg, 5)
    } finally {
      setRestoringFromFile(false)
    }
  }

  const handleDelete = async (backupId) => {
    try {
      await api.delete(`/backups/${backupId}/`)
      message.success('Xóa backup thành công!')
      fetchBackups()
    } catch (error) {
      console.error('Error deleting backup:', error)
      message.error('Lỗi khi xóa backup')
    }
  }

  const handleDownload = async (backupId, filename) => {
    try {
      const response = await api.get(`/backups/${backupId}/download/`, {
        responseType: 'blob',
      })
      const url = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', filename || `backup_${backupId}.zip`)
      document.body.appendChild(link)
      link.click()
      link.remove()
      message.success('Tải backup thành công!')
    } catch (error) {
      console.error('Error downloading backup:', error)
      message.error('Lỗi khi tải backup')
    }
  }

  const handleViewDetail = async (backupId) => {
    try {
      const response = await api.get(`/backups/${backupId}/`)
      setSelectedBackup(getResponseObject(response))
      setDetailModalVisible(true)
    } catch (error) {
      console.error('Error fetching backup detail:', error)
      message.error('Lỗi khi tải thông tin backup')
    }
  }

  const getStatusTag = (status) => {
    const meta = BACKUP_STATUS[status] || { tone: 'neutral', text: status }
    return <StatusTag tone={meta.tone}>{meta.text}</StatusTag>
  }

  const getDriveTag = (record) => {
    const meta = DRIVE_STATUS[record.drive_status || ''] || DRIVE_STATUS['']
    const tag = <StatusTag tone={meta.tone}>{meta.text}</StatusTag>
    const hint = record.drive_status === 'failed'
      ? record.drive_error
      : record.drive_uploaded_at ? `Lên Drive lúc ${dayjs(record.drive_uploaded_at).format('HH:mm DD/MM/YYYY')}` : ''
    return hint ? <Tooltip title={hint}>{tag}</Tooltip> : tag
  }

  const driveReady = Boolean(driveSettings?.is_active && driveSettings?.last_check_ok)

  const handleDriveUpload = async (backupId) => {
    try {
      const response = await api.post(`/backup-drive/upload/${backupId}/`)
      message.success(response?.data?.detail || 'Đang đẩy lên Google Drive')
      setTimeout(fetchBackups, 5000)
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không đẩy được lên Google Drive')
    }
  }

  const getStats = () => {
    const total = backups.length
    const completed = backups.filter(b => b.status === 'completed').length
    const totalSize = backups.reduce((sum, b) => sum + (b.file_size || 0), 0)
    const latestBackup = backups.length > 0 ? backups[0] : null

    return { total, completed, totalSize, latestBackup }
  }

  const stats = getStats()

  const formatFileSize = (bytes) => {
    if (!bytes) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i]
  }

  const columns = [
    {
      title: 'Tên file',
      dataIndex: 'filename',
      key: 'filename',
      render: (text, record) => (
        <Space>
          <FileZipOutlined />
          <span>{text || `backup_${record.id}.zip`}</span>
        </Space>
      ),
    },
    {
      title: 'Kích thước',
      dataIndex: 'file_size',
      key: 'file_size',
      render: (size) => formatFileSize(size),
    },
    {
      title: 'Ngày tạo',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY HH:mm:ss') : '-',
      sorter: (a, b) => {
        const dateA = a.created_at ? dayjs(a.created_at).unix() : 0
        const dateB = b.created_at ? dayjs(b.created_at).unix() : 0
        return dateB - dateA
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status) => getStatusTag(status),
    },
    {
      title: 'Google Drive',
      key: 'drive',
      width: 140,
      render: (_, record) => (record.id && record.status === 'completed' ? getDriveTag(record) : '—'),
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      render: (_, record) => getBackupDescriptionLabel(record),
      ellipsis: true,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 140,
      align: 'center',
      render: (_, record) => {
        const completed = record.status === 'completed'
        return (
          <RowActions
            actions={[
              { key: 'detail', label: 'Chi tiết', icon: <HistoryOutlined />, hidden: !record.id, onClick: () => handleViewDetail(record.id) },
              { key: 'download', label: 'Tải xuống', icon: <DownloadOutlined />, hidden: !completed || !record.id, onClick: () => handleDownload(record.id, record.filename) },
              {
                key: 'drive',
                label: 'Đẩy lên Drive',
                icon: <CloudSyncOutlined />,
                hidden: !completed || !record.id || !driveReady || record.drive_status === 'uploaded',
                onClick: () => handleDriveUpload(record.id),
              },
              {
                key: 'restore',
                label: 'Khôi phục',
                icon: <CloudUploadOutlined />,
                danger: true,
                hidden: !completed || !record.id,
                disabled: restoring,
                confirm: 'Xác nhận khôi phục dữ liệu',
                description: RESTORE_CONFIRM,
                okText: 'Khôi phục',
                onClick: () => handleRestore(record.id),
              },
              {
                key: 'delete',
                label: 'Xóa',
                icon: <DeleteOutlined />,
                danger: true,
                hidden: !canDelete || !record.id,
                confirm: 'Bạn có chắc chắn muốn xóa backup này?',
                onClick: () => handleDelete(record.id),
              },
            ]}
          />
        )
      },
    },
  ]

  // Khung card: bo góc/viền lấy từ CSS chung (.app-layout-content .ant-card.glass)
  const cardStyle = {}

  const statCards = [
    { key: 'total', label: 'Tổng số backup', value: stats.total, tone: 'info', icon: <DatabaseOutlined /> },
    { key: 'completed', label: 'Backup thành công', value: stats.completed, tone: 'success', icon: <CheckCircleOutlined /> },
    { key: 'size', label: 'Tổng dung lượng', value: formatFileSize(stats.totalSize), tone: 'neutral', icon: <FileZipOutlined /> },
    {
      key: 'latest',
      label: 'Backup gần nhất',
      value: stats.latestBackup ? dayjs(stats.latestBackup.created_at).format('DD/MM/YYYY') : 'Chưa có',
      // Chưa có bản backup nào → cần chú ý
      tone: stats.latestBackup ? 'neutral' : 'warning',
      icon: <ClockCircleOutlined />,
    },
  ]

  const closeDetail = () => {
    setDetailModalVisible(false)
    setSelectedBackup(null)
  }

  const closeUpload = () => {
    setUploadModalVisible(false)
    uploadForm.resetFields()
  }

  const detailContent = selectedBackup && (
    <Descriptions bordered column={1} size={isMobile ? 'small' : 'middle'}>
      <Descriptions.Item label="Tên file">
        {selectedBackup.filename || `backup_${selectedBackup.id}.zip`}
      </Descriptions.Item>
      <Descriptions.Item label="Kích thước">
        {formatFileSize(selectedBackup.file_size)}
      </Descriptions.Item>
      <Descriptions.Item label="Ngày tạo">
        {selectedBackup.created_at
          ? dayjs(selectedBackup.created_at).format('DD/MM/YYYY HH:mm:ss')
          : '-'}
      </Descriptions.Item>
      <Descriptions.Item label="Trạng thái">
        {getStatusTag(selectedBackup.status)}
      </Descriptions.Item>
      <Descriptions.Item label="Mô tả">
        {getBackupDescriptionLabel(selectedBackup)}
      </Descriptions.Item>
      {selectedBackup.status === 'completed' && (
        <Descriptions.Item label="Thao tác">
          <Space wrap>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              onClick={() =>
                handleDownload(selectedBackup.id, selectedBackup.filename)
              }
            >
              Tải xuống
            </Button>
            <Popconfirm
              title="Xác nhận khôi phục dữ liệu"
              description={RESTORE_CONFIRM}
              onConfirm={() => handleRestore(selectedBackup.id)}
              okText="Khôi phục"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              width={400}
            >
              <Button
                danger
                icon={<CloudUploadOutlined />}
                loading={restoring}
              >
                Khôi phục
              </Button>
            </Popconfirm>
          </Space>
        </Descriptions.Item>
      )}
    </Descriptions>
  )

  const uploadFormContent = (
    <>
      <Alert
        message="Lưu ý quan trọng"
        description={
          <div>
            <p style={{ marginBottom: 8, fontWeight: 'bold', color: 'var(--app-danger)' }}>
              ⚠️ Cảnh báo: Hành động này sẽ thay thế toàn bộ dữ liệu hiện tại!
            </p>
            <p style={{ marginBottom: 4 }}>• Dữ liệu hiện tại sẽ bị ghi đè</p>
            <p style={{ marginBottom: 4 }}>• Hãy đảm bảo bạn đã tạo backup dữ liệu hiện tại trước</p>
            <p style={{ marginBottom: 4 }}>• File phải có định dạng .zip</p>
            <p style={{ marginBottom: 0 }}>• Server có thể cần khởi động lại sau khi restore</p>
          </div>
        }
        type="warning"
        showIcon
        style={{ marginBottom: 24 }}
      />

      <Form
        form={uploadForm}
        layout="vertical"
        onFinish={(values) => {
          const fileList = values.file || []
          if (fileList.length === 0) {
            message.error('Vui lòng chọn file backup')
            return
          }

          const file = fileList[0]?.originFileObj || fileList[0]
          if (file) {
            handleRestoreFromFile(file)
          } else {
            message.error('Không thể đọc file. Vui lòng thử lại.')
          }
        }}
      >
        <Form.Item
          name="file"
          label="Chọn file backup (.zip)"
          rules={[
            {
              required: true,
              message: 'Vui lòng chọn file backup',
            },
            {
              validator: (_, value) => {
                if (!value || value.length === 0) {
                  return Promise.reject('Vui lòng chọn file backup')
                }
                const file = value[0]?.originFileObj || value[0]
                if (file && file.name && !file.name.toLowerCase().endsWith('.zip')) {
                  return Promise.reject('File phải có định dạng .zip')
                }
                return Promise.resolve()
              },
            },
          ]}
          valuePropName="fileList"
          getValueFromEvent={(e) => {
            if (Array.isArray(e)) {
              return e
            }
            return e?.fileList || []
          }}
        >
          <Upload
            accept=".zip"
            maxCount={1}
            beforeUpload={() => false}
          >
            <Button icon={<CloudUploadOutlined />}>Chọn file</Button>
          </Upload>
        </Form.Item>

        <Form.Item>
          <Space wrap>
            <Button
              type="primary"
              danger
              icon={<CloudUploadOutlined />}
              htmlType="submit"
              loading={restoringFromFile}
            >
              Khôi phục từ File
            </Button>
            <Button onClick={closeUpload}>
              Hủy
            </Button>
          </Space>
        </Form.Item>
      </Form>
    </>
  )

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {isMobile ? (
        <div className="mnt-m-toolbar" style={{ marginBottom: 16 }}>
          <div className="mnt-m-toolbar-row">
            {canCreate && (
              <Tooltip title="Tạo Backup">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={handleCreateBackup}
                  loading={creating}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Tạo Backup"
                />
              </Tooltip>
            )}
            <Tooltip title="Restore từ File">
              <Button
                icon={<CloudUploadOutlined />}
                onClick={() => setUploadModalVisible(true)}
                className="mnt-m-btn-icon mnt-m-btn-print"
                aria-label="Restore từ File"
              />
            </Tooltip>
            <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
              <Tooltip title="Làm mới">
                <Button
                  icon={<ReloadOutlined />}
                  onClick={fetchBackups}
                  loading={loading}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
            </div>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            flexWrap: 'wrap',
            marginBottom: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'rgba(0,0,0,0.88)' }}>
              Quản lý Backup
            </div>
            <div style={{ fontSize: 13, color: 'rgba(0,0,0,0.45)', marginTop: 2 }}>
              Sao lưu thủ công, khôi phục và cấu hình lịch tự động
            </div>
          </div>
          <Space wrap>
            {canCreate && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleCreateBackup}
                loading={creating}
              >
                Tạo Backup
              </Button>
            )}
            <Button
              icon={<CloudUploadOutlined />}
              onClick={() => setUploadModalVisible(true)}
            >
              Restore từ File
            </Button>
          </Space>
        </div>
      )}

      <StatCards items={statCards} />

      <Card
        className="fade-in glass"
        style={{ ...cardStyle, marginBottom: 16 }}
        loading={autoSettingsLoading}
        title={
          <Space size="middle" wrap>
            <ScheduleOutlined />
            <span style={{ fontWeight: 600 }}>Backup tự động</span>
            {autoSettings?.is_active ? (
              <Badge status="processing" text="Đang bật" />
            ) : (
              <Badge status="default" text="Đang tắt" />
            )}
          </Space>
        }
        extra={
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={autoSettingsSaving}
            onClick={handleSaveAutoSettings}
            size={isMobile ? 'small' : 'middle'}
          >
            {isMobile ? 'Lưu' : 'Lưu cấu hình'}
          </Button>
        }
      >
        <Form form={autoForm} layout="vertical">
          <Row gutter={[24, 8]}>
            <Col xs={24} sm={12} md={6}>
              <Form.Item
                name="is_active"
                label="Bật backup tự động"
                valuePropName="checked"
              >
                <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item
                name="time"
                label="Giờ chạy trong ngày"
                rules={[{ required: true, message: 'Vui lòng chọn giờ' }]}
              >
                <TimePicker format="HH:mm" style={{ width: '100%' }} minuteStep={5} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label="Lần chạy cuối">
                <div style={{ lineHeight: '32px', color: 'rgba(0,0,0,0.65)' }}>
                  {autoSettings?.last_run
                    ? dayjs(autoSettings.last_run).format('DD/MM/YYYY HH:mm')
                    : 'Chưa có'}
                </div>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label="Lần chạy tiếp theo">
                <div style={{ lineHeight: '32px', color: 'rgba(0,0,0,0.65)' }}>
                  {autoSettings?.is_active && autoSettings?.next_run
                    ? dayjs(autoSettings.next_run).format('DD/MM/YYYY HH:mm')
                    : autoSettings?.is_active
                      ? 'Đang tính...'
                      : '—'}
                </div>
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="days_of_week"
            label="Ngày trong tuần"
            style={{ marginBottom: 16 }}
            rules={[
              {
                validator: (_, value) => {
                  const isActive = autoForm.getFieldValue('is_active')
                  if (isActive && (!value || value.length === 0)) {
                    return Promise.reject('Vui lòng chọn ít nhất một ngày')
                  }
                  return Promise.resolve()
                },
              },
            ]}
          >
            <Checkbox.Group
              options={WEEKDAY_OPTIONS}
              style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}
            />
          </Form.Item>
        </Form>

        <Alert
          type="info"
          showIcon
          message="Máy chủ chỉ giữ tối đa 5 file backup gần nhất (auto và manual gộp chung), file cũ hơn tự xóa. Bật Google Drive bên dưới để giữ bản sao lâu hơn ngoài máy chủ."
        />
      </Card>

      <DriveBackupCard
        onOpenFiles={() => setDriveFilesOpen(true)}
        onSynced={fetchBackups}
        onSettingsChange={setDriveSettings}
      />

      <Card
        className="fade-in glass"
        style={cardStyle}
        title={
          <Space>
            <FileZipOutlined />
            <span style={{ fontWeight: 600 }}>Danh sách backup</span>
          </Space>
        }
        styles={{ body: { padding: isMobile ? '12px' : '0 0 8px' } }}
      >
        {isMobile ? (
          <BackupMobileList
            items={backups}
            loading={loading}
            restoring={restoring}
            canDelete={canDelete}
            onViewDetail={handleViewDetail}
            onDownload={handleDownload}
            onRestore={handleRestore}
            onDelete={handleDelete}
            driveReady={driveReady}
            onDriveUpload={handleDriveUpload}
          />
        ) : (
          <Table
            columns={columns}
            dataSource={backups}
            loading={loading}
            rowKey="id"
            pagination={{
              pageSize: 10,
              showSizeChanger: true,
              showTotal: (total) => `Tổng ${total} backup`,
            }}
          />
        )}
      </Card>

      {isMobile ? (
        <Drawer
          title="Chi tiết Backup"
          open={detailModalVisible}
          onClose={closeDetail}
          width="100%"
          className="mnt-form-drawer"
          destroyOnClose
        >
          {detailContent}
        </Drawer>
      ) : (
        <Modal
          title="Chi tiết Backup"
          open={detailModalVisible}
          onCancel={closeDetail}
          footer={null}
          width={700}
        >
          {detailContent}
        </Modal>
      )}

      {isMobile ? (
        <Drawer
          title="Khôi phục từ File Backup"
          open={uploadModalVisible}
          onClose={closeUpload}
          width="100%"
          className="mnt-form-drawer"
          destroyOnClose
        >
          {uploadFormContent}
        </Drawer>
      ) : (
        <Modal
          title="Khôi phục từ File Backup"
          open={uploadModalVisible}
          onCancel={closeUpload}
          footer={null}
          width={600}
        >
          {uploadFormContent}
        </Modal>
      )}
      <DriveFilesDrawer
        open={driveFilesOpen}
        onClose={() => setDriveFilesOpen(false)}
        onDownloaded={fetchBackups}
      />
    </div>
  )
}

export default Backup
