/**
 * Nguyên nhân rút người khỏi lưới phân công (2026-11-16) — logic thuần.
 *
 * Khi lưu lưới (Bảo trì, Sự cố, Sửa chữa, Hạng mục nhỏ, Công việc dự án) mà có người mất ô từ hôm nay trở đi
 * so với lưới đang lưu trên máy chủ → hỏi nguyên nhân, gửi kèm header X-Staffing-Reason. Bot Telegram đưa
 * nguyên nhân vào tin «Bạn đã được rút khỏi phân công» / «Lịch phân công đã đổi» (telegram_service).
 * Ngày đã qua không tính (sửa lưới quá khứ không phải rút người).
 */
import dayjs from 'dayjs'

export const STAFFING_REASON_HEADER = 'X-Staffing-Reason'
export const STAFFING_REASON_MAX = 300
export const STAFFING_REASON_PRESETS = [
  'Điều sang việc khác',
  'Nghỉ phép / nghỉ ốm',
  'Đổi người phù hợp hơn',
  'Việc dời lịch',
  'Đã đủ người',
]

const dayUserIds = (day) => {
  if (Array.isArray(day?.assignments) && day.assignments.length) {
    return day.assignments.map((a) => Number(a?.user_id)).filter(Number.isFinite)
  }
  return (day?.user_ids || []).map(Number).filter(Number.isFinite)
}

/** days API ([{work_date, assignments | user_ids}]) → Map(userId → Set(ngày)). */
export const daysToUserDates = (days) => {
  const map = new Map()
  ;(days || []).forEach((day) => {
    const iso = String(day?.work_date || '').slice(0, 10)
    if (!iso) return
    dayUserIds(day).forEach((uid) => {
      if (!map.has(uid)) map.set(uid, new Set())
      map.get(uid).add(iso)
    })
  })
  return map
}

/**
 * Người bị rút: có ô (ngày ≥ hôm nay) ở lưới trước mà lưới sau không còn.
 * @returns {Array<{userId:number, dates:string[], all:boolean}>} all = rút hẳn khỏi việc (không còn ngày nào)
 */
export const removedPeople = (beforeDays, afterDays, today = dayjs().format('YYYY-MM-DD')) => {
  const before = daysToUserDates(beforeDays)
  const after = daysToUserDates(afterDays)
  const out = []
  before.forEach((dates, uid) => {
    const kept = after.get(uid) || new Set()
    const lost = [...dates].filter((iso) => iso >= today && !kept.has(iso)).sort()
    if (lost.length) out.push({ userId: uid, dates: lost, all: kept.size === 0 })
  })
  return out
}

export const cleanReason = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, STAFFING_REASON_MAX)

/** Header gửi kèm request lưu lưới (rỗng = không có nguyên nhân). */
export const staffingReasonHeaders = (reason) => {
  const text = cleanReason(reason)
  return text ? { [STAFFING_REASON_HEADER]: encodeURIComponent(text) } : {}
}

/** «12/11, 13/11, 15/11» — tối đa `max` ngày rồi «+N». */
export const formatRemovedDates = (dates, max = 4) => {
  const shown = dates.slice(0, max).map((iso) => dayjs(iso).format('DD/MM'))
  return dates.length > max ? `${shown.join(', ')} +${dates.length - max}` : shown.join(', ')
}

/** Danh sách người (id, full_name | name | username) → hàm tên theo id cho hộp hỏi nguyên nhân. */
export const nameLookup = (...lists) => {
  const names = new Map()
  lists.flat().forEach((u) => {
    if (u?.id == null) return
    const label = u.full_name || u.name || u.label || u.username
    if (label && !names.has(Number(u.id))) names.set(Number(u.id), label)
  })
  return (uid) => names.get(Number(uid)) || ''
}
