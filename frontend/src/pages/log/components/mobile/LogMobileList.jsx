import { Empty, Tag } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../../components/ui'
import { TONE } from '../../../../theme'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { actionTone } from '../../logConstants'

/**
 * Card list mobile — nhật ký hoạt động.
 */
const LogMobileList = ({ items = [], loading = false }) => {
  if (!loading && !items.length) {
    return <Empty description="Không có sự kiện nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const tone = actionTone(record.action)
        return (
          <MaintenanceMobileCard key={record.id} borderColor={TONE[tone].color}>
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">{record.object_name || record.module_display || '—'}</span>
              <StatusTag tone={tone} style={{ margin: 0 }}>
                {record.action_display || record.action}
              </StatusTag>
            </div>
            <div className="mnt-m-card-subtitle">
              <UserOutlined /> {record.user_display || 'Hệ thống'}
              {' · '}
              {record.timestamp ? dayjs(record.timestamp).format('DD/MM/YYYY HH:mm') : '—'}
            </div>
            <div className="mnt-m-card-meta">
              <span>
                <Tag bordered={false} style={{ margin: 0 }}>
                  {record.module_display || record.module || '—'}
                </Tag>
              </span>
              {record.description && <span className="log-desc">{record.description}</span>}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default LogMobileList
