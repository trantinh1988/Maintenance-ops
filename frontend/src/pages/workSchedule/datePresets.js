/**
 * Khoảng ngày nhanh cho Lịch công tác. Lịch là việc sắp làm + vừa làm,
 * nên có cả khoảng tới (Ngày mai, 7 ngày tới) lẫn khoảng qua (7 ngày qua).
 */
import dayjs from 'dayjs'

export const DATE_PRESETS = [
  { value: 'today', label: 'Hôm nay' },
  { value: 'tomorrow', label: 'Ngày mai' },
  { value: 'next7', label: '7 ngày tới' },
  { value: 'week', label: 'Tuần này' },
  { value: 'last7', label: '7 ngày qua' },
  { value: 'month', label: 'Tháng này' },
  { value: 'custom', label: 'Tùy chọn', disabled: true },
]

/** [start, end] của khoảng nhanh; tuần tính Thứ 2 → Chủ nhật */
export const presetRange = (key, now = dayjs()) => {
  const today = now.startOf('day')
  switch (key) {
    case 'today':
      return [today, today.endOf('day')]
    case 'tomorrow': {
      const d = today.add(1, 'day')
      return [d, d.endOf('day')]
    }
    case 'next7':
      return [today, today.add(6, 'day').endOf('day')]
    case 'week': {
      const monday = today.subtract((today.day() + 6) % 7, 'day')
      return [monday, monday.add(6, 'day').endOf('day')]
    }
    case 'last7':
      return [today.subtract(6, 'day'), today.endOf('day')]
    case 'month':
      return [today.startOf('month'), today.endOf('month')]
    default:
      return null
  }
}

/** Khoảng đang chọn trùng khoảng nhanh nào (để hiện đúng lựa chọn), không trùng → null */
export const matchDatePreset = (range, now = dayjs()) => {
  if (!range?.[0] || !range?.[1]) return null
  const start = range[0].format('YYYY-MM-DD')
  const end = range[1].format('YYYY-MM-DD')
  const hit = DATE_PRESETS.find((p) => {
    const r = presetRange(p.value, now)
    return r && r[0].format('YYYY-MM-DD') === start && r[1].format('YYYY-MM-DD') === end
  })
  return hit ? hit.value : null
}
