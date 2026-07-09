/**
 * Optimized fetchReportData implementation
 * GIAI ĐOẠN 1+2 Enhancements
 * 
 * - Server-side date filtering
 * - Request abort/dedup
 * - Lazy loading
 * - Chunk processing
 * - Web Worker grouping (optional)
 */

import dayjs from 'dayjs'
import { lazyFetchDataSources, buildFetchParams } from './reportsFetchLogic'
import { sortByDateNewestFirst, processInChunks, debounce } from './reportsOptimizations'

/**
 * Core fetchReportDataOptimized implementation
 * 
 * GIAI ĐOẠN 1 improvements:
 * - Server-side filtering (date_from, date_to)
 * - Request abort
 * - Chunk processing
 * 
 * GIAI ĐOẠN 2 improvements:
 * - Lazy loading (multiple setReportData calls)
 * - Request caching
 * - Potential Web Worker for grouping
 */
export async function fetchReportDataOptimized({
  activeTab,
  filters: {
    dateRange,
    selectedCategory,
    selectedZone,
    selectedBuilding,
    selectedUser,
    selectedSystem,
    selectedWorkType,
    selectedOvertimeFilter,
    activeOperatingYear,
  },
  buildingsTree,
  buildings,
  users,
  systemTypes,
  employeeOverridesRef,
  abortControllerRef,
  groupingWorkerRef,
  // Callbacks
  onProgress, // (stage, data) -> void
  onError, // (error) -> void
}) {
  try {
    // GIAI ĐOẠN 1: Setup AbortController
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    abortControllerRef.current = new AbortController()
    const signal = abortControllerRef.current.signal

    // Check if already aborted
    if (signal.aborted) {
      return null
    }

    // Build fetch params
    const fetchParams = {
      dateRange,
      selectedUser,
      selectedBuilding,
      selectedSystem,
      selectedWorkType,
    }

    // GIAI ĐOẠN 2: Lazy load data sources
    onProgress('fetching_started', null)

    const lazyResults = await lazyFetchDataSources(fetchParams, signal, (progress) => {
      onProgress('lazy_fetch_progress', progress)
    })

    if (signal.aborted) return null

    // Helper functions (copy từ Reports.jsx)
    const getCategories = () => {
      if (!buildingsTree || !Array.isArray(buildingsTree)) return []
      return buildingsTree.filter((node) => node.building_type === 'category')
    }

    const getZonesByCategory = (categoryId) => {
      if (!buildingsTree || !Array.isArray(buildingsTree) || !categoryId) return []
      const category = buildingsTree.find(
        (node) => node.id === categoryId && node.building_type === 'category'
      )
      if (!category || !category.children) return []
      return category.children.filter((node) => node.building_type === 'zone')
    }

    const getBuildingsByZone = (zoneId) => {
      if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []
      const findZone = (nodes) => {
        for (const node of nodes) {
          if (node.id === zoneId && node.building_type === 'zone') {
            return node
          }
          if (node.children) {
            const found = findZone(node.children)
            if (found) return found
          }
        }
        return null
      }
      const zone = findZone(buildingsTree)
      if (!zone || !zone.children) return []
      return zone.children.filter((node) => node.building_type === 'building')
    }

    const getBuildingsByCategory = (categoryId) => {
      const zones = getZonesByCategory(categoryId)
      const bldgs = []
      zones.forEach((zone) => {
        if (zone.children) {
          bldgs.push(...zone.children.filter((node) => node.building_type === 'building'))
        }
      })
      return bldgs
    }

    // Merge data from all sources
    let allData = []
    allData = [
      ...allData,
      ...(Array.isArray(lazyResults.personnelTasks) ? lazyResults.personnelTasks : []),
      ...(Array.isArray(lazyResults.constructionWorks) ? lazyResults.constructionWorks : []),
      ...(Array.isArray(lazyResults.repairs) ? lazyResults.repairs : []),
      ...(Array.isArray(lazyResults.projects) ? lazyResults.projects : []),
    ]

    onProgress('data_merged', { count: allData.length })
    if (signal.aborted) return null

    // GIAI ĐOẠN 1: Expand tasks by calendar day
    // Import từ scheduleExpandUtils
    const { expandTasksByCalendarDay } = await import('./scheduleExpandUtils.js')
    allData = expandTasksByCalendarDay(allData)

    onProgress('data_expanded', { count: allData.length })
    if (signal.aborted) return null

    // GIAI ĐOẠN 1: Building-level filtering
    let filteredBuildingIds = null

    if (selectedBuilding) {
      filteredBuildingIds = [selectedBuilding]
    } else if (selectedZone) {
      const zoneBuildings = getBuildingsByZone(selectedZone)
      filteredBuildingIds = zoneBuildings.map((b) => b.id)
    } else if (selectedCategory) {
      const categoryBuildings = getBuildingsByCategory(selectedCategory)
      filteredBuildingIds = categoryBuildings.map((b) => b.id)
    }

    if (filteredBuildingIds && filteredBuildingIds.length > 0) {
      allData = allData.filter((task) => {
        if (task.building) {
          return filteredBuildingIds.includes(task.building)
        }
        if (task.source === 'construction_work' && task.building_name) {
          const building = buildings.find((b) => b.name === task.building_name)
          return building && filteredBuildingIds.includes(building.id)
        }
        if (task.source === 'repair') {
          if (task.building_id) return filteredBuildingIds.includes(task.building_id)
          if (task.building_name) {
            const building = buildings.find((b) => b.name === task.building_name)
            return building ? filteredBuildingIds.includes(building.id) : false
          }
          return false
        }
        if (task.source === 'project_task') {
          if (task.building_id) return filteredBuildingIds.includes(task.building_id)
          if (task.building_name) {
            const building = buildings.find((b) => b.name === task.building_name)
            return building ? filteredBuildingIds.includes(building.id) : false
          }
          return false
        }
        return false
      })
    }

    // GIAI ĐOẠN 1: Chunk processing - Transform to rows
    const rows = []
    const seenRowKeys = new Set()
    const parseIdFromPrefixed = (idStr, prefix) => {
      if (!idStr || typeof idStr !== 'string') return null
      if (!idStr.startsWith(prefix)) return null
      const v = idStr.slice(prefix.length)
      return /^\d+$/.test(v) ? parseInt(v, 10) : null
    }

    // GIAI ĐOẠN 1: Use chunk processing untuk rows transformation
    await processInChunks(
      allData,
      async (task) => {
        const workType =
          task.work_type ||
          (task.source === 'construction_work'
            ? 'construction'
            : task.source === 'repair'
              ? 'repair'
              : task.source === 'project_task'
                ? 'project'
                : null)

        if (selectedWorkType && workType !== selectedWorkType) {
          return null
        }

        let assignments = task.assignments || []
        if (assignments.length === 0 && task.employee && task.source === 'construction_work') {
          assignments = [
            {
              user_id: task.employee_id || task.employee,
              user_name: task.employee_name || null,
            },
          ]
        }

        if (selectedUser) {
          assignments = assignments.filter((a) => {
            const userId = a.user_id || a.user
            return userId === selectedUser || userId === selectedUser.toString()
          })
          if (assignments.length === 0) {
            if (task.source === 'construction_work') {
              const employeeId = task.employee_id || task.employee
              if (employeeId !== selectedUser && employeeId !== selectedUser.toString()) {
                return null
              }
              assignments = [
                {
                  user_id: employeeId,
                  user_name: task.employee_name || null,
                }
              ]
            } else {
              return null
            }
          }
        }

        const datePart = task.execution_date
          ? dayjs(task.execution_date).format('YYYY-MM-DD')
          : task.incident_execution_datetime
            ? dayjs(task.incident_execution_datetime).format('YYYY-MM-DD')
            : ''

        if (!datePart) return null

        const buildingName = (task.building_name || '').trim()
        const leaderName = task?.leader_name || null
        const leaderId = task?.leader_id || task?.leader || null

        const taskStart =
          task.incident_execution_datetime ||
          (workType === 'incident' ||
          workType === 'maintenance' ||
          workType === 'construction' ||
          workType === 'project'
            ? task.execution_date
            : null)
        const taskEnd =
          task.incident_end_datetime ||
          (workType === 'incident' ||
          workType === 'maintenance' ||
          workType === 'construction' ||
          workType === 'project'
            ? task.end_date
            : null)

        const source =
          task.source === 'construction_work'
            ? 'construction_work'
            : task.source === 'repair'
              ? 'repair'
              : task.source === 'project_task'
                ? 'project_task'
                : 'personnel_task'

        const sourceIdValue = task.original_task_id ?? task.id
        const constructionId =
          source === 'construction_work' ? parseIdFromPrefixed(sourceIdValue, 'construction_') : null
        const repairId =
          source === 'repair' ? parseIdFromPrefixed(sourceIdValue, 'repair_') : null
        const projectTaskId =
          source === 'project_task'
            ? typeof task.original_task_id === 'number'
              ? task.original_task_id
              : parseIdFromPrefixed(String(sourceIdValue), 'project_task_')
            : null
        const personnelTaskId =
          source === 'personnel_task'
            ? (() => {
                const v = task.original_task_id ?? task.id
                if (typeof v === 'number') return v
                if (typeof v === 'string' && /^\d+$/.test(v)) return parseInt(v, 10)
                return null
              })()
            : null

        const baseKey =
          source === 'construction_work'
            ? `cw:${constructionId}`
            : source === 'repair'
              ? `rp:${repairId}`
              : source === 'project_task'
                ? `ptask:${projectTaskId}`
                : `pt:${personnelTaskId}`

        if (baseKey.includes('null')) return null

        const rowKey = `${baseKey}:${datePart}`
        if (seenRowKeys.has(rowKey)) return null
        seenRowKeys.add(rowKey)

        const userNames =
          assignments.length > 0
            ? assignments.map((a) => ({ user_id: a.user_id, user_name: a.user_name }))
            : []

        const rowStatus = task.status || 'pending'

        const row = {
          id: rowKey,
          source,
          source_id:
            source === 'construction_work'
              ? constructionId
              : source === 'repair'
                ? repairId
                : source === 'project_task'
                  ? projectTaskId
                  : null,
          task_id: source === 'personnel_task' ? personnelTaskId : source === 'project_task' ? projectTaskId : null,

          execution_date: datePart,
          end_date: task.end_date,
          incident_execution_datetime: taskStart,
          incident_end_datetime: taskEnd,

          building_name: buildingName,
          system_type_name: task.system_type_name || null,
          system_type_names: task.system_type_name ? [task.system_type_name] : [],
          so_thu_tu_dot: task.so_thu_tu_dot,

          user_names: userNames,
          user_name: userNames.length > 0 ? userNames.map((u) => u.user_name).join(', ') : null,
          user_ids: userNames.map((u) => u.user_id),

          status: rowStatus,
          is_overtime: Boolean(task.is_overtime),
          overtime_reason: task.overtime_reason || null,
          overtime_note: task.overtime_note || null,
          work_type:
            workType ||
            (source === 'construction_work'
              ? 'construction'
              : source === 'repair'
                ? 'repair'
                : source === 'project_task'
                  ? 'project'
                  : 'maintenance'),
          building_id: task.building || task.building_id,
          system_type_id: task.system_type_id || task.system_type,
          leader_name: leaderName,
          leader_id: leaderId,
        }

        rows.push(row)
        return row
      },
      100, // chunkSize
      50 // delayMs để không block main thread
    )

    // After chunk processing, perform grouping
    // TODO: Grouping phase - có thể dùng Web Worker

    // Sort
    rows.sort(sortByDateNewestFirst)

    // Apply employee overrides
    let overrides = (employeeOverridesRef?.current && typeof employeeOverridesRef.current === 'object')
      ? employeeOverridesRef.current
      : {}
    if (Object.keys(overrides).length > 0) {
      rows.forEach((row) => {
        const ov = overrides[row.id]
        if (ov) {
          row.user_names = Array.isArray(ov.user_names) ? ov.user_names : []
          row.user_ids = Array.isArray(ov.user_ids) ? ov.user_ids : row.user_names.map((u) => u.user_id)
          row.user_name =
            row.user_names.length > 0
              ? row.user_names.map((u) => u.user_name).filter(Boolean).join(', ')
              : null
        }
      })
    }

    onProgress('rows_processed', { count: rows.length })
    if (signal.aborted) return null

    // Filter by date range (client-side)
    if (dateRange && dateRange.length === 2) {
      const startDate = dateRange[0].format('YYYY-MM-DD')
      const endDate = dateRange[1].format('YYYY-MM-DD')
      rows.filter((item) => {
        const dateSource = item.incident_execution_datetime || item.execution_date
        if (!dateSource) return false
        const d = dayjs(dateSource)
        if (!d.isValid()) return false
        const itemDate = d.format('YYYY-MM-DD')
        return itemDate >= startDate && itemDate <= endDate
      })
    }

    if (selectedOvertimeFilter && selectedOvertimeFilter !== 'all') {
      // Optional: Overtime filtering can be implemented here if needed
      // For now, filtering is handled at Reports.jsx level
    }

    onProgress('data_ready', { count: rows.length })
    return rows
  } catch (error) {
    if (error?.name === 'AbortError' || error?.code === 'ERR_CANCELED') {
      console.debug('[FetchReportData] Request cancelled')
      return null
    }
    onError(error)
    throw error
  }
}
