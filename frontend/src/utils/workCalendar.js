/**
 * Lịch làm việc dùng chung (2026-11-19): ngày lễ + giờ ca theo **Cài đặt OT** (giờ HC T2–T6 / T7, nghỉ trưa),
 * lấy từ `GET /work-plan/holidays/?from=&to=` (backend `work_plan.work_calendar`). Dùng cho:
 * - ràng buộc ca S / C của lưới phân công (staffingUtils.allowedShiftsForWorkDate — mốc = nghỉ trưa),
 * - ô «Số ngày thực hiện» (đếm nửa ngày, giờ kết thúc mặc định theo giờ HC của ngày — T7 khung riêng),
 * - tô ngày lễ trên tiêu đề lưới.
 * Đọc đồng bộ từ bộ nhớ tạm; chưa tải xong thì dùng mặc định của Cài đặt OT (nghỉ trưa 11:30 – 13:00).
 */
import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import api from './api'

const DEFAULT_POLICY = {
  from: null,
  weekday: [[480, 690], [780, 1020]],
  saturday: [[480, 690], [780, 960]],
  lunch: [690, 780],
}

const state = {
  holidays: new Set(),
  names: {},
  policies: [],
  version: 0,
}
const loadedYears = new Set()
const pending = new Map()
const listeners = new Set()

const notify = () => {
  state.version += 1
  listeners.forEach((fn) => fn(state.version))
}

const keyOf = (d) => (typeof d === 'string' ? d.slice(0, 10) : dayjs(d).format('YYYY-MM-DD'))

export function ensureWorkCalendar(dateLike) {
  const year = dateLike ? dayjs(dateLike).year() : dayjs().year()
  if (!Number.isFinite(year) || loadedYears.has(year)) return Promise.resolve()
  if (pending.has(year)) return pending.get(year)
  const job = api.get('/work-plan/holidays/', { params: { from: `${year}-01-01`, to: `${year + 1}-12-31` } })
    .then(({ data }) => {
      ;(data?.holidays || []).forEach((d) => state.holidays.add(d))
      Object.assign(state.names, data?.holiday_names || {})
      const byFrom = new Map(state.policies.map((p) => [p.from, p]))
      ;(data?.policies || []).forEach((p) => byFrom.set(p.from, p))
      state.policies = [...byFrom.values()].sort((a, b) => String(a.from || '').localeCompare(String(b.from || '')))
      loadedYears.add(year)
      loadedYears.add(year + 1)
      notify()
    })
    .catch(() => {})
    .finally(() => pending.delete(year))
  pending.set(year, job)
  return job
}

/** Nạp lịch cho năm của `dateLike` (và năm sau); trả số phiên bản để component vẽ lại khi tải xong. */
export function useWorkCalendar(dateLike) {
  const [version, setVersion] = useState(state.version)
  const year = dateLike ? dayjs(dateLike).year() : dayjs().year()
  useEffect(() => {
    listeners.add(setVersion)
    ensureWorkCalendar(dateLike || undefined)
    return () => { listeners.delete(setVersion) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year])
  return version
}

/** Bản Cài đặt OT hiệu lực ngày d (bản đầu tiên nếu d trước mọi bản). */
export function policyFor(d) {
  const key = keyOf(d)
  let hit = null
  for (const p of state.policies) {
    if (!p.from || p.from <= key) hit = p
  }
  return hit || state.policies[0] || DEFAULT_POLICY
}

export const isHoliday = (d) => state.holidays.has(keyOf(d))
export const holidayName = (d) => (isHoliday(d) ? state.names[keyOf(d)] || 'Ngày lễ' : null)
/** Ngày làm việc: Thứ 2 – Thứ 7, không lễ (khớp backend work_plan._is_workday). */
export const isWorkday = (d) => dayjs(d).day() !== 0 && !isHoliday(d)

/** [phút bắt đầu nghỉ trưa, phút hết nghỉ trưa] — ca Sáng = trước mốc đầu, ca Chiều = sau mốc sau. */
export function lunchBounds(d) {
  const lunch = policyFor(d)?.lunch
  return Array.isArray(lunch) && lunch[0] < lunch[1] ? lunch : DEFAULT_POLICY.lunch
}

/** [phút hết ca sáng, phút hết giờ hành chính] của ngày (T7 khung riêng; không có giờ HC → khung T2–T6). */
export function dayEndMinutes(d) {
  const p = policyFor(d)
  const windows = (dayjs(d).day() === 6 ? p.saturday : p.weekday)?.length ? (dayjs(d).day() === 6 ? p.saturday : p.weekday) : p.weekday
  const last = windows?.length ? windows[windows.length - 1][1] : 17 * 60
  return [lunchBounds(d)[0], last]
}

/** [phút bắt đầu giờ HC, phút hết giờ HC]. */
export function dayStartMinutes(d) {
  const p = policyFor(d)
  const windows = dayjs(d).day() === 6 && p.saturday?.length ? p.saturday : p.weekday
  return windows?.length ? windows[0][0] : 8 * 60
}

export const fmtMinutes = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
