/** Map search hit → app route. */

/**
 * @param {object} item
 * @returns {string}
 */
export function getEntityPath(item) {
  const type = item?.type
  const id = item?.entity_id
  const taskId = item?.task_id != null ? item.task_id : null
  const tab = item?.tab

  if (type === 'Dự án' && id != null) {
    return `/projects/${id}`
  }
  if (type === 'Sự cố' && id != null) {
    return `/incidents?id=${id}`
  }
  if (type === 'Sửa chữa' && id != null) {
    return `/repairs?id=${id}`
  }
  if (type === 'Hạng mục nhỏ' && id != null) {
    return `/assignments/construction?id=${id}`
  }

  // Công việc bảo trì (PersonnelTask) → mở drawer chi tiết
  if (type === 'Bảo trì') {
    const tid = taskId ?? id
    if (tid != null) return `/assignments/add?id=${tid}`
    return '/assignments/add'
  }

  // Tới hạn / quá hạn: ưu tiên mở task nếu đã có; không thì tab tương ứng
  if (type === 'Bảo trì tới hạn') {
    if (taskId != null) return `/assignments/add?id=${taskId}`
    return '/maintenance/projects?tab=due'
  }
  if (type === 'Bảo trì quá hạn') {
    if (taskId != null) return `/assignments/add?id=${taskId}`
    return '/maintenance/projects?tab=overdue'
  }

  // Quản lý nhân sự
  if (type === 'Nhân viên' && id != null) {
    return `/hr?tab=employees&id=${id}`
  }
  if (type === 'Nghỉ phép') {
    return '/hr/attendance'
  }

  // Lịch công tác → mở đúng loại công việc khi có task
  if (type === 'Lịch công tác') {
    const tid = taskId ?? id
    if (tid != null && tab === 'incident') {
      return `/assignments/list?id=${tid}`
    }
    if (tid != null) {
      return `/assignments/add?id=${tid}`
    }
    return '/reports/employee'
  }

  // Lịch sử bảo trì → drawer /maintenance/history/:id
  if (type === 'Lịch sử bảo trì') {
    const tid = taskId ?? id
    if (tid != null) return `/maintenance/history/${tid}`
    return '/maintenance/history'
  }

  // Quản lý biên bản
  if (type === 'Quản lý biên bản') {
    if (id != null) return `/maintenance/reports?id=${id}`
    return '/maintenance/reports'
  }

  // Công trình bảo trì → list + detail drawer (cần category/zone)
  if (type === 'Công trình bảo trì' && id != null) {
    const cat = item?.category_id
    const zone = item?.zone_id
    if (cat != null && zone != null) {
      return `/buildings/list?category=${cat}&zone=${zone}&building=${id}&detail=1`
    }
    return `/buildings/${id}/dashboard`
  }

  if (type === 'Thiết bị') {
    if (id != null) return `/equipment?id=${id}`
    return '/equipment'
  }

  if (type === 'Công trình bảo hành') {
    if (id != null) return `/maintenance/warranty-projects?id=${id}`
    return '/maintenance/warranty-projects'
  }

  if (type === 'Công việc sự cố') {
    const tid = taskId ?? id
    if (tid != null) return `/assignments/list?id=${tid}`
    return '/assignments/list'
  }

  if (type === 'Vật tư') {
    if (id != null) return `/materials?id=${id}`
    return '/materials'
  }

  return '/'
}
