import { useEffect, useState } from 'react'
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
} from 'antd'
import {
  DatabaseOutlined,
  DownloadOutlined,
  DeleteOutlined,
  ReloadOutlined,
  PlusOutlined,
  CloudDownloadOutlined,
  CloudUploadOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  FileZipOutlined,
  HistoryOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'

const Backup = () => {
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

  useEffect(() => {
    fetchBackups()
  }, [])

  const fetchBackups = async () => {
    try {
      setLoading(true)
      const response = await api.get('/backups/')
      const list = getResponseData(response) || []
      // Sắp xếp mới nhất lên đầu: theo created_at giảm dần, rồi id giảm dần
      const sorted = [...list].sort((a, b) => {
        const tA = a.created_at ? new Date(a.created_at).getTime() : 0
        const tB = b.created_at ? new Date(b.created_at).getTime() : 0
        if (tB !== tA) return tB - tA
        return (b.id || 0) - (a.id || 0)
      })
      setBackups(sorted)
    } catch (error) {
      console.error('Error fetching backups:', error)
      message.error('Lỗi khi tải danh sách backup')
      setBackups([])
    } finally {
      setLoading(false)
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
      setSelectedBackup(getResponseData(response))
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
      render: (text) => text || '-',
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
        </Space>
      ),
    },
  ]

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Header */}
      <div
        className="fade-in"
        style={{
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          padding: '24px 32px',
          borderRadius: 16,
          marginBottom: 24,
          boxShadow: '0 8px 32px rgba(102, 126, 234, 0.3)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -50,
            right: -50,
            width: 200,
            height: 200,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(40px)',
            animation: 'float 6s ease-in-out infinite',
          }}
        />
        <Row justify="space-between" align="middle" style={{ position: 'relative', zIndex: 1 }}>
          <Col>
            <h1
              style={{
                color: '#fff',
                margin: 0,
                fontSize: 24,
                fontWeight: 'bold',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <DatabaseOutlined className="pulse" />
              Backup Dữ Liệu
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Sao lưu và khôi phục dữ liệu hệ thống
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                icon={<ReloadOutlined />}
                onClick={fetchBackups}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
              >
                Làm mới
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleCreateBackup}
                loading={creating}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
              >
                Tạo Backup
              </Button>
              <Button
                icon={<CloudUploadOutlined />}
                onClick={() => setUploadModalVisible(true)}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
              >
                Restore từ File
              </Button>
            </Space>
          </Col>
        </Row>
      </div>

      {/* Warning Alert */}
      <Alert
        message="Backup dữ liệu hệ thống (không gồm media)"
        description={
          <div>
            <p style={{ marginBottom: 4 }}>Backup bao gồm: toàn bộ dữ liệu database (tổ chức, công trình, thiết bị, bảo trì, sự cố, sửa chữa, dự án, nhân sự, v.v.) và <strong>cấu hình lịch backup</strong>.</p>
            <p style={{ marginBottom: 4 }}><strong>Không backup file media/đính kèm</strong> (PDF/ảnh) để giảm dung lượng file và giúp restore nhanh, ổn định hơn.</p>
            <p style={{ marginBottom: 0 }}>Hãy tạo backup định kỳ để phòng ngừa mất mát dữ liệu khi hệ thống gặp sự cố.</p>
          </div>
        }
        type="info"
        showIcon
        style={{ marginBottom: 24 }}
        closable
      />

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
              {selectedBackup.description || '-'}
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
