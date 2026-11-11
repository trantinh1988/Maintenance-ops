import { useEffect, useState } from 'react'
import { Modal, Tabs, Descriptions, Form, Input, Button, Tag, message, Space, Spin } from 'antd'
import { LockOutlined, UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useAuthStore } from '../store/authStore'
import api from '../utils/api'
import { strongPasswordRule } from '../utils/passwordRules'
import { SYSTEM_ROLE_DEFAULTS } from '../utils/rolePermissions'

const ROLE_MAP = Object.fromEntries(
  SYSTEM_ROLE_DEFAULTS.map((r) => [r.code, { name: r.name, color: r.color }])
)

const formatDateTime = (value) => {
  if (!value) return '—'
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : '—'
}

const ProfileModal = ({ open, onClose }) => {
  const authUser = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [passwordForm] = Form.useForm()
  const [changingPassword, setChangingPassword] = useState(false)
  const [activeTab, setActiveTab] = useState('info')
  const [profile, setProfile] = useState(null)
  const [loadingProfile, setLoadingProfile] = useState(false)

  useEffect(() => {
    if (!open) return
    setActiveTab('info')
    passwordForm.resetFields()

    let cancelled = false
    const loadProfile = async () => {
      setLoadingProfile(true)
      try {
        const response = await api.get('/users/me/')
        const data = response?.data
        if (!cancelled && data) {
          setProfile(data)
          // Đồng bộ auth store với /users/me/ (email/mã NV chỉ overlay khi PM liên kết .pm)
          setUser?.(data)
        }
      } catch (error) {
        console.warn('[ProfileModal] load profile failed:', error)
        if (!cancelled) setProfile(authUser)
      } finally {
        if (!cancelled) setLoadingProfile(false)
      }
    }
    loadProfile()
    return () => { cancelled = true }
  }, [open, passwordForm, setUser]) // eslint-disable-line react-hooks/exhaustive-deps

  const display = profile || authUser
  const roleMeta = ROLE_MAP[display?.role] || { name: display?.role || '—', color: 'default' }

  const handleChangePassword = async (values) => {
    setChangingPassword(true)
    try {
      const res = await api.post('/users/me/change-password/', {
        current_password: values.current_password,
        new_password: values.new_password,
        confirm_password: values.confirm_password,
      })
      // Đổi mật khẩu thu hồi mọi phiên cũ (kể cả máy này) — nhận cặp token mới.
      useAuthStore.getState().applySession(res.data)
      message.success('Đổi mật khẩu thành công. Các thiết bị khác đã bị đăng xuất.')
      passwordForm.resetFields()
      setActiveTab('info')
    } catch (error) {
      const detail = error?.response?.data?.detail
      message.error(typeof detail === 'string' ? detail : 'Không thể đổi mật khẩu. Vui lòng thử lại.')
    } finally {
      setChangingPassword(false)
    }
  }

  return (
    <Modal
      title="Thông tin cá nhân"
      open={open}
      onCancel={onClose}
      footer={null}
      destroyOnClose
      width={520}
    >
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          {
            key: 'info',
            label: (
              <span>
                <UserOutlined /> Thông tin
              </span>
            ),
            children: (
              <Spin spinning={loadingProfile}>
                <Descriptions column={1} size="middle" bordered>
                  <Descriptions.Item label="Họ và tên">
                    {display?.full_name || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Tên đăng nhập">
                    {display?.username || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Email">
                    {display?.email || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Số điện thoại">
                    {display?.phone || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Phòng ban">
                    {display?.department || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Mã nhân viên">
                    {display?.employee_code || '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Vai trò">
                    <Tag color={roleMeta.color}>{roleMeta.name}</Tag>
                  </Descriptions.Item>
                  <Descriptions.Item label="Đăng nhập gần nhất">
                    {formatDateTime(display?.last_login)}
                  </Descriptions.Item>
                </Descriptions>
              </Spin>
            ),
          },
          {
            key: 'password',
            label: (
              <span>
                <LockOutlined /> Đổi mật khẩu
              </span>
            ),
            children: (
              <Form
                form={passwordForm}
                layout="vertical"
                onFinish={handleChangePassword}
                requiredMark={false}
              >
                <Form.Item
                  name="current_password"
                  label="Mật khẩu hiện tại"
                  rules={[{ required: true, message: 'Vui lòng nhập mật khẩu hiện tại' }]}
                >
                  <Input.Password placeholder="Nhập mật khẩu hiện tại" autoComplete="current-password" />
                </Form.Item>
                <Form.Item
                  name="new_password"
                  label="Mật khẩu mới"
                  rules={[
                    { required: true, message: 'Vui lòng nhập mật khẩu mới' },
                    strongPasswordRule,
                  ]}
                >
                  <Input.Password placeholder="Nhập mật khẩu mới" autoComplete="new-password" />
                </Form.Item>
                <Form.Item
                  name="confirm_password"
                  label="Xác nhận mật khẩu mới"
                  dependencies={['new_password']}
                  rules={[
                    { required: true, message: 'Vui lòng xác nhận mật khẩu mới' },
                    ({ getFieldValue }) => ({
                      validator(_, value) {
                        if (!value || getFieldValue('new_password') === value) {
                          return Promise.resolve()
                        }
                        return Promise.reject(new Error('Mật khẩu xác nhận không khớp'))
                      },
                    }),
                  ]}
                >
                  <Input.Password placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" />
                </Form.Item>
                <Form.Item style={{ marginBottom: 0 }}>
                  <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
                    <Button onClick={onClose}>Đóng</Button>
                    <Button type="primary" htmlType="submit" loading={changingPassword}>
                      Đổi mật khẩu
                    </Button>
                  </Space>
                </Form.Item>
              </Form>
            ),
          },
        ]}
      />
    </Modal>
  )
}

export default ProfileModal
