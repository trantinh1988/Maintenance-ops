/** Duplicate-check helpers for maintenance assignments (zone → building → system → đợt). */

export const mergeTasksForDuplicateCheck = (assignments = [], tasks = []) => {
  const tasksMap = new Map()
  assignments.forEach((t) => {
    if (t?.id) tasksMap.set(t.id, t)
  })
  tasks.forEach((t) => {
    if (t?.id) tasksMap.set(t.id, t)
  })
  return Array.from(tasksMap.values())
}

export const isActiveMaintenanceTask = (task) => {
  if (!task || task.work_type !== 'maintenance') return false
  if (task.status && task.status !== 'active' && task.status !== 'in_progress') return false
  return true
}

/**
 * Find existing maintenance tasks matching building + system_type + đợt + zone.
 * @param {object} opts
 * @param {Array} opts.tasks
 * @param {number|string} opts.buildingId
 * @param {number|string} opts.systemTypeId
 * @param {number|string} opts.dot
 * @param {number|string|null} opts.zoneToCheck
 * @param {number|string|null} [opts.excludeTaskId]
 * @param {(buildingId: any) => any} opts.getZoneForBuilding
 */
export const findDuplicateMaintenanceTasks = ({
  tasks,
  buildingId,
  systemTypeId,
  dot,
  zoneToCheck,
  excludeTaskId = null,
  getZoneForBuilding,
}) => {
  if (!buildingId || systemTypeId == null || dot == null || !zoneToCheck) return []

  return (tasks || []).filter((t) => {
    if (excludeTaskId != null && Number(t.id) === Number(excludeTaskId)) return false
    if (!isActiveMaintenanceTask(t)) return false

    const taskBuildingId = t.building || t.building_id
    if (taskBuildingId !== buildingId) return false

    const taskSystemTypeId = t.system_type || t.system_type_id
    if (taskSystemTypeId !== systemTypeId) return false

    if (t.so_thu_tu_dot !== dot) return false

    const taskZone = getZoneForBuilding(taskBuildingId)
    if (taskZone !== zoneToCheck) return false

    return true
  })
}
