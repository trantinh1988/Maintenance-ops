import { useEffect, useRef, useState } from 'react'
import { Modal, Tabs, Form, Input, Button, Tag, message, Spin, Popconfirm, Typography } from 'antd'
import {
  ApartmentOutlined,
  CameraOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  IdcardOutlined,
  LockOutlined,
  MailOutlined,
  PhoneOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useAuthStore } from '../store/authStore'
import api from '../utils/api'
import { strongPasswordRule } from '../utils/passwordRules'
import { SYSTEM_ROLE_DEFAULTS } from '../utils/rolePermissions'
import { forgetAvatars } from './people/avatarStore'
import UserAvatar from './UserAvatar'
import './profileModal.css'

const AVATAR_ACCEPT = 'image/png,image/jpeg,image/webp'
const AVATAR_MAX_BYTES = 5 * 1024 * 1024

const ROLE_MAP = Object.fromEntries(
  SYSTEM_ROLE_DEFAULTS.map((r) => [r.code, { name: r.name, color: r.color }])
)

const formatDateTime = (value) => {
  if (!value) return ''
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY HH:mm') : ''
}

/** Một ô thông tin: biểu tượng · nhãn nhỏ · giá trị. Ô trống = "Chưa cập nhật" (chữ mờ). */
const InfoItem = ({ icon, label, value, copyable = false, wide = false }) => {
  const empty = value === undefined || value === null || value === ''
  return (
    <div className={`pm-item${wide ? ' pm-item--wide' : ''}`}>
      <span className="pm-item-icon">{icon}</span>
      <div className="pm-item-body">
        <div className="pm-item-label">{label}</div>
        <div className={`pm-item-value${empty ? ' pm-item-value--empty' : ''}`}>
          {empty ? (
            'Chưa cập nhật'
          ) : copyable ? (
            <Typography.Text copyable={{ tooltips: ['Sao chép', 'Đã sao chép'] }}>{value}</Typography.Text>
          ) : (
            value
          )}
        </div>
      </div>
    </div>
  )
}

const ProfileModal = ({ open, onClose }) => {
  const authUser = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  const [passwordForm] = Form.useForm()
  const [changingPassword, setChangingPassword] = useState(false)
  const [activeTab, setActiveTab] = useState('info')
  const [profile, setProfile] = useState(null)
  const [loadingProfile, setLoadingProfile] = useState(false)
  const [savingAvatar, setSavingAvatar] = useState(false)
  const fileInputRef = useRef(null)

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
  const roleMeta = ROLE_MAP[display?.role] || { name: display?.role_name || display?.role || '—', color: 'default' }
  const subtitle = [display?.department, display?.employee_code].filter(Boolean).join(' · ')
  const hasAvatar = Boolean(display?.avatar_url)

  // Ảnh đại diện: cập nhật cả hộp này lẫn auth store (header đổi ngay)
  const applyAvatar = (avatarUrl) => {
    setProfile((prev) => (prev ? { ...prev, avatar_url: avatarUrl } : prev))
    const current = useAuthStore.getState().user
    if (current) setUser?.({ ...current, avatar_url: avatarUrl })
    forgetAvatars()
  }

  const pickAvatar = () => fileInputRef.current?.click()

  const handleAvatarFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!AVATAR_ACCEPT.split(',').includes(file.type)) {
      message.error('Chỉ nhận ảnh PNG, JPG hoặc WEBP.')
      return
    }
    if (file.size > AVATAR_MAX_BYTES) {
      message.error('Ảnh tối đa 5 MB.')
      return
    }
    const body = new FormData()
    body.append('file', file)
    setSavingAvatar(true)
    try {
      const res = await api.post('/users/me/avatar/', body)
      applyAvatar(res?.data?.avatar_url || null)
      message.success('Đã cập nhật ảnh đại diện.')
    } catch (error) {
      const detail = error?.response?.data?.detail
      message.error(typeof detail === 'string' ? detail : 'Không thể tải ảnh lên. Vui lòng thử lại.')
    } finally {
      setSavingAvatar(false)
    }
  }

  const handleRemoveAvatar = async () => {
    setSavingAvatar(true)
    try {
      await api.delete('/users/me/avatar/')
      applyAvatar(null)
      message.success('Đã gỡ ảnh đại diện.')
    } catch (error) {
      const detail = error?.response?.data?.detail
      message.error(typeof detail === 'string' ? detail : 'Không thể gỡ ảnh. Vui lòng thử lại.')
    } finally {
      setSavingAvatar(false)
    }
  }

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

  const infoTab = (
    <Spin spinning={loadingProfile}>
      <section className="pm-section">
        <div className="pm-section-title">Liên hệ</div>
        <div className="pm-grid">
          <InfoItem icon={<MailOutlined />} label="Email" value={display?.email} copyable wide />
          <InfoItem icon={<PhoneOutlined />} label="Số điện thoại" value={display?.phone} copyable />
        </div>
      </section>
      <section className="pm-section">
        <div className="pm-section-title">Công việc</div>
        <div className="pm-grid">
          <InfoItem icon={<ApartmentOutlined />} label="Phòng ban" value={display?.department} />
          <InfoItem icon={<IdcardOutlined />} label="Mã nhân viên" value={display?.employee_code} />
        </div>
      </section>
      <section className="pm-section">
        <div className="pm-section-title">Tài khoản</div>
        <div className="pm-grid">
          <InfoItem icon={<UserOutlined />} label="Tên đăng nhập" value={display?.username} />
          <InfoItem
            icon={<ClockCircleOutlined />}
            label="Đăng nhập gần nhất"
            value={formatDateTime(display?.last_login)}
          />
        </div>
      </section>
    </Spin>
  )

  const passwordTab = (
    <Form form={passwordForm} layout="vertical" onFinish={handleChangePassword} requiredMark={false}>
      <div className="pm-note">
        <SafetyCertificateOutlined />
        <span>
          Mật khẩu mới tối thiểu 8 ký tự, gồm chữ thường, chữ hoa, số và ký tự đặc biệt.
          Sau khi đổi, các thiết bị khác sẽ bị đăng xuất.
        </span>
      </div>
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
        rules={[{ required: true, message: 'Vui lòng nhập mật khẩu mới' }, strongPasswordRule]}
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
              if (!value || getFieldValue('new_password') === value) return Promise.resolve()
              return Promise.reject(new Error('Mật khẩu xác nhận không khớp'))
            },
          }),
        ]}
      >
        <Input.Password placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" />
      </Form.Item>
      <div className="pm-footer">
        <Button onClick={() => setActiveTab('info')}>Hủy</Button>
        <Button type="primary" htmlType="submit" loading={changingPassword}>
          Đổi mật khẩu
        </Button>
      </div>
    </Form>
  )

  return (
    <Modal
      title="Thông tin cá nhân"
      open={open}
      onCancel={onClose}
      footer={null}
      destroyOnClose
      width={560}
      className="profile-modal"
    >
      <div className="pm-hero">
        <div className="pm-avatar">
          <Spin spinning={savingAvatar}>
            <UserAvatar user={display} size={88} className="app-user-avatar pm-avatar-img" />
          </Spin>
          <button
            type="button"
            className="pm-avatar-btn"
            onClick={pickAvatar}
            disabled={savingAvatar}
            aria-label={hasAvatar ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện'}
            title={hasAvatar ? 'Đổi ảnh đại diện' : 'Tải ảnh đại diện'}
          >
            <CameraOutlined />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={AVATAR_ACCEPT}
            style={{ display: 'none' }}
            onChange={handleAvatarFile}
          />
        </div>
        <div className="pm-hero-meta">
          <div className="pm-name">{display?.full_name || display?.username || '—'}</div>
          <div className="pm-tags">
            <Tag color={roleMeta.color} bordered={false}>{roleMeta.name}</Tag>
            {display?.username && <span className="pm-username">@{display.username}</span>}
          </div>
          {subtitle && <div className="pm-subtitle">{subtitle}</div>}
          <div className="pm-avatar-actions">
            <Button size="small" icon={<CameraOutlined />} onClick={pickAvatar} disabled={savingAvatar}>
              {hasAvatar ? 'Đổi ảnh' : 'Tải ảnh lên'}
            </Button>
            {hasAvatar && (
              <Popconfirm title="Gỡ ảnh đại diện?" okText="Gỡ" cancelText="Hủy" onConfirm={handleRemoveAvatar}>
                <Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={savingAvatar}>
                  Gỡ
                </Button>
              </Popconfirm>
            )}
            <span className="pm-hint">PNG, JPG, WEBP · tối đa 5 MB</span>
          </div>
        </div>
      </div>

      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        className="pm-tabs"
        items={[
          { key: 'info', label: <span><UserOutlined /> Thông tin</span>, children: infoTab },
          { key: 'password', label: <span><LockOutlined /> Đổi mật khẩu</span>, children: passwordTab },
        ]}
      />
    </Modal>
  )
}

export default ProfileModal
