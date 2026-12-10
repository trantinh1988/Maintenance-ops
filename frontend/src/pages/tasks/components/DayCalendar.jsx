import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Segmented } from 'antd'
import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { buildDayMonths, dayTone, monthGrid, todayKey } from '../taskModel'

const HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const MODE_KEY = 'mo_task_cal_mode'

const TONE_TITLE = {
  done: 'Đã làm',
  missed: 'Có lịch, chưa cập nhật',
  today: 'Hôm nay có lịch',
  upcoming: 'Sắp tới',
  extra: 'Ngoài lịch phân công',
  none: '',
}

function monthSummary(row) {
  const parts = []
  if (row.due) parts.push(`${row.done}/${row.due} ngày đã làm`)
  else if (row.done) parts.push(`${row.done} ngày đã làm`)
  if (row.upcoming) parts.push(`${row.upcoming} ngày sắp tới`)
  if (row.photos) parts.push(`${row.photos} ảnh`)
  if (row.notes) parts.push(`${row.notes} ghi chú`)
  return parts.join(' · ') || 'Không có lịch'
}

const mondayOf = (day) => {
  const date = dayjs(day)
  return date.subtract((date.day() + 6) % 7, 'day').format('YYYY-MM-DD')
}

const readMode = () => {
  try {
    return localStorage.getItem(MODE_KEY) === 'month' ? 'month' : 'week'
  } catch {
    return 'week'
  }
}

/**
 * Lịch của việc kéo dài (> 14 ngày; 2026-12-10 gọn lại): hàng chip tháng để nhảy nhanh
 * (mỗi chip có thanh đã làm / có lịch, chấm cam = có ngày chưa cập nhật) + lưới ngày.
 * Mặc định chỉ hiện TUẦN của ngày đang chọn (‹ › lùi / tới một tuần); «Tháng» = cả lưới tháng.
 * Chế độ nhớ theo trình duyệt. Chú thích màu nằm ở dấu «?» cạnh nhãn «Theo ngày».
 */
export default function DayCalendar({ days, selected, scheduled, doneDays, noteDays, photoCounts, onSelect }) {
  const today = todayKey()
  const ctx = useMemo(
    () => ({ scheduled, doneDays, noteDays, photoCounts, today }),
    [scheduled, doneDays, noteDays, photoCounts, today],
  )
  const months = useMemo(() => buildDayMonths(days, ctx), [days, ctx])
  const keys = months.map((row) => row.key)
  const first = keys[0] ? `${keys[0]}-01` : today
  const last = keys.length ? dayjs(`${keys[keys.length - 1]}-01`).endOf('month').format('YYYY-MM-DD') : today
  const clamp = (day) => (day < first ? first : day > last ? last : day)

  const [mode, setMode] = useState(readMode)
  // anchor = ngày quyết định tuần / tháng đang xem (không đổi ngày đang chọn)
  const [anchor, setAnchor] = useState(() => clamp(selected || today))
  const chipsRef = useRef(null)

  useEffect(() => {
    if (selected) setAnchor(clamp(selected))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, keys.join(',')])

  const month = anchor.slice(0, 7)
  useEffect(() => {
    chipsRef.current?.querySelector('.is-current')?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [month])

  const row = months.find((item) => item.key === month) || months[0]
  if (!row) return null

  const changeMode = (next) => {
    setMode(next)
    try { localStorage.setItem(MODE_KEY, next) } catch { /* bỏ qua */ }
  }

  // Bấm chip tháng: ngày đang chọn thuộc tháng đó thì giữ, không thì ngày có lịch / hoạt động đầu tiên của tháng
  const jumpMonth = (key) => {
    if (selected?.startsWith(key)) setAnchor(selected)
    else setAnchor(days.find((day) => day.startsWith(key)) || `${key}-01`)
  }

  const weekStart = mondayOf(anchor)
  const weekDays = Array.from({ length: 7 }, (_, i) => dayjs(weekStart).add(i, 'day').format('YYYY-MM-DD'))
  const cells = mode === 'week' ? weekDays : monthGrid(month).flat()
  const canPrev = mode === 'week' && weekStart > first
  const canNext = mode === 'week' && weekDays[6] < last
  const shift = (n) => setAnchor(clamp(dayjs(anchor).add(n * 7, 'day').format('YYYY-MM-DD')))
  const multiYear = keys.length && keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4)

  return (
    <div className={`task-cal is-${mode}`}>
      <div className="task-cal__head">
        {months.length > 1 ? (
          <div className="task-cal__chips" ref={chipsRef} role="tablist" aria-label="Chọn tháng">
            {months.map((item) => {
              const pct = item.due ? Math.round((item.done / item.due) * 100) : 0
              const label = `T${Number(item.key.slice(5))}${multiYear ? `/${item.key.slice(2, 4)}` : ''}`
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={item.key === month}
                  title={`Tháng ${item.label}: ${monthSummary(item)}${item.missed ? ` · ${item.missed} ngày chưa cập nhật` : ''}`}
                  className={['task-cal__chip', item.key === month && 'is-current'].filter(Boolean).join(' ')}
                  onClick={() => jumpMonth(item.key)}
                >
                  <span>{label}{item.missed ? <i className="task-cal__chip-warn" /> : null}</span>
                  <span className="task-cal__chip-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                </button>
              )
            })}
          </div>
        ) : (
          <strong className="task-cal__title">Tháng {row.label}</strong>
        )}
        <Segmented
          size="small"
          className="task-cal__mode"
          value={mode}
          onChange={changeMode}
          options={[{ value: 'week', label: 'Tuần' }, { value: 'month', label: 'Tháng' }]}
        />
      </div>

      <div className="task-cal__body">
        {mode === 'week' ? (
          <Button size="small" type="text" icon={<LeftOutlined />} disabled={!canPrev} onClick={() => shift(-1)} aria-label="Tuần trước" />
        ) : null}
        <div className="task-cal__grid" role="grid" aria-label={mode === 'week' ? 'Tuần' : `Tháng ${row.label}`}>
          {HEAD.map((label) => (
            <span key={label} className="task-cal__wd">{label}</span>
          ))}
          {cells.map((day, i) => {
            if (!day) return <span key={`blank-${i}`} className="task-cal__blank" />
            const tone = dayTone(day, ctx)
            const photos = photoCounts?.[day] || 0
            const outside = day < first || day > last
            const title = [
              dayjs(day).format('DD/MM/YYYY'),
              TONE_TITLE[tone],
              photos ? `${photos} ảnh` : '',
              noteDays?.[day] ? 'có ghi chú' : '',
            ].filter(Boolean).join(' · ')
            return (
              <button
                key={day}
                type="button"
                title={title}
                aria-label={title}
                aria-selected={day === selected}
                disabled={outside}
                className={[
                  'task-cal__day',
                  `is-${tone}`,
                  day === selected && 'is-selected',
                  day === today && 'is-now',
                ].filter(Boolean).join(' ')}
                onClick={() => onSelect(day)}
              >
                <span>{mode === 'week' ? dayjs(day).format('DD/MM') : Number(day.slice(8))}</span>
                <span className="task-cal__marks">
                  {noteDays?.[day] ? <i className="is-note" /> : null}
                  {photos ? <i className="is-photo" /> : null}
                </span>
              </button>
            )
          })}
        </div>
        {mode === 'week' ? (
          <Button size="small" type="text" icon={<RightOutlined />} disabled={!canNext} onClick={() => shift(1)} aria-label="Tuần sau" />
        ) : null}
      </div>

      <div className="task-cal__foot">
        Tháng {row.label}: {monthSummary(row)}
        {row.missed ? <em className="task-cal__warn"> · {row.missed} ngày chưa cập nhật</em> : null}
      </div>
    </div>
  )
}
