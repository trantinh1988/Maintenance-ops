/**
 * Trạng thái vòng đời thiết bị — màu theo ý nghĩa (constants/statusTones):
 * xanh lá = sẵn trong kho, xanh = đang ở chỗ người mượn, cam = hỏng đang sửa, đỏ = chờ thay.
 */
export const LIFECYCLE_LABELS = {
  in_stock: { color: 'success', text: 'Trong kho' },
  allocated_project: { color: 'processing', text: 'Đang cấp dự án' },
  allocated_maintenance: { color: 'processing', text: 'Đang cấp bảo trì' },
  allocated_incident: { color: 'processing', text: 'Đang cấp sự cố' },
  allocated_construction: { color: 'processing', text: 'Đang cấp thi công' },
  allocated_personal: { color: 'processing', text: 'Đang cấp cá nhân' },
  allocated_repair: { color: 'processing', text: 'Đang cấp sửa chữa' },
  under_repair: { color: 'warning', text: 'Đang sửa chữa' },
  pending_replacement: { color: 'error', text: 'Chờ thay thế' },
}

export const DEST_OPTIONS = [
  { value: 'project', label: 'Dự án' },
  { value: 'maintenance', label: 'Công trình bảo trì' },
  { value: 'incident', label: 'Công việc sự cố' },
  { value: 'construction', label: 'Công việc thi công' },
  { value: 'repair', label: 'Sửa chữa' },
  { value: 'personal', label: 'Cá nhân' },
]

/** Dropdown Xuất kho — gom nhóm cho gọn */
export const CHECKOUT_DEST_OPTIONS = [
  { value: 'construction_site', label: 'Công trình thi công' },
  { value: 'maintenance', label: 'Công trình bảo trì' },
  { value: 'incident_repair', label: 'Sự cố sửa chữa' },
  { value: 'personal', label: 'Cá nhân' },
]

export const CHECKOUT_DEST_COLORS = {
  construction_site: 'geekblue',
  maintenance: 'cyan',
  incident_repair: 'purple',
  personal: 'lime',
}

export const ALLOCATED_STATUSES = [
  'allocated_project',
  'allocated_maintenance',
  'allocated_incident',
  'allocated_construction',
  'allocated_personal',
  'allocated_repair',
]

/** Filter đặc biệt: thiết bị chưa gắn loại */
export const UNCATEGORIZED_CATEGORY_ID = 'uncategorized'

/** Filter nhóm lifecycle: mọi trạng thái đang xuất kho (allocated_*) */
export const LIFECYCLE_GROUP_EXPORTED = 'exported'

/** Filter nhóm lifecycle: thiết bị hỏng cần xử lý (đang sửa / chờ thay) */
export const LIFECYCLE_GROUP_EXCEPTION = 'exception'

export const EXCEPTION_STATUSES = ['under_repair', 'pending_replacement']

/**
 * Ưu tiên hiển thị trong danh sách thiết bị theo thao tác khả dụng:
 * Thao tác (xử lý ngoại lệ) → Xuất (trong kho) → Trả (đã xuất / đang mượn).
 */
export function assetActionSortRank(asset) {
  const status = asset?.lifecycle_status
  if (EXCEPTION_STATUSES.includes(status)) return 0
  if (status === 'in_stock') return 1
  if (ALLOCATED_STATUSES.includes(status)) return 2
  return 3
}

export function compareAssetsByActionPriority(a, b) {
  const rankDiff = assetActionSortRank(a) - assetActionSortRank(b)
  if (rankDiff !== 0) return rankDiff
  const nameDiff = String(a?.name || '').localeCompare(String(b?.name || ''), 'vi')
  if (nameDiff !== 0) return nameDiff
  return (a?.id || 0) - (b?.id || 0)
}

export const MOVEMENT_STATUS_LABELS = {
  open: 'Đang mượn',
  closed: 'Đã trả',
  cancelled: 'Đã hủy',
}

export const DEST_TYPE_LABELS = {
  project: 'Dự án',
  maintenance: 'Bảo trì',
  incident: 'Sự cố',
  construction: 'Thi công',
  repair: 'Sửa chữa',
  personal: 'Cá nhân',
}

export const CONDITION_LABELS = {
  good: 'Tốt',
  fair: 'Khá',
  damaged: 'Hư hỏng',
}

export const CONDITION_OPTIONS = Object.entries(CONDITION_LABELS).map(([value, label]) => ({ value, label }))

/** Kết quả kiểm tra khi nhận trả — một lựa chọn thay cho tình trạng + 2 ô tích cũ */
export const RETURN_OUTCOMES = [
  { value: 'good', label: 'Tốt', tone: 'success', payload: { condition_in: 'good' } },
  { value: 'fair', label: 'Khá (hao mòn)', tone: 'neutral', payload: { condition_in: 'fair' } },
  {
    value: 'repair',
    label: 'Hư hỏng — lập phiếu sửa chữa',
    tone: 'warning',
    payload: { condition_in: 'damaged', damage_flag: true },
  },
  {
    value: 'replace',
    label: 'Hỏng — chờ thay thế',
    tone: 'danger',
    payload: { condition_in: 'damaged', replace_flag: true },
  },
]

/** Lý do phiếu đang mở cần thủ kho chú ý (backend warehouse_attention.py) */
export const ATTENTION_LABELS = {
  overdue: 'Quá hạn trả',
  work_done: 'Việc đã xong, chưa trả',
  holder_inactive: 'Người giữ đã nghỉ / ngừng',
}

/** Thiết bị xuất ra: cố định tại công trình hay đi theo người mượn */
export const LOCATION_MODE_OPTIONS = [
  { value: 'auto', label: 'Theo loại công cụ - dụng cụ' },
  { value: 'lock', label: 'Cố định tại công trình' },
  { value: 'follow', label: 'Đi theo người mượn' },
]

export const REPAIR_STATUS_LABELS = {
  received: 'Chờ thực hiện',
  in_progress: 'Đang làm',
}

/** Bảng màu cố định cho loại công cụ - dụng cụ — lặp theo index/id để dễ nhận diện. */
export const CATEGORY_COLOR_PALETTE = [
  { key: 'teal', tag: 'cyan', ink: 'var(--c-tx-0f766e)', soft: 'var(--c-bg-ecfeff)', border: '#5eead4' },
  { key: 'blue', tag: 'blue', ink: 'var(--c-tx-1d4ed8)', soft: 'var(--c-bg-eff6ff)', border: 'var(--c-bd-93c5fd)' },
  { key: 'violet', tag: 'purple', ink: '#6d28d9', soft: 'var(--c-bg-f5f3ff)', border: 'var(--c-bd-c4b5fd)' },
  { key: 'amber', tag: 'gold', ink: 'var(--c-tx-b45309)', soft: 'var(--c-bg-fffbeb)', border: '#fcd34d' },
  { key: 'rose', tag: 'magenta', ink: 'var(--c-tx-be185d)', soft: 'var(--c-bg-fdf2f8)', border: 'var(--c-bd-f9a8d4)' },
  { key: 'orange', tag: 'orange', ink: 'var(--c-tx-c2410c)', soft: 'var(--c-bg-fff7ed)', border: 'var(--c-bd-fdba74)' },
  { key: 'green', tag: 'green', ink: 'var(--c-tx-15803d)', soft: 'var(--c-bg-f0fdf4)', border: 'var(--c-bd-86efac)' },
  { key: 'indigo', tag: 'geekblue', ink: 'var(--c-tx-3730a3)', soft: 'var(--c-bg-eef2ff)', border: 'var(--c-bd-a5b4fc)' },
  { key: 'red', tag: 'red', ink: 'var(--c-tx-b91c1c)', soft: 'var(--c-bg-fef2f2)', border: 'var(--c-bd-fca5a5)' },
  { key: 'slate', tag: 'default', ink: 'var(--c-tx-334155)', soft: 'var(--app-fill-soft)', border: 'var(--c-bd-cbd5e1)' },
]

/**
 * Màu nhận diện theo loại công cụ - dụng cụ.
 * Ưu tiên index trong danh sách (ổn định khi sắp xếp cố định); fallback hash theo id.
 */
export function getCategoryColor(categoryId, index) {
  const palette = CATEGORY_COLOR_PALETTE
  if (typeof index === 'number' && index >= 0) {
    return palette[index % palette.length]
  }
  const n = Number(categoryId)
  if (Number.isFinite(n) && n > 0) {
    return palette[n % palette.length]
  }
  let hash = 0
  const s = String(categoryId ?? '')
  for (let i = 0; i < s.length; i += 1) hash = (hash + s.charCodeAt(i) * (i + 1)) % palette.length
  return palette[hash]
}

export const DEST_TYPE_COLORS = {
  project: 'blue',
  maintenance: 'cyan',
  incident: 'purple',
  construction: 'geekblue',
  repair: 'orange',
  personal: 'lime',
}
