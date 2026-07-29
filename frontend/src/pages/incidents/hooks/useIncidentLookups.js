import { useCallback, useEffect, useRef, useState } from 'react'
import api, { getAllPaginatedData, getResponseData } from '../../../utils/api'
import { filterTechnicianUsers } from '../../../utils/rolePermissions'

const BUILDINGS_TTL_MS = 10 * 60 * 1000
const USERS_TTL_MS = 5 * 60 * 1000
const SYSTEM_TYPES_TTL_MS = 15 * 60 * 1000

/**
 * Cached lookups for buildings, technicians, system types, and equipment.
 * Preserves the previous Incidents page caching / in-flight behavior.
 */
export function useIncidentLookups({ deferMs = 150 } = {}) {
  const [buildings, setBuildings] = useState([])
  const [users, setUsers] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [equipment, setEquipment] = useState([])

  const buildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const usersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const systemTypesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const equipmentCacheRef = useRef({})
  const buildingsInflightRef = useRef(null)
  const usersInflightRef = useRef(null)
  const systemTypesInflightRef = useRef(null)
  const equipmentInflightRef = useRef({})

  const fetchBuildings = useCallback(async () => {
    const nowMs = Date.now()
    const cached = buildingsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < BUILDINGS_TTL_MS) {
      setBuildings(cached.data)
      return cached.data
    }
    if (buildingsInflightRef.current) return buildingsInflightRef.current

    try {
      // API buildings luôn phân trang (max 50/trang) — phải lấy đủ trang cho Select form
      const promise = getAllPaginatedData(
        '/buildings',
        { building_type: 'building', cache_ttl: 300 },
        { pageSize: 50, maxPages: 100 },
      ).then((list) => {
        const normalized = (Array.isArray(list) ? list : [])
          .slice()
          .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'))
        buildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setBuildings(normalized)
        return normalized
      })
      buildingsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
      return []
    } finally {
      buildingsInflightRef.current = null
    }
  }, [])

  const fetchUsers = useCallback(async () => {
    const nowMs = Date.now()
    const cached = usersCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < USERS_TTL_MS) {
      setUsers(cached.data)
      return cached.data
    }
    if (usersInflightRef.current) return usersInflightRef.current

    try {
      const promise = api
        .get('/users', { params: { role: 'technician', status: 'active', cache_ttl: 300 } })
        .then((response) => {
          const normalized = filterTechnicianUsers(getResponseData(response) || [])
          usersCacheRef.current = { fetchedAt: Date.now(), data: normalized }
          setUsers(normalized)
          return normalized
        })
      usersInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
      return []
    } finally {
      usersInflightRef.current = null
    }
  }, [])

  const fetchEquipment = useCallback(async (buildingId, systemTypeId) => {
    if (!buildingId || !systemTypeId) {
      setEquipment([])
      return []
    }
    const cacheKey = `${buildingId}-${systemTypeId}`
    const cached = equipmentCacheRef.current[cacheKey]
    if (cached) {
      setEquipment(cached)
      return cached
    }
    if (equipmentInflightRef.current[cacheKey]) return equipmentInflightRef.current[cacheKey]

    try {
      const promise = api
        .get('/equipment/', {
          params: { building: buildingId, system_type: systemTypeId, cache_ttl: 300 },
        })
        .then((response) => {
          const normalized = getResponseData(response) || []
          equipmentCacheRef.current[cacheKey] = normalized
          setEquipment(normalized)
          return normalized
        })
      equipmentInflightRef.current[cacheKey] = promise
      return await promise
    } catch (error) {
      console.error('Error fetching equipment:', error)
      setEquipment([])
      return []
    } finally {
      delete equipmentInflightRef.current[cacheKey]
    }
  }, [])

  const fetchSystemTypes = useCallback(async () => {
    const nowMs = Date.now()
    const cached = systemTypesCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < SYSTEM_TYPES_TTL_MS) {
      setSystemTypes(cached.data)
      return cached.data
    }
    if (systemTypesInflightRef.current) return systemTypesInflightRef.current

    try {
      const promise = api
        .get('/system-types/', { params: { cache_ttl: 300 } })
        .then((response) => {
          const data = getResponseData(response)
          const list = (Array.isArray(data) ? data : []).map((st) => ({
            id: st.id,
            name: st.name || st.code || 'Unknown',
            code: st.code || '',
          }))
          systemTypesCacheRef.current = { fetchedAt: Date.now(), data: list }
          setSystemTypes(list)
          return list
        })
      systemTypesInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
      return []
    } finally {
      systemTypesInflightRef.current = null
    }
  }, [])

  const clearFormLookups = useCallback(() => {
    setEquipment([])
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchBuildings()
      fetchUsers()
      fetchSystemTypes()
    }, deferMs)
    return () => clearTimeout(timer)
  }, [deferMs, fetchBuildings, fetchUsers, fetchSystemTypes])

  return {
    buildings,
    users,
    systemTypes,
    equipment,
    setEquipment,
    fetchBuildings,
    fetchUsers,
    fetchEquipment,
    fetchSystemTypes,
    clearFormLookups,
  }
}
