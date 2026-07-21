/**
 * Enhanced Reports Data Fetching Logic
 * GIAI ĐOẠN 1+2 Optimizations:
 * 
 * - Server-side date filtering
 * - Request abort/deduplication
 * - Lazy loading of data sources
 * - Request caching
 * - Chunk processing
 */

import api, { getResponseData, getAllPaginatedData } from '../utils/api'
import { reportsCacheManager } from '../utils/reportsCacheManager'
import dayjs from 'dayjs'

/**
 * Fetch PersonnelTasks với date range filter (server-side)
 * GIAI ĐOẠN 1: Thêm server-side filtering
 */
export async function fetchPersonnelTasks(params, signal) {
  const endpoint = '/personnel/tasks'
  const apiParams = {
    page_size: 100,
    exclude_from_execution_plan: 1,
    full: 1, // Lịch công tác cần daily_staffing trên list
    ...params,
    // GIAI ĐOẠN 1: Server-side date filtering
    ...(params.dateRange?.[0] && { date_from: params.dateRange[0].format('YYYY-MM-DD') }),
    ...(params.dateRange?.[1] && { date_to: params.dateRange[1].format('YYYY-MM-DD') }),
  }

  // Remove dateRange từ params (không cần send object)
  delete apiParams.dateRange

  // GIAI ĐOẠN 2: Request caching
  return await reportsCacheManager.withCache(
    endpoint,
    apiParams,
    () =>
      getAllPaginatedData(endpoint, apiParams, {
        pageSize: 100,
        maxPages: 100,
        signal,
      }),
    60000 // 60s TTL
  )
}

/**
 * Fetch ConstructionWorks với date range filter
 * GIAI ĐOẠN 1: Server-side date filtering
 */
export async function fetchConstructionWorks(params, signal) {
  const constructionParams = {
    ...params,
    // GIAI ĐOẠN 1: Server-side filtering
    ...(params.dateRange?.[0] && { start_date_from: params.dateRange[0].format('YYYY-MM-DD') }),
    ...(params.dateRange?.[1] && { start_date_to: params.dateRange[1].format('YYYY-MM-DD') }),
  }

  delete constructionParams.dateRange

  // GIAI ĐOẠN 2: Request caching
  return await reportsCacheManager.withCache(
    '/construction-works/',
    constructionParams,
    () =>
      api
        .get('/construction-works/', { params: constructionParams, signal })
        .then((r) => getResponseData(r) || []),
    60000
  )
}

/**
 * Fetch Repairs (at_site) với date range filter
 * GIAI ĐOẠN 1: Server-side filtering
 */
export async function fetchRepairsAtSite(params, signal) {
  const repairParams = {
    repair_location: 'at_site',
    ...params,
    // GIAI ĐOẠN 1: Server-side filtering
    ...(params.dateRange?.[0] && { receive_date_from: params.dateRange[0].format('YYYY-MM-DD') }),
    ...(params.dateRange?.[1] && { receive_date_to: params.dateRange[1].format('YYYY-MM-DD') }),
  }

  delete repairParams.dateRange

  // GIAI ĐOẠN 2: Request caching
  return await reportsCacheManager.withCache(
    '/repairs/',
    repairParams,
    () =>
      api
        .get('/repairs/', { params: repairParams, signal })
        .then((r) => getResponseData(r) || []),
    60000
  )
}

/**
 * Build fetch params từ filters
 */
export function buildFetchParams(filters) {
  const params = {}

  if (filters.dateRange) {
    params.dateRange = filters.dateRange
  }

  if (filters.selectedUser) {
    params.user_id = filters.selectedUser
  }

  if (filters.selectedBuilding) {
    params.building = filters.selectedBuilding
  }

  if (filters.selectedSystem) {
    params.system_type = filters.selectedSystem
  }

  if (filters.selectedWorkType) {
    params.work_type = filters.selectedWorkType
  }

  return params
}

/**
 * Lazy load data sources - fetch từng phần
 * GIAI ĐOẠN 2: Lazy loading
 * 
 * Returns: { personnelTasks, constructionWorks, repairs, projects }
 * được load từng phần
 */
export async function lazyFetchDataSources(filters, signal, onProgress = () => {}) {
  const params = buildFetchParams(filters)
  const results = {
    personnelTasks: [],
    constructionWorks: [],
    repairs: [],
    projects: [],
  }

  try {
    // GIAI ĐOẠN 2: Load PersonnelTasks trước
    console.debug('[LazyFetch] Loading PersonnelTasks...')
    results.personnelTasks = await fetchPersonnelTasks(params, signal)
    onProgress({ stage: 'personnel_tasks_loaded', count: results.personnelTasks.length })
  } catch (error) {
    console.error('[LazyFetch] PersonnelTasks error:', error)
    results.personnelTasks = []
  }

  try {
    // GIAI ĐOẠN 2: Load ConstructionWorks
    console.debug('[LazyFetch] Loading ConstructionWorks...')
    results.constructionWorks = await fetchConstructionWorks(params, signal)
    onProgress({ stage: 'construction_works_loaded', count: results.constructionWorks.length })
  } catch (error) {
    console.error('[LazyFetch] ConstructionWorks error:', error)
    results.constructionWorks = []
  }

  try {
    // GIAI ĐOẠN 2: Load Repairs
    console.debug('[LazyFetch] Loading Repairs...')
    results.repairs = await fetchRepairsAtSite(params, signal)
    onProgress({ stage: 'repairs_loaded', count: results.repairs.length })
  } catch (error) {
    console.error('[LazyFetch] Repairs error:', error)
    results.repairs = []
  }

  // Projects thường lightweight, nên fetch cuối
  // (nếu cần lazy load projects, thêm vào đây)

  onProgress({ stage: 'all_loaded' })
  return results
}

/**
 * Get params từ filters
 */
export function getParamsForReportData(filters) {
  return buildFetchParams(filters)
}
