/**
 * Trang Nhân viên (menu Quản lý nhân sự) — 3 tab:
 *   Nhân viên (nội bộ, có ngày công năm) · Đội ngoài · Phòng ban.
 * `?tab=` chọn tab, `?id=` mở form đúng người, `?quick=` bật bộ lọc nhanh (link từ Tổng quan Nhân sự).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, Tabs, message } from 'antd'
import { ApartmentOutlined, TeamOutlined, ToolOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage, getResponseData } from '../../utils/api'
import { useModulePermission } from '../../hooks/useModulePermission'
import { TabLabel } from '../../components/ui'
import HREmployeeTab from './tabs/HREmployeeTab'
import DepartmentTab from '../users/tabs/DepartmentTab'
import UserFormModal from '../users/modals/UserFormModal'
import DepartmentFormModal from '../users/modals/DepartmentFormModal'
import { mergeSystemRoles, isEmployeeProfile } from '../../utils/rolePermissions'
import { isActiveEmployee, isExternalDept } from './employeeModel'
import './hr.css'

const asList = (res) => {
  const data = getResponseData(res)
  return Array.isArray(data) ? data : data?.results || []
}

const HRManagement = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('tab') || 'employees'
  const quick = searchParams.get('quick')
  const { canCreate, canEdit, canDelete } = useModulePermission('hr_employees')

  const [users, setUsers] = useState([])
  const [departments, setDepartments] = useState([])
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(false)
  const [userModalOpen, setUserModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [deptModalOpen, setDeptModalOpen] = useState(false)
  const [editingDept, setEditingDept] = useState(null)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    try {
      setUsers(asList(await api.get('/users/')))
    } catch {
      message.error('Không tải được danh sách nhân viên')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchDepartments = useCallback(async () => {
    try {
      setDepartments(asList(await api.get('/departments/')))
    } catch {
      message.error('Không tải được danh sách phòng ban')
    }
  }, [])

  useEffect(() => {
    fetchUsers()
    fetchDepartments()
    api.get('/roles/').then((res) => setRoles(asList(res))).catch(() => {})
  }, [fetchUsers, fetchDepartments])

  // Hồ sơ nhân viên có mã NV. Tài khoản đăng nhập (tab Quản trị) không vào danh sách.
  const employees = useMemo(() => users.filter(isEmployeeProfile), [users])
  const internal = useMemo(() => employees.filter((e) => !isExternalDept(e.department)), [employees])
  const external = useMemo(() => employees.filter((e) => isExternalDept(e.department)), [employees])

  const openUser = (user) => {
    setEditingUser(user)
    setUserModalOpen(true)
  }

  // Deep-link: /hr?tab=employees&id=123 → mở form nhân viên
  useEffect(() => {
    const raw = searchParams.get('id')
    if (!raw || !users.length) return
    const found = users.find((u) => Number(u.id) === Number(raw))
    if (found) openUser(found)
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
  }, [searchParams, users, setSearchParams])

  const handleDeleteUser = async (userId) => {
    try {
      await api.delete(`/users/${userId}/`)
      message.success('Đã xóa nhân viên')
      fetchUsers()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không thể xóa'))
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
      if (!(meta.keepOpen && !editingUser)) setUserModalOpen(false)
      return true
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Lỗi lưu dữ liệu'))
      return false
    }
  }

  const handleDeleteDept = async (dept) => {
    try {
      await api.delete(`/departments/${dept.id}/`)
      message.success('Đã xóa phòng ban')
      fetchDepartments()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không thể xóa phòng ban'))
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
      message.error(getApiErrorMessage(err, 'Lỗi lưu phòng ban'))
    }
  }

  const handleTabChange = (key) => setSearchParams({ tab: key })

  const commonTabProps = {
    loading,
    onAdd: () => openUser(null),
    onEdit: openUser,
    onDelete: handleDeleteUser,
    onRefresh: fetchUsers,
    canCreate,
    canEdit,
    canDelete,
  }

  const tabItems = [
    {
      key: 'employees',
      label: <TabLabel icon={<TeamOutlined />} label="Nhân viên" count={internal.filter(isActiveEmployee).length} />,
      children: (
        <HREmployeeTab
          {...commonTabProps}
          users={internal}
          departments={departments.filter((d) => !isExternalDept(d.name))}
          tabLabel="Nhân viên"
          showYearAttendance
          initialQuick={activeTab === 'employees' ? quick : null}
        />
      ),
    },
    {
      key: 'external',
      label: <TabLabel icon={<ToolOutlined />} label="Đội ngoài" count={external.filter(isActiveEmployee).length} />,
      children: (
        <HREmployeeTab
          {...commonTabProps}
          users={external}
          departments={departments.filter((d) => isExternalDept(d.name))}
          tabLabel="Đội ngoài"
          initialQuick={activeTab === 'external' ? quick : null}
        />
      ),
    },
    {
      key: 'departments',
      label: <TabLabel icon={<ApartmentOutlined />} label="Phòng ban" count={departments.length} />,
      children: (
        <DepartmentTab
          departments={departments}
          loading={false}
          onAdd={() => { setEditingDept(null); setDeptModalOpen(true) }}
          onEdit={(d) => { setEditingDept(d); setDeptModalOpen(true) }}
          onDelete={handleDeleteDept}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ),
    },
  ]

  return (
    <>
      <Card className="hr-page-card">
        <Tabs activeKey={activeTab} onChange={handleTabChange} items={tabItems} destroyInactiveTabPane />
      </Card>
      <UserFormModal
        open={userModalOpen}
        mode="employee"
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
    </>
  )
}

export default HRManagement
