import dayjs from 'dayjs'

/**
 * Logic thuần cho bố cục ma trận của Lịch sử bảo trì (HistorySiteBoard).
 * Đúng hạn / Trễ / Sớm lấy nguyên `trang_thai` + `thoi_gian_tre` của API (so với khung đợt chuẩn theo HĐ —
 * services/maintenance_overview.round_window), không tính lại ở đây.
 */

const dotValue = (value) => {
  if (value === null || value === undefined || value === '') return Number.NaN
  const n = Number(value)
  return Number.isFinite(n) ? n : Number.NaN
}

const timeValue = (value) => {
  if (!value) return Number.POSITIVE_INFINITY
  const t = dayjs(value).valueOf()
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY
}

const ACTIVE_STATUSES = ['in_progress', 'active', 'pending', 'assigned']

/** Tông của một mốc: đang làm (việc chưa xác nhận xong) > đúng hạn / trễ / sớm > không có khung HĐ */
export const historyTone = (record) => {
  if (ACTIVE_STATUSES.includes(String(record?.status || '').toLowerCase())) return 'in_progress'
  if (['on_time', 'late', 'early'].includes(record?.trang_thai)) return record.trang_thai
  return 'none'
}

export const HISTORY_TONE_LABEL = {
  on_time: 'Đúng hạn',
  late: 'Trễ',
  early: 'Sớm',
  in_progress: 'Đang làm',
  none: 'Không có khung HĐ',
}

/** Nhãn đầy đủ: "Trễ 5 ngày" / "Sớm 3 ngày" */
export const historyToneLabel = (record) => {
  const tone = historyTone(record)
  const days = Number(record?.thoi_gian_tre)
  if (tone === 'late' && Number.isFinite(days) && days > 0) return `Trễ ${days} ngày`
  if (tone === 'early' && Number.isFinite(days) && days < 0) return `Sớm ${Math.abs(days)} ngày`
  return HISTORY_TONE_LABEL[tone]
}

/** Gom mốc theo hệ thống, trong hệ xếp theo đợt rồi ngày làm */
export const groupHistoryBySystem = (records = []) => {
  const map = new Map()
  records.forEach((record) => {
    const rawName = (record.system_type_name || '').trim()
    const key = record.system_type_id != null ? `id:${record.system_type_id}` : `name:${rawName || '__none__'}`
    if (!map.has(key)) map.set(key, { key, systemTypeName: rawName, items: [] })
    map.get(key).items.push(record)
  })
  const groups = Array.from(map.values())
  groups.sort((a, b) => {
    const aNamed = Boolean(a.systemTypeName)
    const bNamed = Boolean(b.systemTypeName)
    if (aNamed !== bNamed) return aNamed ? -1 : 1
    return a.systemTypeName.localeCompare(b.systemTypeName, 'vi')
  })
  groups.forEach((group) => {
    group.items.sort((a, b) => {
      const da = dotValue(a.so_thu_tu_dot)
      const db = dotValue(b.so_thu_tu_dot)
      const byDot = (Number.isFinite(da) ? da : Infinity) - (Number.isFinite(db) ? db : Infinity)
      if (byDot !== 0 && Number.isFinite(byDot)) return byDot
      const byDate = timeValue(a.ngay_thuc_hien) - timeValue(b.ngay_thuc_hien)
      if (byDate !== 0 && Number.isFinite(byDate)) return byDate
      return (Number(a.id) || 0) - (Number(b.id) || 0)
    })
  })
  return groups
}

/**
 * Ma trận Hệ thống × Đợt của một công trình (đã lọc theo kỳ hợp đồng).
 * Cột = Đợt 1 … đợt lớn nhất có mốc (liền nhau: ô trống = đợt chưa làm trong lịch sử) + "Chưa gắn đợt".
 */
export const buildHistoryMatrix = (records = []) => {
  const systems = groupHistoryBySystem(records)
  let maxDot = 0
  let hasNoDot = false
  records.forEach((item) => {
    const dot = dotValue(item.so_thu_tu_dot)
    if (Number.isFinite(dot) && dot > 0) maxDot = Math.max(maxDot, dot)
    else hasNoDot = true
  })
  const columns = Array.from({ length: maxDot }, (_, i) => ({ key: `d${i + 1}`, label: `Đợt ${i + 1}` }))
  if (hasNoDot) columns.push({ key: 'none', label: 'Chưa gắn đợt' })
  const rows = systems.map((system) => {
    const cells = {}
    const counts = { on_time: 0, late: 0, early: 0, in_progress: 0, none: 0 }
    system.items.forEach((item) => {
      const dot = dotValue(item.so_thu_tu_dot)
      const key = Number.isFinite(dot) && dot > 0 ? `d${dot}` : 'none'
      ;(cells[key] = cells[key] || []).push(item)
      counts[historyTone(item)] += 1
    })
    return {
      key: system.key,
      systemName: system.systemTypeName || 'Chưa gắn hệ',
      total: system.items.length,
      counts,
      cells,
    }
  })
  return { columns, rows }
}

/** Số mốc theo tông (dải số liệu đầu khung chi tiết) */
export const historySummary = (records = []) => {
  const counts = { total: records.length, on_time: 0, late: 0, early: 0, in_progress: 0, none: 0 }
  records.forEach((item) => { counts[historyTone(item)] += 1 })
  return counts
}

export const shortHistoryDate = (record) => {
  const d = record?.ngay_thuc_hien ? dayjs(record.ngay_thuc_hien) : null
  if (!d || !d.isValid()) return '—'
  // Việc làm bù đợt nợ của HĐ đã hết hạn (ngày làm nằm sau kỳ HĐ)
  return record?.makeup ? `${d.format('DD/MM')} bù` : d.format('DD/MM')
}

export const formatHistoryDate = (value) => (value && dayjs(value).isValid() ? dayjs(value).format('DD/MM/YYYY') : '')

export const historyDateRange = (record) => {
  const start = formatHistoryDate(record?.ngay_thuc_hien)
  const end = formatHistoryDate(record?.ngay_ket_thuc)
  if (!start) return '—'
  return end && end !== start ? `${start} → ${end}` : start
}
