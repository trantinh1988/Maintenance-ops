import { useMemo } from 'react'
import {
  Table, Button, Space, Tag, Tooltip, Input, Select, Empty,
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, WarningOutlined,
  StopOutlined, CheckCircleOutlined,
} from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import { PageToolbar, RowActions, StatCards, StatusTag } from '../../../components/ui'
import RolesMobileList from '../components/mobile/RolesMobileList'
import { isEmployeeTabRole } from '../../../utils/rolePermissions'
import {
  filterRoles,
  isSystemRole,
  permissionStats,
  roleDeleteBlockReason,
  roleMissingPermissions,
  roleUsage,
} from '../userAdminUtils'
import '../../Maintenance/maintenance.css'
import '../usersPage.css'

function PermMeter({ role }) {
  const stats = permissionStats(role?.permissions)
  if (role?.code === 'technician' && stats.granted === 0) {
    return <span className="users-muted">Không vào web</span>
  }
  const missing = stats.granted === 0
  const pct = stats.total ? Math.round((stats.granted / stats.total) * 100) : 0
  return (
    <div className={`users-perm${missing ? ' is-empty' : ''}`}>
      <div className="users-perm__bar" aria-hidden>
        <span style={{ width: missing ? undefined : `${pct}%` }} />
      </div>
      <span className="users-perm__label">
        {missing ? 'Chưa cấp quyền' : `${stats.granted}/${stats.total}`}
      </span>
    </div>
  )
}

/**
 * Tab "Vai trò" — vai trò và ma trận quyền.
 * `users` là toàn bộ người dùng (cả hồ sơ nhân viên) để đếm đúng.
 */
const RoleTab = ({
  roles,
  users,
  filters,
  onFiltersChange,
  onAdd,
  onEdit,
  onDelete,
  onToggleStatus,
  onViewAccounts,
  busyRoleId,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}) => {
  const isMobile = useIsMobile()
  const filtered = useMemo(
    () => filterRoles(roles, users, filters),
    [roles, users, filters],
  )

  const stats = useMemo(() => ([
    { key: 'all', label: 'Tất cả', value: roles.length, tone: 'info' },
    { key: 'system', label: 'Hệ thống', value: roles.filter((role) => isSystemRole(role)).length, tone: 'neutral' },
    { key: 'custom', label: 'Tùy chỉnh', value: roles.filter((role) => !isSystemRole(role)).length, tone: 'accent' },
    { key: 'closed', label: 'Chưa cấp quyền', value: roles.filter((role) => roleMissingPermissions(role)).length, tone: 'warning' },
    { key: 'unused', label: 'Chưa ai dùng', value: roles.filter((role) => roleUsage(users, role.code).total === 0).length, tone: 'neutral' },
  ]), [roles, users])

  const chipOn = (key) => {
    if (key === 'all') {
      return !filters.kind && !filters.usage && !filters.access && !filters.status && !filters.query
    }
    if (key === 'system') return filters.kind === 'system'
    if (key === 'custom') return filters.kind === 'custom'
    if (key === 'closed') return filters.access === 'closed'
    if (key === 'unused') return filters.usage === 'empty'
    return false
  }

  const activeStat = stats.map((item) => item.key).find((key) => chipOn(key)) || null

  const applyChip = (key) => {
    if (key === 'all' || chipOn(key)) {
      onFiltersChange({ query: '', kind: '', usage: '', status: '', access: '' })
      return
    }
    if (key === 'system') onFiltersChange({ ...filters, kind: 'system', usage: '', access: '' })
    if (key === 'custom') onFiltersChange({ ...filters, kind: 'custom', usage: '', access: '' })
    if (key === 'closed') onFiltersChange({ ...filters, access: 'closed', kind: '', usage: '' })
    if (key === 'unused') onFiltersChange({ ...filters, usage: 'empty', kind: '', access: '' })
  }

  const hasFilters = !!(filters.query || filters.kind || filters.usage || filters.access || filters.status)

  const roleActions = (record) => {
    const active = (record.status || 'active') !== 'inactive'
    const statusBlock = record._synthetic
      ? 'Lưu vai trò trước khi đổi trạng thái'
      : (record.code === 'admin' && active ? 'Vai trò Quản trị viên luôn được giữ hoạt động' : '')
    const deleteBlock = roleDeleteBlockReason(record, users)
    return [
      { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => onEdit(record) },
      {
        key: 'status',
        label: statusBlock || (active ? 'Ngừng vai trò' : 'Mở lại vai trò'),
        icon: active ? <StopOutlined /> : <CheckCircleOutlined />,
        tone: active ? 'warning' : 'success',
        hidden: !canEdit,
        disabled: !!statusBlock || busyRoleId === record.id,
        confirm: active ? 'Ngừng vai trò này?' : 'Mở lại vai trò này?',
        description: active
          ? 'Vai trò ngừng sẽ không hiện khi tạo tài khoản mới. Tài khoản đang gán vẫn giữ nguyên.'
          : 'Có thể chọn vai trò này khi tạo tài khoản.',
        okText: 'Xác nhận',
        onClick: () => onToggleStatus?.(record),
      },
      {
        key: 'delete',
        label: deleteBlock || 'Xóa',
        icon: <DeleteOutlined />,
        danger: true,
        hidden: !canDelete,
        disabled: !!deleteBlock,
        confirm: 'Xóa vai trò này?',
        description: 'Chỉ xóa được vai trò tùy chỉnh khi không còn người dùng.',
        onClick: () => onDelete(record),
      },
    ]
  }

  const columns = [
    {
      title: 'Vai trò',
      key: 'name',
      render: (_, record) => (
        <div className="users-name-stack">
          <Space size={6} wrap>
            <Tag color={record.color || 'default'} style={{ margin: 0 }}>{record.name}</Tag>
            {record._synthetic && (
              <Tooltip title="Chưa ghi vào hệ thống. Bấm Sửa rồi Lưu để tạo vai trò này.">
                <Tag color="gold" style={{ margin: 0 }}>Chưa lưu</Tag>
              </Tooltip>
            )}
            {roleMissingPermissions(record) && (
              <Tooltip title="Chưa có quyền xem/tạo/sửa/xóa. Tài khoản thuộc vai trò này không mở được menu.">
                <WarningOutlined className="users-warn-icon" />
              </Tooltip>
            )}
          </Space>
          <div className="users-muted">
            {record.code}
            {isSystemRole(record) ? ' · Hệ thống' : ' · Tùy chỉnh'}
          </div>
        </div>
      ),
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      render: (text) => (
        text
          ? <Tooltip title={text}><span className="users-ellipsis">{text}</span></Tooltip>
          : <span className="users-muted">—</span>
      ),
    },
    {
      title: 'Phân quyền',
      key: 'permissions',
      width: 180,
      render: (_, record) => <PermMeter role={record} />,
    },
    {
      title: 'Đang dùng',
      key: 'userCount',
      width: 160,
      render: (_, record) => {
        const usage = roleUsage(users, record.code)
        if (isEmployeeTabRole(record.code)) {
          return (
            <span className="users-muted">
              {usage.employees} hồ sơ nhân viên
            </span>
          )
        }
        return (
          <div className="users-role-usage">
            {usage.accounts > 0 ? (
              <Button
                type="link"
                size="small"
                style={{ padding: 0, height: 'auto' }}
                onClick={() => onViewAccounts?.(record.code)}
              >
                {usage.accounts} tài khoản
              </Button>
            ) : (
              <span className="users-muted">0 tài khoản</span>
            )}
            {usage.employees > 0 && (
              <span className="users-muted">{usage.employees} hồ sơ nhân viên</span>
            )}
          </div>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => {
        const active = (status || 'active') !== 'inactive'
        return <StatusTag tone={active ? 'success' : 'neutral'}>{active ? 'Hoạt động' : 'Ngừng'}</StatusTag>
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 120,
      fixed: 'right',
      render: (_, record) => <RowActions actions={roleActions(record)} />,
    },
  ]

  const toolbar = (
    <>
      <PageToolbar
        left={(
          <>
            {canCreate && (
              <Button type="primary" icon={<PlusOutlined />} onClick={onAdd}>
                Thêm vai trò
              </Button>
            )}
            <span className="users-muted">
              Quyền trên vai trò được áp cho mọi tài khoản cùng mã.
              {hasFilters && ` Đang hiện ${filtered.length}/${roles.length}.`}
            </span>
          </>
        )}
      />

      <StatCards items={stats} activeKey={activeStat} onItemClick={applyChip} />

      <div className="users-admin-toolbar">
        <Input
          className="users-admin-toolbar__search"
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm mã, tên hoặc mô tả vai trò"
          value={filters.query}
          onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })}
        />
        <Select
          className="users-admin-toolbar__select"
          allowClear
          placeholder="Trạng thái"
          value={filters.status || undefined}
          onChange={(value) => onFiltersChange({ ...filters, status: value || '' })}
          options={[
            { value: 'active', label: 'Hoạt động' },
            { value: 'inactive', label: 'Ngừng' },
          ]}
        />
      </div>
    </>
  )

  return (
    <div className="users-admin-layout">
      {toolbar}
      {isMobile ? (
        <RolesMobileList
          items={filtered}
          users={users}
          rowActions={roleActions}
          onViewAccounts={onViewAccounts}
          filteredEmpty={hasFilters && !filtered.length}
        />
      ) : (
        <Table
          columns={columns}
          dataSource={filtered}
          rowKey={(record) => record.id ?? record.code}
          scroll={{ x: 980 }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={hasFilters ? 'Không có vai trò khớp bộ lọc' : 'Chưa có vai trò'}
              />
            ),
          }}
          pagination={{
            pageSize: 10,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} vai trò`,
          }}
        />
      )}
    </div>
  )
}

export default RoleTab
