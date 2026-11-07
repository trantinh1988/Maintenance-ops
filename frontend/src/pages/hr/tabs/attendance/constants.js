export const WEEKDAY_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

export const STATUS_CONFIG = {
  // S / C = nghỉ nửa buổi (0,5 công + 0,5 ngày phép) — khớp đơn nghỉ MORNING / AFTERNOON
  FULL:      { label: 'N', color: '#389e0d', bg: '#f6ffed', border: '#b7eb8f', title: 'Đi làm cả ngày' },
  MORNING:   { label: 'S', color: '#d46b08', bg: '#fffbe6', border: '#ffe58f', title: 'Nghỉ sáng' },
  AFTERNOON: { label: 'C', color: '#d46b08', bg: '#fff7e6', border: '#ffd591', title: 'Nghỉ chiều' },
  LEAVE:     { label: 'X', color: '#cf1322', bg: '#fff1f0', border: '#ffccc7', title: 'Nghỉ phép cả ngày' },
  // Nghỉ bù đổi từ giờ OT ngày thường (không trừ phép; chỉ hiện khi còn quỹ — GET hr/timesheets/comp-days/)
  COMP:           { label: 'B',  color: '#531dab', bg: '#f9f0ff', border: '#d3adf7', title: 'Nghỉ bù cả ngày' },
  COMP_MORNING:   { label: 'BS', color: '#531dab', bg: '#f9f0ff', border: '#d3adf7', title: 'Nghỉ bù buổi sáng' },
  COMP_AFTERNOON: { label: 'BC', color: '#531dab', bg: '#f9f0ff', border: '#d3adf7', title: 'Nghỉ bù buổi chiều' },
}

/** Công / phép / nghỉ bù của một ô — cùng luật backend (hr/timesheets/summary). */
export const cellWeights = (status) => ({
  work: status === 'FULL' ? 1 : (['MORNING', 'AFTERNOON', 'COMP_MORNING', 'COMP_AFTERNOON'].includes(status) ? 0.5 : 0),
  leave: status === 'LEAVE' ? 1 : (['MORNING', 'AFTERNOON'].includes(status) ? 0.5 : 0),
  comp: status === 'COMP' ? 1 : (['COMP_MORNING', 'COMP_AFTERNOON'].includes(status) ? 0.5 : 0),
})

export const STATUS_OPTIONS = Object.entries(STATUS_CONFIG).map(([v, c]) => ({
  value: v, label: `${c.label} – ${c.title}`,
}))

export const LEAVE_STATUS_TAG = {
  PENDING:   { color: 'gold',    label: 'Chờ duyệt' },
  APPROVED:  { color: 'success', label: 'Đã duyệt' },
  REJECTED:  { color: 'error',   label: 'Từ chối' },
  CANCELLED: { color: 'default', label: 'Đã hủy' },
}

export const LEAVE_TYPE_CONFIG = {
  MORNING:   { label: 'Nghỉ nửa sáng',  badge: 'S', color: '#faad14', bg: '#fffbe6', border: '#ffe58f' },
  AFTERNOON: { label: 'Nghỉ nửa chiều', badge: 'C', color: '#fa8c16', bg: '#fff7e6', border: '#ffd591' },
  FULL_DAY:  { label: 'Nghỉ cả ngày',   badge: 'X', color: '#ff4d4f', bg: '#fff1f0', border: '#ffccc7' },
  MULTI_DAY: { label: 'Nghỉ nhiều ngày',badge: 'X', color: '#cf1322', bg: '#fff1f0', border: '#ffccc7' },
}

export const CELL_BOX = {
  width: 40,
  height: 26,
  margin: '0 auto',
  borderRadius: 4,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontWeight: 700,
  fontSize: 13,
  transition: 'all 0.15s',
}

export const OT_WORK_TYPE_COLOR = {
  maintenance: 'blue',
  incident: 'red',
  construction: 'orange',
  repair: 'purple',
  project: 'cyan',
}
