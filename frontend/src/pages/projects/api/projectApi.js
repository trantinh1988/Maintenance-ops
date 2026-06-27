import api, { getResponseObject } from '../../../utils/api'

export const fetchWbsTree = async (projectId, { asOf, includeBaseline } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  if (includeBaseline) params.include_baseline = 'true'
  const res = await api.get(`/projects/${projectId}/wbs-tree/`, { params })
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

export const previewScheduleChange = async (projectId, trigger) => {
  const res = await api.post(`/projects/${projectId}/schedule/preview/`, { trigger })
  return getResponseObject(res)
}

export const applyScheduleChange = async (projectId, trigger) => {
  const res = await api.post(`/projects/${projectId}/schedule/apply/`, { trigger })
  return getResponseObject(res)
}

export const updateProjectScheduleMode = async (projectId, scheduleMode) => {
  const res = await api.patch(`/projects/${projectId}/`, { schedule_mode: scheduleMode })
  return getResponseObject(res)
}
