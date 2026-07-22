/** Map search hit → app route (kèm search để lọc danh sách đúng mã). */

function enc(v) {
  if (v == null || v === '') return ''
  return encodeURIComponent(String(v))
}

/**
 * @param {object} item
 * @returns {string}
 */
export function getEntityPath(item) {
  const type = item?.type
  const id = item?.entity_id
  const taskId = item?.task_id != null ? item.task_id : null
  const tab = item?.tab
  const search = item?.search || item?.title || ''

  // Sự cố → Công việc sự cố (PersonnelTask); ưu tiên task_id, fallback incident_id
  if (type === 'Sự cố' && (taskId != null || id != null)) {
    const params = new URLSearchParams()
    const q = (item?.search || search || '').trim()
    if (q) params.set('search', q)
    if (taskId != null) {
      params.set('id', String(taskId))
    } else {
      params.set('incident_id', String(id))
    }
    return `/assignments/list?${params.toString()}`
  }

  // Sửa chữa → mở modal + lọc đúng mã
  if (type === 'Sửa chữa' && id != null) {
    const q = enc(search)
    return q ? `/repairs?search=${q}&id=${id}` : `/repairs?id=${id}`
  }

  // Dự án → danh sách + lọc mã + mở modal chi tiết
  if (type === 'Dự án' && id != null) {
    const q = enc(search)
    return q ? `/projects?search=${q}&id=${id}` : `/projects?id=${id}`
  }

  // Hạng mục nhỏ → modal + lọc mã công trình
  if (type === 'Hạng mục nhỏ' && id != null) {
    const q = enc(search)
    return q
      ? `/assignments/construction?search=${q}&id=${id}`
      : `/assignments/construction?id=${id}`
  }

  // Lịch công tác → trang Lịch công tác + mở Drawer Chi tiết (?task_id=)
  if (type === 'Lịch công tác') {
    const params = new URLSearchParams()
    const workType = tab || null
    if (workType && ['maintenance', 'incident', 'construction', 'repair', 'project'].includes(workType)) {
      params.set('work_type', workType)
    }
    const uid = item?.user_id
    if (uid != null) params.set('user_id', String(uid))
    const day = (item?.start_date || item?.end_date || '').toString().slice(0, 10)
    if (day) params.set('date', day)
    const tid = taskId ?? id
    if (tid != null) params.set('task_id', String(tid))
    const qs = params.toString()
    return qs ? `/reports/employee?${qs}` : '/reports/employee'
  }

  // Lịch sử bảo trì → Công việc bảo trì (PersonnelTask chi tiết)
  if (type === 'Lịch sử bảo trì') {
    const tid = taskId ?? id
    const params = new URLSearchParams()
    if (tid != null) params.set('id', String(tid))
    const hint = (item?.search || '').trim()
    if (hint) params.set('search', hint)
    const qs = params.toString()
    return qs ? `/assignments/add?${qs}` : '/assignments/add'
  }

  return '/'
}
