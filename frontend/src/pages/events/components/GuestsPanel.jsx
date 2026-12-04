import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, Col, Empty, Form, Input, Modal, Row, Select, Skeleton, Table, Tag, Tooltip, message, Dropdown } from 'antd'
import {
  BellOutlined, CheckCircleOutlined, FileImageOutlined, CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, EyeOutlined, MessageOutlined,
  MoreOutlined, PlusOutlined, PrinterOutlined, QrcodeOutlined, SendOutlined, SettingOutlined, TeamOutlined, UploadOutlined,
} from '@ant-design/icons'
import qrcode from 'qrcode-generator'
import { PageToolbar, ReloadButton, RowActions, StatCards, StatusTag } from '../../../components/ui'
import useModulePermission from '../../../hooks/useModulePermission'
import useIsMobile from '../../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'
import {
  GROUP_LABEL, GROUP_OPTIONS, GUEST_FILTERS, RSVP_META, SALUTATION_OPTIONS,
  filterGuests, fmtDateTime, foldText, guestName, guestStats, rsvpSummary,
} from '../eventModel'
import { copyText } from './copyText'
import { copyGuestInvite } from './copyInvite'
import SendTelegramModal from './SendTelegramModal'
import { channelLabel, isBotChannel } from '../../../utils/botChannel'
import ImportGuestsModal from './ImportGuestsModal'
import NotifySettingsModal from './NotifySettingsModal'
import PrintModal from './PrintModal'
import { exportGuestsExcel } from '../guestExport'

function GuestFormModal({ open, guest, eventId, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) form.setFieldsValue(guest || { salutation: 'Anh', group: 'customer', name: '', title: '', company: '', phone: '', table_no: '', internal_note: '', rsvp: 'pending' })
  }, [open, guest, form])

  const submit = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const saved = guest ? await eventApi.updateGuest(guest.id, values) : await eventApi.createGuest({ ...values, event: eventId })
      message.success(guest ? 'Đã lưu khách mời' : 'Đã thêm khách mời')
      onSaved(saved, !guest)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được khách mời'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} title={guest ? 'Sửa khách mời' : 'Thêm khách mời'} onCancel={onClose} onOk={submit} okText="Lưu" cancelText="Hủy" confirmLoading={saving} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Row gutter={10}>
          <Col span={8}><Form.Item name="salutation" label="Danh xưng"><Select options={SALUTATION_OPTIONS} /></Form.Item></Col>
          <Col span={16}><Form.Item name="name" label="Họ tên" rules={[{ required: true, whitespace: true, message: 'Nhập họ tên' }]}><Input maxLength={150} /></Form.Item></Col>
          <Col span={12}><Form.Item name="title" label="Chức vụ"><Input maxLength={150} /></Form.Item></Col>
          <Col span={12}><Form.Item name="company" label="Công ty"><Input maxLength={200} /></Form.Item></Col>
          <Col span={12}><Form.Item name="group" label="Nhóm"><Select options={GROUP_OPTIONS} /></Form.Item></Col>
          <Col span={12}><Form.Item name="table_no" label="Số bàn / xe · phòng"><Input maxLength={20} /></Form.Item></Col>
          <Col span={12}><Form.Item name="phone" label="Số điện thoại"><Input maxLength={30} /></Form.Item></Col>
          {guest ? (
            <Col span={12}>
              <Form.Item name="rsvp" label="Phản hồi" tooltip="Sửa thay khi khách báo qua điện thoại">
                <Select options={Object.entries(RSVP_META).map(([value, m]) => ({ value, label: m.label }))} />
              </Form.Item>
            </Col>
          ) : null}
          <Col span={24}><Form.Item name="internal_note" label="Ghi chú nội bộ (khách không thấy)"><Input maxLength={300} /></Form.Item></Col>
        </Row>
      </Form>
    </Modal>
  )
}

function StaffModal({ open, eventId, existing, onClose, onAdded }) {
  const [options, setOptions] = useState(null)
  const [selected, setSelected] = useState([])
  const [dept, setDept] = useState([])
  const [q, setQ] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setSelected([])
    setDept([])
    setQ('')
    eventApi.staffOptions().then(setOptions).catch((err) => { setOptions([]); message.error(getApiErrorMessage(err, 'Không tải được danh sách nhân sự')) })
  }, [open, message])

  const departments = useMemo(() => [...new Set((options || []).map((o) => o.department).filter(Boolean))].sort(), [options])
  const remaining = useMemo(() => (options || []).filter((o) => !existing.has(o.id)), [options, existing])
  const shown = useMemo(() => {
    const needle = foldText(q).trim()
    return remaining.filter((o) => (!dept.length || dept.includes(o.department)) && (!needle || foldText(`${o.name} ${o.department}`).includes(needle)))
  }, [remaining, dept, q])

  const add = async (payload) => {
    setSaving(true)
    try {
      const res = await eventApi.addStaff(eventId, payload)
      message.success(res.created ? `Đã thêm ${res.created} nhân sự` : 'Không có ai mới để thêm')
      onAdded()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa thêm được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onCancel={onClose} title="Thêm nhân sự nội bộ" width={640} destroyOnHidden
      footer={[
        <Button key="all" onClick={() => add({ all: true })} loading={saving} disabled={!remaining.length}>Thêm tất cả ({remaining.length})</Button>,
        <Button key="sel" type="primary" onClick={() => add({ staff_ids: selected })} loading={saving} disabled={!selected.length}>Thêm {selected.length} người đã chọn</Button>,
      ]}>
      {options === null ? <Skeleton active /> : (
        <>
          <p className="ev-hint">Chỉ nhân viên đang làm. Người đã có trong danh sách khách được bỏ qua. Nhãn Telegram / Zalo cho biết ai nhận được thiệp qua bot (giai đoạn sau).</p>
          <div className="ev-staff-filters">
            <Input.Search allowClear placeholder="Tìm tên" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select mode="multiple" allowClear placeholder="Phòng ban" value={dept} onChange={setDept} options={departments.map((d) => ({ value: d, label: d }))} style={{ minWidth: 200 }} />
          </div>
          <div className="ev-staff-bar">
            <Checkbox
              checked={shown.length > 0 && shown.every((o) => selected.includes(o.id))}
              indeterminate={shown.some((o) => selected.includes(o.id)) && !shown.every((o) => selected.includes(o.id))}
              onChange={(e) => setSelected(e.target.checked ? [...new Set([...selected, ...shown.map((o) => o.id)])] : selected.filter((id) => !shown.some((o) => o.id === id)))}
            >Chọn {shown.length} người đang hiện</Checkbox>
          </div>
          <div className="ev-staff-list">
            {shown.map((o) => (
              <label key={o.id} className="ev-staff-item">
                <Checkbox checked={selected.includes(o.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, o.id] : selected.filter((id) => id !== o.id))} />
                <span className="ev-staff-name">{o.name}<small>{o.department || 'Chưa có phòng ban'}</small></span>
                {o.telegram_linked ? <Tag color="blue" bordered={false}>{channelLabel(o.channel) || 'Telegram'}</Tag> : null}
              </label>
            ))}
            {!shown.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={remaining.length ? 'Không có ai khớp bộ lọc' : 'Mọi nhân sự đã có trong danh sách'} /> : null}
          </div>
        </>
      )}
    </Modal>
  )
}

function QrModal({ guest, onClose }) {
  const svg = useMemo(() => {
    if (!guest) return ''
    const q = qrcode(0, 'H')
    q.addData(guest.url)
    q.make()
    return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true })
  }, [guest])
  return (
    <Modal open={Boolean(guest)} onCancel={onClose} footer={null} title={guest ? `Mã QR · ${guestName(guest)}` : ''} width={360}>
      {guest ? (
        <div className="ev-qr">
          {/* SVG do thư viện QR tạo từ link của khách — không chứa nội dung người dùng nhập */}
          <div className="ev-qr-box" dangerouslySetInnerHTML={{ __html: svg }} />
          <code>{guest.url}</code>
          <p className="ev-hint">Chụp màn hình để gửi kèm. Ảnh thiệp có QR: «Tải ảnh thiệp (JPG)» trên dòng khách; in hàng loạt ở nút Thêm → In thiệp.</p>
        </div>
      ) : null}
    </Modal>
  )
}

export default function GuestsPanel({ event, onChanged }) {
  const perm = useModulePermission('events')
  const isMobile = useIsMobile()
  const [guests, setGuests] = useState(null)
  const [filters, setFilters] = useState({ kpi: 'all', group: 'all', q: '' })
  const [editing, setEditing] = useState(undefined)
  const [staffOpen, setStaffOpen] = useState(false)
  const [qrGuest, setQrGuest] = useState(null)
  const [previewToken, setPreviewToken] = useState(null)
  const [selected, setSelected] = useState([])
  const [dialog, setDialog] = useState(null) // send | import | notify | print | image
  const [imageGuest, setImageGuest] = useState(null)
  const [pendingRemind, setPendingRemind] = useState(null)

  const load = useCallback(() => {
    eventApi.guests(event.id).then(setGuests).catch((err) => { setGuests([]); message.error(getApiErrorMessage(err, 'Không tải được khách mời')) })
  }, [event.id, message])
  useEffect(() => { load() }, [load])

  const refresh = () => { load(); onChanged?.() }
  // Gửi Telegram chạy nền: tải lại vài lần để cột «Đã gửi» cập nhật
  const refreshAfterSend = () => { refresh(); [2500, 7000, 15000].forEach((ms) => setTimeout(load, ms)) }
  useEffect(() => {
    if (!perm.canEdit) return
    eventApi.remind(event.id, { dry_run: true }).then((r) => setPendingRemind(r.count)).catch(() => setPendingRemind(null))
  }, [event.id, guests, perm.canEdit])
  const remindNow = () => {
    Modal.confirm({
      title: `Nhắc ${pendingRemind} người chưa xác nhận?`,
      content: 'Gửi tin nhắc xác nhận tham dự qua bot (Telegram / Zalo) cho nhân sự nội bộ chưa trả lời.',
      okText: 'Gửi nhắc', cancelText: 'Hủy',
      onOk: async () => {
        try {
          const r = await eventApi.remind(event.id)
          message.success(`Đã nhắc ${r.sent} người`)
          load()
        } catch (err) {
          message.error(getApiErrorMessage(err, 'Chưa gửi được'))
        }
      },
    })
  }
  const exportExcel = async () => {
    try {
      const r = await exportGuestsExcel(event, shown)
      if (r?.ok === false) message.info('Không có khách để xuất')
    } catch (err) {
      message.error(err?.message || 'Chưa xuất được')
    }
  }
  const stats = useMemo(() => guestStats(guests || []), [guests])
  const shown = useMemo(() => filterGuests(guests || [], filters), [guests, filters])
  const existingStaff = useMemo(() => new Set((guests || []).map((g) => g.staff).filter(Boolean)), [guests])

  // Lấy sẵn token xem thử để bấm «Xem thử» mở tab mới ngay trong cú bấm (trình duyệt chặn tab mở sau await)
  useEffect(() => {
    eventApi.previewLink(event.id).then((r) => setPreviewToken(r.token)).catch(() => setPreviewToken(null))
  }, [event.id])
  const previewGuest = (g) => {
    if (!previewToken) {
      message.info('Đang chuẩn bị link xem thử, thử lại sau giây lát')
      return
    }
    window.open(`${g.url}?preview=${encodeURIComponent(previewToken)}`, '_blank', 'noopener')
  }
  const toggleCheckin = async (g) => {
    try {
      const next = await eventApi.checkin(g.id, Boolean(g.checkin_at))
      setGuests((list) => list.map((x) => (x.id === next.id ? next : x)))
      message.success(next.checkin_at ? `Đã check-in ${guestName(next)}` : 'Đã hủy check-in')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa check-in được'))
    }
  }
  const remove = async (g) => {
    try {
      await eventApi.removeGuest(g.id)
      message.success('Đã xóa khách mời. Link riêng của khách ngừng hoạt động.')
      refresh()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được'))
    }
  }

  const actions = (g) => [
    { key: 'invite', label: 'Copy lời mời (Zalo / email)', icon: <MessageOutlined />, onClick: () => copyGuestInvite(g, load), hidden: !perm.canEdit },
    { key: 'copy', label: 'Copy link riêng', icon: <CopyOutlined />, onClick: () => copyText(g.url, message, 'link của khách') },
    { key: 'qr', label: 'Mã QR', icon: <QrcodeOutlined />, onClick: () => setQrGuest(g) },
    { key: 'image', label: 'Tải ảnh thiệp (JPG)', icon: <FileImageOutlined />, onClick: () => setImageGuest(g) },
    { key: 'view', label: 'Xem thử thiệp của khách', icon: <EyeOutlined />, onClick: () => previewGuest(g) },
    { key: 'checkin', label: g.checkin_at ? 'Hủy check-in' : 'Check-in', icon: <CheckCircleOutlined />, tone: 'success', onClick: () => toggleCheckin(g), hidden: !perm.canEdit || g.rsvp === 'no' },
    { key: 'edit', label: 'Sửa', icon: <EditOutlined />, onClick: () => setEditing(g), hidden: !perm.canEdit },
    { key: 'del', label: 'Xóa', icon: <DeleteOutlined />, danger: true, confirm: `Xóa ${guestName(g)} khỏi danh sách?`, description: 'Link riêng của khách ngừng hoạt động.', onClick: () => remove(g), hidden: !perm.canDelete },
  ]

  const rsvpCell = (g) => {
    const meta = RSVP_META[g.rsvp] || RSVP_META.pending
    const tone = g.rsvp === 'pending' && g.first_viewed_at ? 'warning' : meta.tone
    return (
      <div>
        <StatusTag tone={tone}>{g.rsvp === 'pending' && g.first_viewed_at ? 'Đã xem, chưa trả lời' : meta.label}</StatusTag>
        {rsvpSummary(g) ? <div className="ev-sub">{rsvpSummary(g)}</div> : null}
        {g.rsvp_note ? <div className="ev-sub">“{g.rsvp_note}”</div> : null}
      </div>
    )
  }

  const sentCell = (g) => {
    if (g.send_status === 'queued' || g.send_status === 'sending') return <StatusTag tone="info">Đang gửi…</StatusTag>
    if (g.send_status === 'failed') {
      return <Tooltip title={g.send_error}><StatusTag tone="danger">Gửi lỗi</StatusTag><div className="ev-sub">{g.send_error?.slice(0, 40)}</div></Tooltip>
    }
    if (!g.sent_at) return <span className="ev-sub">{g.staff && !g.staff_telegram ? 'Chưa liên kết Telegram / Zalo' : 'Chưa gửi'}</span>
    return (
      <div>
        <StatusTag tone={isBotChannel(g.sent_channel) ? 'success' : 'neutral'}>{channelLabel(g.sent_channel) || 'Gửi tay'}</StatusTag>
        <div className="ev-sub">{fmtDateTime(g.sent_at)}{g.reminded_rsvp_at ? ' · đã nhắc' : ''}</div>
      </div>
    )
  }

  const columns = [
    { title: 'Khách mời', key: 'name', render: (_, g) => (<div><b>{guestName(g)}</b><div className="ev-sub">{[g.title, g.company].filter(Boolean).join(' · ')}</div>{g.internal_note ? <div className="ev-sub ev-note">{g.internal_note}</div> : null}</div>) },
    { title: 'Nhóm', dataIndex: 'group', width: 110, render: (v) => <Tag bordered={false} color={v === 'vip' ? 'gold' : undefined}>{GROUP_LABEL[v] || v}</Tag> },
    { title: 'Bàn', dataIndex: 'table_no', width: 80, render: (v) => v || '—' },
    { title: 'Đã gửi', key: 'sent', width: 150, render: (_, g) => sentCell(g) },
    { title: 'Thiệp', key: 'view', width: 150, render: (_, g) => (g.first_viewed_at ? <span className="ev-sub">Đã xem {fmtDateTime(g.first_viewed_at)}{g.view_count > 1 ? ` · ${g.view_count} lần` : ''}</span> : <span className="ev-sub">Chưa mở</span>) },
    { title: 'Phản hồi', key: 'rsvp', width: 220, render: (_, g) => rsvpCell(g) },
    { title: 'Check-in', key: 'checkin', width: 120, render: (_, g) => (g.checkin_at ? <StatusTag tone="success">{fmtDateTime(g.checkin_at).slice(0, 5)}</StatusTag> : <span className="ev-sub">—</span>) },
    { title: '', key: 'act', width: 130, fixed: isMobile ? undefined : 'right', render: (_, g) => <RowActions actions={actions(g)} /> },
  ]

  return (
    <div className="ev-guests">
      <StatCards
        activeKey={filters.kpi}
        onItemClick={(key) => setFilters((f) => ({ ...f, kpi: f.kpi === key && key !== 'all' ? 'all' : key }))}
        items={GUEST_FILTERS.map((f) => ({
          key: f.key, label: f.label, value: stats[f.key] || 0,
          tone: { yes: 'success', no: 'danger', pending: 'warning', viewed: 'info', checked: 'accent' }[f.key] || 'neutral',
          hint: f.key === 'yes' ? `${stats.people} người dự kiến` : f.key === 'viewed' && stats.all ? `${Math.round((stats.viewed / stats.all) * 100)}%` : undefined,
        }))}
      />
      <PageToolbar
        left={(
          <>
            <Input.Search allowClear placeholder="Tìm tên, chức vụ, công ty, bàn" value={filters.q} onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))} style={{ maxWidth: 280 }} />
            <Select value={filters.group} onChange={(group) => setFilters((f) => ({ ...f, group }))} style={{ width: 150 }}
              options={[{ value: 'all', label: 'Mọi nhóm' }, ...GROUP_OPTIONS]} />
          </>
        )}
        right={(
          <>
            <ReloadButton onClick={load} />
            {perm.canEdit && pendingRemind ? <Button icon={<BellOutlined />} onClick={remindNow}>Nhắc {pendingRemind} người</Button> : null}
            {perm.canEdit ? <Button icon={<SendOutlined />} onClick={() => setDialog('send')}>Gửi qua bot{selected.length ? ` (${selected.length})` : ''}</Button> : null}
            <Dropdown menu={{ items: [
              { key: 'print', icon: <PrinterOutlined />, label: `In thiệp / PDF${selected.length ? ` (${selected.length} đang chọn)` : ''}`, onClick: () => setDialog('print') },
              { key: 'image', icon: <FileImageOutlined />, label: `Xuất ảnh thiệp JPG${selected.length ? ` (${selected.length} đang chọn)` : ''}`, onClick: () => setDialog('image') },
              perm.canEdit && { key: 'import', icon: <UploadOutlined />, label: 'Nhập khách từ Excel', onClick: () => setDialog('import') },
              { key: 'export', icon: <DownloadOutlined />, label: `Xuất Excel (${shown.length} khách)`, onClick: exportExcel },
              perm.canEdit && { key: 'notify', icon: <SettingOutlined />, label: 'Cài đặt gửi & nhắc', onClick: () => setDialog('notify') },
            ].filter(Boolean) }}>
              <Button icon={<MoreOutlined />}>Thêm</Button>
            </Dropdown>
            {perm.canEdit ? <Button icon={<TeamOutlined />} onClick={() => setStaffOpen(true)}>Thêm nhân sự</Button> : null}
            {perm.canEdit ? <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing(null)}>Thêm khách</Button> : null}
          </>
        )}
      />
      {guests === null ? <Skeleton active paragraph={{ rows: 6 }} /> : isMobile ? (
        <div className="ev-guest-cards">
          {shown.map((g) => (
            <div key={g.id} className="ev-guest-card">
              <div className="ev-guest-top"><div><b>{guestName(g)}</b><div className="ev-sub">{[g.title, g.company].filter(Boolean).join(' · ')}</div></div><span className="ev-sub">{g.table_no ? `Bàn ${g.table_no}` : ''}</span></div>
              <div className="ev-guest-tags"><Tag bordered={false}>{GROUP_LABEL[g.group]}</Tag>{rsvpCell(g)}{g.checkin_at ? <StatusTag tone="success">Đã vào {fmtDateTime(g.checkin_at).slice(0, 5)}</StatusTag> : null}</div>
              <div className="ev-sub">{g.first_viewed_at ? `Đã xem thiệp ${fmtDateTime(g.first_viewed_at)}` : 'Chưa mở thiệp'}</div>
              <div>{sentCell(g)}</div>
              <RowActions actions={actions(g)} max={4} />
            </div>
          ))}
          {!shown.length ? <Empty description={guests.length ? 'Không có khách khớp bộ lọc' : 'Chưa có khách mời'} /> : null}
        </div>
      ) : (
        <Table rowKey="id" size="middle" columns={columns} dataSource={shown} scroll={{ x: 1130 }}
          rowSelection={perm.canEdit ? { selectedRowKeys: selected, onChange: setSelected, preserveSelectedRowKeys: true } : undefined}
          pagination={shown.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
          locale={{ emptyText: guests.length ? 'Không có khách khớp bộ lọc' : 'Chưa có khách mời. Bấm «Thêm khách» hoặc «Thêm nhân sự».' }} />
      )}
      <p className="ev-hint">Mỗi khách có link + QR riêng: copy để gửi Zalo / email, hoặc in lên thiệp. <Tooltip title="Link riêng chào đúng tên khách và cho khách xác nhận tham dự. Link chung (nút trên đầu trang) chỉ để xem.">Link riêng khác link chung thế nào?</Tooltip></p>
      <GuestFormModal open={editing !== undefined} guest={editing} eventId={event.id} onClose={() => setEditing(undefined)}
        onSaved={(saved, created) => { setEditing(undefined); if (created) refresh(); else { setGuests((list) => list.map((x) => (x.id === saved.id ? saved : x))); onChanged?.() } }} />
      <StaffModal open={staffOpen} eventId={event.id} existing={existingStaff} onClose={() => setStaffOpen(false)} onAdded={() => { setStaffOpen(false); refresh() }} />
      <QrModal guest={qrGuest} onClose={() => setQrGuest(null)} />
      <SendTelegramModal open={dialog === 'send'} event={event} guests={guests || []} selectedIds={selected}
        onClose={() => setDialog(null)} onDone={(keepOpen) => { if (!keepOpen) { setDialog(null); setSelected([]) } refreshAfterSend() }} />
      <PrintModal open={dialog === 'print' || dialog === 'image'} initialFormat={dialog === 'image' ? 'image' : 'print'}
        event={event} guests={guests || []} selectedIds={selected} onClose={() => setDialog(null)} />
      <PrintModal open={Boolean(imageGuest)} initialFormat="image" onlyGuest={imageGuest}
        event={event} guests={guests || []} selectedIds={[]} onClose={() => setImageGuest(null)} />
      <ImportGuestsModal open={dialog === 'import'} event={event} onClose={() => setDialog(null)} onDone={() => { setDialog(null); refresh() }} />
      <NotifySettingsModal open={dialog === 'notify'} event={event} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); onChanged?.() }} />
    </div>
  )
}
