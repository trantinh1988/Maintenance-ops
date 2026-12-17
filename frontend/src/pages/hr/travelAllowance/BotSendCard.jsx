import { useEffect, useState } from 'react'
import { Button, Card, Select, Spin, Switch, TimePicker, message } from 'antd'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../../utils/api'

const WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật']

/** Cài đặt tự gửi phiếu công tác tuần qua bot (Telegram / Zalo) cho từng nhân viên. */
export default function BotSendCard() {
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.get('/travel-allowance/bot/')
      .then((res) => { setData(res.data); setDraft(res.data) })
      .catch((err) => message.error(getApiErrorMessage(err, 'Không tải được cài đặt gửi phiếu')))
  }, [])

  if (!draft) return <Card title="Gửi phiếu qua bot"><Spin /></Card>
  if (!draft.ready) return <Card title="Gửi phiếu qua bot"><span className="ta-muted">Chưa cập nhật cơ sở dữ liệu (migrate).</span></Card>
  const canEdit = data.can_edit
  const dirty = ['weekly_enabled', 'weekday', 'send_time', 'include_external'].some((k) => draft[k] !== data[k])
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))

  const save = async () => {
    setSaving(true)
    try {
      const res = await api.put('/travel-allowance/bot/', {
        weekly_enabled: draft.weekly_enabled, weekday: draft.weekday,
        send_time: draft.send_time, include_external: draft.include_external,
      })
      setData(res.data)
      setDraft(res.data)
      message.success('Đã lưu cài đặt gửi phiếu')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card
      title="Gửi phiếu qua bot"
      extra={canEdit && <Button type="primary" disabled={!dirty} loading={saving} onClick={save}>Lưu</Button>}
    >
      <p className="ta-muted">
        Mỗi nhân viên nhận ảnh phiếu công tác tuần trước (T2 → CN) của chính mình qua Telegram / Zalo.
        Người chưa liên kết bot sẽ không nhận được. Gửi tay ở tab Phiếu công tác (nút trên từng phiếu hoặc «Gửi tất cả»).
      </p>
      <div className="ta-setting-row">
        <div><div className="ta-setting-label">Tự gửi hằng tuần</div></div>
        <Switch checked={draft.weekly_enabled} disabled={!canEdit} onChange={(v) => set({ weekly_enabled: v })} />
      </div>
      <div className="ta-setting-row">
        <div><div className="ta-setting-label">Ngày gửi</div></div>
        <Select
          value={draft.weekday}
          disabled={!canEdit}
          style={{ width: 190 }}
          options={WEEKDAYS.map((label, value) => ({ value, label }))}
          onChange={(v) => set({ weekday: v })}
        />
      </div>
      <div className="ta-setting-row">
        <div><div className="ta-setting-label">Giờ gửi</div></div>
        <TimePicker
          format="HH:mm"
          allowClear={false}
          disabled={!canEdit}
          value={dayjs(draft.send_time, 'HH:mm')}
          onChange={(v) => v && set({ send_time: v.format('HH:mm') })}
        />
      </div>
      <div className="ta-setting-row">
        <div>
          <div className="ta-setting-label">Gửi cả Đội ngoài</div>
          <div className="ta-muted">Tắt = chỉ đội Kỹ thuật</div>
        </div>
        <Switch checked={draft.include_external} disabled={!canEdit} onChange={(v) => set({ include_external: v })} />
      </div>
      {data.weekly_enabled && data.next_run && (
        <div className="ta-muted">Lần gửi kế tiếp: {dayjs(data.next_run).format('dddd DD/MM/YYYY HH:mm')}</div>
      )}
    </Card>
  )
}
