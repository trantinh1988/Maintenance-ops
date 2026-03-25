import { useEffect, useState } from 'react'
import {
  Card,
  Form,
  Switch,
  InputNumber,
  TimePicker,
  Button,
  Typography,
  Space,
  message,
  Spin,
  Alert,
  Input,
} from 'antd'
import { SaveOutlined, SendOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../utils/api'

const parseTime = (s) => {
  if (!s) return null
  const d = dayjs(String(s), ['HH:mm:ss', 'HH:mm'], true)
  return d.isValid() ? d : null
}

export default function TaskSchedulerSettings() {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/system/task-scheduler/')
      form.setFieldsValue({
        reminder_enabled: data.reminder_enabled !== false,
        reminder_hours_before_due: data.reminder_hours_before_due ?? 24,
        daily_digest_enabled: !!data.daily_digest_enabled,
        daily_digest_time: parseTime(data.daily_digest_time),
        timezone: data.timezone || 'Asia/Ho_Chi_Minh',
      })
    } catch (e) {
      message.error(e.response?.data?.detail || e.message || 'Không tải được cấu hình')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const onSave = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      await api.patch('/system/task-scheduler/', {
        reminder_enabled: values.reminder_enabled,
        reminder_hours_before_due: values.reminder_hours_before_due,
        daily_digest_enabled: values.daily_digest_enabled,
        daily_digest_time: values.daily_digest_time
          ? values.daily_digest_time.format('HH:mm:ss')
          : null,
        timezone: values.timezone || 'Asia/Ho_Chi_Minh',
      })
      message.success('Đã lưu cấu hình')
      load()
    } catch (e) {
      if (e?.errorFields) return
      message.error(e.response?.data?.detail || e.message || 'Lưu thất bại')
    } finally {
      setSaving(false)
    }
  }

  const onTestTelegram = async () => {
    setTesting(true)
    try {
      const { data } = await api.post('/system/task-scheduler/telegram-test/')
      message.success(data?.detail || 'Đã gửi tin thử — kiểm tra Telegram.')
    } catch (e) {
      const d = e.response?.data?.detail
      message.error(typeof d === 'string' ? d : JSON.stringify(d) || e.message || 'Test thất bại')
    } finally {
      setTesting(false)
    }
  }

  if (loading) {
    return (
      <div style={{ padding: 48, textAlign: 'center' }}>
        <Spin size="large" />
      </div>
    )
  }

  return (
    <div style={{ padding: 24, maxWidth: 720 }}>
      <Typography.Title level={4}>Lịch Task & Telegram</Typography.Title>
      <Typography.Paragraph type="secondary">
        Cấu hình nhắc trước hạn và báo cáo hằng ngày cho Task (microservice). Worker đọc cấu hình từ Django mỗi phút —
        cần biến <code>TASK_WORKER_INTERNAL_SECRET</code> trùng giữa backend và task-worker.
      </Typography.Paragraph>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 24 }}
        message="Kiểm tra Bot Telegram"
        description={
          <Space direction="vertical">
            <span>Gửi một tin nhắn thử qua Task service (cần TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID).</span>
            <Button type="primary" icon={<SendOutlined />} loading={testing} onClick={onTestTelegram}>
              Test Telegram
            </Button>
          </Space>
        }
      />

      <Form form={form} layout="vertical">
        <Card title="Nhắc trước deadline">
          <Form.Item name="reminder_enabled" label="Bật nhắc trước hạn" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item
            name="reminder_hours_before_due"
            label="Nhắc trước (giờ)"
            rules={[{ type: 'number', min: 1, max: 720 }]}
          >
            <InputNumber min={1} max={720} style={{ width: '100%' }} />
          </Form.Item>
          <Typography.Text type="secondary">
            Áp dụng cho task có deadline, trạng thái chờ/đang làm, mỗi task chỉ nhắc một lần (trước hạn).
          </Typography.Text>
        </Card>

        <Card title="Báo cáo tóm tắt hằng ngày" style={{ marginTop: 16 }}>
          <Form.Item name="daily_digest_enabled" label="Bật báo cáo hằng ngày" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="daily_digest_time" label="Giờ gửi (theo múi giờ bên dưới)">
            <TimePicker format="HH:mm" style={{ width: '100%' }} needConfirm={false} />
          </Form.Item>
          <Form.Item name="timezone" label="Múi giờ">
            <Input placeholder="Asia/Ho_Chi_Minh" />
          </Form.Item>
        </Card>

        <div style={{ marginTop: 24 }}>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={onSave}>
            Lưu cấu hình
          </Button>
        </div>
      </Form>
    </div>
  )
}
