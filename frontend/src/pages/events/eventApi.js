import api from '../../utils/api'

export const eventApi = {
  list: () => api.get('/invite-events/').then((r) => r.data),
  get: (id) => api.get(`/invite-events/${id}/`).then((r) => r.data),
  create: (data) => api.post('/invite-events/', data).then((r) => r.data),
  update: (id, data) => api.patch(`/invite-events/${id}/`, data).then((r) => r.data),
  remove: (id) => api.delete(`/invite-events/${id}/`),
  previewLink: (id) => api.get(`/invite-events/${id}/preview-link/`).then((r) => r.data),
  statsOptions: (id, year) => api.get(`/invite-events/${id}/stats-options/`, { params: year ? { year } : {} }).then((r) => r.data),
  addStaff: (id, data) => api.post(`/invite-events/${id}/add-staff/`, data).then((r) => r.data),
  staffOptions: () => api.get('/invite-events/staff-options/').then((r) => r.data),
  guests: (eventId) => api.get('/invite-guests/', { params: { event: eventId } }).then((r) => r.data),
  createGuest: (data) => api.post('/invite-guests/', data).then((r) => r.data),
  updateGuest: (id, data) => api.patch(`/invite-guests/${id}/`, data).then((r) => r.data),
  removeGuest: (id) => api.delete(`/invite-guests/${id}/`),
  checkin: (id, undo = false) => api.post(`/invite-guests/${id}/checkin/`, { undo }).then((r) => r.data),
  // GĐ2 — gửi / nhắc / nhập Excel / báo cáo
  sendTelegram: (id, data) => api.post(`/invite-events/${id}/send-telegram/`, data).then((r) => r.data),
  remind: (id, data = {}) => api.post(`/invite-events/${id}/remind/`, data).then((r) => r.data),
  importGuests: (id, file, dryRun) => {
    const form = new FormData()
    form.append('file', file)
    if (dryRun) form.append('dry_run', '1')
    return api.post(`/invite-events/${id}/import-guests/`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  notifyOptions: () => api.get('/invite-events/notify-options/').then((r) => r.data),
  inviteText: (guestId) => api.get(`/invite-guests/${guestId}/invite-text/`).then((r) => r.data.text),
  markSent: (guestId, undo = false) => api.post(`/invite-guests/${guestId}/mark-sent/`, { undo }).then((r) => r.data),
  // GĐ3 — ảnh nền, check-in
  uploadBackground: (id, file) => {
    const form = new FormData()
    form.append('image', file)
    return api.post(`/invite-events/${id}/background/`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  clearBackground: (id) => api.delete(`/invite-events/${id}/background/`).then((r) => r.data),
  checkinCode: (id, code) => api.post(`/invite-events/${id}/checkin-code/`, { code }).then((r) => r.data),
  // GĐ4 — album, mẫu của công ty
  album: (id) => api.get(`/invite-events/${id}/album/`).then((r) => r.data),
  uploadAlbum: (id, files) => {
    const form = new FormData()
    files.forEach((f) => form.append('images', f))
    return api.post(`/invite-events/${id}/album/`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180000 }).then((r) => r.data)
  },
  updateAlbumPhoto: (id, photoId, caption) => api.patch(`/invite-events/${id}/album/${photoId}/`, { caption }).then((r) => r.data),
  removeAlbumPhoto: (id, photoId) => api.delete(`/invite-events/${id}/album/${photoId}/`).then((r) => r.data),
  saveTemplate: (id, data) => api.post(`/invite-events/${id}/save-template/`, data).then((r) => r.data),
  templates: () => api.get('/invite-templates/').then((r) => r.data),
  renameTemplate: (tid, name) => api.patch(`/invite-templates/${tid}/`, { name }).then((r) => r.data),
  removeTemplate: (tid) => api.delete(`/invite-templates/${tid}/`),
}
