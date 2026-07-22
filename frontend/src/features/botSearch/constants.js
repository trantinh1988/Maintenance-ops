/** Bot Search Offline — constants */

export const SEARCH_INDEX_API = '/search-index/'
export const SEARCH_LIVE_API = '/search/'
export const POLL_INTERVAL_MS = 3 * 60 * 1000
export const DEBOUNCE_MS = 150
export const LIVE_DEBOUNCE_MS = 280
export const MAX_RESULTS = 25
export const IDB_NAME = 'mo_bot_search'
/** Bump khi thêm type entity — buộc full re-sync, bỏ cache IndexedDB cũ. */
export const IDB_VERSION = 6
export const INDEX_SCHEMA = 6
export const IDB_STORE = 'index'

export const TYPE_BADGE_COLORS = {
  'Dự án': 'blue',
  'Hạng mục nhỏ': 'cyan',
  'Sự cố': 'red',
  'Sửa chữa': 'orange',
  'Lịch công tác': 'geekblue',
  'Lịch sử bảo trì': 'lime',
}


/** Status codes treated as completed → 100% */
export const COMPLETED_STATUSES = new Set([
  'completed',
  'done',
  'resolved',
  'closed',
  'accepted',
  'returned',
  'APPROVED',
  'approved',
  'on_time',
  'early',
  'warranty_expired',
])

/** Status codes treated as in-progress → time-based % */
export const IN_PROGRESS_STATUSES = new Set([
  'in_progress',
  'open',
  'received',
  'pending_acceptance',
  'planning',
  'pending',
  'planned',
  'transferred',
  'active',
  'due',
  'overdue',
  'PENDING',
  'late',
  'warranty_active',
  'in_stock',
  'allocated_project',
  'allocated_maintenance',
  'allocated_incident',
  'allocated_construction',
  'allocated_personal',
  'under_repair',
])

export const TYPE_TO_PATH = {
  'Dự án': '/projects',
  'Sự cố': '/assignments/list',
  'Sửa chữa': '/repairs',
  'Hạng mục nhỏ': '/assignments/construction',
  'Lịch công tác': '/reports/employee',
  'Lịch sử bảo trì': '/assignments/add',
}

