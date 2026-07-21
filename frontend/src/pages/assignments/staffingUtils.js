import dayjs from 'dayjs'

/** Liệt kê mọi ngày lịch trong khoảng start–end (inclusive), format YYYY-MM-DD. */
export const enumerateTaskDates = (startDate, finishDate) => {
  if (!startDate || !finishDate) return []
  const start = dayjs(startDate).startOf('day')
  const end = dayjs(finishDate).startOf('day')
  if (!start.isValid() || !end.isValid() || end.isBefore(start)) return []
  const dates = []
  let cur = start
  while (!cur.isAfter(end, 'day')) {
    dates.push(cur.format('YYYY-MM-DD'))
    cur = cur.add(1, 'day')
  }
  return dates
}

/** Map(userId -> Set(dateStr)) → payload days API. */
export const gridToDaysPayload = (dateColumns, rowUserIds, checkedMap) =>
  dateColumns.map((workDate) => ({
    work_date: workDate,
    user_ids: rowUserIds.filter((uid) => checkedMap.get(uid)?.has(workDate)),
  }))

/** Union user ids có ít nhất một ngày được tick. */
export const unionUserIdsFromChecked = (checkedMap) => {
  const ids = []
  checkedMap.forEach((dates, uid) => {
    if (dates && dates.size > 0) ids.push(Number(uid))
  })
  return ids.sort((a, b) => a - b)
}

/** Hydrate Map từ API days [{work_date, user_ids}]. */
export const daysToCheckedMap = (days = []) => {
  const map = new Map()
  ;(days || []).forEach((day) => {
    const workDate = day?.work_date
    if (!workDate) return
    ;(day.user_ids || []).forEach((uid) => {
      const id = Number(uid)
      if (!map.has(id)) map.set(id, new Set())
      map.get(id).add(workDate)
    })
  })
  return map
}

/**
 * Seed tick tất cả ngày trong khoảng cho pool user (legacy / chưa có daily).
 */
export const seedCheckedForRange = (userIds, dateColumns) => {
  const map = new Map()
  ;(userIds || []).forEach((uid) => {
    const id = Number(uid)
    map.set(id, new Set(dateColumns))
  })
  return map
}

/** Giữ tick trong giao khoảng ngày mới khi đổi start/end. */
export const pruneCheckedToDates = (checkedMap, dateColumns) => {
  const allowed = new Set(dateColumns)
  const next = new Map()
  checkedMap.forEach((dates, uid) => {
    const kept = new Set([...dates].filter((d) => allowed.has(d)))
    if (kept.size) next.set(Number(uid), kept)
  })
  return next
}

export const hasAnyDailyAssignment = (checkedMap) => {
  for (const dates of checkedMap.values()) {
    if (dates && dates.size > 0) return true
  }
  return false
}
