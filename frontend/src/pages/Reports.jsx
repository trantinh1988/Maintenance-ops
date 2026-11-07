import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Alert, Button, Checkbox, DatePicker, Input, Segmented, Select, Tabs, Tooltip, message } from 'antd'
import {
  BarChartOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  FieldTimeOutlined,
  ScheduleOutlined,
  SettingOutlined,
  TeamOutlined,
  UnorderedListOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData } from '../utils/api'
import { filterTechDepartmentUsers } from '../utils/rolePermissions'
import { useAuthStore } from '../store/authStore'
import useIsMobile from '../hooks/useIsMobile'
import { useWorkScheduleSettings } from '../hooks/useWorkScheduleSettings'
import { canManageOvertime } from '../utils/sundayOvertimeUtils'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton, StatCards, TabLabel } from '../components/ui'
import StaffAssignmentStatsPage from './workSchedule/staffAssignmentStats/StaffAssignmentStatsPage'
import ScheduleTaskDetailDrawer from './workSchedule/components/ScheduleTaskDetailDrawer'
import { fetchScheduleTaskDetail } from './workSchedule/utils/fetchScheduleTaskDetail'
import { DATE_PRESETS, matchDatePreset, presetRange } from './workSchedule/datePresets'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import useWorkScheduleBoard from './workSchedule/board/useWorkScheduleBoard'
import {
  boardStats,
  filterBoard,
  fmtHours,
  jobRecordId,
  MAX_RANGE_DAYS,
  SOURCE_OPTIONS,
  SOURCE_WORK_TYPE,
  TEAMS,
  VIEW_MODES,
} from './workSchedule/board/boardModel'
import { exportBoard } from './workSchedule/board/boardExport'
import DayView from './workSchedule/board/components/DayView'
import PersonView from './workSchedule/board/components/PersonView'
import OtNoteModal from './workSchedule/board/components/OtNoteModal'
import OtTicketsModal from './workSchedule/board/components/OtTicketsModal'
import WorkHoursSettingsModal from './workSchedule/board/components/WorkHoursSettingsModal'
import './Maintenance/maintenance.css'
import './workSchedule/workSchedule.css'
import './assignments/components/assignmentDailyStaffing.css'
import './workSchedule/board/board.css'

const { RangePicker } = DatePicker
const VIEW_MODE_KEY = 'workSchedule.boardMode'

const readMode = () => {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === VIEW_MODES.PERSON ? VIEW_MODES.PERSON : VIEW_MODES.DAY
  } catch {
    return VIEW_MODES.DAY
  }
}

/** Khoảng ngày ban đầu theo URL: ?date= (một ngày), ?user_id= (30 ngày tới), mặc định Hôm nay. */
const initialRange = (sp) => {
  const day = sp.get('date')
  if (sp.get('user_id') && !sp.get('task_id')) {
    const start = day && dayjs(day).isValid() && dayjs(day).isBefore(dayjs(), 'day') ? dayjs(day) : dayjs()
    return [start.startOf('day'), dayjs().add(29, 'day').endOf('day')]
  }
  if (day && dayjs(day).isValid()) return [dayjs(day).startOf('day'), dayjs(day).endOf('day')]
  return presetRange('today')
}

const clampRange = ([start, end]) => {
  if (end.diff(start, 'day') + 1 <= MAX_RANGE_DAYS) return [start, end]
  message.info(`Lịch công tác xem tối đa ${MAX_RANGE_DAYS} ngày một lần`)
  return [start, start.add(MAX_RANGE_DAYS - 1, 'day').endOf('day')]
}

/**
 * Lịch công tác (/reports/employee) — ngày → việc → người, tách Kỹ thuật / Đội ngoài.
 * Dữ liệu: GET /api/work-schedule/board/ (một nguồn với tab Thống kê KPI); OT = bảng OT Chấm công + Phiên OT.
 * Lịch chỉ để xem: sửa người làm trên lưới phân công của phiếu nguồn (Drawer chi tiết → Mở phiếu).
 */
const Reports = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const user = useAuthStore((s) => s.user)
  const canEditOvertime = canManageOvertime(user)
  const { config: scheduleConfig, saveSettings: saveScheduleSettings } = useWorkScheduleSettings()
  const sp = useMemo(() => new URLSearchParams(location.search), [location.search])

  const [tab, setTab] = useState(() => (sp.get('view') === 'stats' ? 'stats' : 'schedule'))
  const [team, setTeam] = useState(() => (sp.get('team') === 'external' ? 'external' : 'tech'))
  const [mode, setMode] = useState(readMode)
  const [dateRange, setDateRange] = useState(() => initialRange(sp))
  const [userId, setUserId] = useState(() => {
    const id = Number(sp.get('user_id'))
    return Number.isFinite(id) && id > 0 ? id : null
  })
  const [sources, setSources] = useState(() => (
    SOURCE_OPTIONS.some((o) => o.value === sp.get('work_type')) ? [sp.get('work_type')] : []
  ))
  const [q, setQ] = useState('')
  const [otOnly, setOtOnly] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [peopleOptions, setPeopleOptions] = useState([])
  const [detail, setDetail] = useState({ open: false, loading: false, record: null })
  const [otTarget, setOtTarget] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [statsUserOptions, setStatsUserOptions] = useState([])

  // Tab Thống kê KPI lọc người theo phòng ban (Kỹ thuật / Đội ngoài) → cần department
  useEffect(() => {
    if (tab !== 'stats' || statsUserOptions.length) return
    api.get('/users', { params: { role: 'technician', status: 'active' } })
      .then((res) => {
        setStatsUserOptions(filterTechDepartmentUsers(getResponseData(res) || []).map((u) => ({
          value: u.id,
          department: u.department || '',
          label: u.employee_code ? `${u.employee_code} — ${u.full_name || u.username || u.id}` : (u.full_name || u.username || String(u.id)),
        })))
      })
      .catch(() => {})
  }, [tab, statsUserOptions.length])

  const hasOt = TEAMS[team].hasOt
  const { data, loading, error, reload } = useWorkScheduleBoard({ dateRange, team, userId, sources })
  const board = useMemo(() => filterBoard(data, { q, otOnly: hasOt && otOnly }), [data, q, otOnly, hasOt])
  const stats = useMemo(() => boardStats(board), [board])

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode)
    } catch {
      // trình duyệt chặn bộ nhớ: chỉ mất chế độ xem đã nhớ
    }
  }, [mode])

  // Danh sách người cho bộ lọc: lấy từ lần tải không lọc người (cả người chưa có việc)
  useEffect(() => {
    if (!data || userId) return
    setPeopleOptions(data.people.map((p) => ({
      value: p.user_id,
      label: p.employee_code ? `${p.full_name} [${p.employee_code}]` : p.full_name,
    })))
  }, [data, userId])

  const openDetail = useCallback(async (workType, id, date, extra = {}) => {
    setDetail({ open: true, loading: true, record: null })
    try {
      const record = await fetchScheduleTaskDetail(workType, id, { date, ...extra })
      setDetail({ open: true, loading: false, record })
    } catch {
      message.error('Không tải được chi tiết lịch công tác')
      setDetail({ open: true, loading: false, record: null })
    }
  }, [])

  // Deep link ?task_id=&work_type=&date= (Dashboard, Tổng quan Nhân sự): mở chi tiết rồi bỏ khỏi URL
  useEffect(() => {
    const taskId = Number(sp.get('task_id'))
    if (!Number.isFinite(taskId) || taskId <= 0) return
    openDetail(sp.get('work_type') || 'incident', taskId, sp.get('date') || undefined)
    const next = new URLSearchParams(sp)
    next.delete('task_id')
    navigate({ pathname: location.pathname, search: next.toString() ? `?${next}` : '' }, { replace: true })
  }, [sp, openDetail, navigate, location.pathname])

  const onOpenJob = (job, day) => {
    const id = jobRecordId(job)
    if (!id) {
      message.warning('Không xác định được phiếu nguồn')
      return
    }
    // Bảo trì gom nhiều hệ thống cùng công trình → chi tiết hiện đủ hệ thống / đợt như trên lịch
    openDetail(SOURCE_WORK_TYPE[job.source], id, day.date, job.source === 'maintenance'
      ? { system_type_names: job.systems, so_thu_tu_dot_list: job.dots }
      : {})
  }

  const onOpenCell = (person, day) => {
    setUserId(person.user_id)
    setDateRange([dayjs(day.date).startOf('day'), dayjs(day.date).endOf('day')])
    setMode(VIEW_MODES.DAY)
  }

  const applyPreset = (key) => {
    const range = presetRange(key)
    if (range) setDateRange(range)
  }
  const onRangeChange = (dates) => {
    if (!dates?.[0] || !dates?.[1]) return
    setDateRange(clampRange([dates[0].startOf('day'), dates[1].endOf('day')]))
  }

  const resetFilters = () => {
    setUserId(null)
    setSources([])
    setQ('')
    setOtOnly(false)
  }
  const filterCount = (userId ? 1 : 0) + (sources.length ? 1 : 0) + (q.trim() ? 1 : 0) + (hasOt && otOnly ? 1 : 0)
  const filterText = [
    userId ? peopleOptions.find((o) => o.value === userId)?.label : null,
    sources.length ? SOURCE_OPTIONS.filter((o) => sources.includes(o.value)).map((o) => o.label).join(', ') : null,
    q.trim() ? `"${q.trim()}"` : null,
    hasOt && otOnly ? 'Có OT' : null,
  ].filter(Boolean).join(' · ')

  const rangeDays = dateRange[1].startOf('day').diff(dateRange[0].startOf('day'), 'day') + 1

  const filterFields = (
    <>
      <Select
        allowClear
        showSearch
        optionFilterProp="label"
        placeholder="Nhân viên"
        value={userId ?? undefined}
        onChange={(v) => setUserId(v ?? null)}
        options={peopleOptions}
        style={{ minWidth: 220 }}
      />
      <Select
        mode="multiple"
        allowClear
        maxTagCount="responsive"
        placeholder="Loại việc"
        value={sources}
        onChange={setSources}
        options={SOURCE_OPTIONS}
        style={{ minWidth: 220 }}
      />
      <Input
        allowClear
        placeholder="Tìm công trình / việc"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        style={{ width: 220 }}
      />
      {hasOt ? (
        <Checkbox checked={otOnly} onChange={(e) => setOtOnly(e.target.checked)}>Chỉ việc có OT</Checkbox>
      ) : null}
    </>
  )

  const kpiItems = stats ? [
    {
      key: 'jobs',
      label: 'Việc',
      value: stats.jobs,
      tone: 'info',
      icon: <ScheduleOutlined />,
      hint: rangeDays > 1 ? `${stats.jobDays} lượt theo ngày` : null,
    },
    {
      key: 'people',
      label: 'Người có lịch',
      value: stats.people,
      suffix: stats.roster ? `/ ${stats.roster}` : null,
      tone: 'success',
      icon: <TeamOutlined />,
      hint: !userId && stats.idle ? `${stats.idle} người chưa có lịch` : null,
    },
    {
      key: 'person_days',
      label: 'Ngày công',
      value: String(stats.personDays).replace('.', ','),
      tone: 'neutral',
      icon: <CalendarOutlined />,
    },
    ...(hasOt ? [{
      key: 'ot',
      label: 'Giờ OT',
      value: fmtHours(stats.otHours),
      tone: 'accent',
      icon: <FieldTimeOutlined />,
      hint: [
        stats.running ? `${stats.running} đang OT` : null,
        stats.pending ? `${stats.pending} chờ duyệt` : null,
      ].filter(Boolean).join(' · ') || 'Theo bảng OT Chấm công',
    }] : []),
    ...(hasOt && stats.otUnmatched ? [{
      key: 'ot_unmatched',
      label: 'OT không có lịch',
      value: stats.otUnmatched,
      tone: 'danger',
      icon: <WarningOutlined />,
      hint: 'Có giờ OT nhưng không có tên trên lưới ngày đó',
    }] : []),
  ] : []

  const scheduleView = (
    <>
      <PageToolbar
        left={(
          <>
            <Segmented
              value={team}
              onChange={setTeam}
              options={[
                { label: TEAMS.tech.label, value: 'tech' },
                { label: TEAMS.external.label, value: 'external' },
              ]}
            />
            <Select
              value={matchDatePreset(dateRange) || 'custom'}
              onChange={applyPreset}
              options={DATE_PRESETS}
              style={{ width: isMobile ? 120 : 132 }}
              aria-label="Khoảng ngày nhanh"
            />
            {!isMobile ? (
              <RangePicker
                value={dateRange}
                onChange={onRangeChange}
                format="DD/MM/YYYY"
                allowClear={false}
                style={{ width: 240 }}
              />
            ) : null}
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { label: isMobile ? null : 'Theo ngày', value: VIEW_MODES.DAY, icon: <UnorderedListOutlined /> },
                { label: isMobile ? null : 'Theo người', value: VIEW_MODES.PERSON, icon: <TeamOutlined /> },
              ]}
            />
          </>
        )}
        right={(
          <>
            <FilterButton
              iconOnly={isMobile}
              active={!isMobile && filterVisible}
              count={filterCount}
              onClick={() => setFilterVisible((v) => !v)}
            />
            {canEditOvertime && hasOt ? (
              <Tooltip title="Giờ hành chính & OT tự tính">
                <Button icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)} aria-label="Giờ hành chính" />
              </Tooltip>
            ) : null}
            <ReloadButton onClick={reload} loading={loading} />
            <ExportMenu
              iconOnly={isMobile}
              items={[
                { key: 'excel', label: 'Excel (.xlsx)', onClick: () => exportBoard('excel', { board, team, stats, filterText }) },
                { key: 'pdf', label: 'PDF', onClick: () => exportBoard('pdf', { board, team, stats, filterText }) },
                { key: 'print', label: 'In', onClick: () => exportBoard('print', { board, team, stats, filterText }) },
              ]}
            />
          </>
        )}
      />

      {!isMobile && filterVisible ? (
        <div className="ui-filter-panel">
          {filterFields}
          {filterCount ? (
            <Button type="link" className="ui-filter-clear" onClick={resetFilters}>Xóa lọc</Button>
          ) : null}
        </div>
      ) : null}

      <MaintenanceFilterDrawer
        open={isMobile && filterVisible}
        onClose={() => setFilterVisible(false)}
        activeCount={filterCount}
        onClear={resetFilters}
        onApply={() => setFilterVisible(false)}
      >
        <div className="mnt-m-filter-field">
          <label>Khoảng ngày</label>
          <RangePicker value={dateRange} onChange={onRangeChange} format="DD/MM/YYYY" allowClear={false} style={{ width: '100%' }} />
        </div>
        <div className="wsb-m-filters">{filterFields}</div>
      </MaintenanceFilterDrawer>

      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}

      <StatCards
        items={kpiItems}
        loading={loading && !data}
        activeKey={otOnly ? 'ot' : null}
        onItemClick={(key) => {
          if (key === 'ot') setOtOnly((v) => !v)
          if (key === 'ot_unmatched') setMode(VIEW_MODES.DAY)
        }}
      />

      {mode === VIEW_MODES.PERSON ? (
        <PersonView board={board} showOt={hasOt} loading={loading} onOpenCell={onOpenCell} />
      ) : (
        <div className={loading ? 'wsb-loading' : undefined}>
          <DayView
            board={board}
            showOt={hasOt}
            showEmptyDays={rangeDays <= 31 && !q.trim() && !otOnly}
            onOpenJob={onOpenJob}
            onOtJob={canEditOvertime && hasOt ? (job, day) => setOtTarget({ job, day }) : null}
          />
        </div>
      )}

      {hasOt ? (
        <div className="wsb-legend">
          <ClockCircleOutlined /> N / S / C = ca trên lưới phân công · PT = người phụ trách ·
          OT lấy từ bảng OT Chấm công (gồm Phiên OT đã duyệt); &quot;Đang OT&quot; / &quot;chờ duyệt&quot; = Phiên OT chưa xong.
          Sửa người làm: mở chi tiết việc → Mở phiếu → lưới phân công.
        </div>
      ) : (
        <div className="wsb-legend">
          N / S / C = ca trên lưới phân công · PT = người phụ trách · Đội ngoài không tính OT và không chấm công.
        </div>
      )}
    </>
  )

  return (
    <div className="ws-page">
      <Tabs
        className="ws-page-tabs"
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'schedule',
            label: <TabLabel icon={<CalendarOutlined />} label="Lịch công tác" count={tab === 'schedule' ? stats?.jobs : null} />,
          },
          { key: 'stats', label: <TabLabel icon={<BarChartOutlined />} label="Thống kê KPI" /> },
        ]}
      />

      {tab === 'stats' ? (
        <StaffAssignmentStatsPage userOptions={statsUserOptions} isMobile={isMobile} />
      ) : scheduleView}

      <ScheduleTaskDetailDrawer
        open={detail.open}
        record={detail.record}
        loading={detail.loading}
        onClose={() => setDetail({ open: false, loading: false, record: null })}
      />
      {/* Việc do phiếu OT quản lý (job.ot_managed) → chỉ xem phiếu; ngày trước / việc ngoài phạm vi → ghi giờ kiểu cũ */}
      <OtTicketsModal
        target={otTarget?.job?.ot_managed ? otTarget : null}
        managedFrom={board?.ot_managed_from}
        onClose={() => setOtTarget(null)}
      />
      <OtNoteModal
        target={otTarget?.job?.ot_managed ? null : otTarget}
        scheduleConfig={scheduleConfig}
        onClose={() => setOtTarget(null)}
        onSaved={() => {
          setOtTarget(null)
          reload()
        }}
      />
      <WorkHoursSettingsModal
        open={settingsOpen}
        config={scheduleConfig}
        onClose={() => setSettingsOpen(false)}
        onSave={saveScheduleSettings}
      />
    </div>
  )
}

export default Reports
