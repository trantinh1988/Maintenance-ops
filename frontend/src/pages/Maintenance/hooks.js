import { useState, useEffect, useCallback, useRef } from 'react'
import { message } from 'antd'
import api, { getAllPaginatedData, getResponseData } from '../../utils/api'
import { useAuthStore } from '../../store/authStore'
import { API_ENDPOINTS, DEFAULT_CYCLES } from './constants'
import { flattenPlanItems } from './utils'

/** Chỉ gọi API bảo trì khi đã hydrate auth và có token hợp lệ. */
const isMaintenanceApiAllowed = () => {
  const { isAuthenticated, token, _hasHydrated } = useAuthStore.getState()
  return Boolean(_hasHydrated && isAuthenticated && token)
}

/** Subscribe auth state — refetch khi hydrate xong (tránh tab trống do race condition). */
const useMaintenanceAuthReady = () =>
  useAuthStore((s) => Boolean(s._hasHydrated && s.isAuthenticated && s.token))

/**
 * Hook for fetching schedules
 */
export const useSchedules = (filters) => {
  const authReady = useMaintenanceAuthReady()
  const [schedules, setSchedules] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ key: null, fetchedAt: 0, data: [] })
  const inflightRef = useRef(null)

  const fetchSchedules = useCallback(async (opts = {}) => {
    if (!isMaintenanceApiAllowed()) return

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

      const key = JSON.stringify({ v: 3, ...params })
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

      const inflight = inflightRef.current
      if (!force && inflight && inflight.key === key) {
        return inflight.promise
      }

      if (!silent) setLoading(true)

      const promise = (async () => {
        // LargeResultsPagination max_page_size=50 — lấy đủ mọi trang (trước đây page_size=100 → thiếu PCCC và hệ khác)
        const allSchedules = await getAllPaginatedData(API_ENDPOINTS.SCHEDULES, params, {
          pageSize: 50,
          maxPages: 200,
        })

        setSchedules(allSchedules)
        cacheRef.current = { key, fetchedAt: nowMs, data: allSchedules }
        return allSchedules
      })()

      inflightRef.current = { key, promise }
      try {
        return await promise
      } finally {
        if (inflightRef.current?.key === key) {
          inflightRef.current = null
        }
        if (!silent) setLoading(false)
      }
    } catch (error) {
      console.error('[useSchedules] Error:', error)
      message.error('Lỗi khi tải danh sách bảo trì')
      setSchedules([])
    } finally {
      setLoading(false)
    }
  }, [filters.building, filters.system_type, filters.operating_year])

  useEffect(() => {
    if (!authReady) return
    // silent để UI lên nhanh hơn nếu có cache
    fetchSchedules({ silent: true })
  }, [fetchSchedules, authReady])

  return { schedules, loading, refetch: fetchSchedules }
}

/**
 * Hook for fetching plan items
 */
export const usePlanItems = () => {
  const [planItems, setPlanItems] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [], operatingYear: null })
  const inflightRef = useRef(null)

  const fetchPlanItems = useCallback(async (opts = {}) => {
    if (!isMaintenanceApiAllowed()) return

    const { silent = false, force = false } = opts || {}
    try {
      // Lọc theo năm vận hành — không fallback năm hiện tại khi chưa chọn
      const operating_year = getStoredOperatingYear(false)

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

      const inflight = inflightRef.current
      if (!force && inflight && inflight.operatingYear === operating_year) {
        return inflight.promise
      }

      if (!silent) setLoading(true)

      const promise = (async () => {
        const response = await api.get(API_ENDPOINTS.PLANS_FROM_ASSIGNMENTS, {
          timeout: 30000,
          params: operating_year ? { operating_year, cache_ttl: 30 } : { cache_ttl: 30 },
        })
        const plans = getResponseData(response)
        const items = flattenPlanItems(plans)
        setPlanItems(items)
        cacheRef.current = { fetchedAt: nowMs, data: items, operatingYear: operating_year }
        return items
      })()

      inflightRef.current = { operatingYear: operating_year, promise }
      try {
        return await promise
      } finally {
        if (inflightRef.current?.operatingYear === operating_year) {
          inflightRef.current = null
        }
        if (!silent) setLoading(false)
      }
    } catch (error) {
      console.error('Error fetching plan items:', error)
      setPlanItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isMaintenanceApiAllowed()) return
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
  const inflightRef = useRef(null)

  const fetchCycles = useCallback(async (opts = {}) => {
    if (!isMaintenanceApiAllowed()) return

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

      const inflight = inflightRef.current
      if (!force && inflight) {
        return inflight.promise
      }

      if (!silent) setLoading(true)
      const promise = (async () => {
        const response = await api.get(API_ENDPOINTS.CYCLES, { timeout: 20000 })
        const data = getResponseData(response) || DEFAULT_CYCLES
        setCycles(data)
        cacheRef.current = { fetchedAt: nowMs, data }
        return data
      })()

      inflightRef.current = { promise }
      try {
        return await promise
      } finally {
        inflightRef.current = null
        if (!silent) setLoading(false)
      }
    } catch (error) {
      console.error('Error fetching cycles:', error)
      setCycles(DEFAULT_CYCLES)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isMaintenanceApiAllowed()) return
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
  const inflightRef = useRef(null)

  const fetchBuildingsTree = useCallback(async (opts = {}) => {
    if (!isMaintenanceApiAllowed()) return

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

      const inflight = inflightRef.current
      if (!force && inflight) {
        return inflight.promise
      }

      if (!silent) setLoading(true)
      const promise = (async () => {
        const response = await api.get(API_ENDPOINTS.BUILDINGS_TREE, {
          params: { cache_ttl: 120 },
          timeout: 30000,
        })
        const rawData = getResponseData(response) || []
        const data = sortTreeByIdAsc(rawData)
        setBuildingsTree(data)
        cacheRef.current = { fetchedAt: nowMs, data }
        return data
      })()

      inflightRef.current = { promise }
      try {
        return await promise
      } finally {
        inflightRef.current = null
        if (!silent) setLoading(false)
      }
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isMaintenanceApiAllowed()) return
    fetchBuildingsTree({ silent: true })
  }, [fetchBuildingsTree])

  return { buildingsTree, loading, refetch: fetchBuildingsTree }
}

// Duyệt cây đệ quy, thu thập tất cả node thành mảng phẳng (không kèm children).
const flattenTreeNodes = (nodes) => {
  const result = []
  const walk = (list) => {
    list.forEach(({ children, ...nodeData }) => {
      result.push(nodeData)
      if (children?.length) walk(children)
    })
  }
  walk(nodes)
  return result
}

/**
 * Hook for fetching all buildings (building_type === 'building').
 * Dùng tree endpoint một lần duy nhất thay vì sequential pagination với page_size lớn.
 */
export const useAllBuildings = () => {
  const [allBuildings, setAllBuildings] = useState([])
  const [loading, setLoading] = useState(false)
  const cacheRef = useRef({ fetchedAt: 0, data: [] })

  const fetchAllBuildings = useCallback(async (opts = {}) => {
    if (!isMaintenanceApiAllowed()) return

    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 10 * 60 * 1000 // 10 minutes cache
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

      // Một request duy nhất tới tree endpoint — backend trả về toàn bộ cây không phân trang.
      const response = await api.get(API_ENDPOINTS.BUILDINGS_TREE, {
        params: { cache_ttl: 120 },
        timeout: 30000,
      })
      const rawData = getResponseData(response) || []

      // Flatten cây → lọc lấy building_type === 'building' → sort theo id
      const buildings = flattenTreeNodes(rawData)
        .filter(b => b && b.building_type === 'building')
        .sort((a, b) => (a.id || 0) - (b.id || 0))

      setAllBuildings(buildings)
      cacheRef.current = { fetchedAt: nowMs, data: buildings }
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setAllBuildings([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isMaintenanceApiAllowed()) return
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
    if (!isMaintenanceApiAllowed()) return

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
        timeout: 20000,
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
    if (!isMaintenanceApiAllowed()) return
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
    if (!isMaintenanceApiAllowed()) return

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
        timeout: 30000,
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
    if (!isMaintenanceApiAllowed()) return
    fetchOperatingYears({ silent: true })
  }, [fetchOperatingYears])

  return { years, byBuilding, loading, refetch: fetchOperatingYears }
}
