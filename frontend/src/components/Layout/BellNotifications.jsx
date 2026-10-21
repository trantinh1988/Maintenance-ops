import { Badge, Dropdown } from 'antd'
import {
  AlertOutlined,
  BellOutlined,
  BuildOutlined,
  CalendarOutlined,
  FileDoneOutlined,
  InboxOutlined,
  ProjectOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import useBellNotifications from '../../hooks/useBellNotifications'
import { formatBellMessage, getBellEventMeta, groupBellEvents } from '../../utils/bellMessages'

const GROUP_ORDER = [
  { key: 'work', icon: FileDoneOutlined, title: 'Cập nhật công việc', color: '#13c2c2' },
  { key: 'incident', icon: AlertOutlined, title: 'Sự cố mới', color: '#ff4d4f' },
  { key: 'repair', icon: ToolOutlined, title: 'Sửa chữa mới', color: '#1890ff' },
  { key: 'project', icon: ProjectOutlined, title: 'Dự án mới', color: '#1677ff' },
  { key: 'construction', icon: BuildOutlined, title: 'Hạng mục nhỏ mới', color: '#722ed1' },
  { key: 'maintenance', icon: CalendarOutlined, title: 'Bảo trì', color: '#52c41a' },
]

function buildEventItems(events, navigate) {
  const grouped = groupBellEvents(events)
  const items = []
  let firstSection = true

  for (const group of GROUP_ORDER) {
    const rows = grouped[group.key] || []
    if (rows.length === 0) continue
    if (!firstSection) items.push({ type: 'divider' })
    firstSection = false

    const Icon = group.icon
    items.push({
      key: `${group.key}-header`,
      label: (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 600, color: group.color }}>
            <Icon style={{ marginRight: 8 }} />
            {group.title}
          </span>
          <Badge count={rows.length} style={{ backgroundColor: group.color }} />
        </div>
      ),
      disabled: true,
    })

    const show = rows.slice(-5).reverse()
    for (const ev of show) {
      const meta = getBellEventMeta(ev.event_type)
      const text = formatBellMessage(ev)
      items.push({
        key: `bell-${ev.id}`,
        label: (
          <div style={{ padding: '4px 0' }}>
            <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'normal', lineHeight: 1.4 }}>
              {text || ev.entity_label || meta.title}
            </div>
            <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
              {text
                ? (ev.created_at ? dayjs(ev.created_at).format('DD/MM/YY HH:mm') : '')
                : (
                  <>
                    {ev.actor_name || '—'}
                    {ev.created_at ? ` • ${dayjs(ev.created_at).format('DD/MM/YY HH:mm')}` : ''}
                  </>
                )}
            </div>
          </div>
        ),
        onClick: () => navigate(meta.path(ev)),
      })
    }
  }
  return items
}

function buildMaterialsItems(count, rows, navigate) {
  if (count <= 0) return []
  const items = [
    {
      key: 'materials-overdue-header',
      label: (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 600, color: '#ff4d4f' }}>
            <InboxOutlined style={{ marginRight: 8 }} />
            Vật tư quá hạn trả
          </span>
          <Badge count={count} style={{ backgroundColor: '#ff4d4f' }} />
        </div>
      ),
      disabled: true,
    },
    ...rows.map((item, index) => ({
      key: `materials-overdue-${item.id || index}`,
      label: (
        <div style={{ padding: '4px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>
            {item.asset_name || item.asset_code || 'Thiết bị'}
            {item.asset_code ? ` · ${item.asset_code}` : ''}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>
            {item.borrower_name || '—'}
            {item.expected_return_at
              ? ` • Hạn ${dayjs(item.expected_return_at).format('DD/MM/YY HH:mm')}`
              : ''}
          </div>
        </div>
      ),
      onClick: () => navigate('/materials?tab=overdue'),
    })),
  ]
  if (count > 5) {
    items.push({
      key: 'view-all-materials-overdue',
      label: (
        <div style={{ textAlign: 'center', color: '#1890ff', cursor: 'pointer' }}>
          Xem tất cả ({count})
        </div>
      ),
      onClick: () => navigate('/materials?tab=overdue'),
    })
  }
  return items
}

export default function BellNotifications({ user, isMobile }) {
  const navigate = useNavigate()
  const {
    events,
    materialsOverdueCount,
    materialsOverdueItems,
    isWarehouse,
    markSeen,
    badgeCount,
  } = useBellNotifications(user)

  const eventItems = buildEventItems(events, navigate)
  const materialsItems = isWarehouse
    ? buildMaterialsItems(materialsOverdueCount, materialsOverdueItems, navigate)
    : []

  const bodyItems = []
  if (materialsItems.length > 0) {
    bodyItems.push(...materialsItems)
  }
  if (eventItems.length > 0) {
    if (bodyItems.length > 0) bodyItems.push({ type: 'divider' })
    bodyItems.push(...eventItems)
  }
  if (bodyItems.length === 0) {
    bodyItems.push({
      key: 'no-notifications',
      label: (
        <div style={{ textAlign: 'center', color: '#999', padding: '20px 0' }}>
          Không có thông báo
        </div>
      ),
      disabled: true,
    })
  }

  const menuItems = [
    {
      key: 'header',
      label: (
        <div style={{ fontWeight: 'bold', padding: '8px 0' }}>
          Thông báo ({badgeCount})
        </div>
      ),
      disabled: true,
    },
    { type: 'divider' },
    ...bodyItems,
  ]

  const hasUnread = badgeCount > 0

  return (
    <Dropdown
      menu={{
        items: menuItems,
        style: { maxHeight: '400px', overflowY: 'auto', width: isMobile ? '280px' : '320px' },
      }}
      placement="bottomRight"
      trigger={['click']}
      onOpenChange={(open) => {
        if (open) markSeen()
      }}
    >
      <Badge count={badgeCount} showZero={false} style={{ cursor: 'pointer' }}>
        <div
          className={`app-header-bell${hasUnread ? ' has-unread' : ''}`}
          aria-label={hasUnread ? `Thông báo (${badgeCount})` : 'Thông báo'}
        >
          <BellOutlined style={{ fontSize: isMobile ? 18 : 20 }} />
        </div>
      </Badge>
    </Dropdown>
  )
}
