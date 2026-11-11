import { useState } from 'react'
import { Alert, Button, Form, Input, Modal, Space, message } from 'antd'
import { LockOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../../utils/api'
import { useAuthStore } from '../../store/authStore'
import { strongPasswordRule, suggestPassword } from '../../utils/passwordRules'
import PasswordRuleList from './PasswordRuleList'

// Mật khẩu vừa gõ ở trang đăng nhập — chỉ giữ trong bộ nhớ để khỏi gõ lại, không lưu trình duyệt.
let primedPassword = ''
export const primeCurrentPassword = (value) => {
  primedPassword = value || ''
}

/**
 * Bắt đổi mật khẩu trước khi vào app: đăng nhập bằng mật khẩu tạm (Quên mật khẩu)
 * hoặc mật khẩu do quản trị viên đặt. Không đóng được; chỉ Đổi mật khẩu hoặc Đăng xuất.
 * Backend chặn mọi API khác cho tới khi đổi xong (code password_change_required).
 */
export default function ForcePasswordChangeModal() {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const newPassword = Form.useWatch('new_password', form) || ''
  const user = useAuthStore((s) => s.user)
  const applySession = useAuthStore((s) => s.applySession)
  const logout = useAuthStore((s) => s.logout)
  const navigate = useNavigate()
  const hasPrimed = Boolean(primedPassword)

  const fillSuggestion = () => {
    const value = suggestPassword()
    form.setFieldsValue({ new_password: value, confirm_password: value })
    Modal.info({
      title: 'Mật khẩu gợi ý',
      content: (
        <div>
          <p>Hãy ghi nhớ hoặc lưu mật khẩu này trước khi bấm Đổi mật khẩu:</p>
          <Input value={value} readOnly style={{ fontFamily: 'monospace', fontSize: 16 }} />
        </div>
      ),
    })
  }

  const submit = async (values) => {
    setSaving(true)
    try {
      const res = await api.post('/users/me/change-password/', {
        current_password: values.current_password || primedPassword,
        new_password: values.new_password,
        confirm_password: values.confirm_password,
      }, { skipConcurrencyQueue: true })
      primedPassword = ''
      applySession({ ...res.data, must_change_password: false })
      message.success('Đã đổi mật khẩu. Chào mừng bạn vào hệ thống!')
    } catch (error) {
      const detail = error?.response?.data?.detail
      message.error(typeof detail === 'string' ? detail : 'Không đổi được mật khẩu. Vui lòng thử lại.')
    } finally {
      setSaving(false)
    }
  }

  const signOut = async () => {
    primedPassword = ''
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <Modal
      open
      title="Đặt mật khẩu mới"
      closable={false}
      maskClosable={false}
      keyboard={false}
      footer={null}
      width={480}
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
        message={`Xin chào ${user?.full_name || user?.username || ''}`}
        description="Bạn đang dùng mật khẩu được cấp. Hãy đặt mật khẩu riêng của bạn để vào hệ thống."
      />
      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
        {!hasPrimed && (
          <Form.Item
            name="current_password"
            label="Mật khẩu được cấp"
            rules={[{ required: true, message: 'Nhập mật khẩu bạn vừa dùng để đăng nhập' }]}
          >
            <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
          </Form.Item>
        )}
        <Form.Item
          name="new_password"
          label={(
            <Space>
              Mật khẩu mới
              <Button size="small" type="link" icon={<ThunderboltOutlined />} onClick={fillSuggestion} style={{ padding: 0 }}>
                Tạo gợi ý
              </Button>
            </Space>
          )}
          rules={[{ required: true, message: 'Nhập mật khẩu mới' }, strongPasswordRule]}
          style={{ marginBottom: 8 }}
        >
          <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
        </Form.Item>
        <PasswordRuleList value={newPassword} />
        <Form.Item
          name="confirm_password"
          label="Nhập lại mật khẩu mới"
          dependencies={['new_password']}
          rules={[
            { required: true, message: 'Nhập lại mật khẩu mới' },
            ({ getFieldValue }) => ({
              validator: (_, value) => (!value || getFieldValue('new_password') === value
                ? Promise.resolve()
                : Promise.reject(new Error('Mật khẩu nhập lại không khớp'))),
            }),
          ]}
        >
          <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
        </Form.Item>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <Button onClick={signOut}>Đăng xuất</Button>
          <Button type="primary" htmlType="submit" loading={saving}>Đổi mật khẩu</Button>
        </div>
      </Form>
    </Modal>
  )
}
