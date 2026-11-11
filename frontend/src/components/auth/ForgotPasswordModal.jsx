import { useState } from 'react'
import { Alert, Button, Form, Input, Modal } from 'antd'
import { PhoneOutlined } from '@ant-design/icons'
import api from '../../utils/api'

/**
 * Quên mật khẩu: nhập số điện thoại → bot Telegram gửi mật khẩu tạm (backend services/password_reset.py).
 * Máy chủ luôn trả cùng một câu, nên màn hình không cho biết số có tài khoản hay không.
 */
export default function ForgotPasswordModal({ open, onClose }) {
  const [form] = Form.useForm()
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')

  const close = () => {
    form.resetFields()
    setDone('')
    setError('')
    onClose?.()
  }

  const submit = async ({ phone }) => {
    setSending(true)
    setError('')
    try {
      const res = await api.post('/auth/forgot-password/', { phone }, { skipConcurrencyQueue: true, timeout: 30000 })
      setDone(res?.data?.detail || 'Đã gửi yêu cầu.')
    } catch (err) {
      const status = err?.response?.status
      if (status === 429) setError('Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau 1 giờ.')
      else setError(err?.response?.data?.detail || 'Không gửi được yêu cầu. Vui lòng thử lại.')
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal open={open} title="Quên mật khẩu" onCancel={close} footer={null} destroyOnClose width={440}>
      {done ? (
        <>
          <Alert type="success" showIcon message="Đã gửi yêu cầu" description={done} style={{ marginBottom: 12 }} />
          <p style={{ color: 'var(--app-text-secondary)', fontSize: 13 }}>
            Mở Telegram, tìm tin của bot công ty và đăng nhập bằng mật khẩu tạm. Sau khi đăng nhập
            bạn sẽ đặt mật khẩu mới. Không nhận được tin? Liên hệ quản trị viên để kiểm tra số điện thoại
            và liên kết Telegram của bạn.
          </p>
          <Button type="primary" block onClick={close}>Quay lại đăng nhập</Button>
        </>
      ) : (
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
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
          <Button type="primary" htmlType="submit" block size="large" loading={sending}>
            Gửi mật khẩu tạm qua Telegram
          </Button>
        </Form>
      )}
    </Modal>
  )
}
