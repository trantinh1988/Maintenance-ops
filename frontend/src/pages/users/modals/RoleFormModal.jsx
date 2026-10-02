import { useEffect } from 'react'
import {
  Drawer, Form, Input, Select, Space, Row, Col, Divider, Button, Checkbox, Tag,
} from 'antd'
import {
  LockOutlined, CheckCircleOutlined, CloseCircleOutlined,
  DashboardOutlined, ProjectOutlined, HomeOutlined, ToolOutlined,
  SettingOutlined, AlertOutlined, TeamOutlined, BarChartOutlined,
  SafetyOutlined, UsergroupAddOutlined, AppstoreOutlined,
  SolutionOutlined, IdcardOutlined, CalendarOutlined, TrophyOutlined,
  ScheduleOutlined, UserOutlined, DatabaseOutlined, HistoryOutlined,
  FileOutlined, UnorderedListOutlined, ApartmentOutlined, InboxOutlined, BuildOutlined,
  FundProjectionScreenOutlined,
  CloudServerOutlined,
} from '@ant-design/icons'
import { PERMISSION_MATRIX_TREE, PERMISSION_MATRIX_MODULES } from '../../../utils/moduleConfig'
import useIsMobile from '../../../hooks/useIsMobile'
import '../../Maintenance/maintenance.css'

const { Group: CheckboxGroup } = Checkbox

const ICON_COMPONENTS = {
  DashboardOutlined: <DashboardOutlined />,
  ProjectOutlined: <ProjectOutlined />,
  HomeOutlined: <HomeOutlined />,
  ToolOutlined: <ToolOutlined />,
  SettingOutlined: <SettingOutlined />,
  AlertOutlined: <AlertOutlined />,
  TeamOutlined: <TeamOutlined />,
  BarChartOutlined: <BarChartOutlined />,
  SafetyOutlined: <SafetyOutlined />,
  UsergroupAddOutlined: <UsergroupAddOutlined />,
  SolutionOutlined: <SolutionOutlined />,
  IdcardOutlined: <IdcardOutlined />,
  CalendarOutlined: <CalendarOutlined />,
  TrophyOutlined: <TrophyOutlined />,
  ScheduleOutlined: <ScheduleOutlined />,
  UserOutlined: <UserOutlined />,
  DatabaseOutlined: <DatabaseOutlined />,
  HistoryOutlined: <HistoryOutlined />,
  FileOutlined: <FileOutlined />,
  UnorderedListOutlined: <UnorderedListOutlined />,
  ApartmentOutlined: <ApartmentOutlined />,
  InboxOutlined: <InboxOutlined />,
  BuildOutlined: <BuildOutlined />,
  FundProjectionScreenOutlined: <FundProjectionScreenOutlined />,
  CloudServerOutlined: <CloudServerOutlined />,
}

const ROLE_MODULES = PERMISSION_MATRIX_MODULES

const PERM_LABELS = { view: 'Xem', create: 'Tạo', edit: 'Sửa', delete: 'Xóa' }

function resolveIcon(iconName) {
  return ICON_COMPONENTS[iconName] ?? <AppstoreOutlined />
}

function permissionsToCheckboxValues(permissions) {
  if (!permissions || typeof permissions !== 'object') return []
  const values = []
  Object.entries(permissions).forEach(([mod, actions]) => {
    if (actions && typeof actions === 'object') {
      Object.entries(actions).forEach(([action, granted]) => {
        if (granted) values.push(`${mod}:${action}`)
      })
    }
  })
  return values
}

function checkboxValuesToPermissions(values) {
  const perms = {}
  ROLE_MODULES.forEach(({ key, permissions }) => {
    perms[key] = {}
    permissions.forEach((action) => {
      perms[key][action] = false
    })
  })
  if (Array.isArray(values)) {
    values.forEach((v) => {
      const [mod, action] = v.split(':')
      if (perms[mod]) perms[mod][action] = true
    })
  }
  return perms
}

function collectModuleKeys(nodes) {
  const keys = []
  nodes.forEach((n) => {
    if (n.type === 'group') keys.push(...collectModuleKeys(n.children || []))
    else if (n.type === 'module') keys.push(n.key)
  })
  return keys
}

/**
 * Modal tạo / sửa Vai trò và phân quyền.
 * Props:
 *   open         - boolean
 *   editingRole  - object | null
 *   onSave(submitData) - gọi với { code, name, color, status, description, permissions }
 *   onClose()    - đóng modal
 */
const RoleFormModal = ({ open, editingRole, onSave, onClose }) => {
  const isMobile = useIsMobile()
  const [form] = Form.useForm()

  useEffect(() => {
    if (!open) return
    if (editingRole) {
      form.setFieldsValue({
        code: editingRole.code,
        name: editingRole.name,
        description: editingRole.description || '',
        color: editingRole.color || 'default',
        status: editingRole.status || 'active',
        permissions: permissionsToCheckboxValues(editingRole.permissions),
      })
    } else {
      form.resetFields()
      form.setFieldsValue({ status: 'active', permissions: [] })
    }
  }, [open, editingRole, form])

  const handleCancel = () => {
    form.resetFields()
    onClose()
  }

  const handleFinish = (values) => {
    const { permissions: checkboxValues, ...restValues } = values
    onSave({
      ...restValues,
      permissions: checkboxValuesToPermissions(checkboxValues || []),
    })
  }

  const handleSelectAll = (e) => {
    e?.preventDefault()
    e?.stopPropagation()
    const all = ROLE_MODULES.flatMap((m) => m.permissions.map((p) => `${m.key}:${p}`))
    form.setFieldsValue({ permissions: all })
  }

  const handleDeselectAll = (e) => {
    e?.preventDefault()
    e?.stopPropagation()
    form.setFieldsValue({ permissions: [] })
  }

  const handleSelectModules = (moduleKeys, e) => {
    e?.preventDefault()
    e?.stopPropagation()
    const current = form.getFieldValue('permissions') || []
    const next = [...current]
    moduleKeys.forEach((moduleKey) => {
      const mod = ROLE_MODULES.find((m) => m.key === moduleKey)
      if (!mod) return
      mod.permissions.forEach((p) => {
        const v = `${moduleKey}:${p}`
        if (!next.includes(v)) next.push(v)
      })
    })
    form.setFieldsValue({ permissions: next })
  }

  const handleDeselectModules = (moduleKeys, e) => {
    e?.preventDefault()
    e?.stopPropagation()
    const drop = new Set()
    moduleKeys.forEach((moduleKey) => {
      const mod = ROLE_MODULES.find((m) => m.key === moduleKey)
      if (!mod) return
      mod.permissions.forEach((p) => drop.add(`${moduleKey}:${p}`))
    })
    const current = form.getFieldValue('permissions') || []
    form.setFieldsValue({ permissions: current.filter((v) => !drop.has(v)) })
  }

  const renderModuleRow = (mod, { nested = false } = {}) => (
    <div
      key={mod.key}
      style={{
        background: '#fff',
        border: '1px solid #f0f0f0',
        borderRadius: 6,
        padding: nested ? '8px 12px' : '10px 14px',
        marginLeft: nested ? 12 : 0,
      }}
    >
      <Row align="middle" gutter={[8, 0]} style={{ marginBottom: 8 }}>
        <Col flex="auto">
          <Space>
            <span style={{ color: '#1890ff', fontSize: nested ? 14 : 15 }}>
              {resolveIcon(mod.iconName)}
            </span>
            <span style={{ fontWeight: 600, fontSize: nested ? 12.5 : 13 }}>{mod.label}</span>
          </Space>
        </Col>
        <Col>
          <Space size={4}>
            <Button
              size="small"
              type="link"
              icon={<CheckCircleOutlined />}
              onClick={(e) => handleSelectModules([mod.key], e)}
              style={{ padding: 0, fontSize: 12 }}
            >
              Chọn
            </Button>
            <Button
              size="small"
              type="link"
              danger
              icon={<CloseCircleOutlined />}
              onClick={(e) => handleDeselectModules([mod.key], e)}
              style={{ padding: 0, fontSize: 12 }}
            >
              Bỏ
            </Button>
          </Space>
        </Col>
      </Row>
      <Row gutter={[16, 0]}>
        {(mod.permissions || []).map((perm) => (
          <Col key={`${mod.key}:${perm}`}>
            <Checkbox value={`${mod.key}:${perm}`} style={{ fontSize: 13 }}>
              {PERM_LABELS[perm] || perm}
            </Checkbox>
          </Col>
        ))}
      </Row>
    </div>
  )

  const renderTreeNodes = (nodes) =>
    nodes.map((node) => {
      if (node.type === 'group') {
        const childKeys = collectModuleKeys(node.children || [])
        return (
          <div
            key={node.key}
            style={{
              background: '#fff',
              border: '1px solid #e6f4ff',
              borderRadius: 8,
              padding: '10px 12px',
              borderLeft: '3px solid #1677ff',
            }}
          >
            <Row align="middle" gutter={[8, 0]} style={{ marginBottom: 10 }}>
              <Col flex="auto">
                <Space>
                  <span style={{ color: '#1677ff', fontSize: 15 }}>
                    {resolveIcon(node.iconName)}
                  </span>
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>{node.label}</span>
                  <Tag style={{ margin: 0, fontSize: 11 }}>{childKeys.length} quyền</Tag>
                </Space>
              </Col>
              <Col>
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    icon={<CheckCircleOutlined />}
                    onClick={(e) => handleSelectModules(childKeys, e)}
                    style={{ padding: 0, fontSize: 12 }}
                  >
                    Chọn nhóm
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    danger
                    icon={<CloseCircleOutlined />}
                    onClick={(e) => handleDeselectModules(childKeys, e)}
                    style={{ padding: 0, fontSize: 12 }}
                  >
                    Bỏ nhóm
                  </Button>
                </Space>
              </Col>
            </Row>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(node.children || []).map((child) =>
                child.type === 'group'
                  ? renderTreeNodes([child])
                  : renderModuleRow(child, { nested: true })
              )}
            </div>
          </div>
        )
      }
      return renderModuleRow(node)
    })

  return (
    <Drawer
      title={
        <Space>
          <LockOutlined style={{ color: '#722ed1' }} />
          {editingRole ? `Sửa vai trò: ${editingRole.name}` : 'Thêm vai trò mới'}
        </Space>
      }
      open={open}
      onClose={handleCancel}
      width={isMobile ? '100%' : 'min(920px, 96vw)'}
      className="mnt-form-drawer"
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={handleCancel}>Đóng</Button>
          <Button type="primary" onClick={() => form.submit()}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" onFinish={handleFinish}>
        <Row gutter={16} className="mnt-form-drawer-row">
          <Col xs={24} sm={12} md={8}>
            <Form.Item
              name="code"
              label="Mã vai trò"
              rules={[{ required: true, message: 'Vui lòng nhập mã vai trò' }]}
            >
              <Input placeholder="vd: admin, manager, sale" disabled={!!editingRole} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12} md={8}>
            <Form.Item
              name="name"
              label="Tên vai trò"
              rules={[{ required: true, message: 'Vui lòng nhập tên vai trò' }]}
            >
              <Input placeholder="Nhập tên hiển thị" />
            </Form.Item>
          </Col>
          <Col xs={12} sm={12} md={4}>
            <Form.Item name="color" label="Màu sắc" rules={[{ required: true, message: 'Chọn màu' }]}>
              <Select placeholder="Màu">
                <Select.Option value="red"><Tag color="red">Đỏ</Tag></Select.Option>
                <Select.Option value="orange"><Tag color="orange">Cam</Tag></Select.Option>
                <Select.Option value="blue"><Tag color="blue">Xanh dương</Tag></Select.Option>
                <Select.Option value="green"><Tag color="green">Xanh lá</Tag></Select.Option>
                <Select.Option value="purple"><Tag color="purple">Tím</Tag></Select.Option>
                <Select.Option value="cyan"><Tag color="cyan">Xanh lơ</Tag></Select.Option>
                <Select.Option value="default"><Tag>Mặc định</Tag></Select.Option>
              </Select>
            </Form.Item>
          </Col>
          <Col xs={12} sm={12} md={4}>
            <Form.Item name="status" label="Trạng thái" rules={[{ required: true }]}>
              <Select>
                <Select.Option value="active">Hoạt động</Select.Option>
                <Select.Option value="inactive">Ngừng</Select.Option>
              </Select>
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="description" label="Mô tả">
          <Input.TextArea rows={2} placeholder="Nhập mô tả vai trò" />
        </Form.Item>

        <Divider orientation="left" style={{ marginTop: 8 }}>
          <Space>
            <LockOutlined />
            <span style={{ fontWeight: 600 }}>Phân quyền chi tiết</span>
          </Space>
        </Divider>

        <Form.Item
          name="permissions"
          label={
            <Space style={{ width: '100%', justifyContent: 'space-between', display: 'flex' }}>
              <span style={{ color: '#666', fontSize: 13 }}>
                Theo cấp menu sidebar — thêm menu/trang mới sẽ tự xuất hiện tại đây
              </span>
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  icon={<CheckCircleOutlined />}
                  onClick={handleSelectAll}
                  style={{ padding: 0 }}
                >
                  Chọn tất cả
                </Button>
                <span style={{ color: '#d9d9d9' }}>|</span>
                <Button
                  size="small"
                  type="link"
                  danger
                  icon={<CloseCircleOutlined />}
                  onClick={handleDeselectAll}
                  style={{ padding: 0 }}
                >
                  Bỏ tất cả
                </Button>
              </Space>
            </Space>
          }
          style={{ marginBottom: 0 }}
        >
          <CheckboxGroup style={{ width: '100%', display: 'block' }}>
            <div
              style={{
                border: '1px solid #e8e8e8',
                borderRadius: 8,
                padding: 12,
                background: '#fafafa',
                maxHeight: 480,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                width: '100%',
              }}
            >
              {renderTreeNodes(PERMISSION_MATRIX_TREE)}
            </div>
          </CheckboxGroup>
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default RoleFormModal
