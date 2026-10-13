import { useEffect, useMemo } from 'react'
import {
  Table, Button, Empty, Space, Avatar, Tag, Tooltip, Popconfirm, Pagination, Input, Select,
} from 'antd'
import {
  UserOutlined, PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, WarningOutlined,
} from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import AdminUsersMobileList from '../components/mobile/AdminUsersMobileList'
import {
  accountActionBlock,
  filterAdminUsers,
  formatLastLogin,
  roleMissingPermissions,
  sortRoles,
} from '../userAdminUtils'
import '../../Maintenance/maintenance.css'
import '../usersPage.css'

/**
 * Tab "Quản trị" — tài khoản đăng nhập (mọi vai trò trừ hồ sơ nhân viên).
 */
const AdminTab = ({
  users,
  loading,
  pagination,
  onPaginationChange,
  roles,
  filters,
  onFiltersChange,
  onAdd,
  onEdit,
  onDelete,
  onToggleStatus,
  currentUserId,
  busyUserId,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}) => {
  const isMobile = useIsMobile()
  const getRole = (code) => roles.find((role) => role.code === code)
  const getRoleColor = (code) => getRole(code)?.color || 'default'
  const getRoleLabel = (code) => getRole(code)?.name || code

  const filtered = useMemo(
    () => filterAdminUsers(users, filters),
    [users, filters],
  )

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filtered.length / (pagination.pageSize || 20)))
    if (pagination.current > maxPage) {
      onPaginationChange({ current: 1, pageSize: pagination.pageSize })
    }
  }, [filtered.length, pagination, onPaginationChange])

  const departments = useMemo(() => {
    const names = new Set()
    ;(users || []).forEach((user) => {
      if (user.department) names.add(user.department)
    })
    return [...names].sort((a, b) => a.localeCompare(b, 'vi'))
  }, [users])

  const roleOptions = useMemo(() => sortRoles(roles || []), [roles])

  const chips = useMemo(() => ([
    { key: 'all', label: 'Tất cả', total: users.length, color: '#ff4d4f' },
    {
      key: 'active',
      label: 'Đang hoạt động',
      total: users.filter((user) => user.status === 'active').length,
      color: '#52c41a',
    },
    {
      key: 'inactive',
      label: 'Đã ngừng',
      total: users.filter((user) => user.status !== 'active').length,
      color: '#8c8c8c',
    },
    {
      key: 'never',
      label: 'Chưa đăng nhập',
      total: users.filter((user) => !user.last_login).length,
      color: '#fa8c16',
    },
  ]), [users])

  const chipOn = (key) => {
    if (key === 'all') {
      return !filters.status && !filters.neverLogin && !filters.role && !filters.department && !filters.query
    }
    if (key === 'active') return filters.status === 'active' && !filters.neverLogin
    if (key === 'inactive') return filters.status === 'inactive' && !filters.neverLogin
    if (key === 'never') return !!filters.neverLogin
    return false
  }

  const applyChip = (key) => {
    if (key === 'all') {
      onFiltersChange({ query: '', role: '', status: '', department: '', neverLogin: false })
      return
    }
    if (key === 'active') {
      const on = filters.status === 'active' && !filters.neverLogin
      onFiltersChange({ ...filters, status: on ? '' : 'active', neverLogin: false })
      return
    }
    if (key === 'inactive') {
      const on = filters.status === 'inactive' && !filters.neverLogin
      onFiltersChange({ ...filters, status: on ? '' : 'inactive', neverLogin: false })
      return
    }
    if (key === 'never') {
      onFiltersChange({ ...filters, neverLogin: !filters.neverLogin, status: '' })
    }
  }

  const hasFilters = !!(
    filters.query || filters.role || filters.status || filters.department || filters.neverLogin
  )

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 64,
      align: 'center',
      render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Người dùng',
      key: 'user',
      render: (_, record) => {
        const self = currentUserId != null && String(record.id) === String(currentUserId)
        return (
          <Space>
            <Avatar icon={<UserOutlined />} style={{ backgroundColor: '#667eea' }} />
            <div className="users-name-stack">
              <div className="users-name-stack__title">
                {record.full_name || record.username}
                {self && <Tag color="gold" style={{ marginLeft: 8 }}>Bạn</Tag>}
              </div>
              {record.username && (
                <div className="users-muted">@{record.username}</div>
              )}
            </div>
          </Space>
        )
      },
    },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      key: 'role',
      width: 170,
      render: (role) => {
        const record = getRole(role)
        const missing = roleMissingPermissions(record)
        return (
          <Space size={4}>
            <Tag color={getRoleColor(role)}>{getRoleLabel(role)}</Tag>
            {missing && (
              <Tooltip title="Vai trò này chưa được cấp quyền. Tài khoản sẽ không mở được menu.">
                <WarningOutlined style={{ color: '#d48806' }} />
              </Tooltip>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Phòng ban',
      dataIndex: 'department',
      key: 'department',
      width: 150,
      render: (text) => text || '—',
    },
    {
      title: 'Điện thoại',
      dataIndex: 'phone',
      key: 'phone',
      width: 130,
      render: (text) => text || '—',
    },
    {
      title: 'Đăng nhập gần nhất',
      dataIndex: 'last_login',
      key: 'last_login',
      width: 170,
      render: (value) => {
        const label = formatLastLogin(value)
        return label
          ? <span>{label}</span>
          : <span className="users-muted">Chưa đăng nhập</span>
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status, record) => {
        const active = status === 'active'
        const block = accountActionBlock(record, users, currentUserId)
        const tag = (
          <Tag color={active ? 'success' : 'default'} style={{ margin: 0, cursor: block || !canEdit ? 'default' : 'pointer' }}>
            {active ? 'Hoạt động' : 'Ngừng'}
          </Tag>
        )
        if (!canEdit || block) {
          return <Tooltip title={block || undefined}>{tag}</Tooltip>
        }
        return (
          <Popconfirm
            title={active ? 'Ngừng tài khoản này?' : 'Mở lại tài khoản này?'}
            description={active
              ? 'Người dùng sẽ không đăng nhập được cho đến khi được mở lại.'
              : 'Tài khoản có thể đăng nhập trở lại.'}
            onConfirm={() => onToggleStatus?.(record)}
            okText="Xác nhận"
            cancelText="Hủy"
          >
            <Tooltip title={active ? 'Bấm để ngừng' : 'Bấm để mở lại'}>{tag}</Tooltip>
          </Popconfirm>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 100,
      fixed: 'right',
      render: (_, record) => {
        const block = accountActionBlock(record, users, currentUserId)
        return (
          <Space size="small">
            {canEdit && (
              <Tooltip title="Sửa">
                <Button type="link" icon={<EditOutlined />} onClick={() => onEdit(record)} size="small" />
              </Tooltip>
            )}
            {canDelete && (
              block ? (
                <Tooltip title={block}>
                  <span>
                    <Button type="link" danger icon={<DeleteOutlined />} size="small" disabled />
                  </span>
                </Tooltip>
              ) : (
                <Popconfirm
                  title="Xóa tài khoản này?"
                  description="Chỉ xóa được khi tài khoản không còn phân công liên kết."
                  onConfirm={() => onDelete(record.id)}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                >
                  <Tooltip title="Xóa">
                    <Button type="link" danger icon={<DeleteOutlined />} size="small" />
                  </Tooltip>
                </Popconfirm>
              )
            )}
          </Space>
        )
      },
    },
  ]

  const toolbar = (
    <>
      <div className="users-admin-head">
        <div className="users-muted">
          Tài khoản đăng nhập ứng dụng. Hồ sơ nhân viên nằm ở trang Nhân sự.
          {hasFilters && ` Đang hiện ${filtered.length}/${users.length}.`}
        </div>
        {canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="users-tab-add-btn equipment-tab-btn equipment-tab-btn-add btn-ripple"
            onClick={onAdd}
          >
            Thêm quản trị viên
          </Button>
        )}
      </div>

      <div className="equipment-stats-strip" aria-label="Thống kê tài khoản">
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            className={`equipment-stats-chip${chipOn(chip.key) ? ' is-on' : ''}`}
            style={{ '--stat-color': chip.color }}
            onClick={() => applyChip(chip.key)}
          >
            <span className="equipment-stats-chip__total">{chip.total}</span>
            <span className="equipment-stats-chip__label">{chip.label}</span>
          </button>
        ))}
      </div>

      <div className="users-admin-toolbar">
        <Input
          className="users-admin-toolbar__search"
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm tên, tài khoản, số điện thoại, phòng ban"
          value={filters.query}
          onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })}
        />
        <Select
          className="users-admin-toolbar__select"
          allowClear
          placeholder="Vai trò"
          value={filters.role || undefined}
          onChange={(value) => onFiltersChange({ ...filters, role: value || '' })}
          options={roleOptions.map((role) => ({
            value: role.code,
            label: role.name,
          }))}
          showSearch
          optionFilterProp="label"
        />
        <Select
          className="users-admin-toolbar__select"
          allowClear
          placeholder="Phòng ban"
          value={filters.department || undefined}
          onChange={(value) => onFiltersChange({ ...filters, department: value || '' })}
          options={departments.map((name) => ({ value: name, label: name }))}
          showSearch
          optionFilterProp="label"
        />
        <Select
          className="users-admin-toolbar__select"
          allowClear
          placeholder="Trạng thái"
          value={filters.status || undefined}
          onChange={(value) => onFiltersChange({ ...filters, status: value || '', neverLogin: false })}
          options={[
            { value: 'active', label: 'Hoạt động' },
            { value: 'inactive', label: 'Ngừng' },
          ]}
        />
      </div>
    </>
  )

  if (isMobile) {
    const start = (pagination.current - 1) * pagination.pageSize
    const pageItems = filtered.slice(start, start + pagination.pageSize)
    return (
      <div className="users-admin-layout">
        {toolbar}
        <AdminUsersMobileList
          items={pageItems}
          loading={loading}
          roles={roles}
          users={users}
          currentUserId={currentUserId}
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={onEdit}
          onDelete={onDelete}
          onToggleStatus={onToggleStatus}
          busyUserId={busyUserId}
          filteredEmpty={hasFilters && !filtered.length}
        />
        {filtered.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Pagination
              size="small"
              current={pagination.current}
              pageSize={pagination.pageSize}
              total={filtered.length}
              showSizeChanger
              pageSizeOptions={[10, 20, 50]}
              onChange={(page, pageSize) =>
                onPaginationChange({ current: page, pageSize: pageSize || pagination.pageSize })
              }
            />
          </div>
        )}
      </div>
    )
  }

  const start = (pagination.current - 1) * pagination.pageSize
  const pageItems = filtered.slice(start, start + pagination.pageSize)

  return (
    <div className="users-admin-layout">
      {toolbar}
      <Table
        columns={columns}
        dataSource={pageItems}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1100 }}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={hasFilters ? 'Không có tài khoản khớp bộ lọc' : 'Chưa có quản trị viên'}
            />
          ),
        }}
        pagination={false}
      />
      {filtered.length > 0 && (
        <Pagination
          className="users-admin-pager"
          current={pagination.current}
          pageSize={pagination.pageSize}
          total={filtered.length}
          showSizeChanger
          pageSizeOptions={[10, 20, 50]}
          showTotal={(total) => `Tổng ${total} tài khoản`}
          onChange={(page, pageSize) =>
            onPaginationChange({ current: page, pageSize: pageSize || pagination.pageSize })
          }
        />
      )}
    </div>
  )
}

export default AdminTab
