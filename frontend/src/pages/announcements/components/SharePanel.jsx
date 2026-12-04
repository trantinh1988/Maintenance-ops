// Khối «Gửi & chia sẻ» của trình soạn (GĐ3): link công khai cho khách, lời nhắn, gửi nhân viên qua bot (Telegram / Zalo).
import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Checkbox, Drawer, Empty, Input, Modal, Radio, Select, Space, Switch, Table, message } from 'antd'
import { CopyOutlined, ExportOutlined, SendOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { FormSection, StatusTag } from '../../../components/ui'
import useIsMobile from '../../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../../utils/api'
import { SEND_STATUS, announceApi } from '../announceModel'
import { channelLabel, channelSplitText } from '../../../utils/botChannel'

/** Copy chữ; trình duyệt chặn clipboard (http, app cũ) → hộp có sẵn chữ để tự chọn. */
export async function copyLong(text, label) {
  try {
    await navigator.clipboard.writeText(text)
    message.success(`Đã copy ${label}`)
  } catch {
    Modal.info({
      title: `Copy ${label}`,
      width: 520,
      content: <Input.TextArea readOnly value={text} autoSize={{ minRows: 4, maxRows: 12 }} onFocus={(e) => e.target.select()} autoFocus />,
      okText: 'Đóng',
    })
  }
}

const fmtTime = (v) => (v ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(v)) : '')

function SendsDrawer({ id, open, onClose }) {
  const isMobile = useIsMobile()
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!open) return undefined
    let alive = true
    const load = () => announceApi.sends(id).then((d) => { if (alive) setData(d) }).catch(() => {})
    load()
    const timer = setInterval(load, 4000) // lượt gửi chạy nền — cập nhật trạng thái
    return () => { alive = false; clearInterval(timer) }
  }, [id, open])
  const columns = [
    { title: 'Nhân viên', dataIndex: ['person', 'name'], render: (v, r) => <><b>{v}</b>{r.person.department ? <div className="ann-law">{r.person.department}</div> : null}</> },
    { title: 'Trạng thái', dataIndex: 'status', width: 120, render: (v) => <StatusTag tone={SEND_STATUS[v]?.tone}>{SEND_STATUS[v]?.label || v}</StatusTag> },
    { title: 'Kênh', dataIndex: 'channel', width: 90, render: (v, r) => channelLabel(v) || (r.status === 'sent' ? 'Telegram' : '') },
    { title: 'Gửi lúc / lỗi', key: 'at', render: (_, r) => r.error || fmtTime(r.sent_at) },
  ]
  return (
    <Drawer open={open} onClose={onClose} title="Trạng thái gửi nhân viên" width={isMobile ? '100%' : 640} destroyOnHidden>
      {data && !data.items.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa gửi cho ai" /> : (
        <Table size="small" rowKey="id" loading={!data} columns={columns} dataSource={data?.items || []} pagination={{ pageSize: 50, hideOnSinglePage: true }} scroll={{ x: 480 }} />
      )}
    </Drawer>
  )
}

function SendTelegramModal({ id, open, onClose, beforeSend, onSent }) {
  const [mode, setMode] = useState('all')
  const [departments, setDepartments] = useState([])
  const [deptOptions, setDeptOptions] = useState([])
  const [people, setPeople] = useState([])
  const [peopleOptions, setPeopleOptions] = useState([])
  const [resend, setResend] = useState(false)
  const [plan, setPlan] = useState(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (!open) return
    announceApi.departments().then(setDeptOptions).catch(() => setDeptOptions([]))
    announceApi.sendPlan(id, { resend: true }).then((p) => {
      const all = [...p.send, ...p.already, ...p.missing].sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      setPeopleOptions(all.map((x) => ({ value: x.id, label: x.department ? `${x.name} · ${x.department}` : x.name })))
    }).catch(() => setPeopleOptions([]))
  }, [open, id])

  const payload = useMemo(() => {
    const out = { resend }
    if (mode === 'dept') out.departments = departments
    if (mode === 'people') out.person_ids = people
    return out
  }, [mode, departments, people, resend])

  useEffect(() => {
    if (!open) return undefined
    if ((mode === 'dept' && !departments.length) || (mode === 'people' && !people.length)) { setPlan(null); return undefined }
    let alive = true
    const timer = setTimeout(() => {
      announceApi.sendPlan(id, payload).then((p) => { if (alive) setPlan(p) }).catch(() => { if (alive) setPlan(null) })
    }, 200)
    return () => { alive = false; clearTimeout(timer) }
  }, [open, id, payload, mode, departments.length, people.length])

  const submit = async () => {
    setSending(true)
    try {
      await beforeSend()
      const res = await announceApi.sendTelegram(id, payload)
      message.success(`Đang gửi cho ${res.queued} người${res.missing ? ` · ${res.missing} chưa liên kết Telegram / Zalo` : ''}`)
      onSent()
    } catch (err) {
      message.error(getApiErrorMessage(err, err?.message || 'Chưa gửi được'))
    } finally {
      setSending(false)
    }
  }

  const count = plan?.send?.length || 0
  return (
    <Modal
      open={open} onCancel={onClose} title="Gửi nhân viên qua bot (Telegram / Zalo)" destroyOnHidden
      okText={count ? `Gửi ${count} người` : 'Gửi'} cancelText="Hủy" onOk={submit} confirmLoading={sending}
      okButtonProps={{ disabled: !count || plan?.bot_ready === false, icon: <SendOutlined /> }}
    >
      <p className="ann-modal-hint">Mỗi người nhận ảnh poster bản nhân viên kèm ngày nghỉ, ngày đi làm lại và người trực. Ảnh được dựng lại từ nội dung đang hiện trước khi gửi.</p>
      {plan?.bot_ready === false ? <Alert type="warning" showIcon className="ann-hint" message="Bot nhắn tin đang tắt hoặc chưa cấu hình (Hệ thống → Bot nhắn tin)." /> : null}
      <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} className="ann-send-mode">
        <Radio value="all">Tất cả nhân viên đang làm</Radio>
        <Radio value="dept">Theo phòng ban</Radio>
        <Radio value="people">Chọn người</Radio>
      </Radio.Group>
      {mode === 'dept' ? <Select mode="multiple" allowClear placeholder="Chọn phòng ban" value={departments} onChange={setDepartments} options={deptOptions.map((d) => ({ value: d, label: d }))} style={{ width: '100%' }} /> : null}
      {mode === 'people' ? <Select mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="Chọn nhân viên" value={people} onChange={setPeople} options={peopleOptions} style={{ width: '100%' }} /> : null}
      <Checkbox checked={resend} onChange={(e) => setResend(e.target.checked)} className="ann-gap">Gửi lại cho người đã nhận</Checkbox>
      {plan ? (
        <div className="ann-plan">
          <div><b>{plan.send.length}</b> người sẽ nhận{channelSplitText(plan.by_channel) ? ` (${channelSplitText(plan.by_channel)})` : ''}</div>
          {plan.by_channel?.zalo && plan.zalo_photo === false ? <div className="ann-law">Zalo chỉ nhận được chữ (ngày nghỉ, đi làm lại, người trực): tên miền sự kiện chưa dùng https nên không gửi được ảnh.</div> : null}
          {plan.already.length ? <div>{plan.already.length} người đã nhận (bỏ qua)</div> : null}
          {plan.missing.length ? (
            <details>
              <summary>{plan.missing.length} người chưa liên kết Telegram / Zalo</summary>
              <div className="ann-law">{plan.missing.map((p) => p.name).join(', ')}</div>
            </details>
          ) : null}
        </div>
      ) : null}
    </Modal>
  )
}

/**
 * share = { is_public, public_url, send_stats }; ensureImages() dựng + tải ảnh poster mới nhất lên máy chủ.
 */
export default function SharePanel({ id, canEdit, share, onShareChange, ensureImages }) {
  const [busy, setBusy] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)
  const [sendsOpen, setSendsOpen] = useState(false)
  const stats = share.send_stats || {}

  const toggle = async (on) => {
    setBusy(true)
    try {
      if (on) await ensureImages()
      const res = await announceApi.share(id, on)
      onShareChange({ ...share, ...res })
      message.success(on ? 'Đã bật link công khai' : 'Đã tắt link — khách mở link sẽ thấy «không tồn tại»')
    } catch (err) {
      message.error(getApiErrorMessage(err, err?.message || 'Chưa đổi được link'))
    } finally {
      setBusy(false)
    }
  }

  const copyMessage = async () => {
    try {
      await copyLong(await announceApi.shareText(id), 'lời nhắn')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lấy được lời nhắn'))
    }
  }

  const refreshStats = () => announceApi.sends(id).then((d) => onShareChange({ ...share, send_stats: d.stats })).catch(() => {})

  if (!id) {
    return (
      <FormSection title="Gửi & chia sẻ">
        <div className="ann-law">Tạo thông báo trước, rồi gửi nhân viên qua bot (Telegram / Zalo) hoặc bật link cho khách hàng.</div>
      </FormSection>
    )
  }

  return (
    <FormSection title="Gửi & chia sẻ">
      <div className="ann-share-row">
        <div className="ann-share-text">
          <b>Link công khai cho khách hàng</b>
          <span>Trang có ảnh poster bản khách hàng, hotline, nút tải ảnh; dán vào Zalo / Facebook sẽ hiện ảnh xem trước.</span>
        </div>
        <Switch checked={share.is_public} loading={busy} disabled={!canEdit} onChange={toggle} aria-label="Link công khai" />
      </div>
      {share.is_public && share.public_url ? (
        <div className="ann-share-link">
          <Input readOnly value={share.public_url} onFocus={(e) => e.target.select()} />
          <Space wrap>
            <Button icon={<CopyOutlined />} onClick={() => copyLong(share.public_url, 'link')}>Copy link</Button>
            <Button icon={<ExportOutlined />} href={share.public_url} target="_blank" rel="noopener noreferrer">Mở</Button>
          </Space>
        </div>
      ) : null}
      <Button icon={<CopyOutlined />} onClick={copyMessage} className="ann-gap">Copy lời nhắn cho khách</Button>

      <div className="ann-share-row ann-share-sep">
        <div className="ann-share-text">
          <b>Gửi nhân viên qua bot (Telegram / Zalo)</b>
          <span>
            {stats.sent || stats.failed || stats.queued
              ? [stats.sent ? `Đã gửi ${stats.sent}` : '', stats.queued ? `đang chờ ${stats.queued}` : '', stats.failed ? `lỗi ${stats.failed}` : ''].filter(Boolean).join(' · ')
              : 'Chưa gửi cho ai.'}
          </span>
        </div>
        <Space wrap>
          {stats.sent || stats.failed || stats.queued ? <Button icon={<UnorderedListOutlined />} onClick={() => setSendsOpen(true)}>Trạng thái</Button> : null}
          {canEdit ? <Button type="primary" ghost icon={<SendOutlined />} onClick={() => setSendOpen(true)}>Gửi qua bot…</Button> : null}
        </Space>
      </div>
      <SendTelegramModal
        id={id} open={sendOpen} onClose={() => setSendOpen(false)} beforeSend={ensureImages}
        onSent={() => { setSendOpen(false); setSendsOpen(true); setTimeout(refreshStats, 1500) }}
      />
      <SendsDrawer id={id} open={sendsOpen} onClose={() => { setSendsOpen(false); refreshStats() }} />
    </FormSection>
  )
}
