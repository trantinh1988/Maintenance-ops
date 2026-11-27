import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Card, Tabs, message } from 'antd'
import { SafetyOutlined, SettingOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage, getResponseData } from '../utils/api'
import {
  mergeSystemRoles,
  permissionsForRoleCode,
  filterAdminTabUsers,
} from '../utils/rolePermissions'
import { useAuthStore } from '../store/authStore'
import { TabLabel } from '../components/ui'
import {
  EMPTY_ADMIN_FILTERS,
  accountActionBlock,
  roleDeleteBlockReason,
} from './users/userAdminUtils'
import './users/usersPage.css'

import AdminTab from './users/tabs/AdminTab'
import RoleTab from './users/tabs/RoleTab'
import UserFormModal from './users/modals/UserFormModal'
import RoleFormModal from './users/modals/RoleFormModal'
import { useModulePermission } from '../hooks/useModulePermission'
import { isAdminRole } from '../utils/permissions'

const EMPTY_ROLE_FILTERS = {
  query: '',
  kind: '',
  usage: '',
  status: '',
  access: '',
}

const Users = () => {
  const currentUser = useAuthStore((state) => state.user)
  const modulePerms = useModulePermission('users_admin')
  // Tài khoản đăng nhập và ma trận vai trò chỉ Quản trị viên được ghi (backend chặn leo quyền);
  // vai trò khác có quyền users_admin chỉ xem.
  const isAdmin = isAdminRole(currentUser)
  const canCreate = modulePerms.canCreate && isAdmin
  const canEdit = modulePerms.canEdit && isAdmin
  const canDelete = modulePerms.canDelete && isAdmin
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [roles, setRoles] = useState([])
  const [departments, setDepartments] = useState([])
  const [searchParams] = useSearchParams()
  // ?tab=roles mở thẳng tab Vai trò (link từ Hệ thống → Cài đặt → Thông báo đẩy)
  const [activeTab, setActiveTab] = useState(() => (searchParams.get('tab') === 'roles' ? 'roles' : 'admin'))
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [adminFilters, setAdminFilters] = useState(EMPTY_ADMIN_FILTERS)
  const [roleFilters, setRoleFilters] = useState(EMPTY_ROLE_FILTERS)
  const [busyUserId, setBusyUserId] = useState(null)
  const [busyRoleId, setBusyRoleId] = useState(null)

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
    setPagination((prev) => ({ ...prev, current: 1 }))
  }, [activeTab, adminFilters])

  const fetchUsers = async () => {
    try {
      setLoading(true)
      const res = await api.get('/users/')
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
      const res = await api.get('/roles/')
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
    const target = users.find((user) => user.id === userId)
    const block = accountActionBlock(target, filterAdminTabUsers(users), currentUser?.id)
    if (block) {
      message.warning(block)
      return
    }
    try {
      await api.delete(`/users/${userId}/`)
      message.success('Xóa người dùng thành công')
      fetchUsers()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Xóa người dùng thất bại'), 5)
    }
  }

  const handleUserSave = async (values, { editingUser: eu }) => {
    try {
      const selectedRole = roles.find((r) => r.code === values.role)
      const permissions = permissionsForRoleCode(values.role, selectedRole)
      // Bỏ chọn hồ sơ → gửi null để gỡ liên kết
      const submitData = { ...values, permissions, staff_profile: values.staff_profile ?? null }

      if (eu) {
        if (!submitData.password?.trim()) delete submitData.password
        delete submitData.username
        await api.patch(`/users/${eu.id}/`, submitData)
        message.success('Cập nhật tài khoản thành công')
      } else {
        if (!values.password?.trim()) {
          message.error('Vui lòng nhập mật khẩu')
          return false
        }
        await api.post('/users/', submitData)
        message.success('Thêm tài khoản thành công')
      }

      setUserModalOpen(false)
      setEditingUser(null)
      fetchUsers()
      if (eu?.id != null && String(eu.id) === String(currentUser?.id)) {
        await useAuthStore.getState().refreshUser?.()
      }
      return true
    } catch (err) {
      const data = err.response?.data
      const fieldLabels = { password: 'Mật khẩu', username: 'Tên đăng nhập', staff_profile: 'Hồ sơ nhân viên', role: 'Vai trò', status: 'Trạng thái' }
      const fieldErrors = data && typeof data === 'object' && !data.detail
        ? Object.entries(data)
            .map(([k, v]) => `${fieldLabels[k] || k}: ${Array.isArray(v) ? v.join(' ') : v}`)
            .join('; ')
        : ''
      message.error(fieldErrors || getApiErrorMessage(err, 'Lưu tài khoản thất bại'), 6)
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

  const handleToggleUserStatus = async (user) => {
    const block = accountActionBlock(user, filterAdminTabUsers(users), currentUser?.id)
    if (block) {
      message.warning(block)
      return
    }
    const next = user.status === 'active' ? 'inactive' : 'active'
    try {
      setBusyUserId(user.id)
      await api.patch(`/users/${user.id}/`, { status: next })
      message.success(next === 'active' ? 'Đã mở lại tài khoản' : 'Đã ngừng tài khoản')
      fetchUsers()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không đổi được trạng thái tài khoản'))
    } finally {
      setBusyUserId(null)
    }
  }

  const handleDeleteRole = async (role) => {
    const block = roleDeleteBlockReason(role, users)
    if (block) {
      message.warning(block)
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

  const handleToggleRoleStatus = async (role) => {
    if (role?._synthetic) {
      message.warning('Lưu vai trò trước khi đổi trạng thái')
      return
    }
    if (role?.code === 'admin' && (role.status || 'active') !== 'inactive') {
      message.warning('Không ngừng vai trò Quản trị viên')
      return
    }
    const next = (role.status || 'active') === 'inactive' ? 'active' : 'inactive'
    const roleKey = /^\d+$/.test(String(role.id)) ? role.id : role.code
    try {
      setBusyRoleId(role.id)
      await api.patch(`/roles/${roleKey}/`, { status: next })
      message.success(next === 'active' ? 'Đã mở lại vai trò' : 'Đã ngừng vai trò')
      fetchRoles()
    } catch (err) {
      message.error(err.response?.data?.detail || 'Không đổi được trạng thái vai trò')
    } finally {
      setBusyRoleId(null)
    }
  }

  const focusRoleAccounts = (code) => {
    setAdminFilters({ ...EMPTY_ADMIN_FILTERS, role: code })
    setActiveTab('admin')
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

  return (
    <div style={{ minHeight: '100%' }}>
      <Card>
        {!isAdmin && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Chế độ chỉ xem"
            description="Chỉ Quản trị viên được tạo, sửa tài khoản đăng nhập và thay đổi quyền của vai trò."
          />
        )}
        <Tabs
          className="users-tabs users-page-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          destroyInactiveTabPane
          items={[
            {
              key: 'admin',
              label: <TabLabel icon={<SafetyOutlined />} label="Tài khoản" count={adminUsers.length} />,
              children: (
                <AdminTab
                  users={adminUsers}
                  loading={loading}
                  pagination={pagination}
                  onPaginationChange={setPagination}
                  roles={roles}
                  filters={adminFilters}
                  onFiltersChange={setAdminFilters}
                  onAdd={openAddUser}
                  onEdit={openEditUser}
                  onDelete={handleDeleteUser}
                  onToggleStatus={handleToggleUserStatus}
                  currentUserId={currentUser?.id}
                  busyUserId={busyUserId}
                  canCreate={canCreate}
                  canEdit={canEdit}
                  canDelete={canDelete}
                />
              ),
            },
            {
              key: 'roles',
              label: <TabLabel icon={<SettingOutlined />} label="Vai trò" count={roles.length} />,
              children: (
                <RoleTab
                  roles={roles}
                  users={users}
                  filters={roleFilters}
                  onFiltersChange={setRoleFilters}
                  onAdd={openAddRole}
                  onEdit={openEditRole}
                  onDelete={handleDeleteRole}
                  onToggleStatus={handleToggleRoleStatus}
                  onViewAccounts={focusRoleAccounts}
                  busyRoleId={busyRoleId}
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
        employeeUsers={users}
        peerUsers={users}
        onSave={handleUserSave}
        onClose={() => { setUserModalOpen(false); setEditingUser(null) }}
      />

      <RoleFormModal
        open={roleModalOpen}
        editingRole={editingRole}
        roles={roles}
        onSave={handleRoleSave}
        onClose={() => { setRoleModalOpen(false); setEditingRole(null) }}
      />
    </div>
  )
}

export default Users
