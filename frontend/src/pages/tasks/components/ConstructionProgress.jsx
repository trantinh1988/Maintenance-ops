import { useEffect, useState } from 'react'
import { Button, InputNumber, message, Popconfirm, Spin, Tooltip } from 'antd'
import dayjs from 'dayjs'
import HintIcon from '../../../components/ui/HintIcon'
import { fetchConstructionProgress, saveConstructionProgress } from '../api'

const QUICK_STEPS = [25, 50, 75, 100]

// Nút % nhanh: +10 đứng đầu, rồi các mốc lớn hơn số hiện tại (giảm % thì gõ vào ô) — cùng cách thẻ Công việc dự án
const quickValues = (current) => {
  const now = Number(current) || 0
  const steps = QUICK_STEPS.filter((v) => v > now && v !== now + 10)
  return now + 10 <= 100 ? [now + 10, ...steps] : steps
}

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

const updateLine = (data) => {
  if (!data?.updated_at) return ''
  const at = dayjs(data.updated_at)
  if (!at.isValid()) return ''
  const when = at.isSame(dayjs(), 'day') ? at.format('HH:mm') : at.format('HH:mm DD/MM')
  return `Cập nhật ${when}${data.updated_by_name ? ` · ${data.updated_by_name}` : ''}`
}

/**
 * % tiến độ Hạng mục nhỏ trên Bảng công việc (người dùng chốt 2026-12-09): một số % cho cả hạng mục,
 * người phụ trách nhập hôm nay (ô tự do + nút nhanh), vạch «KH hôm nay» theo ngày bắt đầu → kết thúc.
 * 100% không tự hoàn thành — vẫn bấm «Xác nhận hoàn thành». Trang Hạng mục nhỏ đọc lại số này.
 */
export default function ConstructionProgress({ workId, onChanged }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    fetchConstructionProgress(workId)
      .then((next) => { if (alive) { setData(next); setDraft(next.percent ?? 0) } })
      .catch(() => { if (alive) setData(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [workId])

  if (loading) return <section className="task-drawer__section"><Spin size="small" /></section>
  if (!data) return null

  const now = data.percent ?? 0
  const planned = data.planned
  const late = planned !== null && planned !== undefined && now < planned - 5
  const prevStatus = data.status

  const save = async (value) => {
    const next = Math.min(100, Math.max(0, Math.round(Number(value))))
    if (Number.isNaN(next) || next === now) { setDraft(now); return }
    setBusy(true)
    try {
      const saved = await saveConstructionProgress(workId, next)
      setData(saved)
      setDraft(saved.percent ?? 0)
      message.success(`Đã lưu ${saved.percent}%`)
      if (saved.status !== prevStatus && onChanged) onChanged()
    } catch (err) {
      setDraft(now)
      message.error(errorText(err, 'Không lưu được %.'))
    } finally {
      setBusy(false)
    }
  }

  const last = updateLine(data)
  const today = data.history?.[0]?.work_date === data.today ? data.history[0] : null

  return (
    <section className="task-drawer__section">
      <div className="task-drawer__label">
        Tiến độ hạng mục{' '}
        <HintIcon
          title="% tiến độ"
          text="Người phụ trách cập nhật hằng ngày — quản lý xem cùng số này ở trang Hạng mục nhỏ. Vạch đứng trên thanh = kế hoạch tới hôm nay (theo ngày bắt đầu → kết thúc). 100% chưa phải hoàn thành: vẫn bấm «Xác nhận hoàn thành»."
        />
      </div>
      <div className="task-pdl__item">
        <div className="task-pdl__title">
          <div className="task-pdl__titletext">
            {data.percent === null || data.percent === undefined
              ? <span className="task-muted">Chưa cập nhật %</span>
              : <span className="task-muted">{last}</span>}
          </div>
          <strong className="task-pdl__now">{now}%</strong>
        </div>
        <Tooltip title={planned !== null && planned !== undefined ? `Kế hoạch tới hôm nay ${planned}%` : 'Tiến độ hiện tại'}>
          <div className="task-pdl__bar" aria-label={`Tiến độ ${now}%`}>
            <i className={late ? 'is-late' : ''} style={{ width: `${now}%` }} />
            {planned !== null && planned !== undefined ? <b style={{ left: `${Math.min(100, Math.max(0, planned))}%` }} /> : null}
          </div>
        </Tooltip>
        {planned !== null && planned !== undefined ? (
          <div className={`task-pdl__plan${late ? ' is-late' : ''}`}>
            KH hôm nay {planned}%{late ? ` · chậm ${planned - now} điểm` : ''}
            {today && (today.before ?? 0) !== today.after ? ` · hôm nay ${today.before ?? 0}% → ${today.after}%` : ''}
          </div>
        ) : null}
        {data.can_update ? (
          <div className="task-pdl__progress">
            <Tooltip title="Nhập số rồi bấm ra ngoài / Enter để lưu">
              <InputNumber
                size="small"
                className="task-pdl__pct"
                min={0}
                max={100}
                precision={0}
                value={draft}
                disabled={busy}
                addonAfter="%"
                onChange={setDraft}
                onBlur={() => save(draft ?? now)}
                onPressEnter={(e) => { e.target.blur() }}
              />
            </Tooltip>
            {quickValues(now).map((v) => (v === 100 ? (
              <Popconfirm
                key={v}
                title="Hạng mục đã làm xong?"
                description="Lưu 100% — sau đó bấm «Xác nhận hoàn thành» để đóng việc."
                okText="Lưu 100%"
                cancelText="Chưa"
                onConfirm={() => save(100)}
              >
                <Button size="small" disabled={busy}>100%</Button>
              </Popconfirm>
            ) : (
              <Button key={v} size="small" disabled={busy} onClick={() => save(v)}>
                {v === now + 10 ? '+10' : `${v}%`}
              </Button>
            )))}
          </div>
        ) : null}
        {data.can_update && now >= 100 && data.status !== 'completed' ? (
          <div className="task-muted">Đã 100% — bấm «Xác nhận hoàn thành» ở trên để đóng hạng mục.</div>
        ) : null}
      </div>
    </section>
  )
}
