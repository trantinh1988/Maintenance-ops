import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Switch,
  Table,
  TimePicker,
  Typography,
  message,
} from 'antd'
import { SaveOutlined, SendOutlined, ApiOutlined, AlertOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
import useIsMobile from '../hooks/useIsMobile'
import { ReloadButton, StatusTag } from '../components/ui'

const { Text } = Typography

const WORK_TYPES = [
  ['notify_maintenance', 'Bảo trì'],
  ['notify_repair', 'Sửa chữa'],
  ['notify_incident', 'Sự cố'],
  ['notify_construction', 'Hạng mục nhỏ'],
  ['notify_project', 'Dự án'],
]

/** Kết quả gửi tin → tông màu theo ý nghĩa */
const STATUS_TONE = {
  sent: 'success',
  skipped: 'warning',
  failed: 'danger',
}

const applyToForm = (form, data) => {
  const parsed = dayjs(data.send_time || '06:30', 'HH:mm')
  form.setFieldsValue({
    ...data,
    send_time: parsed.isValid() ? parsed : dayjs('06:30', 'HH:mm'),
    bot_token: '',
  })
}

const TelegramSettingsPage = () => {
  const isMobile = useIsMobile()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [sending, setSending] = useState(false)
  const [alertTesting, setAlertTesting] = useState(false)
  const [settings, setSettings] = useState(null)
  const [logs, setLogs] = useState([])
  const [logTotal, setLogTotal] = useState(0)
  const [logLoading, setLogLoading] = useState(false)

  const loadLogs = useCallback(async () => {
    setLogLoading(true)
    try {
      const response = await api.get('/system/telegram/logs/', { params: { limit: 50 } })
      const data = getResponseObject(response) || {}
      setLogs(data.results || [])
      setLogTotal(data.count || 0)
    } catch {
      message.error('Không tải được nhật ký gửi tin')
    } finally {
      setLogLoading(false)
    }
  }, [])

  const loadSettings = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/system/telegram/')
      const data = getResponseObject(response)
      setSettings(data)
      applyToForm(form, data || {})
    } catch {
      message.error('Không tải được cài đặt Telegram')
    } finally {
      setLoading(false)
    }
  }, [form])

  useEffect(() => {
    loadSettings()
    loadLogs()
  }, [loadSettings, loadLogs])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const payload = {
        ...values,
        send_time: values.send_time ? values.send_time.format('HH:mm') : '06:30',
      }
      if (!payload.bot_token) delete payload.bot_token
      const response = await api.put('/system/telegram/', payload)
      const data = getResponseObject(response)
      setSettings(data)
      applyToForm(form, data || {})
      message.success('Đã lưu cài đặt Telegram')
    } catch (error) {
      if (error?.errorFields) return
      message.error(error?.response?.data?.detail || 'Không lưu được cài đặt')
    } finally {
      setSaving(false)
    }
  }

  const checkBot = async () => {
    setChecking(true)
    try {
      const response = await api.post('/system/telegram/check/')
      const data = getResponseObject(response)
      setSettings(data)
      applyToForm(form, data || {})
      message.success(data?.bot_username ? `Đã kết nối @${data.bot_username}` : 'Đã kết nối bot')
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không kết nối được bot')
      loadSettings()
    } finally {
      setChecking(false)
    }
  }

  const sendNow = async () => {
    setSending(true)
    try {
      const response = await api.post('/system/telegram/send-now/')
      const data = getResponseObject(response) || {}
      if (data.reason === 'inactive') {
        message.warning('Hãy bật gửi tin, dán token bot và bấm Lưu trước khi gửi')
      } else {
        message.success(`Đã gửi ${data.sent || 0} tin cho ngày ${data.work_date || ''}`)
      }
      loadSettings()
      loadLogs()
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không gửi được')
    } finally {
      setSending(false)
    }
  }

  const testAlert = async () => {
    setAlertTesting(true)
    try {
      const response = await api.post('/system/telegram/alert-test/')
      const data = getResponseObject(response) || {}
      message.success(`Đã gửi tin thử cho ${data.sent || 0} người`)
      loadLogs()
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không gửi được tin thử')
    } finally {
      setAlertTesting(false)
    }
  }

  const alertOptions = (settings?.alert_candidates || []).map((user) => ({
    value: user.id,
    label: user.username ? `${user.name} (@${user.username})` : user.name,
  }))

  const columns = [
    {
      title: 'Thời điểm',
      dataIndex: 'created_at',
      width: 150,
      render: (value) => value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '—',
    },
    { title: 'Người nhận', dataIndex: 'recipient_name', width: 160, render: (value) => value || '—' },
    { title: 'Loại tin', dataIndex: 'kind_label', width: 130 },
    {
      title: 'Kết quả',
      dataIndex: 'status',
      width: 110,
      render: (value, row) => <StatusTag tone={STATUS_TONE[value] || 'neutral'}>{row.status_label || value}</StatusTag>,
    },
    { title: 'Chi tiết', dataIndex: 'detail', ellipsis: true },
  ]

  return (
    <div style={{ padding: isMobile ? 12 : 0 }}>
      <Form form={form} layout="vertical">
        <Card
          loading={loading}
          style={{ marginBottom: 16 }}
          title={(
            <Space wrap>
              <SendOutlined />
              <span>Telegram</span>
              {settings?.is_active ? <StatusTag tone="info">Đang bật</StatusTag> : <StatusTag tone="neutral">Đang tắt</StatusTag>}
              {settings?.bot_ok ? <StatusTag tone="success">Đã kết nối</StatusTag> : <StatusTag tone="warning">Chưa kiểm tra</StatusTag>}
            </Space>
          )}
          extra={(
            <Space wrap>
              <Button icon={<ApiOutlined />} loading={checking} onClick={checkBot}>Kiểm tra bot</Button>
              <Button icon={<SendOutlined />} loading={sending} onClick={sendNow}>Gửi ngay</Button>
              <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>Lưu cấu hình</Button>
            </Space>
          )}
        >
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="Token lấy từ BotFather. Nhân viên bấm liên kết trên trang Nhân viên rồi Start bot. Đến giờ gửi, mỗi người nhận một tin gồm các việc trong ngày trên lưới Phân công theo ngày."
          />
          <Row gutter={[16, 8]}>
            <Col xs={24} md={6}>
              <Form.Item name="is_active" label="Bật gửi tin" valuePropName="checked">
                <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item name="send_time" label="Giờ gửi" rules={[{ required: true, message: 'Chọn giờ' }]}>
                <TimePicker format="HH:mm" minuteStep={5} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item name="send_target" label="Gửi việc của">
                <Select
                  options={[
                    { value: 'today', label: 'Hôm nay' },
                    { value: 'tomorrow', label: 'Ngày mai' },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item label="Lần gửi cuối / tiếp theo">
                <div style={{ lineHeight: '32px' }}>
                  <Text type="secondary">
                    {settings?.last_run ? dayjs(settings.last_run).format('DD/MM/YYYY HH:mm') : 'Chưa gửi'}
                    {' · '}
                    {settings?.is_active && settings?.next_run
                      ? dayjs(settings.next_run).format('DD/MM/YYYY HH:mm')
                      : '—'}
                  </Text>
                </div>
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name="bot_token"
                label="Token bot"
                extra={settings?.bot_token_set ? `Đang lưu ${settings.bot_token_masked}. Để trống nếu không đổi.` : 'Dán token từ BotFather'}
              >
                <Input.Password placeholder="123456:ABC..." autoComplete="new-password" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name="app_base_url"
                label="Địa chỉ ứng dụng trong tin"
                extra="Ví dụ https://baotri.congty.vn — nhân viên mở link này trên điện thoại"
              >
                <Input placeholder="https://" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="Loại công việc">
            <Space wrap size={[16, 8]}>
              {WORK_TYPES.map(([name, label]) => (
                <Form.Item key={name} name={name} valuePropName="checked" noStyle>
                  <Switch checkedChildren={label} unCheckedChildren={label} />
                </Form.Item>
              ))}
            </Space>
          </Form.Item>

          <Space wrap size={[16, 8]}>
            <Form.Item name="notify_lead" label="Người phụ trách" valuePropName="checked">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
            <Form.Item name="notify_executor" label="Người thực hiện" valuePropName="checked">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
            <Form.Item name="incident_immediate" label="Sự cố gửi ngay khi lưu" valuePropName="checked">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
            <Form.Item name="notify_on_change" label="Đổi ca hoặc rút khỏi lưới" valuePropName="checked">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
          </Space>
        </Card>

        <Card
          loading={loading}
          style={{ marginBottom: 16 }}
          title={(
            <Space wrap>
              <AlertOutlined />
              <span>Cảnh báo hệ thống</span>
              {settings?.alert_enabled ? <StatusTag tone="info">Đang bật</StatusTag> : <StatusTag tone="neutral">Đang tắt</StatusTag>}
            </Space>
          )}
          extra={(
            <Space wrap>
              <Button icon={<SendOutlined />} loading={alertTesting} onClick={testAlert}>Gửi thử cảnh báo</Button>
              <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>Lưu cấu hình</Button>
            </Space>
          )}
        >
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="Báo khi backup lỗi hoặc trễ lịch, tác vụ nền ngừng chạy hoặc lỗi liên tục, ổ đĩa sắp đầy, Redis không phản hồi. Mỗi sự cố nhắc lại sau 6 giờ nếu chưa hết, và báo lại khi đã ổn."
          />
          <Row gutter={[16, 8]}>
            <Col xs={24} md={6}>
              <Form.Item name="alert_enabled" label="Bật cảnh báo" valuePropName="checked">
                <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item
                name="alert_disk_percent"
                label="Ngưỡng ổ đĩa (%)"
                rules={[{ type: 'number', min: 50, max: 99, message: 'Từ 50 đến 99' }]}
              >
                <InputNumber min={50} max={99} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name="alert_user_ids"
                label="Người nhận"
                extra="Chỉ hiện nhân viên đã liên kết Telegram. Liên kết ở trang Nhân viên."
              >
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn người nhận cảnh báo"
                  options={alertOptions}
                  notFoundContent="Chưa có ai liên kết Telegram"
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>
      </Form>

      <Card
        title="Nhật ký gửi"
        extra={<ReloadButton onClick={loadLogs} loading={logLoading} title="Tải lại nhật ký" />}
      >
        <Table
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={logs}
          loading={logLoading}
          pagination={{ total: logTotal, pageSize: 50, showSizeChanger: false }}
          scroll={{ x: 720 }}
          locale={{ emptyText: 'Chưa có tin nào' }}
        />
      </Card>
    </div>
  )
}

export default TelegramSettingsPage
