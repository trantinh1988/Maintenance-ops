import { useEffect, useState } from 'react'
import { Table, Tag, Card, Row, Col, Space, Button, Modal, Form, Input, Select, message, Popconfirm, Checkbox, Divider } from 'antd'
import { LockOutlined, ReloadOutlined, SafetyOutlined, PlusOutlined, EditOutlined, DeleteOutlined, CheckCircleOutlined, CloseCircleOutlined, DashboardOutlined, ProjectOutlined, HomeOutlined, ToolOutlined, SettingOutlined, AlertOutlined, TeamOutlined, BarChartOutlined, UsergroupAddOutlined } from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { mergeSystemRoles } from '../utils/rolePermissions'

const { Group: CheckboxGroup } = Checkbox
const { TextArea } = Input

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

const ROLE_COLORS = {
  admin: 'red',
  manager: 'orange',
  technician: 'blue',
}

const Permissions = () => {
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [editingRole, setEditingRole] = useState(null)
  const [form] = Form.useForm()

  useEffect(() => {
    fetchRoles()
  }, [])

  const fetchRoles = async () => {
    try {
      setLoading(true)
      const response = await api.get('/roles')
      setRoles(mergeSystemRoles(getResponseData(response) || []))
    } catch (error) {
      console.error('Error fetching roles:', error)
      setRoles(mergeSystemRoles([]))
    } finally {
      setLoading(false)
    }
  }

  // Tạo permissions mặc định
  const getDefaultPermissions = () => {
    const defaultPerms = {}
    MODULES.forEach(module => {
      defaultPerms[module.key] = {}
      module.permissions.forEach(perm => {
        defaultPerms[module.key][perm] = false
      })
    })
    return defaultPerms
  }

  // Chuyển đổi permissions từ object sang array cho form
  const permissionsToFormValues = (permissions) => {
    if (!permissions || typeof permissions !== 'object') {
      return []
    }
    const values = []
    Object.keys(permissions).forEach(moduleKey => {
      const modulePerms = permissions[moduleKey]
      if (modulePerms && typeof modulePerms === 'object') {
        Object.keys(modulePerms).forEach(perm => {
          if (modulePerms[perm]) {
            values.push(`${moduleKey}:${perm}`)
          }
        })
      }
    })
    return values
  }

  // Chuyển đổi form values về object permissions
  const formValuesToPermissions = (values) => {
    const permissions = getDefaultPermissions()
    if (Array.isArray(values)) {
      values.forEach(value => {
        const [moduleKey, perm] = value.split(':')
        if (permissions[moduleKey]) {
          permissions[moduleKey][perm] = true
        }
      })
    }
    return permissions
  }

  const handleAddRole = () => {
    setEditingRole(null)
    form.resetFields()
    form.setFieldsValue({
      permissions: [],
      status: 'active',
    })
    setModalVisible(true)
  }

  const handleEditRole = (role) => {
    setEditingRole(role)
    const formPermissions = permissionsToFormValues(role.permissions)
    form.setFieldsValue({
      code: role.code,
      name: role.name,
      description: role.description || '',
      status: role.status,
      permissions: formPermissions,
    })
    setModalVisible(true)
  }

  const handleDeleteRole = async (roleId) => {
    try {
      await api.delete(`/roles/${roleId}/`)
      message.success('Xóa vai trò thành công')
      fetchRoles()
    } catch (error) {
      message.error('Xóa vai trò thất bại')
      console.error('Error deleting role:', error)
    }
  }

  const handleSubmit = async (values) => {
    try {
      const permissions = formValuesToPermissions(values.permissions || [])
      const { permissions: _, ...restValues } = values
      const submitData = {
        ...restValues,
        permissions,
      }

      if (editingRole) {
        await api.patch(`/roles/${editingRole.id}/`, submitData)
        message.success('Cập nhật vai trò thành công')
      } else {
        await api.post('/roles/', submitData)
        message.success('Thêm vai trò thành công')
      }
      setModalVisible(false)
      form.resetFields()
      setEditingRole(null)
      fetchRoles()
    } catch (error) {
      message.error(editingRole ? 'Cập nhật vai trò thất bại' : 'Thêm vai trò thất bại')
      console.error('Error saving role:', error)
    }
  }

  // Lấy tất cả giá trị permissions cho một module
  const getModulePermissionValues = (moduleKey) => {
    const module = MODULES.find(m => m.key === moduleKey)
    if (!module) return []
    return module.permissions.map(perm => `${moduleKey}:${perm}`)
  }

  // Xử lý chọn tất cả permissions cho một module
  const handleSelectAllModule = (moduleKey, e) => {
    e?.preventDefault()
    e?.stopPropagation()
    const currentValues = form.getFieldValue('permissions')
    const safeCurrentValues = Array.isArray(currentValues) ? currentValues : []
    const moduleValues = getModulePermissionValues(moduleKey)
    const newValues = [...new Set([...safeCurrentValues, ...moduleValues])]
    form.setFieldsValue({ permissions: newValues })
  }

  // Xử lý bỏ chọn tất cả permissions cho một module
  const handleDeselectAllModule = (moduleKey, e) => {
    e?.preventDefault()
    e?.stopPropagation()
    const currentValues = form.getFieldValue('permissions')
    const safeCurrentValues = Array.isArray(currentValues) ? currentValues : []
    const moduleValues = getModulePermissionValues(moduleKey)
    const newValues = safeCurrentValues.filter(v => !moduleValues.includes(v))
    form.setFieldsValue({ permissions: newValues })
  }

  // Xử lý chọn tất cả permissions
  const handleSelectAll = (e) => {
    e?.preventDefault()
    e?.stopPropagation()
    const allValues = MODULES.flatMap(module => 
      module.permissions.map(perm => `${module.key}:${perm}`)
    )
    form.setFieldsValue({ permissions: allValues })
  }

  // Xử lý bỏ chọn tất cả permissions
  const handleDeselectAll = (e) => {
    e?.preventDefault()
    e?.stopPropagation()
    form.setFieldsValue({ permissions: [] })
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

  const getColumns = () => [
    {
      title: 'Mã vai trò',
      dataIndex: 'code',
      key: 'code',
      render: (code) => (
        <Tag color={ROLE_COLORS[code] || 'default'}>
          {code}
        </Tag>
      ),
    },
    {
      title: 'Tên vai trò',
      dataIndex: 'name',
      key: 'name',
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      render: (text) => text || '-',
      ellipsis: true,
    },
    {
      title: 'Số quyền',
      key: 'permissions_count',
      width: 120,
      align: 'center',
      render: (_, record) => {
        const count = getPermissionsCount(record.permissions)
        return (
          <Tag color={count > 0 ? 'blue' : 'default'} icon={<LockOutlined />}>
            {count} quyền
          </Tag>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <Tag color={status === 'active' ? 'success' : 'default'}>
          {status === 'active' ? 'Hoạt động' : 'Ngừng'}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 150,
      render: (_, record) => (
        <Space>
          <Button
            type="link"
            icon={<EditOutlined />}
            onClick={() => handleEditRole(record)}
            size="small"
          >
            Sửa
          </Button>
          <Popconfirm
            title="Bạn có chắc chắn muốn xóa vai trò này?"
            onConfirm={() => handleDeleteRole(record.id)}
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
              <LockOutlined className="pulse" />
              Quản lý Phân quyền Vai trò
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Cấu hình quyền truy cập cho từng vai trò trong hệ thống
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                onClick={fetchRoles}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
              >
                Làm mới
              </Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleAddRole}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
              >
                Thêm vai trò
              </Button>
            </Space>
          </Col>
        </Row>
      </div>

      {/* Table */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Table
          columns={getColumns()}
          dataSource={roles}
          rowKey="id"
          loading={loading}
          pagination={{
            pageSize: 20,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} vai trò`,
          }}
        />
      </Card>

      {/* Role Modal */}
      <Modal
        title={editingRole ? 'Sửa vai trò' : 'Thêm vai trò'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
          setEditingRole(null)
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
          onFinish={handleSubmit}
        >
          <Form.Item
            name="code"
            label="Mã vai trò"
            rules={[{ required: true, message: 'Vui lòng nhập mã vai trò' }]}
          >
            <Input 
              placeholder="Nhập mã vai trò (ví dụ: admin, manager, technician)" 
              disabled={!!editingRole}
            />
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
            <TextArea rows={2} placeholder="Nhập mô tả vai trò" />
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

          <Divider orientation="left">
            <Space>
              <LockOutlined />
              <span style={{ fontWeight: 600 }}>Phân quyền chi tiết</span>
            </Space>
          </Divider>

          <Form.Item
            name="permissions"
            label={
              <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                <span>Quyền truy cập các hạng mục</span>
                <Space size="small">
                  <Button
                    type="button"
                    size="small"
                    icon={<CheckCircleOutlined />}
                    onClick={handleSelectAll}
                    style={{ padding: 0, height: 'auto' }}
                  >
                    Chọn tất cả
                  </Button>
                  <span style={{ color: '#d9d9d9' }}>|</span>
                  <Button
                    type="button"
                    size="small"
                    icon={<CloseCircleOutlined />}
                    onClick={handleDeselectAll}
                    style={{ padding: 0, height: 'auto' }}
                  >
                    Bỏ chọn tất cả
                  </Button>
                </Space>
              </Space>
            }
            style={{ marginBottom: 0 }}
          >
            <CheckboxGroup style={{ width: '100%' }}>
              <div
                style={{
                  border: '1px solid #d9d9d9',
                  borderRadius: 8,
                  padding: '16px',
                  background: '#fafafa',
                  maxHeight: '500px',
                  overflowY: 'auto',
                }}
              >
                {MODULES.map((module, index) => (
                  <div
                    key={module.key}
                    style={{
                      padding: '16px',
                      marginBottom: index < MODULES.length - 1 ? 12 : 0,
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
                            {module.permissions.length} quyền
                          </Tag>
                        </Space>
                      </Col>
                      <Col>
                        <Space size="small">
                          <Button
                            type="button"
                            size="small"
                            icon={<CheckCircleOutlined />}
                            onClick={(e) => handleSelectAllModule(module.key, e)}
                            style={{ padding: '0 8px', height: 'auto', fontSize: 12 }}
                          >
                            Chọn tất cả
                          </Button>
                          <Button
                            type="button"
                            size="small"
                            icon={<CloseCircleOutlined />}
                            onClick={(e) => handleDeselectAllModule(module.key, e)}
                            style={{ padding: '0 8px', height: 'auto', fontSize: 12 }}
                          >
                            Bỏ chọn
                          </Button>
                        </Space>
                      </Col>
                    </Row>
                    
                    {/* Permissions Row */}
                    <Row gutter={[16, 8]}>
                      {module.permissions.map(perm => (
                        <Col key={`${module.key}:${perm}`}>
                          <Checkbox
                            value={`${module.key}:${perm}`}
                            style={{ fontSize: 14 }}
                          >
                            {PERMISSION_LABELS[perm] || perm}
                          </Checkbox>
                        </Col>
                      ))}
                    </Row>
                  </div>
                ))}
              </div>
            </CheckboxGroup>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default Permissions
