import { useCallback, useRef, useState } from 'react'
import { getAllPaginatedData } from '../../../utils/api'

const TASKS_TTL_MS = 5 * 60 * 1000

/**
 * Cached full task set used only for maintenance duplicate checks.
 * Scoped by work_type so maintenance page does not download incident tasks.
 */
export function useDuplicateTasksCache({ workType }) {
  const [tasks, setTasks] = useState([])
  const cacheRef = useRef({ fetchedAt: 0, data: [], workType: null })
  const inflightRef = useRef(null)

  const applyTasks = useCallback((list) => {
    const normalized = (Array.isArray(list) ? list : []).filter((task) => !task.from_execution_plan)
    cacheRef.current = { fetchedAt: Date.now(), data: normalized, workType }
    setTasks(normalized)
    return normalized
  }, [workType])

  const fetchTasks = useCallback(async ({ force = false } = {}) => {
    if (!workType) {
      setTasks([])
      return []
    }

    const nowMs = Date.now()
    const cached = cacheRef.current
    if (
      !force &&
      cached.workType === workType &&
      cached.fetchedAt &&
      nowMs - cached.fetchedAt < TASKS_TTL_MS
    ) {
      setTasks(cached.data || [])
      return cached.data || []
    }
    if (inflightRef.current) return inflightRef.current

    try {
      const promise = getAllPaginatedData('/personnel/tasks/', {
        exclude_from_execution_plan: 1,
        work_type: workType,
      }, {
        pageSize: 50,
        maxPages: 200,
        maxRetries: 2,
        skipConcurrencyQueue: true,
      }).then((data) => applyTasks(data))
      inflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching tasks:', error)
      setTasks([])
      return []
    } finally {
      inflightRef.current = null
    }
  }, [workType, applyTasks])

  const upsertTasks = useCallback((items) => {
    const incoming = (Array.isArray(items) ? items : [items]).filter(Boolean)
    if (!incoming.length) return
    setTasks((prev) => {
      const map = new Map((prev || []).map((t) => [t.id, t]))
      incoming.forEach((t) => {
        if (t?.id && !t.from_execution_plan) map.set(t.id, t)
      })
      const next = Array.from(map.values())
      cacheRef.current = { fetchedAt: Date.now(), data: next, workType }
      return next
    })
  }, [workType])

  const removeTask = useCallback((id) => {
    if (id == null) return
    setTasks((prev) => {
      const next = (prev || []).filter((t) => Number(t.id) !== Number(id))
      cacheRef.current = { ...cacheRef.current, fetchedAt: Date.now(), data: next, workType }
      return next
    })
  }, [workType])

  const invalidateTasks = useCallback(() => {
    cacheRef.current = { fetchedAt: 0, data: [], workType: null }
  }, [])

  return {
    tasks,
    fetchTasks,
    upsertTasks,
    removeTask,
    invalidateTasks,
  }
}
