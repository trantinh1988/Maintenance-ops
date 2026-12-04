import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Checkbox, Empty, List, Modal, Radio, Select, Skeleton, Tag, message } from 'antd'
import { CopyOutlined, SendOutlined } from '@ant-design/icons'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'
import { copyGuestInvite } from './copyInvite'
import { channelSplitText } from '../../../utils/botChannel'

/**
 * Gửi thiệp qua bot (Telegram hoặc Zalo — kênh của từng người) cho nhân sự nội bộ: tất cả / theo phòng ban /
 * các dòng đang chọn. Xem trước (dry_run) mỗi khi đổi lựa chọn; người chưa liên kết bot + khách ngoài → nút Copy lời mời.
 */
export default function SendTelegramModal({ open, event, guests, selectedIds, onClose, onDone }) {
  const departments = useMemo(
    () => [...new Set(guests.filter((g) => g.staff && g.department).map((g) => g.department))].sort(),
    [guests],
  )
  const [mode, setMode] = useState('all')
  const [depts, setDepts] = useState([])
  const [resend, setResend] = useState(false)
  const [plan, setPlan] = useState(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (open) {
      setMode(selectedIds.length ? 'selected' : 'all')
      setDepts([])
      setResend(false)
    }
  }, [open, selectedIds.length])

  const payload = useMemo(() => {
    const body = { resend }
    if (mode === 'selected') body.guest_ids = selectedIds
    if (mode === 'departments') body.departments = depts
    return body
  }, [mode, depts, resend, selectedIds])

  useEffect(() => {
    if (!open) return undefined
    if (mode === 'departments' && !depts.length) { setPlan({ send: 0, already: 0, missing: [], bot_ready: true }); return undefined }
    let alive = true
    setPlan(null)
    eventApi.sendTelegram(event.id, { ...payload, dry_run: true })
      .then((r) => { if (alive) setPlan(r) })
      .catch((err) => { if (alive) { setPlan({ send: 0, already: 0, missing: [] }); message.error(getApiErrorMessage(err, 'Không xem trước được')) } })
    return () => { alive = false }
  }, [open, event.id, payload, mode, depts.length])

  const send = async () => {
    setSending(true)
    try {
      const res = await eventApi.sendTelegram(event.id, payload)
      message.success(`Đang gửi ${res.queued} thiệp qua bot. Cột «Đã gửi» cập nhật sau ít giây.`)
      onDone()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa gửi được'))
    } finally {
      setSending(false)
    }
  }

  const byId = useMemo(() => Object.fromEntries(guests.map((g) => [g.id, g])), [guests])

  return (
    <Modal open={open} onCancel={onClose} title="Gửi thiệp qua bot (Telegram / Zalo)" width={620} destroyOnHidden
      footer={[
        <Button key="c" onClick={onClose}>Đóng</Button>,
        <Button key="s" type="primary" icon={<SendOutlined />} loading={sending} disabled={!plan || !plan.send || plan.bot_ready === false} onClick={send}>
          Gửi {plan?.send || 0} thiệp
        </Button>,
      ]}>
      <div className="ev-send">
        <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} className="ev-send-modes">
          <Radio value="all">Tất cả nhân sự nội bộ</Radio>
          <Radio value="departments">Theo phòng ban</Radio>
          <Radio value="selected" disabled={!selectedIds.length}>Khách đang chọn ({selectedIds.length})</Radio>
        </Radio.Group>
        {mode === 'departments' ? (
          <Select mode="multiple" allowClear placeholder="Chọn phòng ban" value={depts} onChange={setDepts} style={{ width: '100%' }}
            options={departments.map((d) => ({ value: d, label: d }))} />
        ) : null}
        <Checkbox checked={resend} onChange={(e) => setResend(e.target.checked)}>Gửi lại cho người đã nhận</Checkbox>
        {!plan ? <Skeleton active paragraph={{ rows: 2 }} /> : (
          <>
            {plan.bot_ready === false ? <Alert type="warning" showIcon message="Bot nhắn tin đang tắt hoặc chưa có token" description="Bật ở Hệ thống → Bot nhắn tin. Vẫn copy lời mời gửi tay được." /> : null}
            <div className="ev-send-sum">
              <div><b>{plan.send}</b><span>sẽ nhận qua bot{plan.send && channelSplitText(plan.by_channel) ? ` (${channelSplitText(plan.by_channel)})` : ''}</span></div>
              <div><b>{plan.already}</b><span>đã nhận trước đó (bỏ qua)</span></div>
              <div><b>{plan.missing.length}</b><span>chưa nhận được qua bot</span></div>
            </div>
            <p className="ev-hint">Tin gồm lời mời theo tên, thời gian, địa điểm và link thiệp riêng. Khách mở thiệp để xác nhận tham dự.</p>
            {plan.missing.length ? (
              <>
                <div className="ev-field-label">Gửi tay qua Zalo / email</div>
                <List size="small" bordered className="ev-send-missing" dataSource={plan.missing}
                  renderItem={(m) => (
                    <List.Item actions={[<Button key="c" size="small" icon={<CopyOutlined />} onClick={() => copyGuestInvite(byId[m.id] || m, () => onDone(true))}>Copy lời mời</Button>]}>
                      <span>{m.name}</span>
                      <Tag bordered={false} style={{ marginLeft: 8 }}>{m.internal ? 'Chưa liên kết Telegram / Zalo' : 'Khách ngoài'}</Tag>
                    </List.Item>
                  )} />
              </>
            ) : null}
            {!plan.send && !plan.missing.length && !plan.already ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có khách phù hợp" /> : null}
          </>
        )}
      </div>
    </Modal>
  )
}
