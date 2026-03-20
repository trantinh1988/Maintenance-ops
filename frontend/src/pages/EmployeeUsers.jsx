import { useEffect, useState } from 'react'
import { Table, Tag, Card, Row, Col, Statistic, Avatar, Space, Button, Empty, Input, Modal, Form, Select, message, Popconfirm, Badge } from 'antd'
import { UserOutlined, ReloadOutlined, SearchOutlined, UsergroupAddOutlined, PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'

const EmployeeUsers = () => {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [userModalVisible, setUserModalVisible] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [roles] = useState([
    { id: 'admin', code: 'admin', name: 'Quản trị viên', description: 'Quyền quản trị cao nhất', color: 'red' },
    { id: 'manager', code: 'manager', name: 'Quản lý', description: 'Quyền quản lý và phân công công việc', color: 'orange' },
    { id: 'technician', code: 'technician', name: 'Kỹ thuật viên', description: 'Quyền thực hiện công việc bảo trì', color: 'blue' },
  ])
  const [form] = Form.useForm()

  useEffect(() => {
    fetchUsers()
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

  // Helper function to check if a role code is an employee role
  // Employee roles are: 'manager', 'technician'
  // Also includes roles that don't exist in the roles table (legacy roles)
  const isEmployeeRole = (roleCode) => {
    if (!roleCode) return false
    // Employee roles (these should show in EmployeeUsers page)
    const employeeRoles = ['manager', 'technician']
    return employeeRoles.includes(roleCode)
  }

  const getStats = () => {
    const employeeUsers = users.filter(u => isEmployeeRole(u.role))
    const total = employeeUsers.length
    const active = employeeUsers.filter(u => u.status === 'active').length
    return { total, active }
  }

  const stats = getStats()

  const getRoleColor = (roleCode) => {
    const role = roles.find(r => r.code === roleCode)
    return role?.color || 'default'
  }

  const getRoleLabel = (roleCode) => {
    const role = roles.find(r => r.code === roleCode)
    return role?.name || roleCode
  }

  const filteredUsers = users
    .filter(user => isEmployeeRole(user.role))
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
    form.resetFields()
    form.setFieldsValue({ role: 'technician' })
    setUserModalVisible(true)
  }

  const handleEditUser = (user) => {
    setEditingUser(user)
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
      if (editingUser) {
        await api.patch(`/users/${editingUser.id}/`, values)
        message.success('Cập nhật người dùng thành công')
      } else {
        await api.post('/users/', values)
        message.success('Thêm người dùng thành công')
      }
      setUserModalVisible(false)
      form.resetFields()
      setEditingUser(null)
      fetchUsers()
    } catch (error) {
      message.error(editingUser ? 'Cập nhật người dùng thất bại' : 'Thêm người dùng thất bại')
      console.error('Error saving user:', error)
    }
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
        <Space>
          <Button
            type="link"
            icon={<EditOutlined />}
            onClick={() => handleEditUser(record)}
            size="small"
          >
            Sửa
          </Button>
          <Popconfirm
            title="Bạn có chắc chắn muốn xóa người dùng này?"
            onConfirm={() => handleDeleteUser(record.id)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button
              type="link"
              danger
              icon={<DeleteOutlined />}
              size="small"
            >
              Xóa
            </Button>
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
              <UsergroupAddOutlined className="pulse" />
              Quản lý Nhân viên
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Danh sách nhân viên dùng để phân công công việc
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
              borderTop: '4px solid #1890ff',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            bodyStyle={{ padding: '12px 16px' }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#1890ff', marginBottom: 4 }}>
              {stats.total}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Tổng nhân viên</div>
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
              showTotal: (total) => `Tổng ${total} nhân viên`,
            }}
          />
        ) : (
          <Empty description="Không có nhân viên nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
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
        }}
        onOk={() => form.submit()}
        width={600}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleUserSubmit}
        >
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
            <Select placeholder="Chọn vai trò">
              {roles.filter(role => role.code !== 'admin').map(role => (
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
        </Form>
      </Modal>
    </div>
  )
}

export default EmployeeUsers
