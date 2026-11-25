/**
 * Màn «Khởi tạo quản trị» trên trang Đăng nhập — chỉ hiện khi hệ thống chưa có tài khoản admin
 * (backend services/first_setup.py, GET/POST /api/auth/setup/). Mã khởi tạo in ở log migrator.
 */
import { useState } from 'react'
import { Alert, Button, Form, Input, Typography } from 'antd'
import { KeyOutlined, LockOutlined, UserOutlined, IdcardOutlined } from '@ant-design/icons'
import api from '../../utils/api'
import { strongPasswordRule } from '../../utils/passwordRules'

const FIELD_STYLE = { height: 48 }

export default function FirstAdminSetup({ blockedReason, iconColor, onCreated }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (values) => {
    setSaving(true)
    setError('')
    try {
      await api.post('/auth/setup/', {
        code: values.code,
        username: values.username,
        full_name: values.full_name,
        password: values.password,
      }, { skipConcurrencyQueue: true })
      await onCreated(values.username, values.password)
    } catch (err) {
      const data = err?.response?.data || {}
      const detail = data.detail || 'Không khởi tạo được. Vui lòng thử lại.'
      if (data.field) {
        form.setFields([{ name: data.field, errors: [detail] }])
      } else {
        setError(detail)
      }
      if (data.code === 'already_setup') onCreated(null, null)
    } finally {
      setSaving(false)
    }
  }

  const icon = (Comp) => <Comp style={{ color: iconColor }} />

  return (
    <>
      <div className="login-form-header">
        <h1 className="login-form-title">Khởi tạo quản trị</h1>
        <p className="login-form-subtitle">Hệ thống chưa có quản trị viên. Tạo tài khoản đầu tiên.</p>
      </div>
      {blockedReason ? (
        <Alert type="error" showIcon message="Chưa khởi tạo được" description={blockedReason} />
      ) : (
        <Form form={form} name="first-setup" onFinish={submit} autoComplete="off" size="large">
          <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
            Mã khởi tạo nằm trong log máy chủ: <Typography.Text code>docker compose logs migrator</Typography.Text>
          </Typography.Paragraph>
          {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} /> : null}
          <Form.Item name="code" rules={[{ required: true, message: 'Nhập mã khởi tạo' }]}>
            <Input prefix={icon(KeyOutlined)} placeholder="Mã khởi tạo (XXXX-XXXX-XXXX)" style={FIELD_STYLE} />
          </Form.Item>
          <Form.Item
            name="username"
            rules={[
              { required: true, message: 'Nhập tên đăng nhập' },
              { pattern: /^[A-Za-z0-9_.@-]{3,100}$/, message: '3–100 ký tự: chữ không dấu, số, dấu . _ - @' },
            ]}
          >
            <Input prefix={icon(UserOutlined)} placeholder="Tên đăng nhập" style={FIELD_STYLE} />
          </Form.Item>
          <Form.Item name="full_name">
            <Input prefix={icon(IdcardOutlined)} placeholder="Họ tên (tùy chọn)" style={FIELD_STYLE} />
          </Form.Item>
          <Form.Item name="password" rules={[{ required: true, message: 'Nhập mật khẩu' }, strongPasswordRule]}>
            <Input.Password prefix={icon(LockOutlined)} placeholder="Mật khẩu" style={FIELD_STYLE} />
          </Form.Item>
          <Form.Item
            name="confirm"
            dependencies={['password']}
            rules={[
              { required: true, message: 'Nhập lại mật khẩu' },
              ({ getFieldValue }) => ({
                validator: (_, value) => (!value || value === getFieldValue('password')
                  ? Promise.resolve()
                  : Promise.reject(new Error('Mật khẩu nhập lại không khớp'))),
              }),
            ]}
          >
            <Input.Password prefix={icon(LockOutlined)} placeholder="Nhập lại mật khẩu" style={FIELD_STYLE} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Button type="primary" htmlType="submit" block loading={saving}
              style={{ height: 48, fontSize: 16, fontWeight: 600 }}>
              Tạo quản trị viên
            </Button>
          </Form.Item>
        </Form>
      )}
    </>
  )
}
