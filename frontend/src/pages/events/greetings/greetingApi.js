import api from '../../../utils/api'

/** API thiệp chúc mừng (backend greeting_views.py). Ảnh xem trước trả về object URL — nhớ revoke. */
export const greetingApi = {
  settings: () => api.get('/greetings/settings/').then((r) => r.data),
  saveSettings: (data) => api.put('/greetings/settings/', data).then((r) => r.data),
  upcoming: (params) => api.get('/greetings/upcoming/', { params }).then((r) => r.data),
  history: (params) => api.get('/greetings/history/', { params }).then((r) => r.data.items),
  override: (data) => api.post('/greetings/override/', data).then((r) => r.data),
  createCommend: (data) => api.post('/greetings/cards/', data).then((r) => r.data),
  updateCard: (id, data) => api.patch(`/greetings/cards/${id}/`, data).then((r) => r.data),
  removeCard: (id) => api.delete(`/greetings/cards/${id}/`),
  sendNow: (id) => api.post(`/greetings/cards/${id}/send-now/`).then((r) => r.data),
  test: (data) => api.post('/greetings/test/', data).then((r) => r.data),
  preview: (data) => api.post('/greetings/preview/', data, { responseType: 'blob' })
    .then((r) => URL.createObjectURL(r.data)),
  image: (id) => api.get(`/greetings/cards/${id}/image/`, { responseType: 'blob' })
    .then((r) => URL.createObjectURL(r.data)),
}
