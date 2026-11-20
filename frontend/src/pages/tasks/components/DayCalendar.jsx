import { useEffect, useMemo, useState } from 'react'
import { Button } from 'antd'
import { LeftOutlined, RightOutlined, UnorderedListOutlined, CalendarOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { buildDayMonths, dayTone, monthGrid, todayKey } from '../taskModel'

const HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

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

/**
 * Lịch theo tháng cho việc kéo dài (thay dải ngày + danh sách «Nhật ký các ngày khác»).
 * Hai chế độ: một tháng (lưới ngày, bấm ô = chọn ngày) và «Tất cả tháng» (mỗi tháng một dòng tóm tắt).
 */
export default function DayCalendar({ days, selected, scheduled, doneDays, noteDays, photoCounts, onSelect }) {
  const today = todayKey()
  const ctx = useMemo(
    () => ({ scheduled, doneDays, noteDays, photoCounts, today }),
    [scheduled, doneDays, noteDays, photoCounts, today],
  )
  const months = useMemo(() => buildDayMonths(days, ctx), [days, ctx])
  const keys = months.map((row) => row.key)
  const pick = (day) => {
    const key = day.slice(0, 7)
    if (keys.includes(key)) return key
    return day < (keys[0] || '') ? keys[0] : keys[keys.length - 1]
  }
  const [month, setMonth] = useState(() => pick(selected || today))
  const [overview, setOverview] = useState(false)

  useEffect(() => {
    if (selected) setMonth(pick(selected))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, keys.join(',')])

  const at = keys.indexOf(month)
  const row = months[at] || months[0]
  if (!row) return null

  if (overview) {
    return (
      <div className="task-cal">
        <div className="task-cal__head">
          <strong>{months.length} tháng</strong>
          <Button size="small" type="text" icon={<CalendarOutlined />} onClick={() => setOverview(false)}>
            Xem lịch
          </Button>
        </div>
        <ul className="task-cal__months">
          {[...months].reverse().map((item) => {
            const pct = item.due ? Math.round((item.done / item.due) * 100) : 0
            return (
              <li key={item.key}>
                <button
                  type="button"
                  className={item.key === month ? 'is-current' : ''}
                  onClick={() => {
                    setMonth(item.key)
                    setOverview(false)
                  }}
                >
                  <span className="task-cal__mlabel">T{item.label}</span>
                  <span className="task-cal__bar" aria-hidden="true">
                    <i style={{ width: `${pct}%` }} />
                  </span>
                  <span className="task-cal__mtext">
                    {monthSummary(item)}
                    {item.missed ? <em className="task-cal__warn"> · {item.missed} chưa cập nhật</em> : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  return (
    <div className="task-cal">
      <div className="task-cal__head">
        <Button
          size="small"
          type="text"
          icon={<LeftOutlined />}
          disabled={at <= 0}
          onClick={() => setMonth(keys[at - 1])}
          aria-label="Tháng trước"
        />
        <strong>Tháng {row.label}</strong>
        <Button
          size="small"
          type="text"
          icon={<RightOutlined />}
          disabled={at >= keys.length - 1}
          onClick={() => setMonth(keys[at + 1])}
          aria-label="Tháng sau"
        />
        {months.length > 1 ? (
          <Button
            size="small"
            type="text"
            className="task-cal__all"
            icon={<UnorderedListOutlined />}
            onClick={() => setOverview(true)}
          >
            Tất cả {months.length} tháng
          </Button>
        ) : null}
      </div>

      <div className="task-cal__grid" role="grid" aria-label={`Tháng ${row.label}`}>
        {HEAD.map((label) => (
          <span key={label} className="task-cal__wd">{label}</span>
        ))}
        {monthGrid(row.key).flat().map((day, i) => {
          if (!day) return <span key={`blank-${i}`} className="task-cal__blank" />
          const tone = dayTone(day, ctx)
          const photos = photoCounts?.[day] || 0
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
              className={[
                'task-cal__day',
                `is-${tone}`,
                day === selected && 'is-selected',
                day === today && 'is-now',
              ].filter(Boolean).join(' ')}
              onClick={() => onSelect(day)}
            >
              <span>{Number(day.slice(8))}</span>
              <span className="task-cal__marks">
                {noteDays?.[day] ? <i className="is-note" /> : null}
                {photos ? <i className="is-photo" /> : null}
              </span>
            </button>
          )
        })}
      </div>

      <div className="task-cal__foot">
        <span>{monthSummary(row)}{row.missed ? <em className="task-cal__warn"> · {row.missed} ngày chưa cập nhật</em> : null}</span>
        <span className="task-cal__legend">
          <i className="is-done" />Đã làm
          <i className="is-missed" />Chưa cập nhật
          <i className="is-upcoming" />Có lịch
          <i className="is-note-dot" />Ghi chú
          <i className="is-photo-dot" />Ảnh
        </span>
      </div>
    </div>
  )
}
