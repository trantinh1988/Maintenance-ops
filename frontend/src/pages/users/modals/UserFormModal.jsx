import { useEffect } from 'react'
import { Drawer, Form, Input, Select, Space, AutoComplete, Button } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import { roleMissingPermissions } from '../userAdminUtils'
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

  const selectedRoleCode = Form.useWatch('role', form)
  const phoneValue = Form.useWatch('phone', form)
  const isAdminCreate = mode === 'admin' && !editingUser
  const isProjectManagerCreate = selectedRoleCode === 'project_manager' && isAdminCreate
  const isEmployeeCreate = mode === 'employee' && !editingUser

  // Vai trò form quản trị: bỏ kỹ thuật viên và vai trò đang ngừng (trừ vai trò hiện tại khi sửa)
  const adminRoles = (roles || []).filter((role) => {
    if (role.code === 'technician') return false
    const inactive = (role.status || 'active') === 'inactive'
    if (inactive && role.code !== editingUser?.role) return false
    return true
  })
  const selectedRole = (roles || []).find((role) => role.code === selectedRoleCode)
  const selectedRoleMissing = roleMissingPermissions(selectedRole)
  const phoneConflict = (peerUsers || []).find((user) => (
    user?.phone
    && phoneValue
    && String(user.phone).trim() === String(phoneValue).trim()
    && user.id !== editingUser?.id
  ))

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

  // Danh sách gợi ý nhân viên cho trường "Họ và tên" khi tạo admin
  // Nguồn: hồ sơ nhân viên (Kỹ thuật và Đội ngoài), đã lọc sẵn từ props
  const employeeNameOptions = (employeeUsers || []).map((u) => ({
    value: u.full_name || u.username,
    label: (
      <span>
        {u.full_name || u.username}
        {u.employee_code && (
          <span style={{ color: '#1677ff', marginLeft: 6, fontSize: 11 }}>[{u.employee_code}]</span>
        )}
        {u.department && <span style={{ color: '#999', marginLeft: 6 }}>— {u.department}</span>}
      </span>
    ),
    employeeId: u.id,
  }))

  // Khi người dùng chọn tên từ danh sách nhân viên → tự động điền các trường liên quan
  const handleEmployeeSelect = (_value, option) => {
    const emp = (employeeUsers || []).find((u) => u.id === option.employeeId)
    if (!emp) return
    const updates = {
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
    const matched = (employeeUsers || []).find((u) => (u.full_name || u.username) === value)
    if (!matched) {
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
          help={isAdminCreate && (employeeUsers || []).length > 0
            ? 'Nhập để tìm kiếm nhân viên (gồm Đội ngoài), chọn để tự động điền thông tin'
            : undefined}
        >
          {isAdminCreate ? (
            <AutoComplete
              options={employeeNameOptions}
              placeholder="Nhập tên hoặc mã NV để tìm kiếm"
              filterOption={(inputValue, option) => {
                const q = inputValue.toLowerCase()
                const emp = (employeeUsers || []).find((u) => u.id === option.employeeId)
                return (
                  String(option.value).toLowerCase().includes(q) ||
                  (emp?.employee_code || '').toLowerCase().includes(q) ||
                  (emp?.department || '').toLowerCase().includes(q)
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
            extra={selectedRole ? (
              <span style={{ color: selectedRoleMissing ? '#d48806' : undefined }}>
                {[
                  selectedRole.description,
                  selectedRoleMissing
                    ? 'Vai trò này chưa được cấp quyền — tài khoản sẽ không mở được menu'
                    : null,
                ].filter(Boolean).join(' · ')}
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
