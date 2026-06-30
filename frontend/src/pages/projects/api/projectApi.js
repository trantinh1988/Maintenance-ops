import api, { getResponseObject } from '../../../utils/api'

export const fetchWbsTree = async (projectId, { asOf } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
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
