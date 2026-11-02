import { Timeline, Typography } from 'antd'
import dayjs from 'dayjs'
import { CONDITION_LABELS } from '../constants'

const { Text } = Typography

/** Màu theo ý nghĩa: xanh = luân chuyển, cam = gia hạn / việc xong, xanh lá = đã trả. */
const KIND_COLOR = {
  checkout: 'blue',
  transfer: 'blue',
  lock: 'gray',
  unlock: 'gray',
  extend: 'orange',
  work_done: 'orange',
  checkin: 'green',
}

const fmtDay = (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '')

function detail(ev) {
  const d = ev.data || {}
  switch (ev.kind) {
    case 'checkout':
      return [d.place, d.due && `hạn ${fmtDay(d.due)}`, d.locked && 'cố định tại công trình'].filter(Boolean).join(' · ')
    case 'transfer':
      return [
        d.from_place && d.to_place && d.from_place !== d.to_place ? `${d.from_place} → ${d.to_place}` : d.to_place,
        d.due && `hạn ${fmtDay(d.due)}`,
      ].filter(Boolean).join(' · ')
    case 'extend':
      return `${fmtDay(d.old_due) || '—'} → ${fmtDay(d.due)}`
    case 'checkin':
      return [
        d.slip,
        CONDITION_LABELS[d.condition] || d.condition,
        d.repair && `phiếu sửa chữa #${d.repair}`,
        d.replace && 'chờ thay thế',
      ].filter(Boolean).join(' · ')
    case 'lock':
    case 'unlock':
      return d.place || ''
    default:
      return ''
  }
}

/** Nhật ký một phiếu mượn (events từ GET /equipment-assets/:id/movements/). */
const MovementTimeline = ({ events = [] }) => {
  if (!events.length) return <Text type="secondary">Phiếu cũ — chưa có nhật ký.</Text>
  return (
    <Timeline
      className="materials-timeline"
      items={events.map((ev) => ({
        color: KIND_COLOR[ev.kind] || 'gray',
        children: (
          <div>
            <Text strong>{ev.label}</Text>{' '}
            <Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(ev.created_at).format('DD/MM/YY HH:mm')}
              {ev.actor_name ? ` · ${ev.actor_name}` : ''}
            </Text>
            {detail(ev) && <div style={{ fontSize: 12 }}>{detail(ev)}</div>}
            {ev.note && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {ev.note}
              </Text>
            )}
          </div>
        ),
      }))}
    />
  )
}

export default MovementTimeline
