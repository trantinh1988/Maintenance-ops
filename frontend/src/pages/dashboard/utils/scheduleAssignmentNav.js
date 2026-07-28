/**
 * Deep-link từ card Lịch công tác Dashboard → trang Chi tiết phân công
 * (cùng pattern bot FAB / navigateToEntity).
 */

const WORK_TYPE_NAV = {
  maintenance: {
    label: 'Mở Chi tiết phân công',
    build: ({ taskId, search }) => {
      const params = new URLSearchParams()
      if (taskId != null) params.set('id', String(taskId))
      if (search) params.set('search', search)
      const qs = params.toString()
      return qs ? `/assignments/add?${qs}` : '/assignments/add'
    },
  },
  incident: {
    label: 'Mở chi tiết sự cố',
    build: ({ taskId, sourceId, search }) => {
      const params = new URLSearchParams()
      const id = sourceId ?? taskId
      if (id != null) params.set('id', String(id))
      if (search) params.set('search', search)
      const qs = params.toString()
      return qs ? `/incidents?${qs}` : '/incidents'
    },
  },
  construction: {
    label: 'Mở Chi tiết phân công',
    build: ({ sourceId, search }) => {
      const params = new URLSearchParams()
      if (sourceId != null) params.set('id', String(sourceId))
      if (search) params.set('search', search)
      const qs = params.toString()
      return qs ? `/assignments/construction?${qs}` : '/assignments/construction'
    },
  },
  repair: {
    label: 'Mở Chi tiết sửa chữa',
    build: ({ sourceId, search }) => {
      const params = new URLSearchParams()
      if (sourceId != null) params.set('id', String(sourceId))
      if (search) params.set('search', search)
      const qs = params.toString()
      return qs ? `/repairs?${qs}` : '/repairs'
    },
  },
  project: {
    label: 'Mở Chi tiết dự án',
    build: ({ projectId, search }) => {
      const params = new URLSearchParams()
      if (projectId != null) params.set('id', String(projectId))
      if (search) params.set('search', search)
      const qs = params.toString()
      return qs ? `/projects?${qs}` : '/projects'
    },
  },
}

function pickPrimaryRef(record) {
  const refs = Array.isArray(record?.task_refs) ? record.task_refs : []
  if (!refs.length) return null
  const byType = refs.find((r) => r && r.work_type === record?.work_type)
  return byType || refs[0]
}

function toPositiveInt(v) {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Deep-link từ modal Chi tiết sự cố (Dashboard) → trang Sự cố:
 * lọc đúng 1 phiếu + mở modal chi tiết.
 *
 * @param {object} incident — payload `/incidents/:id/` hoặc item list dashboard
 * @returns {{ path: string, label: string } | null}
 */
export function getIncidentScheduleTaskNav(incident) {
  const incidentId = toPositiveInt(incident?.id)
  if (incidentId == null) return null

  const params = new URLSearchParams()
  params.set('id', String(incidentId))

  const search = String(incident.title || incident.incident_title || '').trim()
  if (search) params.set('search', search)

  return {
    path: `/incidents?${params.toString()}`,
    label: 'Mở Task sự cố',
  }
}

/**
 * Deep-link từ modal Chi tiết sửa chữa (Dashboard) → trang Sửa chữa:
 * lọc đúng 1 phiếu + mở drawer chi tiết.
 *
 * @param {object} repair — payload `/repairs/:id/` hoặc item list dashboard
 * @returns {{ path: string, label: string } | null}
 */
export function getRepairDetailNav(repair) {
  const repairId = toPositiveInt(repair?.id)
  if (repairId == null) return null

  const params = new URLSearchParams()
  params.set('id', String(repairId))

  const fullDesc = String(repair.description || '').trim()
  let search = ''
  if (fullDesc) {
    const parts = fullDesc.split('\n\n')
    search = (parts[0] || fullDesc.split('\n')[0] || fullDesc).trim()
  }
  if (!search) {
    search = [
      repair?.equipment_name || repair?.equipment?.name || '',
      repair?.model || repair?.serial_number || '',
    ]
      .filter(Boolean)
      .join(' - ')
      .trim()
  }
  if (search) params.set('search', search)

  return {
    path: `/repairs?${params.toString()}`,
    label: 'Mở chi tiết sửa chữa',
  }
}

/**
 * @param {object} record — item từ Dashboard schedule-today
 * @returns {{ path: string, label: string } | null}
 */
export function getScheduleAssignmentNav(record) {
  if (!record?.work_type) return null
  const nav = WORK_TYPE_NAV[record.work_type]
  if (!nav) return null

  const ref = pickPrimaryRef(record)
  const search = String(record.building_name || '').trim() || undefined
  const taskId = toPositiveInt(ref?.task_id)
  const sourceId = toPositiveInt(ref?.source_id)
  const projectId = toPositiveInt(ref?.project_id ?? record.project_id)

  let path = null
  if (record.work_type === 'maintenance') {
    if (taskId == null) return null
    path = nav.build({ taskId, search })
  } else if (record.work_type === 'incident') {
    const incidentId = toPositiveInt(ref?.incident_id ?? ref?.task_id ?? taskId)
    if (incidentId == null) return null
    path = nav.build({ taskId: incidentId, sourceId: incidentId, search })
  } else if (record.work_type === 'construction' || record.work_type === 'repair') {
    if (sourceId == null) return null
    path = nav.build({ sourceId, search })
  } else if (record.work_type === 'project') {
    if (projectId == null) return null
    path = nav.build({ projectId, search })
  }

  if (!path) return null
  return { path, label: nav.label }
}
