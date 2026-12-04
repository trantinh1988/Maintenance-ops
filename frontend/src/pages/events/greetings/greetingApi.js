import api from '../../../utils/api'

const thumbCache = new Map()

/** API thiệp chúc mừng (backend greeting_views.py). Ảnh xem trước trả về object URL — nhớ revoke (trừ ảnh mẫu nhỏ, giữ trong cache). */
export const greetingApi = {
  settings: () => api.get('/greetings/settings/').then((r) => r.data),
  saveSettings: (data) => api.put('/greetings/settings/', data).then((r) => r.data),
  upcoming: (params) => api.get('/greetings/upcoming/', { params }).then((r) => r.data),
  history: (params) => api.get('/greetings/history/', { params }).then((r) => r.data.items),
  cards: (params) => api.get('/greetings/cards/', { params }).then((r) => r.data.items),
  personDates: (personId) => api.get('/greetings/person-dates/', { params: { person_id: personId } }).then((r) => r.data),
  override: (data) => api.post('/greetings/override/', data).then((r) => r.data),
  createCard: (data) => api.post('/greetings/cards/', data).then((r) => r.data),
  updateCard: (id, data) => api.patch(`/greetings/cards/${id}/`, data).then((r) => r.data),
  removeCard: (id) => api.delete(`/greetings/cards/${id}/`),
  sendNow: (id) => api.post(`/greetings/cards/${id}/send-now/`).then((r) => r.data),
  test: (data) => api.post('/greetings/test/', data).then((r) => r.data),
  preview: (data) => api.post('/greetings/preview/', data, { responseType: 'blob' })
    .then((r) => URL.createObjectURL(r.data)),
  /** Ảnh nhỏ của một mẫu (nhân viên mẫu, lời chúc mặc định) — nhớ trong phiên. */
  thumb: (kind, template) => {
    const key = `${kind}:${template}`
    if (!thumbCache.has(key)) {
      const req = api.post('/greetings/preview/', { kind, template }, { params: { size: 'thumb' }, responseType: 'blob' })
        .then((r) => URL.createObjectURL(r.data))
        .catch((err) => { thumbCache.delete(key); throw err })
      thumbCache.set(key, req)
    }
    return thumbCache.get(key)
  },
  /** Đổi tên / logo công ty → ảnh mẫu cũ không còn đúng. */
  clearThumbs: () => {
    thumbCache.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {}))
    thumbCache.clear()
  },
  image: (id) => api.get(`/greetings/cards/${id}/image/`, { responseType: 'blob' })
    .then((r) => URL.createObjectURL(r.data)),
}
