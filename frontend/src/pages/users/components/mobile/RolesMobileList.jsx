import { Button, Empty, Tag } from 'antd'
import { SafetyOutlined } from '@ant-design/icons'
import { RowActions, StatusTag } from '../../../../components/ui'
import { TONE } from '../../../../theme'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { isEmployeeTabRole } from '../../../../utils/rolePermissions'
import {
  isSystemRole,
  permissionStats,
  roleMissingPermissions,
  roleUsage,
} from '../../userAdminUtils'

/**
 * Card list mobile — vai trò hệ thống.
 */
const RolesMobileList = ({
  items = [],
  users = [],
  rowActions,
  onViewAccounts,
  filteredEmpty = false,
}) => {
  if (!items.length) {
    return (
      <Empty
        description={filteredEmpty ? 'Không có vai trò khớp bộ lọc' : 'Chưa có vai trò'}
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const usage = roleUsage(users, record.code)
        const active = (record.status || 'active') !== 'inactive'
        const stats = permissionStats(record.permissions)
        const missing = roleMissingPermissions(record)
        return (
          <MaintenanceMobileCard
            key={record.id ?? record.code}
            borderColor={missing ? TONE.warning.color : TONE.info.color}
            actions={(
              <>
                <RowActions actions={rowActions(record)} />
                {usage.accounts > 0 && !isEmployeeTabRole(record.code) && (
                  <Button type="text" size="small" onClick={() => onViewAccounts?.(record.code)}>
                    Xem tài khoản
                  </Button>
                )}
              </>
            )}
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <SafetyOutlined />{' '}
                <Tag color={record.color || 'default'} style={{ margin: 0 }}>
                  {record.name || '—'}
                </Tag>
              </span>
              <StatusTag tone={active ? 'success' : 'neutral'}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </StatusTag>
            </div>
            <div className="mnt-m-card-subtitle">
              {record.code || '—'}
              {isSystemRole(record) ? ' · Hệ thống' : ' · Tùy chỉnh'}
              {record._synthetic ? ' · Chưa lưu' : ''}
            </div>
            <div className="mnt-m-card-meta">
              <span>
                {record.code === 'technician' && stats.granted === 0
                  ? 'Không vào web'
                  : missing
                    ? 'Chưa cấp quyền'
                    : `${stats.granted}/${stats.total} quyền`}
              </span>
              {isEmployeeTabRole(record.code) ? (
                <span>{usage.employees} hồ sơ nhân viên</span>
              ) : (
                <span>
                  {usage.accounts} tài khoản
                  {usage.employees > 0 ? ` · ${usage.employees} nhân viên` : ''}
                </span>
              )}
              {record.description ? <span>{record.description}</span> : null}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default RolesMobileList
