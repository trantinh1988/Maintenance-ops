import dayjs from 'dayjs'

export const BEFORE_IMAGE_FIELDS = [
  ['before_image', 0],
  ['before_image_2', 1],
  ['before_image_3', 2],
]

export const AFTER_IMAGE_FIELDS = [
  ['after_image', 0],
  ['after_image_2', 1],
  ['after_image_3', 2],
]

/** Phiếu đánh dấu Tính phí (API có thể trả boolean hoặc 0/1). */
export function isChargeableRepair(record) {
  const value = record?.is_chargeable
  return value === true || value === 1 || value === '1' || value === 'true'
}

export const REPAIR_LOCATION_OPTIONS = [
  { label: 'Sửa tại công ty', value: 'at_company' },
  { label: 'Sửa tại công trình', value: 'at_site' },
]

export const WARRANTY_OPTIONS = [
  { label: 'Còn bảo hành', value: 'in_warranty' },
  { label: 'Hết bảo hành', value: 'out_of_warranty' },
  { label: 'Không xác định', value: 'unknown' },
]

export const STATUS_STEP = {
  received: 0,
  in_progress: 1,
  completed: 2,
  returned: 2,
  cancelled: 2,
}

/** Đã tiếp nhận → Đang SC → Hoàn tất (completed) → Đã trả */
export const NEXT_STATUS = {
  received: 'in_progress',
  in_progress: 'completed',
  completed: 'returned',
}

export const NEXT_STATUS_LABEL = {
  received: 'Bắt đầu sửa chữa',
  in_progress: 'Hoàn thành',
  completed: 'Đã trả thiết bị',
}

export function splitRepairDescription(fullDescription = '') {
  const normalized = String(fullDescription || '').trim()
  if (!normalized) return { title: '', details: '' }

  const blocks = normalized.split(/\n\n+/)
  const title = (blocks[0] || '').trim()
  const details = blocks.slice(1).join('\n\n').trim()
  if (details) return { title, details }

  const lines = normalized.split('\n')
  return {
    title: (lines[0] || '').trim(),
    details: lines.slice(1).join('\n').trim(),
  }
}

export function joinRepairDescription(title, details) {
  const t = String(title || '').trim()
  const d = String(details || '').trim()
  if (t && d) return `${t}\n\n${d}`
  return t || d || ''
}

export function getRepairTitle(repair) {
  const fullDesc = repair?.description || ''
  if (fullDesc) {
    const { title } = splitRepairDescription(fullDesc)
    if (title) return title
  }
  const fallback = [
    repair?.equipment_name || repair?.equipment?.name || 'Sửa chữa',
    repair?.model || repair?.serial_number || '',
  ]
    .filter(Boolean)
    .join(' - ')
  return fallback
}

export function labelRepairLocation(loc) {
  if (loc === 'at_company') return 'Sửa tại công ty'
  if (loc === 'at_site') return 'Sửa tại công trình'
  return '-'
}

export function parseCost(raw) {
  if (raw == null || raw === '') return null
  const cost = typeof raw === 'number' ? raw : parseFloat(String(raw).replace(/,/g, ''))
  if (Number.isNaN(cost) || cost < 0) return null
  return cost
}

export function formatDateTime(value) {
  if (!value) return '-'
  return dayjs(value).format('DD/MM/YYYY HH:mm')
}

export function filterSuggestOption(inputValue, option) {
  return String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())
}
