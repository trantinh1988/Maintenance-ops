import { useEffect, useMemo } from 'react'
import {
  Table, Button, Empty, Space, Avatar, Tag, Tooltip, Pagination, Input, Select,
} from 'antd'
import {
  UserOutlined, PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, WarningOutlined,
  StopOutlined, CheckCircleOutlined, LinkOutlined,
} from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import { HintIcon, PageToolbar, RowActions, StatCards, StatusTag } from '../../../components/ui'
import AdminUsersMobileList from '../components/mobile/AdminUsersMobileList'
import {
  EMPTY_ADMIN_FILTERS,
  accountActionBlock,
  filterAdminUsers,
  formatLastLogin,
  roleMissingPermissions,
  sortRoles,
} from '../userAdminUtils'
import '../usersPage.css'

/** Ô "Hồ sơ nhân viên" của một tài khoản đăng nhập. */
export const StaffProfileCell = ({ user }) => {
  const profile = user?.staff_profile_detail
  if (!profile) {
    return (
      <Tooltip title="Chưa gắn với hồ sơ nhân viên: không chọn được làm Người phụ trách, không nhận tin Telegram theo hồ sơ.">
        <StatusTag tone="warning" icon={<WarningOutlined />}>Chưa liên kết</StatusTag>
      </Tooltip>
    )
  }
  return (
    <div className="users-name-stack">
      <div className="users-name-stack__title">
        <LinkOutlined style={{ marginRight: 6 }} />
        {profile.full_name}
      </div>
      <div className="users-muted">
        {[profile.employee_code, profile.department].filter(Boolean).join(' · ')}
        {profile.is_terminated ? ' · Đã nghỉ việc' : ''}
      </div>
    </div>
  )
}

/**
 * Tab "Tài khoản" — tài khoản đăng nhập Web UI. Mỗi tài khoản gắn với một hồ sơ nhân viên
 * (trang Nhân sự); Người phụ trách, Telegram, phạm vi việc tính theo hồ sơ đó.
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

  const stats = useMemo(() => ([
    { key: 'all', label: 'Tất cả', value: users.length, tone: 'info' },
    { key: 'active', label: 'Đang hoạt động', value: users.filter((u) => u.status === 'active').length, tone: 'success' },
    { key: 'inactive', label: 'Đã ngừng', value: users.filter((u) => u.status !== 'active').length, tone: 'neutral' },
    { key: 'unlinked', label: 'Chưa liên kết hồ sơ', value: users.filter((u) => !u.staff_profile).length, tone: 'warning' },
    { key: 'never', label: 'Chưa đăng nhập', value: users.filter((u) => !u.last_login).length, tone: 'warning' },
  ]), [users])

  const activeStat = (() => {
    if (filters.unlinked) return 'unlinked'
    if (filters.neverLogin) return 'never'
    if (filters.status === 'active') return 'active'
    if (filters.status === 'inactive') return 'inactive'
    return filters.query || filters.role || filters.department ? null : 'all'
  })()

  const applyStat = (key) => {
    if (key === 'all' || key === activeStat) {
      onFiltersChange({ ...EMPTY_ADMIN_FILTERS })
      return
    }
    const base = { ...filters, status: '', neverLogin: false, unlinked: false }
    if (key === 'active' || key === 'inactive') onFiltersChange({ ...base, status: key })
    if (key === 'never') onFiltersChange({ ...base, neverLogin: true })
    if (key === 'unlinked') onFiltersChange({ ...base, unlinked: true })
  }

  const hasFilters = !!(
    filters.query || filters.role || filters.status || filters.department || filters.neverLogin || filters.unlinked
  )

  const rowActions = (record) => {
    const block = accountActionBlock(record, users, currentUserId)
    const active = record.status === 'active'
    return [
      {
        key: 'edit',
        label: 'Sửa',
        icon: <EditOutlined />,
        hidden: !canEdit,
        onClick: () => onEdit(record),
      },
      {
        key: 'status',
        label: active ? 'Ngừng tài khoản' : 'Mở lại tài khoản',
        icon: active ? <StopOutlined /> : <CheckCircleOutlined />,
        tone: active ? 'warning' : 'success',
        hidden: !canEdit,
        disabled: !!block || busyUserId === record.id,
        confirm: active ? 'Ngừng tài khoản này?' : 'Mở lại tài khoản này?',
        description: active
          ? 'Người dùng bị đăng xuất ngay và không đăng nhập được cho tới khi mở lại.'
          : 'Tài khoản có thể đăng nhập trở lại.',
        okText: 'Xác nhận',
        onClick: () => onToggleStatus?.(record),
      },
      {
        key: 'delete',
        label: 'Xóa',
        icon: <DeleteOutlined />,
        danger: true,
        hidden: !canDelete,
        disabled: !!block,
        confirm: 'Xóa tài khoản này?',
        description: 'Chỉ xóa tài khoản đăng nhập; hồ sơ nhân viên vẫn giữ nguyên.',
        onClick: () => onDelete(record.id),
      },
    ]
  }

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 64,
      align: 'center',
      render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Tài khoản',
      key: 'user',
      render: (_, record) => {
        const self = currentUserId != null && String(record.id) === String(currentUserId)
        return (
          <Space>
            <Avatar icon={<UserOutlined />} />
            <div className="users-name-stack">
              <div className="users-name-stack__title">
                {record.full_name || record.username}
                {self && <Tag style={{ marginLeft: 8 }}>Bạn</Tag>}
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
      title: 'Hồ sơ nhân viên',
      key: 'staff_profile',
      width: 220,
      render: (_, record) => <StaffProfileCell user={record} />,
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
            <Tag color={record?.color || 'default'}>{record?.name || role}</Tag>
            {missing && (
              <Tooltip title="Vai trò này chưa được cấp quyền. Tài khoản sẽ không mở được menu.">
                <WarningOutlined className="users-warn-icon" />
              </Tooltip>
            )}
          </Space>
        )
      },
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
      width: 120,
      render: (status) => (
        <StatusTag tone={status === 'active' ? 'success' : 'neutral'}>
          {status === 'active' ? 'Hoạt động' : 'Ngừng'}
        </StatusTag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 120,
      fixed: 'right',
      render: (_, record) => <RowActions actions={rowActions(record)} />,
    },
  ]

  const toolbar = (
    <>
      <PageToolbar
        left={(
          <>
            {canCreate && (
              <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>
                Thêm tài khoản
              </Button>
            )}
            <HintIcon text="Tài khoản đăng nhập Web UI, mỗi tài khoản gắn một hồ sơ nhân viên ở trang Nhân sự." />
            {hasFilters ? <span className="users-muted">Đang hiện {filtered.length}/{users.length}</span> : null}
          </>
        )}
      />

      <StatCards items={stats} activeKey={activeStat} onItemClick={applyStat} />

      <div className="users-admin-toolbar">
        <Input
          className="users-admin-toolbar__search"
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm tên, tài khoản, mã NV, số điện thoại"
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
      </div>
    </>
  )

  const start = (pagination.current - 1) * pagination.pageSize
  const pageItems = filtered.slice(start, start + pagination.pageSize)
  const pager = filtered.length > 0 && (
    <Pagination
      className="users-admin-pager"
      size={isMobile ? 'small' : undefined}
      current={pagination.current}
      pageSize={pagination.pageSize}
      total={filtered.length}
      showSizeChanger
      pageSizeOptions={[10, 20, 50]}
      showTotal={isMobile ? undefined : (total) => `Tổng ${total} tài khoản`}
      onChange={(page, pageSize) =>
        onPaginationChange({ current: page, pageSize: pageSize || pagination.pageSize })
      }
    />
  )

  if (isMobile) {
    return (
      <div className="users-admin-layout">
        {toolbar}
        <AdminUsersMobileList
          items={pageItems}
          loading={loading}
          roles={roles}
          rowActions={rowActions}
          currentUserId={currentUserId}
          filteredEmpty={hasFilters && !filtered.length}
        />
        {pager}
      </div>
    )
  }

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
              description={hasFilters ? 'Không có tài khoản khớp bộ lọc' : 'Chưa có tài khoản'}
            />
          ),
        }}
        pagination={false}
      />
      {pager}
    </div>
  )
}

export default AdminTab
