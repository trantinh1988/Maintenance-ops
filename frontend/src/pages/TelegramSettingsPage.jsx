import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Modal, Tabs, message } from 'antd'
import {
  AlertOutlined,
  ClockCircleOutlined,
  EyeOutlined,
  MessageOutlined,
  RobotOutlined,
  SendOutlined,
  TeamOutlined,
  WifiOutlined,
} from '@ant-design/icons'
import { useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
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

const TABS = ['health', 'delivery', 'recipients', 'connection', 'logs', 'zalo']
const MODE_LABEL = { webhook: 'Webhook', poller: 'Long polling', tick: 'Dự phòng mỗi phút' }

/**
 * Hệ thống → Telegram. 6 tab: Giám sát (mặc định) · Gửi việc · Người nhận · Kết nối bot · Nhật ký · Zalo (thử nghiệm).
 * Mỗi tab có form và nút Lưu riêng, chỉ gửi trường của tab đó (PUT từng phần).
 * Xem = đọc cấu hình, tình trạng, nhật ký; Sửa = lưu, kiểm tra bot, webhook, gửi ngay (khớp backend system_telegram).
 */
const TelegramSettingsPage = () => {
  const { canEdit } = useModulePermission('system_telegram')
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'health'
  const [settings, setSettings] = useState(null)
  const [health, setHealth] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [dirtyTabs, setDirtyTabs] = useState({})
  const [logFilters, setLogFilters] = useState({})
  const [logReload, setLogReload] = useState(0)

  const loadSettings = useCallback(async () => {
    try {
      const response = await api.get('/system/telegram/')
      setSettings(getResponseObject(response))
    } catch {
      message.error('Không tải được cài đặt Telegram')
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

  const reload = useCallback(async () => {
    setLoading(true)
    await Promise.all([loadSettings(), loadHealth()])
    setLoading(false)
    setLogReload((value) => value + 1)
  }, [loadSettings, loadHealth])

  useEffect(() => {
    reload()
  }, [reload])

  const openTab = (key) => {
    const next = new URLSearchParams(params)
    if (key === 'health') next.delete('tab')
    else next.set('tab', key)
    setParams(next, { replace: true })
  }

  const openLogs = (filters) => {
    setLogFilters(filters || {})
    openTab('logs')
  }

  /** PUT từng phần → cài đặt mới. Lỗi ném lên để tab báo. */
  const saveSettings = async (patch) => {
    const response = await api.put('/system/telegram/', patch)
    const next = getResponseObject(response)
    setSettings(next)
    loadHealth()
    return next
  }

  const markDirty = (key) => (value) => setDirtyTabs((current) => (current[key] === value ? current : { ...current, [key]: value }))

  const sendNow = () => {
    if (dirtyTabs.delivery) {
      message.warning('Tab Gửi việc có thay đổi chưa lưu. Lưu trước khi gửi.')
      return
    }
    const target = settings?.send_target === 'tomorrow' ? 'ngày mai' : 'hôm nay'
    Modal.confirm({
      title: `Gửi việc ${target} ngay bây giờ?`,
      content: 'Mỗi người có việc nhận một tin, kể cả người đã nhận tin theo giờ hôm nay.',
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
  const stats = [
    {
      key: 'connection',
      label: 'Bot',
      icon: <RobotOutlined />,
      tone: settings?.bot_ok ? (settings?.is_active ? 'success' : 'neutral') : 'warning',
      value: settings?.bot_ok ? (settings?.is_active ? 'Đang gửi' : 'Đang tắt') : 'Chưa kết nối',
      hint: settings?.bot_username ? `@${settings.bot_username}` : (settings?.bot_token_set ? 'Bấm Kiểm tra bot' : 'Chưa có token'),
    },
    {
      key: 'health',
      label: 'Nhận lượt bấm',
      icon: <WifiOutlined />,
      tone: receiveMode === 'tick' ? 'warning' : (receiveMode ? 'success' : 'neutral'),
      value: MODE_LABEL[receiveMode] || '—',
      hint: health?.receive?.last_update_at ? `Update cuối ${dayjs(health.receive.last_update_at).format('HH:mm DD/MM')}` : 'Chưa nhận update',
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
      key: 'delivery',
      label: 'Gửi theo giờ',
      icon: <ClockCircleOutlined />,
      tone: settings?.is_active && settings?.next_run ? 'info' : 'neutral',
      value: settings?.is_active && settings?.next_run ? dayjs(settings.next_run).format('HH:mm DD/MM') : '—',
      hint: settings?.send_target === 'tomorrow' ? 'Việc ngày mai' : 'Việc hôm nay',
    },
    {
      key: 'staff',
      label: 'Kỹ thuật đã liên kết',
      icon: <TeamOutlined />,
      tone: staff?.unlinked_count ? 'warning' : 'success',
      value: staff ? `${staff.linked}/${staff.total}` : (settings?.linked_count ?? '—'),
      hint: staff?.unlinked_count ? `${staff.unlinked_count} chưa liên kết` : 'Đủ',
    },
    {
      key: 'recipients',
      label: 'Cảnh báo hệ thống',
      icon: <AlertOutlined />,
      tone: settings?.alert_enabled ? ((settings?.alert_user_ids || []).length ? 'success' : 'warning') : 'neutral',
      value: settings?.alert_enabled ? 'Đang bật' : 'Đang tắt',
      hint: settings?.alert_enabled ? `${(settings?.alert_user_ids || []).length} người nhận` : 'Không gửi cảnh báo',
    },
  ]

  const onStatClick = (key) => {
    if (key === 'logs') openLogs({ from: dayjs().format('YYYY-MM-DD') })
    else openTab(key === 'staff' ? 'health' : key)
  }

  const label = (key, text, icon) => (
    <span className="tg-tab-label">
      {icon}{text}{dirtyTabs[key] ? <span className="tg-dirty-dot" aria-label="Có thay đổi chưa lưu" /> : null}
    </span>
  )

  const items = [
    {
      key: 'health',
      label: label('health', 'Giám sát', <WifiOutlined />),
      children: (
        <HealthTab health={health} loading={loading} onOpenLogs={openLogs} onOpenConnection={() => openTab('connection')} />
      ),
    },
    {
      key: 'delivery',
      label: label('delivery', 'Gửi việc', <SendOutlined />),
      children: <DeliveryTab settings={settings} canEdit={canEdit} onSave={saveSettings} onDirtyChange={markDirty('delivery')} />,
    },
    {
      key: 'recipients',
      label: label('recipients', 'Người nhận', <EyeOutlined />),
      children: (
        <RecipientsTab settings={settings} canEdit={canEdit} onSave={saveSettings}
          onDirtyChange={markDirty('recipients')} onLogsChanged={() => setLogReload((value) => value + 1)} />
      ),
    },
    {
      key: 'connection',
      label: label('connection', 'Kết nối bot', <RobotOutlined />),
      children: (
        <ConnectionTab settings={settings} canEdit={canEdit} onSave={saveSettings} onReload={reload}
          onDirtyChange={markDirty('connection')} />
      ),
    },
    {
      key: 'logs',
      label: label('logs', 'Nhật ký', <ClockCircleOutlined />),
      children: <LogTab filters={logFilters} onFiltersChange={setLogFilters} reloadKey={logReload} />,
    },
    {
      key: 'zalo',
      label: label('zalo', 'Zalo (thử nghiệm)', <MessageOutlined />),
      children: <ZaloTab canEdit={canEdit} workActive={settings ? Boolean(settings.is_active) : undefined} />,
    },
  ]

  return (
    <div className="tg-page">
      <PageToolbar
        left={(
          <>
            {canEdit ? (
              <Button type="primary" icon={<SendOutlined />} loading={sending} onClick={sendNow}
                disabled={!settings?.is_active || !(settings?.bot_token_set || settings?.zalo_ready)}>
                Gửi ngay
              </Button>
            ) : <StatusTag tone="neutral">Chỉ xem</StatusTag>}
            {Object.values(dirtyTabs).some(Boolean) ? <StatusTag tone="warning">Có thay đổi chưa lưu</StatusTag> : null}
          </>
        )}
        right={<ReloadButton loading={loading} onClick={reload} />}
      />

      <StatCards items={stats} activeKey={tab} onItemClick={onStatClick} loading={loading && !settings} />

      {!loading && settings && !settings.bot_token_set ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Bắt đầu: tạo bot bằng BotFather, dán token ở tab Kết nối bot, Lưu rồi Kiểm tra bot. Nhân viên bấm Liên kết Telegram ở trang Nhân viên rồi Start bot."
          action={<Button size="small" onClick={() => openTab('connection')}>Kết nối bot</Button>}
        />
      ) : null}

      <Tabs activeKey={tab} onChange={openTab} items={items} className="tg-tabs" />
    </div>
  )
}

export default TelegramSettingsPage
