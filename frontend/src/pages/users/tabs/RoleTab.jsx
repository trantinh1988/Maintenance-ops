import { useEffect, useMemo, useState } from 'react'
import {
  Badge, Button, Drawer, Empty, Input, Popconfirm, Select, Space, Switch, Tag, Tooltip,
} from 'antd'
import {
  PlusOutlined, EditOutlined, DeleteOutlined, SearchOutlined, WarningOutlined,
  StopOutlined, CheckCircleOutlined, TeamOutlined, IdcardOutlined, KeyOutlined, RightOutlined,
} from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import { StatCards, StatusTag } from '../../../components/ui'
import { TONE } from '../../../theme'
import { isEmployeeTabRole } from '../../../utils/rolePermissions'
import { SCOPED_ROLES } from '../../../utils/permissions'
import { PERMISSION_MATRIX_TREE } from '../../../utils/moduleConfig'
import { PERM_LABELS, resolveIcon } from '../modals/RoleFormModal'
import {
  filterRoles,
  isSystemRole,
  permissionStats,
  roleDeleteBlockReason,
  roleMissingPermissions,
  roleUsage,
} from '../userAdminUtils'
import '../usersPage.css'

const ACTION_ORDER = ['view', 'view_all', 'create', 'edit', 'edit_pay', 'delete']

function flattenModules(nodes = []) {
  return nodes.flatMap((node) => (node.type === 'group' ? flattenModules(node.children) : [node]))
}

/** Nhóm menu cấp 1 → danh sách module, để tóm tắt quyền theo đúng cây menu. */
const PERMISSION_GROUPS = PERMISSION_MATRIX_TREE.map((node) => (
  node.type === 'group'
    ? { key: node.key, label: node.label, iconName: node.iconName, modules: flattenModules(node.children) }
    : { key: node.key, label: node.label, iconName: node.iconName, modules: [node] }
))

function PermMeter({ role, compact = false }) {
  const stats = permissionStats(role?.permissions)
  if (role?.code === 'technician' && stats.granted === 0) {
    return <span className="users-muted">Không vào web</span>
  }
  const missing = stats.granted === 0
  const pct = stats.total ? Math.round((stats.granted / stats.total) * 100) : 0
  return (
    <div className={`users-perm${missing ? ' is-empty' : ''}${compact ? ' is-compact' : ''}`}>
      <div className="users-perm__bar" aria-hidden>
        <span style={{ width: missing ? undefined : `${pct}%` }} />
      </div>
      <span className="users-perm__label">
        {missing ? 'Chưa cấp quyền' : `${stats.granted}/${stats.total}`}
      </span>
    </div>
  )
}

function usageText(role, users) {
  const usage = roleUsage(users, role.code)
  if (isEmployeeTabRole(role.code)) return `${usage.employees} hồ sơ NV`
  return `${usage.accounts} tài khoản`
}

/** Một dòng trong danh sách vai trò (cột trái). */
function RoleListItem({ role, users, selected, onSelect }) {
  const active = (role.status || 'active') !== 'inactive'
  return (
    <button
      type="button"
      className={`role-list-item${selected ? ' is-selected' : ''}${active ? '' : ' is-inactive'}`}
      onClick={() => onSelect(role)}
      aria-pressed={selected}
    >
      <Badge className="role-list-item__dot" color={role.color && role.color !== 'default' ? role.color : TONE.neutral.color} />
      <span className="role-list-item__body">
        <span className="role-list-item__title">
          {role.name}
          {roleMissingPermissions(role) && <WarningOutlined className="users-warn-icon" />}
        </span>
        <span className="role-list-item__meta">
          {role.code} · {isSystemRole(role) ? 'Hệ thống' : 'Tùy chỉnh'}
          {!active && ' · Ngừng'}
          {role._synthetic && ' · Chưa lưu'}
        </span>
        <PermMeter role={role} compact />
      </span>
      <span className="role-list-item__usage">{usageText(role, users)}</span>
    </button>
  )
}

/** Bản đồ quyền theo nhóm menu: xem nhanh vai trò được làm gì mà không mở form. */
function PermissionOverview({ role }) {
  const [grantedOnly, setGrantedOnly] = useState(true)
  const perms = role?.permissions || {}
  const groups = PERMISSION_GROUPS.map((group) => {
    const modules = group.modules.map((mod) => {
      const actions = mod.permissions || []
      const granted = actions.filter((action) => perms?.[mod.key]?.[action])
      return { ...mod, actions, granted }
    })
    const total = modules.reduce((sum, mod) => sum + mod.actions.length, 0)
    const granted = modules.reduce((sum, mod) => sum + mod.granted.length, 0)
    return { ...group, modules, total, granted }
  })
  const shown = grantedOnly ? groups.filter((group) => group.granted > 0) : groups

  return (
    <section className="role-perm">
      <div className="role-perm__head">
        <span className="role-section-title">Quyền theo menu</span>
        <Space size={6}>
          <Switch size="small" checked={grantedOnly} onChange={setGrantedOnly} />
          <span className="users-muted">Chỉ nhóm có quyền</span>
        </Space>
      </div>
      {shown.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Vai trò chưa được cấp quyền nào" />
      ) : (
        <div className="role-perm__grid">
          {shown.map((group) => (
            <div key={group.key} className="role-perm-group">
              <div className="role-perm-group__head">
                <span className="role-perm-group__title">
                  {resolveIcon(group.iconName)}
                  {group.label}
                </span>
                <span className={`role-perm-group__count${group.granted === group.total ? ' is-full' : ''}`}>
                  {group.granted}/{group.total}
                </span>
              </div>
              {group.modules
                .filter((mod) => !grantedOnly || mod.granted.length > 0)
                .map((mod) => (
                  <div key={mod.key} className="role-perm-row">
                    <span className="role-perm-row__label">{mod.label}</span>
                    <span className="role-perm-row__actions">
                      {ACTION_ORDER.filter((action) => mod.actions.includes(action)).map((action) => (
                        <span
                          key={action}
                          className={`role-perm-pill${mod.granted.includes(action) ? ' is-on' : ''}`}
                        >
                          {PERM_LABELS[action] || action}
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** Nút thao tác của vai trò đang chọn — dùng chung danh sách `roleActions` với logic cũ. */
function RoleActionBar({ actions }) {
  return (
    <Space wrap size={8}>
      {actions.filter((action) => !action.hidden).map((action) => {
        const button = (
          <Button
            key={action.key}
            type={action.key === 'edit' ? 'primary' : 'default'}
            danger={action.danger}
            icon={action.icon}
            disabled={action.disabled}
            onClick={action.confirm ? undefined : action.onClick}
          >
            {action.key === 'edit' ? 'Sửa quyền' : action.shortLabel || action.label}
          </Button>
        )
        if (action.disabled) {
          return <Tooltip key={action.key} title={action.label}>{button}</Tooltip>
        }
        if (!action.confirm) return button
        return (
          <Popconfirm
            key={action.key}
            title={action.confirm}
            description={action.description}
            okText={action.okText || action.shortLabel || action.label}
            cancelText="Hủy"
            okButtonProps={{ danger: action.danger }}
            onConfirm={action.onClick}
          >
            {button}
          </Popconfirm>
        )
      })}
    </Space>
  )
}

function RoleDetail({ role, users, actions, onViewAccounts }) {
  if (!role) {
    return (
      <div className="role-detail role-detail--empty">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chọn một vai trò để xem chi tiết" />
      </div>
    )
  }
  const usage = roleUsage(users, role.code)
  const stats = permissionStats(role.permissions)
  const active = (role.status || 'active') !== 'inactive'
  const employeeRole = isEmployeeTabRole(role.code)
  const missing = roleMissingPermissions(role)

  return (
    <div className="role-detail">
      <header className="role-detail__head">
        <div className="role-detail__title">
          <Badge className="role-list-item__dot" color={role.color && role.color !== 'default' ? role.color : TONE.neutral.color} />
          <h3>{role.name}</h3>
          <StatusTag tone={active ? 'success' : 'neutral'}>{active ? 'Hoạt động' : 'Ngừng'}</StatusTag>
          <Tag bordered={false}>{isSystemRole(role) ? 'Hệ thống' : 'Tùy chỉnh'}</Tag>
          {role._synthetic && (
            <Tooltip title="Chưa ghi vào hệ thống. Bấm Sửa quyền rồi Lưu để tạo vai trò này.">
              <Tag bordered={false} color="gold">Chưa lưu</Tag>
            </Tooltip>
          )}
        </div>
        <div className="users-muted">
          Mã <code>{role.code}</code>
          {role.description ? ` · ${role.description}` : ''}
        </div>
        <RoleActionBar actions={actions} />
      </header>

      <div className="role-detail__scope">
        <span className="role-section-title">Phạm vi dữ liệu</span>
        {SCOPED_ROLES.includes(role.code) ? (
          <span>
            <StatusTag tone="warning">Chỉ việc của mình</StatusTag>
            <span className="users-muted">
              Chỉ thấy việc mình phụ trách hoặc được phân công trong các mục được cấp quyền.
            </span>
          </span>
        ) : (
          <>
            <span>
              <StatusTag tone="info">Toàn bộ</StatusTag>
              <span className="users-muted">Thấy toàn bộ dữ liệu của mọi mục được cấp quyền Xem.</span>
            </span>
            {role.permissions?.tasks?.view && (
              <span>
                {role.permissions?.tasks?.view_all
                  ? <StatusTag tone="info">Bảng công việc: mọi người</StatusTag>
                  : <StatusTag tone="warning">Bảng công việc: chỉ của mình</StatusTag>}
                <span className="users-muted">Đổi bằng ô «Xem tất cả» của Bảng công việc.</span>
              </span>
            )}
          </>
        )}
        {role.code !== 'admin' && (
          <span className="users-muted">
            Riêng sửa tài khoản đăng nhập, sửa quyền vai trò và khôi phục dữ liệu chỉ Quản trị viên làm được.
          </span>
        )}
      </div>

      {missing && (
        <div className="role-detail__alert">
          <WarningOutlined /> Vai trò chưa có quyền nào: tài khoản thuộc vai trò này không mở được menu.
        </div>
      )}

      <div className="role-detail__stats">
        <button
          type="button"
          className="role-stat"
          disabled={employeeRole || usage.accounts === 0}
          onClick={() => onViewAccounts?.(role.code)}
        >
          <TeamOutlined />
          <span className="role-stat__value">{usage.accounts}</span>
          <span className="role-stat__label">
            Tài khoản
            {!employeeRole && usage.accounts > 0 && <RightOutlined />}
          </span>
        </button>
        <div className="role-stat">
          <IdcardOutlined />
          <span className="role-stat__value">{usage.employees}</span>
          <span className="role-stat__label">Hồ sơ nhân viên</span>
        </div>
        <div className="role-stat">
          <KeyOutlined />
          <span className="role-stat__value">
            {stats.granted}
            <small>/{stats.total}</small>
          </span>
          <span className="role-stat__label">Quyền đã cấp</span>
        </div>
      </div>

      {role.code === 'technician' && stats.granted === 0 ? (
        <div className="users-muted role-detail__note">
          Kỹ thuật viên không vào Web UI khi chưa được cấp quyền; công việc nhận qua Telegram và Bảng công việc.
        </div>
      ) : (
        <PermissionOverview role={role} />
      )}
    </div>
  )
}

/**
 * Tab "Vai trò" — danh sách vai trò bên trái, chi tiết + bản đồ quyền bên phải.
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
  const [selectedCode, setSelectedCode] = useState(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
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

  // Desktop luôn có một vai trò được chọn: giữ lựa chọn nếu còn trong danh sách lọc, không thì lấy dòng đầu
  const selected = filtered.find((role) => role.code === selectedCode)
    || (isMobile ? null : filtered[0])
    || null
  useEffect(() => {
    if (isMobile && selectedCode && !filtered.some((role) => role.code === selectedCode)) {
      setDrawerOpen(false)
    }
  }, [filtered, isMobile, selectedCode])

  const selectRole = (role) => {
    setSelectedCode(role.code)
    if (isMobile) setDrawerOpen(true)
  }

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
        shortLabel: active ? 'Ngừng' : 'Mở lại',
        icon: active ? <StopOutlined /> : <CheckCircleOutlined />,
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
        shortLabel: 'Xóa',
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

  const detail = (
    <RoleDetail
      role={selected}
      users={users}
      actions={selected ? roleActions(selected) : []}
      onViewAccounts={onViewAccounts}
    />
  )

  return (
    <div className="users-admin-layout">
      <StatCards items={stats} activeKey={activeStat} onItemClick={applyChip} />

      <div className="role-split">
        <aside className="role-split__list">
          <div className="role-list-toolbar">
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="Tìm mã, tên, mô tả"
              value={filters.query}
              onChange={(event) => onFiltersChange({ ...filters, query: event.target.value })}
            />
            <Select
              allowClear
              placeholder="Trạng thái"
              className="role-list-toolbar__status"
              value={filters.status || undefined}
              onChange={(value) => onFiltersChange({ ...filters, status: value || '' })}
              options={[
                { value: 'active', label: 'Hoạt động' },
                { value: 'inactive', label: 'Ngừng' },
              ]}
            />
          </div>
          {canCreate && (
            <Button block type="dashed" icon={<PlusOutlined />} onClick={onAdd}>
              Thêm vai trò
            </Button>
          )}
          <div className="role-list" role="list">
            {filtered.length === 0 ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={hasFilters ? 'Không có vai trò khớp bộ lọc' : 'Chưa có vai trò'}
              />
            ) : filtered.map((role) => (
              <RoleListItem
                key={role.id ?? role.code}
                role={role}
                users={users}
                selected={selected?.code === role.code}
                onSelect={selectRole}
              />
            ))}
          </div>
          <div className="users-muted role-list-foot">
            {hasFilters ? `Đang hiện ${filtered.length}/${roles.length} vai trò` : `${roles.length} vai trò`}
            {' · Quyền trên vai trò áp cho mọi tài khoản cùng mã.'}
          </div>
        </aside>

        {!isMobile && <main className="role-split__detail">{detail}</main>}
      </div>

      {isMobile && (
        <Drawer
          open={drawerOpen && !!selected}
          onClose={() => setDrawerOpen(false)}
          placement="bottom"
          height="88%"
          title="Chi tiết vai trò"
          className="role-detail-drawer"
        >
          {detail}
        </Drawer>
      )}
    </div>
  )
}

export default RoleTab
