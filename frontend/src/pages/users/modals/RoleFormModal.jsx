import { useEffect, useState } from 'react'
import {
  Drawer, Form, Input, Select, Space, Row, Col, Divider, Button, Checkbox, Tag, Modal, message,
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
  CloudServerOutlined, SendOutlined, CalculatorOutlined, KeyOutlined,
  CheckSquareOutlined, BellOutlined, FileSearchOutlined,
} from '@ant-design/icons'
import { PERMISSION_MATRIX_TREE, PERMISSION_MATRIX_MODULES } from '../../../utils/moduleConfig'
import useIsMobile from '../../../hooks/useIsMobile'
import { fold } from '../userAdminUtils'
import '../../Maintenance/maintenance.css'

const { Group: CheckboxGroup } = Checkbox

const ICON_COMPONENTS = {
  BellOutlined,
  FileSearchOutlined,
  DashboardOutlined,
  ProjectOutlined,
  HomeOutlined,
  ToolOutlined,
  SettingOutlined,
  AlertOutlined,
  TeamOutlined,
  BarChartOutlined,
  SafetyOutlined,
  UsergroupAddOutlined,
  SolutionOutlined,
  IdcardOutlined,
  CalendarOutlined,
  TrophyOutlined,
  ScheduleOutlined,
  UserOutlined,
  DatabaseOutlined,
  HistoryOutlined,
  FileOutlined,
  UnorderedListOutlined,
  ApartmentOutlined,
  InboxOutlined,
  BuildOutlined,
  FundProjectionScreenOutlined,
  CloudServerOutlined,
  SendOutlined,
  CalculatorOutlined,
  KeyOutlined,
  CheckSquareOutlined,
}

const ROLE_MODULES = PERMISSION_MATRIX_MODULES

export const PERM_LABELS = {
  view: 'Xem', view_all: 'Xem tất cả', create: 'Tạo', edit: 'Sửa', delete: 'Xóa', edit_pay: 'Sửa hệ số lương',
}

// Nhãn riêng của một ô quyền theo module (Bảng công việc không xóa việc — «Xóa» = xóa ảnh hiện trường)
const MODULE_PERM_LABELS = {
  'tasks:delete': 'Xóa ảnh',
}

export function permLabel(module, action) {
  return MODULE_PERM_LABELS[`${module}:${action}`] || PERM_LABELS[action] || action
}

export function resolveIcon(iconName) {
  const Icon = ICON_COMPONENTS[iconName] || AppstoreOutlined
  return <Icon />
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
 *   roles        - array  (để sao chép quyền từ vai trò khác)
 *   onSave(submitData) - gọi với { code, name, color, status, description, permissions }
 *   onClose()    - đóng modal
 */
const RoleFormModal = ({ open, editingRole, roles, onSave, onClose }) => {
  const isMobile = useIsMobile()
  const [form] = Form.useForm()
  const [permQuery, setPermQuery] = useState('')
  const [copyNonce, setCopyNonce] = useState(0)
  const selectedPerms = Form.useWatch('permissions', form) || []
  const knownPerms = new Set(
    ROLE_MODULES.flatMap((mod) => (mod.permissions || []).map((action) => `${mod.key}:${action}`)),
  )
  const totalPerms = knownPerms.size
  const selectedCount = selectedPerms.filter((value) => knownPerms.has(value)).length
  const needle = fold(permQuery)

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
    setPermQuery('')
  }, [open, editingRole, form])

  const handleCancel = () => {
    form.resetFields()
    onClose()
  }

  const handleFinish = (values) => {
    const submit = () => {
      const { permissions: checkboxValues, ...restValues } = values
      onSave({
        ...restValues,
        permissions: checkboxValuesToPermissions(checkboxValues || []),
      })
    }
    const code = values.code || editingRole?.code
    if (!(values.permissions || []).length && code !== 'technician') {
      Modal.confirm({
        title: 'Vai trò chưa có quyền',
        content: 'Tài khoản thuộc vai trò này sẽ không mở được menu. Bạn vẫn muốn lưu?',
        okText: 'Vẫn lưu',
        cancelText: 'Quay lại',
        onOk: submit,
      })
      return
    }
    submit()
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

  const renderModuleRow = (mod, { nested = false, hidden = false } = {}) => (
    <div
      key={mod.key}
      style={{
        display: hidden ? 'none' : undefined,
        background: 'var(--app-surface)',
        border: '1px solid var(--app-border-split)',
        borderRadius: 6,
        padding: nested ? '8px 12px' : '10px 14px',
        marginLeft: nested ? 12 : 0,
      }}
    >
      <Row align="middle" gutter={[8, 0]} style={{ marginBottom: 8 }}>
        <Col flex="auto">
          <Space>
            <span style={{ color: '#1677ff', fontSize: nested ? 14 : 15 }}>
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
              {permLabel(mod.key, perm)}
            </Checkbox>
          </Col>
        ))}
      </Row>
    </div>
  )

  const labelHit = (node) => {
    if (!needle) return true
    return fold(node.label).includes(needle) || fold(node.key).includes(needle)
  }

  const groupVisible = (node) => {
    if (!needle) return true
    if (labelHit(node)) return true
    return (node.children || []).some((child) => (
      child.type === 'group' ? groupVisible(child) : labelHit(child)
    ))
  }

  const renderTreeNodes = (nodes, parentHit = false) =>
    nodes.map((node) => {
      if (node.type === 'group') {
        const childKeys = collectModuleKeys(node.children || [])
        const selfHit = !needle || fold(node.label).includes(needle)
        const visible = parentHit || groupVisible(node)
        return (
          <div
            key={node.key}
            style={{
              display: visible ? undefined : 'none',
              background: 'var(--app-surface)',
              border: '1px solid var(--c-bd-e6f4ff)',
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
                  <Tag style={{ margin: 0, fontSize: 11 }}>{childKeys.length} trang</Tag>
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
                  ? renderTreeNodes([child], parentHit || selfHit)
                  : renderModuleRow(child, {
                    nested: true,
                    hidden: !!needle && !(parentHit || selfHit || labelHit(child)),
                  })
              )}
            </div>
          </div>
        )
      }
      return renderModuleRow(node, { hidden: !!needle && !labelHit(node) })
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
                <Select.Option value="gold"><Tag color="gold">Vàng</Tag></Select.Option>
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
            <Tag style={{ margin: 0 }}>{selectedCount}/{totalPerms}</Tag>
          </Space>
        </Divider>

        <div className="users-perm-tools">
          <Input
            allowClear
            placeholder="Tìm trang hoặc nhóm menu"
            value={permQuery}
            onChange={(event) => setPermQuery(event.target.value)}
            style={{ maxWidth: 280 }}
          />
          <Space wrap size={8}>
            <Select
              key={copyNonce}
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Sao chép quyền từ"
              style={{ minWidth: 200 }}
              options={(roles || [])
                .filter((role) => role.code !== editingRole?.code)
                .map((role) => ({ value: role.code, label: role.name }))}
              onChange={(code) => {
                const source = (roles || []).find((role) => role.code === code)
                if (!source) return
                form.setFieldsValue({
                  permissions: permissionsToCheckboxValues(source.permissions),
                })
                message.success(`Đã sao chép quyền từ ${source.name}`)
                setCopyNonce((value) => value + 1)
              }}
            />
            <Button size="small" type="link" icon={<CheckCircleOutlined />} onClick={handleSelectAll}>
              Chọn tất cả
            </Button>
            <Button size="small" type="link" danger icon={<CloseCircleOutlined />} onClick={handleDeselectAll}>
              Bỏ tất cả
            </Button>
          </Space>
        </div>

        <Form.Item name="permissions" style={{ marginBottom: 0 }}>
          <CheckboxGroup style={{ width: '100%', display: 'block' }}>
            <div
              style={{
                border: '1px solid var(--app-border-light)',
                borderRadius: 8,
                padding: 12,
                background: 'var(--app-fill-quaternary)',
                maxHeight: 480,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                width: '100%',
              }}
            >
              {needle && !PERMISSION_MATRIX_TREE.some((node) => (
                node.type === 'group' ? groupVisible(node) : labelHit(node)
              )) && (
                <span className="users-muted">Không có trang khớp từ khóa</span>
              )}
              {renderTreeNodes(PERMISSION_MATRIX_TREE)}
            </div>
          </CheckboxGroup>
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default RoleFormModal
