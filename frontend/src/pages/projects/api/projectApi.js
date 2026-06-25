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
