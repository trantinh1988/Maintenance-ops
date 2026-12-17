import { Tooltip } from 'antd'
import dayjs from 'dayjs'
import { fmtHours, otState, OT_STATE_TEXT, SHIFT_SHORT, SHIFT_TEXT } from '../boardModel'

const otTip = (person) => {
  const st = otState(person)
  if (st === 'running') {
    return `Đang OT${person.session?.since ? ` từ ${dayjs(person.session.since).format('HH:mm')}` : ''} (phiên OT)`
  }
  const hm = (v) => (v ? dayjs(v).format('HH:mm') : '?')
  if (st === 'planned') {
    return `Phiếu OT chưa bắt đầu${person.session?.start ? ` (dự kiến ${hm(person.session.start)}–${hm(person.session.end)})` : ''}`
  }
  if (st === 'pending') {
    return person.session?.minutes
      ? `OT ${fmtHours(person.session.minutes / 60)} giờ — phiếu chờ duyệt`
      : 'Phiếu OT chờ duyệt (chưa bắt đầu)'
  }
  if (st === 'review') return `OT ${fmtHours((person.session?.minutes || 0) / 60)} giờ — phiếu đã duyệt, giờ của người này cần quản lý xem lại (Duyệt OT)`
  if (st === 'confirm') return `OT ${fmtHours((person.session?.minutes || 0) / 60)} giờ — phiếu đã duyệt, chờ người làm xác nhận giờ`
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
  const otPlan = person.ot_plan?.start ? `${person.ot_plan.start}${person.ot_plan.end ? `–${person.ot_plan.end}` : ''}` : ''
  const tip = [
    person.employee_code ? `${person.full_name} [${person.employee_code}]` : person.full_name,
    person.shift ? `Ca: ${SHIFT_TEXT[person.shift]}` : (
      person.ot_only ? `Chỉ làm Tăng ca${otPlan ? ` ${otPlan}` : ''} — không có ca giờ hành chính trên lưới`
        : (leadOnly ? 'Phụ trách — không có tên trên lưới ngày này' : 'Chưa rõ ca (phiếu chưa có lưới theo ngày)')
    ),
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
        {person.ot_only && !st ? <span className="wsb-ot wsb-ot--planned">OT{otPlan ? ` ${otPlan}` : ''}</span> : null}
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
