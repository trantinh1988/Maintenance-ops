import { useEffect, useState } from 'react'
import { Table, Tag, Card, Row, Col, Statistic, Avatar, Space, Button, Empty, Input, Tabs, Badge, Modal, Form, Select, message, Popconfirm, Tooltip, DatePicker } from 'antd'
import { UserOutlined, ReloadOutlined, SearchOutlined, TeamOutlined, SafetyOutlined, UsergroupAddOutlined, PlusOutlined, EditOutlined, DeleteOutlined, SettingOutlined, HistoryOutlined } from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker

const Users = () => {
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [activeTab, setActiveTab] = useState('admin')
  const [userModalVisible, setUserModalVisible] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [roleModalVisible, setRoleModalVisible] = useState(false)
  const [editingRole, setEditingRole] = useState(null)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [loginHistory, setLoginHistory] = useState([])
  const [loginHistoryLoading, setLoginHistoryLoading] = useState(false)
  const [loginHistoryPagination, setLoginHistoryPagination] = useState({ current: 1, pageSize: 20 })
  const [dateRange, setDateRange] = useState(null)
  const [roles, setRoles] = useState([
    { id: 'admin', code: 'admin', name: 'Quản trị viên', description: 'Quyền quản trị cao nhất', color: 'red' },
    { id: 'manager', code: 'manager', name: 'Quản lý', description: 'Quyền quản lý và phân công công việc', color: 'orange' },
    { id: 'technician', code: 'technician', name: 'Kỹ thuật viên', description: 'Quyền thực hiện công việc bảo trì', color: 'blue' },
  ])
  const [form] = Form.useForm()
  const [roleForm] = Form.useForm()

  useEffect(() => {
    fetchUsers()
  }, [])

  useEffect(() => {
    // Reset pagination khi chuyển tab
    setPagination({ current: 1, pageSize: 20 })
    if (activeTab === 'login-history') {
      fetchLoginHistory()
    }
  }, [activeTab])

  useEffect(() => {
    // Reset pagination khi search thay đổi
    setPagination({ current: 1, pageSize: 20 })
  }, [searchText])

  useEffect(() => {
    // Fetch login history when date range changes
    if (activeTab === 'login-history') {
      fetchLoginHistory()
    }
  }, [dateRange])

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

  const fetchLoginHistory = async () => {
    try {
      setLoginHistoryLoading(true)
      let url = '/login-history/'
      const params = new URLSearchParams()
      
      if (dateRange && dateRange.length === 2) {
        params.append('date_from', dateRange[0].format('YYYY-MM-DD'))
        params.append('date_to', dateRange[1].format('YYYY-MM-DD'))
      }
      
      if (searchText) {
        params.append('search', searchText)
      }
      
      if (params.toString()) {
        url += `?${params.toString()}`
      }
      
      const response = await api.get(url)
      setLoginHistory(getResponseData(response))
    } catch (error) {
      console.error('Error fetching login history:', error)
      setLoginHistory([])
      message.error('Không thể tải lịch sử đăng nhập')
    } finally {
      setLoginHistoryLoading(false)
    }
  }

  const getStats = () => {
    const total = users.length
    const active = users.filter(u => u.status === 'active').length
    const admins = users.filter(u => u.role === 'admin').length
    const managers = users.filter(u => u.role === 'manager').length
    const technicians = users.filter(u => u.role === 'technician').length
    // Tổng quản trị = admin + manager
    const adminTotal = admins + managers

    return { total, active, admins, managers, technicians, adminTotal }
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

  const filteredUsers = users.filter(user => {
    if (!searchText) return true
    const searchLower = searchText.toLowerCase()
    return (
      user.username?.toLowerCase().includes(searchLower) ||
      user.full_name?.toLowerCase().includes(searchLower) ||
      user.email?.toLowerCase().includes(searchLower) ||
      user.department?.toLowerCase().includes(searchLower)
    )
  })

  // Filter users by role
  // Tab "Quản trị": Hiển thị user có vai trò "admin" hoặc "manager"
  const adminUsers = filteredUsers.filter(user => user.role === 'admin' || user.role === 'manager')
  // Tab "Nhân viên": Hiển thị các user còn lại (chủ yếu là "technician")
  const employeeUsers = filteredUsers.filter(user => user.role !== 'admin' && user.role !== 'manager')

  const handleAddUser = (defaultRole = null) => {
    setEditingUser(null)
    form.resetFields()
    // Set default role based on active tab
    if (activeTab === 'employee') {
      // Tab "Nhân viên": Mặc định vai trò là "Kỹ thuật viên"
      form.setFieldsValue({ role: 'technician', status: 'active' })
    } else if (defaultRole) {
      // Tab "Quản trị": Sử dụng defaultRole được truyền vào
      form.setFieldsValue({ role: defaultRole, status: 'active' })
    } else {
      form.setFieldsValue({ status: 'active' })
    }
    setUserModalVisible(true)
  }

  const handleEditUser = (user) => {
    setEditingUser(user)
    form.setFieldsValue({
      username: user.username,
      email: user.email || '',
      full_name: user.full_name,
      phone: user.phone || '',
      department: user.department || '',
      role: user.role,
      status: user.status,
      password: '', // Không điền password khi edit
    })
    setUserModalVisible(true)
  }

  const handleDeleteUser = async (userId) => {
    try {
      console.log(`[USER DELETE] Attempting to delete user ${userId}`)
      const response = await api.delete(`/users/${userId}/`)
      console.log(`[USER DELETE] Success:`, response)
      message.success('Xóa người dùng thành công')
      fetchUsers()
    } catch (error) {
      console.error('[USER DELETE] Error:', error)
      console.error('[USER DELETE] Error response:', error.response)
      console.error('[USER DELETE] Error data:', error.response?.data)
      const errorMsg = error.response?.data?.detail || error.response?.data?.message || error.message || 'Xóa người dùng thất bại'
      message.error(errorMsg, 5)
    }
  }

  const handleUserSubmit = async (values) => {
    try {
      if (editingUser) {
        // Update user
        const updateData = { ...values }
        
        // Không gửi password nếu rỗng hoặc không có
        if (!updateData.password || updateData.password.trim() === '') {
          delete updateData.password
        }
        
        // Không gửi username khi edit (giữ nguyên username cũ)
        delete updateData.username
        
        await api.patch(`/users/${editingUser.id}/`, updateData)
        message.success('Cập nhật người dùng thành công')
      } else {
        // Create user
        const submitData = { ...values }
        
        // Đối với tab "Nhân viên": không gửi username và password
        if (activeTab === 'employee') {
          delete submitData.username
          delete submitData.password
        } else {
          // Đối với tab "Quản trị": password là bắt buộc
          if (!values.password || values.password.trim() === '') {
            message.error('Vui lòng nhập mật khẩu')
            return
          }
        }
        
        await api.post('/users/', submitData)
        message.success('Thêm người dùng thành công')
      }
      setUserModalVisible(false)
      form.resetFields()
      setEditingUser(null)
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
      console.error('Error response:', error.response?.data)
    }
  }

  const handleAddRole = () => {
    setEditingRole(null)
    roleForm.resetFields()
    setRoleModalVisible(true)
  }

  const handleEditRole = (role) => {
    setEditingRole(role)
    roleForm.setFieldsValue({
      code: role.code,
      name: role.name,
      description: role.description || '',
      color: role.color || 'default',
    })
    setRoleModalVisible(true)
  }

  const handleDeleteRole = (roleId) => {
    // Check if any user is using this role
    const usersWithRole = users.filter(u => u.role === roleId)
    if (usersWithRole.length > 0) {
      message.warning(`Không thể xóa vai trò này vì có ${usersWithRole.length} người dùng đang sử dụng`)
      return
    }
    setRoles(roles.filter(r => r.id !== roleId))
    message.success('Xóa vai trò thành công')
  }

  const handleRoleSubmit = async (values) => {
    try {
      if (editingRole) {
        // Update role
        setRoles(roles.map(r => 
          r.id === editingRole.id 
            ? { ...r, ...values, id: r.id }
            : r
        ))
        message.success('Cập nhật vai trò thành công')
      } else {
        // Create new role
        const newRole = {
          id: values.code,
          ...values,
        }
        setRoles([...roles, newRole])
        message.success('Thêm vai trò thành công')
      }
      setRoleModalVisible(false)
      roleForm.resetFields()
      setEditingRole(null)
    } catch (error) {
      message.error('Có lỗi xảy ra')
      console.error('Error saving role:', error)
    }
  }

  const getColumns = (showActions = true, showPhone = false) => [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      align: 'center',
      render: (_, record, index) => {
        // Tính STT dựa trên pagination: (currentPage - 1) * pageSize + index + 1
        const stt = (pagination.current - 1) * pagination.pageSize + index + 1
        return stt
      },
    },
    {
      title: 'Người dùng',
      key: 'user',
      render: (_, record) => (
        <Space>
          <Avatar icon={<UserOutlined />} style={{ backgroundColor: '#667eea' }} />
          <div>
            <div style={{ fontWeight: 500 }}>{record.full_name || record.username}</div>
            {record.username && (
              <div style={{ fontSize: 12, color: '#999' }}>{record.username}</div>
            )}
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
    ...(showPhone ? [{
      title: 'Số điện thoại',
      dataIndex: 'phone',
      key: 'phone',
      render: (text) => text || '-',
    }] : []),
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
    ...(showActions ? [{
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
    }] : []),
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
              <TeamOutlined className="pulse" />
              Quản lý Người dùng
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Quản lý tài khoản và phân quyền người dùng
            </p>
          </Col>
          <Col>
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
          </Col>
        </Row>
      </div>

      {/* Statistics */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #1890ff',
              borderRadius: 16,
              background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            styles={{ body: { padding: '12px 16px' } }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(24, 144, 255, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#1890ff', marginBottom: 4 }}>
              {stats.total}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Tổng người dùng</div>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #52c41a',
              borderRadius: 16,
              background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            styles={{ body: { padding: '12px 16px' } }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(82, 196, 26, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#52c41a', marginBottom: 4 }}>
              {stats.active}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Đang hoạt động</div>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #ff4d4f',
              borderRadius: 16,
              background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            styles={{ body: { padding: '12px 16px' } }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 77, 79, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#ff4d4f', marginBottom: 4 }}>
              {stats.adminTotal || (stats.admins + stats.managers)}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Quản trị viên</div>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #faad14',
              borderRadius: 16,
              background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              transition: 'all 0.3s ease',
              cursor: 'pointer',
            }}
            styles={{ body: { padding: '12px 16px' } }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'translateY(-4px)'
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'translateY(0)'
              e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
            }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#faad14', marginBottom: 4 }}>
              {stats.technicians}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Kỹ thuật viên</div>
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

      {/* Tabs */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'admin',
              label: (
                <Space>
                  <SafetyOutlined />
                  <span>Quản trị</span>
                  <Badge count={adminUsers.length} style={{ backgroundColor: '#ff4d4f' }} />
                </Space>
              ),
              children: (
                <div>
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 13, color: '#666' }}>
                      Danh sách tài khoản quản trị viên dùng để đăng nhập App
                    </div>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => handleAddUser('admin')}
                    >
                      Thêm người dùng
                    </Button>
                  </div>
                  {adminUsers.length > 0 ? (
                    <Table
                      columns={getColumns(true)}
                      dataSource={adminUsers}
                      rowKey="id"
                      loading={loading}
                      pagination={{
                        current: pagination.current,
                        pageSize: pagination.pageSize,
                        showSizeChanger: true,
                        showTotal: (total) => `Tổng ${total} quản trị viên`,
                        onChange: (page, pageSize) => {
                          setPagination({ current: page, pageSize: pageSize || 20 })
                        },
                        onShowSizeChange: (current, size) => {
                          setPagination({ current: 1, pageSize: size })
                        },
                      }}
                    />
                  ) : (
                    <Empty description="Không có quản trị viên nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </div>
              ),
            },
            {
              key: 'employee',
              label: (
                <Space>
                  <UsergroupAddOutlined />
                  <span>Nhân viên</span>
                  <Badge count={employeeUsers.length} style={{ backgroundColor: '#1890ff' }} />
                </Space>
              ),
              children: (
                <div>
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 13, color: '#666' }}>
                      Danh sách nhân viên dùng để phân công công việc
                    </div>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={() => handleAddUser()}
                    >
                      Thêm người dùng
                    </Button>
                  </div>
                  {employeeUsers.length > 0 ? (
                    <Table
                      columns={getColumns(true, true)}
                      dataSource={employeeUsers}
                      rowKey="id"
                      loading={loading}
                      pagination={{
                        current: pagination.current,
                        pageSize: pagination.pageSize,
                        showSizeChanger: true,
                        showTotal: (total) => `Tổng ${total} nhân viên`,
                        onChange: (page, pageSize) => {
                          setPagination({ current: page, pageSize: pageSize || 20 })
                        },
                        onShowSizeChange: (current, size) => {
                          setPagination({ current: 1, pageSize: size })
                        },
                      }}
                    />
                  ) : (
                    <Empty description="Không có nhân viên nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </div>
              ),
            },
            {
              key: 'login-history',
              label: (
                <Space>
                  <HistoryOutlined />
                  <span>Lịch sử đăng nhập</span>
                  <Badge count={loginHistory.length} style={{ backgroundColor: '#13c2c2' }} />
                </Space>
              ),
              children: (
                <div>
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                    <div style={{ fontSize: 13, color: '#666' }}>
                      Lịch sử đăng nhập và đăng xuất của người dùng trong tab "Quản trị" (Quản trị viên và Quản lý)
                    </div>
                    <Space>
                      <RangePicker
                        value={dateRange}
                        onChange={(dates) => {
                          if (dates && dates.length === 2) {
                            const [startDate, endDate] = dates
                            if (startDate && endDate && startDate.isAfter(endDate)) {
                              message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                              return
                            }
                          }
                          setDateRange(dates)
                        }}
                        disabledDate={(current) => {
                          if (!dateRange || !dateRange[0]) return false
                          if (dateRange[0] && !dateRange[1]) {
                            return current && current.isBefore(dateRange[0], 'day')
                          }
                          return false
                        }}
                        format="DD/MM/YYYY"
                        placeholder={['Từ ngày', 'Đến ngày']}
                        allowClear
                      />
                      <Input
                        placeholder="Tìm kiếm theo tên, username, IP..."
                        prefix={<SearchOutlined />}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        style={{ width: 250 }}
                        allowClear
                      />
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={fetchLoginHistory}
                      >
                        Làm mới
                      </Button>
                    </Space>
                  </div>
                  {loginHistory.length > 0 ? (
                    <Table
                      columns={[
                        {
                          title: 'STT',
                          key: 'stt',
                          width: 60,
                          render: (_, __, index) => {
                            return (loginHistoryPagination.current - 1) * loginHistoryPagination.pageSize + index + 1
                          },
                        },
                        {
                          title: 'Người dùng',
                          key: 'user',
                          render: (_, record) => (
                            <Space>
                              <Avatar icon={<UserOutlined />} size="small" />
                              <div>
                                <div style={{ fontWeight: 500 }}>{record.user_name || record.user_username}</div>
                                <div style={{ fontSize: 12, color: '#999' }}>{record.user_username}</div>
                              </div>
                            </Space>
                          ),
                        },
                        {
                          title: 'Thời gian đăng nhập',
                          dataIndex: 'login_time',
                          key: 'login_time',
                          render: (text) => text ? dayjs(text).format('DD/MM/YYYY HH:mm:ss') : '-',
                          sorter: (a, b) => dayjs(a.login_time).unix() - dayjs(b.login_time).unix(),
                        },
                        {
                          title: 'Thời gian đăng xuất',
                          dataIndex: 'logout_time',
                          key: 'logout_time',
                          render: (text) => text ? dayjs(text).format('DD/MM/YYYY HH:mm:ss') : (
                            <Tag color="orange">Chưa đăng xuất</Tag>
                          ),
                          sorter: (a, b) => {
                            if (!a.logout_time) return 1
                            if (!b.logout_time) return -1
                            return dayjs(a.logout_time).unix() - dayjs(b.logout_time).unix()
                          },
                        },
                        {
                          title: 'Thời lượng phiên',
                          dataIndex: 'session_duration_display',
                          key: 'session_duration',
                          render: (text, record) => {
                            if (text) {
                              return <Tag color="blue">{text}</Tag>
                            }
                            if (!record.logout_time) {
                              const duration = dayjs().diff(dayjs(record.login_time), 'second')
                              const hours = Math.floor(duration / 3600)
                              const minutes = Math.floor((duration % 3600) / 60)
                              const seconds = duration % 60
                              let display = ''
                              if (hours > 0) display += `${hours} giờ `
                              if (minutes > 0) display += `${minutes} phút `
                              display += `${seconds} giây`
                              return <Tag color="green">Đang hoạt động: {display}</Tag>
                            }
                            return '-'
                          },
                        },
                        {
                          title: 'Địa chỉ IP',
                          dataIndex: 'ip_address',
                          key: 'ip_address',
                          render: (text) => text || '-',
                        },
                      ]}
                      dataSource={loginHistory}
                      rowKey="id"
                      loading={loginHistoryLoading}
                      pagination={{
                        current: loginHistoryPagination.current,
                        pageSize: loginHistoryPagination.pageSize,
                        showSizeChanger: true,
                        showTotal: (total) => `Tổng ${total} phiên đăng nhập`,
                        onChange: (page, pageSize) => {
                          setLoginHistoryPagination({ current: page, pageSize: pageSize || 20 })
                        },
                        onShowSizeChange: (current, size) => {
                          setLoginHistoryPagination({ current: 1, pageSize: size })
                        },
                      }}
                    />
                  ) : (
                    <Empty description="Không có lịch sử đăng nhập" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </div>
              ),
            },
            {
              key: 'roles',
              label: (
                <Space>
                  <SettingOutlined />
                  <span>Vai trò</span>
                  <Badge count={roles.length} style={{ backgroundColor: '#722ed1' }} />
                </Space>
              ),
              children: (
                <div>
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: 13, color: '#666' }}>
                      Quản lý các vai trò và quyền trong hệ thống
                    </div>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleAddRole}
                    >
                      Thêm vai trò
                    </Button>
                  </div>
                  <Table
                    columns={[
                      {
                        title: 'Mã vai trò',
                        dataIndex: 'code',
                        key: 'code',
                      },
                      {
                        title: 'Tên vai trò',
                        dataIndex: 'name',
                        key: 'name',
                        render: (text, record) => (
                          <Space>
                            <Tag color={record.color}>{text}</Tag>
                          </Space>
                        ),
                      },
                      {
                        title: 'Mô tả',
                        dataIndex: 'description',
                        key: 'description',
                      },
                      {
                        title: 'Số người dùng',
                        key: 'userCount',
                        render: (_, record) => {
                          const count = users.filter(u => u.role === record.code).length
                          return <Badge count={count} showZero style={{ backgroundColor: '#52c41a' }} />
                        },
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
                                onClick={() => handleEditRole(record)}
                                size="small"
                              />
                            </Tooltip>
                            <Popconfirm
                              title="Bạn có chắc chắn muốn xóa vai trò này?"
                              description="Chỉ có thể xóa vai trò khi không có người dùng nào sử dụng"
                              onConfirm={() => handleDeleteRole(record.id)}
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
                    ]}
                    dataSource={roles}
                    rowKey="id"
                    pagination={{
                      pageSize: 10,
                      showSizeChanger: true,
                      showTotal: (total) => `Tổng ${total} vai trò`,
                    }}
                  />
                </div>
              ),
            },
          ]}
        />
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
          {!(activeTab === 'employee' && !editingUser) && (
            <Form.Item
              name="username"
              label="Tên đăng nhập"
              rules={[{ required: true, message: 'Vui lòng nhập tên đăng nhập' }]}
            >
              <Input placeholder="Nhập tên đăng nhập" disabled={!!editingUser} />
            </Form.Item>
          )}
          
          {/* 1. Họ và tên - Bắt buộc */}
          <Form.Item
            name="full_name"
            label="Họ và tên"
            rules={[{ required: true, message: 'Vui lòng nhập họ và tên' }]}
          >
            <Input placeholder="Nhập họ và tên" />
          </Form.Item>
          
          {/* 2. Số điện thoại - Bắt buộc */}
          <Form.Item
            name="phone"
            label="Số điện thoại"
            rules={[{ required: true, message: 'Vui lòng nhập số điện thoại' }]}
          >
            <Input placeholder="Nhập số điện thoại" />
          </Form.Item>
          
          {/* 3. Phòng ban - Bắt buộc */}
          <Form.Item
            name="department"
            label="Phòng ban"
            rules={[{ required: true, message: 'Vui lòng nhập phòng ban' }]}
          >
            <Input placeholder="Nhập phòng ban" />
          </Form.Item>
          
          {/* 4. Email - Không bắt buộc */}
          <Form.Item
            name="email"
            label="Email"
            rules={[
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input placeholder="Nhập email (không bắt buộc)" />
          </Form.Item>
          
          {/* 5. Vai trò - Bắt buộc */}
          <Form.Item
            name="role"
            label="Vai trò"
            rules={[{ required: true, message: 'Vui lòng chọn vai trò' }]}
          >
            <Select placeholder="Chọn vai trò">
              {roles.map(role => (
                <Select.Option key={role.code} value={role.code}>
                  {role.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          
          {/* 6. Trạng thái - Bắt buộc */}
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
          
          {/* Mật khẩu khi tạo mới (tab Quản trị) */}
          {!(activeTab === 'employee' && !editingUser) && !editingUser && (
            <Form.Item
              name="password"
              label="Mật khẩu"
              rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
            >
              <Input.Password placeholder="Nhập mật khẩu" />
            </Form.Item>
          )}
          
          {/* Đổi mật khẩu khi chỉnh sửa (tab Quản trị) */}
          {editingUser && activeTab === 'admin' && (
            <Form.Item
              name="password"
              label="Đổi mật khẩu"
              help="Để trống nếu không muốn thay đổi mật khẩu"
            >
              <Input.Password placeholder="Nhập mật khẩu mới (không bắt buộc)" />
            </Form.Item>
          )}
        </Form>
      </Modal>

      {/* Role Modal */}
      <Modal
        title={editingRole ? 'Sửa vai trò' : 'Thêm vai trò'}
        open={roleModalVisible}
        onCancel={() => {
          setRoleModalVisible(false)
          roleForm.resetFields()
          setEditingRole(null)
        }}
        onOk={() => roleForm.submit()}
        width={600}
      >
        <Form
          form={roleForm}
          layout="vertical"
          onFinish={handleRoleSubmit}
        >
          <Form.Item
            name="code"
            label="Mã vai trò"
            rules={[{ required: true, message: 'Vui lòng nhập mã vai trò' }]}
          >
            <Input placeholder="Nhập mã vai trò (ví dụ: admin, manager)" disabled={!!editingRole} />
          </Form.Item>
          <Form.Item
            name="name"
            label="Tên vai trò"
            rules={[{ required: true, message: 'Vui lòng nhập tên vai trò' }]}
          >
            <Input placeholder="Nhập tên vai trò" />
          </Form.Item>
          <Form.Item
            name="description"
            label="Mô tả"
          >
            <Input.TextArea rows={3} placeholder="Nhập mô tả vai trò" />
          </Form.Item>
          <Form.Item
            name="color"
            label="Màu sắc"
            rules={[{ required: true, message: 'Vui lòng chọn màu sắc' }]}
          >
            <Select placeholder="Chọn màu sắc">
              <Select.Option value="red">Đỏ</Select.Option>
              <Select.Option value="orange">Cam</Select.Option>
              <Select.Option value="blue">Xanh dương</Select.Option>
              <Select.Option value="green">Xanh lá</Select.Option>
              <Select.Option value="purple">Tím</Select.Option>
              <Select.Option value="cyan">Xanh lơ</Select.Option>
              <Select.Option value="default">Mặc định</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default Users
