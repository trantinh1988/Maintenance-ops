import { Avatar, Empty, Space, Tag } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import { RowActions, StatusTag } from '../../../../components/ui'
import { TONE } from '../../../../theme'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { formatLastLogin, roleMissingPermissions } from '../../userAdminUtils'

/**
 * Card list mobile — tài khoản đăng nhập. Thao tác dùng chung `rowActions` với bảng desktop.
 */
const AdminUsersMobileList = ({
  items = [],
  loading = false,
  roles = [],
  rowActions,
  currentUserId,
  filteredEmpty = false,
}) => {
  const getRole = (code) => roles.find((role) => role.code === code)

  if (!loading && !items.length) {
    return (
      <Empty
        description={filteredEmpty ? 'Không có tài khoản khớp bộ lọc' : 'Chưa có tài khoản'}
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const active = record.status === 'active'
        const self = currentUserId != null && String(record.id) === String(currentUserId)
        const role = getRole(record.role)
        const missing = roleMissingPermissions(role)
        const lastLogin = formatLastLogin(record.last_login)
        const profile = record.staff_profile_detail
        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={active ? TONE.success.color : TONE.neutral.color}
            actions={<RowActions actions={rowActions(record)} max={3} />}
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <Space size={8}>
                  <Avatar size="small" icon={<UserOutlined />} />
                  {record.full_name || record.username || '—'}
                </Space>
              </span>
              <StatusTag tone={active ? 'success' : 'neutral'}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </StatusTag>
            </div>
            {record.username && (
              <div className="mnt-m-card-subtitle">
                @{record.username}
                {self ? ' · Bạn' : ''}
              </div>
            )}
            <div className="mnt-m-card-meta">
              <span>
                <Tag color={role?.color || 'default'} style={{ margin: 0 }}>
                  {role?.name || record.role}
                </Tag>
                {missing ? ' · Chưa có quyền' : ''}
              </span>
              <span>
                {profile
                  ? `Hồ sơ: ${profile.full_name}${profile.employee_code ? ` · ${profile.employee_code}` : ''}`
                  : <StatusTag tone="warning">Chưa liên kết hồ sơ</StatusTag>}
              </span>
              <span>{lastLogin || 'Chưa đăng nhập'}</span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default AdminUsersMobileList
