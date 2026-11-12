import { useState } from 'react'
import { Alert, Button, Form, Input, Modal } from 'antd'
import { PhoneOutlined } from '@ant-design/icons'
import api from '../../utils/api'

/**
 * Quên mật khẩu: nhập số điện thoại → bot Telegram gửi mật khẩu tạm (backend services/password_reset.py).
 * Máy chủ trả `code` + `detail`; màn hình báo rõ đã gửi / chưa liên kết Telegram / không tìm thấy.
 */
const RESULT_VIEW = {
  sent: { type: 'success', title: 'Đã gửi mật khẩu tạm' },
  no_telegram: { type: 'warning', title: 'Tài khoản chưa liên kết Telegram' },
  send_failed: { type: 'error', title: 'Bot chưa gửi được tin' },
  rate_limited: { type: 'warning', title: 'Vui lòng đợi rồi thử lại' },
}
const DEFAULT_VIEW = { type: 'error', title: 'Không cấp được mật khẩu tạm' }

export default function ForgotPasswordModal({ open, onClose }) {
  const [form] = Form.useForm()
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  const close = () => {
    form.resetFields()
    setResult(null)
    setError('')
    onClose?.()
  }

  const submit = async ({ phone }) => {
    setSending(true)
    setError('')
    setResult(null)
    try {
      const res = await api.post('/auth/forgot-password/', { phone }, { skipConcurrencyQueue: true, timeout: 40000 })
      setResult(res?.data || null)
    } catch (err) {
      const status = err?.response?.status
      if (status === 429) setError('Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau 1 giờ.')
      else setError(err?.response?.data?.detail || 'Không gửi được yêu cầu. Vui lòng thử lại.')
    } finally {
      setSending(false)
    }
  }

  if (result?.sent) {
    return (
      <Modal open={open} title="Quên mật khẩu" onCancel={close} footer={null} destroyOnClose width={440}>
        <Alert type="success" showIcon message={RESULT_VIEW.sent.title} description={result.detail} style={{ marginBottom: 16 }} />
        <Button type="primary" block size="large" onClick={close}>Quay lại đăng nhập</Button>
      </Modal>
    )
  }

  const view = result ? (RESULT_VIEW[result.code] || DEFAULT_VIEW) : null

  return (
    <Modal open={open} title="Quên mật khẩu" onCancel={close} footer={null} destroyOnClose width={440}>
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
        <p style={{ color: 'var(--app-text-secondary)', marginTop: 0 }}>
          Nhập số điện thoại đã đăng ký với công ty. Bot Telegram sẽ gửi cho bạn một mật khẩu tạm
          (hiệu lực 30 phút). Mật khẩu hiện tại vẫn dùng được cho tới khi bạn đăng nhập bằng mật khẩu tạm.
        </p>
        <Form.Item
          name="phone"
          label="Số điện thoại"
          rules={[
            { required: true, message: 'Nhập số điện thoại' },
            { pattern: /^[+\d\s.()-]{9,20}$/, message: 'Số điện thoại không hợp lệ' },
          ]}
        >
          <Input prefix={<PhoneOutlined />} inputMode="tel" autoComplete="tel" placeholder="VD: 0912 345 678" size="large" />
        </Form.Item>
        {view && (
          <Alert type={view.type} showIcon message={view.title} description={result.detail} style={{ marginBottom: 12 }} />
        )}
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
        <Button type="primary" htmlType="submit" block size="large" loading={sending}>
          Gửi mật khẩu tạm qua Telegram
        </Button>
      </Form>
    </Modal>
  )
}
