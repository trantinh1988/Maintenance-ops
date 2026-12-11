import dayjs from 'dayjs'

/** Phiếu đánh dấu Tính phí (API có thể trả boolean hoặc 0/1). */
export function isChargeableRepair(record) {
  const value = record?.is_chargeable
  return value === true || value === 1 || value === '1' || value === 'true'
}

/**
 * Nhãn «Thu phí» của phiếu (một nguồn cho Hàng đợi, Danh sách, Doanh thu):
 * đã xong mà chưa nhập chi phí thực tế = cam «Thu phí · chưa nhập giá», còn lại tông accent.
 */
export function repairChargeFlag(record) {
  if (!isChargeableRepair(record)) return null
  const noCost = !(Number(record.actual_cost) > 0)
  return ['completed', 'returned'].includes(record.status) && noCost
    ? { text: 'Thu phí · chưa nhập giá', tone: 'warning' }
    : { text: 'Thu phí', tone: 'accent' }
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

/** Mã phiếu (API `code`, backend services/repair_code.py): `SC-<viết tắt công trình>-YY-STT` máy tự cấp,
 *  phiếu cũ = mã gõ tay ở dòng đầu mô tả (`SC26-T11-123E`). '' khi phiếu không có mã. */
export function getRepairCode(repair) {
  return String(repair?.code || '').trim()
}

/** Tiêu đề phiếu (dòng đầu mô tả), không kèm mã. */
export function getRepairPlainTitle(repair) {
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

/** Tiêu đề hiển thị = «Mã · Tiêu đề» (phiếu cũ có tiêu đề chính là mã → chỉ mã). */
export function getRepairTitle(repair) {
  const title = getRepairPlainTitle(repair)
  const code = getRepairCode(repair)
  if (!code) return title
  if (!title || title.toLowerCase() === code.toLowerCase()) return code
  return `${code} · ${title}`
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

const OPEN_REPAIR = ['received', 'in_progress']

/**
 * Nhãn hạn của phiếu (khớp luật thẻ Quá ngày hẹn ở backend):
 * đang mở → "Quá 2 ngày" / "Còn 3 ngày" / "Chưa hẹn"; đã xong → "Xong đúng hẹn" / "Xong trễ".
 */
export function describeRepairDue(record) {
  const due = record?.expected_return_date ? dayjs(record.expected_return_date) : null
  const open = OPEN_REPAIR.includes(record?.status)
  if (!due || !due.isValid()) return open ? { text: 'Chưa hẹn', tone: 'neutral', title: 'Chưa có ngày dự kiến kết thúc' } : null
  const title = `Hẹn xong: ${due.format('DD/MM/YYYY HH:mm')}`
  if (!open) {
    const doneAt = record.actual_return_date ? dayjs(record.actual_return_date) : null
    if (!doneAt?.isValid() || record.status === 'cancelled') return null
    return doneAt.isAfter(due.add(1, 'hour'))
      ? { text: 'Xong trễ', tone: 'warning', title }
      : { text: 'Xong đúng hẹn', tone: 'success', title }
  }
  const diffH = due.diff(dayjs(), 'hour', true)
  const abs = Math.abs(diffH)
  const span = abs < 24 ? `${Math.max(1, Math.round(abs))} giờ` : `${Math.round(abs / 24)} ngày`
  if (diffH < 0) return { text: `Quá ${span}`, tone: 'danger', title }
  return { text: `Còn ${span}`, tone: diffH < 24 ? 'warning' : 'neutral', title }
}

export const REPAIR_ATTENTIONS = ['open', 'received', 'in_progress', 'overdue', 'no_due', 'unassigned', 'not_returned', 'no_cost']

export const REPAIR_ATTENTION_LABELS = {
  open: 'Đang mở',
  received: 'Chờ thực hiện',
  in_progress: 'Đang sửa',
  overdue: 'Quá ngày hẹn',
  no_due: 'Chưa hẹn ngày xong',
  unassigned: 'Chưa giao người',
  not_returned: 'Chờ trả khách',
  no_cost: 'Thu phí chưa nhập giá',
}
