import { customerFilterParams } from '../../components/customers/useCustomerFilters'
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

  // Thẻ trang Điều phối (Làm hôm nay, Quá ngày kết thúc, …): tính mọi thời điểm, khớp số trên thẻ
  // → bỏ năm vận hành / khoảng ngày / trạng thái
  const attention = filters.attention || null
  const params = {
    work_type: filters.work_type,
    building: filters.building || undefined,
    status: attention ? undefined : (filters.status || undefined),
    attention: attention || undefined,
    system_type: filters.system_type || undefined,
    leader: filters.leader || undefined,
    exclude_from_execution_plan: 1,
    page: page ?? pagination?.current ?? 1,
    page_size: pageSize ?? pagination?.pageSize ?? 10,
  }

  if (activeOperatingYear && !attention) params.operating_year = activeOperatingYear

  if (!attention && filters.date_range && filters.date_range.length === 2) {
    params.execution_date_after = filters.date_range[0].format('YYYY-MM-DD')
    params.execution_date_before = filters.date_range[1].format('YYYY-MM-DD')
  }

  if (filters.category) params.category = filters.category
  if (filters.zone) params.zone = filters.zone
  if (filters.dot) params.so_thu_tu_dot = filters.dot
  if (filters.user) params.user = filters.user
  if (filters.search) params.search = filters.search
  Object.assign(params, customerFilterParams(filters)) // khách hàng của công trình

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

/** Bỏ khoảng ngày, trạng thái, đợt, người — để timeline thấy mọi đợt của công trình. */
export const personnelTaskRoundParams = (params) => {
  const next = { ...(params || {}) }
  delete next.page
  delete next.page_size
  delete next.execution_date_after
  delete next.execution_date_before
  delete next.status
  delete next.attention
  delete next.so_thu_tu_dot
  delete next.leader
  delete next.user
  delete next.search
  return next
}

/** Đợt của đúng các công trình đang hiện, không kéo cả năm vận hành. */
export const fetchPersonnelTasksForBuildings = async (params, buildingIds) => {
  const ids = [...new Set(
    (buildingIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id)),
  )]
  if (!ids.length) return { results: [], total: 0 }
  const chunkSize = 40
  const chunks = []
  for (let index = 0; index < ids.length; index += chunkSize) {
    chunks.push(ids.slice(index, index + chunkSize))
  }
  const pages = await Promise.all(chunks.map((chunk) => fetchAllPersonnelTasks({
    ...params,
    building_ids: chunk.join(','),
  })))
  const byId = new Map()
  pages.forEach((page) => {
    ;(page.results || []).forEach((item) => {
      if (item?.id != null) byId.set(item.id, item)
    })
  })
  const results = Array.from(byId.values())
  return { results, total: results.length }
}

/** Cùng bộ lọc với danh sách, lấy đủ các trang để gom theo công trình. */
export const fetchAllPersonnelTasks = async (params) => {
  const { page, page_size, ...rest } = params || {}
  // Cả năm vận hành (~1.200 việc): trang 300 dòng, các trang sau gửi song song — trước đây 12 request
  // 100 dòng nối tiếp nhau làm tab "Theo công trình" chờ lâu (máy chủ chỉ ~30 ms / trang)
  const data = await getAllPaginatedData('/personnel/tasks/', rest, {
    pageSize: 300,
    maxPages: 100,
    concurrency: 4,
    skipConcurrencyQueue: true,
  })
  const results = (Array.isArray(data) ? data : []).filter((item) => !item.from_execution_plan)
  return { results, total: results.length }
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

const VALID_MAINTENANCE_STATUSES = ['pending', 'in_progress', 'completed', 'active']

/** Hydrate list filters from Tổng quan deep-link (?status=&start_date=&end_date=&building=). */
export function parseMaintenanceFiltersFromSearchParams(searchParams) {
  const next = {
    status: null,
    building: null,
    date_range: null,
  }
  const statusParam = searchParams.get('status')
  if (statusParam && VALID_MAINTENANCE_STATUSES.includes(statusParam)) {
    next.status = statusParam === 'active' ? 'in_progress' : statusParam
  }
  const buildingParam = searchParams.get('building') || searchParams.get('building_ids')
  if (buildingParam) {
    const firstId = parseInt(String(buildingParam).split(',')[0], 10)
    if (Number.isFinite(firstId)) next.building = firstId
  }
  const startDateParam = searchParams.get('start_date') || searchParams.get('execution_date_after')
  const endDateParam = searchParams.get('end_date') || searchParams.get('execution_date_before')
  if (startDateParam && endDateParam) {
    const start = dayjs(startDateParam)
    const end = dayjs(endDateParam)
    if (start.isValid() && end.isValid()) next.date_range = [start.startOf('day'), end.startOf('day')]
  }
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

function sameDayRange(a, b) {
  if (!a && !b) return true
  if (!a || !b || a.length !== 2 || b.length !== 2) return false
  return a[0].isSame(b[0], 'day') && a[1].isSame(b[1], 'day')
}

/** Merge URL deep-link into filters; return prev when unchanged to avoid extra fetches. */
export function mergeMaintenanceFiltersFromSearchParams(prev, searchParams) {
  const parsed = parseMaintenanceFiltersFromSearchParams(searchParams)
  const hasStatus = searchParams.has('status')
  const hasBuilding = searchParams.has('building') || searchParams.has('building_ids')
  const hasDates =
    (searchParams.has('start_date') && searchParams.has('end_date'))
    || (searchParams.has('execution_date_after') && searchParams.has('execution_date_before'))
  const clearDates = ['1', 'true', 'yes'].includes(
    String(searchParams.get('clear_dates') || '').toLowerCase()
  )

  let changed = false
  const next = { ...prev }
  if (hasStatus && next.status !== parsed.status) {
    next.status = parsed.status
    changed = true
  }
  if (hasBuilding && next.building !== parsed.building) {
    next.building = parsed.building
    changed = true
  }
  if (hasDates && !sameDayRange(next.date_range, parsed.date_range)) {
    next.date_range = parsed.date_range
    changed = true
  } else if (clearDates && next.date_range != null) {
    next.date_range = null
    changed = true
  }
  if (changed) next.task_id = null
  return changed ? next : prev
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
