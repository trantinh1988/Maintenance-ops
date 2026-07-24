import { Empty, Tag } from 'antd'
import {
  EditOutlined,
  InfoCircleOutlined,
  LoginOutlined,
  LogoutOutlined,
  PlusCircleOutlined,
  DeleteOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const ACTION_TAG = {
  login: { color: 'purple', icon: <LoginOutlined /> },
  logout: { color: 'orange', icon: <LogoutOutlined /> },
  create: { color: 'green', icon: <PlusCircleOutlined /> },
  update: { color: 'blue', icon: <EditOutlined /> },
  delete: { color: 'red', icon: <DeleteOutlined /> },
}

const MODULE_TAG_COLOR = {
  auth: 'purple',
  projects: 'geekblue',
  maintenance: 'cyan',
  warranty: 'gold',
  repair: 'volcano',
  incident: 'red',
  equipment: 'blue',
  users: 'green',
  buildings: 'lime',
  assignments: 'magenta',
  hr: 'processing',
  materials: 'orange',
}

const BORDER = {
  delete: '#ff4d4f',
  login: '#722ed1',
  create: '#52c41a',
  update: '#1677ff',
  logout: '#fa8c16',
}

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
        const actionCfg = ACTION_TAG[record.action] || { color: 'default', icon: <InfoCircleOutlined /> }
        const message =
          record.description || record.object_name || record.action_display || record.action || '—'
        const snippet = String(message).length > 120 ? `${String(message).slice(0, 120)}…` : message

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={BORDER[record.action] || '#d9d9d9'}
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                {record.timestamp
                  ? dayjs(record.timestamp).format('DD/MM/YYYY HH:mm:ss')
                  : '—'}
              </span>
              <Tag color={actionCfg.color} icon={actionCfg.icon} style={{ margin: 0 }}>
                {record.action_display || record.action}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              <UserOutlined /> {record.user_display || 'Hệ thống'}
            </div>
            <div className="mnt-m-card-meta">
              <span>
                <Tag color={MODULE_TAG_COLOR[record.module] || 'default'} style={{ margin: 0 }}>
                  {record.module_display || record.module || '—'}
                </Tag>
              </span>
              <span style={{ color: '#555' }}>{snippet}</span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default LogMobileList
