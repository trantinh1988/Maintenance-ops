/**
 * HRManagement.jsx — Trang chính module Quản lý Nhân sự
 *
 * Cấu trúc tab:
 *   1. Nhân viên  (EmployeeTab mở rộng với Terminate)
 *   2. Phòng ban  (DepartmentTab tái sử dụng)
 */
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Card, Tabs, Row, Col, Statistic, message, Badge,
} from 'antd'
import {
  TeamOutlined, ApartmentOutlined, UserOutlined, StopOutlined, ToolOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../../utils/api'
import { useModulePermission } from '../../hooks/useModulePermission'

// Tabs
import HREmployeeTab from './tabs/HREmployeeTab'

// Reuse existing components từ Users page
import DepartmentTab     from '../users/tabs/DepartmentTab'
import UserFormModal     from '../users/modals/UserFormModal'
import DepartmentFormModal from '../users/modals/DepartmentFormModal'
import { mergeSystemRoles, permissionsForRoleCode, isEmployeeProfile } from '../../utils/rolePermissions'

// ─── Stats card ───────────────────────────────────────────────────────────────

const StatCard = ({ value, label, color, icon }) => (
  <Card
    size="small"
    style={{
      textAlign: 'center',
      borderTop: `4px solid ${color}`,
      borderRadius: 12,
      background: `linear-gradient(135deg, ${color}12 0%, #fff 100%)`,
      boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
    }}
    styles={{ body: { padding: '12px 16px' } }}
  >
    <Statistic
      value={value}
      prefix={icon}
      valueStyle={{ color, fontWeight: 800, fontSize: 22 }}
    />
    <div style={{ color: '#888', fontSize: 12, marginTop: 2 }}>{label}</div>
  </Card>
)

// ─── Constants ────────────────────────────────────────────────────────────────

const EXTERNAL_DEPT = 'đội ngoài'

const matchExternalDept = (dept) => dept?.toLowerCase?.().trim() === EXTERNAL_DEPT
const matchInternalDept = (dept) => !matchExternalDept(dept)

// ─── Main component ───────────────────────────────────────────────────────────

const HRManagement = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab      = searchParams.get('tab') || 'employees'
  const { canCreate, canEdit, canDelete } = useModulePermission('hr_employees')

  const [users,       setUsers]       = useState([])
  const [departments, setDepartments] = useState([])
  const [roles,       setRoles]       = useState([])
  const [loading,     setLoading]     = useState(false)

  // Modal — user
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [userModalMode, setUserModalMode] = useState('employee')
  const [editingUser,   setEditingUser]   = useState(null)

  // Modal — department
  const [deptModalOpen, setDeptModalOpen] = useState(false)
  const [editingDept,   setEditingDept]   = useState(null)

  // ─── Fetch ─────────────────────────────────────────────────────────────────

  const fetchUsers = async () => {
    setLoading(true)
    try {
      const res  = await api.get('/users/')
      const data = getResponseData(res)
      setUsers(Array.isArray(data) ? data : data?.results || [])
    } catch { message.error('Không tải được danh sách nhân viên') }
    finally { setLoading(false) }
  }

  const fetchDepartments = async () => {
    try {
      const res  = await api.get('/departments/')
      const data = getResponseData(res)
      setDepartments(Array.isArray(data) ? data : data?.results || [])
    } catch {}
  }

  const fetchRoles = async () => {
    try {
      const res  = await api.get('/roles/')
      const data = getResponseData(res)
      setRoles(Array.isArray(data) ? data : data?.results || [])
    } catch {}
  }

  useEffect(() => {
    fetchUsers()
    fetchDepartments()
    fetchRoles()
  }, [])

  // ─── Stats ─────────────────────────────────────────────────────────────────

  // Hồ sơ nhân viên có mã NV. Tài khoản tạo từ Quản trị (kể cả vai trò kỹ thuật viên, không mã NV) không vào danh sách.
  const employees         = users.filter(isEmployeeProfile)
  const internalEmployees = employees.filter(e => matchInternalDept(e.department))
  const externalEmployees = employees.filter(e => matchExternalDept(e.department))

  // Stats cards — chỉ tính nhân viên nội bộ (không bao gồm Đội ngoài) để khớp với tab "Nhân viên"
  const activeEmp     = internalEmployees.filter(e => e.status === 'active' && !e.is_terminated)
  const terminatedEmp = internalEmployees.filter(e => e.is_terminated)
  const probationEmp  = internalEmployees.filter(e => e.contract_type === 'PROBATION')

  // ─── User CRUD ─────────────────────────────────────────────────────────────

  const handleAddEmployee = () => {
    setEditingUser(null)
    setUserModalMode('employee')
    setUserModalOpen(true)
  }

  const handleEditUser = (user) => {
    setEditingUser(user)
    setUserModalMode('employee')
    setUserModalOpen(true)
  }

  // Deep-link: /hr?tab=employees&id=123 → mở form nhân viên
  useEffect(() => {
    if (activeTab !== 'employees') return
    const raw = searchParams.get('id')
    if (!raw) return
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) return
    if (!users.length) return

    const found = users.find((u) => Number(u.id) === id)
    if (found) {
      handleEditUser(found)
    }
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, searchParams, users])

  const handleDeleteUser = async (userId) => {
    try {
      await api.delete(`/users/${userId}/`)
      message.success('Đã xóa nhân viên')
      fetchUsers()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không thể xóa')
    }
  }

  const handleUserModalSubmit = async (values, meta = {}) => {
    try {
      if (editingUser) {
        await api.patch(`/users/${editingUser.id}/`, values)
        message.success('Đã cập nhật thông tin nhân viên')
      } else {
        await api.post('/users/', { ...values, role: values.role || 'technician' })
        message.success('Đã thêm nhân viên mới')
      }
      fetchUsers()
      if (meta.keepOpen && !editingUser) {
        return true
      }
      setUserModalOpen(false)
      return true
    } catch (err) {
      message.error(err?.response?.data?.detail || Object.values(err?.response?.data || {})[0]?.[0] || 'Lỗi lưu dữ liệu')
      return false
    }
  }

  // ─── Department CRUD ───────────────────────────────────────────────────────

  const handleAddDept = () => { setEditingDept(null); setDeptModalOpen(true) }

  const handleEditDept = (d) => { setEditingDept(d); setDeptModalOpen(true) }

  const handleDeleteDept = async (dept) => {
    try {
      await api.delete(`/departments/${dept.id}/`)
      message.success('Đã xóa phòng ban')
      fetchDepartments()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không thể xóa phòng ban')
    }
  }

  const handleDeptModalSubmit = async (values) => {
    try {
      if (editingDept) {
        await api.patch(`/departments/${editingDept.id}/`, values)
        message.success('Đã cập nhật phòng ban')
      } else {
        await api.post('/departments/', values)
        message.success('Đã thêm phòng ban mới')
      }
      setDeptModalOpen(false)
      fetchDepartments()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Lỗi lưu phòng ban')
    }
  }

  // ─── Tab navigation ────────────────────────────────────────────────────────

  const handleTabChange = (key) => {
    setSearchParams({ tab: key })
  }

  // ─── Tabs config ───────────────────────────────────────────────────────────

  const tabItems = [
    {
      key: 'employees',
      label: (
        <span>
          <TeamOutlined />
          Nhân viên
          <Badge count={internalEmployees.filter(e => e.status === 'active' && !e.is_terminated).length} size="small" style={{ marginLeft: 6, backgroundColor: '#1677ff' }} />
        </span>
      ),
      children: (
        <HREmployeeTab
          users={internalEmployees}
          loading={loading}
          departments={departments.filter(d => matchInternalDept(d.name))}
          onAdd={handleAddEmployee}
          onEdit={handleEditUser}
          onDelete={handleDeleteUser}
          onRefresh={fetchUsers}
          tabLabel="Nhân viên"
          showYearAttendance
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ),
    },
    {
      key: 'external',
      label: (
        <span>
          <ToolOutlined />
          Đội ngoài
          <Badge count={externalEmployees.filter(e => e.status === 'active' && !e.is_terminated).length} size="small" style={{ marginLeft: 6, backgroundColor: '#fa8c16' }} />
        </span>
      ),
      children: (
        <HREmployeeTab
          users={externalEmployees}
          loading={loading}
          departments={departments.filter(d => matchExternalDept(d.name))}
          onAdd={handleAddEmployee}
          onEdit={handleEditUser}
          onDelete={handleDeleteUser}
          onRefresh={fetchUsers}
          tabLabel="Đội ngoài"
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ),
    },
    {
      key: 'departments',
      label: <span><ApartmentOutlined />Phòng ban</span>,
      children: (
        <DepartmentTab
          departments={departments}
          loading={false}
          onAdd={handleAddDept}
          onEdit={handleEditDept}
          onDelete={handleDeleteDept}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ),
    },
  ]

  return (
    <div style={{ padding: '0 4px' }}>
      {/* Header stats */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={12} sm={6}>
          <StatCard value={activeEmp.length}     label="Đang làm việc"   color="#1677ff" icon={<UserOutlined />} />
        </Col>
        <Col xs={12} sm={6}>
          <StatCard value={departments.length}   label="Phòng ban"       color="#52c41a" icon={<ApartmentOutlined />} />
        </Col>
        <Col xs={12} sm={6}>
          <StatCard value={probationEmp.length}  label="Đang thử việc"   color="#faad14" icon={<UserOutlined />} />
        </Col>
        <Col xs={12} sm={6}>
          <StatCard value={terminatedEmp.length} label="Đã nghỉ việc"    color="#ff4d4f" icon={<StopOutlined />} />
        </Col>
      </Row>

      {/* Main tabs */}
      <Card
        style={{ borderRadius: 12 }}
        styles={{ body: { padding: '12px 16px' } }}
      >
        <Tabs
          activeKey={activeTab}
          onChange={handleTabChange}
          items={tabItems}
          size="middle"
          tabBarStyle={{ marginBottom: 16 }}
        />
      </Card>

      {/* Modals */}
      <UserFormModal
        open={userModalOpen}
        mode={userModalMode}
        editingUser={editingUser}
        departments={departments}
        roles={mergeSystemRoles(roles)}
        onSave={handleUserModalSubmit}
        onClose={() => setUserModalOpen(false)}
      />
      <DepartmentFormModal
        open={deptModalOpen}
        editingDept={editingDept}
        onSave={handleDeptModalSubmit}
        onClose={() => setDeptModalOpen(false)}
      />
    </div>
  )
}

export default HRManagement
