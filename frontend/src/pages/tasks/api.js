import api from '../../utils/api'

export const fetchStaffTasks = async (params) => {
  const { data } = await api.get('/staff-tasks/', { params })
  return data
}

export const fetchTaskAssignees = async () => {
  const { data } = await api.get('/staff-tasks/assignees/')
  return Array.isArray(data) ? data : []
}

export const updateStaffTaskStatus = async (id, payload) => {
  const { data } = await api.post(`/staff-tasks/${id}/status/`, payload)
  return data
}

export const handoverStaffTask = async (id, payload) => {
  const { data } = await api.post(`/staff-tasks/${id}/handover/`, payload)
  return data
}

export const fetchSourceSummary = async (sourceType, sourceId) => {
  const { data } = await api.get('/staff-tasks/source-summary/', {
    params: { source_type: sourceType, source_id: sourceId },
  })
  return data
}

export const fetchWorkPhotos = async (sourceType, sourceId) => {
  const { data } = await api.get('/staff-tasks/photos/', {
    params: { source_type: sourceType, source_id: sourceId },
  })
  return Array.isArray(data) ? data : []
}

export const uploadWorkPhoto = async ({ sourceType, sourceId, workDate, phase, caption, file }) => {
  const body = new FormData()
  body.append('source_type', sourceType)
  body.append('source_id', String(sourceId))
  body.append('work_date', workDate)
  body.append('phase', phase)
  if (caption) body.append('caption', caption)
  body.append('file', file)
  const { data } = await api.post('/staff-tasks/photos/', body)
  return data
}

export const deleteWorkPhoto = async (photoId) => {
  await api.delete(`/staff-tasks/photos/${photoId}/`)
}

export const fetchDailyNotes = async (sourceType, sourceId) => {
  const { data } = await api.get('/staff-tasks/notes/', {
    params: { source_type: sourceType, source_id: sourceId },
  })
  return Array.isArray(data) ? data : []
}

export const saveDailyNote = async ({ sourceType, sourceId, workDate, body }) => {
  const { data } = await api.post('/staff-tasks/notes/', {
    source_type: sourceType,
    source_id: sourceId,
    work_date: workDate,
    body,
  })
  return data
}

export const markWorkDay = async ({ sourceType, sourceId, workDate, done }) => {
  const { data } = await api.post('/staff-tasks/day-done/', {
    source_type: sourceType,
    source_id: sourceId,
    work_date: workDate,
    done,
  })
  return data
}

export const fetchWorkPhotoBlob = async (photoId, variant = 'thumb') => {
  const response = await api.get(`/staff-tasks/photos/${photoId}/file/`, {
    params: { variant },
    responseType: 'blob',
    skipConcurrencyQueue: true,
  })
  return URL.createObjectURL(response.data)
}
