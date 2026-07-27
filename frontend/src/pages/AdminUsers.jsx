import { useEffect, useState } from 'react'
import { Table, Tag, Card, Row, Col, Statistic, Avatar, Space, Button, Empty, Input, Modal, Form, Select, message, Popconfirm, Badge, Tooltip, Divider } from 'antd'
import { UserOutlined, ReloadOutlined, SearchOutlined, SafetyOutlined, PlusOutlined, EditOutlined, DeleteOutlined, LockOutlined, CheckCircleOutlined, DashboardOutlined, ProjectOutlined, HomeOutlined, ToolOutlined, SettingOutlined, AlertOutlined, TeamOutlined, BarChartOutlined, UsergroupAddOutlined } from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { mergeSystemRoles, permissionsForRoleCode } from '../utils/rolePermissions'

// Định nghĩa các hạng mục và quyền
const MODULES = [
  { key: 'dashboard', label: 'Dashboard', permissions: ['view'], icon: <DashboardOutlined /> },
  { key: 'projects', label: 'Quản lý Dự Án', permissions: ['view', 'create', 'edit', 'delete'], icon: <ProjectOutlined /> },
  { key: 'buildings', label: 'Công Trình Bảo Trì', permissions: ['view', 'create', 'edit', 'delete'], icon: <HomeOutlined /> },
  { key: 'equipment', label: 'Thiết bị', permissions: ['view', 'create', 'edit', 'delete'], icon: <ToolOutlined /> },
  { key: 'maintenance', label: 'Bảo trì', permissions: ['view', 'create', 'edit', 'delete'], icon: <SettingOutlined /> },
  { key: 'incidents', label: 'Bảo trì & Sửa chữa', permissions: ['view', 'create', 'edit', 'delete'], icon: <AlertOutlined /> },
  { key: 'assignments', label: 'Điều phối công việc', permissions: ['view', 'create', 'edit', 'delete'], icon: <TeamOutlined /> },
  { key: 'reports', label: 'Báo Cáo', permissions: ['view'], icon: <BarChartOutlined /> },
  { key: 'users_admin', label: 'Quản trị', permissions: ['view', 'create', 'edit', 'delete'], icon: <SafetyOutlined /> },
  { key: 'users_employee', label: 'Nhân viên', permissions: ['view', 'create', 'edit', 'delete'], icon: <UsergroupAddOutlined /> },
]

const PERMISSION_LABELS = {
  view: 'Xem',
  create: 'Tạo',
  edit: 'Sửa',
  delete: 'Xóa',
}

const AdminUsers = () => {
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [userModalVisible, setUserModalVisible] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [selectedRole, setSelectedRole] = useState(null)
  const [form] = Form.useForm()
  

  useEffect(() => {
    fetchUsers()
    fetchRoles()
  }, [])

  const fetchUsers = async () => {
    try {
      setLoading(true)
      const response = await api.get('/users')
      setUsers(getResponseData(response))
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    } finally {
      setLoading(false)
    }
  }

  const fetchRoles = async () => {
    try {
      const response = await api.get('/roles')
      const rolesData = getResponseData(response)
      setRoles(mergeSystemRoles(rolesData || []))
    } catch (error) {
      console.error('Error fetching roles:', error)
      setRoles(mergeSystemRoles([]))
    }
  }

  // Helper function to check if a role code is an admin role
  // Admin roles are roles that exist in the roles table (from API) and are not employee roles (manager, technician)
  const isAdminRole = (roleCode) => {
    if (!roleCode) return false
    // Employee roles (these should show in EmployeeUsers page)
    const employeeRoles = ['manager', 'technician']
    if (employeeRoles.includes(roleCode)) return false
    // If role exists in roles table, it's an admin role
    const role = roles.find(r => r.code === roleCode)
    return !!role || roleCode === 'admin' // Fallback: 'admin' is always an admin role
  }

  const getStats = () => {
    const adminUsers = users.filter(u => isAdminRole(u.role))
    const total = adminUsers.length
    const active = adminUsers.filter(u => u.status === 'active').length
    return { total, active }
  }

  const stats = getStats()

  const getRoleColor = (roleCode) => {
    const role = roles.find(r => r.code === roleCode)
    if (role) return 'blue'
    // Fallback colors
    if (roleCode === 'admin') return 'red'
    if (roleCode === 'manager') return 'orange'
    if (roleCode === 'technician') return 'blue'
    return 'default'
  }

  const getRoleLabel = (roleCode) => {
    const role = roles.find(r => r.code === roleCode)
    return role?.name || roleCode
  }

  const getRolePermissions = (roleCode) => {
    const role = roles.find(r => r.code === roleCode)
    return role?.permissions || {}
  }

  const getPermissionsCount = (permissions) => {
    if (!permissions || typeof permissions !== 'object') return 0
    return Object.keys(permissions).reduce((count, moduleKey) => {
      const modulePerms = permissions[moduleKey]
      if (modulePerms && typeof modulePerms === 'object') {
        return count + Object.values(modulePerms).filter(Boolean).length
      }
      return count
    }, 0)
  }

  const filteredUsers = users
    .filter(user => isAdminRole(user.role))
    .filter(user => {
      if (!searchText) return true
      const searchLower = searchText.toLowerCase()
      return (
        user.username?.toLowerCase().includes(searchLower) ||
        user.full_name?.toLowerCase().includes(searchLower) ||
        user.email?.toLowerCase().includes(searchLower) ||
        user.department?.toLowerCase().includes(searchLower)
      )
    })

  const handleAddUser = () => {
    setEditingUser(null)
    setSelectedRole(null)
    form.resetFields()
    form.setFieldsValue({ 
      role: 'admin',
      status: 'active',
    })
    // Set selected role để hiển thị permissions
    const defaultRole = roles.find(r => r.code === 'admin')
    if (defaultRole) {
      setSelectedRole(defaultRole)
    }
    setUserModalVisible(true)
  }


  const handleEditUser = (user) => {
    setEditingUser(user)
    const userRole = roles.find(r => r.code === user.role)
    setSelectedRole(userRole || null)
    form.setFieldsValue({
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone || '',
      department: user.department || '',
      role: user.role,
      status: user.status,
    })
    setUserModalVisible(true)
  }

  const handleDeleteUser = async (userId) => {
    try {
      await api.delete(`/users/${userId}`)
      message.success('Xóa người dùng thành công')
      fetchUsers()
    } catch (error) {
      message.error('Xóa người dùng thất bại')
      console.error('Error deleting user:', error)
    }
  }

  const handleUserSubmit = async (values) => {
    try {
      // Lấy permissions từ role đã chọn
      const selectedRoleData = roles.find(r => r.code === values.role)
      const permissions = permissionsForRoleCode(values.role, selectedRoleData)
      
      const submitData = {
        ...values,
        permissions, // Gửi permissions từ role
      }
      
      if (editingUser) {
        await api.patch(`/users/${editingUser.id}/`, submitData)
        message.success('Cập nhật người dùng thành công')
      } else {
        if (!values.password) {
          message.error('Vui lòng nhập mật khẩu')
          return
        }
        await api.post('/users/', submitData)
        message.success('Thêm người dùng thành công')
      }
      setUserModalVisible(false)
      form.resetFields()
      setEditingUser(null)
      setSelectedRole(null)
      fetchUsers()
    } catch (error) {
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && typeof error.response.data === 'object' && Object.keys(error.response.data).length > 0
                            ? Object.entries(error.response.data).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join('; ')
                            : null) ||
                          'Có lỗi xảy ra'
      message.error(errorMessage || (editingUser ? 'Cập nhật người dùng thất bại' : 'Thêm người dùng thất bại'))
      console.error('Error saving user:', error)
    }
  }

  const handleRoleChange = (roleCode) => {
    const role = roles.find(r => r.code === roleCode)
    setSelectedRole(role || null)
  }

  const getColumns = () => [
    {
      title: 'Người dùng',
      key: 'user',
      render: (_, record) => (
        <Space>
          <Avatar icon={<UserOutlined />} style={{ backgroundColor: '#667eea' }} />
          <div>
            <div style={{ fontWeight: 500 }}>{record.full_name || record.username}</div>
            <div style={{ fontSize: 12, color: '#999' }}>{record.username}</div>
          </div>
        </Space>
      ),
    },
    {
      title: 'Email',
      dataIndex: 'email',
      key: 'email',
      render: (text) => text || '-',
    },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      key: 'role',
      render: (role) => (
        <Tag color={getRoleColor(role)}>{getRoleLabel(role)}</Tag>
      ),
    },
    {
      title: 'Phòng ban',
      dataIndex: 'department',
      key: 'department',
      render: (text) => text || '-',
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status) => (
        <Tag color={status === 'active' ? 'success' : 'default'}>
          {status === 'active' ? 'Hoạt động' : 'Ngừng'}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Sửa">
            <Button
              type="link"
              icon={<EditOutlined />}
              onClick={() => handleEditUser(record)}
              size="small"
            />
          </Tooltip>
          <Popconfirm
            title="Bạn có chắc chắn muốn xóa người dùng này?"
            onConfirm={() => handleDeleteUser(record.id)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Tooltip title="Xóa">
              <Button
                type="link"
                danger
                icon={<DeleteOutlined />}
                size="small"
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Header */}
      <div
        className="fade-in"
        style={{
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          padding: '24px 32px',
          borderRadius: 16,
          marginBottom: 24,
          boxShadow: '0 8px 32px rgba(102, 126, 234, 0.3)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -50,
            right: -50,
            width: 200,
            height: 200,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(40px)',
            animation: 'float 6s ease-in-out infinite',
          }}
        />
        <Row justify="space-between" align="middle" style={{ position: 'relative', zIndex: 1 }}>
          <Col>
            <h1 style={{ 
              color: '#fff', 
              margin: 0, 
              fontSize: 24, 
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}>
              <SafetyOutlined className="pulse" />
              Quản lý Quản trị viên
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Danh sách tài khoản quản trị viên dùng để đăng nhập App
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={fetchUsers}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.3)'
                  e.currentTarget.style.transform = 'rotate(180deg)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.2)'
                  e.currentTarget.style.transform = 'rotate(0deg)'
                }}
              >
                Làm mới
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleAddUser}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.3)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'rgba(255,255,255,0.2)'
                }}
              >
                Thêm người dùng
              </Button>
            </Space>
          </Col>
        </Row>
      </div>

      {/* Statistics */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={12}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #ff4d4f',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            bodyStyle={{ padding: '12px 16px' }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#ff4d4f', marginBottom: 4 }}>
              {stats.total}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Tổng quản trị viên</div>
          </Card>
        </Col>
        <Col xs={12} sm={12}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #52c41a',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            bodyStyle={{ padding: '12px 16px' }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#52c41a', marginBottom: 4 }}>
              {stats.active}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Đang hoạt động</div>
          </Card>
        </Col>
      </Row>

      {/* Search */}
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 24,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Input
          placeholder="Tìm kiếm theo tên, username, email..."
          prefix={<SearchOutlined />}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          allowClear
          size="large"
          style={{ borderRadius: 8 }}
        />
      </Card>

      {/* Table */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        {filteredUsers.length > 0 ? (
          <Table
            columns={getColumns()}
            dataSource={filteredUsers}
            rowKey="id"
            loading={loading}
            pagination={{
              pageSize: 20,
              showSizeChanger: true,
              showTotal: (total) => `Tổng ${total} quản trị viên`,
            }}
          />
        ) : (
          <Empty description="Không có quản trị viên nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </Card>

      {/* User Modal */}
      <Modal
        title={editingUser ? 'Sửa người dùng' : 'Thêm người dùng'}
        open={userModalVisible}
        onCancel={() => {
          setUserModalVisible(false)
          form.resetFields()
          setEditingUser(null)
          setSelectedRole(null)
        }}
        onOk={() => form.submit()}
        width={900}
        style={{ top: 20 }}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleUserSubmit}
        >
          <Form.Item
            name="username"
            label="Tên đăng nhập"
            rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
          >
            <Input placeholder="Nhập tên đăng nhập" disabled={!!editingUser} />
          </Form.Item>
          <Form.Item
            name="email"
            label="Email"
            rules={[
              { required: true, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input placeholder="Nhập email" />
          </Form.Item>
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
          >
            <Input placeholder="Nhập số điện thoại" />
          </Form.Item>
          <Form.Item
            name="department"
            label="Phòng ban"
          >
            <Input placeholder="Nhập phòng ban" />
          </Form.Item>
          <Form.Item
            name="role"
            label="Vai trò"
            rules={[{ required: true, message: 'Vui lòng chọn vai trò' }]}
          >
            <Select 
              placeholder="Chọn vai trò"
              onChange={handleRoleChange}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {roles.map(role => (
                <Select.Option key={role.code} value={role.code}>
                  {role.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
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
          {!editingUser && (
            <Form.Item
              name="password"
              label="Mật khẩu"
              rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
            >
              <Input.Password placeholder="Nhập mật khẩu" />
            </Form.Item>
          )}
          
          {selectedRole && (
            <>
              <Divider orientation="left">
                <Space>
                  <LockOutlined />
                  <span style={{ fontWeight: 600 }}>Phân quyền từ vai trò: {selectedRole.name}</span>
                </Space>
              </Divider>
              
              <div
                style={{
                  border: '1px solid #d9d9d9',
                  borderRadius: 8,
                  padding: '16px',
                  background: '#fafafa',
                  maxHeight: '400px',
                  overflowY: 'auto',
                }}
              >
                {(() => {
                  const modulesWithPermissions = MODULES.filter(module => {
                    const modulePerms = selectedRole.permissions?.[module.key] || {}
                    return Object.values(modulePerms).some(Boolean)
                  })
                  
                  if (modulesWithPermissions.length === 0) {
                    return (
                      <div style={{ textAlign: 'center', padding: '20px', color: '#999' }}>
                        Vai trò này chưa được cấu hình quyền. Vui lòng cấu hình tại trang <strong>Phân quyền</strong>.
                      </div>
                    )
                  }
                  
                  return modulesWithPermissions.map((module, index) => {
                    const modulePerms = selectedRole.permissions?.[module.key] || {}
                    
                    return (
                      <div
                        key={module.key}
                        style={{
                          padding: '16px',
                          marginBottom: index < modulesWithPermissions.length - 1 ? 12 : 0,
                          background: '#fff',
                          borderRadius: 8,
                          border: '1px solid #e8e8e8',
                        }}
                      >
                        {/* Module Header */}
                        <Row
                          align="middle"
                          gutter={[16, 8]}
                          style={{
                            marginBottom: 12,
                            paddingBottom: 12,
                            borderBottom: '1px solid #f0f0f0',
                          }}
                        >
                          <Col flex="auto">
                            <Space>
                              <span style={{ color: '#1890ff', fontSize: 18 }}>
                                {module.icon}
                              </span>
                              <span style={{ fontWeight: 600, fontSize: 15 }}>
                                {module.label}
                              </span>
                              <Tag color="blue" style={{ fontSize: 12 }}>
                                {Object.values(modulePerms).filter(Boolean).length} quyền
                              </Tag>
                            </Space>
                          </Col>
                        </Row>
                        
                        {/* Permissions Row */}
                        <Row gutter={[16, 8]}>
                          {module.permissions.map(perm => {
                            const hasPerm = modulePerms[perm] === true
                            if (!hasPerm) return null
                            
                            return (
                              <Col key={`${module.key}:${perm}`}>
                                <Tag color="success" style={{ fontSize: 14, padding: '4px 12px' }}>
                                  <CheckCircleOutlined style={{ marginRight: 4 }} />
                                  {PERMISSION_LABELS[perm] || perm}
                                </Tag>
                              </Col>
                            )
                          })}
                        </Row>
                      </div>
                    )
                  })
                })()}
              </div>
            </>
          )}
          
          {!selectedRole && (
            <div style={{ 
              padding: '20px', 
              textAlign: 'center', 
              color: '#999',
              border: '1px dashed #d9d9d9',
              borderRadius: 8,
            }}>
              Vui lòng chọn vai trò để xem phân quyền
            </div>
          )}
        </Form>
      </Modal>
    </div>
  )
}

export default AdminUsers
