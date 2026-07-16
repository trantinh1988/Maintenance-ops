export const LIFECYCLE_LABELS = {
  in_stock: { color: 'green', text: 'Trong kho' },
  allocated_project: { color: 'blue', text: 'Đang cấp dự án' },
  allocated_maintenance: { color: 'cyan', text: 'Đang cấp bảo trì' },
  allocated_incident: { color: 'purple', text: 'Đang cấp sự cố' },
  allocated_construction: { color: 'geekblue', text: 'Đang cấp thi công' },
  under_repair: { color: 'orange', text: 'Đang sửa chữa' },
  pending_replacement: { color: 'magenta', text: 'Chờ thay thế' },
}

export const DEST_OPTIONS = [
  { value: 'project', label: 'Dự án' },
  { value: 'maintenance', label: 'Công trình bảo trì' },
  { value: 'incident', label: 'Công việc sự cố' },
  { value: 'construction', label: 'Công việc thi công' },
  { value: 'repair', label: 'Sửa chữa' },
]

export const ALLOCATED_STATUSES = [
  'allocated_project',
  'allocated_maintenance',
  'allocated_incident',
  'allocated_construction',
]

export const EXCEPTION_STATUSES = ['under_repair', 'pending_replacement']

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
}

export const CONDITION_LABELS = {
  good: 'Tốt',
  fair: 'Khá',
  damaged: 'Hư hỏng',
}
