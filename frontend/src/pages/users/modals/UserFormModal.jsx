import { useEffect, useState } from 'react'
import { Col, DatePicker, Drawer, Form, Input, Popconfirm, Row, Select, Space, Button, Typography, message } from 'antd'
import dayjs from 'dayjs'
import { UserOutlined, SendOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../../utils/api'
import useIsMobile from '../../../hooks/useIsMobile'
import { TONE } from '../../../theme'
import { linkableStaffProfiles, roleMissingPermissions, sortRoles } from '../userAdminUtils'
import ZaloLinkField from './ZaloLinkField'
import { CONTRACT_TYPE_LABELS } from '../../hr/employeeModel'
import '../../Maintenance/maintenance.css'

const CONTRACT_DATE_FIELDS = ['contract_start_date', 'contract_end_date', 'probation_end_date']
const CONTRACT_TYPE_OPTIONS = Object.entries(CONTRACT_TYPE_LABELS).map(([value, label]) => ({ value, label }))
const toDay = (value) => (value ? dayjs(value) : null)

const PASSWORD_HINT = 'Ít nhất 8 ký tự, không toàn chữ số, không giống tên đăng nhập hay mật khẩu phổ biến.'

/**
 * Drawer tạo / sửa người dùng (đồng bộ kiểu thao tác với trang Sửa chữa).
 *
 * mode = 'admin'    → tài khoản đăng nhập (tên đăng nhập, mật khẩu, vai trò, hồ sơ nhân viên)
 * mode = 'employee' → hồ sơ nhân viên từ module HR (không đăng nhập được;
 *                     backend tự sinh username và gán role = technician)
 *
 * Props:
 *   open          - boolean
 *   mode          - 'admin' | 'employee'
 *   editingUser   - object | null
 *   roles         - array  (danh sách vai trò — chỉ dùng cho admin mode)
 *   departments   - array  (danh sách phòng ban active)
 *   employeeUsers - array  (toàn bộ người dùng; admin mode lấy hồ sơ nhân viên để liên kết)
 *   onSave(values, meta) - { mode, editingUser, keepOpen }
 *   onClose()
 */
const UserFormModal = ({
  open,
  mode,
  editingUser,
  roles,
  departments,
  employeeUsers,
  peerUsers,
  onSave,
  onClose,
}) => {
  const isMobile = useIsMobile()
  const [form] = Form.useForm()
  const [telegram, setTelegram] = useState(null)
  const [telegramBusy, setTelegramBusy] = useState('')

  const selectedRoleCode = Form.useWatch('role', form)
  const contractType = Form.useWatch('contract_type', form)
  const phoneValue = Form.useWatch('phone', form)
  const staffProfileId = Form.useWatch('staff_profile', form)
  const isAdminMode = mode === 'admin'
  const isEmployeeCreate = mode === 'employee' && !editingUser

  // Toàn bộ vai trò từ tab Vai trò — kể cả kỹ thuật viên và vai trò tùy chỉnh
  const adminRoles = sortRoles(roles || [])
  const selectedRole = (roles || []).find((role) => role.code === selectedRoleCode)
  const selectedRoleMissing = roleMissingPermissions(selectedRole)
  const staffProfiles = isAdminMode ? linkableStaffProfiles(employeeUsers, editingUser?.id) : []
  const phoneConflict = (peerUsers || []).find((user) => {
    if (!user?.phone || !phoneValue) return false
    if (String(user.phone).trim() !== String(phoneValue).trim()) return false
    if (editingUser && user.id === editingUser.id) return false
    // Tài khoản và hồ sơ đã liên kết là cùng một người
    if (staffProfileId && String(user.id) === String(staffProfileId)) return false
    if (editingUser && String(user.staff_profile || '') === String(editingUser.id)) return false
    return true
  })

  useEffect(() => {
    if (!open || mode !== 'employee' || !editingUser?.id) {
      setTelegram(null)
      return undefined
    }
    let cancelled = false
    api.get(`/users/${editingUser.id}/telegram/`)
      .then((response) => {
        if (!cancelled) setTelegram(getResponseObject(response))
      })
      .catch(() => {
        if (!cancelled) setTelegram(null)
      })
    return () => {
      cancelled = true
    }
  }, [open, mode, editingUser?.id])

  const refreshTelegram = async (action) => {
    if (!editingUser?.id) return
    setTelegramBusy(action)
    try {
      const response = await api.post(`/users/${editingUser.id}/telegram/`, { action })
      const data = getResponseObject(response)
      if (action === 'unlink') {
        setTelegram(data)
        message.success('Đã hủy liên kết Telegram')
      } else if (action === 'test') {
        message.success(data?.detail || 'Đã gửi tin thử')
        const status = await api.get(`/users/${editingUser.id}/telegram/`)
        setTelegram(getResponseObject(status))
      } else {
        setTelegram(data)
        if (data?.start_url) window.open(data.start_url, '_blank', 'noopener')
      }
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không thực hiện được')
    } finally {
      setTelegramBusy('')
    }
  }

  useEffect(() => {
    if (!open) return
    if (editingUser) {
      form.setFieldsValue({
        username: editingUser.username,
        ...(mode === 'employee' ? { email: editingUser.email || '' } : {}),
        full_name: editingUser.full_name,
        phone: editingUser.phone || '',
        department: editingUser.department || '',
        role: editingUser.role,
        status: editingUser.status,
        password: '',
        employee_code: editingUser.employee_code || '',
        ...(mode === 'employee' ? {
          contract_type: editingUser.contract_type || undefined,
          ...Object.fromEntries(CONTRACT_DATE_FIELDS.map((key) => [key, toDay(editingUser[key])])),
        } : {}),
        ...(mode === 'admin' ? { staff_profile: editingUser.staff_profile ?? undefined } : {}),
      })
    } else {
      form.resetFields()
      // Employee mode: role mặc định technician (ẩn, không cho chọn)
      form.setFieldsValue({
        role: mode === 'employee' ? 'technician' : undefined,
        status: 'active',
      })
    }
  }, [open, editingUser, mode, form])

  const handleCancel = () => {
    form.resetFields()
    onClose()
  }

  const handleFinish = async (rawValues, { keepOpen = false } = {}) => {
    let values = rawValues
    if (mode === 'employee') {
      // Hợp đồng: ngày → 'YYYY-MM-DD', ô trống → null (xóa giá trị cũ khi sửa)
      values = { ...rawValues, contract_type: rawValues.contract_type || null }
      CONTRACT_DATE_FIELDS.forEach((key) => {
        values[key] = rawValues[key] ? rawValues[key].format('YYYY-MM-DD') : null
      })
      // Ô thử việc chỉ hiện với HĐ Thử việc — loại khác thì không gửi, giữ giá trị cũ
      if (values.contract_type !== 'PROBATION') delete values.probation_end_date
    }
    const ok = await onSave(values, { mode, editingUser, keepOpen })
    if (ok && keepOpen && isEmployeeCreate) {
      form.resetFields()
      form.setFieldsValue({ role: 'technician', status: 'active' })
    }
  }

  const staffProfileOptions = staffProfiles.map((user) => {
    const detail = [user.employee_code, user.department].filter(Boolean).join(' · ')
    return {
      value: user.id,
      label: `${user.full_name}${detail ? ` · ${detail}` : ''}${user.linkedTo ? ` (đã gắn @${user.linkedTo.username})` : ''}`,
      disabled: !!user.linkedTo,
    }
  })

  // Chọn hồ sơ nhân viên → điền họ tên, số điện thoại, phòng ban theo hồ sơ
  const handleStaffProfileChange = (value) => {
    const profile = staffProfiles.find((user) => user.id === value)
    if (!profile) return
    form.setFieldsValue({
      full_name: (profile.full_name || '').trim(),
      phone: profile.phone || form.getFieldValue('phone'),
      department: profile.department || form.getFieldValue('department'),
    })
  }

  return (
    <Drawer
      title={
        <Space>
          <UserOutlined />
          {editingUser
            ? (isAdminMode ? 'Sửa tài khoản' : 'Sửa nhân viên')
            : (isAdminMode ? 'Thêm tài khoản' : 'Thêm nhân viên')}
        </Space>
      }
      open={open}
      onClose={handleCancel}
      width={isMobile ? '100%' : 'min(600px, 96vw)'}
      className="mnt-form-drawer"
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={handleCancel}>Đóng</Button>
          {isEmployeeCreate && (
            <Button
              onClick={() =>
                form.validateFields().then((values) => handleFinish(values, { keepOpen: true }))
              }
            >
              Thêm mới
            </Button>
          )}
          <Button type="primary" onClick={() => form.submit()}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" onFinish={(values) => handleFinish(values)}>

        {/* Hồ sơ nhân viên — tài khoản đăng nhập là của người nào */}
        {isAdminMode && (
          <Form.Item
            name="staff_profile"
            label="Hồ sơ nhân viên"
            tooltip="Người phụ trách, tin Telegram và phạm vi công việc của tài khoản tính theo hồ sơ này. Bỏ trống chỉ dùng cho tài khoản hệ thống."
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Chọn nhân viên (tên, mã NV)"
              options={staffProfileOptions}
              onChange={handleStaffProfileChange}
            />
          </Form.Item>
        )}

        {/* Mã NV — chỉ hiện ở employee mode */}
        {mode === 'employee' && (
          <Form.Item
            name="employee_code"
            label="Mã nhân viên"
          >
            <Input placeholder="Nhập mã nhân viên (không bắt buộc)" />
          </Form.Item>
        )}

        {/* Username — ẩn toàn bộ với employee mode */}
        {mode !== 'employee' && (
          <Form.Item
            name="username"
            label="Tên đăng nhập"
            rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
          >
            <Input placeholder="Nhập tên đăng nhập" disabled={!!editingUser} />
          </Form.Item>
        )}

        <Form.Item
          name="full_name"
          label="Họ và tên"
          rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
        >
          <Input placeholder="Nhập họ và tên" />
        </Form.Item>

        <Form.Item
          name="phone"
          label="Số điện thoại"
          rules={[{ required: true, message: 'Vui lòng nhập số điện thoại' }]}
          extra={phoneConflict ? (
            <span style={{ color: TONE.warning.color }}>
              Số này đang gắn với {phoneConflict.full_name || phoneConflict.username}
            </span>
          ) : null}
        >
          <Input placeholder="Nhập số điện thoại" />
        </Form.Item>

        {mode === 'employee' && editingUser?.id && (
          <Form.Item label="Telegram" tooltip="Nhân viên mở liên kết và bấm Start trong Telegram.">
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              <Typography.Text>
                {telegram?.linked
                  ? `Đã liên kết${telegram.username ? ` (@${telegram.username})` : ''}`
                  : 'Chưa liên kết'}
              </Typography.Text>
              {telegram?.start_url ? (
                <Typography.Text copyable={{ text: telegram.start_url }} type="secondary">
                  {telegram.start_url}
                  {telegram.link_expires_at
                    ? ` · dùng một lần, hết hạn ${dayjs(telegram.link_expires_at).format('HH:mm DD/MM')}`
                    : ''}
                </Typography.Text>
              ) : null}
              {telegram && telegram.can_manage === false ? (
                <Typography.Text type="secondary">
                  Chỉ quản trị viên được liên kết / hủy liên kết Telegram cho tài khoản đăng nhập và hồ sơ của tài khoản quản lý.
                </Typography.Text>
              ) : (
              <Space wrap>
                <Button
                  icon={<SendOutlined />}
                  loading={telegramBusy === 'link'}
                  onClick={() => refreshTelegram('link')}
                >
                  Liên kết Telegram
                </Button>
                <Button
                  loading={telegramBusy === 'test'}
                  disabled={!telegram?.linked}
                  onClick={() => refreshTelegram('test')}
                >
                  Gửi thử
                </Button>
                {telegram?.linked ? (
                  <Popconfirm
                    title="Hủy liên kết Telegram?"
                    description="Nhân viên sẽ không nhận tin việc và không bấm nút trên tin được nữa."
                    okText="Hủy liên kết"
                    cancelText="Không"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => refreshTelegram('unlink')}
                  >
                    <Button danger loading={telegramBusy === 'unlink'}>Hủy liên kết</Button>
                  </Popconfirm>
                ) : null}
              </Space>
              )}
            </Space>
          </Form.Item>
        )}
        {mode === 'employee' && editingUser?.id ? <ZaloLinkField userId={editingUser.id} /> : null}

        <Form.Item
          name="department"
          label="Phòng ban"
          rules={[{ required: true, message: 'Vui lòng chọn phòng ban' }]}
        >
          <Select
            placeholder="Chọn phòng ban"
            showSearch
            optionFilterProp="label"
            options={(departments || [])
              .filter((d) => d.status === 'active')
              .map((d) => ({ value: d.name, label: d.name }))}
            notFoundContent={
              <span style={{ color: TONE.neutral.color, fontSize: 13 }}>
                Chưa có phòng ban nào — vào Quản lý Nhân sự → Phòng ban để thêm
              </span>
            }
          />
        </Form.Item>

        {/* Email — chỉ hiện ở employee mode (ẩn hoàn toàn với quản trị viên) */}
        {mode === 'employee' && (
          <Form.Item
            name="email"
            label="Email"
            rules={[{ type: 'email', message: 'Email không hợp lệ' }]}
          >
            <Input placeholder="Nhập email (không bắt buộc)" />
          </Form.Item>
        )}

        {/* Vai trò — chỉ hiện ở admin mode */}
        {mode === 'admin' && (
          <Form.Item
            name="role"
            label="Vai trò"
            rules={[{ required: true, message: 'Vui lòng chọn vai trò' }]}
            extra={selectedRoleMissing ? (
              <span style={{ color: TONE.warning.color }}>
                Vai trò này chưa được cấp quyền — tài khoản sẽ không mở được menu
              </span>
            ) : null}
          >
            <Select
              placeholder="Chọn vai trò"
              showSearch
              optionFilterProp="label"
              options={adminRoles.map((role) => ({
                value: role.code,
                label: role.name,
              }))}
            />
          </Form.Item>
        )}

        <Form.Item
          name="status"
          label="Trạng thái"
          rules={[{ required: true, message: 'Vui lòng chọn trạng thái' }]}
        >
          <Select placeholder="Chọn trạng thái">
            <Select.Option value="active">Hoạt động</Select.Option>
            <Select.Option value="inactive">Ngừng hoạt động</Select.Option>
          </Select>
        </Form.Item>

        {/* Hợp đồng — hồ sơ nhân viên (cả Nhân viên lẫn Đội ngoài) */}
        {mode === 'employee' && (
          <>
            <Typography.Text strong style={{ display: 'block', margin: '4px 0 12px' }}>Hợp đồng</Typography.Text>
            <Form.Item
              name="contract_type"
              label="Loại hợp đồng"
              tooltip="Dùng cho cột Hợp đồng, thẻ «Thử việc» và «HĐ hết hạn» của trang Nhân sự."
            >
              <Select allowClear placeholder="Chọn loại hợp đồng (không bắt buộc)" options={CONTRACT_TYPE_OPTIONS} />
            </Form.Item>
            <Row gutter={12}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="contract_start_date"
                  label="Ngày bắt đầu"
                  tooltip="Cũng là ngày vào làm (thiệp kỷ niệm năm làm việc / chào mừng nhân viên mới)."
                >
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="contract_end_date"
                  label="Ngày hết hạn"
                  tooltip="Để trống nếu hợp đồng không thời hạn. Cảnh báo khi còn ≤ 30 ngày."
                  dependencies={['contract_start_date']}
                  rules={[({ getFieldValue }) => ({
                    validator(_, value) {
                      const start = getFieldValue('contract_start_date')
                      if (!value || !start || !value.isBefore(start, 'day')) return Promise.resolve()
                      return Promise.reject(new Error('Ngày hết hạn phải sau ngày bắt đầu'))
                    },
                  })]}
                >
                  <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" />
                </Form.Item>
              </Col>
            </Row>
            {contractType === 'PROBATION' && (
              <Form.Item
                name="probation_end_date"
                label="Ngày kết thúc thử việc"
                tooltip="Cảnh báo khi còn ≤ 14 ngày."
              >
                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" />
              </Form.Item>
            )}
          </>
        )}

        {/* Mật khẩu — chỉ tài khoản đăng nhập; máy chủ kiểm tra độ mạnh */}
        {isAdminMode && (
          <Form.Item
            name="password"
            label={editingUser ? 'Đặt lại mật khẩu' : 'Mật khẩu'}
            extra={editingUser ? `Để trống nếu không đổi. ${PASSWORD_HINT}` : PASSWORD_HINT}
            rules={[
              ...(editingUser ? [] : [{ required: true, message: 'Vui lòng nhập mật khẩu' }]),
              { min: 8, message: 'Mật khẩu tối thiểu 8 ký tự' },
              { pattern: /\D/, message: 'Mật khẩu không được toàn chữ số' },
            ]}
          >
            <Input.Password
              autoComplete="new-password"
              placeholder={editingUser ? 'Nhập mật khẩu mới (không bắt buộc)' : 'Nhập mật khẩu'}
            />
          </Form.Item>
        )}
      </Form>
    </Drawer>
  )
}

export default UserFormModal
