import dayjs from 'dayjs'

/**
 * Logic thuần của thanh lọc chung (FilterBar): mốc thời gian nhanh, nhãn khoảng ngày,
 * cây Nơi (Danh mục → Khu vực → Công trình) cho TreeSelect.
 *
 * Khoảng thời gian luôn là { start: dayjs, end: dayjs } (cả hai đầu tính trọn ngày) hoặc null.
 */

const startOfWeek = (d) => {
  // Tuần bắt đầu Thứ Hai
  const dow = (d.day() + 6) % 7
  return d.subtract(dow, 'day').startOf('day')
}

/** Mốc nhanh — tính lại mỗi lần mở (theo hôm nay). */
export const buildPeriodPresets = (today = dayjs()) => {
  const t = today.startOf('day')
  const weekStart = startOfWeek(t)
  const lastMonth = t.subtract(1, 'month')
  return [
    { key: 'today', label: 'Hôm nay', start: t, end: t },
    { key: 'yesterday', label: 'Hôm qua', start: t.subtract(1, 'day'), end: t.subtract(1, 'day') },
    { key: 'this_week', label: 'Tuần này', start: weekStart, end: weekStart.add(6, 'day') },
    { key: 'last_7', label: '7 ngày qua', start: t.subtract(6, 'day'), end: t },
    { key: 'this_month', label: 'Tháng này', start: t.startOf('month'), end: t.endOf('month').startOf('day') },
    {
      key: 'last_month',
      label: 'Tháng trước',
      start: lastMonth.startOf('month'),
      end: lastMonth.endOf('month').startOf('day'),
    },
    { key: 'last_30', label: '30 ngày qua', start: t.subtract(29, 'day'), end: t },
  ]
}

export const normalizePeriod = (period) => {
  if (!period?.start || !period?.end) return null
  const start = dayjs(period.start)
  const end = dayjs(period.end)
  if (!start.isValid() || !end.isValid()) return null
  return start.isAfter(end, 'day')
    ? { start: end.startOf('day'), end: start.startOf('day') }
    : { start: start.startOf('day'), end: end.startOf('day') }
}

export const samePeriod = (a, b) => {
  const pa = normalizePeriod(a)
  const pb = normalizePeriod(b)
  if (!pa && !pb) return true
  if (!pa || !pb) return false
  return pa.start.isSame(pb.start, 'day') && pa.end.isSame(pb.end, 'day')
}

/** Khóa mốc nhanh đang khớp (để tô), hoặc null. */
export const matchPreset = (period, presets) => {
  const p = normalizePeriod(period)
  if (!p) return null
  const hit = (presets || []).find((x) => samePeriod(p, x))
  return hit ? hit.key : null
}

const isFullMonth = (p) =>
  p.start.date() === 1
  && p.start.isSame(p.end, 'month')
  && p.end.isSame(p.end.endOf('month'), 'day')

/** Nhãn ngắn của khoảng ngày: "Hôm nay", "Tháng 11/2026", "03/11 – 09/11/2026"… */
export const periodLabel = (period, presets = buildPeriodPresets()) => {
  const p = normalizePeriod(period)
  if (!p) return null
  const preset = (presets || []).find((x) => samePeriod(p, x))
  if (preset) return preset.label
  if (p.start.isSame(p.end, 'day')) return p.start.format('DD/MM/YYYY')
  if (isFullMonth(p)) return `Tháng ${p.start.format('MM/YYYY')}`
  if (p.start.isSame(p.end, 'year')) return `${p.start.format('DD/MM')} – ${p.end.format('DD/MM/YYYY')}`
  return `${p.start.format('DD/MM/YYYY')} – ${p.end.format('DD/MM/YYYY')}`
}

/** Đếm điều kiện đang có tác dụng. */
export const countActive = ({ search, period, fields = [], tags = [] }) => {
  let n = 0
  if (search && String(search.value || '').trim() && !search.disabled) n += 1
  if (period && normalizePeriod(period.value) && !period.disabled && !period.notCounted) n += 1
  fields.forEach((f) => {
    if (f.hidden || f.disabled) return
    if (isFieldActive(f)) n += 1
  })
  n += (tags || []).filter(Boolean).length
  return n
}

export const isFieldActive = (field) => {
  const v = field?.value
  if (Array.isArray(v)) return v.length > 0
  return v != null && v !== '' && v !== 'all'
}

/* ── Cây Nơi: Danh mục → Khu vực → Công trình (value: c:<id> / z:<id> / b:<id>) ── */

const TYPE_PREFIX = { category: 'c', zone: 'z', building: 'b' }

export const buildPlaceTreeData = (tree) => {
  const walk = (nodes) => (Array.isArray(nodes) ? nodes : [])
    .filter((n) => TYPE_PREFIX[n.building_type])
    .map((n) => {
      const children = walk(n.children)
      return {
        value: `${TYPE_PREFIX[n.building_type]}:${n.id}`,
        title: n.name,
        children: children.length ? children : undefined,
      }
    })
  return walk(tree)
}

/** { category, zone, building } → giá trị TreeSelect (ô sâu nhất). */
export const placeValue = ({ category, zone, building } = {}) => {
  if (building && building !== 'all') return `b:${building}`
  if (zone && zone !== 'all') return `z:${zone}`
  if (category && category !== 'all') return `c:${category}`
  return undefined
}

/** Giá trị TreeSelect → patch { category, zone, building } (chỉ một cấp có giá trị). */
export const placePatch = (value) => {
  const patch = { category: null, zone: null, building: null }
  if (!value) return patch
  const [prefix, raw] = String(value).split(':')
  const id = Number(raw)
  if (!Number.isFinite(id)) return patch
  if (prefix === 'b') patch.building = id
  else if (prefix === 'z') patch.zone = id
  else if (prefix === 'c') patch.category = id
  return patch
}

/** Chuỗi so khớp không dấu (tìm trong Select / TreeSelect). */
export const foldText = (s) => String(s ?? '')
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .replace(/đ/g, 'd')
  .replace(/Đ/g, 'D')
  .toLowerCase()

/** Cây Nơi chỉ tới Khu vực (khi Công trình là chip chọn nhiều riêng, hoặc trang tự chọn công trình). */
export const buildZoneTreeData = (tree) => {
  const strip = (nodes) => (nodes || [])
    .filter((n) => !String(n.value).startsWith('b:'))
    .map((n) => {
      const children = n.children ? strip(n.children) : []
      return { ...n, children: children.length ? children : undefined }
    })
  return strip(buildPlaceTreeData(tree))
}

/** Giá trị TreeSelect (c:/z:) → { category, zone } */
export const zonePatch = (value) => {
  const { category, zone } = placePatch(value)
  return { category, zone }
}
