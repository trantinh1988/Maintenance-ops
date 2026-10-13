import { useMemo } from 'react'
import {
  Table, Button, Space, Tag, Tooltip, Popconfirm, Input, Select, Empty,
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, WarningOutlined,
} from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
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

  const chips = useMemo(() => ([
    { key: 'all', label: 'Tất cả', total: roles.length, color: '#722ed1' },
    {
      key: 'system',
      label: 'Hệ thống',
      total: roles.filter((role) => isSystemRole(role)).length,
      color: '#1677ff',
    },
    {
      key: 'custom',
      label: 'Tùy chỉnh',
      total: roles.filter((role) => !isSystemRole(role)).length,
      color: '#13c2c2',
    },
    {
      key: 'closed',
      label: 'Chưa cấp quyền',
      total: roles.filter((role) => roleMissingPermissions(role)).length,
      color: '#fa8c16',
    },
    {
      key: 'unused',
      label: 'Chưa ai dùng',
      total: roles.filter((role) => roleUsage(users, role.code).total === 0).length,
      color: '#8c8c8c',
    },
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
                <WarningOutlined style={{ color: '#d48806' }} />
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
      width: 130,
      render: (status, record) => {
        const active = (status || 'active') !== 'inactive'
        const lockOff = record.code === 'admin' && active
        const locked = record._synthetic || lockOff
        const tag = (
          <Tag color={active ? 'success' : 'default'} style={{ margin: 0, cursor: locked || !canEdit ? 'default' : 'pointer' }}>
            {active ? 'Hoạt động' : 'Ngừng'}
          </Tag>
        )
        if (!canEdit || locked) {
          const title = record._synthetic
            ? 'Lưu vai trò trước khi đổi trạng thái'
            : lockOff
              ? 'Vai trò Quản trị viên luôn được giữ hoạt động'
              : undefined
          return <Tooltip title={title}>{tag}</Tooltip>
        }
        return (
          <Popconfirm
            title={active ? 'Ngừng vai trò này?' : 'Mở lại vai trò này?'}
            description={active
              ? 'Vai trò ngừng sẽ không hiện khi tạo tài khoản mới. Tài khoản đang gán vẫn giữ nguyên.'
              : 'Có thể chọn vai trò này khi tạo tài khoản.'}
            onConfirm={() => onToggleStatus?.(record)}
            okText="Xác nhận"
            cancelText="Hủy"
            disabled={busyRoleId === record.id}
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
        const block = roleDeleteBlockReason(record, users)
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
                  title="Xóa vai trò này?"
                  description="Chỉ xóa được vai trò tùy chỉnh khi không còn người dùng."
                  onConfirm={() => onDelete(record)}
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
          Quyền trên vai trò được áp cho mọi tài khoản cùng mã.
          {hasFilters && ` Đang hiện ${filtered.length}/${roles.length}.`}
        </div>
        {canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onAdd}
            className="page-pill-btn page-pill-btn-add btn-ripple"
          >
            Thêm vai trò
          </Button>
        )}
      </div>

      <div className="equipment-stats-strip" aria-label="Thống kê vai trò">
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
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={onEdit}
          onDelete={onDelete}
          onToggleStatus={onToggleStatus}
          onViewAccounts={onViewAccounts}
          busyRoleId={busyRoleId}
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
