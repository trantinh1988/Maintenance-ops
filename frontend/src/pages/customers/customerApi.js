import api from '../../utils/api'

export const customerApi = {
  list: () => api.get('/customers/', { params: { page_size: 1000 } }).then((r) => r.data?.results ?? r.data ?? []),
  get: (id) => api.get(`/customers/${id}/`).then((r) => r.data),
  create: (data) => api.post('/customers/', data).then((r) => r.data),
  update: (id, data) => api.patch(`/customers/${id}/`, data).then((r) => r.data),
  remove: (id) => api.delete(`/customers/${id}/`),
  bulkGroup: (ids, group) => api.post('/customers/bulk-group/', { ids, group }).then((r) => r.data),
  merge: (targetId, sourceIds) => api.post(`/customers/${targetId}/merge/`, { source_ids: sourceIds }).then((r) => r.data),
  importExcel: (file, dryRun) => {
    const form = new FormData()
    form.append('file', file)
    form.append('dry_run', dryRun ? '1' : '0')
    return api.post('/customers/import/', form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  // Công trình + gắn phiếu cũ (GĐ2)
  buildingOptions: () => api.get('/customers/building-options/').then((r) => r.data ?? []),
  setBuildings: (id, buildingIds) => api.post(`/customers/${id}/buildings/`, { building_ids: buildingIds }).then((r) => r.data),
  linksSummary: () => api.get('/customers/links-summary/').then((r) => r.data),
  unlinked: (kind) => api.get('/customers/unlinked/', { params: { kind } }).then((r) => r.data),
  assignLinks: (kind, ids, customer) => api.post('/customers/assign-links/', { kind, ids, customer }).then((r) => r.data),
  autoLink: (dryRun = false) => api.post('/customers/auto-link/', { dry_run: dryRun ? 1 : 0 }).then((r) => r.data),
  groups: () => api.get('/customer-groups/').then((r) => r.data ?? []),
  createGroup: (data) => api.post('/customer-groups/', data).then((r) => r.data),
  updateGroup: (id, data) => api.patch(`/customer-groups/${id}/`, data).then((r) => r.data),
  removeGroup: (id) => api.delete(`/customer-groups/${id}/`),
}
