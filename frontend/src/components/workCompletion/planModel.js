/**
 * Số ngày thực hiện & tiến độ — chữ hiển thị và đếm ngày (backend services/work_plan.py, giữ khớp).
 * Đo theo SỐ NGÀY: dự kiến (ngày bắt đầu → ngày kết thúc kế hoạch) so với thực tế (ngày đầu có người
 * trên lưới → ngày xong). Bắt đầu trễ không bị trừ. Đếm Thứ 2 – Thứ 7, bỏ ngày lễ.
 */
import dayjs from 'dayjs'

export const PLAN_KINDS = ['maintenance', 'incident', 'repair', 'construction']

const num = (v) => String(Math.round((Number(v) || 0) * 100) / 100).replace('.', ',')
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0)

const isWorkday = (d, holidays) => d.day() !== 0 && !holidays?.has(d.format('YYYY-MM-DD'))

/** Số ngày làm việc từ start tới end (tính cả hai đầu). */
export function countWorkdays(start, end, holidays) {
  let cur = dayjs(start).startOf('day')
  const last = dayjs(end).startOf('day')
  let n = 0
  while (!cur.isAfter(last, 'day')) {
    if (isWorkday(cur, holidays)) n += 1
    cur = cur.add(1, 'day')
  }
  return n
}

/** Ngày làm việc thứ `days` kể từ start (start là ngày 1 nếu là ngày làm việc). */
export function addWorkdays(start, days, holidays) {
  let cur = dayjs(start).startOf('day')
  let count = 0
  for (let guard = 0; guard < 1000; guard += 1) {
    if (isWorkday(cur, holidays)) {
      count += 1
      if (count >= Math.max(1, days)) return cur
    }
    cur = cur.add(1, 'day')
  }
  return cur
}

/** Một dòng kết quả: "Vượt tiến độ 3 ngày (30%) · công ×1,25", "Chậm 2 ngày (20%)", "Trễ 2,5 giờ" */
export function planStatusLine(outcome) {
  if (!outcome) return ''
  const factor = outcome.factor && outcome.factor !== 1 ? ` · công ×${num(outcome.factor)}` : ''
  const excused = outcome.excused ? ' (khách quan)' : ''
  switch (outcome.status) {
    case 'early':
      return `Vượt tiến độ ${outcome.early_days} ngày (${pct(outcome.early_days, outcome.planned_days)}%)${factor}`
    case 'on_time':
      return 'Đúng số ngày dự kiến'
    case 'late':
      if (outcome.late_hours != null) return `Trễ ${num(outcome.late_hours)} giờ${excused}`
      return `Chậm ${outcome.late_days} ngày (${pct(outcome.late_days, outcome.planned_days)}%)${excused}${factor}`
    case 'overdue':
      return outcome.late_hours != null || outcome.kind === 'incident'
        ? `Quá hạn xử lý${excused}`
        : `Quá số ngày dự kiến ${outcome.late_days || ''} ngày, chưa xong${excused}`.replace('  ', ' ')
    default:
      return 'Đang làm'
  }
}

export function planTone(outcome) {
  if (!outcome) return 'neutral'
  if (outcome.excused) return 'neutral'
  if (outcome.status === 'early' || outcome.status === 'on_time') return 'success'
  if (outcome.status === 'late') return outcome.score > 0 ? 'warning' : 'danger'
  if (outcome.status === 'overdue') return 'danger'
  return 'info'
}
