import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { DatePicker, Empty, Input, Select, Segmented, Spin } from 'antd'
import dayjs from 'dayjs'
import { useAuthStore } from '../../store/authStore'
import { hasPermission } from '../../utils/permissions'
import useIsMobile from '../../hooks/useIsMobile'
import { fetchStaffTasks, fetchTaskAssignees, fetchWorkPhotoBlob } from './api'
import TaskDetailDrawer from './TaskDetailDrawer'
import {
  ALL_STATUSES,
  DONE_COLUMN_ORDER,
  DONE_JOBS,
  OPEN_STATUSES,
  SOURCE_META,
  SOURCE_ORDER,
  STATUS_FILTERS,
  displayStatus,
} from './constants'
import './tasks.css'

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

function workDates(task) {
  return [...(task.work_dates || [])].filter(Boolean).sort()
}

function anchorDate(task) {
  const dates = workDates(task)
  if (!dates.length) return ''
  const today = dayjs().format('YYYY-MM-DD')
  if (dates.includes(today)) return today
  return dates.find((day) => day > today) || dates[dates.length - 1]
}

function localDay(value) {
  if (!value) return ''
  const parsed = dayjs(value)
  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : ''
}

function isPastDue(task, todayKey) {
  const due = localDay(task.due_at)
  if (due) return due < todayKey
  const dates = workDates(task)
  return dates.length > 0 && dates[dates.length - 1] < todayKey
}

function periodOverlaps(task, from, to) {
  const start = localDay(task.start_at)
  const due = localDay(task.due_at)
  if (!due || due < from) return false
  if (start && start > to) return false
  return true
}

function startOfWeek(anchor) {
  const date = dayjs(anchor).startOf('day')
  return date.subtract((date.day() + 6) % 7, 'day')
}

function columnKey(task) {
  const todayKey = dayjs().format('YYYY-MM-DD')
  const dates = workDates(task)
  const open = task.status === 'assigned' || task.status === 'in_progress'
  if (dates.includes(todayKey)) return 'today'
  const from = startOfWeek(dayjs()).format('YYYY-MM-DD')
  const to = dayjs(from).add(6, 'day').format('YYYY-MM-DD')
  const weekDay = dates.find((day) => day >= todayKey && day <= to) || dates.find((day) => day >= from && day <= to)
  if (weekDay) return weekDay === todayKey ? 'today' : weekDay
  if (open && isPastDue(task, todayKey)) return 'overdue'
  if (open && periodOverlaps(task, from, to)) return 'unstaffed'
  const anchor = anchorDate(task)
  if (!anchor) return 'unscheduled'
  const today = dayjs().startOf('day')
  const day = dayjs(anchor).startOf('day')
  if (day.isBefore(today, 'day')) return open ? 'overdue' : 'past'
  if (day.isSame(today, 'day')) return 'today'
  if (day.diff(today, 'day') <= 7) return anchor
  return 'later'
}

function weekRange(anchor) {
  const from = startOfWeek(anchor)
  const to = from.add(6, 'day')
  const current = from.isSame(startOfWeek(dayjs()), 'day')
  return {
    from: from.format('YYYY-MM-DD'),
    to: to.format('YYYY-MM-DD'),
    current,
    label: `${from.format('DD/MM')} – ${to.format('DD/MM')}`,
  }
}

function buildTimeline(tasks, range) {
  const todayKey = dayjs().format('YYYY-MM-DD')
  const from = range?.from || startOfWeek(dayjs()).format('YYYY-MM-DD')
  const to = range?.to || dayjs(from).add(6, 'day').format('YYYY-MM-DD')
  const current = todayKey >= from && todayKey <= to
  const siteMap = new Map()

  tasks.forEach((task) => {
    const dates = workDates(task)
    const open = task.status === 'assigned' || task.status === 'in_progress'
    const slots = new Set()
    let inWeek = false
    dates.forEach((day) => {
      if (day < from || day > to) return
      inWeek = true
      slots.add(day === todayKey ? 'today' : day)
    })
    const pastDue = open && isPastDue(task, todayKey)
    if (!inWeek && current && pastDue) slots.add('overdue')
    else if (!inWeek && open && !pastDue && periodOverlaps(task, from, to)) slots.add('unstaffed')
    else if (!inWeek && current && !dates.length) slots.add('unscheduled')
    if (!slots.size) return
    const name = siteName(task)
    const lane = siteMap.get(name) || { name, jobs: [] }
    lane.jobs.push({ task, slots })
    siteMap.set(name, lane)
  })

  const hasSlot = (key) => {
    for (const lane of siteMap.values()) {
      if (lane.jobs.some((job) => job.slots.has(key))) return true
    }
    return false
  }
  const days = []
  if (current && hasSlot('overdue')) days.push({ key: 'overdue', title: 'Quá hạn' })
  for (let offset = 0; offset < 7; offset += 1) {
    const date = dayjs(from).add(offset, 'day')
    const key = date.format('YYYY-MM-DD')
    const isToday = key === todayKey
    days.push({ key: isToday ? 'today' : key, title: isToday ? 'Hôm nay' : WEEKDAYS[date.day()] })
  }
  if (hasSlot('unstaffed')) days.push({ key: 'unstaffed', title: 'Chưa phân công' })
  if (current && hasSlot('unscheduled')) days.push({ key: 'unscheduled', title: 'Chưa xếp ngày' })

  const sites = [...siteMap.values()].map((lane) => ({
    ...lane,
    systems: siteSystemLine(lane.jobs),
    jobs: [...lane.jobs].sort((a, b) => {
      const ai = days.findIndex((day) => a.slots.has(day.key))
      const bi = days.findIndex((day) => b.slots.has(day.key))
      if (ai !== bi) return ai - bi
      return (a.task.title || '').localeCompare(b.task.title || '', 'vi')
    }),
  })).sort((a, b) => {
    const ai = days.findIndex((day) => a.jobs.some((job) => job.slots.has(day.key)))
    const bi = days.findIndex((day) => b.jobs.some((job) => job.slots.has(day.key)))
    if (ai !== bi) return ai - bi
    return a.name.localeCompare(b.name, 'vi')
  })

  return { days, sites, todayKey }
}

function closedWhen(task) {
  const raw = closedStamp(task)
  if (!raw) return task.status === 'handed_over' ? 'Đã bàn giao' : 'Đã xong'
  const at = dayjs(raw)
  const today = dayjs().startOf('day')
  if (at.isSame(today, 'day')) return `Hôm nay ${at.format('HH:mm')}`
  if (at.isSame(today.subtract(1, 'day'), 'day')) return `Hôm qua ${at.format('HH:mm')}`
  return at.format('DD/MM HH:mm')
}

function CardThumbs({ previews, extra }) {
  const [urls, setUrls] = useState([])
  useEffect(() => {
    let alive = true
    const created = []
    Promise.all(
      (previews || []).map((item) => fetchWorkPhotoBlob(item.id, 'thumb').then((url) => {
        created.push(url)
        return url
      }).catch(() => '')),
    ).then((next) => {
      if (alive) setUrls(next.filter(Boolean))
      else created.forEach((url) => URL.revokeObjectURL(url))
    })
    return () => {
      alive = false
      created.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [previews])
  if (!urls.length && !extra) return null
  return (
    <div className="task-card__thumbs">
      {urls.map((url) => <img key={url} src={url} alt="" />)}
      {extra > 0 ? <span>+{extra}</span> : null}
    </div>
  )
}

function sortDone(list) {
  return [...list].sort((a, b) => {
    const stamp = (task) => {
      const raw = closedStamp(task)
      return raw ? dayjs(raw).valueOf() : 0
    }
    return stamp(b) - stamp(a)
  })
}

function siteName(task) {
  return (task.site_name || '').trim() || 'Chưa có công trình'
}

function countSites(list) {
  const names = new Set()
  list.forEach((task) => names.add(siteName(task)))
  return names.size
}

function isOpenTask(task) {
  return task?.status === 'assigned' || task?.status === 'in_progress'
}

function matchesQuery(task, query) {
  const needle = query.trim().toLocaleLowerCase('vi')
  if (!needle) return true
  const haystack = [
    task.title,
    task.site_name,
    task.system_name,
    task.assignee_name,
    task.handed_over_to_name,
    task.summary,
    SOURCE_META[task.source_type]?.label,
  ].filter(Boolean).join(' ').toLocaleLowerCase('vi')
  return haystack.includes(needle)
}

function closedStamp(task) {
  if (task.status === 'handed_over') return task.handed_over_at || task.updated_at
  return task.completed_at
}

function applyFocus(list, focus) {
  if (!focus) return list
  if (focus === 'overdue') return list.filter((task) => columnKey(task) === 'overdue')
  if (focus === 'today') return list.filter((task) => columnKey(task) === 'today')
  if (focus === 'progress') return list.filter((task) => task.status === 'in_progress')
  if (focus === 'waiting') return list.filter((task) => task.status === 'assigned')
  if (focus === 'photos') return list.filter((task) => (task.photo_count || 0) > 0)
  if (focus === 'missing-photos') return list.filter((task) => !(task.photo_count > 0))
  if (focus === 'closed-today') {
    const today = dayjs().format('YYYY-MM-DD')
    return list.filter((task) => {
      const stamp = closedStamp(task)
      return stamp && dayjs(stamp).format('YYYY-MM-DD') === today
    })
  }
  return list
}

function groupDoneColumns(list) {
  const extras = []
  const buckets = new Map(DONE_COLUMN_ORDER.map((key) => [key, []]))
  sortDone(list).forEach((task) => {
    const key = task.source_type || 'other'
    if (!buckets.has(key)) {
      buckets.set(key, [])
      extras.push(key)
    }
    buckets.get(key).push(task)
  })
  return [...DONE_COLUMN_ORDER, ...extras].map((key) => {
    const items = buckets.get(key) || []
    const sites = []
    const index = new Map()
    items.forEach((task) => {
      const name = siteName(task)
      let group = index.get(name)
      if (!group) {
        group = { key: name, items: [] }
        index.set(name, group)
        sites.push(group)
      }
      group.items.push(task)
    })
    const meta = SOURCE_META[key] || { label: key, color: '#1677ff', tint: '#f5f5f5' }
    return { key, ...meta, count: items.length, sites }
  })
}

function dayMarker(day) {
  if (day.key === 'overdue') return { mark: 'Quá hạn', bubble: '!' }
  if (day.key === 'later') return { mark: 'Tiếp theo', bubble: '…' }
  if (day.key === 'unstaffed') return { mark: 'Chưa phân công', bubble: '–' }
  if (day.key === 'unscheduled') return { mark: 'Chưa xếp', bubble: '–' }
  if (day.key === 'past') return { mark: 'Đã qua', bubble: '✓' }
  const date = day.key === 'today' ? dayjs() : dayjs(day.key)
  return {
    mark: day.key === 'today' ? 'Hôm nay' : WEEKDAYS[date.day()],
    bubble: date.format('DD'),
    sub: `/${date.format('MM')}`,
  }
}

function dateOnSlot(dates, dayKey) {
  if (!dates?.length || !dayKey) return false
  if (dayKey === 'today') return dates.includes(dayjs().format('YYYY-MM-DD'))
  if (/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return dates.includes(dayKey)
  return false
}

function photoOnSlot(task, dayKey) {
  return dateOnSlot(task.photo_dates, dayKey)
}

function dayDoneOnSlot(task, dayKey) {
  return dateOnSlot(task.done_dates, dayKey)
}

function isExecutorView(task) {
  return task?.viewer_role === 'executor'
}

function pillLabel(task) {
  const title = task.title || SOURCE_META[task.source_type]?.label || 'Việc'
  if (task.source_type === 'maintenance') return title.replace(/^Bảo trì\s*·\s*/, '')
  if (task.source_type === 'project') return title.split('·')[0].trim() || title
  return title
}

function siteSystemLine(jobs) {
  const names = []
  const seen = new Set()
  const add = (label) => {
    String(label || '').split(/[,;+]/).forEach((part) => {
      const text = part.trim()
      const key = text.toLocaleLowerCase('vi')
      if (!text || seen.has(key)) return
      seen.add(key)
      names.push(text)
    })
  }
  let maintenance = false
  jobs.forEach((job) => {
    const task = job.task || job
    if (task.source_type === 'maintenance') {
      maintenance = true
      return
    }
    add(task.system_name)
  })
  if (maintenance) add('Bảo trì')
  return names.join(', ')
}

function nodeColor(jobs, dayKey) {
  if (jobs.length && jobs.every((job) => dayDoneOnSlot(job.task, dayKey))) return '#52c41a'
  if (jobs.some((job) => job.task.status === 'in_progress')) return '#1677ff'
  if (jobs.some((job) => job.task.status === 'assigned')) return '#d48806'
  return '#52c41a'
}

function TimelineBoard({ tasks, range, active, canEdit, onOpen }) {
  const { days, sites } = useMemo(() => buildTimeline(tasks, range), [range, tasks])
  if (!sites.length) {
    return <div className="task-section-empty">Không có việc trong tuần {range?.label}</div>
  }
  return (
    <div className="task-timeline">
      <div className="task-timeline__table" style={{ '--day-count': days.length }}>
        <div className="task-timeline__head">
          <div className="task-timeline__corner">Công trình</div>
          {days.map((day) => {
            const marker = dayMarker(day)
            return (
              <div
                key={day.key}
                className={`task-timeline__day${day.key === 'today' ? ' is-today' : ''}${day.key === 'overdue' ? ' is-overdue' : ''}${day.key === 'unstaffed' ? ' is-unstaffed' : ''}`}
              >
                <span className="task-timeline__mark">{marker.mark}</span>
                <span className="task-timeline__bubble">{marker.bubble}</span>
                {marker.sub ? <span className="task-timeline__sub">{marker.sub}</span> : null}
              </div>
            )
          })}
        </div>
        {sites.map((site) => (
          <div key={site.name} className="task-lane">
            <div className="task-lane__site">
              <div className="task-lane__site-main">
                <span>{site.name}</span>
                {site.systems ? <small>({site.systems})</small> : null}
              </div>
              <em>{site.jobs.length}</em>
            </div>
            {days.map((day) => {
              const jobs = site.jobs
                .filter((job) => job.slots.has(day.key))
                .sort((a, b) => {
                  const rank = (job) => (job.task.status === 'in_progress' ? 0 : 1)
                  const byStatus = rank(a) - rank(b)
                  if (byStatus) return byStatus
                  return pillLabel(a.task).localeCompare(pillLabel(b.task), 'vi')
                })
              return (
                <div key={day.key} className={`task-lane__cell${day.key === 'today' ? ' is-today' : ''}${jobs.length ? ' has-work' : ''}`}>
                  <span className="task-rail" />
                  {jobs.length ? <span className="task-node" style={{ '--node': nodeColor(jobs, day.key) }} /> : null}
                  {jobs.length ? (
                    <div className="task-pills">
                      {jobs.map((job) => (
                        <DayPill key={job.task.id} task={job.task} dayKey={day.key} active={active} canEdit={canEdit} onOpen={onOpen} />
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function jobsOnDay(site, dayKey) {
  return site.jobs
    .filter((job) => job.slots.has(dayKey))
    .sort((a, b) => {
      const rank = (job) => (job.task.status === 'in_progress' ? 0 : 1)
      const byStatus = rank(a) - rank(b)
      if (byStatus) return byStatus
      return pillLabel(a.task).localeCompare(pillLabel(b.task), 'vi')
    })
}

function MobileTimeline({ tasks, range, active, canEdit, onOpen }) {
  const { days, sites } = useMemo(() => buildTimeline(tasks, range), [range, tasks])
  if (!sites.length) {
    return <div className="task-section-empty">Không có việc trong tuần {range?.label}</div>
  }
  return (
    <div className="task-mobile-days">
      {days.map((day) => {
        const marker = dayMarker(day)
        const rows = sites
          .map((site) => ({ site, jobs: jobsOnDay(site, day.key) }))
          .filter((row) => row.jobs.length)
        if (!rows.length) return null
        const heading = marker.sub ? `${marker.mark} ${marker.bubble}${marker.sub}` : marker.mark
        const jobCount = rows.reduce((sum, row) => sum + row.jobs.length, 0)
        return (
          <section key={day.key} className={`task-mobile-day${day.key === 'today' ? ' is-today' : ''}${day.key === 'overdue' ? ' is-overdue' : ''}${day.key === 'unstaffed' ? ' is-unstaffed' : ''}`}>
            <header>
              <span className="task-timeline__bubble">{marker.bubble}</span>
              <div>
                <strong>{heading}</strong>
                <em>{jobCount} việc · {rows.length} công trình</em>
              </div>
            </header>
            {rows.map(({ site, jobs }) => (
              <div key={site.name} className="task-mobile-site">
                <div className="task-mobile-site__name">
                  <span>{site.name}</span>
                  {site.systems ? <em>({site.systems})</em> : null}
                </div>
                <div className="task-mobile-jobs">
                  {jobs.map((job) => (
                    <MobileJob key={job.task.id} task={job.task} dayKey={day.key} active={active} canEdit={canEdit} onOpen={onOpen} />
                  ))}
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

function MobileJob({ task, dayKey, active, canEdit, onOpen }) {
  const source = SOURCE_META[task.source_type] || { label: task.source_label, color: '#1677ff', tint: '#f5f5f5' }
  const state = displayStatus(task)
  const hasPhoto = photoOnSlot(task, dayKey)
  const dayDone = dayDoneOnSlot(task, dayKey)
  const executor = isExecutorView(task)
  return (
    <button
      type="button"
      className={`task-mobile-job${active?.id === task.id ? ' is-active' : ''}${dayDone ? ' is-day-done' : ''}${executor ? ' is-executor' : ''}`}
      style={{
        '--task-accent': source.color,
        '--status-bg': state.bg,
        '--status-fg': state.fg,
        '--status-border': state.border,
      }}
      onClick={() => onOpen(task, dayKey)}
    >
      <span className="task-mobile-job__top">
        <b>{source.label}</b>
        <em>{state.label}</em>
      </span>
      <strong>{pillLabel(task)}</strong>
      {canEdit && task.assignee_name ? <span className="task-mobile-job__who">{task.assignee_name}</span> : null}
      {dayDone ? <span className="task-mobile-job__done">Đã làm</span> : null}
      {hasPhoto ? <span className="task-mobile-job__photo">Ảnh</span> : null}
    </button>
  )
}

function DayPill({ task, dayKey, active, canEdit, onOpen }) {
  const source = SOURCE_META[task.source_type] || { label: task.source_label, color: '#1677ff', tint: '#f5f5f5' }
  const state = displayStatus(task)
  const hasPhoto = photoOnSlot(task, dayKey)
  const dayDone = dayDoneOnSlot(task, dayKey)
  const executor = isExecutorView(task)
  return (
    <button
      type="button"
      className={`task-pill${active?.id === task.id ? ' is-active' : ''}${dayDone ? ' is-day-done' : ''}${executor ? ' is-executor' : ''}${dayKey === 'unstaffed' ? ' is-unstaffed' : ''}`}
      style={{
        '--task-accent': source.color,
        '--status-bg': state.bg,
        '--status-fg': state.fg,
        '--status-border': state.border,
      }}
      title={`${source.label} · ${pillLabel(task)} · ${executor ? 'Người thực hiện' : dayKey === 'unstaffed' ? 'Chưa phân công theo ngày' : dayDone ? 'Đã làm ngày này' : state.label}${canEdit && task.assignee_name ? ` · ${task.assignee_name}` : ''}${hasPhoto ? ' · có ảnh ngày này' : ''}`}
      onClick={() => onOpen(task, dayKey)}
    >
      <i />
      <span>{pillLabel(task)}</span>
      {dayDone ? <b className="is-done">Đã làm</b> : null}
      {hasPhoto ? <b>Ảnh</b> : null}
    </button>
  )
}

function DoneJob({ task, active, canEdit, revealStatus, onOpen }) {
  const source = SOURCE_META[task.source_type] || { label: task.source_label, color: '#1677ff', tint: '#f5f5f5' }
  const state = displayStatus(task)
  const extra = Math.max(0, (task.photo_count || 0) - (task.photo_previews || []).length)
  const showStatus = revealStatus || task.source_type === 'project'
  return (
    <button
      type="button"
      className={`task-done-job${active?.id === task.id ? ' is-active' : ''}${isExecutorView(task) ? ' is-executor' : ''}`}
      style={{
        '--task-accent': source.color,
        '--task-tint': source.tint,
        '--status-bg': state.bg,
        '--status-fg': state.fg,
        '--status-border': state.border,
      }}
      onClick={() => onOpen(task)}
    >
      <div className="task-done-job__top">
        <strong>{pillLabel(task)}</strong>
        {showStatus ? <span className="task-status">{state.label}</span> : null}
      </div>
      <div className="task-done-job__meta">
        <span>{closedWhen(task)}</span>
        {task.status === 'handed_over' && task.handed_over_to_name ? <span>· {task.handed_over_to_name}</span> : null}
        {canEdit && task.assignee_name ? <span>· {task.assignee_name}</span> : null}
      </div>
      <CardThumbs previews={task.photo_previews} extra={extra} />
    </button>
  )
}

function visibleSites(column, limit) {
  let left = limit
  const sites = []
  column.sites.forEach((site) => {
    if (left <= 0) return
    const items = site.items.slice(0, left)
    left -= items.length
    if (items.length) sites.push({ key: site.key, items })
  })
  return sites
}

function DoneColumns({ columns, visibleCounts, showMore, showLess, active, canEdit, revealStatus, onOpen }) {
  return (
    <div className={`task-done-board${columns.length === 1 ? ' is-one' : ''}`}>
      {columns.map((column) => {
        const limitKey = `done:${column.key}`
        const shown = visibleCounts[limitKey] || DONE_JOBS
        const sites = visibleSites(column, shown)
        const rest = column.count - Math.min(column.count, shown)
        return (
          <section
            key={column.key}
            className="task-done-col"
            style={{ '--task-accent': column.color, '--task-tint': column.tint }}
          >
            <header className="task-done-col__head">
              <i />
              <div>
                <strong>{column.label}</strong>
                <em>{column.sites.length ? `${column.sites.length} công trình` : 'Chưa có việc'}</em>
              </div>
              <span>{column.count}</span>
            </header>
            <div className="task-done-col__body">
              {column.count === 0 ? (
                <div className="task-done-empty">Chưa có việc hoàn thành</div>
              ) : sites.map((site) => (
                <div key={site.key} className="task-done-site">
                  <div className="task-done-site__name">{site.key}</div>
                  {site.items.map((task) => (
                    <DoneJob
                      key={task.id}
                      task={task}
                      active={active}
                      canEdit={canEdit}
                      revealStatus={revealStatus}
                      onOpen={onOpen}
                    />
                  ))}
                </div>
              ))}
              {rest > 0 ? (
                <button type="button" className="task-more" onClick={() => showMore(limitKey, column.count, DONE_JOBS)}>
                  Xem thêm {Math.min(DONE_JOBS, rest)}
                </button>
              ) : null}
              {shown > DONE_JOBS ? (
                <button type="button" className="task-more" onClick={() => showLess(limitKey)}>Thu gọn</button>
              ) : null}
            </div>
          </section>
        )
      })}
    </div>
  )
}

const FOCUS_LABELS = {
  overdue: 'Quá hạn',
  today: 'Hôm nay',
  progress: 'Đang làm',
  waiting: 'Chờ thực hiện',
  photos: 'Có ảnh',
  'missing-photos': 'Thiếu ảnh',
  'closed-today': 'Hôm nay',
}

function sameDayCount(list, today) {
  return list.filter((task) => {
    const stamp = closedStamp(task)
    return stamp && dayjs(stamp).format('YYYY-MM-DD') === today
  }).length
}

function openKpis(list) {
  const overdue = list.filter((task) => columnKey(task) === 'overdue')
  const today = list.filter((task) => columnKey(task) === 'today')
  const progress = list.filter((task) => task.status === 'in_progress')
  const waiting = list.filter((task) => task.status === 'assigned')
  return [
    { key: 'overdue', label: 'Quá hạn', value: overdue.length, hint: `${countSites(overdue)} công trình`, tone: 'is-overdue' },
    { key: 'today', label: 'Hôm nay', value: today.length, hint: `${countSites(today)} công trình`, tone: 'is-today' },
    { key: 'progress', label: 'Đang làm', value: progress.length, hint: `${countSites(progress)} công trình`, tone: 'is-progress' },
    { key: 'waiting', label: 'Chờ thực hiện', value: waiting.length, hint: `${countSites(waiting)} công trình`, tone: 'is-waiting' },
  ]
}

function archiveKpis(list) {
  const today = dayjs().format('YYYY-MM-DD')
  const withPhotos = list.filter((task) => (task.photo_count || 0) > 0)
  return [
    { key: '', label: 'Việc', value: list.length, hint: `${countSites(list)} công trình` },
    { key: 'photos', label: 'Có ảnh', value: withPhotos.length, hint: 'Hiện trường', tone: 'is-photo' },
    { key: 'missing-photos', label: 'Thiếu ảnh', value: list.length - withPhotos.length, hint: 'Cần bổ sung', tone: 'is-alert' },
    { key: 'closed-today', label: 'Hôm nay', value: sameDayCount(list, today), hint: 'Trong ngày', tone: 'is-today' },
  ]
}

function peopleToday(list) {
  const today = dayjs().format('YYYY-MM-DD')
  const map = new Map()
  list.forEach((task) => {
    if (!task.assignee_id) return
    const row = map.get(task.assignee_id) || {
      id: task.assignee_id,
      name: task.assignee_name || 'Chưa rõ',
      jobs: 0,
      sites: new Set(),
      overdue: false,
    }
    if (workDates(task).includes(today)) {
      row.jobs += 1
      row.sites.add(siteName(task))
    }
    if (columnKey(task) === 'overdue') row.overdue = true
    map.set(task.assignee_id, row)
  })
  return [...map.values()]
    .filter((row) => row.jobs > 0)
    .map((row) => ({ ...row, siteCount: row.sites.size }))
    .sort((left, right) => (
      Number(right.overdue) - Number(left.overdue)
      || right.jobs - left.jobs
      || left.name.localeCompare(right.name, 'vi')
    ))
}

function allowedStatus(value, scoped) {
  if (STATUS_FILTERS.some((item) => item.value === value)) return value
  return scoped ? ALL_STATUSES : OPEN_STATUSES
}

function statusParam(value, scoped) {
  return value === (scoped ? ALL_STATUSES : OPEN_STATUSES) ? '' : value
}

function weekParam(anchor) {
  const start = startOfWeek(anchor)
  return start.isSame(startOfWeek(dayjs()), 'day') ? '' : start.format('YYYY-MM-DD')
}

function TimelineLegend({ compact = false }) {
  return (
    <div className="task-legend">
      <span><i className="is-wait" />Chờ thực hiện</span>
      <span><i className="is-doing" />Đang làm</span>
      <span><i className="is-done" />{compact ? 'Đã làm' : 'Đã làm trong ngày'}</span>
      <span><i className="is-executor" />Người thực hiện</span>
      <span><b>Ảnh</b>{compact ? null : 'Có ảnh hiện trường'}</span>
    </div>
  )
}

export default function TasksPage() {
  const user = useAuthStore((state) => state.user)
  const canEdit = hasPermission(user, 'tasks', 'edit')
  const oversee = user?.role === 'admin' || user?.role === 'manager'
  const narrow = useIsMobile()
  const [searchParams, setSearchParams] = useSearchParams()
  const sourceId = searchParams.get('source_id') || ''
  const [status, setStatus] = useState(() => allowedStatus(searchParams.get('status'), Boolean(sourceId)))
  const [sourceType, setSourceType] = useState(searchParams.get('source_type') || '')
  const [assigneeId, setAssigneeId] = useState(() => {
    const raw = searchParams.get('assignee')
    const parsed = Number(raw)
    return raw && Number.isFinite(parsed) ? parsed : ''
  })
  const [query, setQuery] = useState(searchParams.get('q') || '')
  const [focus, setFocus] = useState(searchParams.get('focus') || '')
  const [weekAnchor, setWeekAnchor] = useState(() => {
    const parsed = dayjs(searchParams.get('week') || '')
    return parsed.isValid() && searchParams.get('week') ? parsed : dayjs()
  })
  const [tasks, setTasks] = useState([])
  const [assignees, setAssignees] = useState([])
  const [loading, setLoading] = useState(true)
  const [active, setActive] = useState(null)
  const [activeDay, setActiveDay] = useState('')
  const [visibleCounts, setVisibleCounts] = useState({})
  const loadSeq = useRef(0)
  const appliedTaskLink = useRef('')
  const archiveView = status === 'done' || status === 'handed_over'
  const allView = status === ALL_STATUSES

  const load = useCallback(async ({ silent = false } = {}) => {
    const seq = ++loadSeq.current
    if (!silent) {
      setLoading(true)
      setTasks([])
    }
    try {
      const data = await fetchStaffTasks({
        status,
        source_id: sourceId || undefined,
      })
      if (seq !== loadSeq.current) return
      setTasks(data.results || [])
    } catch {
      if (seq !== loadSeq.current) return
      setTasks([])
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [sourceId, status])

  const openFromColumn = useCallback((task, dayKey = '') => {
    setActive(task)
    setActiveDay(typeof dayKey === 'string' ? dayKey : '')
  }, [])

  const applyUpdatedTask = useCallback((updated) => {
    if (!updated?.id) {
      load({ silent: true })
      return
    }
    setActive((current) => (current?.id === updated.id ? { ...current, ...updated } : current))
    setTasks((current) => current.map((task) => (
      task.id === updated.id ? { ...task, ...updated } : task
    )))
    load({ silent: true })
  }, [load])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    fetchTaskAssignees().then(setAssignees).catch(() => setAssignees([]))
  }, [])

  useEffect(() => {
    setVisibleCounts({})
  }, [status, sourceType, assigneeId, query])

  const showMore = (key, total, step) => {
    setVisibleCounts((current) => ({
      ...current,
      [key]: Math.min(total, (current[key] || step) + step),
    }))
  }

  const showLess = (key) => {
    setVisibleCounts((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const assigneeOptions = useMemo(() => {
    const seen = new Set()
    const options = assignees.flatMap((item) => {
      if (!item?.id || seen.has(item.id)) return []
      seen.add(item.id)
      const code = item.employee_code ? ` [${item.employee_code}]` : ''
      return [{ value: item.id, label: `${item.full_name || ''}${code}`.trim() }]
    })
    if (assigneeId && !options.some((item) => String(item.value) === String(assigneeId))) {
      const named = tasks.find((task) => String(task.assignee_id) === String(assigneeId))
      options.unshift({
        value: Number(assigneeId) || assigneeId,
        label: named?.assignee_name || String(assigneeId),
      })
    }
    return options
  }, [assigneeId, assignees, tasks])

  const searchedTasks = useMemo(
    () => tasks.filter((task) => matchesQuery(task, query)),
    [query, tasks],
  )

  const visibleTasks = useMemo(
    () => searchedTasks.filter((task) => {
      if (sourceType && task.source_type !== sourceType) return false
      if (assigneeId && String(task.assignee_id) !== String(assigneeId)) return false
      return true
    }),
    [assigneeId, searchedTasks, sourceType],
  )

  const range = useMemo(() => weekRange(weekAnchor), [weekAnchor])

  const todayPeople = useMemo(() => {
    if (!oversee || archiveView) return []
    return peopleToday(searchedTasks.filter((task) => (
      isOpenTask(task) && (!sourceType || task.source_type === sourceType)
    )))
  }, [archiveView, oversee, searchedTasks, sourceType])

  const openTasks = useMemo(
    () => visibleTasks.filter(isOpenTask),
    [visibleTasks],
  )

  const closedTasks = useMemo(
    () => visibleTasks.filter((task) => task.status === 'done' || task.status === 'handed_over'),
    [visibleTasks],
  )

  const kpis = useMemo(() => {
    if (archiveView) return archiveKpis(visibleTasks)
    if (allView) {
      const done = visibleTasks.filter((task) => task.status === 'done')
      const handed = visibleTasks.filter((task) => task.status === 'handed_over')
      return [
        { key: 'goto-open', label: 'Đang giữ', value: openTasks.length, hint: `${countSites(openTasks)} công trình`, jump: OPEN_STATUSES, tone: 'is-progress' },
        { key: 'goto-overdue', label: 'Quá hạn', value: openTasks.filter((task) => columnKey(task) === 'overdue').length, hint: 'Việc đang giữ', jump: OPEN_STATUSES, thenFocus: 'overdue', tone: 'is-overdue' },
        { key: 'goto-done', label: 'Đã xong', value: done.length, hint: `${countSites(done)} công trình`, jump: 'done', tone: 'is-photo' },
        { key: 'goto-handed', label: 'Đã bàn giao', value: handed.length, hint: `${countSites(handed)} công trình`, jump: 'handed_over', tone: 'is-waiting' },
      ]
    }
    return openKpis(openTasks)
  }, [allView, archiveView, openTasks, visibleTasks])

  const countedTasks = useMemo(
    () => searchedTasks.filter((task) => !assigneeId || String(task.assignee_id) === String(assigneeId)),
    [assigneeId, searchedTasks],
  )

  const typeCounts = useMemo(() => {
    const counts = new Map()
    countedTasks.forEach((task) => {
      const key = task.source_type || 'other'
      counts.set(key, (counts.get(key) || 0) + 1)
    })
    return SOURCE_ORDER
      .filter((key) => counts.get(key))
      .map((key) => ({
        key,
        count: counts.get(key),
        ...(SOURCE_META[key] || { label: key, color: '#1677ff' }),
      }))
  }, [countedTasks])

  const timelineTasks = useMemo(
    () => applyFocus(allView ? openTasks : visibleTasks, archiveView ? '' : focus),
    [allView, archiveView, focus, openTasks, visibleTasks],
  )

  const archiveTasks = useMemo(
    () => applyFocus(allView ? closedTasks : visibleTasks, archiveView ? focus : ''),
    [allView, archiveView, closedTasks, focus, visibleTasks],
  )

  const doneColumns = useMemo(() => {
    if (!archiveView && !allView) return []
    return groupDoneColumns(archiveTasks).filter((column) => column.count > 0)
  }, [allView, archiveTasks, archiveView])

  useEffect(() => {
    const requested = searchParams.get('task') || ''
    if (!requested) {
      appliedTaskLink.current = ''
      return
    }
    if (appliedTaskLink.current === requested) return
    const nextStatus = searchParams.get('status')
    if (nextStatus) {
      setStatus(allowedStatus(nextStatus, Boolean(searchParams.get('source_id'))))
    }
    if (searchParams.has('source_type')) {
      setSourceType(searchParams.get('source_type') || '')
    }
    const day = searchParams.get('day') || ''
    if (day) setActiveDay(day)
    const found = tasks.find((task) => String(task.id) === requested)
    if (!found) return
    appliedTaskLink.current = requested
    setActive(found)
  }, [searchParams, tasks])

  useEffect(() => {
    if (!active) return
    const found = tasks.find((task) => task.id === active.id)
    if (!found || found === active) return
    if (
      found.updated_at === active.updated_at
      && found.status === active.status
      && found.photo_count === active.photo_count
      && found.source_status === active.source_status
    ) return
    setActive(found)
  }, [active, tasks])

  const summary = useMemo(() => {
    const today = `${WEEKDAYS[dayjs().day()]} ${dayjs().format('DD/MM/YYYY')}`
    const sites = countSites(visibleTasks)
    if (archiveView) return `${visibleTasks.length} việc · ${sites} công trình`
    if (allView) return `${openTasks.length} đang giữ · ${closedTasks.length} đã kết thúc · ${sites} công trình`
    const subject = oversee ? 'việc đang giữ' : 'việc bạn phụ trách hoặc thực hiện'
    return `${visibleTasks.length} ${subject} · ${sites} công trình · ${today}`
  }, [allView, archiveView, closedTasks.length, openTasks.length, oversee, visibleTasks])

  const writeParams = useCallback((patch) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      Object.entries(patch).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') next.delete(key)
        else next.set(key, String(value))
      })
      return next
    }, { replace: true })
  }, [setSearchParams])

  const changeWeek = (anchor) => {
    setWeekAnchor(dayjs(anchor))
    writeParams({ week: weekParam(anchor) })
  }

  const changeFocus = (value) => {
    setFocus(value)
    const patch = { focus: value }
    if (value === 'today' || value === 'overdue') {
      setWeekAnchor(dayjs())
      patch.week = ''
    }
    writeParams(patch)
  }

  const clearBoardFilters = () => {
    setQuery('')
    setSourceType('')
    setAssigneeId('')
    setFocus('')
    writeParams({ q: '', source_type: '', assignee: '', focus: '' })
  }

  const clearScope = () => {
    setSourceType('')
    setStatus(OPEN_STATUSES)
    setFocus('')
    writeParams({
      source_id: '',
      source_type: '',
      task: '',
      status: '',
      focus: '',
    })
  }

  const onKpi = (item) => {
    if (item.jump) {
      const nextFocus = item.thenFocus || ''
      setStatus(item.jump)
      setFocus(nextFocus)
      const patch = {
        status: statusParam(item.jump, Boolean(sourceId)),
        focus: nextFocus,
      }
      if (nextFocus === 'overdue') {
        setWeekAnchor(dayjs())
        patch.week = ''
      }
      writeParams(patch)
      return
    }
    changeFocus(item.key && focus === item.key ? '' : (item.key || ''))
  }

  const filtersActive = Boolean(query.trim() || sourceType || assigneeId || focus)
  const emptyText = query.trim()
    ? 'Không tìm thấy việc khớp từ khóa'
    : focus
      ? 'Không có việc trong nhóm đã chọn'
      : sourceId
        ? 'Phiếu này chưa có việc trong trạng thái đang xem'
        : status === 'done'
          ? 'Chưa có việc hoàn thành'
          : status === 'handed_over'
            ? 'Chưa có việc đã bàn giao'
            : 'Không có việc đang giữ'

  const timeline = timelineTasks.length === 0 ? (
    <div className="task-section-empty">
      {query.trim() || focus ? emptyText : 'Không có việc đang giữ trong bộ lọc này'}
    </div>
  ) : narrow ? (
    <MobileTimeline tasks={timelineTasks} range={range} active={active} canEdit={oversee} onOpen={openFromColumn} />
  ) : (
    <TimelineBoard tasks={timelineTasks} range={range} active={active} canEdit={oversee} onOpen={openFromColumn} />
  )

  const archive = doneColumns.length === 0 ? (
    <div className="task-section-empty">
      {query.trim() || focus
        ? emptyText
        : allView
          ? 'Chưa có việc đã kết thúc'
          : status === 'handed_over'
            ? 'Chưa có việc đã bàn giao'
            : 'Chưa có việc hoàn thành'}
    </div>
  ) : (
    <DoneColumns
      columns={doneColumns}
      visibleCounts={visibleCounts}
      showMore={showMore}
      showLess={showLess}
      active={active}
      canEdit={oversee}
      revealStatus={allView}
      onOpen={openFromColumn}
    />
  )

  return (
    <div className={`task-page${narrow ? ' is-narrow' : ''}`}>
      <div className="task-page__head">
        <div>
          <h1 className="task-page__title">Bảng công việc</h1>
          <p className="task-page__sub">{summary}</p>
        </div>
        <button type="button" className="task-text-btn" onClick={() => load()}>Làm mới</button>
      </div>

      {sourceId ? (
        <div className="task-scope">
          <span>Đang xem việc của một phiếu.</span>
          <button type="button" className="task-text-btn" onClick={clearScope}>Xem toàn bộ</button>
        </div>
      ) : null}

      <section className="task-insight" aria-label="Thống kê việc">
        <div className="task-kpis">
          {kpis.map((item) => (
            <button
              key={item.key || item.label}
              type="button"
              className={`task-kpi${item.tone ? ` ${item.tone}` : ''}${item.key && focus === item.key ? ' is-active' : ''}`}
              onClick={() => onKpi(item)}
            >
              <strong>{item.value}</strong>
              <span className="task-kpi__text">
                {item.label}
                <em>{item.hint}</em>
              </span>
            </button>
          ))}
        </div>

        {typeCounts.length > 1 || sourceType ? (
          <div className="task-type-chips">
            <button
              type="button"
              className={`task-type-chip${!sourceType ? ' is-active' : ''}`}
              style={!sourceType ? { background: '#1677ff', color: '#fff' } : undefined}
              onClick={() => {
                setSourceType('')
                writeParams({ source_type: '' })
              }}
            >
              Tất cả loại
              <strong>{countedTasks.length}</strong>
            </button>
            {typeCounts.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`task-type-chip${sourceType === item.key ? ' is-active' : ''}`}
                style={sourceType === item.key
                  ? { background: item.color, color: '#fff', borderColor: item.color }
                  : { color: item.color, borderColor: `${item.color}33`, background: `${item.color}12` }}
                onClick={() => {
                  const next = sourceType === item.key ? '' : item.key
                  setSourceType(next)
                  writeParams({ source_type: next })
                }}
              >
                {item.label}
                <strong>{item.count}</strong>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <div className="task-toolbar">
        <div className="task-toolbar__top">
          <Segmented
            className="task-toolbar__status"
            options={STATUS_FILTERS}
            value={status}
            onChange={(value) => {
              setStatus(value)
              setFocus('')
              writeParams({
                status: statusParam(value, Boolean(sourceId)),
                focus: '',
              })
            }}
          />
          {!archiveView ? <TimelineLegend compact={narrow} /> : null}
        </div>
        <div className="task-toolbar__tools">
          <div className="task-toolbar__filters">
            <Input
              allowClear
              className="task-search"
              placeholder="Tìm công trình, việc, nhân viên"
              value={query}
              onChange={(event) => {
                const next = event.target.value
                setQuery(next)
                writeParams({ q: next.trim() })
              }}
            />
            {oversee ? (
              <Select
                allowClear
                showSearch
                placeholder="Nhân viên"
                className="task-assignee"
                optionFilterProp="label"
                value={assigneeId || undefined}
                onChange={(value) => {
                  setAssigneeId(value || '')
                  writeParams({ assignee: value || '' })
                }}
                options={assigneeOptions}
              />
            ) : null}
            {filtersActive ? (
              <button type="button" className="task-text-btn" onClick={clearBoardFilters}>Xóa lọc</button>
            ) : null}
          </div>
          {!archiveView ? (
            <div className="task-week" role="group" aria-label="Chọn tuần">
              <button type="button" className="task-week__nav" onClick={() => changeWeek(dayjs(range.from).subtract(7, 'day'))}>Tuần trước</button>
              <div className="task-week__label">
                <strong>{range.current ? 'Tuần này' : 'Tuần đã chọn'}</strong>
                <span>{range.label}</span>
                {range.current ? null : (
                  <button type="button" className="task-text-btn" onClick={() => changeWeek(dayjs())}>Về tuần này</button>
                )}
              </div>
              <DatePicker
                className="task-week__picker"
                aria-label="Chọn ngày trong tuần"
                value={dayjs(range.from)}
                onChange={(value) => value && changeWeek(value)}
                allowClear={false}
                inputReadOnly
                format="DD/MM/YYYY"
              />
              <button type="button" className="task-week__nav" onClick={() => changeWeek(dayjs(range.from).add(7, 'day'))}>Tuần sau</button>
            </div>
          ) : null}
        </div>
        {todayPeople.length ? (
          <div className="task-people-block">
            <div className="task-people-block__head">Hôm nay</div>
            <div className="task-people">
              {todayPeople.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className={`task-person${String(assigneeId) === String(person.id) ? ' is-active' : ''}${person.overdue ? ' is-overdue' : ''}`}
                  onClick={() => {
                    const next = String(assigneeId) === String(person.id) ? '' : person.id
                    setAssigneeId(next)
                    writeParams({ assignee: next })
                  }}
                >
                  <strong>{person.name}</strong>
                  <em>{person.jobs} việc · {person.siteCount} công trình</em>
                  {person.overdue ? <b>Quá hạn</b> : null}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {focus ? (
        <div className="task-focus-note">
          <span>Đang thu hẹp theo «{FOCUS_LABELS[focus] || focus}»</span>
          <button type="button" className="task-text-btn" onClick={() => changeFocus('')}>Bỏ lọc</button>
        </div>
      ) : null}

      <Spin spinning={loading}>
        {loading && tasks.length === 0 ? (
          <div className="task-section-empty">Đang tải việc…</div>
        ) : !loading && visibleTasks.length === 0 ? (
          <>
            <Empty description={emptyText} />
            {filtersActive ? (
              <button type="button" className="task-more" onClick={clearBoardFilters}>Xóa bộ lọc</button>
            ) : null}
          </>
        ) : allView ? (
          <>
            <h2 className="task-section__title">Đang giữ<em>{timelineTasks.length} việc</em></h2>
            {timeline}
            <h2 className="task-section__title">Đã kết thúc<em>{archiveTasks.length} việc</em></h2>
            {archive}
          </>
        ) : archiveView ? archive : timeline}
      </Spin>

      <TaskDetailDrawer
        task={active}
        open={Boolean(active)}
        dayKey={activeDay}
        onClose={() => {
          setActive(null)
          setActiveDay('')
          writeParams({ task: '', day: '' })
        }}
        assignees={assignees}
        currentUserId={user?.id}
        viewerOwns={!oversee}
        canEdit={canEdit}
        onChanged={applyUpdatedTask}
      />
    </div>
  )
}
