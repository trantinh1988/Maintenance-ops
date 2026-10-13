export const SOURCE_META = {
  construction: { label: 'Hạng mục nhỏ', color: '#08979c', tint: '#e6fffb' },
  maintenance: { label: 'Bảo trì', color: '#1677ff', tint: '#e6f4ff' },
  incident: { label: 'Sự cố', color: '#cf1322', tint: '#fff1f0' },
  repair: { label: 'Sửa chữa', color: '#d46b08', tint: '#fff7e6' },
  project: { label: 'Dự án', color: '#722ed1', tint: '#f9f0ff' },
}

export const STATUS_META = {
  assigned: { label: 'Chờ thực hiện', color: 'gold', bg: '#fffbe6', fg: '#ad6800', border: '#ffe58f' },
  in_progress: { label: 'Đang làm', color: 'processing', bg: '#e6f4ff', fg: '#0958d9', border: '#91caff' },
  done: { label: 'Hoàn thành', color: 'success', bg: '#f6ffed', fg: '#237804', border: '#b7eb8f' },
  handed_over: { label: 'Đã bàn giao', color: 'purple', bg: '#f9f0ff', fg: '#531dab', border: '#d3adf7' },
  cancelled: { label: 'Đã hủy', color: 'default', bg: '#fafafa', fg: '#595959', border: '#d9d9d9' },
}

export const ROLE_LABELS = {
  lead: 'Phụ trách',
  worker: 'Thực hiện',
  both: 'Phụ trách + Thực hiện',
}

export const PHOTO_PHASES = [
  { value: 'before', label: 'Trước' },
  { value: 'during', label: 'Đang làm' },
  { value: 'after', label: 'Sau' },
  { value: 'issue', label: 'Phát sinh' },
  { value: 'handover', label: 'Bàn giao' },
  { value: 'complete', label: 'Hoàn thành' },
]

export const OPEN_STATUSES = 'assigned,in_progress'

export const ALL_STATUSES = 'assigned,in_progress,done,handed_over'

/** Đang giữ: số công trình và số việc hiện trước trong mỗi cột thời gian. */
export const OPEN_SITE_SIZE = 4
export const OPEN_JOBS = 3

/** Đã xong: số việc hiện trước trong mỗi cột loại. */
export const DONE_JOBS = 6

/** Cột tab Đã xong, đúng thứ tự hiển thị. */
export const DONE_COLUMN_ORDER = ['maintenance', 'incident', 'repair', 'construction', 'project']

export const SOURCE_ORDER = ['incident', 'repair', 'maintenance', 'construction', 'project']

export const PROJECT_STATUS_META = {
  planning: { label: 'Lập kế hoạch', color: 'purple', bg: '#f9f0ff', fg: '#531dab', border: '#d3adf7' },
  in_progress: { label: 'Đang thực hiện', color: 'processing', bg: '#e6f4ff', fg: '#0958d9', border: '#91caff' },
  pending_acceptance: { label: 'Chờ nghiệm thu', color: 'gold', bg: '#fffbe6', fg: '#ad6800', border: '#ffe58f' },
  accepted: { label: 'Đã nghiệm thu', color: 'success', bg: '#f6ffed', fg: '#237804', border: '#b7eb8f' },
  closed: { label: 'Đã đóng', color: 'default', bg: '#fafafa', fg: '#595959', border: '#d9d9d9' },
  cancelled: { label: 'Đã hủy', color: 'error', bg: '#fff1f0', fg: '#cf1322', border: '#ffa39e' },
}

export const PROJECT_STATUS_ACTIONS = [
  { value: 'planning', label: 'Lập kế hoạch' },
  { value: 'in_progress', label: 'Đang thực hiện' },
  { value: 'pending_acceptance', label: 'Chờ nghiệm thu' },
]

export function displayStatus(task) {
  if (task?.source_type === 'project' && PROJECT_STATUS_META[task.source_status]) {
    return PROJECT_STATUS_META[task.source_status]
  }
  return STATUS_META[task?.status] || { label: task?.status || '', bg: '#fafafa', fg: '#595959', border: '#d9d9d9' }
}

export const STATUS_FILTERS = [
  { value: OPEN_STATUSES, label: 'Đang giữ', className: 'is-open' },
  { value: 'done', label: 'Đã xong', className: 'is-done' },
  { value: 'handed_over', label: 'Đã bàn giao', className: 'is-handover' },
  { value: ALL_STATUSES, label: 'Tất cả', className: 'is-all' },
]
