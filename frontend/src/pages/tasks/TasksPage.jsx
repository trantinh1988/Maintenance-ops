import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, DatePicker, Input, Segmented, Select, Spin, Tooltip, message } from 'antd'
import { AuditOutlined, ClearOutlined, LeftOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useAuthStore } from '../../store/authStore'
import { hasPermission, seesAllTasks } from '../../utils/permissions'
import useIsMobile from '../../hooks/useIsMobile'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton, StatCards } from '../../components/ui'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import { fetchStaffTasks, fetchTaskAssignees } from './api'
import TaskDetailDrawer from './TaskDetailDrawer'
import CompletionStatsDrawer from './components/CompletionStatsDrawer'
import TodayAgenda from './components/TodayAgenda'
import MobileAgenda from './components/MobileAgenda'
import MobileWeek from './components/MobileWeek'
import TaskListView from './components/TaskListView'
import ClosedBoard from './components/ClosedBoard'
import PeoplePanel from './components/PeoplePanel'
import { TimelineLegend, WeekGrid } from './components/WeekTimeline'
import useTaskActions from './useTaskActions'
import { TASKS_JUMP_TODAY } from './taskModel'
import { exportTasks } from './taskExport'
import {
  ALL_STATUSES,
  CLOSED_KIND_OPTIONS,
  CLOSED_PERIOD_OPTIONS,
  CLOSED_STATUSES,
  DEFAULT_CLOSED_PERIOD,
  LIST_STATUS_OPTIONS,
  OPEN_STATUSES,
  SOURCE_ORDER,
  VIEWS,
  sourceMeta,
} from './constants'
import {
  FOCUS_LABELS,
  applyFocus,
  closedKpis,
  isExecutorView,
  isOpenTask,
  matchesQuery,
  openKpis,
  peopleToday,
  pickLinkedTask,
  startOfWeek,
  weekRange,
} from './taskModel'
import './tasks.css'

const VIEW_KEYS = VIEWS.map((item) => item.value)
const VIEW_STORE_KEY = 'tasks:view'
const AUTO_REFRESH_MS = 30000
const LIST_STATUS_KEYS = LIST_STATUS_OPTIONS.map((item) => item.value)
const CLOSED_KIND_KEYS = CLOSED_KIND_OPTIONS.map((item) => item.value)

function readStoredView() {
  try {
    const value = window.localStorage.getItem(VIEW_STORE_KEY)
    return VIEW_KEYS.includes(value) ? value : ''
  } catch {
    return ''
  }
}

function storeView(value) {
  try {
    window.localStorage.setItem(VIEW_STORE_KEY, value)
  } catch {
    // Trình duyệt chặn lưu trữ: chỉ mất ghi nhớ chế độ xem.
  }
}

/**
 * Trạng thái ban đầu từ URL. Giữ tương thích link cũ:
 *   ?status=done|handed_over → Đã kết thúc · ?status=<tất cả> hoặc ?source_id= → Danh sách.
 */
function initialState(params, { oversee, narrow }) {
  const status = params.get('status') || ''
  const sourceId = params.get('source_id') || ''
  let view = params.get('view') || ''
  if (!VIEW_KEYS.includes(view)) {
    if (CLOSED_KIND_KEYS.includes(status)) view = 'closed'
    else if (status && status !== OPEN_STATUSES) view = 'list'
    else if (sourceId) view = 'list'
    else view = readStoredView() || (oversee && !narrow ? 'week' : 'today')
  }
  const listStatus = LIST_STATUS_KEYS.includes(status) ? status : (sourceId ? ALL_STATUSES : OPEN_STATUSES)
  const closedKind = CLOSED_KIND_KEYS.includes(status) ? status : CLOSED_STATUSES
  const period = Number(params.get('period'))
  const assignee = Number(params.get('assignee'))
  const week = dayjs(params.get('week') || '')
  return {
    view,
    listStatus,
    closedKind,
    closedDays: CLOSED_PERIOD_OPTIONS.some((item) => item.value === period) && params.has('period') ? period : DEFAULT_CLOSED_PERIOD,
    sourceType: params.get('source_type') || '',
    assigneeId: params.get('assignee') && Number.isFinite(assignee) ? assignee : '',
    query: params.get('q') || '',
    focus: params.get('focus') || '',
    weekAnchor: params.get('week') && week.isValid() ? week : dayjs(),
  }
}

export default function TasksPage() {
  const user = useAuthStore((state) => state.user)
  // Khớp backend user_oversees_tasks: quyền «Xem tất cả» của Bảng công việc
  const oversee = seesAllTasks(user)
  const [statsOpen, setStatsOpen] = useState(false)
  const canManage = oversee && hasPermission(user, 'tasks', 'edit')
  const narrow = useIsMobile()
  const [searchParams, setSearchParams] = useSearchParams()
  const sourceId = searchParams.get('source_id') || ''
  // ?travel=out|back: hộp «Tiếp theo?» sau Xác nhận hoàn thành — mở việc rồi hộp di chuyển (gồm cả việc vừa xong)
  const travelLink = ['out', 'back'].includes(searchParams.get('travel')) ? searchParams.get('travel') : ''
  const [init] = useState(() => initialState(searchParams, { oversee, narrow }))
  const [view, setView] = useState(init.view)
  const [listStatus, setListStatus] = useState(init.listStatus)
  const [closedKind, setClosedKind] = useState(init.closedKind)
  const [closedDays, setClosedDays] = useState(init.closedDays)
  const [sourceType, setSourceType] = useState(init.sourceType)
  const [assigneeId, setAssigneeId] = useState(init.assigneeId)
  const [query, setQuery] = useState(init.query)
  const [focus, setFocus] = useState(init.focus)
  const [weekAnchor, setWeekAnchor] = useState(init.weekAnchor)
  const [filterOpen, setFilterOpen] = useState(false)
  const [tasks, setTasks] = useState([])
  const [assignees, setAssignees] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [active, setActive] = useState(null)
  const [activeDay, setActiveDay] = useState('')
  const loadSeq = useRef(0)
  const linkApplied = useRef('')

  const statusParam = view === 'closed' ? closedKind : view === 'list' ? listStatus
    : travelLink && sourceId ? `${OPEN_STATUSES},done` : OPEN_STATUSES
  const closedFrom = view === 'closed' && closedDays
    ? dayjs().subtract(closedDays, 'day').format('YYYY-MM-DD')
    : ''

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

  const load = useCallback(async ({ silent = false } = {}) => {
    const seq = ++loadSeq.current
    if (!silent) setLoading(true)
    try {
      const data = await fetchStaffTasks({
        status: statusParam,
        source_id: sourceId || undefined,
        closed_from: closedFrom || undefined,
        light: silent ? 1 : undefined,
      })
      if (seq !== loadSeq.current) return
      setTasks(data.results || [])
      setLoadError('')
    } catch (err) {
      if (seq !== loadSeq.current) return
      if (!silent) setTasks([])
      setLoadError(err?.response?.data?.detail || 'Không tải được Bảng công việc')
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [closedFrom, sourceId, statusParam])

  useEffect(() => {
    load()
  }, [load])

  // Việc có thể đổi từ nơi khác (nút trên Telegram, trang nguồn): tải nền mỗi 30 giây và khi quay lại tab.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') load({ silent: true })
    }
    const timer = window.setInterval(refresh, AUTO_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [load])

  useEffect(() => {
    fetchTaskAssignees().then(setAssignees).catch(() => setAssignees([]))
  }, [])

  const applyUpdatedTask = useCallback((updated) => {
    if (updated?.id) {
      setActive((current) => (current?.id === updated.id ? { ...current, ...updated } : current))
      setTasks((current) => current.map((task) => (task.id === updated.id ? { ...task, ...updated } : task)))
    }
    load({ silent: true })
  }, [load])

  const { busyKey, start, markDay } = useTaskActions(applyUpdatedTask)

  const subjectIds = useMemo(
    () => new Set([user?.id, user?.staff_profile].filter(Boolean).map(Number)),
    [user?.id, user?.staff_profile],
  )

  /** Người xem được cập nhật việc: người phụ trách của việc, hoặc quản lý có quyền Sửa. */
  const canAct = useCallback((task) => {
    if (!task || isExecutorView(task)) return false
    if (canManage) return true
    if (!oversee) return true
    return subjectIds.has(Number(task.assignee_id))
  }, [canManage, oversee, subjectIds])

  const openTask = useCallback((task, day = '') => {
    linkApplied.current = String(task.id)
    setActive(task)
    setActiveDay(typeof day === 'string' ? day : '')
    writeParams({ task: task.id, day: '' })
  }, [writeParams])

  const closeTask = useCallback(() => {
    setActive(null)
    setActiveDay('')
    writeParams({ task: '', day: '', complete: '', travel: '' })
  }, [writeParams])

  // Mở đúng việc theo link: ?task=<id> hoặc ?source_id=&day= (tin Telegram cho người thực hiện).
  useEffect(() => {
    const taskId = searchParams.get('task') || ''
    // complete=1: nút «Xong muộn hơn → mở web» của Telegram — mở việc rồi hộp Xác nhận hoàn thành
    const linkDay = searchParams.get('day') || (searchParams.get('complete') === '1' ? 'complete' : '')
      || (travelLink ? `travel-${travelLink}` : '')
    const linkKey = taskId || (sourceId && linkDay ? `${sourceId}:${linkDay}` : '')
    if (!linkKey || linkApplied.current === linkKey || loading) return
    const found = pickLinkedTask(tasks, { taskId, sourceType: searchParams.get('source_type'), sourceId })
    linkApplied.current = linkKey
    if (!found) return
    setActive(found)
    setActiveDay(searchParams.get('day') || '')
  }, [loading, searchParams, sourceId, tasks, travelLink])

  // Giữ chi tiết đang mở khớp bản mới nhất sau khi tải lại.
  useEffect(() => {
    if (!active) return
    const found = tasks.find((task) => task.id === active.id)
    if (found && found !== active && (
      found.updated_at !== active.updated_at
      || found.status !== active.status
      || found.photo_count !== active.photo_count
      || found.source_status !== active.source_status
      || (found.done_dates || []).join() !== (active.done_dates || []).join()
    )) setActive(found)
  }, [active, tasks])

  const searched = useMemo(() => tasks.filter((task) => matchesQuery(task, query)), [query, tasks])
  const byAssignee = useMemo(
    () => (assigneeId ? searched.filter((task) => String(task.assignee_id) === String(assigneeId)) : searched),
    [assigneeId, searched],
  )
  const filtered = useMemo(
    () => (sourceType ? byAssignee.filter((task) => task.source_type === sourceType) : byAssignee),
    [byAssignee, sourceType],
  )
  const shown = useMemo(() => applyFocus(filtered, focus), [filtered, focus])

  const closedOnly = view === 'closed' || (view === 'list' && !statusParam.split(',').some((item) => item === 'assigned' || item === 'in_progress'))
  const kpis = useMemo(
    () => (closedOnly ? closedKpis(filtered) : openKpis(filtered, { oversee })),
    [closedOnly, filtered, oversee],
  )

  const typeCounts = useMemo(() => {
    const counts = new Map()
    byAssignee.forEach((task) => counts.set(task.source_type, (counts.get(task.source_type) || 0) + 1))
    return SOURCE_ORDER.filter((key) => counts.get(key)).map((key) => ({ key, count: counts.get(key), ...sourceMeta(key) }))
  }, [byAssignee])

  const people = useMemo(() => {
    if (!oversee || view !== 'today') return []
    const scoped = sourceType ? searched.filter((task) => task.source_type === sourceType) : searched
    return peopleToday(scoped)
  }, [oversee, searched, sourceType, view])

  const assigneeOptions = useMemo(() => {
    const seen = new Set()
    const options = []
    const add = (id, label) => {
      if (!id || seen.has(id)) return
      seen.add(id)
      options.push({ value: id, label })
    }
    tasks.forEach((task) => add(task.assignee_id, task.assignee_name || `#${task.assignee_id}`))
    assignees.forEach((item) => add(item.id, `${item.full_name || ''}${item.employee_code ? ` [${item.employee_code}]` : ''}`.trim()))
    return options.sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  }, [assignees, tasks])

  const range = useMemo(() => weekRange(weekAnchor), [weekAnchor])
  const scopeTask = sourceId ? tasks.find((task) => String(task.source_id) === String(sourceId)) : null

  const changeView = (next) => {
    setView(next)
    setFocus('')
    storeView(next)
    const patch = { view: next, focus: '', status: '', period: '' }
    if (next === 'list' && listStatus !== (sourceId ? ALL_STATUSES : OPEN_STATUSES)) patch.status = listStatus
    if (next === 'closed') {
      if (closedKind !== CLOSED_STATUSES) patch.status = closedKind
      if (closedDays !== DEFAULT_CLOSED_PERIOD) patch.period = closedDays
    }
    writeParams(patch)
  }

  // Nút "Hôm nay" của thanh dưới mobile: mở chế độ Hôm nay rồi kéo nhóm việc hôm nay lên đầu trang
  // (?jump=today khi mở từ trang khác, sự kiện TASKS_JUMP_TODAY khi đang ở trang này).
  const [jumpToday, setJumpToday] = useState(() => searchParams.get('jump') === 'today')
  const [jumpTick, setJumpTick] = useState(0)
  useEffect(() => {
    const onJump = () => setJumpToday(true)
    window.addEventListener(TASKS_JUMP_TODAY, onJump)
    return () => window.removeEventListener(TASKS_JUMP_TODAY, onJump)
  }, [])
  useEffect(() => {
    if (searchParams.get('jump') !== 'today') return
    setJumpToday(true)
    writeParams({ jump: '' })
  }, [searchParams, writeParams])
  useEffect(() => {
    if (!jumpToday) return
    if (view !== 'today') {
      changeView('today')
      return
    }
    if (loading) return
    setJumpToday(false)
    setJumpTick((tick) => tick + 1)
    window.requestAnimationFrame(() => {
      const target = document.querySelector('[data-agenda-group="today"]') || document.querySelector('.task-agenda')
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      else window.scrollTo({ top: 0, behavior: 'smooth' })
    })
    // changeView đổi theo mỗi lần render; chỉ cần chạy lại khi cờ / chế độ / trạng thái tải đổi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToday, view, loading])

  const changeWeek = (anchor) => {
    const startDay = startOfWeek(anchor)
    setWeekAnchor(startDay)
    writeParams({ week: startDay.isSame(startOfWeek(dayjs()), 'day') ? '' : startDay.format('YYYY-MM-DD') })
  }

  const changeFocus = (key) => {
    const next = focus === key ? '' : key
    setFocus(next)
    const patch = { focus: next }
    if (view === 'week' && next && !closedOnly) {
      setWeekAnchor(dayjs())
      patch.week = ''
    }
    writeParams(patch)
  }

  const changeSourceType = (value) => {
    setSourceType(value || '')
    writeParams({ source_type: value || '' })
  }

  const changeAssignee = (value) => {
    setAssigneeId(value || '')
    writeParams({ assignee: value || '' })
  }

  const changeListStatus = (value) => {
    setListStatus(value)
    setFocus('')
    writeParams({ status: value === (sourceId ? ALL_STATUSES : OPEN_STATUSES) ? '' : value, focus: '' })
  }

  const changeClosedKind = (value) => {
    setClosedKind(value)
    setFocus('')
    writeParams({ status: value === CLOSED_STATUSES ? '' : value, focus: '' })
  }

  const changeClosedDays = (value) => {
    setClosedDays(value)
    writeParams({ period: value === DEFAULT_CLOSED_PERIOD ? '' : value })
  }

  const clearFilters = () => {
    setQuery('')
    setSourceType('')
    setAssigneeId('')
    setFocus('')
    writeParams({ q: '', source_type: '', assignee: '', focus: '' })
  }

  const clearScope = () => {
    setListStatus(OPEN_STATUSES)
    writeParams({ source_id: '', source_type: '', task: '', day: '', status: '' })
    setSourceType('')
  }

  const filterCount = [sourceType, assigneeId, focus].filter(Boolean).length
    + (view === 'list' && listStatus !== (sourceId ? ALL_STATUSES : OPEN_STATUSES) ? 1 : 0)
    + (view === 'closed' && closedKind !== CLOSED_STATUSES ? 1 : 0)

  const runExport = async (mode) => {
    setExporting(true)
    try {
      const viewLabel = VIEWS.find((item) => item.value === view)?.label || ''
      const metaItems = [
        { label: 'Chế độ xem', value: viewLabel },
        view === 'closed' ? { label: 'Kết thúc trong', value: CLOSED_PERIOD_OPTIONS.find((item) => item.value === closedDays)?.label } : null,
        sourceType ? { label: 'Loại việc', value: sourceMeta(sourceType).label } : null,
        assigneeId ? { label: 'Người phụ trách', value: assigneeOptions.find((item) => String(item.value) === String(assigneeId))?.label } : null,
        focus ? { label: 'Nhóm', value: FOCUS_LABELS[focus] } : null,
        query.trim() ? { label: 'Từ khóa', value: query.trim() } : null,
      ].filter(Boolean)
      const result = await exportTasks(mode, shown, { metaItems })
      if (result?.reason === 'empty') message.info('Không có việc để xuất')
      else if (result?.reason === 'popup_blocked') message.warning('Trình duyệt chặn cửa sổ in')
    } catch (err) {
      message.error(err?.message || 'Không xuất được')
    } finally {
      setExporting(false)
    }
  }

  const exportItems = [
    { key: 'excel', label: 'Excel', onClick: () => runExport('excel') },
    { key: 'pdf', label: 'PDF', onClick: () => runExport('pdf') },
    { key: 'print', label: 'In', onClick: () => runExport('print') },
  ]

  const searchBox = (
    <Input
      allowClear
      prefix={<SearchOutlined />}
      className="task-search"
      placeholder="Tìm công trình, việc, nhân viên, ghi chú"
      value={query}
      onChange={(event) => {
        setQuery(event.target.value)
        writeParams({ q: event.target.value.trim() })
      }}
    />
  )

  const viewSwitch = (
    <Segmented
      className="task-view-switch"
      block={narrow}
      value={view}
      options={VIEWS}
      onChange={changeView}
    />
  )

  const typeSelect = (
    <Select
      allowClear
      placeholder="Loại việc"
      className="task-filter__select"
      value={sourceType || undefined}
      onChange={changeSourceType}
      options={SOURCE_ORDER.map((key) => ({ value: key, label: sourceMeta(key).label }))}
    />
  )
  const assigneeSelect = oversee ? (
    <Select
      allowClear
      showSearch
      placeholder="Người phụ trách"
      className="task-filter__select is-wide"
      optionFilterProp="label"
      value={assigneeId || undefined}
      onChange={changeAssignee}
      options={assigneeOptions}
    />
  ) : null
  const listStatusSelect = view === 'list' ? (
    <Select className="task-filter__select" value={listStatus} onChange={changeListStatus} options={LIST_STATUS_OPTIONS} />
  ) : null
  const closedSelects = view === 'closed' ? (
    <>
      <Select className="task-filter__select is-wide" value={closedKind} onChange={changeClosedKind} options={CLOSED_KIND_OPTIONS} />
      <Select
        className="task-filter__select"
        value={closedDays}
        onChange={changeClosedDays}
        options={CLOSED_PERIOD_OPTIONS.map((item) => ({ ...item, label: item.value ? `Trong ${item.label}` : 'Mọi thời gian' }))}
      />
    </>
  ) : null

  const weekNav = view === 'week' ? (
    <div className="task-weeknav" role="group" aria-label="Chọn tuần">
      <Button icon={<LeftOutlined />} aria-label="Tuần trước" onClick={() => changeWeek(dayjs(range.from).subtract(7, 'day'))} />
      <DatePicker
        picker="week"
        className="task-weeknav__picker"
        value={dayjs(range.from)}
        format={() => (range.current ? `Tuần này · ${range.label}` : range.label)}
        allowClear={false}
        inputReadOnly
        onChange={(value) => value && changeWeek(value)}
      />
      <Button icon={<RightOutlined />} aria-label="Tuần sau" onClick={() => changeWeek(dayjs(range.from).add(7, 'day'))} />
      {range.current ? null : <Button onClick={() => changeWeek(dayjs())}>Tuần này</Button>}
    </div>
  ) : null

  const showExport = view === 'list' || view === 'closed'

  // Chip loại việc: desktop dưới thanh công cụ; mobile cùng hàng với Lọc / Làm mới (cuộn ngang)
  const typeChips = typeCounts.length > 1 || sourceType ? (
    <div className="task-types" role="group" aria-label="Loại việc">
      <button
        type="button"
        className={`task-type${!sourceType ? ' is-active' : ''}`}
        onClick={() => changeSourceType('')}
      >
        Tất cả <b>{byAssignee.length}</b>
      </button>
      {typeCounts.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`task-type${sourceType === item.key ? ' is-active' : ''}`}
          style={{ '--task-accent': item.color }}
          onClick={() => changeSourceType(sourceType === item.key ? '' : item.key)}
        >
          <i />{item.label} <b>{item.count}</b>
        </button>
      ))}
    </div>
  ) : null

  const toolbar = narrow ? (
    <>
      <div className="task-view-row">{viewSwitch}</div>
      <div className="task-view-row">{searchBox}</div>
      <div className="task-mtools">
        <div className="task-mtools__chips">{typeChips}</div>
        <FilterButton iconOnly count={filterCount} onClick={() => setFilterOpen(true)} />
        {oversee ? (
          <Tooltip title="Thống kê xác nhận hoàn thành">
            <Button icon={<AuditOutlined />} onClick={() => setStatsOpen(true)} />
          </Tooltip>
        ) : null}
        <ReloadButton onClick={() => load()} loading={loading} />
        {showExport ? <ExportMenu iconOnly loading={exporting} items={exportItems} /> : null}
      </div>
      {weekNav ? <div className="task-view-row">{weekNav}</div> : null}
      <MaintenanceFilterDrawer
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        activeCount={filterCount}
        onClear={() => {
          clearFilters()
          setFilterOpen(false)
        }}
      >
        <div className="mnt-m-filter-field"><label>Loại việc</label>{typeSelect}</div>
        {assigneeSelect ? <div className="mnt-m-filter-field"><label>Người phụ trách</label>{assigneeSelect}</div> : null}
        {listStatusSelect ? <div className="mnt-m-filter-field"><label>Trạng thái</label>{listStatusSelect}</div> : null}
        {closedSelects ? <div className="mnt-m-filter-field"><label>Đã kết thúc</label>{closedSelects}</div> : null}
      </MaintenanceFilterDrawer>
    </>
  ) : (
    <>
      <PageToolbar
        left={(
          <>
            {viewSwitch}
            {searchBox}
            <FilterButton active={filterOpen} count={filterCount} onClick={() => setFilterOpen((value) => !value)} />
          </>
        )}
        right={(
          <>
            {weekNav}
            {oversee ? (
              <Button icon={<AuditOutlined />} onClick={() => setStatsOpen(true)}>Xác nhận hoàn thành</Button>
            ) : null}
            <ReloadButton onClick={() => load()} loading={loading} />
            {showExport ? <ExportMenu loading={exporting} items={exportItems} /> : null}
          </>
        )}
      />
      {filterOpen ? (
        <div className="task-filter">
          {typeSelect}
          {assigneeSelect}
          {listStatusSelect}
          {closedSelects}
          <Button icon={<ClearOutlined />} disabled={!filterCount && !query} onClick={clearFilters}>Xóa lọc</Button>
        </div>
      ) : null}
    </>
  )

  const showLead = oversee
  let body
  if (view === 'today' && narrow) {
    body = (
      <MobileAgenda
        tasks={shown}
        showLead={showLead}
        canAct={canAct}
        busyKey={busyKey}
        activeId={active?.id}
        onOpen={openTask}
        onStart={start}
        onMarkDay={markDay}
        jumpTick={jumpTick}
      />
    )
  } else if (view === 'week' && narrow) {
    body = (
      <MobileWeek
        tasks={shown.filter(isOpenTask)}
        range={range}
        showLead={showLead}
        canAct={canAct}
        busyKey={busyKey}
        activeId={active?.id}
        onOpen={openTask}
        onStart={start}
        onMarkDay={markDay}
      />
    )
  } else if (view === 'today') {
    body = (
      <TodayAgenda
        tasks={shown}
        showLead={showLead}
        canAct={canAct}
        busyKey={busyKey}
        activeId={active?.id}
        onOpen={openTask}
        onStart={start}
        onMarkDay={markDay}
      />
    )
  } else if (view === 'week') {
    body = (
      <>
        <TimelineLegend />
        <WeekGrid tasks={shown.filter(isOpenTask)} range={range} showLead={showLead} activeId={active?.id} onOpen={openTask} />
      </>
    )
  } else if (view === 'list') {
    body = (
      <TaskListView
        tasks={shown}
        narrow={narrow}
        showLead={showLead}
        canAct={canAct}
        busyKey={busyKey}
        activeId={active?.id}
        onOpen={openTask}
        onStart={start}
        onMarkDay={markDay}
      />
    )
  } else {
    body = <ClosedBoard tasks={shown} showLead={showLead} activeId={active?.id} onOpen={openTask} />
  }

  return (
    <div className={`task-page${narrow ? ' is-narrow' : ''}`}>
      {sourceId ? (
        <Alert
          className="task-scope"
          type="info"
          showIcon
          message={(
            <span>
              Đang xem việc của một phiếu{scopeTask ? <>: <strong>{scopeTask.title}</strong></> : null}
              {scopeTask?.source_path ? <> · <Link to={scopeTask.source_path}>Mở phiếu</Link></> : null}
            </span>
          )}
          action={<Button size="small" onClick={clearScope}>Xem toàn bộ</Button>}
        />
      ) : null}

      <StatCards items={kpis} activeKey={focus || null} onItemClick={changeFocus} loading={loading && !tasks.length} />

      {people.length && narrow ? (
        <PeoplePanel people={people} activeId={assigneeId} onPick={changeAssignee} />
      ) : null}

      <div className="task-layout">
        <div className="task-layout__main">
          <div className="task-panel">
            {toolbar}

            {narrow ? null : typeChips}

            {focus ? (
              <div className="task-focus">
                Đang lọc nhóm «{FOCUS_LABELS[focus] || focus}» · {shown.length} việc
                <Button type="link" size="small" onClick={() => changeFocus(focus)}>Bỏ lọc</Button>
              </div>
            ) : null}

            {loadError ? (
              <Alert
                type="error"
                showIcon
                className="task-error"
                message={loadError}
                action={<Button size="small" onClick={() => load()}>Thử lại</Button>}
              />
            ) : null}

            <Spin spinning={loading && tasks.length > 0}>
              {loading && !tasks.length ? (
                <div className="task-empty">Đang tải việc…</div>
              ) : !shown.length && tasks.length ? (
                <div className="task-empty">
                  Không có việc khớp bộ lọc
                  {query || filterCount ? <Button type="link" onClick={clearFilters}>Xóa lọc</Button> : null}
                </div>
              ) : body}
            </Spin>
          </div>
        </div>

        {people.length && !narrow ? (
          <aside className="task-layout__side">
            <PeoplePanel people={people} activeId={assigneeId} onPick={changeAssignee} />
          </aside>
        ) : null}
      </div>

      <TaskDetailDrawer
        task={active}
        open={Boolean(active)}
        dayKey={activeDay}
        onClose={closeTask}
        assignees={assignees}
        currentUserId={user?.id}
        canAct={canAct(active)}
        canManage={canManage}
        canDeletePhotos={hasPermission(user, 'tasks', 'delete')}
        autoComplete={searchParams.get('complete') === '1'}
        autoTravel={travelLink}
        onChanged={applyUpdatedTask}
      />
      {oversee ? <CompletionStatsDrawer open={statsOpen} onClose={() => setStatsOpen(false)} /> : null}
    </div>
  )
}
