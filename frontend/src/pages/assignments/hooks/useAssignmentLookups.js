import { useCallback, useEffect, useRef, useState } from 'react'
import api, { getResponseData } from '../../../utils/api'
import { filterAdminLeaderUsers, filterTechDepartmentUsers } from '../../../utils/rolePermissions'
import { flattenBuildingsFromTree, sortTreeByIdAsc } from '../buildingTreeUtils'

/**
 * Secondary lookup data for Assignments pages (buildings / users / system types).
 * Buildings flat list is derived from the tree — no separate `/buildings?building_type=building` call.
 */
export function useAssignmentLookups() {
  const [buildings, setBuildings] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])
  const [leaderUsers, setLeaderUsers] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [allBuildings, setAllBuildings] = useState([])

  const buildingsTreeCacheRef = useRef({ fetchedAt: 0, data: [] })
  const usersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const allBuildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const systemTypesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingsTreeInflightRef = useRef(null)
  const usersInflightRef = useRef(null)
  const allBuildingsInflightRef = useRef(null)
  const systemTypesInflightRef = useRef(null)

  const applyBuildingsFromTree = useCallback((tree) => {
    const flat = flattenBuildingsFromTree(tree)
    setBuildings(flat)
    return flat
  }, [])

  const fetchBuildingsTree = useCallback(async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = buildingsTreeCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setBuildingsTree(cached.data)
      applyBuildingsFromTree(cached.data)
      return cached.data
    }
    if (buildingsTreeInflightRef.current) return buildingsTreeInflightRef.current

    try {
      const promise = api.get('/buildings?tree=true', { params: { cache_ttl: 300 } }).then((response) => {
        const normalized = sortTreeByIdAsc(getResponseData(response) || [])
        buildingsTreeCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setBuildingsTree(normalized)
        applyBuildingsFromTree(normalized)
        return normalized
      })
      buildingsTreeInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
      setBuildings([])
      return []
    } finally {
      buildingsTreeInflightRef.current = null
    }
  }, [applyBuildingsFromTree])

  const fetchUsers = useCallback(async () => {
    const nowMs = Date.now()
    const ttlMs = 5 * 60 * 1000
    const cached = usersCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      const all = cached.data
      setUsers(filterTechDepartmentUsers(all))
      setLeaderUsers(filterAdminLeaderUsers(all))
      return all
    }
    if (usersInflightRef.current) return usersInflightRef.current

    try {
      const promise = api.get('/users', {
        params: { status: 'active', cache_ttl: 300 },
      }).then((response) => {
        const all = getResponseData(response) || []
        usersCacheRef.current = { fetchedAt: Date.now(), data: all }
        setUsers(filterTechDepartmentUsers(all))
        setLeaderUsers(filterAdminLeaderUsers(all))
        return all
      })
      usersInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
      setLeaderUsers([])
      return []
    } finally {
      usersInflightRef.current = null
    }
  }, [])

  const fetchAllBuildings = useCallback(async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = allBuildingsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setAllBuildings(cached.data)
      return cached.data
    }
    if (allBuildingsInflightRef.current) return allBuildingsInflightRef.current

    try {
      const promise = api.get('/buildings', { params: { cache_ttl: 300 } }).then((response) => {
        const data = getResponseData(response)
        const normalized = Array.isArray(data) ? data : []
        allBuildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setAllBuildings(normalized)
        return normalized
      })
      allBuildingsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching all buildings:', error)
      setAllBuildings([])
      return []
    } finally {
      allBuildingsInflightRef.current = null
    }
  }, [])

  const fetchSystemTypes = useCallback(async () => {
    const nowMs = Date.now()
    const ttlMs = 15 * 60 * 1000
    const cached = systemTypesCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setSystemTypes(cached.data)
      return cached.data
    }
    if (systemTypesInflightRef.current) return systemTypesInflightRef.current

    try {
      const promise = api.get('/system-types/', { params: { cache_ttl: 300 } }).then((response) => {
        const data = getResponseData(response)
        const list = Array.isArray(data) ? data : []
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

  // Defer secondary lookups so the main assignments list can start first
  useEffect(() => {
    const deferTimer = setTimeout(() => {
      fetchBuildingsTree()
      fetchAllBuildings()
      fetchUsers()
      fetchSystemTypes()
    }, 150)
    return () => clearTimeout(deferTimer)
  }, [fetchBuildingsTree, fetchAllBuildings, fetchUsers, fetchSystemTypes])

  return {
    buildings,
    buildingsTree,
    users,
    leaderUsers,
    systemTypes,
    allBuildings,
    setAllBuildings,
    fetchBuildingsTree,
    fetchAllBuildings,
    fetchUsers,
    fetchSystemTypes,
  }
}
