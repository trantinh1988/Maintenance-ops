import { useEffect, useState, useRef, useCallback } from 'react'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Input,
  message,
  Popconfirm,
  Tooltip,
  Row,
  Col,
  Statistic,
  Progress,
  Alert,
  Descriptions,
  Badge,
  Upload,
  Switch,
  Checkbox,
  TimePicker,
  Divider,
} from 'antd'
import {
  DatabaseOutlined,
  DownloadOutlined,
  DeleteOutlined,
  PlusOutlined,
  CloudDownloadOutlined,
  CloudUploadOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  FileZipOutlined,
  HistoryOutlined,
  ScheduleOutlined,
  SaveOutlined,
} from '@ant-design/icons'
import api, { getResponseData, getResponseObject } from '../utils/api'
import dayjs from 'dayjs'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import { useModulePermission } from '../hooks/useModulePermission'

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

const Backup = () => {
  const { canCreate, canDelete } = useModulePermission('system_backup')
  const [backups, setBackups] = useState([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [restoringFromFile, setRestoringFromFile] = useState(false)
  const [detailModalVisible, setDetailModalVisible] = useState(false)
  const [uploadModalVisible, setUploadModalVisible] = useState(false)
  const [selectedBackup, setSelectedBackup] = useState(null)
  const [form] = Form.useForm()
  const [uploadForm] = Form.useForm()
  const [autoSettings, setAutoSettings] = useState(null)
  const [autoSettingsLoading, setAutoSettingsLoading] = useState(false)
  const [autoSettingsSaving, setAutoSettingsSaving] = useState(false)
  const [autoForm] = Form.useForm()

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
      
      // Nếu restore SQLite database, cảnh báo cần restart server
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
      
      // Kiểm tra file hợp lệ
      if (!file) {
        message.error('Vui lòng chọn file backup')
        return
      }
      
      console.log('[RESTORE] File object:', file)
      console.log('[RESTORE] File name:', file.name)
      console.log('[RESTORE] File size:', file.size)
      console.log('[RESTORE] File type:', file.type)
      
      // Kiểm tra định dạng file
      if (!file.name || !file.name.toLowerCase().endsWith('.zip')) {
        message.error('File phải có định dạng .zip')
        return
      }
      
      const formData = new FormData()
      formData.append('file', file)
      
      // Debug: Kiểm tra FormData
      console.log('[RESTORE] FormData created')
      for (let pair of formData.entries()) {
        console.log('[RESTORE] FormData entry:', pair[0], pair[1])
      }
      
      // KHÔNG set Content-Type header - axios sẽ tự động set với boundary phù hợp
      console.log('[RESTORE] Sending request to /backups/restore_from_file/')
      const response = await api.post('/backups/restore_from_file/', formData, {
        headers: {
          // Xóa Content-Type để axios tự động set multipart/form-data với boundary
          'Content-Type': undefined,
        },
        onUploadProgress: (progressEvent) => {
          const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total)
          console.log('[RESTORE] Upload progress:', percentCompleted + '%')
        }
      })
      
      console.log('[RESTORE] Response received:', response)
      const data = response.data
      const detail = data?.detail || 'Khôi phục dữ liệu từ file thành công!'
      
      message.success(detail, 5)
      
      // Nếu restore SQLite database, cảnh báo cần restart server
      if (detail.includes('khởi động lại server') || detail.includes('restart')) {
        message.warning('Vui lòng khởi động lại server để áp dụng thay đổi!', 8)
      }
      
      setUploadModalVisible(false)
      uploadForm.resetFields()
      fetchBackups()
    } catch (error) {
      console.error('[RESTORE] Error restoring from file:', error)
      console.error('[RESTORE] Error response:', error.response)
      console.error('[RESTORE] Error data:', error.response?.data)
      console.error('[RESTORE] Error status:', error.response?.status)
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
    const statusMap = {
      completed: { color: 'success', text: 'Hoàn thành' },
      in_progress: { color: 'processing', text: 'Đang xử lý' },
      failed: { color: 'error', text: 'Thất bại' },
    }
    const statusInfo = statusMap[status] || { color: 'default', text: status }
    return <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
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
          <FileZipOutlined style={{ color: '#1890ff' }} />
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
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      render: (_, record) => getBackupDescriptionLabel(record),
      ellipsis: true,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 200,
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Chi tiết">
            <Button
              type="link"
              icon={<HistoryOutlined />}
              onClick={() => handleViewDetail(record.id)}
              size="small"
            />
          </Tooltip>
          {record.status === 'completed' && (
            <>
              <Tooltip title="Tải xuống">
                <Button
                  type="link"
                  icon={<DownloadOutlined />}
                  onClick={() => handleDownload(record.id, record.filename)}
                  size="small"
                />
              </Tooltip>
              <Popconfirm
                title="Xác nhận khôi phục dữ liệu"
                description={
                  <div>
                    <p style={{ marginBottom: 8, fontWeight: 'bold', color: '#ff4d4f' }}>
                      ⚠️ Cảnh báo: Hành động này sẽ thay thế toàn bộ dữ liệu hiện tại!
                    </p>
                    <p style={{ marginBottom: 4 }}>• Dữ liệu hiện tại sẽ bị ghi đè</p>
                    <p style={{ marginBottom: 4 }}>• Hãy đảm bảo bạn đã tạo backup dữ liệu hiện tại trước</p>
                    <p style={{ marginBottom: 0 }}>• Server có thể cần khởi động lại sau khi restore</p>
                    <p style={{ marginTop: 8, fontWeight: 'bold' }}>
                      Bạn có chắc chắn muốn tiếp tục?
                    </p>
                  </div>
                }
                onConfirm={() => handleRestore(record.id)}
                okText="Khôi phục"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                width={400}
              >
                <Tooltip title="Khôi phục">
                  <Button
                    type="link"
                    icon={<CloudUploadOutlined />}
                    loading={restoring}
                    size="small"
                    danger
                  />
                </Tooltip>
              </Popconfirm>
            </>
          )}
          {canDelete && (
            <Popconfirm
              title="Bạn có chắc chắn muốn xóa backup này?"
              onConfirm={() => handleDelete(record.id)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Tooltip title="Xóa">
                <Button
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  size="small"
                />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Backup tự động */}
      <Card
        className="fade-in glass"
        styles={{
          header: { width: '100%', padding: '16px 24px' },
          title: { flex: 1, margin: 0, padding: 0, fontSize: 14, fontWeight: 'normal', lineHeight: 1 },
        }}
        title={
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              gap: 16,
              flexWrap: 'nowrap',
            }}
          >
            <Space align="center" size="middle" style={{ flexWrap: 'nowrap' }}>
              <ScheduleOutlined style={{ color: '#722ed1', fontSize: 16 }} />
              <span style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>Backup tự động</span>
              {autoSettings?.is_active && (
                <Badge status="processing" text="Đang bật" style={{ whiteSpace: 'nowrap' }} />
              )}
              <Button
                type="primary"
                size="middle"
                icon={<SaveOutlined />}
                loading={autoSettingsSaving}
                onClick={handleSaveAutoSettings}
              >
                Lưu cấu hình
              </Button>
            </Space>
            <Space align="center" size="middle" style={{ flexWrap: 'nowrap', flexShrink: 0 }}>
              {canCreate && (
                <Button
                  type="primary"
                  size="middle"
                  icon={<PlusOutlined />}
                  onClick={handleCreateBackup}
                  loading={creating}
                >
                  Tạo Backup
                </Button>
              )}
              <Button
                size="middle"
                icon={<CloudUploadOutlined />}
                onClick={() => setUploadModalVisible(true)}
              >
                Restore từ File
              </Button>
            </Space>
          </div>
        }
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
          marginBottom: 24,
        }}
        loading={autoSettingsLoading}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Hệ thống chỉ giữ tối đa 5 file backup gần nhất (auto và manual gộp chung). File cũ hơn sẽ bị xóa tự động."
        />
        <Form form={autoForm} layout="vertical">
          <Row gutter={[24, 0]} align="middle">
            <Col xs={24} md={8}>
              <Form.Item
                name="is_active"
                label="Bật backup tự động"
                valuePropName="checked"
              >
                <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item
                name="time"
                label="Giờ chạy backup trong ngày"
                rules={[{ required: true, message: 'Vui lòng chọn giờ' }]}
              >
                <TimePicker format="HH:mm" style={{ width: '100%' }} minuteStep={5} />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Descriptions column={1} size="small">
                <Descriptions.Item label="Lần chạy cuối">
                  {autoSettings?.last_run
                    ? dayjs(autoSettings.last_run).format('DD/MM/YYYY HH:mm')
                    : 'Chưa có'}
                </Descriptions.Item>
                <Descriptions.Item label="Lần chạy tiếp theo">
                  {autoSettings?.is_active && autoSettings?.next_run
                    ? dayjs(autoSettings.next_run).format('DD/MM/YYYY HH:mm')
                    : autoSettings?.is_active ? 'Đang tính...' : '—'}
                </Descriptions.Item>
              </Descriptions>
            </Col>
          </Row>
          <Divider style={{ margin: '8px 0 16px' }} />
          <Form.Item
            name="days_of_week"
            label="Chọn ngày trong tuần"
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
            <Checkbox.Group options={WEEKDAY_OPTIONS} />
          </Form.Item>
        </Form>
      </Card>

      {/* Statistics */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #1890ff',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            styles={{ body: { padding: '12px 16px' } }}
          >
            <Statistic
              title="Tổng số backup"
              value={stats.total}
              valueStyle={{ color: '#1890ff', fontSize: 24 }}
              prefix={<DatabaseOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #52c41a',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            styles={{ body: { padding: '12px 16px' } }}
          >
            <Statistic
              title="Backup thành công"
              value={stats.completed}
              valueStyle={{ color: '#52c41a', fontSize: 24 }}
              prefix={<CheckCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #722ed1',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #722ed115 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            styles={{ body: { padding: '12px 16px' } }}
          >
            <Statistic
              title="Tổng dung lượng"
              value={formatFileSize(stats.totalSize)}
              valueStyle={{ color: '#722ed1', fontSize: 20 }}
              prefix={<FileZipOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #faad14',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            styles={{ body: { padding: '12px 16px' } }}
          >
            <Statistic
              title="Backup gần nhất"
              value={stats.latestBackup ? dayjs(stats.latestBackup.created_at).format('DD/MM/YYYY') : 'Chưa có'}
              valueStyle={{ color: '#faad14', fontSize: 18 }}
              prefix={<ClockCircleOutlined />}
            />
          </Card>
        </Col>
      </Row>

      {/* Danh sách Backup */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
        styles={{ body: { padding: '16px' } }}
      >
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
      </Card>

      {/* Detail Modal */}
      <Modal
        title="Chi tiết Backup"
        open={detailModalVisible}
        onCancel={() => {
          setDetailModalVisible(false)
          setSelectedBackup(null)
        }}
        footer={null}
        width={700}
      >
        {selectedBackup && (
          <Descriptions bordered column={1}>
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
              <>
                <Descriptions.Item label="Thao tác">
                  <Space>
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
                      description={
                        <div>
                          <p style={{ marginBottom: 8, fontWeight: 'bold', color: '#ff4d4f' }}>
                            ⚠️ Cảnh báo: Hành động này sẽ thay thế toàn bộ dữ liệu hiện tại!
                          </p>
                          <p style={{ marginBottom: 4 }}>• Dữ liệu hiện tại sẽ bị ghi đè</p>
                          <p style={{ marginBottom: 4 }}>• Hãy đảm bảo bạn đã tạo backup dữ liệu hiện tại trước</p>
                          <p style={{ marginBottom: 0 }}>• Server có thể cần khởi động lại sau khi restore</p>
                          <p style={{ marginTop: 8, fontWeight: 'bold' }}>
                            Bạn có chắc chắn muốn tiếp tục?
                          </p>
                        </div>
                      }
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
              </>
            )}
          </Descriptions>
        )}
      </Modal>

      {/* Upload and Restore Modal */}
      <Modal
        title="Khôi phục từ File Backup"
        open={uploadModalVisible}
        onCancel={() => {
          setUploadModalVisible(false)
          uploadForm.resetFields()
        }}
        footer={null}
        width={600}
      >
        <Alert
          message="Lưu ý quan trọng"
          description={
            <div>
              <p style={{ marginBottom: 8, fontWeight: 'bold', color: '#ff4d4f' }}>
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
            // Lấy file từ fileList của Ant Design Upload
            const fileList = values.file || []
            if (fileList.length === 0) {
              message.error('Vui lòng chọn file backup')
              return
            }
            
            // Lấy file object (originFileObj hoặc file)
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
              beforeUpload={() => false} // Prevent auto upload
            >
              <Button icon={<CloudUploadOutlined />}>Chọn file</Button>
            </Upload>
          </Form.Item>
          
          <Form.Item>
            <Space>
              <Button
                type="primary"
                danger
                icon={<CloudUploadOutlined />}
                htmlType="submit"
                loading={restoringFromFile}
              >
                Khôi phục từ File
              </Button>
              <Button onClick={() => {
                setUploadModalVisible(false)
                uploadForm.resetFields()
              }}>
                Hủy
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

    </div>
  )
}

export default Backup
