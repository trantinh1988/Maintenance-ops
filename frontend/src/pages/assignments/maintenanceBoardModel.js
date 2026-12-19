import dayjs from 'dayjs'
import { maintenanceStep } from './maintenanceQueueModel'

export const taskStatusKey = (status) => {
  if (status === 'active' || status === 'in_progress') return 'in_progress'
  if (status === 'completed') return 'completed'
  if (status === 'pending') return 'pending'
  return status || 'pending'
}

export const isTaskActive = (status) => taskStatusKey(status) === 'in_progress'

export const taskStatusLabel = (status) => {
  const key = taskStatusKey(status)
  if (key === 'in_progress') return 'Đang làm'
  if (key === 'completed') return 'Hoàn thành'
  if (key === 'pending') return 'Chờ thực hiện'
  return status || 'Chờ thực hiện'
}

/**
 * Tông theo 4 bước của việc chưa xong (cùng `maintenanceStep` của hàng đợi / Danh sách / thẻ bước):
 * scheduled = Lên lịch (lưới chưa có người) · staffed = Có người làm (chưa tới ngày) · in_progress = Đang làm.
 * Việc đã xong: completed (gần nhất) / past (hoàn thành trước).
 */
export const STEP_TONES = ['scheduled', 'staffed', 'in_progress']
export const STEP_TONE_LABEL = { scheduled: 'Lên lịch', staffed: 'Có người làm', in_progress: 'Đang làm' }

export const stepToneOf = (record) => {
  if (!isTaskActive(record?.status)) return taskStatusKey(record?.status)
  return STEP_TONES[Math.min(maintenanceStep(record), 2)] || 'scheduled'
}

export const roundToneLabel = (tone) => {
  if (tone === 'past') return 'Hoàn thành trước'
  if (STEP_TONE_LABEL[tone]) return STEP_TONE_LABEL[tone]
  return taskStatusLabel(tone)
}

/** Đếm việc chưa xong theo bước → «Đang làm · 1 · Lên lịch · 2» (bước sau trước) */
export const stepCountsOf = (items = []) => {
  const counts = { scheduled: 0, staffed: 0, in_progress: 0 }
  items.forEach((item) => {
    const tone = item.roundTone || stepToneOf(item)
    if (counts[tone] != null) counts[tone] += 1
  })
  return counts
}

export const stepSummary = (counts) => ['in_progress', 'staffed', 'scheduled']
  .filter((tone) => counts[tone] > 0)
  .map((tone) => `${STEP_TONE_LABEL[tone]} · ${counts[tone]}`)
  .join(' · ')

/** Bước «nặng» nhất để tô màu nhóm: đi xa nhất trong quy trình */
export const leadStepTone = (counts) => ['in_progress', 'staffed', 'scheduled'].find((tone) => counts[tone] > 0) || null

const buildingKeyOf = (record) => (
  record?.building != null ? `id:${record.building}` : `name:${record?.building_name || 'none'}`
)

const compareByDate = (a, b) => {
  const byDate = timeValue(a.execution_date) - timeValue(b.execution_date)
  if (byDate !== 0) return byDate
  const byDot = dotValue(a.so_thu_tu_dot) - dotValue(b.so_thu_tu_dot)
  if (byDot !== 0) return byDot
  return (Number(a.id) || 0) - (Number(b.id) || 0)
}

/**
 * Hợp đồng mới bắt đầu khi số đợt giảm trong khi ngày thực hiện vẫn tiến về sau.
 * Trang Bảo trì chỉ giữ kỳ hợp đồng mới; kỳ cũ xem ở Lịch sử bảo trì.
 */
const decorateRounds = (items) => {
  const sorted = [...items].sort(compareByDate)
  const segmentOf = []
  let segment = 0
  let peakDot = null
  sorted.forEach((item) => {
    const dot = dotValue(item.so_thu_tu_dot)
    const hasDot = Number.isFinite(dot)
    if (hasDot && peakDot != null && dot < peakDot) {
      segment += 1
      peakDot = dot
    } else if (hasDot && (peakDot == null || dot > peakDot)) {
      peakDot = dot
    }
    segmentOf.push(segment)
  })
  const currentItems = sorted.filter((_, index) => segmentOf[index] === segment)
  const active = currentItems.filter((item) => isTaskActive(item.status))
  return currentItems.map((item) => {
    const key = taskStatusKey(item.status)
    let roundTone = key === 'in_progress' ? stepToneOf(item) : key
    if (key === 'completed') {
      const beforeActive = active.some((current) => compareByDate(item, current) < 0)
      const hasLater = currentItems.some((current) => compareByDate(item, current) < 0)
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

/** Ngày giờ ngắn cho dòng chip: cùng ngày thì bỏ năm và mũi tên dài. */
export const compactTaskRange = (record) => {
  const start = record?.execution_date && dayjs(record.execution_date).isValid()
    ? dayjs(record.execution_date)
    : null
  const end = record?.end_date && dayjs(record.end_date).isValid()
    ? dayjs(record.end_date)
    : null
  if (start && end && start.isSame(end, 'day')) {
    return `${start.format('DD/MM')} · ${start.format('HH:mm')}–${end.format('HH:mm')}`
  }
  if (start && end) return `${start.format('DD/MM HH:mm')} → ${end.format('DD/MM HH:mm')}`
  if (start) return start.format('DD/MM HH:mm')
  if (end) return end.format('DD/MM HH:mm')
  return ''
}

const peopleSignature = (record) => {
  const leader = (record?.leader_name || '').trim()
  const executors = uniqueTexts(executorNames(record))
  return `${leader}|${executors.join(',')}`
}

const formatPeopleLine = (record) => {
  const leader = (record?.leader_name || '').trim()
  const execText = formatPeople(uniqueTexts(executorNames(record)))
  if (leader && execText && leader === execText) return leader
  if (leader && execText) return `Phụ trách ${leader} · Thực hiện ${execText}`
  return leader || (execText ? `Thực hiện ${execText}` : '')
}

/** Chip từng hệ đang làm. Ngày và người chỉ viết một lần khi mọi hệ trùng nhau. */
export const activeHeadline = (jobs = []) => {
  if (!jobs.length) return null
  const ranges = jobs.map((job) => compactTaskRange(job.record))
  const peopleKeys = jobs.map((job) => peopleSignature(job.record))
  const sharedRange = uniqueTexts(ranges).length <= 1 ? (ranges.find(Boolean) || '') : ''
  const sharedPeople = uniqueTexts(peopleKeys).length <= 1
    ? formatPeopleLine(jobs[0].record)
    : ''
  const tones = uniqueTexts(jobs.map((job) => job.tone))
  const mixedSteps = tones.length > 1
  const chips = jobs.map((job) => {
    const parts = [job.systemName, formatRoundLabel(job.record)]
    if (mixedSteps && job.tone) parts.push(roundToneLabel(job.tone))
    if (!sharedRange) {
      const range = compactTaskRange(job.record)
      if (range) parts.push(range)
    }
    if (!sharedPeople) {
      const people = formatPeopleLine(job.record)
      if (people) parts.push(people)
    }
    return {
      key: job.record?.id ?? `${job.systemName}-${formatRoundLabel(job.record)}`,
      label: parts.filter(Boolean).join(' · '),
    }
  })
  return {
    chips,
    meta: [sharedRange, sharedPeople].filter(Boolean).join(' · '),
    jobs,
    // Tên khối: cùng một bước → tên bước; nhiều bước → «Chưa hoàn thành»
    label: mixedSteps ? 'Chưa hoàn thành' : roundToneLabel(tones[0] || 'in_progress'),
    tone: mixedSteps ? (['in_progress', 'staffed', 'scheduled'].find((t) => tones.includes(t)) || 'in_progress') : (tones[0] || 'in_progress'),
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
    }).filter((system) => system.items.length > 0)
    systems.sort((a, b) => {
      const aActive = a.activeCount > 0
      const bActive = b.activeCount > 0
      if (aActive !== bActive) return aActive ? -1 : 1
      return a.systemName.localeCompare(b.systemName, 'vi')
    })

    const allItems = systems.flatMap((system) => system.items)
    const activeItems = allItems.filter((item) => isTaskActive(item.status))
    const stepCounts = stepCountsOf(activeItems)
    const idleKeys = new Set(allItems.map((item) => taskStatusKey(item.status)))
    let idleLabel = 'Không có việc đang làm'
    if (idleKeys.has('pending') && idleKeys.has('completed')) idleLabel = 'Chờ thực hiện · Hoàn thành'
    else if (idleKeys.has('pending')) idleLabel = 'Chờ thực hiện'
    else if (idleKeys.has('completed')) idleLabel = 'Hoàn thành'
    const activeJobs = systems.flatMap((system) => (
      system.items
        .filter((item) => isTaskActive(item.status))
        .map((record) => ({ record, systemName: system.systemName, tone: record.roundTone || stepToneOf(record) }))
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
      // activeCount / hasActive = việc chưa xong (mọi bước); bước của từng việc ở stepCounts
      activeCount: activeItems.length,
      hasActive: activeItems.length > 0,
      stepCounts,
      stepLabel: stepSummary(stepCounts),
      stepTone: leadStepTone(stepCounts),
      workingCount: stepCounts.in_progress,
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

  return list.filter((building) => building.systems.length > 0)
}

/* ── Bố cục Danh sách + chi tiết (MaintenanceSiteBoard) — chỉ hiển thị, dựa trên groupMaintenanceBoard ── */

/** Tông hiện tại của một hệ: đang làm nếu có việc đang làm, không thì tông của mốc mới nhất */
export const systemCurrentTone = (system) => {
  if (system.activeCount > 0) return leadStepTone(stepCountsOf(system.items.filter((i) => isTaskActive(i.status)))) || 'in_progress'
  const last = system.items[system.items.length - 1]
  return last ? (last.roundTone || taskStatusKey(last.status)) : 'pending'
}

/**
 * Ma trận Hệ thống × Đợt của một công trình (kỳ hợp đồng hiện tại — items đã qua decorateRounds).
 * Cột = các số đợt có việc (tăng dần) + "Chưa gắn đợt" nếu có; một ô có thể có nhiều việc.
 */
export const buildSiteMatrix = (building) => {
  const dots = new Set()
  let hasNoDot = false
  building.systems.forEach((system) => system.items.forEach((item) => {
    const dot = dotValue(item.so_thu_tu_dot)
    if (Number.isFinite(dot)) dots.add(dot)
    else hasNoDot = true
  }))
  const columns = [...dots].sort((a, b) => a - b).map((dot) => ({ key: `d${dot}`, label: `Đợt ${dot}` }))
  if (hasNoDot) columns.push({ key: 'none', label: 'Chưa gắn đợt' })
  const rows = building.systems.map((system) => {
    const cells = {}
    system.items.forEach((item) => {
      const dot = dotValue(item.so_thu_tu_dot)
      const key = Number.isFinite(dot) ? `d${dot}` : 'none'
      ;(cells[key] = cells[key] || []).push(item)
    })
    const counts = stepCountsOf(system.items.filter((i) => isTaskActive(i.status)))
    return {
      key: system.key,
      systemName: system.systemName,
      activeCount: system.activeCount,
      stepLabel: stepSummary(counts),
      cells,
    }
  })
  return { columns, rows }
}

/** Ngày ngắn trên ô ma trận */
export const shortTaskDate = (record) => {
  const d = record?.execution_date && dayjs(record.execution_date).isValid() ? dayjs(record.execution_date) : null
  return d ? d.format('DD/MM') : '—'
}
