/**
 * Xác nhận hoàn thành — logic thuần (backend: services/work_completion.py, chốt 2026-11-13).
 *
 * «Hoàn thành lúc» (giờ thực tế) tách khỏi «lúc xác nhận». Không nhập giờ = giờ sớm hơn giữa bây giờ và giờ
 * kết thúc kế hoạch → xác nhận trễ không kéo dài lưới. Nhập giờ muộn hơn kế hoạch → người xác nhận chọn
 * người làm phần kéo dài.
 */
import dayjs from 'dayjs'

export const SHIFT_LABEL = { full: 'N', am: 'S', pm: 'C' }

export const KIND_LABEL = {
  maintenance: 'Bảo trì',
  incident: 'Sự cố',
  repair: 'Sửa chữa',
  construction: 'Hạng mục nhỏ',
}

export const fmtDateTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')
export const fmtDay = (iso) => (iso ? dayjs(iso).format('DD/MM') : '')

/** 135 → "2 giờ 15 phút", 1500 → "1 ngày 1 giờ" */
export function formatDelay(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  if (m < 60) return `${m} phút`
  const days = Math.floor(m / 1440)
  const hours = Math.floor((m % 1440) / 60)
  const mins = m % 60
  if (days) return hours ? `${days} ngày ${hours} giờ` : `${days} ngày`
  return mins ? `${hours} giờ ${mins} phút` : `${hours} giờ`
}

/** Giờ người dùng chọn khác giờ mặc định (so tới phút) → gửi kèm, không thì để máy chủ áp luật mặc định. */
export function enteredTime(value, defaultIso) {
  if (!value || !dayjs(value).isValid()) return null
  if (defaultIso && dayjs(value).isSame(dayjs(defaultIso), 'minute')) return null
  return dayjs(value).second(0).format('YYYY-MM-DDTHH:mm:ss')
}

export const rowKey = (row) => `${row.date}|${row.user_id}`

/** Ô cần ghi khi lưu: người được tích ở phần kéo dài + đổi ca ngày cuối kế hoạch. */
export function selectedRows(preview, checked) {
  const rows = [...(preview?.extend || []), ...(preview?.widen || [])]
  return rows
    .filter((row) => checked[rowKey(row)])
    .map((row) => ({ date: row.date, user_id: row.user_id, shift: row.shift }))
}

export function initialChecked(preview, previous = {}) {
  const out = {}
  ;[...(preview?.extend || []), ...(preview?.widen || [])].forEach((row) => {
    const key = rowKey(row)
    out[key] = key in previous ? previous[key] : Boolean(row.checked)
  })
  return out
}

/** Gom theo ngày cho hiển thị. */
export function groupByDate(rows) {
  const map = new Map()
  ;(rows || []).forEach((row) => {
    if (!map.has(row.date)) map.set(row.date, [])
    map.get(row.date).push(row)
  })
  return [...map.entries()].map(([date, items]) => ({ date, items }))
}

/** Một dòng mô tả lần xác nhận, vd. «Quản lý A xác nhận thay · 08:15 14/11». */
export function confirmLine(record) {
  if (!record) return ''
  const who = record.confirmed_by_name || 'Hệ thống'
  const how = record.on_behalf ? 'xác nhận thay' : 'tự xác nhận'
  return `${who} ${how} lúc ${fmtDateTime(record.confirmed_at)}`
}

export function earlyChanges(preview) {
  const removedDays = [...new Set((preview?.removed || []).map((r) => r.date))]
  const parts = []
  if (removedDays.length) {
    parts.push(`bỏ ngày ${removedDays.map(fmtDay).join(', ')} khỏi lưới (${preview.removed.length} ô)`)
  }
  ;(preview?.narrowed || []).forEach((r) => {
    parts.push(`${r.name} ngày ${fmtDay(r.date)}: ca ${SHIFT_LABEL[r.from]} → ${SHIFT_LABEL[r.to]}`)
  })
  return parts
}
