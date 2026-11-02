import api from '../../utils/api'

export const fetchOtPlan = async (params) => {
  const { data } = await api.get('/ot-plan/', { params })
  return data
}

export const saveOtPlan = async (body) => {
  const { data } = await api.post('/ot-plan/', body)
  return data
}

export const applyOtTemplate = async (body) => {
  const { data } = await api.post('/ot-plan/template/', body)
  return data
}
