import dayjs from 'dayjs'
import api, { getResponseData, getAllPaginatedData } from '../../utils/api'

const ORDERING_FIELDS = new Set([
  'execution_date',
  'end_date',
  'created_at',
  'so_thu_tu_dot',
  'status',
  'status_rank',
  'id',
])

/** Mặc định Khoảng ngày trang Công việc bảo trì: 3 ngày trước → hôm nay → 3 ngày sau. */
export const buildDefaultMaintenanceDateRange = () => {
  const today = dayjs().startOf('day')
  return [today.subtract(3, 'day'), today.add(3, 'day')]
}

/** Map Ant Design sorter field → DRF ordering field */
export const mapSortFieldToOrdering = (field) => {
  if (!field) return null
  if (field === 'date_range') return 'execution_date'
  if (ORDERING_FIELDS.has(field)) return field
  return null
}

export const buildPersonnelTaskListParams = ({
  filters,
  activeOperatingYear,
  pagination,
  sortState,
  page,
  pageSize,
}) => {
  // FAB deep-link: pin đúng 1 task — bỏ các filter có thể loại nhầm
  if (filters.task_id != null && filters.task_id !== '') {
    return {
      work_type: filters.work_type,
      id: filters.task_id,
      exclude_from_execution_plan: 1,
      page: 1,
      page_size: pageSize ?? pagination?.pageSize ?? 10,
    }
  }

  const params = {
    work_type: filters.work_type,
    building: filters.building || undefined,
    status: filters.status || undefined,
    system_type: filters.system_type || undefined,
    leader: filters.leader || undefined,
    exclude_from_execution_plan: 1,
    page: page ?? pagination?.current ?? 1,
    page_size: pageSize ?? pagination?.pageSize ?? 10,
  }

  if (activeOperatingYear) params.operating_year = activeOperatingYear

  if (filters.date_range && filters.date_range.length === 2) {
    params.execution_date_after = filters.date_range[0].format('YYYY-MM-DD')
    params.execution_date_before = filters.date_range[1].format('YYYY-MM-DD')
  }

  if (filters.category) params.category = filters.category
  if (filters.zone) params.zone = filters.zone
  if (filters.dot) params.so_thu_tu_dot = filters.dot
  if (filters.user) params.user = filters.user
  if (filters.search) params.search = filters.search

  const sortField = mapSortFieldToOrdering(sortState?.field)
  if (sortField && sortState?.order) {
    params.ordering = `${sortState.order === 'ascend' ? '' : '-'}${sortField}`
  } else {
    // Ưu tiên trạng thái: Đang bảo trì/đang làm → Hoàn thành; sau đó ngày thực hiện mới nhất
    params.ordering = 'status_rank,-execution_date,-created_at'
  }

  return params
}

export const fetchPersonnelTasksPage = async (params) => {
  const response = await api.get('/personnel/tasks/', {
    params,
    skipConcurrencyQueue: true,
  })
  const payload = response.data
  const results = Array.isArray(payload)
    ? payload
    : (payload?.results || getResponseData(response) || [])
  const total = Array.isArray(payload)
    ? results.length
    : (typeof payload?.count === 'number' ? payload.count : results.length)
  return {
    results: (Array.isArray(results) ? results : []).filter((item) => !item.from_execution_plan),
    total,
  }
}

export const fetchPersonnelTasksFilterMeta = async (params) => {
  const { page, page_size, ordering, search, ...metaParams } = params || {}
  const response = await api.get('/personnel/tasks/filter-meta/', {
    params: metaParams,
    skipConcurrencyQueue: true,
  })
  const dots = response?.data?.dots
  return Array.isArray(dots) ? dots.filter((d) => d != null).sort((a, b) => a - b) : []
}

export const checkMaintenanceDuplicate = async ({
  building,
  systemType,
  soThuTuDot,
  excludeId,
}) => {
  if (!building || systemType == null || soThuTuDot == null) {
    return { exists: false }
  }
  const params = {
    building,
    system_type: systemType,
    so_thu_tu_dot: soThuTuDot,
  }
  if (excludeId != null && excludeId !== '') params.exclude_id = excludeId
  const response = await api.get('/personnel/tasks/check-duplicate/', { params })
  return response?.data || { exists: false }
}

/** Chỉ gọi khi user bấm Export/In — không load sẵn khi mở trang. */
export const fetchPersonnelTasksForExport = async (baseParams, {
  pageSize = 100,
  maxPages = 100,
} = {}) => {
  const { page, page_size, ordering, ...exportParams } = baseParams || {}
  const data = await getAllPaginatedData('/personnel/tasks/', {
    ...exportParams,
    // Cần daily_staffing để cột Tổng ngày công / Nhân sự/ngày chính xác
    full: 1,
  }, {
    pageSize,
    maxPages,
    maxRetries: 2,
    skipConcurrencyQueue: true,
  })
  return (Array.isArray(data) ? data : []).filter((item) => !item.from_execution_plan)
}
