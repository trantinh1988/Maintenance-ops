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

export const uploadWorkPhoto = async ({ sourceType, sourceId, workDate, phase, caption, file, projectTaskId }) => {
  const body = new FormData()
  if (projectTaskId) body.append('project_task_id', String(projectTaskId))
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

// ---- Phiên làm ngoài giờ (OT). Giờ = lúc máy chủ nhận yêu cầu; web không gửi giờ.

export const fetchOvertime = async (sourceType, sourceId, projectTaskId) => {
  const { data } = await api.get('/staff-tasks/overtime/', {
    params: {
      source_type: sourceType,
      source_id: sourceId,
      ...(projectTaskId ? { project_task_id: projectTaskId } : {}),
    },
  })
  return data
}

/** ticketId = bắt đầu đúng phiếu đã lập (phiếu di chuyển — người đi theo phiếu). */
export const startOvertime = async ({ sourceType, sourceId, projectTaskId, memberIds, photo, ticketId }) => {
  const body = new FormData()
  body.append('source_type', sourceType)
  body.append('source_id', String(sourceId))
  if (projectTaskId) body.append('project_task_id', String(projectTaskId))
  if (ticketId) body.append('ticket_id', String(ticketId))
  body.append('member_ids', (memberIds || []).join(','))
  body.append('photo', photo)
  const { data } = await api.post('/staff-tasks/overtime/start/', body)
  return data
}

/**
 * Phiếu di chuyển (đi / về công trình, hệ số 1): có photo = người phụ trách khởi hành ngay;
 * không có = lập trước với giờ khởi hành dự kiến.
 */
export const createTravel = async ({ sourceType, sourceId, direction, memberIds, plannedStart, plannedEnd, note, photo }) => {
  const body = new FormData()
  body.append('source_type', sourceType)
  body.append('source_id', String(sourceId))
  body.append('direction', direction)
  body.append('member_ids', (memberIds || []).join(','))
  if (plannedStart) body.append('planned_start', plannedStart)
  if (plannedEnd) body.append('planned_end', plannedEnd)
  if (note) body.append('note', note)
  if (photo) body.append('photo', photo)
  const { data } = await api.post('/staff-tasks/overtime/travel/', body)
  return data
}

/** B2 «Cần ở lại» trên web (cùng luật với bot). */
export const stayOvertime = async (body) => {
  const { data } = await api.post('/staff-tasks/overtime/stay/', body)
  return data
}

/** B3: quản lý yêu cầu tăng ca (phiếu Đã duyệt trước, người phụ trách nhận tin Telegram). */
export const requestOvertime = async (body) => {
  const { data } = await api.post('/staff-tasks/overtime/request/', body)
  return data
}

/** «Có người đến»: thêm người vào phiên đang OT, giờ vào = lúc bấm. */
export const overtimeJoin = async (sessionId, userId) => {
  const { data } = await api.post(`/staff-tasks/overtime/${sessionId}/join/`, { user_id: userId })
  return data
}

export const overtimeLeave = async (sessionId, userId) => {
  const { data } = await api.post(`/staff-tasks/overtime/${sessionId}/leave/`, { user_id: userId })
  return data
}

export const endOvertime = async (sessionId, photo) => {
  const body = new FormData()
  body.append('photo', photo)
  const { data } = await api.post(`/staff-tasks/overtime/${sessionId}/end/`, body)
  return data
}

export const cancelOvertime = async (sessionId, reason) => {
  const { data } = await api.post(`/staff-tasks/overtime/${sessionId}/cancel/`, { reason })
  return data
}

export const confirmOvertime = async (memberId, agreed, note = '') => {
  const { data } = await api.post(`/staff-tasks/overtime/members/${memberId}/confirm/`, { agreed, note })
  return data
}

/** Bối cảnh hiện trường của việc (chỉ đọc): part = overview | equipment. */
export const fetchTaskContext = async (sourceType, sourceId, part = 'overview') => {
  const { data } = await api.get('/staff-tasks/context/', {
    params: { source_type: sourceType, source_id: sourceId, part },
  })
  return data
}

/** Nhật ký công trình: Công việc của dự án ngày `workDate` (khối «Công việc ngày dd/mm»). */
export const fetchProjectDayLog = async (projectId, workDate) => {
  const { data } = await api.get('/staff-tasks/project-log/', {
    params: { project_id: projectId, work_date: workDate },
  })
  return data
}

/** Ghi ghi chú / «Đã làm» của một Công việc ngày `workDate` (chỉ người phụ trách / quyền Sửa dự án). */
export const saveProjectDayLog = async ({ projectId, taskId, workDate, body, done, progress }) => {
  const payload = { project_id: projectId, task_id: taskId, work_date: workDate }
  if (body !== undefined) payload.body = body
  if (done !== undefined) payload.done = done
  if (progress !== undefined) payload.progress = progress
  const { data } = await api.post('/staff-tasks/project-log/', payload)
  return data
}

// % tiến độ Hạng mục nhỏ (services/construction_progress.py, 2026-12-09)
export const fetchConstructionProgress = async (workId) => {
  const { data } = await api.get('/staff-tasks/construction-progress/', { params: { work_id: workId } })
  return data
}

export const saveConstructionProgress = async (workId, progress) => {
  const { data } = await api.post('/staff-tasks/construction-progress/', { work_id: workId, progress })
  return data
}
