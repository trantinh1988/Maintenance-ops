import dayjs from 'dayjs'
import { DUE_DAYS_THRESHOLD } from './constants'

const idsMatch = (a, b) => a != null && b != null && String(a) === String(b)

/**
 * Get categories from buildings tree
 */
export const getCategories = (buildingsTree) => {
  if (!buildingsTree || !Array.isArray(buildingsTree)) {
    return []
  }
  const categories = []
  const collectCategories = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return
    nodes.forEach(node => {
      if (node.building_type === 'category') categories.push(node)
      if (node.children) collectCategories(node.children)
    })
  }
  collectCategories(buildingsTree)
  return categories
}

/**
 * Get zones from buildings tree
 */
export const getZones = (buildingsTree) => {
  if (!buildingsTree || !Array.isArray(buildingsTree)) {
    return []
  }
  const zones = []
  const collectZones = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return
    nodes.forEach(node => {
      if (node.building_type === 'zone') zones.push(node)
      if (node.children) collectZones(node.children)
    })
  }
  collectZones(buildingsTree)
  return zones
}

/**
 * Get buildings by zone ID
 */
export const getBuildingsByZone = (buildingsTree, zoneId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) {
    return []
  }
  const findZone = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (idsMatch(node.id, zoneId) && node.building_type === 'zone') return node
      if (node.children) {
        const found = findZone(node.children)
        if (found) return found
      }
    }
    return null
  }
  const zone = findZone(buildingsTree)
  if (!zone) {
    return []
  }
  if (!zone.children || !Array.isArray(zone.children) || zone.children.length === 0) {
    return []
  }
  // Filter để chỉ lấy các buildings (building_type === 'building')
  // Giống như logic trong Buildings.jsx
  return zone.children.filter(child =>
    child && child.building_type === 'building'
  )
}

/**
 * Find zone ID for a building
 */
export const findZoneForBuilding = (buildingsTree, buildingId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !buildingId) {
    return null
  }
  const findZone = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (node.building_type === 'zone' && node.children) {
        if (node.children.some(child => idsMatch(child.id, buildingId))) {
          return node.id
        }
      }
      if (node.children) {
        const found = findZone(node.children)
        if (found) return found
      }
    }
    return null
  }
  return findZone(buildingsTree)
}

/**
 * Find category for a building
 */
export const findCategoryForBuilding = (buildingsTree, buildingId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !buildingId) {
    return null
  }
  
  const findBuildingAndCategory = (nodes, parentCategory = null) => {
    if (!nodes || !Array.isArray(nodes)) return null
    
    for (const node of nodes) {
      // Nếu tìm thấy building
      if (node.building_type === 'building' && idsMatch(node.id, buildingId)) {
        return parentCategory
      }
      
      // Nếu là category, lưu lại làm parent
      if (node.building_type === 'category') {
        if (node.children) {
          const found = findBuildingAndCategory(node.children, node)
          if (found) return found
        }
      }
      // Nếu là zone, giữ nguyên parent category
      else if (node.building_type === 'zone') {
        if (node.children) {
          const found = findBuildingAndCategory(node.children, parentCategory)
          if (found) return found
        }
      }
      // Nếu có children, tiếp tục tìm
      else if (node.children) {
        const found = findBuildingAndCategory(node.children, parentCategory)
        if (found) return found
      }
    }
    
    return null
  }
  
  return findBuildingAndCategory(buildingsTree)
}

/**
 * Get zones by category ID
 */
export const getZonesByCategory = (buildingsTree, categoryId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !categoryId) {
    return []
  }
  const findCategory = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (idsMatch(node.id, categoryId) && node.building_type === 'category') return node
      if (node.children) {
        const found = findCategory(node.children)
        if (found) return found
      }
    }
    return null
  }
  const category = findCategory(buildingsTree)
  if (!category) return []
  
  // Collect all zones from category's direct children
  const zones = []
  if (category.children && Array.isArray(category.children)) {
    category.children.forEach(node => {
      if (node.building_type === 'zone') {
        zones.push(node)
      }
    })
  }
  return zones
}

/**
 * Get buildings by category ID
 */
export const getBuildingsByCategory = (buildingsTree, categoryId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !categoryId) {
    return []
  }
  const findCategory = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (idsMatch(node.id, categoryId) && node.building_type === 'category') return node
      if (node.children) {
        const found = findCategory(node.children)
        if (found) return found
      }
    }
    return null
  }
  const category = findCategory(buildingsTree)
  if (!category) return []
  
  // Collect all buildings recursively from category
  const buildings = []
  const collectBuildings = (nodes) => {
    if (!nodes || !Array.isArray(nodes)) return
    nodes.forEach(node => {
      if (node.building_type === 'building') {
        buildings.push(node)
      }
      if (node.children) collectBuildings(node.children)
    })
  }
  collectBuildings(category.children || [])
  return buildings
}

/**
 * Filter schedules by filters
 */
export const filterSchedules = (schedules, filters, buildingsTree, getBuildingsByZoneFn) => {
  let filtered = [...schedules]
  const activeContractKeys = getActiveMaintenanceContractKeys(schedules)

  // Logic cascade: Danh mục → Khu vực → Công trình
  // Ưu tiên: filters.building > filters.zone > filters.category
  const buildingFilter = filters.building
  const buildingIds = Array.isArray(buildingFilter) ? buildingFilter : (buildingFilter ? [buildingFilter] : [])
  if (buildingIds.length > 0) {
    // Chọn một hoặc nhiều công trình
    filtered = filtered.filter(item => buildingIds.includes(item.building))
  } else if (filters.zone) {
    // Nếu đã chọn khu vực, filter theo các công trình trong khu vực đó
    const zoneBuildings = getBuildingsByZoneFn(buildingsTree, filters.zone).map(b => b.id)
    filtered = filtered.filter(item => zoneBuildings.includes(item.building))
  } else if (filters.category) {
    // Nếu chỉ chọn danh mục, filter theo tất cả công trình trong danh mục đó
    const categoryBuildings = getBuildingsByCategory(buildingsTree, filters.category).map(b => b.id)
    const categoryObj = getCategories(buildingsTree).find((c) => idsMatch(c.id, filters.category))
    const categoryNameNorm = (categoryObj?.name || '').trim().toLowerCase()
    filtered = filtered.filter((item) => {
      if (categoryBuildings.includes(item.building)) return true
      // Fallback: dùng category_name từ API khi cây công trình thiếu node
      if (categoryNameNorm && (item.category_name || '').trim().toLowerCase() === categoryNameNorm) {
        return true
      }
      return false
    })
  }

  if (filters.system_type) {
    const systemTypeFilter = filters.system_type
    const systemTypeIds = Array.isArray(systemTypeFilter)
      ? systemTypeFilter
      : (systemTypeFilter ? [systemTypeFilter] : [])
    if (systemTypeIds.length > 0) {
      filtered = filtered.filter(item => systemTypeIds.includes(item.system_type))
    }
  }

  if (filters.cycle_months) {
    filtered = filtered.filter(item => item.cycle_months === filters.cycle_months)
  }

  if (filters.status) {
    filtered = filtered.filter((item) =>
      matchesMaintenanceScheduleStatusFilter(item, filters.status, activeContractKeys)
    )
  }

  if (filters.search) {
    const searchLower = filters.search.toLowerCase()
    filtered = filtered.filter(item =>
      item.building_name?.toLowerCase().includes(searchLower) ||
      item.system_type_name?.toLowerCase().includes(searchLower) ||
      item.category_name?.toLowerCase().includes(searchLower)
    )
  }

  // Ẩn HĐ đã gia hạn khỏi danh sách mặc định (vẫn hiện khi lọc "Đã gia hạn")
  if (!filters.status || filters.status === 'all') {
    filtered = hideExpiredWhenActiveRenewalExists(filtered)
  }

  return filtered
}

/** Key công trình + hệ thống cho gom schedule */
export const getScheduleBuildingSystemKey = (item) => {
  const buildingId = item?.building ?? item?.building_id
  const systemTypeId = item?.system_type ?? item?.system_type_id
  if (buildingId == null || systemTypeId == null) return null
  return `${buildingId}-${systemTypeId}`
}

/** Key HĐ đang hoạt động (chưa hết hạn, không Ngừng) — dùng phát hiện gia hạn */
export const getActiveMaintenanceContractKeys = (schedules) => {
  const keys = new Set()
  ;(Array.isArray(schedules) ? schedules : []).forEach((item) => {
    if (isMaintenanceBuildingStopped(item)) return
    if (isMaintenanceContractExpired(item)) return
    const key = getScheduleBuildingSystemKey(item)
    if (key) keys.add(key)
  })
  return keys
}

/** HĐ hết hạn nhưng cùng CT+hệ thống đã có HĐ mới (đã dùng Gia hạn HĐ) */
export const isMaintenanceContractSupersededByRenewal = (item, activeKeys) => {
  if (!activeKeys?.size) return false
  if (isMaintenanceBuildingStopped(item)) return false
  if (!isMaintenanceContractExpired(item)) return false
  const key = getScheduleBuildingSystemKey(item)
  return Boolean(key && activeKeys.has(key))
}

/** Ẩn dòng hết hạn nếu cùng công trình+hệ thống đã có HĐ đang hoạt động */
export const hideExpiredWhenActiveRenewalExists = (schedules) => {
  const list = Array.isArray(schedules) ? schedules : []
  const activeKeys = getActiveMaintenanceContractKeys(list)
  return list.filter((item) => !isMaintenanceContractSupersededByRenewal(item, activeKeys))
}

/** Nhãn kỳ HĐ cho cột danh sách */
export const formatMaintenanceContractPeriod = (item) => {
  const start = getMaintenanceContractStartDate(item)
  const end = getMaintenanceContractEndDate(item)
  if (start && end) return `${start.format('DD/MM/YYYY')} – ${end.format('DD/MM/YYYY')}`
  if (end) return `– ${end.format('DD/MM/YYYY')}`
  if (start) return `${start.format('DD/MM/YYYY')} –`
  return '—'
}

/** Ngày HĐ gợi ý khi gia hạn: bắt đầu = ngày sau HĐ cũ, kết thúc = +1 năm − 1 ngày */
export const computeRenewalContractDates = (record) => {
  const oldEnd = getMaintenanceContractEndDate(record)
    || (record?.next_maintenance_date ? dayjs(record.next_maintenance_date).startOf('day') : null)
  const start = oldEnd ? oldEnd.add(1, 'day') : dayjs().startOf('day')
  const end = start.add(1, 'year').subtract(1, 'day')
  return { start, end }
}

/** Cùng logic cột Trạng thái tab "Danh sách công trình bảo trì": Ngừng khi building không active */
export const isMaintenanceBuildingStopped = (item) => {
  const buildingStatus = item?.building_status || item?.building?.status || 'active'
  return buildingStatus !== 'active'
}

/** Ngày bắt đầu HĐ */
export const getMaintenanceContractStartDate = (item) => {
  const raw = item?.last_maintenance_date || item?.plan_start_date || item?.start_date_hd
  if (!raw) return null
  const d = dayjs(raw).startOf('day')
  return d.isValid() ? d : null
}

/** Ngày hết hạn HĐ — ưu tiên next_maintenance_date (nguồn UI), fallback plan/end_date_hd */
export const getMaintenanceContractEndDate = (item) => {
  const raw = item?.next_maintenance_date || item?.plan_end_date || item?.end_date_hd
  if (!raw) return null
  const d = dayjs(raw).startOf('day')
  return d.isValid() ? d : null
}

/** Hết hạn HĐ khi ngày hiện tại > ngày hết hạn HĐ */
export const isMaintenanceContractExpired = (item, today = dayjs().startOf('day')) => {
  const endDate = getMaintenanceContractEndDate(item)
  if (!endDate) return false
  return today.isAfter(endDate)
}

/** HĐ còn hiệu lực nhưng hết hạn trong số ngày này → "Sắp hết hạn" (khớp EXPIRING_DAYS ở backend) */
export const CONTRACT_EXPIRING_DAYS = 60

/**
 * Nhãn trạng thái tab "Danh sách công trình bảo trì".
 * @param {object} item
 * @param {Set<string>} [activeKeys] — từ getActiveMaintenanceContractKeys; thiếu thì không phân biệt "Đã gia hạn"
 */
export const getMaintenanceScheduleStatus = (item, activeKeys) => {
  if (isMaintenanceBuildingStopped(item)) {
    return { label: 'Ngừng', color: 'default', key: 'inactive' }
  }
  if (isMaintenanceContractExpired(item)) {
    if (isMaintenanceContractSupersededByRenewal(item, activeKeys)) {
      return { label: 'Đã gia hạn', color: 'blue', key: 'renewed' }
    }
    return { label: 'Hết hạn HĐ', color: 'error', key: 'expired' }
  }
  const end = getMaintenanceContractEndDate(item)
  if (end && end.diff(dayjs().startOf('day'), 'day') <= CONTRACT_EXPIRING_DAYS) {
    return { label: 'Sắp hết hạn', color: 'warning', key: 'expiring' }
  }
  return { label: 'Đang hoạt động', color: 'success', key: 'active' }
}

/** Lọc theo trạng thái — khớp cột Trạng thái (active gồm cả expiring | expiring | inactive | expired | renewed) */
export const matchesMaintenanceScheduleStatusFilter = (item, statusFilter, activeKeys) => {
  if (!statusFilter || statusFilter === 'all') return true
  const { key } = getMaintenanceScheduleStatus(item, activeKeys)
  if (statusFilter === 'active') return key === 'active' || key === 'expiring'
  if (statusFilter === 'expiring') return key === 'expiring'
  if (statusFilter === 'inactive') return key === 'inactive'
  if (statusFilter === 'expired') return key === 'expired'
  if (statusFilter === 'renewed') return key === 'renewed'
  return true
}

/** Set key `${buildingId}-${systemTypeId}` cho các schedule có công trình Ngừng */
export const getStoppedMaintenanceKeys = (schedules) => {
  const keys = new Set()
  ;(Array.isArray(schedules) ? schedules : []).forEach((item) => {
    if (!isMaintenanceBuildingStopped(item)) return
    const buildingId = String(item.building ?? item.building_id ?? '').trim()
    const systemTypeId = String(item.system_type ?? item.system_type_id ?? '').trim()
    if (buildingId && systemTypeId) keys.add(`${buildingId}-${systemTypeId}`)
  })
  return keys
}

export const isStoppedMaintenanceEntry = (entry, stoppedKeys) => {
  if (!stoppedKeys?.size) return false
  const buildingId = String(entry?.building_id ?? entry?.building ?? '').trim()
  const systemTypeId = String(entry?.system_type_id ?? entry?.system_type ?? '').trim()
  return !!(buildingId && systemTypeId && stoppedKeys.has(`${buildingId}-${systemTypeId}`))
}

/** Lọc đợt bảo trì — loại công trình "Ngừng" (khớp tab Tới hạn / Quá hạn) */
export const filterBatchesExcludingStopped = (batches, schedules) => {
  const stoppedKeys = getStoppedMaintenanceKeys(schedules)
  return (Array.isArray(batches) ? batches : []).filter(
    (b) => b && !isStoppedMaintenanceEntry(b, stoppedKeys) && !isMaintenanceBuildingStopped(b)
  )
}

/** Đếm UNIQUE công trình có ít nhất một đợt bảo trì với trạng thái chỉ định (khớp tab Đợt bảo trì) */
export const countUniqueBuildingsWithBatchStatus = (batches, status) => {
  const target = String(status || '').toLowerCase()
  if (!target) return 0
  const keys = new Set()
  ;(Array.isArray(batches) ? batches : []).forEach((b) => {
    if (!b || String(b?.trang_thai || '').toLowerCase() !== target) return
    const buildingName = String(b?.building_name || '').trim()
    const key = buildingName || (b?.building_id != null && b?.building_id !== '' ? `id:${String(b.building_id)}` : null)
    if (key) keys.add(key)
  })
  return keys.size
}

/**
 * Process plan items to categorize as due or overdue
 */
export const processPlanItems = (planItems, filters, buildingsTree, getBuildingsByZoneFn, dueDaysThreshold = DUE_DAYS_THRESHOLD) => {
  const today = dayjs().startOf('day')
  
  // Apply filters
  let filteredItems = [...planItems]
  
  if (filters.zone) {
    const zoneBuildings = getBuildingsByZoneFn(buildingsTree, filters.zone).map(b => b.id)
    filteredItems = filteredItems.filter(item => zoneBuildings.includes(item.building_id))
  }
  
  const buildingFilter = filters.building
  const buildingIds = Array.isArray(buildingFilter) ? buildingFilter : (buildingFilter ? [buildingFilter] : [])
  if (buildingIds.length > 0) {
    filteredItems = filteredItems.filter(item => buildingIds.includes(item.building_id))
  }
  
  if (filters.system_type) {
    filteredItems = filteredItems.filter(item => item.system_type_id === filters.system_type)
  }
  
  if (filters.search) {
    const searchLower = filters.search.toLowerCase()
    filteredItems = filteredItems.filter(item =>
      item.building_name?.toLowerCase().includes(searchLower) ||
      item.system_type_name?.toLowerCase().includes(searchLower)
    )
  }
  
  // Categorize items
  const due = []
  const overdue = []
  
  filteredItems.forEach(item => {
    if (!item.ngay_du_kien) return
    
    const dueDate = dayjs(item.ngay_du_kien).startOf('day')
    const daysDiff = dueDate.diff(today, 'days')
    
    if (daysDiff < 0) {
      overdue.push({
        ...item,
        daysOverdue: Math.abs(daysDiff),
      })
    } else if (daysDiff <= dueDaysThreshold) {
      due.push({
        ...item,
        daysUntil: daysDiff,
      })
    }
  })
  
  return {
    due: due.sort((a, b) => a.daysUntil - b.daysUntil),
    overdue: overdue.sort((a, b) => b.daysOverdue - a.daysOverdue),
  }
}

/**
 * Calculate phases for a cycle
 */
export const calculatePhases = (cycleMonths, startDate, completedPhases = []) => {
  if (!startDate) return []
  
  const phases = []
  const soDotTrongNam = 12 / cycleMonths
  
  for (let i = 1; i <= soDotTrongNam; i++) {
    let ngayDuKien = null
    
    if (i === 1) {
      ngayDuKien = dayjs(startDate)
    } else {
      const prevPhase = completedPhases[i - 2]
      if (prevPhase && prevPhase.ngayThucHien) {
        ngayDuKien = dayjs(prevPhase.ngayThucHien).add(cycleMonths, 'month')
      } else if (phases[i - 2] && phases[i - 2].ngayDuKien) {
        ngayDuKien = dayjs(phases[i - 2].ngayDuKien).add(cycleMonths, 'month')
      } else {
        ngayDuKien = dayjs(startDate).add(cycleMonths * (i - 1), 'month')
      }
    }
    
    const completedPhase = completedPhases.find(p => p.soThuTuDot === i)
    
    phases.push({
      soThuTuDot: i,
      ngayDuKien: ngayDuKien.format('YYYY-MM-DD'),
      ngayThucHien: completedPhase?.ngayThucHien || null,
      trangThai: completedPhase ? 'done' : 'planned',
      isCompleted: !!completedPhase,
    })
  }
  
  return phases
}

/**
 * Flatten plan items from API response
 */
export const flattenPlanItems = (plans) => {
  const items = []
  plans.forEach(plan => {
    if (plan.items && plan.items.length > 0) {
      plan.items.forEach(item => {
        if (item.trang_thai !== 'done') {
          items.push({
            ...item,
            plan_id: plan.id,
            schedule_id: plan.schedule_id,
            building_id: plan.building_id,
            building_name: plan.schedule_building_name || plan.building_name,
            system_type_id: plan.system_type_id,
            system_type_name: plan.schedule_system_type_name || plan.system_type_name,
            cycle_months: plan.cycle_months,
            start_date: plan.start_date,
            end_date: plan.end_date,
            zone_name: plan.schedule_zone_name,
            category_name: plan.schedule_category_name,
          })
        }
      })
    }
  })
  return items
}

/** Giá trị sort cho cột "Ngày dự kiến" tab Bảo trì quá hạn */
export const getOverdueDateSortValue = (record) => {
  const candidates = [
    record?.ngay_du_kien,
    record?.ngay_bat_dau,
    record?.ngay_toi_han,
    record?.dueDate,
  ]
  for (const v of candidates) {
    if (!v) continue
    const d = dayjs(v).startOf('day')
    if (d.isValid()) return d
  }
  return null
}

/**
 * Nhãn tới hạn: "Còn X ngày tới hạn" | "Hôm nay tới hạn" (days = 0).
 */
export function formatDueDaysLabel(daysUntil) {
  if (daysUntil == null || daysUntil === '') return '—'
  const days = Number(daysUntil)
  if (!Number.isFinite(days)) return '—'
  if (days <= 0) return 'Hôm nay tới hạn'
  return `Còn ${days} ngày tới hạn`
}

/**
 * Nhãn quá hạn: "Quá hạn X ngày".
 */
export function formatOverdueDaysLabel(daysOverdue) {
  if (daysOverdue == null || daysOverdue === '') return '—'
  const days = Number(daysOverdue)
  if (!Number.isFinite(days)) return '—'
  return `Quá hạn ${Math.max(0, days)} ngày`
}

/** Sắp xếp danh sách quá hạn theo Ngày dự kiến tăng dần (dùng chung UI + export) */
export const sortOverdueItemsByExpectedDate = (items) => {
  const list = Array.isArray(items) ? [...items] : []
  list.sort((a, b) => {
    const dA = getOverdueDateSortValue(a)
    const dB = getOverdueDateSortValue(b)
    const validA = dA && dA.isValid()
    const validB = dB && dB.isValid()
    if (validA && validB) {
      const dateDiff = dA.valueOf() - dB.valueOf()
      if (dateDiff !== 0) return dateDiff
    } else if (validA && !validB) return -1
    else if (!validA && validB) return 1

    const nameA = String(a?.building_name || '').toLowerCase()
    const nameB = String(b?.building_name || '').toLowerCase()
    return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
  })
  return list
}
