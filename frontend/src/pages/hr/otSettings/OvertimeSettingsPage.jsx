import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Spin, Tabs, message } from 'antd'
import {
  CalendarOutlined, DollarOutlined, HistoryOutlined, PoweroffOutlined, ScheduleOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'
import { PageToolbar, ReloadButton, StatusTag, TabLabel } from '../../../components/ui'
import OperationCard from './components/OperationCard'
import PolicyForm from './components/PolicyForm'
import PayRateCard from './components/PayRateCard'
import HolidaysCard from './components/HolidaysCard'
import HistoryDrawer from './components/HistoryDrawer'
import './otSettings.css'

const TABS = ['operation', 'rules', 'pay', 'holidays']

/**
 * Nhân sự → Cài đặt OT (đặc tả OT mục 11). Mọi mốc giờ, ngưỡng, hệ số của OT đọc từ đây.
 * 4 tab theo cách lưu: Bật & phạm vi (hiệu lực ngay) · Quy định tính OT (phiên bản theo ngày)
 * · Hệ số lương (phiên bản riêng, quyền edit_pay) · Ngày lễ (dùng chung Chấm công). `?tab=` mở đúng tab.
 * Quyền ot_settings: Xem · Sửa (thông số vận hành) · Sửa hệ số lương. Ngày lễ theo quyền Chấm công.
 */
export default function OvertimeSettingsPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'operation'
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [year, setYear] = useState(dayjs().year())
  const [editing, setEditing] = useState(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [enabled, setEnabled] = useState(null)
  const [dirtyTabs, setDirtyTabs] = useState({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/hr/ot-settings/', { params: { year } })
      setData(getResponseObject(response))
    } catch (error) {
      message.error(error?.response?.data?.detail || 'Không tải được Cài đặt OT')
    } finally {
      setLoading(false)
    }
  }, [year])

  useEffect(() => {
    load()
  }, [load])

  const saved = (payload) => {
    setEditing(null)
    if (payload) setData(payload)
    else load()
  }

  const openTab = (key) => {
    const next = new URLSearchParams(params)
    if (key === 'operation') next.delete('tab')
    else next.set('tab', key)
    setParams(next, { replace: true })
  }

  // Hàm báo "chưa lưu" cố định cho từng tab (tab con gọi trong useEffect).
  const [dirtyHandlers] = useState(() => Object.fromEntries(TABS.map((key) => [key, (value) => setDirtyTabs(
    (current) => (current[key] === value ? current : { ...current, [key]: value }),
  )])))

  const permissions = data?.permissions || {}
  const policy = data?.policy?.current
  const pay = data?.pay?.current
  const holidayCount = data?.holidays?.items?.length

  const label = (key, text, icon, extra, tone) => (
    <span className="ot-tab-label">
      <TabLabel icon={icon} label={text} count={extra} tone={tone} />
      {dirtyTabs[key] ? <span className="ot-dirty-dot" aria-label="Có thay đổi chưa lưu" /> : null}
    </span>
  )
  const waiting = <Spin spinning={loading}><div style={{ minHeight: 240 }} /></Spin>

  const items = [
    {
      key: 'operation',
      label: label('operation', 'Bật & phạm vi', <PoweroffOutlined />,
        enabled == null ? null : (enabled ? 'Bật' : 'Tắt'), enabled ? 'success' : 'neutral'),
      children: <OperationCard onStatus={setEnabled} onDirtyChange={dirtyHandlers.operation} />,
    },
    {
      key: 'rules',
      label: label('rules', 'Quy định tính OT', <ScheduleOutlined />,
        policy?.saved ? `từ ${dayjs(policy.effective_from).format('DD/MM')}` : null),
      children: !data ? waiting : (
        <PolicyForm data={data} canEdit={permissions.edit} editing={editing}
          onEdit={setEditing} onCancelEdit={() => setEditing(null)} onSaved={saved}
          onDirtyChange={dirtyHandlers.rules} />
      ),
    },
    {
      key: 'pay',
      label: label('pay', 'Hệ số lương', <DollarOutlined />,
        pay?.saved ? `từ ${dayjs(pay.effective_from).format('DD/MM')}` : null),
      children: !data ? waiting : (
        <PayRateCard data={data} canEdit={permissions.edit_pay} onSaved={saved} onDirtyChange={dirtyHandlers.pay} />
      ),
    },
    {
      key: 'holidays',
      label: label('holidays', 'Ngày lễ', <CalendarOutlined />, holidayCount ?? null),
      children: !data ? waiting : (
        <HolidaysCard data={data} canEdit={permissions.edit_holidays} year={year} onYearChange={setYear} onChanged={load} />
      ),
    },
  ]

  return (
    <div className="ot-settings-page">
      <PageToolbar
        left={(
          <>
            {!permissions.edit && !permissions.edit_pay && data ? <StatusTag tone="neutral">Chỉ xem</StatusTag> : null}
            {Object.values(dirtyTabs).some(Boolean) ? <StatusTag tone="warning">Có thay đổi chưa lưu</StatusTag> : null}
          </>
        )}
        right={(
          <>
            <Button icon={<HistoryOutlined />} onClick={() => setHistoryOpen(true)}>
              Lịch sử{data?.history?.length ? ` (${data.history.length})` : ''}
            </Button>
            <ReloadButton loading={loading} onClick={load} />
          </>
        )}
      />
      <Tabs activeKey={tab} onChange={openTab} items={items} className="ot-tabs" />
      <HistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} items={data?.history} />
    </div>
  )
}
