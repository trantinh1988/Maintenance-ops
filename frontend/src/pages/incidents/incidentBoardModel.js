import dayjs from 'dayjs'
import { labelIncidentStatus } from '../../constants/incidentRepairLabels'
import { formatDateTime } from './utils'

export const incidentStatusKey = (status) => {
  if (status === 'transferred') return 'pending'
  return status || 'open'
}

export const isIncidentActive = (status) => incidentStatusKey(status) === 'in_progress'

const BUILDING_STATUS_ORDER = [
  { key: 'open', label: 'Ghi nhận', color: 'error' },
  { key: 'pending', label: 'Chờ thực hiện', color: 'warning' },
  { key: 'in_progress', label: 'Đang làm', color: 'processing' },
  { key: 'resolved', label: 'Hoàn thành', color: 'success' },
]

export const buildingStatusBadges = (items = []) => {
  const counts = { open: 0, pending: 0, in_progress: 0, resolved: 0 }
  items.forEach((item) => {
    const key = incidentStatusKey(item.status)
    if (counts[key] != null) counts[key] += 1
  })
  const badges = BUILDING_STATUS_ORDER
    .filter((entry) => counts[entry.key] > 0)
    .map((entry) => ({ ...entry, count: counts[entry.key] }))
  if (!badges.length) {
    return {
      rank: BUILDING_STATUS_ORDER.length,
      badges: [{ key: 'idle', label: 'Không có sự cố đang xử lý', color: 'default', count: 0 }],
    }
  }
  return {
    rank: BUILDING_STATUS_ORDER.findIndex((entry) => entry.key === badges[0].key),
    badges,
  }
}

export const incidentToneLabel = (tone) => {
  if (tone === 'past') return 'Hoàn thành trước'
  return labelIncidentStatus(tone) || tone || ''
}

const reportedValue = (record) => {
  if (!record?.reported_at) return 0
  const t = dayjs(record.reported_at).valueOf()
  return Number.isFinite(t) ? t : 0
}

const latestReportedAt = (items = [], statusKey = null) => {
  const pool = statusKey
    ? items.filter((item) => incidentStatusKey(item.status) === statusKey)
    : items
  const source = pool.length ? pool : items
  return source.reduce((max, item) => Math.max(max, reportedValue(item)), 0)
}

const timeValue = (value) => {
  if (!value) return Number.POSITIVE_INFINITY
  const t = dayjs(value).valueOf()
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY
}

const incidentTime = (record) => timeValue(record?.reported_at || record?.execution_start || record?.created_at)

const compareChronological = (a, b) => {
  const byDate = incidentTime(a) - incidentTime(b)
  if (byDate !== 0) return byDate
  return (Number(a.id) || 0) - (Number(b.id) || 0)
}

export const buildingKeyOf = (record) => (
  record?.building != null ? `id:${record.building}` : `name:${record?.building_name || 'none'}`
)

const decorateIncidents = (items) => {
  const sorted = [...items].sort(compareChronological)
  const active = sorted.filter((item) => isIncidentActive(item.status))
  return sorted.map((item, index) => {
    const key = incidentStatusKey(item.status)
    let tone = key
    if (key === 'resolved' || key === 'closed') {
      const beforeActive = active.some((current) => compareChronological(item, current) < 0)
      const hasLater = index < sorted.length - 1
      if (beforeActive || hasLater) tone = 'past'
    }
    return { ...item, tone }
  })
}

export const mergeVisibleIncidents = (visible = [], rounds = []) => {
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

export const formatIncidentRange = (record) => {
  const startAt = record?.execution_start && dayjs(record.execution_start).isValid()
    ? dayjs(record.execution_start)
    : null
  const endAt = record?.execution_end && dayjs(record.execution_end).isValid()
    ? dayjs(record.execution_end)
    : null
  if (startAt && endAt) {
    const endLabel = startAt.isSame(endAt, 'day')
      ? endAt.format('HH:mm')
      : endAt.format('DD/MM/YYYY HH:mm')
    return `${startAt.format('DD/MM/YYYY HH:mm')} → ${endLabel}`
  }
  if (startAt) return startAt.format('DD/MM/YYYY HH:mm')
  return formatDateTime(record?.reported_at)
}

const uniqueTexts = (values) => [...new Set(values.filter(Boolean))]

export const assigneeNames = (record) => (
  Array.isArray(record?.assignee_names) ? record.assignee_names.filter(Boolean) : []
)

export const leaderName = (record) => record?.leader_name || record?.current_handler_name || ''

export const activeIncidentHeadline = (jobs = []) => {
  if (!jobs.length) return null
  const leaders = uniqueTexts(jobs.map((job) => leaderName(job.record)))
  const executors = uniqueTexts(jobs.flatMap((job) => assigneeNames(job.record)))
  return {
    systems: uniqueTexts(jobs.map((job) => job.systemName)).join(', '),
    range: uniqueTexts(jobs.map((job) => formatIncidentRange(job.record))).join(' · '),
    leader: leaders.join(', ') || 'Chưa ghi',
    executors: executors.join(', ') || 'Chưa ghi',
    jobs,
  }
}

export const groupIncidentBoard = (records = [], roundRecords = []) => {
  const source = mergeVisibleIncidents(records, roundRecords)
  const buildings = new Map()

  source.forEach((record) => {
    const buildingKey = buildingKeyOf(record)
    if (!buildings.has(buildingKey)) {
      buildings.set(buildingKey, {
        key: buildingKey,
        buildingName: record.building_name || 'Công trình',
        systems: new Map(),
      })
    }
    const building = buildings.get(buildingKey)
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
      const items = decorateIncidents(system.items)
      return {
        ...system,
        items,
        activeCount: items.filter((item) => isIncidentActive(item.status)).length,
      }
    })
    systems.sort((a, b) => {
      const viewA = buildingStatusBadges(a.items)
      const viewB = buildingStatusBadges(b.items)
      if (viewA.rank !== viewB.rank) return viewA.rank - viewB.rank
      const timeA = latestReportedAt(a.items, viewA.badges[0]?.key === 'idle' ? null : viewA.badges[0]?.key)
      const timeB = latestReportedAt(b.items, viewB.badges[0]?.key === 'idle' ? null : viewB.badges[0]?.key)
      if (timeA !== timeB) return timeB - timeA
      return a.systemName.localeCompare(b.systemName, 'vi')
    })

    const allItems = systems.flatMap((system) => system.items)
    const statusView = buildingStatusBadges(allItems)
    const priorityKey = statusView.badges[0]?.key
    const reportedSort = latestReportedAt(allItems, priorityKey === 'idle' ? null : priorityKey)
    const activeItems = allItems.filter((item) => isIncidentActive(item.status))
    const activeJobs = systems.flatMap((system) => (
      system.items
        .filter((item) => isIncidentActive(item.status))
        .map((record) => ({ record, systemName: system.systemName }))
    ))
    const latestActive = [...activeItems].sort((a, b) => incidentTime(b) - incidentTime(a))[0] || null

    return {
      key: building.key,
      buildingName: building.buildingName,
      systems,
      taskCount: allItems.length,
      activeCount: activeItems.length,
      hasActive: activeItems.length > 0,
      statusRank: statusView.rank,
      statusBadges: statusView.badges,
      reportedSort,
      latestActiveTime: latestActive ? incidentTime(latestActive) : 0,
      headline: activeIncidentHeadline(activeJobs),
    }
  })

  list.sort((a, b) => {
    if (a.statusRank !== b.statusRank) return a.statusRank - b.statusRank
    if (a.reportedSort !== b.reportedSort) return b.reportedSort - a.reportedSort
    return a.buildingName.localeCompare(b.buildingName, 'vi')
  })

  return list
}

const CLOSED_INCIDENT = ['resolved', 'closed']

/** Nhãn hạn xử lý: đang mở → "Quá 5 giờ" / "Còn 3 giờ"; đã xong → "Đúng hạn" / "Trễ" */
export const describeIncidentDeadline = (record) => {
  const deadline = record?.deadline ? dayjs(record.deadline) : null
  if (!deadline || !deadline.isValid()) return null
  const title = `Hạn: ${deadline.format('DD/MM/YYYY HH:mm')}`
  if (CLOSED_INCIDENT.includes(record.status)) {
    const doneAt = record.resolved_at ? dayjs(record.resolved_at) : null
    if (!doneAt?.isValid()) return null
    return doneAt.isAfter(deadline)
      ? { text: 'Xong trễ', tone: 'warning', title }
      : { text: 'Xong đúng hạn', tone: 'success', title }
  }
  const diffH = deadline.diff(dayjs(), 'hour', true)
  const abs = Math.abs(diffH)
  const span = abs < 24 ? `${Math.max(1, Math.round(abs))} giờ` : `${Math.round(abs / 24)} ngày`
  if (diffH < 0) return { text: `Quá ${span}`, tone: 'danger', title }
  return { text: `Còn ${span}`, tone: diffH < 4 ? 'warning' : 'neutral', title }
}

/* ── Bố cục Danh sách + ma trận (IncidentSiteBoard) — chỉ hiển thị, dựa trên groupIncidentBoard ── */

/** Sự cố chưa xong: Ghi nhận / Chờ thực hiện / Đang làm */
export const OPEN_INCIDENT_KEYS = ['open', 'pending', 'in_progress']
export const isIncidentOpen = (record) => OPEN_INCIDENT_KEYS.includes(incidentStatusKey(record?.status))

/** Mức nặng của tông (để chọn tông đại diện): Ghi nhận > Chờ > Đang làm > xong */
const TONE_RANK = { open: 0, pending: 1, in_progress: 2, resolved: 3, past: 4, closed: 5 }
export const incidentToneOf = (record) => record?.tone || incidentStatusKey(record?.status)
const worstTone = (items) => items
  .map(incidentToneOf)
  .sort((a, b) => (TONE_RANK[a] ?? 9) - (TONE_RANK[b] ?? 9))[0] || 'resolved'

/** Tông hiện tại của một hệ: tông nặng nhất trong các phiếu chưa xong, không thì của phiếu mới nhất */
export const systemIncidentTone = (system) => {
  const open = system.items.filter(isIncidentOpen)
  if (open.length) return worstTone(open)
  const last = system.items[system.items.length - 1]
  return last ? incidentToneOf(last) : 'resolved'
}

const incidentDay = (record) => {
  const raw = record?.reported_at || record?.execution_start || record?.created_at
  const d = raw ? dayjs(raw) : null
  return d && d.isValid() ? d : null
}

const MAX_MONTH_SPAN = 24

/**
 * Ma trận Hệ thống × Tháng (theo ngày báo) của một công trình.
 * Cột = các tháng liền nhau từ tháng sớm nhất tới muộn nhất có sự cố (thấy được tháng không có sự cố);
 * khoảng > 24 tháng thì chỉ các tháng có sự cố. Thêm "Chưa có ngày" nếu có phiếu thiếu ngày.
 */
export const buildIncidentSiteMatrix = (building) => {
  const months = new Set()
  let hasNoDate = false
  building.systems.forEach((system) => system.items.forEach((item) => {
    const d = incidentDay(item)
    if (d) months.add(d.format('YYYY-MM'))
    else hasNoDate = true
  }))
  let keys = [...months].sort()
  if (keys.length > 1) {
    const first = dayjs(`${keys[0]}-01`)
    const last = dayjs(`${keys[keys.length - 1]}-01`)
    const span = last.diff(first, 'month')
    if (span < MAX_MONTH_SPAN) {
      keys = Array.from({ length: span + 1 }, (_, i) => first.add(i, 'month').format('YYYY-MM'))
    }
  }
  const multiYear = new Set(keys.map((k) => k.slice(0, 4))).size > 1
  const nowKey = dayjs().format('YYYY-MM')
  const columns = keys.map((key) => {
    const d = dayjs(`${key}-01`)
    return {
      key,
      label: multiYear ? `T${d.month() + 1}/${d.format('YY')}` : `Tháng ${d.month() + 1}`,
      isCurrent: key === nowKey,
    }
  })
  if (hasNoDate) columns.push({ key: 'none', label: 'Chưa có ngày' })
  const rows = building.systems.map((system) => {
    const cells = {}
    system.items.forEach((item) => {
      const d = incidentDay(item)
      const key = d ? d.format('YYYY-MM') : 'none'
      ;(cells[key] = cells[key] || []).push(item)
    })
    return {
      key: system.key,
      systemName: system.systemName,
      openCount: system.items.filter(isIncidentOpen).length,
      total: system.items.length,
      cells,
    }
  })
  return { columns, rows }
}

/** Ngày ngắn trên ô ma trận (ngày báo) */
export const shortIncidentDate = (record) => {
  const d = incidentDay(record)
  return d ? d.format('DD/MM') : '—'
}
