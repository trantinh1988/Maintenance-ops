import { Tooltip } from 'antd'
import dayjs from 'dayjs'
import { fmtHours, otState, OT_STATE_TEXT, SHIFT_SHORT, SHIFT_TEXT } from '../boardModel'

const otTip = (person) => {
  const st = otState(person)
  if (st === 'running') {
    return `Đang OT${person.session?.since ? ` từ ${dayjs(person.session.since).format('HH:mm')}` : ''} (phiên OT)`
  }
  if (st === 'pending') return `OT ${fmtHours((person.session?.minutes || 0) / 60)} giờ — chờ duyệt (phiên OT)`
  if (st === 'approved') {
    const range = person.ot.start && person.ot.end ? ` ${person.ot.start}–${person.ot.end}` : ''
    return `OT${range}: ${fmtHours(person.ot.hours)} giờ${person.ot.from_session ? ' (phiên OT)' : ''}`
  }
  return null
}

/** Một người trên một việc trong ngày: tên + ca + PT + dấu OT. */
export default function PersonChip({ person, showOt = true }) {
  const st = showOt ? otState(person) : null
  const leadOnly = person.lead && !person.worker && !person.shift
  const tip = [
    person.employee_code ? `${person.full_name} [${person.employee_code}]` : person.full_name,
    person.shift ? `Ca: ${SHIFT_TEXT[person.shift]}` : (leadOnly ? 'Phụ trách — không có tên trên lưới ngày này' : 'Chưa rõ ca (phiếu chưa có lưới theo ngày)'),
    person.lead ? 'Người phụ trách' : null,
    st ? otTip(person) : null,
  ].filter(Boolean).join('\n')
  return (
    <Tooltip title={<div style={{ whiteSpace: 'pre-line' }}>{tip}</div>}>
      <span className={`wsb-person${leadOnly ? ' is-lead-only' : ''}`}>
        {person.shift ? (
          <span className={`assignment-shift-chip assignment-shift-cell--${person.shift}`}>{SHIFT_SHORT[person.shift]}</span>
        ) : null}
        <span className="wsb-person__name">{person.full_name}</span>
        {person.lead ? <span className="wsb-person__lead">PT</span> : null}
        {st ? (
          <span className={`wsb-ot wsb-ot--${st}`}>
            {st === 'approved' ? `${fmtHours(person.ot.hours)}h` : OT_STATE_TEXT[st]}
          </span>
        ) : null}
      </span>
    </Tooltip>
  )
}
