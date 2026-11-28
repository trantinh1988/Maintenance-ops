import { customerFilterFromUrl } from '../../components/customers/useCustomerFilters'
import dayjs from 'dayjs'
import {
  hydrateDateFiltersFromRange,
  sameDateFilterState,
} from '../../components/incidentsRepairs/dateFilterUtils'
import {
  INCIDENT_PRIORITY_LABELS,
  INCIDENT_STATUS_LABELS,
} from '../../constants/incidentRepairLabels'

export const VALID_INCIDENT_STATUSES = Object.keys(INCIDENT_STATUS_LABELS)

/** Bước wizard: Ghi nhận → Phân công → Kết quả */
export const INCIDENT_STATUS_STEP = {
  open: 0,
  pending: 1,
  in_progress: 1,
  transferred: 1,
  resolved: 2,
  closed: 2,
}

export const INCIDENT_STEP_TITLES = [
  'Ghi nhận sự cố',
  'Phân công',
  'Kết quả',
]

export const INCIDENT_STATUS_HEX = {
  open: 'var(--c-tx-cf1322)',
  pending: 'var(--c-tx-d46b08)',
  in_progress: 'var(--c-tx-0958d9)',
  resolved: 'var(--c-tx-389e0d)',
  closed: 'var(--app-text)',
  transferred: 'var(--c-tx-d46b08)',
}

export const PRIORITY_OPTIONS = Object.entries(INCIDENT_PRIORITY_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export const STATUS_OPTIONS = Object.entries(INCIDENT_STATUS_LABELS)
  .filter(([value]) => value !== 'transferred') // legacy — map về pending
  .map(([value, label]) => ({
    value,
    label,
  }))

export const EMPTY_FILTERS = {
  dateMode: 'day', // 'day' | 'month' | 'range'
  filterDate: null,
  filterMonth: null,
  filterRange: null,
  category: null,
  zone: null,
  building: null,
  priority: null,
  status: null,
  system_type: null,
  leader: null,
  customer: null, // Khách hàng / Nhóm KH (theo công trình) — ?customer= / ?customer_group=
  customer_group: null,
  search: '',
  // Thẻ tồn đọng (open | overdue | unassigned | urgent | repeat) — bỏ qua năm / ngày / trạng thái
  attention: null,
}

export const INCIDENT_ATTENTIONS = ['open', 'overdue', 'unassigned', 'urgent', 'repeat']

export const INCIDENT_ATTENTION_LABELS = {
  open: 'Đang mở',
  overdue: 'Quá hạn',
  unassigned: 'Chưa phân công',
  urgent: 'Mức cao / khẩn cấp',
  repeat: 'Lặp lại trong 90 ngày',
}

/** Bỏ dấu tiếng Việt để lấy chữ cái viết tắt. */
export function removeDiacritics(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
}

/**
 * Tách âm tiết đơn giản (VD: Melinh → me + linh) để lấy chữ cái đầu.
 * Tách trước phụ âm đứng giữa hai nguyên âm để tránh Mel+inh → MIP.
 */
export function splitSyllables(word) {
  const w = removeDiacritics(word).replace(/[^a-zA-Z0-9]/g, '')
  if (!w) return []
  const parts = w.split(/(?<=[aeiouyAEIOUY])(?=[bcdfghjklmnpqrstvwxyzBCDFGHJKLMNPQRSTVWXYZ]+[aeiouyAEIOUY])/)
  return parts.filter(Boolean).length ? parts.filter(Boolean) : [w]
}

/**
 * Viết tắt token có dấu chấm/ký tự đặc biệt.
 * "Co.opmart" → COP (brand cố định).
 */
function abbreviateSpecialToken(token) {
  const raw = removeDiacritics(token)
  if (/^(co[.,\s_-]*opmart|coopmart)\b/i.test(raw)) return 'COP'

  const dotParts = raw.split(/[^a-zA-Z0-9]+/).filter(Boolean)
  if (!dotParts.length) return 'XX'

  const chunks = []
  dotParts.forEach((part, idx) => {
    if (idx === 0) {
      chunks.push(part)
      return
    }
    // Phần sau dấu chấm: "opmart" → "op" + "mart"
    if (part.length > 2) {
      chunks.push(part.slice(0, 2), part.slice(2))
    } else {
      chunks.push(part)
    }
  })

  // Chữ đầu chunk 1 + cả chunk 2 (≤2 ký tự) → COP từ Co + op
  if (chunks.length >= 2) {
    const first = chunks[0].charAt(0).toUpperCase()
    const second = chunks[1].toUpperCase()
    return `${first}${second}`
  }
  return chunks.map((c) => c.charAt(0).toUpperCase()).join('') || 'XX'
}

function locationInitials(words) {
  return words
    .map((w) => {
      const clean = removeDiacritics(w).replace(/[^a-zA-Z0-9]/g, '')
      return clean.charAt(0).toUpperCase()
    })
    .filter(Boolean)
    .join('')
}

/**
 * Viết tắt tên công trình / địa điểm.
 * - "Melinh Point" → "MLP"
 * - "Co.opmart Phan Văn Hớn" / "Coopmart Huế" → "COP_PVH" / "COP_H"
 */
export function abbreviateLocationName(name) {
  const trimmed = String(name || '').trim().replace(/\s+/g, ' ')
  if (!trimmed) return 'XX'

  const normalized = removeDiacritics(trimmed)
  const coopMatch = normalized.match(/^(co[.,\s_-]*opmart|coopmart)\b/i)
  if (coopMatch) {
    const rest = trimmed.slice(coopMatch[0].length).replace(/^[\s\-–,]+/, '')
    const location = rest ? locationInitials(rest.split(' ').filter(Boolean)) : ''
    return location ? `COP_${location}` : 'COP'
  }

  const words = trimmed.split(' ').filter(Boolean)
  const hasSpecial = words.some((w) => /[^a-zA-ZÀ-ỹà-ỹ0-9]/.test(w) || /\./.test(w))

  if (hasSpecial) {
    const brand = abbreviateSpecialToken(words[0])
    const location = locationInitials(words.slice(1))
    return location ? `${brand}_${location}` : brand
  }

  const letters = []
  for (const word of words) {
    const clean = removeDiacritics(word).replace(/[^a-zA-Z0-9]/g, '')
    for (const syl of splitSyllables(clean)) {
      if (syl.charAt(0)) letters.push(syl.charAt(0).toUpperCase())
    }
  }
  return letters.join('') || 'XX'
}

/**
 * Tạo mã theo quy tắc: [Viết tắt]-[2 số năm]-[STT 3 chữ số]
 * @example generateProjectCode("Melinh Point", 2026, 1) → "MLP-26-001"
 * @example generateProjectCode("Co.opmart Phan Văn Hớn", 2026, 2) → "COP_PVH-26-002"
 */
export function generateProjectCode(name, year = dayjs().year(), sequence = 1) {
  const abbrev = abbreviateLocationName(name)
  const yy = String(year).slice(-2).padStart(2, '0')
  const stt = String(Math.max(1, Number(sequence) || 1)).padStart(3, '0')
  return `${abbrev}-${yy}-${stt}`
}

/** Prefix mã sự cố theo năm (không gồm STT): "MLP-26-" */
export function buildIncidentCodePrefix(name, year = dayjs().year()) {
  const abbrev = abbreviateLocationName(name)
  const yy = String(year).slice(-2).padStart(2, '0')
  return `${abbrev}-${yy}-`
}

/** Lấy STT lớn nhất từ danh sách mã đã có cùng prefix. */
export function getNextSequenceFromCodes(codes = [], prefix) {
  let max = 0
  const escaped = String(prefix).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${escaped}(\\d{1,})$`, 'i')
  for (const code of codes) {
    const m = String(code || '').trim().match(re)
    if (!m) continue
    const n = parseInt(m[1], 10)
    if (Number.isFinite(n) && n > max) max = n
  }
  return max + 1
}

/** Hydrate list filters from Tổng quan deep-link (?status=&start_date=&end_date=&building_ids=). */
export function parseIncidentFiltersFromSearchParams(searchParams) {
  const next = { ...EMPTY_FILTERS }
  const statusParam = searchParams.get('status')
  if (statusParam && VALID_INCIDENT_STATUSES.includes(statusParam)) {
    next.status = statusParam
  }
  const buildingIdsParam = searchParams.get('building_ids')
  if (buildingIdsParam) {
    const firstId = parseInt(String(buildingIdsParam).split(',')[0], 10)
    if (Number.isFinite(firstId)) next.building = firstId
  }
  const dateHydrated = hydrateDateFiltersFromRange(
    searchParams.get('start_date'),
    searchParams.get('end_date'),
  )
  if (dateHydrated) Object.assign(next, dateHydrated)
  const searchParam = searchParams.get('search')
  if (searchParam) next.search = searchParam
  const attentionParam = searchParams.get('attention')
  if (attentionParam && INCIDENT_ATTENTIONS.includes(attentionParam)) next.attention = attentionParam
  Object.assign(next, customerFilterFromUrl(searchParams.toString()))
  return next
}

export function parseOperatingYearFromSearchParams(searchParams, fallback) {
  const yearParam = searchParams.get('operating_year')
  if (yearParam) {
    const y = parseInt(yearParam, 10)
    if (Number.isFinite(y)) return y
  }
  return fallback
}

/** Merge URL deep-link into filters; return prev when unchanged to avoid extra fetches. */
export function mergeIncidentFiltersFromSearchParams(prev, searchParams) {
  const parsed = parseIncidentFiltersFromSearchParams(searchParams)
  const hasStatus = searchParams.has('status')
  const hasBuilding = searchParams.has('building_ids')
  const hasDates = searchParams.has('start_date') && searchParams.has('end_date')
  const hasSearch = searchParams.has('search')
  const hasAttention = searchParams.has('attention')

  let changed = false
  const next = { ...prev }
  if (hasAttention && next.attention !== parsed.attention) {
    next.attention = parsed.attention
    changed = true
  }
  if (hasStatus && next.status !== parsed.status) {
    next.status = parsed.status
    changed = true
  }
  if (hasBuilding && next.building !== parsed.building) {
    next.building = parsed.building
    changed = true
  }
  if (
    hasDates &&
    !sameDateFilterState(next, parsed)
  ) {
    next.dateMode = parsed.dateMode
    next.filterDate = parsed.filterDate
    next.filterMonth = parsed.filterMonth
    next.filterRange = parsed.filterRange
    changed = true
  }
  if (hasSearch && next.search !== parsed.search) {
    next.search = parsed.search
    changed = true
  }
  return changed ? next : prev
}

export function formatDateTime(value) {
  if (!value) return '-'
  return dayjs(value).format('DD/MM/YYYY HH:mm')
}

/**
 * Tên người xử lý sự cố: ưu tiên đang giữ (assigned/in_progress),
 * fallback assignment đã hoàn thành gần nhất (sau khi đóng/xử lý xong).
 */
export function resolveIncidentHandlerName(incident) {
  if (!incident) return null
  if (incident.current_handler_name) return incident.current_handler_name
  const assignments = Array.isArray(incident.assignments) ? incident.assignments : []
  const active = assignments.find(
    (a) => a?.user_name && (a.status === 'assigned' || a.status === 'in_progress'),
  )
  if (active?.user_name) return active.user_name
  const completed = assignments.find((a) => a?.user_name && a.status === 'completed')
  return completed?.user_name || null
}

export function getApiErrorMessage(error, fallback = 'Có lỗi xảy ra') {
  const data = error?.response?.data
  if (!data) return fallback
  if (typeof data.detail === 'string') return data.detail
  if (typeof data.message === 'string') return data.message
  if (typeof data === 'object') {
    const joined = Object.values(data).flat().filter(Boolean).join(', ')
    if (joined) return joined
  }
  return fallback
}

export function collectZonesFromTree(nodes, acc = []) {
  if (!nodes || !Array.isArray(nodes)) return acc
  nodes.forEach((node) => {
    if (node.building_type === 'zone') acc.push(node)
    if (node.children) collectZonesFromTree(node.children, acc)
  })
  return acc
}

export function buildIncidentPayload(values) {
  const payload = {
    building: values.building_id || null,
    system_type: values.system_type_id,
    title: values.title,
    error_description: values.error_description || null,
    priority: values.priority || 'medium',
    equipment_ids: values.equipment_ids || [],
    address: values.address || null,
    contact_person: values.contact_person || null,
    contact_phone: values.contact_phone || null,
  }
  if (values.construction_work_id) {
    payload.construction_work_id = values.construction_work_id
  }
  if (values.project_id) {
    payload.project_id = values.project_id
  }
  return payload
}

export function digitsOnlyPhone(value) {
  return String(value || '').replace(/\D/g, '')
}

export function getEquipmentIds(incident) {
  return (incident?.equipment_list || [])
    .map((eq) => eq.equipment ?? eq.equipment_id)
    .filter((id) => id != null)
}

export function labelAssignmentStatus(status) {
  if (status === 'completed') return 'Hoàn thành'
  if (status === 'in_progress') return 'Đang làm'
  return 'Đã phân công'
}

export function assignmentTimelineColor(status) {
  if (status === 'completed') return 'green'
  if (status === 'in_progress') return 'blue'
  return 'gray'
}

export function buildYearOptions(operatingYearsList, activeOperatingYear) {
  const currentYear = dayjs().year()
  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
  const fallback = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
  return [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallback])]
    .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
    .sort((a, b) => b - a)
    .map((y) => ({ label: String(y), value: y }))
}
