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
  Segmented,
  Space,
  Switch,
  Tooltip,
  Typography,
  Upload,
  message,
} from 'antd'
import {
  ApiOutlined,
  CloudOutlined,
  CloudSyncOutlined,
  FolderOpenOutlined,
  GoogleOutlined,
  KeyOutlined,
  SaveOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { StatusTag } from '../../../components/ui'
import DriveOAuthModal from './DriveOAuthModal'

const { Text } = Typography

const AUTH_OPTIONS = [
  { value: 'oauth', label: 'Tài khoản Google' },
  { value: 'service_account', label: 'Service account' },
]

const SETUP_STEPS = {
  oauth: [
    'Google Cloud Console → chọn project → APIs & Services → Library → bật Google Drive API.',
    'APIs & Services → OAuth consent screen (Google Auth Platform) → User type: Internal → điền tên ứng dụng, email hỗ trợ → Lưu. Chọn Internal để quyền không hết hạn sau 7 ngày.',
    'Clients (Credentials) → Create client → OAuth client ID → Application type: Desktop app → Create → tải file JSON (hoặc chép Client ID và Client Secret).',
    'Google Drive của tài khoản sẽ lưu backup (nên dùng tài khoản riêng cho hệ thống) → tạo thư mục → mở thư mục, sao chép đường dẫn.',
    'Tại đây: bấm "Kết nối tài khoản Google", làm theo 3 bước; dán đường dẫn thư mục, bật Tự đẩy, bấm Lưu.',
  ],
  service_account: [
    'Google Cloud Console → tạo (hoặc chọn) project → bật Google Drive API.',
    'IAM & Admin → Service Accounts → tạo service account → tab Keys → Add key → JSON, tải file về. Tổ chức chặn tạo khóa thì dùng cách "Tài khoản Google".',
    'Google Drive → Shared drives → tạo Shared Drive (ví dụ "Backup bảo trì") → Manage members → thêm email service account với vai trò Content manager.',
    'Tạo thư mục trong Shared Drive đó, mở thư mục, sao chép đường dẫn trên thanh địa chỉ.',
    'Tại đây: chọn file khóa JSON, dán đường dẫn thư mục, bấm Lưu cấu hình rồi Kiểm tra kết nối.',
  ],
}

const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')

/**
 * Cấu hình đẩy bản backup lên Google Drive.
 * Hai cách: tài khoản Google (OAuth, thư mục trong My Drive hoặc Shared Drive) hoặc service account
 * (Shared Drive). Khóa / refresh token chỉ gửi lên, máy chủ không bao giờ trả lại.
 */
const DriveBackupCard = ({ onOpenFiles, onSynced, onSettingsChange, canEdit = true }) => {
  const [form] = Form.useForm()
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [keyText, setKeyText] = useState('')
  const [keyName, setKeyName] = useState('')
  const [authMode, setAuthMode] = useState('oauth')
  const [oauthOpen, setOauthOpen] = useState(false)

  const apply = useCallback((data) => {
    if (!data) return
    setSettings(data)
    if (data.auth_type === 'service_account') setAuthMode('service_account')
    else if (data.auth_type === 'authorized_user') setAuthMode('oauth')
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

  const statusTag = settings?.credentials_set && settings?.folder_id
    ? (connected ? <StatusTag tone="success">Đã kết nối</StatusTag> : <StatusTag tone="danger">Chưa kết nối được</StatusTag>)
    : <StatusTag tone="warning">Chưa cấu hình</StatusTag>

  return (
    <Card
      className="fade-in glass"
      loading={loading}
      title={(
        <Space size={8} wrap>
          <CloudOutlined />
          <span>Google Drive</span>
          {statusTag}
        </Space>
      )}
    >
      {settings?.last_error ? (
        <Alert type="error" showIcon style={{ marginBottom: 12 }} message={settings.last_error} />
      ) : null}
      <Form form={form} layout="vertical" className="bk-compact-form" disabled={!canEdit}>
        <Row gutter={12}>
          <Col span={12}>
            <Form.Item name="is_active" label="Tự đẩy bản mới" valuePropName="checked">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              name="keep_count"
              label="Giữ trên Drive"
              rules={[{ type: 'number', min: 3, max: 365, message: 'Từ 3 đến 365' }]}
            >
              <InputNumber min={3} max={365} addonAfter="bản" style={{ width: '100%' }} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item label="Cách kết nối">
          <Segmented block options={AUTH_OPTIONS} value={authMode} onChange={setAuthMode} />
        </Form.Item>
        {authMode === 'oauth' ? (
          <Form.Item label="Tài khoản Google">
            <div className="bk-key-row">
              <Button icon={<GoogleOutlined />} onClick={() => setOauthOpen(true)} disabled={!canEdit}>
                {settings?.auth_type === 'authorized_user' ? 'Kết nối lại' : 'Kết nối tài khoản Google'}
              </Button>
              <Text type="secondary" ellipsis={{ tooltip: true }} className="bk-key-name">
                {settings?.auth_type === 'authorized_user'
                  ? (settings?.account_email || 'Đã kết nối')
                  : 'Chưa kết nối'}
              </Text>
            </div>
          </Form.Item>
        ) : (
          <Form.Item label="Khóa service account (JSON)">
            <div className="bk-key-row">
              <Upload accept=".json,application/json" beforeUpload={readKeyFile} showUploadList={false} maxCount={1} disabled={!canEdit}>
                <Button icon={<KeyOutlined />}>{settings?.auth_type === 'service_account' ? 'Thay khóa' : 'Chọn file khóa'}</Button>
              </Upload>
              <Text type="secondary" ellipsis={{ tooltip: true }} className="bk-key-name">
                {keyName
                  ? `Sẽ lưu: ${keyName}`
                  : (settings?.auth_type === 'service_account' && settings?.service_account_email) || 'Chưa có khóa'}
              </Text>
            </div>
          </Form.Item>
        )}
        <Form.Item
          name="folder_id"
          label={authMode === 'oauth' ? 'Thư mục trên Google Drive' : 'Thư mục trong Shared Drive'}
          extra={settings?.folder_name ? `Thư mục: ${settings.folder_name}` : 'Dán đường dẫn hoặc ID thư mục'}
        >
          <Input placeholder="https://drive.google.com/drive/folders/..." allowClear />
        </Form.Item>
      </Form>
      <dl className="bk-facts">
        <dt>Lần đẩy gần nhất</dt>
        <dd>{formatTime(settings?.last_uploaded_at)}</dd>
        <dt>Chờ đẩy</dt>
        <dd>
          {settings?.pending_count ?? 0}
          {settings?.failed_count ? <Text type="danger"> · {settings.failed_count} lỗi</Text> : null}
        </dd>
        <dt>Kiểm tra kết nối</dt>
        <dd>{formatTime(settings?.last_check_at)}</dd>
      </dl>
      <Collapse
        size="small"
        ghost
        className="bk-setup"
        items={[{
          key: 'setup',
          label: 'Hướng dẫn cài đặt (làm một lần)',
          children: (
            <ol className="bk-setup-steps">
              {SETUP_STEPS[authMode].map((step) => <li key={step}>{step}</li>)}
            </ol>
          ),
        }]}
      />
      <div className="bk-card-footer">
        <Space size={[8, 8]} wrap>
          <Tooltip title="Kiểm tra kết nối">
            <Button icon={<ApiOutlined />} loading={checking} onClick={check} disabled={!canEdit || !settings?.credentials_set} aria-label="Kiểm tra kết nối" />
          </Tooltip>
          <Tooltip title="Đồng bộ ngay">
            <Button icon={<CloudSyncOutlined />} loading={syncing} onClick={syncNow} disabled={!canEdit || !ready} aria-label="Đồng bộ ngay" />
          </Tooltip>
          <Button icon={<FolderOpenOutlined />} onClick={onOpenFiles} disabled={!connected}>
            Bản trên Drive
          </Button>
        </Space>
        {canEdit && (
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
            Lưu
          </Button>
        )}
      </div>
      <DriveOAuthModal
        open={oauthOpen}
        redirect={settings?.oauth_redirect}
        onClose={() => setOauthOpen(false)}
        onConnected={apply}
      />
    </Card>
  )
}

export default DriveBackupCard
