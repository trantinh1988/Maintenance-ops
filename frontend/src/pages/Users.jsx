import { useEffect, useState } from 'react'
import { Card, Tabs, Badge, message } from 'antd'
import { SafetyOutlined, SettingOutlined } from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import {
  mergeSystemRoles,
  permissionsForRoleCode,
  isEmployeeTabRole,
  filterAdminTabUsers,
} from '../utils/rolePermissions'
import { useAuthStore } from '../store/authStore'

import AdminTab from './users/tabs/AdminTab'
import RoleTab from './users/tabs/RoleTab'
import UserFormModal from './users/modals/UserFormModal'
import RoleFormModal from './users/modals/RoleFormModal'
import { useModulePermission } from '../hooks/useModulePermission'

const Users = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('users_admin')
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [roles, setRoles] = useState([])
  const [departments, setDepartments] = useState([])
  const [activeTab, setActiveTab] = useState('admin')
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })

  const [userModalOpen, setUserModalOpen] = useState(false)
  const [editingUser, setEditingUser] = useState(null)

  const [roleModalOpen, setRoleModalOpen] = useState(false)
  const [editingRole, setEditingRole] = useState(null)

  useEffect(() => {
    fetchUsers()
    fetchRoles()
    fetchDepartments()
  }, [])

  useEffect(() => {
    setPagination({ current: 1, pageSize: 20 })
  }, [activeTab])

  const fetchUsers = async () => {
    try {
      setLoading(true)
      const res = await api.get('/users')
      setUsers(getResponseData(res) || [])
    } catch (err) {
      console.error('Error fetching users:', err)
      setUsers([])
    } finally {
      setLoading(false)
    }
  }

  const fetchRoles = async () => {
    try {
      const res = await api.get('/roles')
      setRoles(mergeSystemRoles(getResponseData(res) || []))
    } catch (err) {
      console.error('Error fetching roles:', err)
      setRoles(mergeSystemRoles([]))
    }
  }

  const fetchDepartments = async () => {
    try {
      const res = await api.get('/departments/')
      setDepartments(getResponseData(res) || [])
    } catch (err) {
      console.error('Error fetching departments:', err)
      setDepartments([])
    }
  }

  const openAddUser = () => {
    setEditingUser(null)
    setUserModalOpen(true)
  }

  const openEditUser = (user) => {
    setEditingUser(user)
    setUserModalOpen(true)
  }

  const handleDeleteUser = async (userId) => {
    try {
      await api.delete(`/users/${userId}/`)
      message.success('Xóa người dùng thành công')
      fetchUsers()
    } catch (err) {
      const errorMsg =
        err.response?.data?.detail ||
        err.response?.data?.message ||
        err.message ||
        'Xóa người dùng thất bại'
      message.error(errorMsg, 5)
      console.error('[USER DELETE] Error:', err)
    }
  }

  const handleUserSave = async (values, { editingUser: eu, employeeSource }) => {
    try {
      const selectedRole = roles.find((r) => r.code === values.role)
      const permissions = permissionsForRoleCode(values.role, selectedRole)
      const { employee_source_id: _src, ...restValues } = values

      if (eu) {
        const updateData = { ...restValues, permissions }
        if (!updateData.password?.trim()) delete updateData.password
        delete updateData.username
        await api.patch(`/users/${eu.id}/`, updateData)
        message.success('Cập nhật người dùng thành công')
      } else {
        const submitData = { ...restValues, permissions }

        if (submitData.role === 'project_manager' && employeeSource?.email) {
          submitData.email = employeeSource.email
        }

        if (!values.password?.trim()) {
          message.error('Vui lòng nhập mật khẩu')
          return false
        }

        await api.post('/users/', submitData)
        message.success('Thêm người dùng thành công')
      }

      setUserModalOpen(false)
      setEditingUser(null)
      fetchUsers()
      return true
    } catch (err) {
      const data = err.response?.data
      const errMsg =
        data?.detail ||
        data?.message ||
        (data && typeof data === 'object'
          ? Object.entries(data)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
              .join('; ')
          : null) ||
        (err.response?.status === 500
          ? 'Lỗi server (500). Kiểm tra log backend hoặc chạy migration'
          : 'Có lỗi xảy ra')
      message.error(errMsg)
      console.error('Error saving user:', err.response?.data)
      return false
    }
  }

  const openAddRole = () => {
    setEditingRole(null)
    setRoleModalOpen(true)
  }

  const openEditRole = (role) => {
    setEditingRole(role)
    setRoleModalOpen(true)
  }

  const handleDeleteRole = async (role) => {
    const usersWithRole = users.filter((u) => u.role === role.code)
    if (usersWithRole.length > 0) {
      message.warning(
        `Không thể xóa vai trò này vì có ${usersWithRole.length} người dùng đang sử dụng`
      )
      return
    }
    try {
      await api.delete(`/roles/${role.id}/`)
      message.success('Xóa vai trò thành công')
      fetchRoles()
    } catch (err) {
      message.error('Xóa vai trò thất bại')
      console.error('Error deleting role:', err)
    }
  }

  const handleRoleSave = async (submitData) => {
    try {
      if (editingRole) {
        // Role từ mergeSystemRoles có thể có id giả = code (chưa có trong DB)
        const roleKey = /^\d+$/.test(String(editingRole.id))
          ? editingRole.id
          : editingRole.code
        try {
          await api.patch(`/roles/${roleKey}/`, submitData)
        } catch (err) {
          if (err.response?.status === 404) {
            // Chưa có trong DB → tạo mới (backend upsert theo code)
            await api.post('/roles/', {
              ...submitData,
              code: editingRole.code || submitData.code,
            })
          } else {
            throw err
          }
        }
        message.success('Cập nhật vai trò thành công — quyền đã đồng bộ cho người dùng cùng vai trò')
      } else {
        await api.post('/roles/', submitData)
        message.success('Thêm vai trò thành công')
      }
      setRoleModalOpen(false)
      setEditingRole(null)
      fetchRoles()
      await useAuthStore.getState().refreshUser?.()
    } catch (err) {
      const detail =
        err.response?.data?.detail ||
        err.response?.data?.code?.[0] ||
        err.response?.data?.message
      message.error(
        detail
          ? `${editingRole ? 'Cập nhật' : 'Thêm'} vai trò thất bại: ${detail}`
          : editingRole
            ? 'Cập nhật vai trò thất bại'
            : 'Thêm vai trò thất bại'
      )
      console.error('Error saving role:', err)
    }
  }

  const adminUsers = filterAdminTabUsers(users)

  // Nhân viên cho AutoComplete khi tạo quản trị viên (chỉ hồ sơ tab Nhân viên)
  const hrEmployeesForPicker = users.filter((u) =>
    isEmployeeTabRole(u.role) &&
    u.department?.toLowerCase?.().trim() !== 'đội ngoài' &&
    !u.is_terminated
  )

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{ borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
      >
        <Tabs
          className="users-tabs users-page-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: 'admin',
              label: (
                <div className="equipment-tab-btn users-tab-btn-admin btn-ripple">
                  <SafetyOutlined />
                  <span>Quản trị</span>
                  <Badge count={adminUsers.length} style={{ backgroundColor: '#ff4d4f' }} />
                </div>
              ),
              children: (
                <AdminTab
                  users={adminUsers}
                  loading={loading}
                  pagination={pagination}
                  onPaginationChange={setPagination}
                  roles={roles}
                  onAdd={openAddUser}
                  onEdit={openEditUser}
                  onDelete={handleDeleteUser}
                  canCreate={canCreate}
                  canEdit={canEdit}
                  canDelete={canDelete}
                />
              ),
            },
            {
              key: 'roles',
              label: (
                <div className="equipment-tab-btn users-tab-btn-roles btn-ripple">
                  <SettingOutlined />
                  <span>Vai trò</span>
                  <Badge count={roles.length} style={{ backgroundColor: '#722ed1' }} />
                </div>
              ),
              children: (
                <RoleTab
                  roles={roles}
                  users={adminUsers}
                  onAdd={openAddRole}
                  onEdit={openEditRole}
                  onDelete={handleDeleteRole}
                  canCreate={canCreate}
                  canEdit={canEdit}
                  canDelete={canDelete}
                />
              ),
            },
          ]}
        />
      </Card>

      <UserFormModal
        open={userModalOpen}
        mode="admin"
        editingUser={editingUser}
        roles={roles}
        departments={departments}
        employeeUsers={hrEmployeesForPicker}
        onSave={handleUserSave}
        onClose={() => { setUserModalOpen(false); setEditingUser(null) }}
      />

      <RoleFormModal
        open={roleModalOpen}
        editingRole={editingRole}
        onSave={handleRoleSave}
        onClose={() => { setRoleModalOpen(false); setEditingRole(null) }}
      />
    </div>
  )
}

export default Users
