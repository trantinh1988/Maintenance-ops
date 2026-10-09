import dayjs from 'dayjs'

export const taskStatusKey = (status) => {
  if (status === 'active' || status === 'in_progress') return 'in_progress'
  if (status === 'completed') return 'completed'
  if (status === 'pending') return 'pending'
  return status || 'pending'
}

export const isTaskActive = (status) => taskStatusKey(status) === 'in_progress'

export const taskStatusLabel = (status) => {
  const key = taskStatusKey(status)
  if (key === 'in_progress') return 'Đang bảo trì'
  if (key === 'completed') return 'Hoàn thành'
  if (key === 'pending') return 'Chưa làm'
  return status || 'Chưa làm'
}

export const roundToneLabel = (tone) => {
  if (tone === 'past') return 'Đã bảo trì'
  return taskStatusLabel(tone)
}

const buildingKeyOf = (record) => (
  record?.building != null ? `id:${record.building}` : `name:${record?.building_name || 'none'}`
)

const decorateRounds = (items) => {
  const sorted = [...items].sort(compareChronological)
  const active = sorted.filter((item) => isTaskActive(item.status))
  return sorted.map((item, index) => {
    const key = taskStatusKey(item.status)
    let roundTone = key
    if (key === 'completed') {
      const beforeActive = active.some((current) => compareChronological(item, current) < 0)
      const hasLater = index < sorted.length - 1
      if (beforeActive || hasLater) roundTone = 'past'
    }
    return { ...item, roundTone }
  })
}

/** Giữ công trình của danh sách đang lọc, gắn thêm mọi đợt của các công trình đó. */
export const mergeVisibleRounds = (visible = [], rounds = []) => {
  if (!rounds.length) return visible
  const keys = new Set(visible.map(buildingKeyOf))
  const byId = new Map()
  rounds.forEach((record) => {
    if (!keys.has(buildingKeyOf(record)) || record?.id == null) return
    byId.set(record.id, record)
  })
  visible.forEach((record) => {
    if (record?.id == null) return
    byId.set(record.id, record)
  })
  return byId.size ? Array.from(byId.values()) : visible
}

const timeValue = (value) => {
  if (!value) return Number.POSITIVE_INFINITY
  const t = dayjs(value).valueOf()
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY
}

const dotValue = (value) => {
  if (value === null || value === undefined || value === '') return Number.POSITIVE_INFINITY
  const n = Number(value)
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY
}

const compareChronological = (a, b) => {
  const byDot = dotValue(a.so_thu_tu_dot) - dotValue(b.so_thu_tu_dot)
  if (byDot !== 0) return byDot
  const byDate = timeValue(a.execution_date) - timeValue(b.execution_date)
  if (byDate !== 0) return byDate
  return (Number(a.id) || 0) - (Number(b.id) || 0)
}

export const formatTaskRange = (record) => {
  const start = record?.execution_date && dayjs(record.execution_date).isValid()
    ? dayjs(record.execution_date).format('DD/MM/YYYY HH:mm')
    : ''
  const end = record?.end_date && dayjs(record.end_date).isValid()
    ? dayjs(record.end_date).format('DD/MM/YYYY HH:mm')
    : ''
  if (start && end) return `${start} → ${end}`
  return start || end || 'Chưa có ngày'
}

export const executorNames = (record) => (
  (record?.assignments || []).map((item) => item?.user_name).filter(Boolean)
)

export const formatPeople = (names) => {
  if (!names?.length) return ''
  if (names.length <= 2) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

export const formatRoundLabel = (record) => (
  record?.so_thu_tu_dot != null && record.so_thu_tu_dot !== ''
    ? `Đợt ${record.so_thu_tu_dot}`
    : 'Chưa gắn đợt'
)

const uniqueTexts = (values) => [...new Set(values.filter(Boolean))]

/** Tiêu đề công trình đang bảo trì: mọi hệ đang làm, rồi ngày và người. */
export const activeHeadline = (jobs = []) => {
  if (!jobs.length) return null
  const leaders = uniqueTexts(jobs.map((job) => job.record.leader_name))
  const executors = uniqueTexts(jobs.flatMap((job) => executorNames(job.record)))
  return {
    systems: jobs.map((job) => `${job.systemName} ${formatRoundLabel(job.record)}`).join(', '),
    range: uniqueTexts(jobs.map((job) => formatTaskRange(job.record))).join(' · '),
    leader: leaders.join(', ') || 'Chưa ghi',
    executors: executors.join(', ') || 'Chưa ghi',
    jobs,
  }
}

const latestActive = (items) => {
  const active = items.filter((item) => isTaskActive(item.status))
  if (!active.length) return null
  return [...active].sort((a, b) => {
    const ta = timeValue(a.execution_date)
    const tb = timeValue(b.execution_date)
    if (ta !== tb) {
      if (!Number.isFinite(ta)) return 1
      if (!Number.isFinite(tb)) return -1
      return tb - ta
    }
    return compareChronological(b, a)
  })[0]
}

export const groupMaintenanceBoard = (records = [], roundRecords = []) => {
  const source = mergeVisibleRounds(records, roundRecords)
  const buildings = new Map()

  source.forEach((record) => {
    const buildingKey = record.building != null ? `id:${record.building}` : `name:${record.building_name || 'none'}`
    if (!buildings.has(buildingKey)) {
      buildings.set(buildingKey, {
        key: buildingKey,
        buildingName: record.building_name || 'Công trình',
        zoneName: record.zone_name || '',
        categoryName: record.category_name || '',
        systems: new Map(),
      })
    }
    const building = buildings.get(buildingKey)
    if (!building.zoneName && record.zone_name) building.zoneName = record.zone_name
    if (!building.categoryName && record.category_name) building.categoryName = record.category_name
    if (record.building_name) building.buildingName = record.building_name

    const systemKey = record.system_type != null
      ? `id:${record.system_type}`
      : `name:${record.system_type_name || '__none__'}`
    if (!building.systems.has(systemKey)) {
      building.systems.set(systemKey, {
        key: `${buildingKey}:${systemKey}`,
        systemName: (record.system_type_name || '').trim() || 'Chưa gắn hệ',
        items: [],
      })
    }
    const system = building.systems.get(systemKey)
    if (record.system_type_name) system.systemName = record.system_type_name
    system.items.push(record)
  })

  const list = Array.from(buildings.values()).map((building) => {
    const systems = Array.from(building.systems.values()).map((system) => {
      const items = decorateRounds(system.items)
      return {
        ...system,
        items,
        activeCount: items.filter((item) => isTaskActive(item.status)).length,
      }
    })
    systems.sort((a, b) => {
      const aActive = a.activeCount > 0
      const bActive = b.activeCount > 0
      if (aActive !== bActive) return aActive ? -1 : 1
      return a.systemName.localeCompare(b.systemName, 'vi')
    })

    const allItems = systems.flatMap((system) => system.items)
    const activeItems = allItems.filter((item) => isTaskActive(item.status))
    const idleKeys = new Set(allItems.map((item) => taskStatusKey(item.status)))
    let idleLabel = 'Không có việc đang làm'
    if (idleKeys.has('pending') && idleKeys.has('completed')) idleLabel = 'Chưa làm · Hoàn thành'
    else if (idleKeys.has('pending')) idleLabel = 'Chưa làm'
    else if (idleKeys.has('completed')) idleLabel = 'Hoàn thành'
    const activeJobs = systems.flatMap((system) => (
      system.items
        .filter((item) => isTaskActive(item.status))
        .map((record) => ({ record, systemName: system.systemName }))
    ))
    let spotlight = null
    systems.forEach((system) => {
      const current = latestActive(system.items)
      if (!current) return
      if (!spotlight || timeValue(current.execution_date) > timeValue(spotlight.record.execution_date)) {
        const index = system.items.findIndex((item) => item.id === current.id)
        spotlight = {
          record: current,
          previous: index > 0 ? system.items[index - 1] : null,
          systemName: system.systemName,
        }
      }
    })

    return {
      key: building.key,
      buildingName: building.buildingName,
      zoneName: building.zoneName,
      categoryName: building.categoryName,
      systems,
      taskCount: allItems.length,
      activeCount: activeItems.length,
      hasActive: activeItems.length > 0,
      idleLabel,
      spotlight,
      headline: activeHeadline(activeJobs),
    }
  })

  list.sort((a, b) => {
    if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1
    if (a.hasActive && b.hasActive) {
      const ta = timeValue(a.spotlight?.record?.execution_date)
      const tb = timeValue(b.spotlight?.record?.execution_date)
      if (ta !== tb) {
        if (!Number.isFinite(ta)) return 1
        if (!Number.isFinite(tb)) return -1
        return tb - ta
      }
    }
    return a.buildingName.localeCompare(b.buildingName, 'vi')
  })

  return list
}
