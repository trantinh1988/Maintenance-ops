import { useEffect, useRef, useState } from 'react'
import { Drawer, Form, Input, Select, Space, AutoComplete, Button, Typography, message } from 'antd'
import { UserOutlined, SendOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../../utils/api'
import useIsMobile from '../../../hooks/useIsMobile'
import { fold, roleMissingPermissions, rosterForAdminNamePicker, sortRoles } from '../userAdminUtils'
import '../../Maintenance/maintenance.css'

/**
 * Drawer tạo / sửa người dùng (đồng bộ kiểu thao tác với trang Sửa chữa).
 *
 * mode = 'admin'    → tạo quản trị viên (có username/password, chọn vai trò)
 * mode = 'employee' → tạo nhân viên từ module HR (không username/password;
 *                     backend tự sinh username và gán role = technician)
 *
 * Props:
 *   open          - boolean
 *   mode          - 'admin' | 'employee'
 *   editingUser   - object | null
 *   roles         - array  (danh sách vai trò — chỉ dùng cho admin mode)
 *   departments   - array  (danh sách phòng ban active)
 *   employeeUsers - array  (danh sách nhân viên để gợi ý khi tạo admin)
 *   onSave(values, meta) - { mode, editingUser, employeeSource, keepOpen }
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
  const phoneValue = Form.useWatch('phone', form)
  const employeeSourceId = Form.useWatch('employee_source_id', form)
  const pickingName = useRef(false)
  const isAdminCreate = mode === 'admin' && !editingUser
  const isProjectManagerCreate = selectedRoleCode === 'project_manager' && isAdminCreate
  const isEmployeeCreate = mode === 'employee' && !editingUser

  // Toàn bộ vai trò từ tab Vai trò — kể cả kỹ thuật viên và vai trò tùy chỉnh
  const adminRoles = sortRoles(roles || [])
  const selectedRole = (roles || []).find((role) => role.code === selectedRoleCode)
  const selectedRoleMissing = roleMissingPermissions(selectedRole)
  const selectedEmployee = (employeeUsers || []).find(
    (user) => String(user.id) === String(employeeSourceId || ''),
  )
  const phoneConflict = (peerUsers || []).find((user) => {
    if (!user?.phone || !phoneValue) return false
    if (String(user.phone).trim() !== String(phoneValue).trim()) return false
    if (editingUser && user.id === editingUser.id) return false
    if (employeeSourceId && String(user.id) === String(employeeSourceId)) return false
    if (selectedEmployee && fold(selectedEmployee.full_name) === fold(user.full_name)) return false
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
      if (action === 'test') {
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

  const suggestPmUsername = (employeeUsername) => {
    if (!employeeUsername) return ''
    const base = `${employeeUsername}.pm`
    if (!(employeeUsers || []).some((u) => u.username === base)) return base
    let n = 1
    while ((employeeUsers || []).some((u) => u.username === `${employeeUsername}.pm${n}`)) n += 1
    return `${employeeUsername}.pm${n}`
  }

  const handleCancel = () => {
    form.resetFields()
    onClose()
  }

  const handleFinish = async (values, { keepOpen = false } = {}) => {
    const employeeSource = values.employee_source_id
      ? (employeeUsers || []).find((u) => u.id === values.employee_source_id)
      : null
    const ok = await onSave(values, { mode, editingUser, employeeSource, keepOpen })
    if (ok && keepOpen && isEmployeeCreate) {
      form.resetFields()
      form.setFieldsValue({ role: 'technician', status: 'active' })
    }
  }

  const nameRoster = rosterForAdminNamePicker(employeeUsers)
  const sharedNames = nameRoster.reduce((counts, user) => {
    const key = (user.full_name || '').trim().toLocaleLowerCase('vi')
    counts.set(key, (counts.get(key) || 0) + 1)
    return counts
  }, new Map())
  const employeeNameOptions = nameRoster.map((user) => {
    const name = (user.full_name || '').trim()
    const shared = sharedNames.get(name.toLocaleLowerCase('vi')) > 1
    const code = (user.employee_code || '').trim()
    const label = shared && code ? `${name} · ${code}` : name
    return { value: label, label, employeeId: user.id }
  })

  // Khi người dùng chọn tên từ danh sách nhân viên → tự động điền các trường liên quan
  const handleEmployeeSelect = (_value, option) => {
    const emp = nameRoster.find((user) => user.id === option?.employeeId)
    if (!emp) return
    pickingName.current = true
    const updates = {
      full_name: (emp.full_name || '').trim(),
      employee_source_id: emp.id,
      phone: emp.phone || '',
      department: emp.department || '',
    }
    // Với Project Manager: gợi ý thêm username dạng {username_nhân_viên}.pm
    if (isProjectManagerCreate) {
      updates.username = suggestPmUsername(emp.username)
    }
    form.setFieldsValue(updates)
  }

  // Khi người dùng tự nhập tên (không chọn từ danh sách) → xoá liên kết nhân viên
  const handleFullNameChange = (value) => {
    if (pickingName.current) {
      pickingName.current = false
      return
    }
    const text = String(value || '').trim()
    const source = nameRoster.find((user) => String(user.id) === String(form.getFieldValue('employee_source_id') || ''))
    if (source && text === (source.full_name || '').trim()) return
    const picked = employeeNameOptions.some((option) => option.value === text)
    const matched = nameRoster.some((user) => (user.full_name || '').trim() === text)
    if (!picked && !matched) {
      form.setFieldsValue({ employee_source_id: undefined })
    }
  }

  return (
    <Drawer
      title={
        <Space>
          <UserOutlined />
          {editingUser
            ? 'Sửa người dùng'
            : mode === 'employee'
              ? 'Thêm nhân viên'
              : 'Thêm quản trị viên'}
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

        {/* Trường ẩn lưu ID nhân viên được chọn (dùng khi tạo admin) */}
        {isAdminCreate && (
          <Form.Item name="employee_source_id" hidden>
            <Input />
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
            help={isProjectManagerCreate
              ? 'Tự đề xuất dạng {username_nhân_viên}.pm khi chọn nhân viên'
              : undefined}
          >
            <Input placeholder="Nhập tên đăng nhập" disabled={!!editingUser} />
          </Form.Item>
        )}

        {/* Họ và tên — Admin tạo mới: AutoComplete tìm kiếm từ danh sách nhân viên */}
        <Form.Item
          name="full_name"
          label="Họ và tên"
          rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
          help={isAdminCreate && nameRoster.length > 0
            ? 'Chọn nhân viên hoặc Đội ngoài để điền số điện thoại và phòng ban'
            : undefined}
        >
          {isAdminCreate ? (
            <AutoComplete
              options={employeeNameOptions}
              placeholder="Nhập họ và tên"
              filterOption={(inputValue, option) => {
                const q = String(inputValue || '').toLowerCase()
                const emp = nameRoster.find((user) => user.id === option?.employeeId)
                return (
                  String(option.value).toLowerCase().includes(q)
                  || (emp?.employee_code || '').toLowerCase().includes(q)
                  || (emp?.full_name || '').toLowerCase().includes(q)
                )
              }}
              onSelect={handleEmployeeSelect}
              onChange={handleFullNameChange}
              allowClear
            />
          ) : (
            <Input placeholder="Nhập họ và tên" />
          )}
        </Form.Item>

        <Form.Item
          name="phone"
          label="Số điện thoại"
          rules={[{ required: true, message: 'Vui lòng nhập số điện thoại' }]}
          extra={phoneConflict ? (
            <span style={{ color: '#d48806' }}>
              Số này đang gắn với {phoneConflict.full_name || phoneConflict.username}
            </span>
          ) : null}
        >
          <Input placeholder="Nhập số điện thoại" />
        </Form.Item>

        {mode === 'employee' && editingUser?.id && (
          <Form.Item label="Telegram" extra="Nhân viên mở liên kết và bấm Start trong Telegram.">
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              <Typography.Text>
                {telegram?.linked
                  ? `Đã liên kết${telegram.username ? ` (@${telegram.username})` : ''}`
                  : 'Chưa liên kết'}
              </Typography.Text>
              {telegram?.start_url ? (
                <Typography.Text copyable={{ text: telegram.start_url }} type="secondary">
                  {telegram.start_url}
                </Typography.Text>
              ) : null}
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
              </Space>
            </Space>
          </Form.Item>
        )}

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
              <span style={{ color: '#999', fontSize: 13 }}>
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
              <span style={{ color: '#d48806' }}>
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

        {/* Mật khẩu — chỉ dành cho admin mode */}
        {mode === 'admin' && !editingUser && (
          <Form.Item
            name="password"
            label="Mật khẩu"
            rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
          >
            <Input.Password placeholder="Nhập mật khẩu" />
          </Form.Item>
        )}

        {/* Đổi mật khẩu khi sửa admin */}
        {mode === 'admin' && editingUser && (
          <Form.Item
            name="password"
            label="Đổi mật khẩu"
            help="Để trống nếu không muốn thay đổi mật khẩu"
          >
            <Input.Password placeholder="Nhập mật khẩu mới (không bắt buộc)" />
          </Form.Item>
        )}
      </Form>
    </Drawer>
  )
}

export default UserFormModal
