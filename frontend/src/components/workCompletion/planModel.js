/**
 * Số ngày thực hiện & tiến độ — chữ hiển thị và đếm ngày (backend services/work_plan.py, giữ khớp).
 * Đo theo SỐ NGÀY: dự kiến (ngày bắt đầu → ngày kết thúc kế hoạch) so với thực tế (ngày đầu có người
 * trên lưới → ngày xong). Bắt đầu trễ không bị trừ. Đếm Thứ 2 – Thứ 7, bỏ ngày lễ; ngày đầu / cuối chỉ một
 * buổi = 0,5 (mốc ca theo Cài đặt OT — utils/workCalendar).
 */
import dayjs from 'dayjs'
import { SHIFT_FULL, allowedShiftsForWorkDate } from '../../pages/assignments/staffingUtils'
import { dayEndMinutes, holidayName, isWorkday } from '../../utils/workCalendar'

export const PLAN_KINDS = ['maintenance', 'incident', 'repair', 'construction']

const num = (v) => String(Math.round((Number(v) || 0) * 100) / 100).replace('.', ',')
/** Số ngày (bước 0,5) kiểu Việt Nam: 6,5 */
export const formatDays = (v) => num(v)
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0)

/**
 * Phần ngày của việc trong một ngày làm việc (khớp backend shift_day_weight.day_portion): 1 nếu được ca N,
 * 0,5 nếu chỉ một buổi — bắt đầu từ giờ nghỉ trưa / kết thúc trước khi hết nghỉ trưa (mốc theo Cài đặt OT).
 */
const dayPortion = (dayStr, start, end) =>
  (allowedShiftsForWorkDate(dayStr, start, end).has(SHIFT_FULL) ? 1 : 0.5)

/** Số ngày thực hiện (bước 0,5) từ giờ bắt đầu tới giờ kết thúc — Thứ 2 – Thứ 7, bỏ lễ (backend plan_days). */
export function planDays(start, end) {
  const s = dayjs(start)
  const e = dayjs(end)
  if (!s.isValid() || !e.isValid() || e.isBefore(s, 'day')) return 0
  let total = 0
  for (let cur = s.startOf('day'); !cur.isAfter(e, 'day'); cur = cur.add(1, 'day')) {
    const key = cur.format('YYYY-MM-DD')
    if (isWorkday(key)) total += dayPortion(key, s, e)
  }
  return total
}

/** Tách số ngày để giải thích: { calendar, sundays, holidays: [{date, name}], halves: ['đầu' | 'cuối'] }. */
export function planDaysBreakdown(start, end) {
  const s = dayjs(start)
  const e = dayjs(end)
  const out = { calendar: 0, sundays: 0, holidays: [], halves: [] }
  if (!s.isValid() || !e.isValid() || e.isBefore(s, 'day')) return out
  for (let cur = s.startOf('day'); !cur.isAfter(e, 'day'); cur = cur.add(1, 'day')) {
    const key = cur.format('YYYY-MM-DD')
    out.calendar += 1
    if (cur.day() === 0) out.sundays += 1
    else if (holidayName(key)) out.holidays.push({ date: key, name: holidayName(key) })
    else if (dayPortion(key, s, e) < 1) out.halves.push(cur.isSame(s, 'day') ? 'đầu' : 'cuối')
  }
  return out
}

/**
 * Giờ kết thúc khi làm `days` ngày (bước 0,5) từ giờ bắt đầu — chiều ngược của planDays (backend end_for_days):
 * hết số ngày giữa ngày → hết ca sáng; tròn ngày → hết giờ hành chính của ngày đó (T7 khung riêng).
 */
export function endForDays(start, days) {
  const s = dayjs(start)
  if (!s.isValid()) return null
  let remaining = Math.max(0.5, Math.round((Number(days) || 0) * 2) / 2)
  let cur = s.startOf('day')
  for (let guard = 0; guard < 1000; guard += 1) {
    const key = cur.format('YYYY-MM-DD')
    if (isWorkday(key)) {
      const portion = dayPortion(key, cur.isSame(s, 'day') ? s : null, null)
      if (remaining <= portion) {
        const [morningEnd, dayEnd] = dayEndMinutes(key)
        const minutes = portion === 1 && remaining === 0.5 ? morningEnd : dayEnd
        return cur.hour(Math.floor(minutes / 60)).minute(minutes % 60).second(0)
      }
      remaining -= portion
    }
    cur = cur.add(1, 'day')
  }
  return cur.hour(17).minute(0).second(0)
}

/** Một dòng kết quả: "Vượt tiến độ 3 ngày (30%) · công ×1,25", "Chậm 2 ngày (20%)", "Trễ 2,5 giờ" */
export function planStatusLine(outcome) {
  if (!outcome) return ''
  const factor = outcome.factor && outcome.factor !== 1 ? ` · công ×${num(outcome.factor)}` : ''
  const excused = outcome.excused ? ' (khách quan)' : ''
  switch (outcome.status) {
    case 'early':
      return `Vượt tiến độ ${num(outcome.early_days)} ngày (${pct(outcome.early_days, outcome.planned_days)}%)${factor}`
    case 'on_time':
      return 'Đúng số ngày dự kiến'
    case 'late':
      if (outcome.late_hours != null) return `Trễ ${num(outcome.late_hours)} giờ${excused}`
      return `Chậm ${num(outcome.late_days)} ngày (${pct(outcome.late_days, outcome.planned_days)}%)${excused}${factor}`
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
