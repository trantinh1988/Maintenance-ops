import { useState, useEffect, useCallback, useRef } from 'react'
import { message } from 'antd'
import api, { getResponseData } from '../../utils/api'
import { API_ENDPOINTS, DEFAULT_CYCLES } from './constants'
import { flattenPlanItems } from './utils'

/**
 * Hook for fetching schedules
 */
export const useSchedules = (filters) => {
  const [schedules, setSchedules] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ key: null, fetchedAt: 0, data: [] })

  const fetchSchedules = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const params = {}
      if (filters.building) params.building = filters.building
      if (filters.system_type) params.system_type = filters.system_type
      if (filters.operating_year != null && filters.operating_year !== '') {
        params.operating_year = filters.operating_year
      }
      // Hint backend cache TTL (không đổi logic, chỉ tăng tốc)
      params.cache_ttl = 120

      const key = JSON.stringify(params)
      const nowMs = Date.now()
      const ttlMs = 2 * 60 * 1000
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        cached.key === key &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      // Nếu có cache: render ngay (đặc biệt khi silent refresh / chuyển tab)
      if (canUseCache) {
        setSchedules(cached.data)
        if (silent) return
      }

      if (!silent) setLoading(true)
      
      // Fetch tất cả các trang để lấy đầy đủ danh sách schedules
      let allSchedules = []
      let page = 1
      let hasMore = true

      while (hasMore) {
        const response = await api.get(API_ENDPOINTS.SCHEDULES, { 
          params: { ...params, page, page_size: 1000 } 
        })
        const responseData = response.data

        let pageSchedules = []
        if (Array.isArray(responseData)) {
          // Non-paginated: trả về array trực tiếp
          pageSchedules = responseData
          hasMore = false
        } else if (responseData?.results && Array.isArray(responseData.results)) {
          // Paginated: lấy từ results
          pageSchedules = responseData.results
          // Kiểm tra xem còn page tiếp theo không
          hasMore = !!responseData.next
          if (hasMore) {
            page++
          }
        } else {
          // Fallback: thử getResponseData
          const data = getResponseData(response)
          if (Array.isArray(data)) {
            pageSchedules = data
          }
          hasMore = false
        }
        
        if (pageSchedules.length > 0) {
          allSchedules = [...allSchedules, ...pageSchedules]
        }
        
        // Safety check: dừng nếu đã fetch quá nhiều pages hoặc không có thêm dữ liệu
        if (page > 100 || pageSchedules.length === 0) {
          if (page > 100) {
            console.warn('[useSchedules] Stopped fetching after 100 pages')
          }
          hasMore = false
        }
      }
      
      console.log('[useSchedules] Fetched schedules:', allSchedules.length, 'total schedules')
      setSchedules(allSchedules)
      cacheRef.current = { key, fetchedAt: nowMs, data: allSchedules }
    } catch (error) {
      console.error('[useSchedules] Error:', error)
      message.error('Lỗi khi tải danh sách bảo trì')
      setSchedules([])
    } finally {
      setLoading(false)
    }
  }, [filters.building, filters.system_type, filters.operating_year])

  useEffect(() => {
    // silent để UI lên nhanh hơn nếu có cache
    fetchSchedules({ silent: true })
  }, [fetchSchedules])

  return { schedules, loading, refetch: fetchSchedules }
}

/**
 * Hook for fetching plan items
 */
export const usePlanItems = () => {
  const [planItems, setPlanItems] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [], operatingYear: null })

  const fetchPlanItems = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      // Lọc theo năm vận hành để giảm dữ liệu và tăng tốc
      let operating_year = null
      try {
        const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
        if (Number.isFinite(v)) operating_year = v
      } catch (_) {}

      const nowMs = Date.now()
      const ttlMs = 30 * 1000 // 30s cache
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        cached.operatingYear === operating_year &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setPlanItems(cached.data)
        if (silent) return
      }

      if (!silent) setLoading(true)

      const response = await api.get(API_ENDPOINTS.PLANS_FROM_ASSIGNMENTS, {
        timeout: 60000,
        params: operating_year ? { operating_year, cache_ttl: 30 } : { cache_ttl: 30 },
      })
      const plans = getResponseData(response)
      const items = flattenPlanItems(plans)
      setPlanItems(items)
      cacheRef.current = { fetchedAt: nowMs, data: items, operatingYear: operating_year }
    } catch (error) {
      console.error('Error fetching plan items:', error)
      setPlanItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchPlanItems({ silent: true })
  }, [fetchPlanItems])

  return { planItems, loading, refetch: fetchPlanItems }
}

/**
 * Hook for fetching cycles
 */
export const useCycles = () => {
  const [cycles, setCycles] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [] })

  const fetchCycles = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 5 * 60 * 1000 // 5 minutes cache (cycles ít thay đổi)
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setCycles(cached.data)
        if (silent) return
      }

      if (!silent) setLoading(true)
      const response = await api.get(API_ENDPOINTS.CYCLES)
      const data = getResponseData(response) || DEFAULT_CYCLES
      setCycles(data)
      cacheRef.current = { fetchedAt: nowMs, data }
    } catch (error) {
      console.error('Error fetching cycles:', error)
      setCycles(DEFAULT_CYCLES)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchCycles({ silent: true })
  }, [fetchCycles])

  return { cycles, loading, refetch: fetchCycles }
}

// Sắp xếp đệ quy các node trong tree theo ID tăng dần.
// Backend có ordering = ['-id'] nhưng UI cần thứ tự ổn định (cũ nhất lên trước).
const sortTreeByIdAsc = (nodes) => {
  if (!Array.isArray(nodes)) return []
  return nodes
    .slice()
    .sort((a, b) => (a.id || 0) - (b.id || 0))
    .map(node => ({
      ...node,
      children: node.children ? sortTreeByIdAsc(node.children) : node.children,
    }))
}

/**
 * Hook for fetching buildings tree
 */
export const useBuildingsTree = () => {
  const [buildingsTree, setBuildingsTree] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [] })

  const fetchBuildingsTree = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 10 * 60 * 1000 // 10 minutes cache (cây công trình ít thay đổi)
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setBuildingsTree(cached.data)
        if (silent) return
      }

      if (!silent) setLoading(true)
      const response = await api.get(API_ENDPOINTS.BUILDINGS_TREE, {
        params: { cache_ttl: 120 },
      })
      const rawData = getResponseData(response) || []
      const data = sortTreeByIdAsc(rawData)
      setBuildingsTree(data)
      cacheRef.current = { fetchedAt: nowMs, data }
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchBuildingsTree({ silent: true })
  }, [fetchBuildingsTree])

  return { buildingsTree, loading, refetch: fetchBuildingsTree }
}

/**
 * Hook for fetching all buildings
 */
export const useAllBuildings = () => {
  const [allBuildings, setAllBuildings] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [] })

  const fetchAllBuildings = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 10 * 60 * 1000 // 10 minutes cache (cây công trình ít thay đổi)
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setAllBuildings(cached.data)
        if (silent) return
      }

      if (!silent) setLoading(true)
      
      // Fetch tất cả các trang để lấy đầy đủ danh sách công trình
      // Filter server-side để chỉ lấy building_type='building'
      let allBuildingsList = []
      let page = 1
      let hasMore = true

      while (hasMore) {
        const response = await api.get(API_ENDPOINTS.BUILDINGS, { 
          params: { page, page_size: 1000, building_type: 'building', cache_ttl: 120 } 
        })
        const responseData = response.data

        let pageBuildings = []
        if (Array.isArray(responseData)) {
          // Non-paginated: trả về array trực tiếp
          pageBuildings = responseData
          hasMore = false
        } else if (responseData?.results && Array.isArray(responseData.results)) {
          // Paginated: lấy từ results
          pageBuildings = responseData.results
          // Kiểm tra xem còn page tiếp theo không
          hasMore = !!responseData.next
          if (hasMore) {
            page++
          }
        } else {
          // Không có dữ liệu
          hasMore = false
        }
        
        if (pageBuildings.length > 0) {
          allBuildingsList = [...allBuildingsList, ...pageBuildings]
        }
        
        // Safety check: dừng nếu đã fetch quá nhiều pages hoặc không có thêm dữ liệu
        if (page > 100 || pageBuildings.length === 0) {
          if (page > 100) {
            console.warn('[useAllBuildings] Stopped fetching after 100 pages')
          }
          hasMore = false
        }
      }
      
      // Lọc chỉ lấy các công trình (building_type === 'building') - double check
      // Sắp xếp theo ID tăng dần để UI nhất quán (backend có ordering = ['-id'])
      const buildings = allBuildingsList
        .filter(b => b && b.building_type === 'building')
        .sort((a, b) => (a.id || 0) - (b.id || 0))
      
      setAllBuildings(buildings)
      cacheRef.current = { fetchedAt: nowMs, data: buildings }
      console.log('[useAllBuildings] Fetched buildings:', buildings.length, 'total buildings (filtered)')
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setAllBuildings([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAllBuildings({ silent: true })
  }, [fetchAllBuildings])

  return { allBuildings, loading, refetch: fetchAllBuildings }
}

/**
 * Hook for fetching system types
 */
export const useSystemTypes = () => {
  const [systemTypes, setSystemTypes] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [] })

  const fetchSystemTypes = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 15 * 60 * 1000 // 15 minutes cache (system types ít thay đổi)
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setSystemTypes(cached.data)
        if (silent) return
      }

      if (!silent) setLoading(true)
      const response = await api.get(API_ENDPOINTS.SYSTEM_TYPES, {
        params: { cache_ttl: 300 },
      })
      const data = getResponseData(response) || []
      setSystemTypes(data)
      cacheRef.current = { fetchedAt: nowMs, data }
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchSystemTypes({ silent: true })
  }, [fetchSystemTypes])

  return { systemTypes, loading, refetch: fetchSystemTypes }
}

/** Key lưu năm vận hành đang chọn (toàn bộ hệ thống lọc theo năm đó) */
export const OPERATING_YEAR_STORAGE_KEY = 'mo_operating_year'

/** Đọc năm vận hành từ localStorage (dùng chung với apiCache.fromSchedules). */
export function getStoredOperatingYear(fallbackToCurrent = true) {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {
    // ignore
  }
  if (fallbackToCurrent) return new Date().getFullYear()
  return null
}

/**
 * Hook for fetching operating years (năm vận hành) và danh sách năm theo từng công trình
 */
export const useOperatingYears = () => {
  const [years, setYears] = useState([])
  const [byBuilding, setByBuilding] = useState({})
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, years: [], byBuilding: {} })

  const fetchOperatingYears = useCallback(async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 5 * 60 * 1000 // 5 minutes cache (năm vận hành ít thay đổi)
      const cached = cacheRef.current
      const canUseCache =
        !force &&
        cached &&
        Array.isArray(cached.years) &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setYears(cached.years)
        setByBuilding(cached.byBuilding || {})
        if (silent) return
      }

      if (!silent) setLoading(true)
      const response = await api.get(API_ENDPOINTS.OPERATING_YEARS, {
        params: { per_building: '1', cache_ttl: 300 },
      })
      const data = getResponseData(response) || response?.data || {}
      const yearsData = Array.isArray(data.years) ? data.years : []
      const byBuildingData = data.by_building && typeof data.by_building === 'object' ? data.by_building : {}
      setYears(yearsData)
      setByBuilding(byBuildingData)
      cacheRef.current = { fetchedAt: nowMs, years: yearsData, byBuilding: byBuildingData }
    } catch (error) {
      console.error('Error fetching operating years:', error)
      setYears([])
      setByBuilding({})
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchOperatingYears({ silent: true })
  }, [fetchOperatingYears])

  return { years, byBuilding, loading, refetch: fetchOperatingYears }
}
