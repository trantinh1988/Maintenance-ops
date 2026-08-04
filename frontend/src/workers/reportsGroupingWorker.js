/**
 * Web Worker cho Reports Grouping Logic
 * 
 * Chạy heavy grouping/sorting logic off main thread
 * 
 * Message format:
 * {
 *   action: 'group',
 *   rows: [...],
 *   options: { employeeOverrides: {...}, activeOperatingYear: ... }
 * }
 */

/**
 * Normalize text cho grouping key
 */
function normalizeKeyText(v) {
  try {
    return String(v || '')
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  } catch (_) {
    return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase()
  }
}

/**
 * Group rows theo Ngày + Công trình + Loại thực hiện
 */
function groupRows(rows, options = {}) {
  const { employeeOverrides = {}, activeOperatingYear = null } = options
  const groupedMap = new Map()
  const statusRank = {
    cancelled: 0,
    pending: 1,
    received: 1,
    active: 2,
    in_progress: 2,
    returned: 3,
    completed: 4,
    done: 4,
    paused: 10,
  }

  // Group phase
  rows.forEach((r) => {
    const datePart = r.execution_date || ''
    const buildingNameRaw = r.building_name || ''
    const buildingName = String(buildingNameRaw).trim()
    const workType = r.work_type || ''

    const buildingKey = r.building_id != null && r.building_id !== ''
      ? `id:${String(r.building_id)}`
      : `name:${normalizeKeyText(buildingName)}`
    const groupKey = `${datePart}|${buildingKey}|${workType}`

    const taskRef = {
      id: r.id,
      source: r.source,
      source_id: r.source_id || null,
      task_id: r.task_id || null,
      execution_date: r.execution_date,
      building_name: r.building_name,
      work_type: r.work_type,
      status: r.status,
      is_overtime: Boolean(r.is_overtime),
      overtime_reason: r.overtime_reason || null,
      overtime_note: r.overtime_note || null,
      system_type_name: r.system_type_name || null,
      system_type_names: Array.isArray(r.system_type_names) ? r.system_type_names : [],
      user_ids: Array.isArray(r.user_ids) ? r.user_ids : [],
      user_names: Array.isArray(r.user_names) ? r.user_names : [],
    }

    if (!groupedMap.has(groupKey)) {
      groupedMap.set(groupKey, {
        id: groupKey,
        execution_date: datePart,
        incident_execution_datetime: r.incident_execution_datetime,
        incident_end_datetime: r.incident_end_datetime,
        end_date: r.end_date,
        building_name: buildingName,
        system_type_names: [],
        so_thu_tu_dot: r.so_thu_tu_dot,
        so_thu_tu_dot_list: r.so_thu_tu_dot != null ? [r.so_thu_tu_dot] : [],
        user_names: [],
        user_ids: [],
        status: r.status,
        work_type: workType,
        building_id: r.building_id,
        system_type_id: r.system_type_id,
        leader_name: r.leader_name,
        leader_id: r.leader_id,
        is_overtime: Boolean(r.is_overtime),
        overtime_reason: r.overtime_reason || null,
        overtime_note: r.overtime_note || null,
        task_refs: [taskRef],
      })
    } else {
      const existing = groupedMap.get(groupKey)
      existing.task_refs.push(taskRef)

      if (r.is_overtime) {
        existing.is_overtime = true
        if (r.overtime_reason && !existing.overtime_reason) {
          existing.overtime_reason = r.overtime_reason
        }
      }
      if (r.overtime_note && !existing.overtime_note) {
        existing.overtime_note = r.overtime_note
      }

      if (r.so_thu_tu_dot != null) {
        if (!Array.isArray(existing.so_thu_tu_dot_list)) existing.so_thu_tu_dot_list = []
        if (!existing.so_thu_tu_dot_list.includes(r.so_thu_tu_dot)) {
          existing.so_thu_tu_dot_list.push(r.so_thu_tu_dot)
        }
        existing.so_thu_tu_dot = existing.so_thu_tu_dot_list.length === 1 ? existing.so_thu_tu_dot_list[0] : null
      }

      const cur = existing.status
      const next = r.status
      if (next === 'paused' || cur === 'paused') {
        existing.status = 'paused'
      } else if ((statusRank[next] ?? 0) > (statusRank[cur] ?? 0)) {
        existing.status = next
      }
    }
  })

  // Post-process: union employees & systems
  let data = Array.from(groupedMap.values()).map((g) => {
    const sysSet = new Set()
    const userSet = new Map()

    ;(Array.isArray(g.task_refs) ? g.task_refs : []).forEach((tr) => {
      const systems = Array.isArray(tr.system_type_names) && tr.system_type_names.length
        ? tr.system_type_names
        : (tr.system_type_name ? [tr.system_type_name] : [])
      systems.forEach((s) => {
        const v = String(s || '').trim()
        if (v) sysSet.add(v)
      })

      ;(Array.isArray(tr.user_names) ? tr.user_names : []).forEach((u) => {
        const uid = u?.user_id || u?.user
        const rawName = u?.user_name
        const uname = typeof rawName === 'string'
          ? rawName
          : (rawName && typeof rawName === 'object' && typeof rawName.user_name === 'string'
            ? rawName.user_name
            : null)
        if (uid == null) return
        if (!userSet.has(uid)) userSet.set(uid, uname)
      })
    })

    const user_names = Array.from(userSet.entries()).map(([uid, uname]) => ({
      user_id: uid,
      user_name: typeof uname === 'string' ? uname : null,
    }))
    return {
      ...g,
      so_thu_tu_dot_list: Array.isArray(g.so_thu_tu_dot_list)
        ? [...new Set(g.so_thu_tu_dot_list)].sort((a, b) => (a ?? 0) - (b ?? 0))
        : [],
      system_type_names: Array.from(sysSet.values()).sort((a, b) => String(a).localeCompare(String(b), 'vi', { sensitivity: 'base' })),
      user_names,
      user_ids: user_names.map((u) => u.user_id),
      user_name: user_names.length > 0 ? user_names.map((u) => u.user_name).filter(Boolean).join(', ') : null,
    }
  })

  // Apply employee overrides
  if (Object.keys(employeeOverrides).length > 0) {
    data = data.map((it) => {
      const ov = employeeOverrides[it.id]
      if (!ov) return it
      const user_names = Array.isArray(ov.user_names) ? ov.user_names : []
      const user_ids = Array.isArray(ov.user_ids) ? ov.user_ids : user_names.map((u) => u.user_id)
      return {
        ...it,
        user_names,
        user_ids,
        user_name: user_names.length > 0 ? user_names.map((u) => u.user_name).filter(Boolean).join(', ') : null,
      }
    })
  }

  return data
}

// Listen for messages from main thread
self.onmessage = function (event) {
  const { action, rows = [], options = {} } = event.data

  if (action === 'group') {
    try {
      const result = groupRows(rows, options)
      self.postMessage({
        action: 'group_result',
        data: result,
        error: null,
      })
    } catch (error) {
      self.postMessage({
        action: 'group_result',
        data: null,
        error: error.message,
      })
    }
  }
}
