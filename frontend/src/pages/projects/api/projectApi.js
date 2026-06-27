import api, { getResponseObject } from '../../../utils/api'

export const fetchWbsTree = async (projectId, { asOf, includeBaseline, includeCritical } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  if (includeBaseline != null) params.include_baseline = includeBaseline ? 'true' : 'false'
  if (includeCritical != null) params.include_critical = includeCritical ? 'true' : 'false'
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

export const fetchProjectDependencies = async (projectId) => {
  const res = await api.get(`/projects/${projectId}/dependencies/`)
  return getResponseObject(res)
}

export const createScheduleDependency = async (payload) => {
  const res = await api.post('/project-schedule-dependencies/', payload)
  return getResponseObject(res)
}

export const deleteScheduleDependency = async (dependencyId) => {
  await api.delete(`/project-schedule-dependencies/${dependencyId}/`)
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

export const fetchProjectBaselines = async (projectId) => {
  const res = await api.get(`/projects/${projectId}/baselines/`)
  return getResponseObject(res)
}

export const createProjectBaseline = async (projectId, payload) => {
  const res = await api.post(`/projects/${projectId}/baselines/`, payload)
  return getResponseObject(res)
}

export const activateProjectBaseline = async (projectId, baselineId) => {
  const res = await api.post(`/projects/${projectId}/baselines/${baselineId}/activate/`)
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

export const fetchProjectResourceUtilization = async (projectId, { weeks } = {}) => {
  const params = {}
  if (weeks != null) params.weeks = weeks
  const res = await api.get(`/projects/${projectId}/resource-utilization/`, { params })
  return getResponseObject(res)
}

export const fetchProjectPersonnelContribution = async (projectId, { asOf } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  const res = await api.get(`/projects/${projectId}/personnel-contribution/`, { params })
  return getResponseObject(res)
}
