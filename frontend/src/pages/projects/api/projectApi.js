import api, { getResponseObject } from '../../../utils/api'

export const fetchWbsTree = async (
  projectId,
  { asOf, includeCritical = false, includeBaseline } = {},
) => {
  const params = {}
  if (asOf) params.as_of = asOf
  if (includeCritical) params.include_critical = '1'
  if (includeBaseline != null) {
    params.include_baseline = includeBaseline ? '1' : '0'
  }
  const res = await api.get(`/projects/${projectId}/wbs-tree/`, { params })
  return getResponseObject(res)
}

export const fetchProjectReportMeta = async (projectId) => {
  const res = await api.get(`/projects/${projectId}/report-meta/`)
  return getResponseObject(res)
}

export const recalculateProject = async (projectId) => {
  const res = await api.post(`/projects/${projectId}/recalculate/`)
  return getResponseObject(res)
}

export const previewScheduleChange = async (projectId, trigger, projectVersion) => {
  const body = { trigger }
  if (projectVersion != null) body.project_version = projectVersion
  const res = await api.post(`/projects/${projectId}/schedule/preview/`, body)
  return getResponseObject(res)
}

export const applyScheduleChange = async (projectId, trigger, projectVersion) => {
  const body = { trigger }
  if (projectVersion != null) body.project_version = projectVersion
  const res = await api.post(`/projects/${projectId}/schedule/apply/`, body)
  return getResponseObject(res)
}

export const updateProjectScheduleMode = async (projectId, scheduleMode) => {
  const res = await api.patch(`/projects/${projectId}/`, { schedule_mode: scheduleMode })
  return getResponseObject(res)
}

export const listProjectBaselines = async (projectId) => {
  const res = await api.get(`/projects/${projectId}/baselines/`)
  return getResponseObject(res)
}

export const createProjectBaseline = async (projectId, { name, description = '', setActive = true }) => {
  const res = await api.post(`/projects/${projectId}/baselines/`, {
    name,
    description,
    set_active: setActive,
  })
  return getResponseObject(res)
}

export const restoreProjectBaseline = async (
  projectId,
  baselineId,
  { restoreDates = true, restoreProgress = false, dryRun = false } = {},
) => {
  const res = await api.post(`/projects/${projectId}/baselines/${baselineId}/restore/`, {
    restore_dates: restoreDates,
    restore_progress: restoreProgress,
    dry_run: dryRun,
  })
  return getResponseObject(res)
}

export const recalculateCriticalPath = async (projectId) => {
  const res = await api.post(`/projects/${projectId}/critical-path/recalculate/`)
  return getResponseObject(res)
}

export const fetchProjectEarnedValue = async (projectId, { asOf } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  const res = await api.get(`/projects/${projectId}/earned-value/`, { params })
  return getResponseObject(res)
}

export const fetchProjectProgressSeries = async (projectId, { asOf, points } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  if (points != null) params.points = points
  const res = await api.get(`/projects/${projectId}/progress-series/`, { params })
  return getResponseObject(res)
}

export const fetchProjectPersonnelContribution = async (projectId, { asOf } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  const res = await api.get(`/projects/${projectId}/personnel-contribution/`, { params })
  return getResponseObject(res)
}

export const fetchTaskDailyStaffing = async (taskId, { from, to } = {}) => {
  const params = {}
  if (from) params.from = from
  if (to) params.to = to
  const res = await api.get(`/project-tasks/${taskId}/daily-staffing/`, { params })
  return getResponseObject(res)
}

export const fetchProjectTask = async (taskId) => {
  const res = await api.get(`/project-tasks/${taskId}/`)
  return getResponseObject(res)
}

/** Gắn / cập nhật khoản ngoài giờ theo ngày trên ProjectTask (Tab Phân công). */
export const patchProjectTaskOvertime = async (taskId, { overtime_dates, overtime_date_notes }) => {
  const res = await api.patch(`/project-tasks/${taskId}/`, {
    overtime_dates,
    overtime_date_notes,
  })
  return getResponseObject(res)
}

export const bulkUpdateTaskDailyStaffing = async (taskId, payload, config) => {
  const res = await api.put(`/project-tasks/${taskId}/daily-staffing/`, payload, config)
  return getResponseObject(res)
}

export const syncTaskPersonnelPool = async (taskId, userIds = []) => {
  const res = await api.put(`/project-tasks/${taskId}/personnel-pool/`, { user_ids: userIds })
  return getResponseObject(res)
}

export const fetchProjectStaffingPlan = async (
  projectId,
  { from, to, phaseId, itemId, taskId } = {},
) => {
  const params = {}
  if (from) params.from = from
  if (to) params.to = to
  if (phaseId != null) params.phase_id = phaseId
  if (itemId != null) params.item_id = itemId
  if (taskId != null) params.task_id = taskId
  const res = await api.get(`/projects/${projectId}/staffing-plan/`, { params })
  return getResponseObject(res)
}

/** Tab Tổng quan + dải tóm tắt (services/project_overview.py) */
export const fetchProjectOverview = async (projectId) => {
  const res = await api.get(`/projects/${projectId}/overview/`)
  return getResponseObject(res)
}

/** Tab Nhân sự (services/project_team.py) */
export const fetchProjectTeam = async (projectId) => {
  const res = await api.get(`/projects/${projectId}/team/`)
  return getResponseObject(res)
}

/** Nhật ký công trình: Công việc × ngày (services/project_daily_log.py). params: from, to, task, user */
export const fetchProjectDailyLog = async (projectId, params = {}) => {
  const res = await api.get(`/projects/${projectId}/daily-log/`, { params })
  return getResponseObject(res)
}

/** Ghi / sửa nhật ký một Công việc ngày `day` ({ body?, done? }) — người phụ trách / quyền Sửa dự án. */
export const saveProjectDailyLogEntry = async (projectId, taskId, day, payload) => {
  const res = await api.put(`/projects/${projectId}/daily-log/${taskId}/${day}/`, payload)
  return getResponseObject(res)
}
