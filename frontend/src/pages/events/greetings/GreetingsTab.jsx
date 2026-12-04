import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Empty, Modal, Segmented, Select, Skeleton, Table, Tooltip, message } from 'antd'
import {
  DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined, SendOutlined, StopOutlined, UndoOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { PageToolbar, ReloadButton, RowActions, StatusTag } from '../../../components/ui'
import useModulePermission from '../../../hooks/useModulePermission'
import useIsMobile from '../../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../../utils/api'
import { greetingApi } from './greetingApi'
import {
  CHANNEL_LABEL, STATUS_META, filterByKind, fmtDay, fmtSendAt, isOpen, kindFilterOptions, kindLabel,
} from './greetingModel'
import CardDrawer from './CardDrawer'
import GreetingSettingsPanel from './GreetingSettingsPanel'
import './greetings.css'

function ChannelCell({ item }) {
  if (item.channel) return <span>{CHANNEL_LABEL[item.channel] || item.channel}</span>
  return <span className="gr-muted">Chưa liên kết bot</span>
}

function StatusCell({ item }) {
  const meta = STATUS_META[item.status] || { label: item.status, tone: 'neutral' }
  const tag = <StatusTag tone={meta.tone}>{meta.label}</StatusTag>
  return item.error ? <Tooltip title={item.error}>{tag}</Tooltip> : tag
}

function RepeatMark({ item }) {
  return item.repeat_yearly ? <Tooltip title="Tự gửi lại hằng năm"><span className="gr-repeat">↻ hằng năm</span></Tooltip> : null
}

/** Thanh lọc theo loại thiệp (có số thiệp mỗi loại). */
function KindFilter({ items, value, onChange }) {
  return (
    <div className="gr-kind-filter">
      <Segmented size="middle" value={value} onChange={onChange} options={kindFilterOptions(items)} />
    </div>
  )
}

function ImageModal({ id, onClose }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!id) return undefined
    let alive = true
    let made = null
    setUrl(null)
    greetingApi.image(id).then((u) => { made = u; if (alive) setUrl(u) }).catch(() => message.error('Không tải được ảnh thiệp'))
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [id])
  return (
    <Modal open={!!id} onCancel={onClose} footer={null} title="Thiệp đã gửi" width={460} destroyOnHidden>
      {url ? <img src={url} alt="Thiệp đã gửi" className="gr-preview-img" /> : <Skeleton.Image active />}
    </Modal>
  )
}

function UpcomingList({ settings, perm, onEdit, reloadKey, kind, onKind }) {
  const isMobile = useIsMobile()
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)

  const load = useCallback(() => {
    setData(null)
    greetingApi.upcoming({ days }).then(setData).catch((err) => {
      setData({ items: [], hidden_birthdays: 0 })
      message.error(getApiErrorMessage(err, 'Không tải được lịch thiệp'))
    })
  }, [days])
  useEffect(() => { load() }, [load, reloadKey])

  const skip = async (item, value) => {
    try {
      if (item.id && !item.auto) await greetingApi.updateCard(item.id, { skip: value })
      else await greetingApi.override({ kind: item.kind, person_id: item.person_id, occasion_date: item.occasion_date, skip: value })
      message.success(value ? 'Đã bỏ qua thiệp này' : 'Thiệp sẽ được gửi')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được'))
    }
  }
  const sendNow = async (item) => {
    try {
      let id = item.id
      if (!id) id = (await greetingApi.override({ kind: item.kind, person_id: item.person_id, occasion_date: item.occasion_date })).id
      const res = await greetingApi.sendNow(id)
      message.success(`Đã gửi qua ${CHANNEL_LABEL[res.channel] || 'bot'}`)
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa gửi được'))
      load()
    }
  }
  const remove = async (item) => {
    try {
      await greetingApi.removeCard(item.id)
      message.success(item.auto ? 'Đã trả thiệp về nội dung mặc định' : 'Đã xóa thiệp')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được'))
    }
  }

  const actions = (item) => {
    const open = isOpen(item)
    return [
      { key: 'edit', label: 'Sửa / xem trước', icon: <EditOutlined />, onClick: () => onEdit(item), hidden: !perm.canEdit || !open },
      { key: 'skip', label: 'Bỏ qua', icon: <StopOutlined />, onClick: () => skip(item, true), hidden: !perm.canEdit || !open || item.status === 'skipped' || item.status === 'off' },
      { key: 'unskip', label: 'Gửi lại như lịch', icon: <UndoOutlined />, onClick: () => skip(item, false), hidden: !perm.canEdit || item.status !== 'skipped' },
      {
        key: 'now', label: 'Gửi ngay', icon: <SendOutlined />, onClick: () => sendNow(item), hidden: !perm.canEdit || !open,
        confirm: `Gửi thiệp cho ${item.person_name} ngay bây giờ?`, okText: 'Gửi ngay',
      },
      {
        key: 'del', label: item.auto ? 'Bỏ chỉnh sửa' : 'Xóa thiệp', icon: item.auto ? <UndoOutlined /> : <DeleteOutlined />, danger: !item.auto, onClick: () => remove(item),
        hidden: !item.id || !open || (item.auto ? !perm.canEdit : !perm.canDelete),
        confirm: item.auto ? 'Trả thiệp về nội dung và giờ gửi mặc định?' : undefined,
      },
    ]
  }

  const columns = [
    { title: 'Gửi lúc', dataIndex: 'send_at', width: 120, render: (v) => fmtSendAt(v) },
    { title: 'Loại', key: 'kind', width: 210, render: (_, r) => <>{kindLabel(r)} <RepeatMark item={r} /></> },
    { title: 'Nhân viên', key: 'person', render: (_, r) => <><b>{r.person_name}</b>{r.department ? <div className="gr-muted">{r.department}</div> : null}</> },
    { title: 'Nhận qua', key: 'channel', width: 130, render: (_, r) => <ChannelCell item={r} /> },
    { title: 'Trạng thái', key: 'status', width: 150, render: (_, r) => <StatusCell item={r} /> },
    { title: '', key: 'act', width: 120, render: (_, r) => <RowActions actions={actions(r)} max={3} /> },
  ]

  const enabledOff = settings && ['birthday', 'anniversary', 'welcome'].every((k) => !settings.types?.[k]?.enabled)
  const shown = filterByKind(data?.items, kind)
  return (
    <>
      {data?.items?.length ? <KindFilter items={data.items} value={kind} onChange={onKind} /> : null}
      <div className="gr-bar">
        <Select value={days} onChange={setDays} style={{ width: 160 }}
          options={[7, 30, 60, 90].map((d) => ({ value: d, label: `${d} ngày tới` }))} />
        <ReloadButton onClick={load} />
      </div>
      {enabledOff ? <Alert type="warning" showIcon className="gr-gap" message="Thiệp tự động (sinh nhật, kỷ niệm, chào mừng) đang tắt — bật ở tab Cài đặt." /> : null}
      {data?.hidden_birthdays ? <Alert type="info" showIcon className="gr-gap" message={`Có ${data.hidden_birthdays} thiệp sinh nhật không hiện vì bạn không có quyền xem ngày sinh nhân viên.`} /> : null}
      {data === null ? <Skeleton active paragraph={{ rows: 5 }} /> : !shown.length ? (
        <Empty description={`Không có thiệp nào trong ${days} ngày tới`} />
      ) : isMobile ? (
        <div className="gr-cards">
          {shown.map((it) => (
            <div key={`${it.kind}-${it.person_id}-${it.occasion_date}-${it.id || ''}`} className="gr-card">
              <div className="gr-card-head"><span>{kindLabel(it)} <RepeatMark item={it} /></span><StatusCell item={it} /></div>
              <b>{it.person_name}</b>
              <div className="gr-muted">{fmtSendAt(it.send_at)} · <ChannelCell item={it} /></div>
              <RowActions actions={actions(it)} max={3} />
            </div>
          ))}
        </div>
      ) : (
        <Table size="middle" rowKey={(r) => `${r.kind}-${r.person_id}-${r.occasion_date}-${r.id || ''}`}
          columns={columns} dataSource={shown} pagination={{ pageSize: 50, hideOnSinglePage: true }}
          onRow={(r) => (perm.canEdit && isOpen(r) ? { onClick: () => onEdit(r), className: 'gr-click' } : {})} />
      )}
    </>
  )
}

function CreatedList({ perm, onEdit, reloadKey, kind, onKind }) {
  const isMobile = useIsMobile()
  const [items, setItems] = useState(null)
  const load = useCallback(() => {
    setItems(null)
    greetingApi.cards().then(setItems).catch((err) => {
      setItems([])
      message.error(getApiErrorMessage(err, 'Không tải được danh sách thiệp'))
    })
  }, [])
  useEffect(() => { load() }, [load, reloadKey])
  const remove = async (item) => {
    try {
      await greetingApi.removeCard(item.id)
      message.success('Đã xóa thiệp')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được'))
    }
  }
  const actions = (item) => [
    { key: 'edit', label: 'Sửa', icon: <EditOutlined />, onClick: () => onEdit(item), hidden: !perm.canEdit },
    {
      key: 'del', label: 'Xóa', icon: <DeleteOutlined />, danger: true, onClick: () => remove(item), hidden: !perm.canDelete,
      confirm: item.repeat_yearly ? 'Xóa thiệp này? Thiệp lặp hằng năm sẽ dừng (các năm sau không gửi nữa).' : 'Xóa thiệp này?',
    },
  ]
  const shown = filterByKind(items, kind)
  const columns = [
    { title: 'Ngày dịp', dataIndex: 'occasion_date', width: 110, render: fmtDay },
    { title: 'Gửi lúc', dataIndex: 'send_at', width: 110, render: (v) => fmtSendAt(v) },
    { title: 'Loại', key: 'kind', width: 210, render: (_, r) => <>{kindLabel(r)} <RepeatMark item={r} /></> },
    { title: 'Nhân viên', key: 'person', render: (_, r) => <><b>{r.person_name}</b>{r.department ? <div className="gr-muted">{r.department}</div> : null}</> },
    { title: 'Nội dung', key: 'content', render: (_, r) => <span className="gr-clip">{r.headline || r.message || <span className="gr-muted">Theo mặc định của loại</span>}</span> },
    { title: 'Trạng thái', key: 'status', width: 130, render: (_, r) => <StatusCell item={r} /> },
    { title: '', key: 'act', width: 100, render: (_, r) => <RowActions actions={actions(r)} max={2} /> },
  ]
  return (
    <>
      {items?.length ? <KindFilter items={items} value={kind} onChange={onKind} /> : null}
      <div className="gr-bar"><span className="gr-muted">Thiệp tạo bằng nút «Tạo thiệp», chưa gửi — gồm cả thiệp năm sau của thiệp lặp hằng năm.</span><ReloadButton onClick={load} /></div>
      {items === null ? <Skeleton active paragraph={{ rows: 5 }} /> : !shown.length ? (
        <Empty description="Chưa có thiệp nào — bấm «Tạo thiệp» để tạo" />
      ) : isMobile ? (
        <div className="gr-cards">
          {shown.map((it) => (
            <div key={it.id} className="gr-card">
              <div className="gr-card-head"><span>{kindLabel(it)} <RepeatMark item={it} /></span><StatusCell item={it} /></div>
              <b>{it.person_name}</b>
              <div className="gr-muted">{fmtDay(it.occasion_date)} · gửi {fmtSendAt(it.send_at)}</div>
              <RowActions actions={actions(it)} max={3} />
            </div>
          ))}
        </div>
      ) : (
        <Table size="middle" rowKey="id" columns={columns} dataSource={shown} pagination={{ pageSize: 50, hideOnSinglePage: true }}
          onRow={(r) => (perm.canEdit ? { onClick: () => onEdit(r), className: 'gr-click' } : {})} />
      )}
    </>
  )
}

function HistoryList({ perm, kind, onKind }) {
  const isMobile = useIsMobile()
  const [year, setYear] = useState(dayjs().year())
  const [items, setItems] = useState(null)
  const [imageId, setImageId] = useState(null)
  const load = useCallback(() => {
    setItems(null)
    greetingApi.history({ year }).then(setItems).catch((err) => {
      setItems([])
      message.error(getApiErrorMessage(err, 'Không tải được lịch sử'))
    })
  }, [year])
  useEffect(() => { load() }, [load])
  const remove = async (item) => {
    try {
      await greetingApi.removeCard(item.id)
      message.success('Đã xóa thiệp khỏi lịch sử')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được'))
    }
  }
  const shown = filterByKind(items, kind)
  const columns = [
    { title: 'Ngày', dataIndex: 'occasion_date', width: 110, render: fmtDay },
    { title: 'Loại', key: 'kind', width: 190, render: (_, r) => kindLabel(r) },
    { title: 'Nhân viên', dataIndex: 'person_name', render: (v) => <b>{v}</b> },
    { title: 'Kênh', dataIndex: 'channel', width: 100, render: (v) => CHANNEL_LABEL[v] || '—' },
    { title: 'Trạng thái', key: 'status', width: 140, render: (_, r) => <StatusCell item={r} /> },
    {
      title: '', key: 'act', width: 110, render: (_, r) => (
        <RowActions max={2} actions={[
          { key: 'img', label: 'Xem thiệp', icon: <EyeOutlined />, onClick: () => setImageId(r.id), hidden: !r.has_image },
          { key: 'del', label: 'Xóa', icon: <DeleteOutlined />, danger: true, onClick: () => remove(r), hidden: !perm.canDelete, confirm: 'Xóa thiệp này khỏi lịch sử?' },
        ]} />
      ),
    },
  ]
  const years = Array.from({ length: 4 }, (_, i) => dayjs().year() - i)
  return (
    <>
      {items?.length ? <KindFilter items={items} value={kind} onChange={onKind} /> : null}
      <div className="gr-bar">
        <Select value={year} onChange={setYear} style={{ width: 120 }} options={years.map((y) => ({ value: y, label: `Năm ${y}` }))} />
        <ReloadButton onClick={load} />
      </div>
      {items === null ? <Skeleton active paragraph={{ rows: 5 }} /> : !shown.length ? <Empty description="Chưa có thiệp nào trong năm" /> : (
        <Table size="middle" rowKey="id" columns={columns} dataSource={shown} scroll={isMobile ? { x: 720 } : undefined}
          pagination={{ pageSize: 50, hideOnSinglePage: true }} />
      )}
      <ImageModal id={imageId} onClose={() => setImageId(null)} />
    </>
  )
}

/** Tab «Thiệp chúc mừng» của trang Sự kiện: Sắp gửi · Thiệp đã tạo · Đã gửi · Cài đặt (`?view=greetings&gtab=&gkind=`). */
export default function GreetingsTab() {
  const perm = useModulePermission('events')
  const [params, setParams] = useSearchParams()
  const sub = params.get('gtab') || 'upcoming'
  const kind = params.get('gkind') || 'all'
  const [settings, setSettings] = useState(null)
  const [drawer, setDrawer] = useState(null) // { mode: 'create' | 'edit', item?, kind? }
  const [reloadKey, setReloadKey] = useState(0)

  const loadSettings = useCallback(() => {
    greetingApi.settings().then(setSettings).catch((err) => message.error(getApiErrorMessage(err, 'Không tải được cài đặt thiệp')))
  }, [])
  useEffect(() => { loadSettings() }, [loadSettings])

  const setSub = (value) => {
    const next = new URLSearchParams(params)
    next.set('view', 'greetings')
    if (value === 'upcoming') next.delete('gtab')
    else next.set('gtab', value)
    setParams(next)
  }
  const setKind = (value) => {
    const next = new URLSearchParams(params)
    next.set('view', 'greetings')
    if (!value || value === 'all') next.delete('gkind')
    else next.set('gkind', value)
    setParams(next)
  }
  const onEdit = (item) => setDrawer({ mode: 'edit', item })
  const filterProps = { kind, onKind: setKind }

  return (
    <div className="gr-page">
      <PageToolbar
        left={(
          <Segmented value={sub} onChange={setSub} options={[
            { value: 'upcoming', label: 'Sắp gửi' },
            { value: 'created', label: 'Thiệp đã tạo' },
            { value: 'history', label: 'Đã gửi' },
            { value: 'settings', label: 'Cài đặt' },
          ]} />
        )}
        right={perm.canCreate ? (
          <Button type="primary" icon={<PlusOutlined />}
            onClick={() => setDrawer({ mode: 'create', kind: kind !== 'all' ? kind : 'birthday' })}>Tạo thiệp</Button>
        ) : null}
      />
      {sub === 'upcoming' ? (
        <UpcomingList settings={settings} perm={perm} reloadKey={reloadKey} onEdit={onEdit} {...filterProps} />
      ) : null}
      {sub === 'created' ? <CreatedList perm={perm} reloadKey={reloadKey} onEdit={onEdit} {...filterProps} /> : null}
      {sub === 'history' ? <HistoryList perm={perm} {...filterProps} /> : null}
      {sub === 'settings' ? (
        settings ? (
          <GreetingSettingsPanel settings={settings} canEdit={perm.canEdit} onSaved={setSettings}
            kind={kind !== 'all' ? kind : 'birthday'} onKind={setKind} />
        ) : <Skeleton active />
      ) : null}
      <CardDrawer
        open={!!drawer} mode={drawer?.mode} item={drawer?.item} initialKind={drawer?.kind} settings={settings}
        onClose={() => setDrawer(null)}
        onSaved={() => { setDrawer(null); setReloadKey((k) => k + 1) }}
      />
    </div>
  )
}
