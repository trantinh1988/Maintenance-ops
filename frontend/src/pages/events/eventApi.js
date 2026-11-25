import api from '../../utils/api'

export const eventApi = {
  list: () => api.get('/invite-events/').then((r) => r.data),
  get: (id) => api.get(`/invite-events/${id}/`).then((r) => r.data),
  create: (data) => api.post('/invite-events/', data).then((r) => r.data),
  update: (id, data) => api.patch(`/invite-events/${id}/`, data).then((r) => r.data),
  remove: (id) => api.delete(`/invite-events/${id}/`),
  previewLink: (id) => api.get(`/invite-events/${id}/preview-link/`).then((r) => r.data),
  addStaff: (id, data) => api.post(`/invite-events/${id}/add-staff/`, data).then((r) => r.data),
  staffOptions: () => api.get('/invite-events/staff-options/').then((r) => r.data),
  guests: (eventId) => api.get('/invite-guests/', { params: { event: eventId } }).then((r) => r.data),
  createGuest: (data) => api.post('/invite-guests/', data).then((r) => r.data),
  updateGuest: (id, data) => api.patch(`/invite-guests/${id}/`, data).then((r) => r.data),
  removeGuest: (id) => api.delete(`/invite-guests/${id}/`),
  checkin: (id, undo = false) => api.post(`/invite-guests/${id}/checkin/`, { undo }).then((r) => r.data),
}
