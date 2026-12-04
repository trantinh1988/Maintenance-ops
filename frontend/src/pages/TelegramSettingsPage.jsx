import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Menu, Modal, Tabs, message } from 'antd'
import {
  ClockCircleOutlined,
  DashboardOutlined,
  EyeOutlined,
  MessageOutlined,
  ProfileOutlined,
  RobotOutlined,
  SendOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
import useIsMobile from '../hooks/useIsMobile'
import { PageToolbar, ReloadButton, StatCards, StatusTag } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import ConnectionTab from './telegram/ConnectionTab'
import DeliveryTab from './telegram/DeliveryTab'
import HealthTab from './telegram/HealthTab'
import LogTab from './telegram/LogTab'
import RecipientsTab from './telegram/RecipientsTab'
import ZaloTab from './telegram/ZaloTab'
import { errorText } from './telegram/shared'
import './telegram/telegram.css'

const MODE_LABEL = { webhook: 'Webhook', poller: 'Long polling', tick: 'Dự phòng mỗi phút' }

/**
 * Mục của trang, chia 3 nhóm. Khóa giữ nguyên `?tab=` cũ (health, delivery, recipients, connection, logs, zalo)
 * để link / thẻ đã có vẫn mở đúng chỗ.
 */
const GROUPS = [
  {
    key: 'watch',
    label: 'Theo dõi',
    items: [
      { key: 'health', label: 'Tổng quan', icon: <DashboardOutlined /> },
      { key: 'logs', label: 'Nhật ký gửi', icon: <ProfileOutlined /> },
    ],
  },
  {
    key: 'setup',
    label: 'Cài đặt gửi tin',
    items: [
      { key: 'delivery', label: 'Gửi việc', icon: <SendOutlined /> },
      { key: 'recipients', label: 'Người nhận', icon: <EyeOutlined /> },
    ],
  },
  {
    key: 'channels',
    label: 'Kênh nhắn tin',
    items: [
      { key: 'connection', label: 'Telegram', icon: <RobotOutlined /> },
      { key: 'zalo', label: 'Zalo', icon: <MessageOutlined />, badge: 'Thử nghiệm' },
    ],
  },
]
const TABS = GROUPS.flatMap((group) => group.items.map((item) => item.key))

/**
 * Hệ thống → Bot nhắn tin (route /system/telegram, module system_telegram).
 * Mỗi mục có form và nút Lưu riêng, chỉ gửi trường của mục đó (PUT từng phần).
 * Xem = đọc cấu hình, tình trạng, nhật ký; Sửa = lưu, kiểm tra bot, webhook, gửi ngay (khớp backend system_telegram).
 */
const TelegramSettingsPage = () => {
  const { canEdit } = useModulePermission('system_telegram')
  const isMobile = useIsMobile()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'health'
  const [settings, setSettings] = useState(null)
  const [health, setHealth] = useState(null)
  const [zalo, setZalo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [dirtyTabs, setDirtyTabs] = useState({})
  const [logFilters, setLogFilters] = useState({})
  const [logReload, setLogReload] = useState(0)
  // Mục đã mở giữ nguyên (ẩn đi) như Tabs cũ: chuyển mục không mất thay đổi chưa lưu.
  const [visited, setVisited] = useState(() => new Set([tab]))

  useEffect(() => {
    setVisited((current) => (current.has(tab) ? current : new Set([...current, tab])))
  }, [tab])

  const loadSettings = useCallback(async () => {
    try {
      const response = await api.get('/system/telegram/')
      setSettings(getResponseObject(response))
    } catch {
      message.error('Không tải được cài đặt bot nhắn tin')
    }
  }, [])

  const loadHealth = useCallback(async () => {
    try {
      const response = await api.get('/system/telegram/health/')
      setHealth(getResponseObject(response))
    } catch {
      setHealth(null)
    }
  }, [])

  /** Tình trạng Zalo cho thẻ đầu trang + Tổng quan (chỉ đọc; mục Zalo tự tải bản đầy đủ). */
  const loadZalo = useCallback(async () => {
    try {
      const response = await api.get('/system/zalo/')
      setZalo(getResponseObject(response))
    } catch {
      setZalo(null)
    }
  }, [])

  const reload = useCallback(async () => {
    setLoading(true)
    await Promise.all([loadSettings(), loadHealth(), loadZalo()])
    setLoading(false)
    setLogReload((value) => value + 1)
  }, [loadSettings, loadHealth, loadZalo])

  useEffect(() => {
    reload()
  }, [reload])

  const openTab = (key) => {
    const next = new URLSearchParams(params)
    if (key === 'health') next.delete('tab')
    else next.set('tab', key)
    if (key !== 'logs') next.delete('log')
    setParams(next, { replace: true })
  }

  /** Mục Nhật ký gửi, tab Telegram (mặc định) — bộ lọc từ thẻ / Tổng quan chỉ áp cho nhật ký Telegram. */
  const openLogs = (filters) => {
    setLogFilters(filters || {})
    const next = new URLSearchParams(params)
    next.set('tab', 'logs')
    next.delete('log')
    setParams(next, { replace: true })
  }

  const logChannel = params.get('log') === 'zalo' ? 'zalo' : 'telegram'
  const changeLogChannel = (key) => {
    const next = new URLSearchParams(params)
    if (key === 'zalo') next.set('log', 'zalo')
    else next.delete('log')
    setParams(next, { replace: true })
  }

  /** PUT từng phần → cài đặt mới. Lỗi ném lên để mục báo. */
  const saveSettings = async (patch) => {
    const response = await api.put('/system/telegram/', patch)
    const next = getResponseObject(response)
    setSettings(next)
    loadHealth()
    if ('channel_zalo' in patch) loadZalo()
    return next
  }

  const markDirty = (key) => (value) => setDirtyTabs((current) => (current[key] === value ? current : { ...current, [key]: value }))

  const sendNow = () => {
    if (dirtyTabs.delivery) {
      message.warning('Mục Gửi việc có thay đổi chưa lưu. Lưu trước khi gửi.')
      return
    }
    const target = settings?.send_target === 'tomorrow' ? 'ngày mai' : 'hôm nay'
    Modal.confirm({
      title: `Gửi việc ${target} ngay bây giờ?`,
      content: 'Mỗi người có việc nhận một tin ở kênh của mình, kể cả người đã nhận tin theo giờ hôm nay.',
      okText: 'Gửi ngay',
      cancelText: 'Hủy',
      onOk: async () => {
        setSending(true)
        try {
          const response = await api.post('/system/telegram/send-now/')
          const data = getResponseObject(response) || {}
          if (data.reason === 'inactive') message.warning('Bot đang tắt hoặc chưa có token')
          else message.success(`Đã gửi ${data.sent || 0} tin cho ngày ${data.work_date || ''}`)
          reload()
        } catch (error) {
          message.error(errorText(error, 'Không gửi được'))
        } finally {
          setSending(false)
        }
      },
    })
  }

  const today = health?.today || {}
  const receiveMode = health?.receive?.mode
  const staff = health?.staff
  const telegramOn = settings?.channel_telegram !== false

  const telegramCard = () => {
    if (!settings?.bot_token_set) return { tone: 'neutral', value: 'Chưa kết nối', hint: 'Chưa có token' }
    if (!settings.bot_ok) return { tone: 'warning', value: 'Chưa kiểm tra', hint: 'Bấm Kiểm tra bot' }
    if (!telegramOn) return { tone: 'neutral', value: 'Đang tắt', hint: `@${settings.bot_username}` }
    return {
      tone: receiveMode === 'tick' ? 'warning' : 'success',
      value: 'Hoạt động',
      hint: `@${settings.bot_username} · ${MODE_LABEL[receiveMode] || 'chưa rõ cách nhận'}`,
    }
  }

  const zaloCard = () => {
    if (!zalo || !zalo.ready) return { tone: 'neutral', value: '—', hint: 'Chưa có bảng dữ liệu' }
    if (!zalo.has_token) return { tone: 'neutral', value: 'Chưa kết nối', hint: 'Chưa có token' }
    if (!zalo.is_active) return { tone: 'neutral', value: 'Đang tắt', hint: zalo.bot_name || 'Bot Zalo' }
    if (!zalo.bot_ok) return { tone: 'warning', value: 'Chưa kiểm tra', hint: 'Bấm Kiểm tra bot' }
    const receiving = zalo.webhook_on || zalo.poller_alive
    return {
      tone: receiving ? 'success' : 'warning',
      value: 'Hoạt động',
      hint: `${zalo.bot_name || 'Bot Zalo'} · ${zalo.webhook_on ? 'Webhook' : (zalo.poller_alive ? 'Long polling' : 'chưa nhận tin')}`,
    }
  }

  const stats = [
    { key: 'connection', label: 'Telegram', icon: <RobotOutlined />, ...telegramCard() },
    { key: 'zalo', label: 'Zalo', icon: <MessageOutlined />, ...zaloCard() },
    {
      key: 'delivery',
      label: 'Gửi theo giờ',
      icon: <ClockCircleOutlined />,
      tone: settings?.is_active && settings?.next_run ? 'info' : 'neutral',
      value: settings?.is_active && settings?.next_run ? dayjs(settings.next_run).format('HH:mm DD/MM') : 'Đang tắt',
      hint: settings?.send_target === 'tomorrow' ? 'Việc ngày mai' : 'Việc hôm nay',
    },
    {
      key: 'logs',
      label: 'Tin hôm nay',
      icon: <SendOutlined />,
      tone: today.failed ? 'danger' : 'info',
      value: today.sent ?? '—',
      hint: today.failed ? `${today.failed} lỗi · ${today.skipped || 0} bỏ qua` : `${today.skipped || 0} bỏ qua`,
    },
    {
      key: 'staff',
      label: 'Kỹ thuật đã liên kết',
      icon: <TeamOutlined />,
      tone: staff?.unlinked_count ? 'warning' : 'success',
      value: staff ? `${staff.linked}/${staff.total}` : (settings?.linked_count ?? '—'),
      hint: staff?.unlinked_count ? `${staff.unlinked_count} chưa liên kết` : 'Đủ',
    },
  ]

  const onStatClick = (key) => {
    if (key === 'logs') openLogs({ from: dayjs().format('YYYY-MM-DD') })
    else openTab(key === 'staff' ? 'health' : key)
  }

  const itemLabel = (item) => (
    <span className="tg-tab-label">
      <span>{item.label}</span>
      {item.badge ? <span className="tg-nav-badge">{item.badge}</span> : null}
      {dirtyTabs[item.key] ? <span className="tg-dirty-dot" aria-label="Có thay đổi chưa lưu" /> : null}
    </span>
  )

  const content = {
    health: (
      <HealthTab health={health} zalo={zalo} settings={settings} loading={loading}
        onOpenLogs={openLogs} onOpenTab={openTab} />
    ),
    logs: (
      <LogTab filters={logFilters} onFiltersChange={setLogFilters} reloadKey={logReload}
        channel={logChannel} onChannelChange={changeLogChannel} />
    ),
    delivery: <DeliveryTab settings={settings} canEdit={canEdit} onSave={saveSettings} onDirtyChange={markDirty('delivery')} />,
    recipients: (
      <RecipientsTab settings={settings} canEdit={canEdit} onSave={saveSettings}
        onDirtyChange={markDirty('recipients')} onLogsChanged={() => setLogReload((value) => value + 1)} />
    ),
    connection: (
      <ConnectionTab settings={settings} canEdit={canEdit} onSave={saveSettings} onReload={reload}
        onDirtyChange={markDirty('connection')} />
    ),
    zalo: <ZaloTab canEdit={canEdit} workActive={settings ? Boolean(settings.is_active) : undefined} onChanged={loadZalo} />,
  }

  const navigation = isMobile ? (
    <Tabs
      activeKey={tab}
      onChange={openTab}
      className="tg-tabs"
      items={GROUPS.flatMap((group) => group.items).map((item) => ({
        key: item.key,
        label: <span className="tg-tab-label">{item.icon}{itemLabel(item)}</span>,
      }))}
    />
  ) : (
    <nav className="tg-nav glass" aria-label="Mục cài đặt bot nhắn tin">
      <Menu
        mode="inline"
        selectedKeys={[tab]}
        onClick={({ key }) => openTab(key)}
        items={GROUPS.map((group) => ({
          type: 'group',
          key: group.key,
          label: group.label,
          children: group.items.map((item) => ({ key: item.key, icon: item.icon, label: itemLabel(item) })),
        }))}
      />
    </nav>
  )

  return (
    <div className="tg-page">
      <PageToolbar
        left={(
          <>
            {canEdit ? (
              <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={sendNow}
                disabled={!settings?.is_active || !(settings?.bot_token_set || settings?.zalo_ready)}>
                Gửi việc ngay
              </Button>
            ) : <StatusTag tone="neutral">Chỉ xem</StatusTag>}
            {Object.values(dirtyTabs).some(Boolean) ? <StatusTag tone="warning">Có thay đổi chưa lưu</StatusTag> : null}
          </>
        )}
        right={<ReloadButton loading={loading} onClick={reload} />}
      />

      <StatCards items={stats} activeKey={tab} onItemClick={onStatClick} loading={loading && !settings} />

      {!loading && settings && !settings.bot_token_set && !(zalo?.has_token) ? (
        <Alert
          type="info"
          showIcon
          className="tg-start"
          message="Bắt đầu: chọn một kênh nhắn tin (Telegram hoặc Zalo), dán token bot, Lưu rồi Kiểm tra bot. Sau đó liên kết nhân viên ở trang Nhân viên và bật gửi tin ở mục Gửi việc."
          action={<Button size="small" onClick={() => openTab('connection')}>Kết nối Telegram</Button>}
        />
      ) : null}

      <div className="tg-layout">
        {navigation}
        <div className="tg-content">
          {TABS.filter((key) => key === tab || visited.has(key)).map((key) => (
            <div key={key} hidden={key !== tab}>{content[key]}</div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default TelegramSettingsPage
