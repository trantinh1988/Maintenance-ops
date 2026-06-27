import api, { getResponseObject } from '../../../utils/api'

export const fetchProjectPersonnelContribution = async (projectId, { asOf } = {}) => {
  const params = {}
  if (asOf) params.as_of = asOf
  const res = await api.get(`/projects/${projectId}/personnel-contribution/`, { params })
  return getResponseObject(res)
}

export const loadPersonnelReportData = async (projectId) => {
  const [contribution, dashRes] = await Promise.all([
    fetchProjectPersonnelContribution(projectId),
    api.get(`/projects/${projectId}/dashboard/`),
  ])
  const dash = getResponseObject(dashRes)
  return {
    ...contribution,
    project: dash?.project || {},
    stats: dash?.stats || {},
  }
}
