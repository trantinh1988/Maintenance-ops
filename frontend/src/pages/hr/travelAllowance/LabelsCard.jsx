import { useEffect, useState } from 'react'
import { Button, Card, Input, Spin, message } from 'antd'
import api, { getApiErrorMessage } from '../../../utils/api'

const ITEMS = [
  { key: 'site_pc', hint: 'Phụ cấp làm ở công trình xe máy theo buổi' },
  { key: 'lunch', hint: 'Đi cả ngày, công trình xa' },
  { key: 'night_pc', hint: 'Tăng ca sau giờ hết ca chiều' },
  { key: 'night_meal', hint: 'Tăng ca đêm, hôm sau nghỉ bù' },
]

/** Đổi tên các mục phụ cấp (hiện trên phiếu, bảng tổng hợp, file xuất và ảnh gửi qua bot). */
export default function LabelsCard() {
  const [data, setData] = useState(null)
  const [draft, setDraft] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.get('/travel-allowance/labels/')
      .then((res) => { setData(res.data); setDraft(res.data.labels) })
      .catch((err) => message.error(getApiErrorMessage(err, 'Không tải được tên mục')))
  }, [])

  if (!data) return <Card title="Tên các mục phụ cấp"><Spin /></Card>
  const dirty = ITEMS.some((it) => (draft[it.key] || '') !== (data.labels[it.key] || ''))

  const save = async () => {
    setSaving(true)
    try {
      const res = await api.put('/travel-allowance/labels/', { labels: draft })
      setData(res.data)
      setDraft(res.data.labels)
      message.success('Đã lưu tên mục')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card
      title="Tên các mục phụ cấp"
      extra={data.can_edit && <Button type="primary" disabled={!dirty} loading={saving} onClick={save}>Lưu</Button>}
    >
      <p className="ta-muted">Tên mới hiện trên phiếu công tác, bảng tổng hợp, file xuất và ảnh gửi qua bot. Để trống = tên mặc định.</p>
      {ITEMS.map((it) => (
        <div key={it.key} className="ta-setting-row">
          <div>
            <div className="ta-setting-label">{data.defaults[it.key]}</div>
            <div className="ta-muted">{it.hint}</div>
          </div>
          <Input
            value={draft[it.key] || ''}
            placeholder={data.defaults[it.key]}
            maxLength={40}
            disabled={!data.can_edit}
            style={{ width: 220 }}
            onChange={(e) => setDraft((d) => ({ ...d, [it.key]: e.target.value }))}
          />
        </div>
      ))}
    </Card>
  )
}
