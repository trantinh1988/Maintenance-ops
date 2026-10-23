import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Form,
  Input,
  InputNumber,
  Row,
  Space,
  Switch,
  Typography,
  Upload,
  message,
} from 'antd'
import {
  ApiOutlined,
  CloudOutlined,
  CloudSyncOutlined,
  FolderOpenOutlined,
  KeyOutlined,
  SaveOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { StatusTag } from '../../../components/ui'

const { Text } = Typography

const SETUP_STEPS = [
  'Google Cloud Console → tạo (hoặc chọn) project → bật Google Drive API.',
  'IAM & Admin → Service Accounts → tạo service account → tab Keys → Add key → JSON, tải file về.',
  'Google Drive → Shared drives → tạo Shared Drive (ví dụ "Backup bảo trì") → Manage members → thêm email service account với vai trò Content manager.',
  'Tạo thư mục trong Shared Drive đó, mở thư mục, sao chép đường dẫn trên thanh địa chỉ.',
  'Tại đây: chọn file khóa JSON, dán đường dẫn thư mục, bấm Lưu cấu hình rồi Kiểm tra kết nối.',
]

const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')

/**
 * Cấu hình đẩy bản backup lên Google Drive (Shared Drive của Google Workspace).
 * Khóa service account chỉ gửi lên khi chọn file mới; máy chủ không bao giờ trả lại khóa.
 */
const DriveBackupCard = ({ onOpenFiles, onSynced, onSettingsChange }) => {
  const [form] = Form.useForm()
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [keyText, setKeyText] = useState('')
  const [keyName, setKeyName] = useState('')

  const apply = useCallback((data) => {
    if (!data) return
    setSettings(data)
    onSettingsChange?.(data)
    form.setFieldsValue({
      is_active: data.is_active,
      folder_id: data.folder_id,
      keep_count: data.keep_count,
    })
  }, [form, onSettingsChange])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/backup-drive/')
      apply(getResponseObject(response))
    } catch {
      message.error('Không tải được cấu hình Google Drive')
    } finally {
      setLoading(false)
    }
  }, [apply])

  useEffect(() => {
    load()
  }, [load])

  const readKeyFile = async (file) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      if (parsed?.type !== 'service_account' || !parsed?.client_email) {
        message.error('Đây không phải file khóa JSON của service account')
        return Upload.LIST_IGNORE
      }
      setKeyText(text)
      setKeyName(`${file.name} · ${parsed.client_email}`)
    } catch {
      message.error('File khóa không phải JSON hợp lệ')
    }
    return Upload.LIST_IGNORE
  }

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const payload = { ...values }
      if (keyText) payload.credentials_json = keyText
      const response = await api.put('/backup-drive/', payload)
      apply(getResponseObject(response))
      setKeyText('')
      setKeyName('')
      message.success('Đã lưu cấu hình Google Drive')
    } catch (error) {
      if (error?.errorFields) return
      const data = error?.response?.data
      if (data?.folder_id !== undefined) apply(data)
      message.error(data?.detail || 'Không lưu được cấu hình')
    } finally {
      setSaving(false)
    }
  }

  const check = async () => {
    setChecking(true)
    try {
      const response = await api.post('/backup-drive/check/')
      const data = getResponseObject(response)
      apply(data)
      message.success(`Kết nối được thư mục "${data?.folder_name || ''}"`)
    } catch (error) {
      const data = error?.response?.data
      if (data?.folder_id !== undefined) apply(data)
      message.error(data?.detail || 'Không kết nối được Google Drive')
    } finally {
      setChecking(false)
    }
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      await api.post('/backup-drive/sync/')
      message.success('Đã bắt đầu đồng bộ. Trạng thái từng bản cập nhật sau vài giây.')
      setTimeout(() => {
        load()
        onSynced?.()
      }, 5000)
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không đồng bộ được')
    } finally {
      setSyncing(false)
    }
  }

  const connected = settings?.last_check_ok
  const ready = settings?.is_active && connected

  return (
    <Card
      className="fade-in glass"
      style={{ marginBottom: 16 }}
      loading={loading}
      title={(
        <Space size="middle" wrap>
          <CloudOutlined />
          <span style={{ fontWeight: 600 }}>Google Drive</span>
          {settings?.is_active ? <StatusTag tone="info">Đang bật</StatusTag> : <StatusTag tone="neutral">Đang tắt</StatusTag>}
          {settings?.credentials_set && settings?.folder_id ? (
            connected
              ? <StatusTag tone="success">Đã kết nối</StatusTag>
              : <StatusTag tone="danger">Chưa kết nối được</StatusTag>
          ) : <StatusTag tone="warning">Chưa cấu hình</StatusTag>}
        </Space>
      )}
      extra={(
        <Space wrap>
          <Button icon={<ApiOutlined />} loading={checking} onClick={check} disabled={!settings?.credentials_set}>
            Kiểm tra kết nối
          </Button>
          <Button icon={<CloudSyncOutlined />} loading={syncing} onClick={syncNow} disabled={!ready}>
            Đồng bộ ngay
          </Button>
          <Button icon={<FolderOpenOutlined />} onClick={onOpenFiles} disabled={!connected}>
            Bản trên Drive
          </Button>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
            Lưu cấu hình
          </Button>
        </Space>
      )}
    >
      {settings?.last_error ? (
        <Alert type="error" showIcon style={{ marginBottom: 16 }} message={settings.last_error} />
      ) : null}
      <Form form={form} layout="vertical">
        <Row gutter={[24, 8]}>
          <Col xs={24} sm={12} md={6}>
            <Form.Item name="is_active" label="Tự đẩy bản backup mới" valuePropName="checked">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Form.Item
              name="keep_count"
              label="Số bản giữ trên Drive"
              rules={[{ type: 'number', min: 3, max: 365, message: 'Từ 3 đến 365' }]}
            >
              <InputNumber min={3} max={365} style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item label="Khóa service account (JSON)">
              <Space direction="vertical" size={4} style={{ width: '100%' }}>
                <Upload accept=".json,application/json" beforeUpload={readKeyFile} showUploadList={false} maxCount={1}>
                  <Button icon={<KeyOutlined />}>{settings?.credentials_set ? 'Thay file khóa' : 'Chọn file khóa'}</Button>
                </Upload>
                <Text type="secondary">
                  {keyName
                    ? `Sẽ lưu: ${keyName}`
                    : settings?.service_account_email || 'Chưa có khóa'}
                </Text>
              </Space>
            </Form.Item>
          </Col>
          <Col xs={24}>
            <Form.Item
              name="folder_id"
              label="Thư mục trong Shared Drive"
              extra={settings?.folder_name
                ? `Thư mục: ${settings.folder_name}`
                : 'Dán đường dẫn thư mục (https://drive.google.com/drive/folders/…) hoặc ID thư mục'}
            >
              <Input placeholder="https://drive.google.com/drive/folders/..." allowClear />
            </Form.Item>
          </Col>
        </Row>
      </Form>
      <Space size={[16, 4]} wrap style={{ marginBottom: 12 }}>
        <Text type="secondary">Lần đẩy gần nhất: {formatTime(settings?.last_uploaded_at)}</Text>
        <Text type="secondary">Chờ đẩy: {settings?.pending_count ?? 0}</Text>
        {settings?.failed_count ? <Text type="danger">Lỗi đẩy: {settings.failed_count}</Text> : null}
        <Text type="secondary">Kiểm tra lúc: {formatTime(settings?.last_check_at)}</Text>
      </Space>
      <Collapse
        size="small"
        items={[{
          key: 'setup',
          label: 'Hướng dẫn cài đặt (làm một lần)',
          children: (
            <ol style={{ margin: 0, paddingLeft: 20 }}>
              {SETUP_STEPS.map((step) => <li key={step} style={{ marginBottom: 4 }}>{step}</li>)}
            </ol>
          ),
        }]}
      />
    </Card>
  )
}

export default DriveBackupCard
