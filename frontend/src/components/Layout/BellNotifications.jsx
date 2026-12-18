import { useState } from 'react'
import { Badge, Button, Popover, Spin } from 'antd'
import {
  AlertOutlined,
  BellOutlined,
  BuildOutlined,
  CalendarOutlined,
  FileDoneOutlined,
  InboxOutlined,
  NotificationOutlined,
  ProjectOutlined,
  RightOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import useBellNotifications from '../../hooks/useBellNotifications'
import { countUnreadBellJobs, describeBellGroup, formatBellTime, groupBellItems } from '../../utils/bellMessages'
import { CHART_SERIES, TONE } from '../../theme'
import PushSettingsModal from './PushSettingsModal'
import { hasPermission } from '../../utils/permissions'
import './bellNotifications.css'

const KIND_ICONS = {
  incident: AlertOutlined,
  repair: ToolOutlined,
  maintenance: CalendarOutlined,
  construction: BuildOutlined,
  project: ProjectOutlined,
  work: FileDoneOutlined,
}

const MATERIALS_PATH = '/materials?tab=loans&loan=overdue'

function KindIcon({ kind }) {
  const Icon = KIND_ICONS[kind] || BellOutlined
  return (
    <span
      className="bell-item-icon"
      style={{ color: CHART_SERIES[kind] || TONE.neutral.color, background: TONE.neutral.bg }}
    >
      <Icon />
    </span>
  )
}

function EventRow({ item, unread, onOpen }) {
  const view = describeBellGroup(item)
  const meta = [view.actor, formatBellTime(item.latest.created_at)].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      className={`bell-item${unread ? ' is-unread' : ''}${view.highlight ? ' is-mine' : ''}`}
      onClick={() => onOpen(view.path)}
    >
      <KindIcon kind={view.iconKind} />
      <span className="bell-item-main">
        <span className="bell-item-title">{view.title}</span>
        {view.body && <span className="bell-item-body">{view.body}</span>}
        {view.steps.length > 1 && <span className="bell-item-steps">{view.steps.join(' → ')}</span>}
        {meta && <span className="bell-item-meta">{meta}</span>}
      </span>
      {unread && <span className="bell-item-dot" aria-label="Chưa đọc" />}
    </button>
  )
}

function MaterialsBlock({ count, rows, onOpen }) {
  if (count <= 0) return null
  return (
    <div className="bell-materials">
      <button type="button" className="bell-materials-head" onClick={() => onOpen(MATERIALS_PATH)}>
        <InboxOutlined />
        <span>{count} công cụ - dụng cụ quá hạn trả</span>
        <RightOutlined className="bell-materials-arrow" />
      </button>
      {rows.map((item, index) => (
        <div key={item.id || index} className="bell-materials-row">
          <span className="bell-materials-name">
            {item.asset_name || item.asset_code || 'Thiết bị'}
            {item.asset_code && item.asset_name ? ` · ${item.asset_code}` : ''}
          </span>
          <span className="bell-item-meta">
            {item.borrower_name || '—'}
            {item.expected_return_at
              ? ` · hạn ${dayjs(item.expected_return_at).format('DD/MM HH:mm')}`
              : ''}
          </span>
        </div>
      ))}
    </div>
  )
}

function MaterialsPanel({ bell, onOpen }) {
  const { materialsLoaded, materialsOverdueCount, materialsOverdueItems } = bell
  return (
    <div className="bell-panel">
      <div className="bell-panel-head">
        <span className="bell-panel-title">Thông báo</span>
      </div>
      <div className="bell-panel-body">
        {!materialsLoaded ? (
          <div className="bell-panel-empty"><Spin size="small" /></div>
        ) : materialsOverdueCount > 0 ? (
          <MaterialsBlock count={materialsOverdueCount} rows={materialsOverdueItems} onOpen={onOpen} />
        ) : (
          <div className="bell-panel-empty">
            <InboxOutlined className="bell-panel-empty-icon" />
            <div>Không có công cụ - dụng cụ quá hạn trả</div>
          </div>
        )}
      </div>
      <div className="bell-panel-foot">Công cụ - Dụng cụ quá hạn trả · cập nhật mỗi phút</div>
    </div>
  )
}

function BellPanel({ bell, openSeenId, onOpen, onPushSettings }) {
  if (bell.isWarehouse) return <MaterialsPanel bell={bell} onOpen={onOpen} />
  const { events, loaded } = bell
  const groups = groupBellItems(events)
  const unreadInPanel = countUnreadBellJobs(events, openSeenId)

  return (
    <div className="bell-panel">
      <div className="bell-panel-head">
        <span className="bell-panel-title">Thông báo</span>
        {unreadInPanel > 0 && <span className="bell-panel-sub">{unreadInPanel} mới</span>}
      </div>
      <div className="bell-panel-body">
        {!loaded && events.length === 0 ? (
          <div className="bell-panel-empty"><Spin size="small" /></div>
        ) : groups.length === 0 ? (
          <div className="bell-panel-empty">
            <BellOutlined className="bell-panel-empty-icon" />
            <div>Chưa có thông báo nào trong 7 ngày gần đây</div>
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.key} className="bell-group">
              <div className="bell-group-label">{group.label}</div>
              {group.items.map((item) => (
                <EventRow
                  key={item.key}
                  item={item}
                  unread={item.latestId > openSeenId}
                  onOpen={onOpen}
                />
              ))}
            </section>
          ))
        )}
      </div>
      <div className="bell-panel-foot">
        <span>Sự cố, sửa chữa, bảo trì, hạng mục nhỏ, dự án · 7 ngày gần nhất</span>
        {onPushSettings && (
          <Button type="link" size="small" icon={<NotificationOutlined />} onClick={onPushSettings} className="bell-push-link">
            Nhận trên điện thoại / máy tính
          </Button>
        )}
      </div>
    </div>
  )
}

export default function BellNotifications({ user, isMobile }) {
  const navigate = useNavigate()
  const bell = useBellNotifications(user)
  const [open, setOpen] = useState(false)
  // Mốc đã xem lúc mở bảng: dòng mới vẫn được đánh dấu trong lần mở này dù badge đã về 0.
  const [openSeenId, setOpenSeenId] = useState(0)
  const [pushOpen, setPushOpen] = useState(false)
  // Ô «Thông báo đẩy» trên ma trận Vai trò
  const canPush = hasPermission(user, 'web_push', 'view')

  const handleOpenChange = (next) => {
    if (next) {
      setOpenSeenId(bell.seenId)
      bell.markAllSeen()
    }
    setOpen(next)
  }

  const goTo = (path) => {
    setOpen(false)
    navigate(path)
  }

  const { badgeCount } = bell
  const hasUnread = badgeCount > 0

  return (
    <>
    <Popover
      open={open}
      onOpenChange={handleOpenChange}
      trigger="click"
      placement="bottomRight"
      arrow={false}
      overlayClassName={`bell-popover${isMobile ? ' is-mobile' : ''}`}
      content={(
        <BellPanel
          bell={bell}
          openSeenId={open ? openSeenId : bell.seenId}
          onOpen={goTo}
          onPushSettings={canPush ? () => { setOpen(false); setPushOpen(true) } : null}
        />
      )}
    >
      <Button
        type="text"
        className={`app-header-bell${hasUnread ? ' has-unread' : ''}`}
        aria-label={hasUnread ? `Thông báo (${badgeCount} mới)` : 'Thông báo'}
      >
        <Badge count={badgeCount} size="small" offset={[2, -2]}>
          <BellOutlined style={{ fontSize: isMobile ? 18 : 20 }} />
        </Badge>
      </Button>
    </Popover>
    {pushOpen && <PushSettingsModal open={pushOpen} onClose={() => setPushOpen(false)} />}
    </>
  )
}
