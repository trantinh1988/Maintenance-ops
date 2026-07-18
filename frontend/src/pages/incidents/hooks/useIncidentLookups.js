import { useCallback, useEffect, useRef, useState } from 'react'
import api, { getResponseData } from '../../../utils/api'
import { filterTechnicianUsers } from '../../../utils/rolePermissions'

const BUILDINGS_TTL_MS = 10 * 60 * 1000
const USERS_TTL_MS = 5 * 60 * 1000

/**
 * Cached lookups for buildings, technicians, system types, and equipment.
 * Preserves the previous Incidents page caching / in-flight behavior.
 */
export function useIncidentLookups({ deferMs = 150 } = {}) {
  const [buildings, setBuildings] = useState([])
  const [users, setUsers] = useState([])
  const [buildingSystemTypes, setBuildingSystemTypes] = useState([])
  const [equipment, setEquipment] = useState([])

  const buildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const usersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingSystemTypesCacheRef = useRef({})
  const equipmentCacheRef = useRef({})
  const buildingsInflightRef = useRef(null)
  const usersInflightRef = useRef(null)
  const buildingSystemTypesInflightRef = useRef({})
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
      const promise = api
        .get('/buildings?building_type=building', { params: { cache_ttl: 300 } })
        .then((response) => {
          const list = getResponseData(response) || []
          const normalized = (Array.isArray(list) ? list : [])
            .slice()
            .sort((a, b) => (a.id || 0) - (b.id || 0))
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

  const fetchBuildingSystemTypes = useCallback(async (buildingId) => {
    if (!buildingId) {
      setBuildingSystemTypes([])
      return []
    }
    const cached = buildingSystemTypesCacheRef.current[buildingId]
    if (cached) {
      setBuildingSystemTypes(cached)
      return cached
    }
    if (buildingSystemTypesInflightRef.current[buildingId]) {
      return buildingSystemTypesInflightRef.current[buildingId]
    }

    try {
      const promise = api
        .get(`/buildings/${buildingId}/`, { params: { cache_ttl: 300 } })
        .then((response) => {
          const types = response.data?.system_types || []
          const normalized = types.map((st) => ({
            id: st.id,
            name: st.name || st.code || 'Unknown',
            code: st.code || '',
          }))
          buildingSystemTypesCacheRef.current[buildingId] = normalized
          setBuildingSystemTypes(normalized)
          return normalized
        })
      buildingSystemTypesInflightRef.current[buildingId] = promise
      return await promise
    } catch (error) {
      console.error('Error fetching building system types:', error)
      setBuildingSystemTypes([])
      return []
    } finally {
      delete buildingSystemTypesInflightRef.current[buildingId]
    }
  }, [])

  const clearFormLookups = useCallback(() => {
    setBuildingSystemTypes([])
    setEquipment([])
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchBuildings()
      fetchUsers()
    }, deferMs)
    return () => clearTimeout(timer)
  }, [deferMs, fetchBuildings, fetchUsers])

  return {
    buildings,
    users,
    buildingSystemTypes,
    equipment,
    setBuildingSystemTypes,
    setEquipment,
    fetchBuildings,
    fetchUsers,
    fetchEquipment,
    fetchBuildingSystemTypes,
    clearFormLookups,
  }
}
