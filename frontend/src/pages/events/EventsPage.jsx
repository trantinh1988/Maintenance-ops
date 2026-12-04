import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Drawer, Dropdown, Empty, Form, Input, Modal, Select, Skeleton, Switch, Tabs, Tooltip, message } from 'antd'
import {
  AppstoreAddOutlined, ArrowLeftOutlined, CopyOutlined, DeleteOutlined, EyeOutlined, MoreOutlined, PlusOutlined, SaveOutlined,
} from '@ant-design/icons'
import { DateTimeField, FormDrawerFooter, PageToolbar, ReloadButton, StatusTag } from '../../components/ui'
import useModulePermission from '../../hooks/useModulePermission'
import useIsMobile from '../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../utils/api'
import { LAYOUTS } from '../../../invite/src/palettes.js'
import { LayoutPicker, LayoutSwatch } from './components/LayoutPicker'
import { eventApi } from './eventApi'
import { STATE_META, fmtDateTime, slugify } from './eventModel'
import EventEditor from './components/EventEditor'
import GuestsPanel from './components/GuestsPanel'
import CheckinPanel from './components/CheckinPanel'
import AfterEventPanel from './components/AfterEventPanel'
import { SaveTemplateModal, TemplatesDrawer } from './components/TemplatesDrawer'
import { copyText } from './components/copyText'
import GreetingsTab from './greetings/GreetingsTab'
import './events.css'

function EventCard({ event, onOpen }) {
  const meta = STATE_META[event.state] || STATE_META.off
  const s = event.stats || {}
  return (
    <button type="button" className="ev-card" onClick={() => onOpen(event.id)}>
      <LayoutSwatch layout={event.layout} palette={event.palette} />
      <div className="ev-card-body">
        <div className="ev-card-title">{event.title}</div>
        <div className="ev-card-sub">{[fmtDateTime(event.start_at), event.venue].filter(Boolean).join(' · ') || 'Chưa đặt ngày, địa điểm'}</div>
        <div className="ev-card-foot">
          <StatusTag tone={meta.tone}>{meta.label}</StatusTag>
          <span>{s.total || 0} khách · {s.yes || 0} tham dự · {s.pending || 0} chưa trả lời</span>
        </div>
      </div>
    </button>
  )
}

function CreateDrawer({ open, onClose, onCreated }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [slugTouched, setSlugTouched] = useState(false)
  const layout = Form.useWatch('layout', form) || 'led'
  const templateId = Form.useWatch('template_id', form)
  const isMobile = useIsMobile()
  const [templates, setTemplates] = useState([])

  useEffect(() => {
    if (open) {
      form.resetFields()
      setSlugTouched(false)
      eventApi.templates().then(setTemplates).catch(() => setTemplates([]))
    }
  }, [open, form])

  const submit = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const created = await eventApi.create({
        title: values.title.trim(),
        slug: values.slug,
        ...(values.template_id ? { template_id: values.template_id } : { layout: values.layout }),
        start_at: values.start_at ? values.start_at.toISOString() : null,
        venue: values.venue || '',
      })
      message.success('Đã tạo sự kiện. Thiệp đang tắt cho tới khi bạn bật.')
      onCreated(created)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa tạo được sự kiện'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      title="Tạo sự kiện"
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 560}
      destroyOnHidden
      footer={(
        <FormDrawerFooter>
          <Button onClick={onClose}>Hủy</Button>
          <Button type="primary" loading={saving} onClick={submit}>Tạo sự kiện</Button>
        </FormDrawerFooter>
      )}
    >
      <Form form={form} layout="vertical" initialValues={{ layout: 'led' }}
      >
        <Form.Item name="title" label="Tên sự kiện" rules={[{ required: true, whitespace: true, message: 'Nhập tên sự kiện' }]}>
          <Input
            placeholder="Ví dụ: Tiệc Tất niên GBC 2026" maxLength={200}
            onChange={(e) => { if (!slugTouched) form.setFieldsValue({ slug: slugify(e.target.value) }) }}
          />
        </Form.Item>
        <Form.Item
          name="slug" label="Đường dẫn link chung"
          tooltip="Chữ thường không dấu, số, dấu gạch ngang. Link chung dùng cho poster / QR chung."
          rules={[{ required: true, pattern: /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, message: '3–60 ký tự: a-z, 0-9, dấu gạch ngang' }]}
        >
          <Input prefix={<span className="ev-prefix">sukien…/</span>} maxLength={60} onChange={() => setSlugTouched(true)} />
        </Form.Item>
        {templates.length ? (
          <Form.Item name="template_id" label="Bắt đầu từ" extra={templateId ? 'Dùng khung, màu, nội dung và ảnh nền của mẫu; chỉ cần đổi ngày giờ, địa điểm, khách mời.' : 'Chọn mẫu của công ty để khỏi nhập lại nội dung.'}>
            <Select allowClear placeholder="Mẫu trống (chọn khung bên dưới)" options={templates.map((t) => ({ value: t.id, label: `${t.name} · ${LAYOUTS[t.layout]?.name || t.layout}` }))} />
          </Form.Item>
        ) : null}
        {!templateId ? (
          <>
            <Form.Item name="layout" label="Mẫu thiệp">
              <LayoutPicker />
            </Form.Item>
            <div className="ev-hint">{LAYOUTS[layout]?.use}</div>
          </>
        ) : null}
        <Form.Item name="start_at" label="Giờ đón khách / bắt đầu">
          <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="HH:mm DD/MM/YYYY" style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="venue" label="Địa điểm">
          <Input maxLength={200} />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

function PreviewModal({ event, open, onClose }) {
  const [link, setLink] = useState(null)
  useEffect(() => {
    if (!open || !event) return
    setLink(null)
    eventApi.previewLink(event.id).then(setLink).catch((err) => message.error(getApiErrorMessage(err, 'Chưa lấy được link xem thử')))
  }, [open, event, message])
  const items = [
    { as: 'open', label: 'Thiệp đang mở', desc: 'Như khách thấy khi mở link (link chung, không tên khách).' },
    { as: 'upcoming', label: 'Trước ngày mở', desc: '«Thiệp sẽ mở vào…»' },
    { as: 'ended', label: 'Sau khi hết hiệu lực', desc: 'Trang cảm ơn.' },
  ]
  return (
    <Modal open={open} onCancel={onClose} footer={null} title="Xem thử thiệp">
      <p className="ev-hint">Link xem thử mở được cả khi thiệp đang tắt, hiệu lực 2 giờ, không ghi lượt xem hay phản hồi. Muốn xem đúng thiệp của một khách: bấm «Xem thử» trên dòng khách đó.</p>
      {!link ? <Skeleton active paragraph={{ rows: 3 }} /> : (
        <div className="ev-preview-list">
          {items.map((it) => (
            <a key={it.as} className="ev-preview-item" href={`${link.url}&as=${it.as}`} target="_blank" rel="noreferrer">
              <b>{it.label}</b><span>{it.desc}</span>
            </a>
          ))}
        </div>
      )}
    </Modal>
  )
}

function Workspace({ eventId, onBack, onDeleted, onChanged }) {
  const perm = useModulePermission('events')
  const [event, setEvent] = useState(null)
  const [error, setError] = useState(null)
  const [preview, setPreview] = useState(false)
  const [savingTpl, setSavingTpl] = useState(false)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'guests'

  const load = useCallback(() => {
    setError(null)
    eventApi.get(eventId).then(setEvent).catch((err) => setError(getApiErrorMessage(err, 'Không tải được sự kiện')))
  }, [eventId])
  useEffect(() => { load() }, [load])

  const saved = (next) => { setEvent(next); onChanged() }

  const toggleActive = async (checked) => {
    try {
      saved(await eventApi.update(event.id, { is_active: checked }))
      message.success(checked ? 'Đã bật thiệp' : 'Đã tắt thiệp: link ngừng hoạt động')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa đổi được trạng thái'))
    }
  }

  const remove = () => {
    Modal.confirm({
      title: `Xóa sự kiện «${event.title}»?`,
      content: 'Xóa cả danh sách khách, phản hồi và check-in. Link thiệp ngừng hoạt động ngay. Không khôi phục được.',
      okText: 'Xóa sự kiện', okButtonProps: { danger: true }, cancelText: 'Hủy',
      onOk: async () => {
        await eventApi.remove(event.id)
        message.success('Đã xóa sự kiện')
        onDeleted()
      },
    })
  }

  if (error) return <Empty description={error}><Button onClick={onBack}>Về danh sách</Button></Empty>
  if (!event) return <Skeleton active paragraph={{ rows: 8 }} />
  const meta = STATE_META[event.state] || STATE_META.off

  return (
    <div className="ev-workspace">
      <div className="ev-head">
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={onBack}>Sự kiện</Button>
        <div className="ev-head-main">
          <div className="ev-head-title">
            <h1>{event.title}</h1>
            <StatusTag tone={meta.tone}>{meta.label}</StatusTag>
          </div>
          <div className="ev-hint">{meta.hint}</div>
        </div>
        <div className="ev-head-actions">
          <Tooltip title={event.is_active ? 'Tắt = link ngừng hoạt động ngay' : 'Bật để khách mở được thiệp'}>
            <span className="ev-switch">
              <Switch checked={event.is_active} onChange={toggleActive} disabled={!perm.canEdit} />
              <span>{event.is_active ? 'Đang bật' : 'Đang tắt'}</span>
            </span>
          </Tooltip>
          <Button icon={<EyeOutlined />} onClick={() => setPreview(true)}>Xem thử</Button>
          <Button icon={<CopyOutlined />} onClick={() => copyText(event.public_url, message)}>Link chung</Button>
          {perm.canCreate || perm.canDelete ? (
            <Dropdown menu={{ items: [
              perm.canCreate && { key: 'tpl', icon: <SaveOutlined />, label: 'Lưu làm mẫu của công ty', onClick: () => setSavingTpl(true) },
              perm.canDelete && { key: 'del', danger: true, icon: <DeleteOutlined />, label: 'Xóa sự kiện', onClick: remove },
            ].filter(Boolean) }}>
              <Button icon={<MoreOutlined />} aria-label="Thêm thao tác" />
            </Dropdown>
          ) : null}
        </div>
      </div>
      <Tabs
        activeKey={tab}
        onChange={(key) => { const next = new URLSearchParams(params); next.set('tab', key); setParams(next, { replace: true }) }}
        items={[
          { key: 'guests', label: `Khách mời (${event.stats?.total || 0})`, children: <GuestsPanel event={event} onChanged={load} /> },
          { key: 'content', label: 'Nội dung thiệp', children: <EventEditor event={event} part="content" onSaved={saved} /> },
          { key: 'settings', label: 'Giao diện & hiệu lực', children: <EventEditor event={event} part="settings" onSaved={saved} /> },
          { key: 'checkin', label: `Check-in (${event.stats?.checked || 0})`, children: <CheckinPanel event={event} onChanged={load} /> },
          { key: 'after', label: 'Sau sự kiện', children: <AfterEventPanel event={event} /> },
        ]}
      />
      <PreviewModal event={event} open={preview} onClose={() => setPreview(false)} />
      <SaveTemplateModal open={savingTpl} event={event} onClose={() => setSavingTpl(false)} />
    </div>
  )
}

export default function EventsPage() {
  const perm = useModulePermission('events')
  const [params, setParams] = useSearchParams()
  const [events, setEvents] = useState(null)
  const [creating, setCreating] = useState(params.get('create') === '1')
  const [q, setQ] = useState('')
  const [tplOpen, setTplOpen] = useState(false)
  const openId = Number(params.get('id')) || null

  const load = useCallback(() => {
    eventApi.list().then(setEvents).catch((err) => {
      setEvents([])
      message.error(getApiErrorMessage(err, 'Không tải được danh sách sự kiện'))
    })
  }, [message])
  useEffect(() => { load() }, [load])

  const open = (id) => setParams(id ? { id: String(id) } : {})
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (events || []).filter((e) => !needle || e.title.toLowerCase().includes(needle))
  }, [events, q])

  if (openId) {
    return <Workspace eventId={openId} onBack={() => open(null)} onDeleted={() => { open(null); load() }} onChanged={load} />
  }

  const view = params.get('view') === 'greetings' ? 'greetings' : 'events'
  const tabs = (
    <Tabs
      activeKey={view}
      onChange={(key) => setParams(key === 'greetings' ? { view: 'greetings' } : {})}
      items={[
        { key: 'events', label: 'Sự kiện & thiệp mời' },
        { key: 'greetings', label: 'Thiệp chúc mừng' },
      ]}
      className="ev-top-tabs"
    />
  )
  if (view === 'greetings') {
    return <div className="ev-page">{tabs}<GreetingsTab /></div>
  }

  return (
    <div className="ev-page">
      {tabs}
      <PageToolbar
        left={<Input.Search allowClear placeholder="Tìm sự kiện" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />}
        right={(
          <>
            <ReloadButton onClick={load} />
            <Button icon={<AppstoreAddOutlined />} onClick={() => setTplOpen(true)}>Mẫu của công ty</Button>
            {perm.canCreate ? <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>Tạo sự kiện</Button> : null}
          </>
        )}
      />
      {events === null ? <Skeleton active paragraph={{ rows: 6 }} /> : shown.length === 0 ? (
        <Empty description={events.length ? 'Không có sự kiện khớp tìm kiếm' : 'Chưa có sự kiện nào. Tạo sự kiện đầu tiên để làm thiệp mời.'}>
          {perm.canCreate && !events.length ? <Button type="primary" onClick={() => setCreating(true)}>Tạo sự kiện</Button> : null}
        </Empty>
      ) : (
        <div className="ev-grid">
          {shown.map((ev) => <EventCard key={ev.id} event={ev} onOpen={open} />)}
        </div>
      )}
      <CreateDrawer
        open={creating}
        onClose={() => { setCreating(false); if (params.get('create')) setParams({}) }}
        onCreated={(ev) => { setCreating(false); load(); setParams({ id: String(ev.id), tab: 'content' }) }}
      />
      <TemplatesDrawer open={tplOpen} onClose={() => setTplOpen(false)} />
    </div>
  )
}
