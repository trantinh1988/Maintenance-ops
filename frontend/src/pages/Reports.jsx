import { useEffect, useRef, useState, useCallback, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Card,
  DatePicker,
  Select,
  Button,
  Table,
  Space,
  message,
  Spin,
  Row,
  Col,
  Statistic,
  Tag,
  Divider,
  Descriptions,
  Progress,
  Empty,
  Tooltip,
  Badge,
  Input,
  Modal,
  Form,
  Popconfirm,
  Checkbox,
  TimePicker,
  InputNumber,
  Alert,
  Segmented,
} from 'antd'
import {
  DownloadOutlined,
  SearchOutlined,
  FilterOutlined,
  ReloadOutlined,
  PieChartOutlined,
  CalendarOutlined,
  UserOutlined,
  HomeOutlined,
  ToolOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  AppstoreOutlined,
  EnvironmentOutlined,
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  FieldTimeOutlined,
  SettingOutlined,
  UnorderedListOutlined,
  BarChartOutlined,
} from '@ant-design/icons'
import api, { getResponseData, getAllPaginatedData } from '../utils/api'
import { hasPermission } from '../utils/permissions'
import { filterTechDepartmentUsers, filterTechnicianUsers } from '../utils/rolePermissions'
import { expandTasksByCalendarDay } from '../utils/scheduleExpandUtils'
import { formatNameWithShift } from './assignments/staffingUtils'
import { reportsCacheManager } from '../utils/reportsCacheManager'
import { sortByDateNewestFirst, processInChunks, debounce } from '../utils/reportsOptimizations'
import { lazyFetchDataSources } from '../utils/reportsFetchLogic'
import { fetchReportDataOptimized } from '../utils/fetchReportDataOptimized'
import {
  canManageOvertime,
  mergeOvertimeDates,
  normalizeDateList,
  removeOvertimeDates,
  getOvertimeReasonLabel,
  buildOvertimeNotePayload,
  sanitizeSaturdayOvertimeDates,
  getOvertimeExportFields,
  mapRowToOvertimeExportCells,
  getOvertimeNoteFormDefaults,
  hasManualOvertimeAssignment,
  hasOtEligibleAssignee,
  isOffDayDate,
  formatOtPreviewLabel,
  OVERNIGHT_RANGE_HINT,
  previewOtHours,
  buildOtClearedNotePayload,
  DEFAULT_LUNCH_BREAK_MINUTES,
  DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
  DEFAULT_AFTER_HOURS_GRACE_MINUTES,
} from '../utils/sundayOvertimeUtils'
import { useWorkScheduleSettings } from '../hooks/useWorkScheduleSettings'
import { useAuthStore } from '../store/authStore'
import dayjs from 'dayjs'
import { preloadLogo } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import {
  WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY,
  STATUS_LABELS,
  STATUS_COLORS,
  WORK_TYPE_LABELS,
  WORK_TYPE_COLORS,
  OVERTIME_FILTER_OPTIONS,
  WORK_SCHEDULE_VIEW_MODE_KEY,
  WORK_SCHEDULE_VIEW_MODES,
} from './workSchedule/constants'
import { matchesOvertimeFilter } from './workSchedule/filters'
import StaffAssignmentStatsPage from './workSchedule/staffAssignmentStats/StaffAssignmentStatsPage'
import {
  exportWorkScheduleExcel,
  exportWorkSchedulePdf,
  printWorkScheduleReport,
  resolveScheduleFilterLabels,
} from './workSchedule/workScheduleReportExport'
import { loadProjectScheduleTasks } from '../utils/workSchedule/projectScheduleAdapter'
import {
  formatDateRange,
} from '../utils/constructionWorkDisplayUtils'
import ScheduleTaskDetailDrawer from './workSchedule/components/ScheduleTaskDetailDrawer'
import ScheduleDesktopList from './workSchedule/components/ScheduleDesktopList'
import ScheduleFilterPanel from './workSchedule/components/ScheduleFilterPanel'
import ScheduleKpiRow from './workSchedule/components/ScheduleKpiRow'
import ScheduleMobileList from './workSchedule/components/mobile/ScheduleMobileList'
import { fetchScheduleTaskDetail } from './workSchedule/utils/fetchScheduleTaskDetail'
import ExportMenuButton from './Maintenance/components/ExportMenuButton'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import useIsMobile from '../hooks/useIsMobile'
import './Maintenance/maintenance.css'
import './constructionWork/constructionWork.css'
import './workSchedule/workSchedule.css'

const { RangePicker } = DatePicker

const getTodayDateRange = () => {
  const today = dayjs().startOf('day')
  return [today, today]
}

/** Khoảng lịch sắp tới (Hôm nay → +N-1 ngày). Dùng cho FAB NV. */
const getUpcomingDateRange = (days = 30, focusDay = null) => {
  const today = dayjs().startOf('day')
  const end = today.add(Math.max(1, days) - 1, 'day').endOf('day')
  let start = today
  if (focusDay && dayjs(focusDay).isValid()) {
    const focus = dayjs(focusDay).startOf('day')
    if (focus.isBefore(start, 'day')) start = focus
  }
  return [start, end]
}

/** Khoảng lịch gần đây (Hôm nay − (N-1) ngày → Hôm nay). Dùng cho nút lọc nhanh. */
const getRecentDateRange = (days = 30) => {
  const today = dayjs().startOf('day')
  const n = Math.max(1, days)
  const start = today.subtract(n - 1, 'day').startOf('day')
  const end = today.endOf('day')
  return [start, end]
}

/** FAB: khớp dòng lịch với task_id đã chọn */
function rowMatchesFocusTask(row, focusId) {
  if (focusId == null || !row) return true
  const fid = Number(focusId)
  if (Number(row.task_id) === fid || Number(row.source_id) === fid) return true
  const refs = row.task_refs
  if (!Array.isArray(refs)) return false
  return refs.some(
    (tr) => Number(tr?.task_id) === fid || Number(tr?.source_id) === fid,
  )
}

const CELL_NOWRAP = {
  display: 'block',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '100%',
}

/** Incident.daily_staffing (flat rows) → shape {days:[{work_date, user_ids, assignments, users}]} như PersonnelTask. */
function buildIncidentDailyStaffingDays(flatRows) {
  const byDate = new Map()
  ;(Array.isArray(flatRows) ? flatRows : []).forEach((row) => {
    const workDate = row?.work_date ? String(row.work_date).slice(0, 10) : null
    if (!workDate || row?.user_id == null) return
    if (!byDate.has(workDate)) byDate.set(workDate, [])
    byDate.get(workDate).push(row)
  })
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([workDate, dayRows]) => {
      const assignments = dayRows.map((r) => ({
        user_id: r.user_id,
        shift: r.shift || 'full',
        name: r.user_name || null,
      }))
      return {
        work_date: workDate,
        user_ids: dayRows.map((r) => r.user_id),
        assignments,
        users: assignments.map((a) => ({ id: a.user_id, name: a.name, shift: a.shift })),
      }
    })
}

/** Module được ghi theo nguồn dòng lịch — khớp write_modules ở backend (views.py). */
const SOURCE_WRITE_MODULES = {
  personnel_task: ['assignments_maintenance', 'maintenance_plans'],
  construction_work: ['assignments_construction'],
  repair: ['repairs', 'repairs_revenue'],
  incident: ['incidents', 'assignments_incidents'],
  project_task: ['projects'],
}

/** Chỉ cho sửa nhân viên khi có quyền sửa ở mọi phiếu nguồn của dòng lịch. */
function canEditRowEmployees(user, record) {
  const refs = Array.isArray(record?.task_refs) && record.task_refs.length
    ? record.task_refs
    : [{ source: record?.source }]
  const sources = refs.map((tr) => tr?.source).filter(Boolean)
  if (!sources.length) return false
  return sources.every((source) => (
    (SOURCE_WRITE_MODULES[source] || []).some((module) => hasPermission(user, module, 'edit'))
  ))
}

/** Ghi nhân viên dòng lịch xuống DB — đồng bộ Tổng quan / Ngoài công trình. */
async function persistRowEmployeesToBackend(record, userIds) {
  const normalizedIds = (Array.isArray(userIds) ? userIds : [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id))

  const refs = Array.isArray(record?.task_refs) && record.task_refs.length
    ? record.task_refs
    : [{
        source: record?.source,
        task_id: record?.task_id ?? record?.personnel_task_id ?? record?.original_task_id,
        source_id: record?.source_id,
      }]

  const dateStr = record?.execution_date
    ? dayjs(record.execution_date).format('YYYY-MM-DD')
    : null

  const seen = new Set()
  const patches = []
  refs.forEach((tr) => {
    const source = tr?.source
    if (!source) return
    if (source === 'personnel_task') {
      const id = tr.task_id ?? tr.source_id
      if (id == null || seen.has(`pt:${id}`)) return
      seen.add(`pt:${id}`)
      patches.push(api.patch(`/personnel/tasks/${id}/`, { user_ids: normalizedIds }))
      return
    }
    if (source === 'construction_work') {
      const id = tr.source_id ?? tr.task_id
      if (id == null || seen.has(`cw:${id}`)) return
      seen.add(`cw:${id}`)
      patches.push(api.patch(`/construction-works/${id}/`, { employee_ids: normalizedIds }))
      return
    }
    if (source === 'repair') {
      const id = tr.source_id ?? tr.task_id
      if (id == null || seen.has(`rp:${id}`)) return
      seen.add(`rp:${id}`)
      patches.push(api.patch(`/repairs/${id}/`, { assigned_to_ids: normalizedIds }))
      return
    }
    if (source === 'incident') {
      const id = tr.source_id ?? tr.task_id
      if (id == null || seen.has(`inc:${id}`)) return
      seen.add(`inc:${id}`)
      patches.push(api.patch(`/incidents/${id}/`, { assigned_user_ids: normalizedIds }))
      return
    }
    if (source === 'project_task') {
      const id = tr.task_id ?? tr.source_id
      if (id == null || !dateStr || seen.has(`prj:${id}:${dateStr}`)) return
      seen.add(`prj:${id}:${dateStr}`)
      patches.push(api.put(`/project-tasks/${id}/daily-staffing/`, {
        days: [{ work_date: dateStr, user_ids: normalizedIds }],
        replace_range: false,
        personnel_ids: normalizedIds,
      }))
    }
  })

  if (patches.length === 0) {
    throw new Error('Không xác định được nguồn lịch để lưu nhân viên')
  }
  await Promise.all(patches)
}

/** Đẩy override localStorage cũ lên server (một lần), rồi xóa local. */
async function flushLocalEmployeeOverrides(rows, overrides) {
  if (!overrides || typeof overrides !== 'object') return {}
  const remaining = { ...overrides }
  const entries = Object.entries(overrides)
  if (!entries.length) return remaining

  await Promise.all(entries.map(async ([rowId, ov]) => {
    const row = (Array.isArray(rows) ? rows : []).find((r) => r && String(r.id) === String(rowId))
    if (!row) return
    const userIds = Array.isArray(ov?.user_ids)
      ? ov.user_ids
      : (Array.isArray(ov?.user_names) ? ov.user_names.map((u) => u.user_id).filter(Boolean) : [])
    if (!userIds.length) return
    try {
      await persistRowEmployeesToBackend(row, userIds)
      delete remaining[rowId]
    } catch (err) {
      console.warn('[WorkSchedule] flush override failed', rowId, err)
    }
  }))

  try {
    localStorage.setItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY, JSON.stringify(remaining))
  } catch (_) {}
  return remaining
}

const Reports = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const user = useAuthStore((state) => state.user)
  const canEditOvertime = canManageOvertime(user)
  const { config: scheduleConfig, loading: scheduleSettingsLoading, saveSettings: saveScheduleSettings } = useWorkScheduleSettings()
  const [overtimeSettingsOpen, setOvertimeSettingsOpen] = useState(false)
  const [overtimeSettingsForm] = Form.useForm()
  const [overtimeNoteModalOpen, setOvertimeNoteModalOpen] = useState(false)
  const [overtimeNoteForm] = Form.useForm()
  const [savingOvertimeSettings, setSavingOvertimeSettings] = useState(false)
  const [loading, setLoading] = useState(false)
  const [scheduleDetailOpen, setScheduleDetailOpen] = useState(false)
  const [scheduleDetailLoading, setScheduleDetailLoading] = useState(false)
  const [scheduleDetailRecord, setScheduleDetailRecord] = useState(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const scheduleDeepLinkRef = useRef(null)
  /** FAB deep-link: giữ task/user sau khi URL bỏ task_id — để merge vào danh sách nếu filter miss */
  const fabScheduleFocusRef = useRef(null)
  /** FAB: pin đúng 1 task trên bảng lịch */
  const [focusTaskId, setFocusTaskId] = useState(null)
  
  // Pre-load logo khi component mount
  useEffect(() => {
    preloadLogo().catch(err => {
      console.warn('Failed to preload logo:', err)
    })
  }, [])
  
  // Determine active tab from route
  const getActiveTabFromRoute = () => {
    return 'employee' // Only employee tab (Lịch công tác) is available
  }
  
  // Get default work_type from URL search params (FAB Lịch công tác deep-link)
  const getDefaultWorkType = () => {
    const searchParams = new URLSearchParams(location.search)
    // FAB tìm NV: không khóa loại xuất — hiện đủ lịch của nhân viên
    if (searchParams.get('user_id')) return null
    const workTypeParam = searchParams.get('work_type')
    const allowed = ['maintenance', 'incident', 'construction', 'repair', 'project']
    if (workTypeParam && allowed.includes(workTypeParam)) {
      return workTypeParam
    }
    return null
  }

  const getDefaultUserId = () => {
    const raw = new URLSearchParams(location.search).get('user_id')
    const id = parseInt(raw, 10)
    return Number.isFinite(id) && id > 0 ? id : null
  }

  const getDefaultDateRange = () => {
    const sp = new URLSearchParams(location.search)
    const day = sp.get('date')
    const userId = sp.get('user_id')
    // FAB tìm NV → lịch công tác: hiện cả task đã chọn (nếu quá khứ) và lịch sắp tới
    if (userId) {
      return getUpcomingDateRange(30, day)
    }
    if (day && dayjs(day).isValid()) {
      const d = dayjs(day)
      return [d.startOf('day'), d.endOf('day')]
    }
    return getTodayDateRange()
  }
  
  const [activeTab, setActiveTab] = useState(getActiveTabFromRoute())
  // Mặc định lọc "Hôm nay" khi mở trang; FAB có thể truyền ?date=
  const [dateRange, setDateRange] = useState(getDefaultDateRange)
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedZone, setSelectedZone] = useState(null)
  const [selectedBuilding, setSelectedBuilding] = useState(null)
  const [selectedUser, setSelectedUser] = useState(getDefaultUserId)
  const [selectedSystem, setSelectedSystem] = useState(null)
  const [selectedWorkType, setSelectedWorkType] = useState(getDefaultWorkType())
  const [selectedOvertimeFilter, setSelectedOvertimeFilter] = useState('all')
  const [buildings, setBuildings] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [reportData, setReportData] = useState([])
  const [reportSummary, setReportSummary] = useState({})
  const [quickDateStats, setQuickDateStats] = useState({
    today: 0,
    last3: 0,
    last7: 0,
    last30: 0,
  })
  // Khởi tạo từ localStorage ngay để sau khi refresh, override đã có trước khi fetchReportData chạy
  const [employeeOverrides, setEmployeeOverrides] = useState(() => {
    try {
      const raw = localStorage.getItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY)
      const parsed = raw ? JSON.parse(raw) : {}
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch (_) {
      return {}
    }
  })
  const employeeOverridesRef = useRef(employeeOverrides)
  employeeOverridesRef.current = employeeOverrides
  const [exportLoading, setExportLoading] = useState(false)
  const [currentTime, setCurrentTime] = useState(dayjs()) // Thời gian hiện tại để cập nhật real-time
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [filterVisible, setFilterVisible] = useState(false)
  const [selectedRowKeys, setSelectedRowKeys] = useState([]) // Cho checkbox selection
  const [overtimeLoading, setOvertimeLoading] = useState(false)
  const abortControllerRef = useRef(null) // GIAI ĐOẠN 1: Request abort
  const groupingWorkerRef = useRef(null) // GIAI ĐOẠN 2: Web Worker
  const [editEmployeeModalVisible, setEditEmployeeModalVisible] = useState(false)
  const [editingRecord, setEditingRecord] = useState(null)
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(false)
  const [autoRefreshInterval, setAutoRefreshInterval] = useState(30000) // 30 giây mặc định
  const [form] = Form.useForm()
  const [viewMode, setViewMode] = useState(() => {
    try {
      const saved = localStorage.getItem(WORK_SCHEDULE_VIEW_MODE_KEY)
      if (
        saved === WORK_SCHEDULE_VIEW_MODES.LIST
        || saved === WORK_SCHEDULE_VIEW_MODES.CARD
        || saved === WORK_SCHEDULE_VIEW_MODES.STATS
      ) {
        return saved
      }
    } catch (_) {}
    return WORK_SCHEDULE_VIEW_MODES.CARD
  })
  const isStatsView = activeTab === 'employee' && viewMode === WORK_SCHEDULE_VIEW_MODES.STATS
  const staffStatsUserOptions = useMemo(
    () => (users || []).map((u) => ({
      value: u.id,
      department: u.department || '',
      label: u.employee_code
        ? `${u.employee_code} — ${u.full_name || u.username || u.id}`
        : (u.full_name || u.username || String(u.id)),
    })),
    [users],
  )
  useEffect(() => {
    try {
      localStorage.setItem(WORK_SCHEDULE_VIEW_MODE_KEY, viewMode)
    } catch (_) {}
  }, [viewMode])

  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const [availableYearsFromData, setAvailableYearsFromData] = useState([]) // Năm có dữ liệu (từ cột Ngày) - chỉ cho Lịch công tác
  const { years: operatingYearsList } = useOperatingYears()
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  useEffect(() => {
    fetchBuildings()
    fetchBuildingsTree()
    fetchUsers()
    fetchSystemTypes()
  }, [])

  useEffect(() => {
    const tab = getActiveTabFromRoute()
    setActiveTab(tab)
    // FAB deep-link: ?work_type=&user_id=&date=
    const sp = new URLSearchParams(location.search)
    const hasUser = Boolean(sp.get('user_id'))
    if (hasUser) {
      setSelectedWorkType(null)
    } else {
      const defaultWorkType = getDefaultWorkType()
      if (defaultWorkType !== null) {
        setSelectedWorkType(defaultWorkType)
      }
    }
    const defaultUser = getDefaultUserId()
    if (defaultUser != null) {
      setSelectedUser(defaultUser)
    }
    const day = sp.get('date')
    if (hasUser) {
      // FAB đang pin 1 task → giữ đúng ngày task, không bung 30 ngày (tránh loạt dòng Bảo trì)
      const fab = fabScheduleFocusRef.current
      const focusDay = fab?.taskId ? (fab.date || day) : day
      if (fab?.taskId && focusDay && dayjs(focusDay).isValid()) {
        const d = dayjs(focusDay)
        setDateRange([d.startOf('day'), d.endOf('day')])
      } else {
        setDateRange(getUpcomingDateRange(30, day))
      }
    } else if (day && dayjs(day).isValid()) {
      const d = dayjs(day)
      setDateRange([d.startOf('day'), d.endOf('day')])
    }
  }, [location.pathname, location.search])

  const openScheduleTaskDetail = useCallback(async (workType, taskId, options = {}) => {
    setScheduleDetailOpen(true)
    setScheduleDetailLoading(true)
    setScheduleDetailRecord(null)
    try {
      const record = await fetchScheduleTaskDetail(workType, taskId, options)
      setScheduleDetailRecord(record)
    } catch (err) {
      console.warn('[Reports] schedule detail failed', err)
      message.error('Không tải được chi tiết lịch công tác')
      setScheduleDetailRecord(null)
    } finally {
      setScheduleDetailLoading(false)
    }
  }, [])

  // FAB: ?task_id=&work_type= → mở Drawer Chi tiết (giữ danh sách NV / lịch sắp tới)
  useEffect(() => {
    const sp = new URLSearchParams(location.search)
    const raw = sp.get('task_id')
    if (!raw) {
      scheduleDeepLinkRef.current = null
      return
    }
    const taskId = Number(raw)
    if (!Number.isFinite(taskId) || taskId <= 0) return
    const workType = sp.get('work_type') || 'incident'
    const focusDate = (sp.get('date') || '').toString().slice(0, 10)
    const userIdRaw = sp.get('user_id')
    const userId = userIdRaw ? Number(userIdRaw) : null
    const key = `${workType}:${taskId}:${focusDate}`
    if (scheduleDeepLinkRef.current === key) return
    scheduleDeepLinkRef.current = key
    fabScheduleFocusRef.current = {
      workType,
      taskId,
      date: focusDate || null,
      userId: Number.isFinite(userId) && userId > 0 ? userId : null,
    }
    // Pin đúng task FAB đã chọn trên bảng
    setFocusTaskId(taskId)
    if (userId != null && Number.isFinite(userId) && userId > 0) {
      setSelectedUser(userId)
      setSelectedWorkType(null)
    }
    // Thu hẹp ngày quanh task đã chọn để dòng hiện trong bảng
    if (focusDate && dayjs(focusDate).isValid()) {
      const d = dayjs(focusDate)
      setDateRange([d.startOf('day'), d.endOf('day')])
    }
    openScheduleTaskDetail(workType, taskId, { date: focusDate || undefined })
    sp.delete('task_id')
    // work_type chỉ dùng mở drawer — bỏ khỏi URL để không lọc bảng theo loại
    if (sp.get('user_id')) sp.delete('work_type')
    const qs = sp.toString()
    navigate(
      { pathname: location.pathname, search: qs ? `?${qs}` : '' },
      { replace: true },
    )
  }, [location.search, location.pathname, navigate, openScheduleTaskDetail])

  // Cập nhật thời gian hiện tại mỗi phút (chỉ để render — KHÔNG trigger fetchReportData)
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(dayjs())
    }, 60000)

    return () => clearInterval(interval)
  }, [])

  // Cleanup AbortController khi component unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      if (groupingWorkerRef.current) {
        groupingWorkerRef.current.terminate()
      }
    }
  }, [])

  // Auto-refresh dữ liệu khi bật tính năng
  useEffect(() => {
    if (!autoRefreshEnabled || activeTab !== 'employee') return
    
    const refreshInterval = setInterval(() => {
      fetchReportData()
    }, autoRefreshInterval)

    return () => clearInterval(refreshInterval)
  }, [autoRefreshEnabled, autoRefreshInterval, activeTab])

  useEffect(() => {
    if (activeTab && !scheduleSettingsLoading) {
      // GIAI ĐOẠN 1: Debounce filter changes to reduce API calls
      const timeoutId = setTimeout(() => {
        fetchReportData()
      }, 300) // 300ms debounce
      
      return () => clearTimeout(timeoutId)
    }
  }, [activeTab, dateRange, selectedCategory, selectedZone, selectedBuilding, selectedUser, selectedSystem, selectedWorkType, selectedOvertimeFilter, activeOperatingYear, scheduleSettingsLoading, scheduleConfig.businessHourStart, scheduleConfig.businessHourEnd, scheduleConfig.saturdayOff, scheduleConfig.sundayOff])

  // Sắp xếp đệ quy các node trong tree theo ID tăng dần
  const sortTreeByIdAsc = (nodes) => {
    if (!Array.isArray(nodes)) return []
    return nodes
      .slice()
      .sort((a, b) => (a.id || 0) - (b.id || 0))
      .map(node => ({
        ...node,
        children: node.children ? sortTreeByIdAsc(node.children) : node.children,
      }))
  }

  const fetchBuildings = async () => {
    try {
      const response = await api.get('/buildings?building_type=building')
      const list = getResponseData(response) || []
      // Sắp xếp theo ID tăng dần để UI nhất quán (backend có ordering = ['-id'])
      setBuildings((Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0)))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
    }
  }

  const fetchBuildingsTree = async () => {
    try {
      const response = await api.get('/buildings?tree=true')
      const treeData = getResponseData(response)
      const rawTree = Array.isArray(treeData) ? treeData : (treeData?.results || [])
      setBuildingsTree(sortTreeByIdAsc(rawTree))
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
    }
  }

  // Helper functions để lấy categories, zones, và buildings
  const getCategories = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    return buildingsTree.filter(node => node.building_type === 'category')
  }

  const getZonesByCategory = (categoryId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !categoryId) return []
    const category = buildingsTree.find(node => node.id === categoryId && node.building_type === 'category')
    if (!category || !category.children) return []
    return category.children.filter(node => node.building_type === 'zone')
  }

  const getBuildingsByZone = (zoneId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []
    const findZone = (nodes) => {
      for (const node of nodes) {
        if (node.id === zoneId && node.building_type === 'zone') {
          return node
        }
        if (node.children) {
          const found = findZone(node.children)
          if (found) return found
        }
      }
      return null
    }
    const zone = findZone(buildingsTree)
    if (!zone || !zone.children) return []
    return zone.children.filter(node => node.building_type === 'building')
  }

  const getBuildingsByCategory = (categoryId) => {
    const zones = getZonesByCategory(categoryId)
    const buildings = []
    zones.forEach(zone => {
      if (zone.children) {
        buildings.push(...zone.children.filter(node => node.building_type === 'building'))
      }
    })
    return buildings
  }

  const getZones = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    const zones = []
    const collectZones = (nodes) => {
      nodes.forEach(node => {
        if (node.building_type === 'zone') zones.push(node)
        if (node.children) collectZones(node.children)
      })
    }
    collectZones(buildingsTree)
    return zones
  }

  const getBuildingsForFilter = () => {
    if (selectedZone) return getBuildingsByZone(selectedZone)
    if (selectedCategory) return getBuildingsByCategory(selectedCategory)
    return buildings || []
  }

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users', { params: { role: 'technician', status: 'active' } })
      const raw = getResponseData(response) || []
      // Bộ phận Kỹ thuật / Đội ngoài, đang làm — loại nhân viên đã nghỉ việc
      const techDept = filterTechDepartmentUsers(raw)
      setUsers(techDept.length ? techDept : filterTechnicianUsers(raw).filter((u) => !u.is_terminated))
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types')
      setSystemTypes(getResponseData(response))
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    }
  }

  const fetchEquipmentCount = async (buildingId, systemTypeId) => {
    try {
      const params = {
        building: buildingId,
        system_type: systemTypeId,
        status: 'active',
      }
      const response = await api.get('/equipment/', { params })
      const data = getResponseData(response)
      return Array.isArray(data) ? data.length : 0
    } catch (error) {
      console.error('Error fetching equipment count:', error)
      return 0
    }
  }

  const fetchReportData = async () => {
    try {
      setLoading(true)
      
      // GIAI ĐOẠN 1: Setup AbortController for cancellation
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      abortControllerRef.current = new AbortController()
      const signal = abortControllerRef.current.signal
      
      let endpoint = ''
      const params = {}
      
      // Determine endpoint based on active tab
      if (activeTab === 'employee') {
        // Lấy dữ liệu từ 3 nguồn:
        // 1. Công việc định kỳ (PersonnelTask với work_type='maintenance')
        // 2. Công việc đột xuất (PersonnelTask với work_type='incident')
        // 3. Công việc thi công (ConstructionWork)
        // Các trường: Công trình, Nhân viên, Hệ thống, Loại thực hiện, Trạng thái
        // Ngày -> Lấy từ ngày bắt đầu (execution_date cho PersonnelTask, start_date cho ConstructionWork)
        
        endpoint = '/personnel/tasks'
        params.page_size = 100 // Khớp backend max_page_size=100
        // Không lấy dữ liệu được tạo từ trang "Kế hoạch thực hiện"
        params.exclude_from_execution_plan = 1
        // Cần daily_staffing để expand NV theo ngày (list mặc định đã bỏ field này)
        params.full = 1
        // GIAI ĐOẠN 1: Add server-side date filtering
        if (dateRange && dateRange.length === 2) {
          params.date_from = dateRange[0].format('YYYY-MM-DD')
          params.date_to = dateRange[1].format('YYYY-MM-DD')
        }
        
        if (selectedUser) {
          params.user_id = selectedUser
        }
        if (selectedBuilding) params.building = selectedBuilding
        if (selectedSystem) params.system_type = selectedSystem
        
        // Fetch dữ liệu từ nhiều nguồn:
        // 1. Công việc định kỳ (PersonnelTask work_type='maintenance')
        // 2. Sự cố (Incident = nguồn sự thật lịch — KHÔNG còn lấy qua PersonnelTask work_type='incident'
        //    để tránh đụng dữ liệu cũ / trùng lặp với PT liên kết)
        // 3. Công việc thi công (ConstructionWork)
        let data = []
        const summary = {}
        if (
          selectedWorkType !== 'construction'
          && selectedWorkType !== 'repair'
          && selectedWorkType !== 'project'
          && selectedWorkType !== 'incident'
        ) {
          // Chỉ còn 'maintenance' (hoặc không chọn loại) đi qua nhánh PersonnelTask này
          params.work_type = 'maintenance'
          // Cache-bust: tránh browser cache khi Refresh trang
          // GIAI ĐOẠN 2: Use request caching + AbortController
          const cacheBust = { _t: Date.now() }
          const allTasks = await reportsCacheManager.withCache(
            endpoint,
            { ...params, ...cacheBust },
            () => getAllPaginatedData(
              endpoint,
              { ...params, ...cacheBust },
              { pageSize: params.page_size || 100, maxPages: 100, signal },
            ),
            60000 // 60s TTL
          )
          const result = { data: allTasks }

          // Dù đã gửi exclude_from_execution_plan=1 ở backend,
          // vẫn lọc lại trên client để đảm bảo an toàn.
          data = allTasks.filter(task => task.work_type === 'maintenance' && !task.from_execution_plan)

          // Bỏ OT Thứ 7 ảo từ dữ liệu cũ (T7 là ngày HC trừ khi có Khoản TG)
          data = data.map((task) => {
            const notes = task.overtime_date_notes && typeof task.overtime_date_notes === 'object'
              ? task.overtime_date_notes
              : {}
            return {
              ...task,
              overtime_dates: sanitizeSaturdayOvertimeDates(task.overtime_dates || [], notes, scheduleConfig),
              overtime_date_notes: notes,
            }
          })
          
          Object.assign(summary, result?.summary || {})
        }

        // Fetch Sự cố (Incident = nguồn sự thật lịch/dashboard) — thay cho PT work_type='incident'
        if (!selectedWorkType || selectedWorkType === 'incident') {
          try {
            const incidentParams = { full: 1, page_size: 100 }
            if (dateRange && dateRange.length === 2) {
              incidentParams.execution_from = dateRange[0].format('YYYY-MM-DD')
              incidentParams.execution_to = dateRange[1].format('YYYY-MM-DD')
            }
            if (selectedBuilding) incidentParams.building_ids = String(selectedBuilding)
            if (selectedSystem) incidentParams.system_type = selectedSystem

            const fetchIncidentsList = () => getAllPaginatedData(
              '/incidents/',
              incidentParams,
              { pageSize: 100, maxPages: 50, signal },
            )
            // Không cache client — phân công sự cố phải hiện ngay trên lịch
            let incidentsList = await fetchIncidentsList()
            if (!Array.isArray(incidentsList)) incidentsList = []

            const transformedIncidents = incidentsList
              .filter((inc) => inc.execution_start)
              .map((inc) => {
                const dailyDays = buildIncidentDailyStaffingDays(inc.daily_staffing)
                const hasDailyUsers = dailyDays.some((d) => (d.user_ids || []).length > 0)
                const poolIds = Array.isArray(inc.assigned_user_ids) ? [...inc.assigned_user_ids] : []
                const leaderId = inc.leader ?? inc.leader_id ?? null
                // Lịch cần ≥1 NV để hiện dòng. Chưa có NV/lưới ngày → hiện Người phụ trách.
                const scheduleIds = poolIds.length
                  ? poolIds
                  : (!hasDailyUsers && leaderId != null ? [leaderId] : poolIds)
                const assigneeNames = Array.isArray(inc.assignee_names) ? inc.assignee_names : []
                const assignments = scheduleIds.map((uid, i) => {
                  const isLeader = leaderId != null && Number(uid) === Number(leaderId)
                  return {
                    user_id: uid,
                    user_name: (isLeader && inc.leader_name)
                      || assigneeNames[i]
                      || users.find((u) => u.id === uid)?.full_name
                      || users.find((u) => u.id === uid)?.username
                      || `User ${uid}`,
                  }
                })
                return {
                  id: `incident_${inc.id}`,
                  execution_date: inc.execution_start,
                  end_date: inc.execution_end,
                  incident_execution_datetime: inc.execution_start,
                  incident_end_datetime: inc.execution_end,
                  building_name: inc.building_name || null,
                  system_type_name: inc.system_type_name || null,
                  so_thu_tu_dot: null,
                  assignments,
                  status: inc.status,
                  work_type: 'incident',
                  building: inc.building || null,
                  building_id: inc.building || inc.building_id || null,
                  system_type_id: inc.system_type || null,
                  source: 'incident',
                  leader_id: leaderId,
                  leader_name: inc.leader_name || null,
                  description: inc.title || inc.error_description || null,
                  daily_staffing: dailyDays.length ? { days: dailyDays } : null,
                  overtime_dates: sanitizeSaturdayOvertimeDates(
                    inc.overtime_dates || [],
                    (inc.overtime_date_notes && typeof inc.overtime_date_notes === 'object')
                      ? inc.overtime_date_notes
                      : {},
                    scheduleConfig,
                  ),
                  overtime_date_notes: (inc.overtime_date_notes && typeof inc.overtime_date_notes === 'object')
                    ? inc.overtime_date_notes
                    : {},
                  excluded_dates: inc.excluded_dates || [],
                  excluded_date_notes: (inc.excluded_date_notes && typeof inc.excluded_date_notes === 'object')
                    ? inc.excluded_date_notes
                    : {},
                }
              })

            data = [...data, ...transformedIncidents]
          } catch (error) {
            console.error('Error fetching incidents for schedule:', error)
          }
        }
        
        // Fetch ConstructionWork data (Công việc thi công)
        // Fetch nếu không có selectedWorkType hoặc selectedWorkType === 'construction'
        if (!selectedWorkType || selectedWorkType === 'construction') {
          try {
            const constructionParams = {}
            // GIAI ĐOẠN 1: Add server-side date filtering
            if (dateRange && dateRange.length === 2) {
              constructionParams.start_date_from = dateRange[0].format('YYYY-MM-DD')
              constructionParams.start_date_to = dateRange[1].format('YYYY-MM-DD')
            }
            // Không gửi employee lên API — lọc NV ở client theo assignments/daily_staffing
            // (cùng nguồn dữ liệu đang hiện trên bảng; ?employee= dễ miss khi NV chỉ nằm trong JSON/staffing)
            if (selectedBuilding) {
              constructionParams.building = selectedBuilding
            }
            
            const fetchConstructionList = async () => {
              const pageParams = { ...constructionParams, page_size: 200 }
              return getAllPaginatedData(
                '/construction-works/',
                pageParams,
                { pageSize: 200, maxPages: 50, signal },
              )
            }
            let constructionData = selectedUser
              ? await fetchConstructionList()
              : await reportsCacheManager.withCache(
                '/construction-works/',
                constructionParams,
                fetchConstructionList,
                60000,
              )
            if (!Array.isArray(constructionData)) constructionData = []

            // FAB: nếu filter miss hạng mục đang mở chi tiết → merge theo id
            const fabFocus = fabScheduleFocusRef.current
            if (
              fabFocus?.workType === 'construction'
              && fabFocus.taskId
              && !constructionData.some((cw) => Number(cw.id) === Number(fabFocus.taskId))
            ) {
              try {
                const { data: one } = await api.get(`/construction-works/${fabFocus.taskId}/`, { signal })
                if (one?.id) constructionData = [one, ...(Array.isArray(constructionData) ? constructionData : [])]
              } catch (err) {
                console.warn('[Reports] merge focused construction failed', err)
              }
            }
            
            // Transform ConstructionWork to match PersonnelTask format
            const transformedConstructionData = constructionData.map(cw => {
              // Map ConstructionWork fields to PersonnelTask format
              // Lấy đầy đủ nhân viên từ ConstructionWork - ưu tiên từ assignments (employee_ids)
              const assignments = []
              const constructionNotes = cw.overtime_date_notes && typeof cw.overtime_date_notes === 'object'
                ? cw.overtime_date_notes
                : {}
              const constructionOvertimeDates = sanitizeSaturdayOvertimeDates(
                cw.overtime_dates || [],
                constructionNotes,
                scheduleConfig,
              )
              const employeeIds = Array.isArray(cw.employee_ids)
                ? cw.employee_ids.map((x) => {
                  if (x && typeof x === 'object') return Number(x.id)
                  return Number(x)
                }).filter((n) => Number.isFinite(n))
                : []
              
              // Ưu tiên 1: Lấy từ assignments (từ employee_ids JSONField) - cách mới
              if (cw.assignments && Array.isArray(cw.assignments) && cw.assignments.length > 0) {
                cw.assignments.forEach(a => {
                  if (a.user_id && a.user_name) {
                    assignments.push({
                      user_id: a.user_id,
                      user_name: a.user_name
                    })
                  }
                })
              }
              
              // Ưu tiên 2: Lấy từ employee_ids nếu có (fallback)
              if (assignments.length === 0 && employeeIds.length > 0) {
                employeeIds.forEach(userId => {
                  const user = users.find(u => u.id === userId)
                  if (user) {
                    assignments.push({
                      user_id: user.id,
                      user_name: user.full_name || user.username || `User ${userId}`
                    })
                  } else {
                    assignments.push({
                      user_id: userId,
                      user_name: `User ${userId}`,
                    })
                  }
                })
              }
              
              // Fallback: dùng employee (backward compatibility)
              if (assignments.length === 0 && cw.employee) {
                assignments.push({
                  user_id: cw.employee_id || cw.employee,
                  user_name: cw.employee_name || null
                })
              }
              
              return {
                id: `construction_${cw.id}`,
                execution_date: cw.start_date,
                end_date: cw.end_date,
                incident_execution_datetime: cw.start_date,  // Ngày thực hiện (Giờ bắt đầu) từ trang Công việc thi công
                incident_end_datetime: cw.end_date,         // Ngày kết thúc (Giờ kết thúc) từ trang Công việc thi công
                building_name: cw.building_name, // Công trình
                system_type_name: cw.system || null, // Hệ thống
                so_thu_tu_dot: null, // ConstructionWork doesn't have đợt
                assignments: assignments, // Nhân viên từ assignments/employee_ids/employee
                status: cw.status, // Trạng thái
                work_type: 'construction', // Mặc định là 'construction'
                building: null, // ConstructionWork uses building_name (string), not FK
                system_type_id: null, // ConstructionWork uses system (string), not FK
                source: 'construction_work', // Mark as from ConstructionWork
                leader_id: cw.leader_id || cw.leader,
                leader_name: cw.leader_name || null,
                description: cw.description || null,
                overtime_dates: constructionOvertimeDates,
                overtime_date_notes: constructionNotes,
                excluded_dates: cw.excluded_dates || [],
                excluded_date_notes: cw.excluded_date_notes || {},
                employee: cw.employee_id || cw.employee, // Giữ lại để filter
                employee_id: cw.employee_id || cw.employee || null,
                employee_ids: employeeIds,
                daily_staffing: cw.daily_staffing || null,
              }
            })
            
            // Filter by system if selected (client-side filter for ConstructionWork)
            let filteredConstructionData = transformedConstructionData
            if (selectedSystem) {
              // Since ConstructionWork.system is a string, we need to get system name from systemTypes
              const selectedSystemType = systemTypes.find(st => st.id === selectedSystem)
              if (selectedSystemType) {
                filteredConstructionData = transformedConstructionData.filter(
                  item => item.system_type_name === selectedSystemType.name
                )
              } else {
                filteredConstructionData = []
              }
            }
            
            // Merge ConstructionWork data with PersonnelTask data
            data = [...data, ...filteredConstructionData]
          } catch (error) {
            console.error('Error fetching construction works:', error)
            // Continue with personnel tasks data only
          }
        }
        
        // Fetch repairs "Sửa tại công trình" (repair_location=at_site) cho Lịch công tác
        // Ngày <- Ngày hoàn thành (actual_return_date), Nhân viên <- người xử lý (assigned_to), Trạng thái, Loại thực hiện = "Sửa chữa"
        if (!selectedWorkType || selectedWorkType === 'repair') {
          try {
            const repairParams = { repair_location: 'at_site', page_size: 200 }
            // Chồng lấn khoảng hiệu lực (receive → trả), khớp Dashboard — không chỉ lọc ngày nhận
            if (dateRange && dateRange.length === 2) {
              repairParams.active_from = dateRange[0].format('YYYY-MM-DD')
              repairParams.active_to = dateRange[1].format('YYYY-MM-DD')
            }
            
            const fetchRepairsList = () => getAllPaginatedData(
              '/repairs/',
              repairParams,
              { pageSize: 200, maxPages: 50, signal },
            )
            let repairsList = selectedUser
              ? await fetchRepairsList()
              : await reportsCacheManager.withCache(
                '/repairs/',
                repairParams,
                fetchRepairsList,
                60000,
              )

            const fabRepairFocus = fabScheduleFocusRef.current
            if (
              fabRepairFocus?.workType === 'repair'
              && fabRepairFocus.taskId
              && !(Array.isArray(repairsList) ? repairsList : []).some((r) => Number(r.id) === Number(fabRepairFocus.taskId))
            ) {
              try {
                const { data: one } = await api.get(`/repairs/${fabRepairFocus.taskId}/`, { signal })
                if (one?.id) {
                  repairsList = [one, ...(Array.isArray(repairsList) ? repairsList : [])]
                }
              } catch (err) {
                console.warn('[Reports] merge focused repair failed', err)
              }
            }
            const transformedRepairs = (Array.isArray(repairsList) ? repairsList : []).map(r => {
              const ids = r.assigned_to_ids || []
              const names = r.assigned_to_names || []
              const assignments = ids.map((userId, i) => ({
                user_id: userId,
                user_name: names[i] || (users.find(u => u.id === userId)?.full_name) || null,
                shift: null,
              }))
              const buildingName = r.building_name || (r.equipment?.building_name) || (r.equipment?.building?.name) || null
              const repairNotes = r.overtime_date_notes && typeof r.overtime_date_notes === 'object'
                ? r.overtime_date_notes
                : {}
              const repairOvertimeDates = sanitizeSaturdayOvertimeDates(
                r.overtime_dates || [],
                repairNotes,
                scheduleConfig,
              )
              const rangeEnd = r.actual_return_date || r.expected_return_date || r.receive_date
              return {
                id: `repair_${r.id}`,
                execution_date: r.receive_date,
                end_date: rangeEnd,
                incident_execution_datetime: r.receive_date,
                incident_end_datetime: rangeEnd,
                building_name: buildingName,
                system_type_name: r.system_type_name || (r.equipment?.system_type_name) || (r.equipment?.system_type?.name) || null,
                so_thu_tu_dot: null,
                repair_description: r.description || null,
                assignments,
                daily_staffing: r.daily_staffing || null,
                status: r.status,
                work_type: 'repair',
                building: null,
                building_id: r.equipment?.building || null,
                system_type_id: r.equipment?.system_type || null,
                source: 'repair',
                leader_name: r.leader_name || null,
                leader_id: r.leader || r.leader_id || null,
                overtime_dates: repairOvertimeDates,
                overtime_date_notes: repairNotes,
                excluded_dates: r.excluded_dates || [],
                excluded_date_notes: r.excluded_date_notes || {},
              }
            })
            data = [...data, ...transformedRepairs]
          } catch (error) {
            console.error('Error fetching repairs (at_site):', error)
          }
        }

        // Fetch project daily staffing (Tab Phân công) — loại Dự án
        if (!selectedWorkType || selectedWorkType === 'project') {
          try {
            const projectParams = {}
            if (selectedUser) projectParams.user_id = selectedUser
            if (selectedBuilding) projectParams.building = selectedBuilding
            if (dateRange?.[0]) projectParams.from = dateRange[0].format('YYYY-MM-DD')
            if (dateRange?.[1]) projectParams.to = dateRange[1].format('YYYY-MM-DD')

            const projectRows = await loadProjectScheduleTasks({
              params: projectParams,
              users,
            })
            data = [...data, ...projectRows]
          } catch (error) {
            console.error('Error fetching project schedule entries:', error)
          }
        }
        
        // Giữ giờ bắt đầu/kết thúc cho Sự cố, Bảo trì, Sửa chữa (để hiển thị dd/mm/yyyy | HH:mm-HH:mm)
        const projectData = data.filter((task) => task.work_type === 'project' || task.source === 'project_task')
        const otherData = data.filter((task) => task.work_type !== 'project' && task.source !== 'project_task')
        data = otherData.map(task => {
          if ((task.work_type === 'incident' || task.work_type === 'maintenance') && (task.execution_date || task.end_date)) {
            return { ...task, incident_execution_datetime: task.execution_date, incident_end_datetime: task.end_date }
          }
          // Sửa chữa: incident_* đã set khi transform repairs (receive_date, actual_return_date)
          return task
        })
        // Phát sinh nhiều dòng theo ngày (CN: ngày nghỉ; T2–T7: ngoài giờ HC theo cài đặt)
        data = [...expandTasksByCalendarDay(data), ...projectData]
        
        // Filter by category and zone (client-side filter)
        // Logic cascade: Danh mục → Khu vực → Công trình
        // Ưu tiên: selectedBuilding > selectedZone > selectedCategory
        let filteredBuildingIds = null
        
        if (selectedBuilding) {
          // Nếu đã chọn công trình cụ thể, chỉ filter theo công trình đó
          filteredBuildingIds = [selectedBuilding]
        } else if (selectedZone) {
          // Nếu đã chọn khu vực, filter theo các công trình trong khu vực đó
          const zoneBuildings = getBuildingsByZone(selectedZone)
          filteredBuildingIds = zoneBuildings.map(b => b.id)
        } else if (selectedCategory) {
          // Nếu chỉ chọn danh mục, filter theo tất cả công trình trong danh mục đó
          const categoryBuildings = getBuildingsByCategory(selectedCategory)
          filteredBuildingIds = categoryBuildings.map(b => b.id)
        }
        
        // Filter data theo building IDs nếu có filter category/zone/building
        if (filteredBuildingIds && filteredBuildingIds.length > 0) {
          data = data.filter(task => {
            // For PersonnelTask / Incident, use building (ID)
            if (task.building || task.building_id) {
              return filteredBuildingIds.includes(task.building || task.building_id)
            }
            if (task.source === 'incident') {
              return false
            }
            // For ConstructionWork, use building_name và tìm building ID từ buildings list
            if (task.source === 'construction_work' && task.building_name) {
              const building = buildings.find(b => b.name === task.building_name)
              return building && filteredBuildingIds.includes(building.id)
            }
            // For Repair (Sửa tại công trình), use building_name hoặc building_id
            if (task.source === 'repair') {
              if (task.building_id) return filteredBuildingIds.includes(task.building_id)
              if (task.building_name) {
                const building = buildings.find(b => b.name === task.building_name)
                return building ? filteredBuildingIds.includes(building.id) : false
              }
              return false
            }
            if (task.source === 'project_task') {
              if (task.building_id) return filteredBuildingIds.includes(task.building_id)
              if (task.building_name) {
                const building = buildings.find(b => b.name === task.building_name)
                return building ? filteredBuildingIds.includes(building.id) : false
              }
              return false
            }
            return false
          })
        }
        
        // Transform data for employee tab (Lịch công tác)
        // Mỗi dòng = 1 task (theo ngày calendar sau khi expand). Không group nhiều task vào 1 dòng,
        // để "Chỉnh sửa nhân viên" chỉ ảnh hưởng đúng task đó.
        const rows = []
        const seenRowKeys = new Set()

        const parseIdFromPrefixed = (idStr, prefix) => {
          if (!idStr || typeof idStr !== 'string') return null
          if (!idStr.startsWith(prefix)) return null
          const v = idStr.slice(prefix.length)
          return /^\d+$/.test(v) ? parseInt(v, 10) : null
        }
        
        data.forEach(task => {
          // Filter by work_type nếu chọn (client-side filter)
          let workType = task.work_type || (task.source === 'construction_work' ? 'construction' : (task.source === 'repair' ? 'repair' : (task.source === 'project_task' ? 'project' : (task.source === 'incident' ? 'incident' : null))))
          if (!workType && task.source === 'construction_work') workType = 'construction'
          if (task.source === 'repair') workType = 'repair'
          if (task.source === 'project_task') workType = 'project'
          if (task.source === 'incident') workType = 'incident'
          if (selectedWorkType && workType !== selectedWorkType) {
            return
          }
          
          // Lấy đầy đủ assignments từ task để đảm bảo không bỏ sót nhân viên
          let assignments = task.assignments || []
          
          // Nếu assignments rỗng nhưng có employee (ConstructionWork), thêm vào
          if (assignments.length === 0 && task.employee && task.source === 'construction_work') {
            assignments = [{
              user_id: task.employee_id || task.employee,
              user_name: task.employee_name || null
            }]
          }
          
          // Filter theo nhân viên nếu có selectedUser
          if (selectedUser) {
            const sel = String(selectedUser)
            const matchUid = (uid) => {
              if (uid == null) return false
              if (typeof uid === 'object') return String(uid.id ?? uid.user_id) === sel
              return String(uid) === sel
            }
            const matchedAssignments = assignments.filter((a) => matchUid(a.user_id || a.user))
            if (matchedAssignments.length > 0) {
              // Giữ đủ NV trên dòng (chi tiết có nhiều người) — chỉ cần khớp filter
            } else if (task.source === 'construction_work' || task.work_type === 'construction') {
              // Khớp employee FK / leader / employee_ids / daily_staffing
              const empIds = Array.isArray(task.employee_ids) ? task.employee_ids : []
              const inJson = empIds.some((x) => matchUid(x))
              const inLeader = matchUid(task.leader_id || task.leader)
              const inEmpFk = matchUid(task.employee_id || task.employee)
              let inDaily = false
              const dayStr = task.execution_date
                ? dayjs(task.execution_date).format('YYYY-MM-DD')
                : ''
              const dailyDays = Array.isArray(task.daily_staffing?.days)
                ? task.daily_staffing.days
                : (Array.isArray(task.daily_staffing) ? task.daily_staffing : [])
              if (dailyDays.length) {
                inDaily = dailyDays.some((d) => {
                  const dDay = d.work_date ? String(d.work_date).slice(0, 10) : ''
                  // Sau expand: khớp đúng ngày; trước expand: mọi ngày
                  if (dayStr && dDay && dDay !== dayStr) return false
                  const uids = d.user_ids || (d.users || []).map((u) => u.id || u.user_id)
                  return (uids || []).some((u) => matchUid(u))
                })
              }
              if (!inJson && !inLeader && !inEmpFk && !inDaily) {
                return
              }
              if (!assignments.some((a) => matchUid(a.user_id || a.user))) {
                const userObj = users.find((u) => matchUid(u.id))
                assignments = [
                  ...assignments,
                  {
                    user_id: Number(selectedUser),
                    user_name: userObj?.full_name || userObj?.username || task.employee_name || null,
                  },
                ]
              }
            } else if (task.source === 'incident' || workType === 'incident') {
              const inLeader = matchUid(task.leader_id || task.leader)
              let inDaily = false
              const dayStr = task.execution_date
                ? dayjs(task.execution_date).format('YYYY-MM-DD')
                : ''
              const dailyDays = Array.isArray(task.daily_staffing?.days)
                ? task.daily_staffing.days
                : (Array.isArray(task.daily_staffing) ? task.daily_staffing : [])
              if (dailyDays.length) {
                inDaily = dailyDays.some((d) => {
                  const dDay = d.work_date ? String(d.work_date).slice(0, 10) : ''
                  if (dayStr && dDay && dDay !== dayStr) return false
                  const uids = d.user_ids || (d.users || []).map((u) => u.id || u.user_id)
                  return (uids || []).some((u) => matchUid(u))
                })
              }
              if (!inLeader && !inDaily) {
                return
              }
              if (inLeader && !assignments.some((a) => matchUid(a.user_id || a.user))) {
                const userObj = users.find((u) => matchUid(u.id))
                assignments = [
                  ...assignments,
                  {
                    user_id: Number(selectedUser),
                    user_name: userObj?.full_name || userObj?.username || task.leader_name || null,
                  },
                ]
              }
            } else if (matchedAssignments.length === 0) {
              return
            }
          }

          if (assignments.length === 0) {
            return
          }
          
          // Ngày dạng YYYY-MM-DD (ưu tiên execution_date vì đã set khi expand)
          const datePart = task.execution_date
            ? dayjs(task.execution_date).format('YYYY-MM-DD')
            : (task.incident_execution_datetime ? dayjs(task.incident_execution_datetime).format('YYYY-MM-DD') : '')
          if (!datePart) return
          
          const buildingName = (task.building_name || '').trim()
          
          // Lấy leader_name và leader_id
          const leaderName = task?.leader_name || null
          const leaderId = task?.leader_id || task?.leader || null
          
          // Thời gian bắt đầu / kết thúc
          const taskStart =
            task.incident_execution_datetime ||
            ((workType === 'incident' || workType === 'maintenance' || workType === 'construction' || workType === 'project') ? task.execution_date : null)
          const taskEnd =
            task.incident_end_datetime ||
            ((workType === 'incident' || workType === 'maintenance' || workType === 'construction' || workType === 'project') ? task.end_date : null)
          
          // Xác định nguồn + ID thực tế để edit/delete đúng 1 task
          const source = task.source === 'construction_work'
            ? 'construction_work'
            : task.source === 'repair'
              ? 'repair'
              : task.source === 'project_task'
                ? 'project_task'
                : task.source === 'incident'
                  ? 'incident'
                  : 'personnel_task'

          const sourceIdValue = task.original_task_id ?? task.id
          const constructionId = source === 'construction_work' ? parseIdFromPrefixed(sourceIdValue, 'construction_') : null
          const repairId = source === 'repair' ? parseIdFromPrefixed(sourceIdValue, 'repair_') : null
          const incidentSourceId = source === 'incident' ? parseIdFromPrefixed(sourceIdValue, 'incident_') : null
          const projectTaskId = source === 'project_task'
            ? (typeof task.original_task_id === 'number'
              ? task.original_task_id
              : parseIdFromPrefixed(String(sourceIdValue), 'project_task_'))
            : null
          const personnelTaskId = source === 'personnel_task'
            ? (() => {
                const v = task.original_task_id ?? task.id
                if (typeof v === 'number') return v
                if (typeof v === 'string' && /^\d+$/.test(v)) return parseInt(v, 10)
                return null
              })()
            : null

          const baseKey =
            source === 'construction_work' ? `cw:${constructionId}`
            : source === 'repair' ? `rp:${repairId}`
            : source === 'incident' ? `inc:${incidentSourceId}`
            : source === 'project_task' ? `ptask:${projectTaskId}`
            : `pt:${personnelTaskId}`

          if (baseKey.includes('null')) return

          // Row key includes date so expanded multi-day rows remain unique
          const rowKey = `${baseKey}:${datePart}`
          if (seenRowKeys.has(rowKey)) return
          seenRowKeys.add(rowKey)

            const userNames = assignments.length > 0
              ? assignments.map(a => ({
                  user_id: a.user_id,
                  user_name: a.user_name,
                  shift: a.shift || null,
                }))
              : []

          // Đội ngoài không gắn OT — chỉ badge OT khi có ít nhất 1 NV Kỹ thuật
          // Ngày Tạm ngưng (paused): không gắn icon OT (kể cả Chủ nhật)
          const usersById = Object.fromEntries((users || []).map((u) => [u.id, u]))
          const otEligible = hasOtEligibleAssignee(userNames.map((u) => u.user_id), usersById)
          const rowStatus = task.status || 'pending'
          const isPaused = rowStatus === 'paused'
          const rowIsOvertime = !isPaused && otEligible && Boolean(task.is_overtime)
            
          const row = {
            id: rowKey, // rowKey for Table + selection
            source,
            source_id: source === 'construction_work'
              ? constructionId
              : (source === 'repair' ? repairId : (source === 'incident' ? incidentSourceId : (source === 'project_task' ? projectTaskId : null))),
            task_id: source === 'personnel_task'
              ? personnelTaskId
              : (source === 'project_task'
                ? projectTaskId
                : (source === 'construction_work'
                  ? constructionId
                  : (source === 'repair' ? repairId : (source === 'incident' ? incidentSourceId : null)))),

            execution_date: datePart,
              end_date: task.end_date,
              incident_execution_datetime: taskStart,
              incident_end_datetime: taskEnd,

              building_name: buildingName,
            system_type_name: task.system_type_name || null,
              system_type_names: task.system_type_name ? [task.system_type_name] : [],
              so_thu_tu_dot: task.so_thu_tu_dot,

              user_names: userNames,
            user_name: userNames.length > 0 ? userNames.map(u => u.user_name).join(', ') : null,
            user_ids: userNames.map(u => u.user_id),

              status: rowStatus,
              is_overtime: rowIsOvertime,
              overtime_reason: rowIsOvertime ? (task.overtime_reason || null) : null,
              overtime_note: (!isPaused && (rowIsOvertime || task.overtime_note)) ? (task.overtime_note || null) : null,
              overtime_date_notes: task.overtime_date_notes && typeof task.overtime_date_notes === 'object'
                ? task.overtime_date_notes
                : {},
              work_type: workType
                || (source === 'construction_work' ? 'construction'
                  : source === 'repair' ? 'repair'
                    : source === 'project_task' ? 'project'
                      : source === 'incident' ? 'incident'
                        : 'maintenance'),
              building_id: task.building || task.building_id,
              system_type_id: task.system_type_id || task.system_type,
              leader_name: leaderName,
              leader_id: leaderId,
          }

          rows.push(row)
        })

        // Group lại thành 1 dòng như trước (để gom cột "Hệ thống" khi trùng Ngày + Công trình + Nhân viên + Đợt + Loại)
        // nhưng vẫn cho phép chỉnh sửa nhân viên theo TỪNG task (thông qua task_refs).
        const groupedMap = new Map()
        const statusRank = {
          cancelled: 0,
          open: 1,
          pending: 1,
          transferred: 1,
          received: 1,
          active: 2,
          in_progress: 2,
          returned: 3,
          resolved: 4,
          completed: 4,
          done: 4,
          closed: 4,
          paused: 10, // Đang tạm ngừng: ưu tiên hiển thị khi có bất kỳ task_ref nào paused
        }

        const normalizeKeyText = (v) => {
          try {
            return String(v || '')
              .normalize('NFKC')
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase()
          } catch (_) {
            return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase()
          }
        }

        rows.forEach((r) => {
          const datePart = r.execution_date || ''
          const buildingNameRaw = r.building_name || ''
          const buildingName = String(buildingNameRaw).trim()
          const workType = r.work_type || ''
          // Group theo Ngày + Công trình (+ Loại thực hiện) để tránh tạo nhiều dòng giống nhau.
          // Hệ thống / Nhân viên / Đợt sẽ được gom theo union để hiển thị đủ.
          const buildingKey = r.building_id != null && r.building_id !== ''
            ? `id:${String(r.building_id)}`
            : `name:${normalizeKeyText(buildingName)}`
          const groupKey = `${datePart}|${buildingKey}|${workType}`

          const taskRef = {
            id: r.id, // per-task-per-day key
            source: r.source, // 'personnel_task' | 'construction_work' | 'repair' | 'project_task' | 'incident'
            source_id: r.source_id || null, // for construction/repair/incident
            task_id: r.task_id || null, // for personnel_task
            execution_date: r.execution_date,
            building_name: r.building_name,
            work_type: r.work_type,
            status: r.status,
            is_overtime: Boolean(r.is_overtime),
            overtime_reason: r.overtime_reason || null,
            overtime_note: r.overtime_note || null,
            system_type_name: r.system_type_name || null,
            system_type_names: Array.isArray(r.system_type_names) ? r.system_type_names : [],
            user_ids: Array.isArray(r.user_ids) ? r.user_ids : [],
            user_names: Array.isArray(r.user_names) ? r.user_names : [],
          }

          if (!groupedMap.has(groupKey)) {
            groupedMap.set(groupKey, {
              id: groupKey,
              execution_date: datePart,
              incident_execution_datetime: r.incident_execution_datetime,
              incident_end_datetime: r.incident_end_datetime,
              end_date: r.end_date,
              building_name: buildingName,
              system_type_names: [],
              so_thu_tu_dot: r.so_thu_tu_dot,
              so_thu_tu_dot_list: r.so_thu_tu_dot != null ? [r.so_thu_tu_dot] : [],
              user_names: [],
              user_ids: [],
              status: r.status,
              work_type: workType,
              building_id: r.building_id,
              system_type_id: r.system_type_id,
              leader_name: r.leader_name,
              leader_id: r.leader_id,
              is_overtime: Boolean(r.is_overtime),
              overtime_reason: r.overtime_reason || null,
              overtime_note: r.overtime_note || null,
              overtime_date_notes: r.overtime_date_notes && typeof r.overtime_date_notes === 'object'
                ? r.overtime_date_notes
                : {},
              source: r.source,
              source_id: r.source_id,
              task_id: r.task_id,
              task_refs: [taskRef],
            })
          } else {
            const existing = groupedMap.get(groupKey)
            existing.task_refs.push(taskRef)

            if (r.is_overtime) {
              existing.is_overtime = true
              if (r.overtime_reason && !existing.overtime_reason) {
                existing.overtime_reason = r.overtime_reason
              }
            }
            if (r.overtime_note && !existing.overtime_note) {
              existing.overtime_note = r.overtime_note
            }
            if (r.overtime_date_notes && typeof r.overtime_date_notes === 'object') {
              existing.overtime_date_notes = {
                ...(existing.overtime_date_notes || {}),
                ...r.overtime_date_notes,
              }
            }

            // gom đợt
            if (r.so_thu_tu_dot != null) {
              if (!Array.isArray(existing.so_thu_tu_dot_list)) existing.so_thu_tu_dot_list = []
              if (!existing.so_thu_tu_dot_list.includes(r.so_thu_tu_dot)) {
                existing.so_thu_tu_dot_list.push(r.so_thu_tu_dot)
              }
              // nếu nhiều đợt thì so_thu_tu_dot = null để render list
              existing.so_thu_tu_dot = existing.so_thu_tu_dot_list.length === 1 ? existing.so_thu_tu_dot_list[0] : null
            }

            // cập nhật status ưu tiên cao hơn (paused = Đang tạm ngừng hiển thị khi có bất kỳ ref nào)
            const cur = existing.status
            const next = r.status
            // Priority: paused status should always be preserved if any task_ref has it
            if (next === 'paused' || cur === 'paused') {
              existing.status = 'paused'
            } else if ((statusRank[next] ?? 0) > (statusRank[cur] ?? 0)) {
              existing.status = next
            }

            // min start / max end
            if (r.incident_execution_datetime && (!existing.incident_execution_datetime || dayjs(r.incident_execution_datetime).isBefore(existing.incident_execution_datetime))) {
              existing.incident_execution_datetime = r.incident_execution_datetime
            }
            if (r.incident_end_datetime && (!existing.incident_end_datetime || dayjs(r.incident_end_datetime).isAfter(existing.incident_end_datetime))) {
              existing.incident_end_datetime = r.incident_end_datetime
            }
          }
        })

        // Post-process: union employees & systems for display
        data = Array.from(groupedMap.values()).map((g) => {
          const sysSet = new Set()
          const userSet = new Map() // id -> name
          ;(Array.isArray(g.task_refs) ? g.task_refs : []).forEach((tr) => {
            const systems = Array.isArray(tr.system_type_names) && tr.system_type_names.length
              ? tr.system_type_names
              : (tr.system_type_name ? [tr.system_type_name] : [])
            systems.forEach((s) => {
              const v = String(s || '').trim()
              if (v) sysSet.add(v)
            })
            ;(Array.isArray(tr.user_names) ? tr.user_names : []).forEach((u) => {
              const uid = u?.user_id || u?.user
              // user_name must stay a string — never nest {user_name, shift}
              const rawName = u?.user_name
              const uname = typeof rawName === 'string'
                ? rawName
                : (rawName && typeof rawName === 'object' && typeof rawName.user_name === 'string'
                  ? rawName.user_name
                  : null)
              if (uid == null) return
              if (!userSet.has(uid)) {
                userSet.set(uid, {
                  user_name: uname,
                  shift: (typeof rawName === 'object' && rawName?.shift) || u?.shift || null,
                })
              }
            })
          })
          const user_names = Array.from(userSet.entries()).map(([uid, info]) => ({
            user_id: uid,
            user_name: typeof info?.user_name === 'string' ? info.user_name : null,
            shift: info?.shift || null,
          }))
          return {
            ...g,
            so_thu_tu_dot_list: Array.isArray(g.so_thu_tu_dot_list)
              ? [...new Set(g.so_thu_tu_dot_list)].sort((a, b) => (a ?? 0) - (b ?? 0))
              : [],
            system_type_names: Array.from(sysSet.values()).sort((a, b) =>
              String(a).localeCompare(String(b), 'vi', { sensitivity: 'base' })
            ),
            user_names,
            user_ids: user_names.map((u) => u.user_id),
            user_name: user_names.length > 0 ? user_names.map((u) => u.user_name).filter(Boolean).join(', ') : null,
          }
        })

        // Apply frontend-only employee overrides (đọc trực tiếp từ localStorage khi fetch xong để sau Refresh vẫn giữ đúng)
        let overrides = employeeOverridesRef.current && typeof employeeOverridesRef.current === 'object' ? employeeOverridesRef.current : {}
        try {
          const raw = localStorage.getItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY)
          if (raw) {
            const parsed = JSON.parse(raw)
            if (parsed && typeof parsed === 'object') {
              overrides = parsed
              setEmployeeOverrides(parsed)
            }
          }
        } catch (_) {}
        if (Object.keys(overrides).length > 0) {
          data = data.map((it) => {
            const ov = overrides[it.id]
            if (!ov) return it
            const user_names = Array.isArray(ov.user_names) ? ov.user_names : []
            const user_ids = Array.isArray(ov.user_ids) ? ov.user_ids : user_names.map((u) => u.user_id)
            return {
              ...it,
              user_names,
              user_ids,
              user_name: user_names.length > 0 ? user_names.map((u) => u.user_name).filter(Boolean).join(', ') : null,
            }
          })

          // Đồng bộ override local cũ lên DB (một lần) để Tổng quan đọc đúng
          flushLocalEmployeeOverrides(data, overrides).then((remaining) => {
            setEmployeeOverrides(remaining && typeof remaining === 'object' ? remaining : {})
            if (Object.keys(overrides).length > Object.keys(remaining || {}).length) {
              message.success('Đã đồng bộ chỉnh sửa nhân viên lên hệ thống')
            }
          }).catch(() => {})
        }

        // Debug duplicate: log số lượng group sau khi normalize key
        
        // Tự động sắp xếp: ngày gần nhất (mới nhất) hiển thị đầu danh sách
        const sortByDateNewestFirst = (a, b) => {
          const dateA = a.execution_date ? dayjs(a.execution_date).valueOf() : 0
          const dateB = b.execution_date ? dayjs(b.execution_date).valueOf() : 0
          return dateB - dateA
        }
        data.sort(sortByDateNewestFirst)
        
        // Lấy danh sách năm có dữ liệu (theo đúng ngày cột Ngày: incident_execution_datetime || execution_date)
        const getItemDisplayDate = (item) => item.incident_execution_datetime || item.execution_date
        const yearsWithData = [...new Set(
          data.map(item => {
            const src = getItemDisplayDate(item)
            return src && dayjs(src).isValid() ? dayjs(src).year() : null
          }).filter(y => y != null)
        )].sort((a, b) => b - a)
        setAvailableYearsFromData(yearsWithData)
        
        // Lọc theo năm đã chọn (client-side), theo đúng ngày cột Ngày
        let yearToFilter = activeOperatingYear
        if (yearsWithData.length > 0 && !yearsWithData.includes(activeOperatingYear)) {
          yearToFilter = yearsWithData[0]
          setActiveOperatingYear(yearsWithData[0])
        }
        if (yearToFilter) {
          data = data.filter(item => {
            const src = getItemDisplayDate(item)
            return src && dayjs(src).isValid() && dayjs(src).year() === yearToFilter
          })
        }

        // Quick stats (Hôm nay / 3 / 7 / 30 ngày) — tính trên dữ liệu sau các filter khác, TRƯỚC khi áp dụng dateRange
        // Loại trừ các task có trạng thái "Đang tạm ngừng" (paused) khỏi thống kê
        ;(() => {
          const today = dayjs().startOf('day')
          const normalizeDay = (item) => {
            const src = item.incident_execution_datetime || item.execution_date
            if (!src) return null
            const d = dayjs(src)
            if (!d.isValid()) return null
            return d.startOf('day')
          }
          // Lịch công tác: đếm lịch gần đây (Hôm nay − (N-1) → Hôm nay)
          const inRecentDays = (d, days) => {
            const end = today.endOf('day')
            const start = today.subtract(days - 1, 'day').startOf('day')
            const t = d.valueOf()
            return t >= start.valueOf() && t <= end.valueOf()
          }

          // Filter loại trừ các task có status 'paused' (Đang tạm ngừng)
          const filteredDataForStats = (Array.isArray(data) ? data : []).filter((it) => it && it.status !== 'paused')

          let cToday = 0
          let c3 = 0
          let c7 = 0
          let c30 = 0
          filteredDataForStats.forEach((it) => {
            const d = normalizeDay(it)
            if (!d) return
            if (d.isSame(today, 'day')) cToday += 1
            if (inRecentDays(d, 3)) c3 += 1
            if (inRecentDays(d, 7)) c7 += 1
            if (inRecentDays(d, 30)) c30 += 1
          })
          setQuickDateStats({ today: cToday, last3: c3, last7: c7, last30: c30 })
        })()
        
        // Client-side filter by dateRange (Từ ngày - Đến ngày)
        // Lọc theo đúng ngày hiển thị ở cột Ngày: dùng incident_execution_datetime || execution_date
        if (dateRange && dateRange.length === 2) {
          const startDate = dateRange[0].format('YYYY-MM-DD')
          const endDate = dateRange[1].format('YYYY-MM-DD')
          const fabFocus = fabScheduleFocusRef.current
          data = data.filter(item => {
            // Giữ hạng mục/phiếu FAB đang mở chi tiết dù lệch timezone 1 ngày
            if (fabFocus?.taskId) {
              const fid = Number(fabFocus.taskId)
              const candidates = [
                item.source_id,
                item.task_id,
                item.original_task_id,
                typeof item.id === 'string' && item.id.match(/_(\d+)/)?.[1],
              ]
              if (candidates.some((v) => Number(v) === fid)) return true
            }
            const dateSource = item.incident_execution_datetime || item.execution_date
            if (!dateSource) return false
            const d = dayjs(dateSource)
            if (!d.isValid()) return false
            const itemDate = d.format('YYYY-MM-DD')
            return itemDate >= startDate && itemDate <= endDate
          })
        }
        if (selectedOvertimeFilter && selectedOvertimeFilter !== 'all') {
          data = data.filter((item) => matchesOvertimeFilter(item, selectedOvertimeFilter))
        }
        // Luôn sắp xếp: ngày gần nhất (mới nhất) đầu danh sách
        data = [...data].sort(sortByDateNewestFirst)
        setReportData(data)
        setReportSummary(summary)
        return
      }
      
      // For other endpoints, set data and return early
      if (activeTab === 'maintenance-completed' || 
          activeTab === 'maintenance-pending' || activeTab === 'equipment') {
        setReportData(data)
        setReportSummary(summary)
        return
      }
      
      // For old endpoints, continue with old logic
      if (activeTab === 'time' || activeTab === 'system' || activeTab === 'building') {
        // Fetch maintenance schedules and incidents by building
        const scheduleParams = {}
        const incidentParams = {}
        if (selectedBuilding) {
          scheduleParams.building = selectedBuilding
          incidentParams.building = selectedBuilding
        }
        if (selectedSystem) {
          scheduleParams.system_type = selectedSystem
          incidentParams.system_type = selectedSystem
        }
        
        // Fetch schedules and incidents
        const [schedulesResponse, incidentsResponse] = await Promise.all([
          api.get('/maintenance/schedules', { params: scheduleParams }).catch(() => ({ data: [] })),
          api.get('/incidents', {
            params: { ...incidentParams, page: 1, page_size: 20, cache_ttl: 60 },
          }).catch(() => ({ data: [] }))
        ])
        
        const schedules = getResponseData(schedulesResponse) || []
        const incidents = getResponseData(incidentsResponse) || []
        
        // Create maps for quick lookup: building_id + system_type_id -> status
        const scheduleStatusMap = {}
        schedules.forEach(schedule => {
          const key = `${schedule.building}_${schedule.system_type}`
          scheduleStatusMap[key] = schedule.status
        })
        
        const incidentStatusMap = {}
        incidents.forEach(incident => {
          const key = `${incident.building}_${incident.system_type}`
          // Map incident status to report status
          let mappedStatus = incident.status
          if (incident.status === 'resolved' || incident.status === 'closed') {
            mappedStatus = 'done'
          } else if (incident.status === 'open' || incident.status === 'transferred') {
            mappedStatus = 'pending'
          }
          // If no status for this building+system, or incident takes priority
          if (!incidentStatusMap[key] || incident.status !== 'closed') {
            incidentStatusMap[key] = mappedStatus
          }
        })
        
        // Fetch equipment count for each unique building + system_type combination
        // Group by building + system_type to avoid duplicate API calls
        const countCache = {}
        const processedData = await Promise.all(
          (Array.isArray(data) ? data : []).map(async (item) => {
            // Get building_id and system_type_id from item
            const buildingId = item.building_id || item.schedule?.building || item.building
            const systemTypeId = item.system_type_id || item.schedule?.system_type || item.system_type
            
            // Get status from schedule or incident, priority: incident > schedule > log
            const statusKey = buildingId && systemTypeId ? `${buildingId}_${systemTypeId}` : null
            let finalStatus = item.status // Default to log status
            
            if (statusKey) {
              // Priority: incident > schedule > log
              if (incidentStatusMap[statusKey]) {
                finalStatus = incidentStatusMap[statusKey]
              } else if (scheduleStatusMap[statusKey]) {
                // Map schedule status to report status
                const scheduleStatus = scheduleStatusMap[statusKey]
                if (scheduleStatus === 'completed') {
                  finalStatus = 'done'
                } else if (scheduleStatus === 'in_progress') {
                  finalStatus = 'in_progress'
                } else if (scheduleStatus === 'not_started') {
                  finalStatus = 'pending'
                }
              }
            }
            
            if (buildingId && systemTypeId) {
              const cacheKey = `${buildingId}_${systemTypeId}`
              if (!countCache[cacheKey]) {
                countCache[cacheKey] = await fetchEquipmentCount(buildingId, systemTypeId)
              }
              return { ...item, equipment_count: countCache[cacheKey], status: finalStatus }
            }
            return { ...item, equipment_count: 0, status: finalStatus }
          })
        )
        
        setReportData(processedData)
        setReportSummary({})
      }
    } catch (error) {
      message.error('Lỗi khi tải dữ liệu báo cáo')
      console.error(error)
      setReportData([])
    } finally {
      setLoading(false)
    }
  }

  // ========== EXPORT FUNCTIONS ==========
  /** Dữ liệu bảng: khi FAB chọn 1 task thì chỉ hiện đúng 1 dòng (không bung loạt ngày) */
  const displayReportData = useMemo(() => {
    const all = Array.isArray(reportData) ? reportData : []
    if (focusTaskId == null) return all
    const matched = all.filter((r) => rowMatchesFocusTask(r, focusTaskId))
    if (matched.length <= 1) return matched

    const focusDate = (fabScheduleFocusRef.current?.date || '').toString().slice(0, 10)
    let base = matched[0]
    if (focusDate) {
      const onDay = matched.find((r) => {
        const d = (r.execution_date || '').toString().slice(0, 10)
        return d === focusDate
      })
      if (onDay) base = onDay
    }

    // Gộp khoảng thời gian đầy đủ của task (giống drawer chi tiết)
    let minStart = base.incident_execution_datetime || base.execution_date
    let maxEnd = base.incident_end_datetime || base.end_date
    matched.forEach((r) => {
      const s = r.incident_execution_datetime || r.execution_date
      const e = r.incident_end_datetime || r.end_date
      if (s && (!minStart || dayjs(s).isBefore(dayjs(minStart)))) minStart = s
      if (e && (!maxEnd || dayjs(e).isAfter(dayjs(maxEnd)))) maxEnd = e
    })

    return [{
      ...base,
      incident_execution_datetime: minStart,
      incident_end_datetime: maxEnd,
      end_date: maxEnd || base.end_date,
      execution_date: focusDate || (minStart ? dayjs(minStart).format('YYYY-MM-DD') : base.execution_date),
    }]
  }, [reportData, focusTaskId])

  const getEmployeeExportData = () => (
    Array.isArray(displayReportData) ? displayReportData.filter((r) => r && r.status !== 'paused') : []
  )

  const buildScheduleExportFilterLabels = () => {
    const categoryName = selectedCategory
      ? getCategories().find((c) => c.id === selectedCategory)?.name
      : null
    const zoneName = selectedZone
      ? (selectedCategory ? getZonesByCategory(selectedCategory) : getZones()).find((z) => z.id === selectedZone)?.name
      : null
    const buildingName = selectedBuilding
      ? getBuildingsForFilter().find((b) => b.id === selectedBuilding)?.name
      : null
    const userName = selectedUser
      ? (users.find((u) => u.id === selectedUser)?.full_name || users.find((u) => u.id === selectedUser)?.username)
      : null
    const systemName = selectedSystem
      ? systemTypes.find((s) => s.id === selectedSystem)?.name
      : null
    return resolveScheduleFilterLabels({
      operatingYear: activeOperatingYear,
      dateRange,
      categoryName,
      zoneName,
      buildingName,
      userName,
      systemName,
      workType: selectedWorkType,
      overtimeFilter: selectedOvertimeFilter,
    })
  }

  const handleExportExcel = async () => {
    try {
      setExportLoading(true)
      const dataToExport = getEmployeeExportData()
      if (!dataToExport.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const otSuffix = selectedOvertimeFilter !== 'all' ? `_${selectedOvertimeFilter}` : ''
      await exportWorkScheduleExcel(dataToExport, {
        filterLabels: buildScheduleExportFilterLabels(),
        filenameSuffix: otSuffix,
      })
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPDF = async (mode = 'pdf') => {
    try {
      setExportLoading(true)
      const dataForPrint = getEmployeeExportData()
      if (!dataForPrint.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const filterLabels = buildScheduleExportFilterLabels()
      if (mode === 'print') {
        await printWorkScheduleReport(dataForPrint, { filterLabels, mode: 'print' })
      } else {
        await exportWorkSchedulePdf(dataForPrint, { filterLabels })
      }
    } catch (error) {
      message.error(mode === 'print' ? 'Lỗi khi in báo cáo' : 'Lỗi khi xuất file PDF')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handlePrint = () => handleExportPDF('print')

  // ========== STATISTICS ==========
  const getStatistics = () => {
    if (activeTab === 'employee') {
      // Tính tổng theo dữ liệu đang hiện trên bảng (đã pin FAB / lọc)
      const filteredData = Array.isArray(displayReportData)
        ? displayReportData.filter((r) => r && r.status !== 'paused')
        : []
      
      const totalSchedules = filteredData.length // Tổng số lịch công tác

      // Card Nhân viên: tổng NV bộ phận Kỹ thuật đang làm (đã trừ nghỉ việc) — không đếm theo lịch
      const totalEmployees = (Array.isArray(users) ? users : []).filter(
        (u) => u && u.status === 'active' && !u.is_terminated,
      ).length
      
      // Tổng số công trình unique
      const uniqueBuildings = new Set(filteredData.map(item => item.building_id || item.building_name).filter(Boolean))
      const totalBuildings = uniqueBuildings.size
      
      // Tổng số hệ thống unique
      const uniqueSystems = new Set(filteredData.map(item => item.system_type_id || item.system_type_name).filter(Boolean))
      const totalSystems = uniqueSystems.size
      const totalOvertime = filteredData.filter((r) => r.is_overtime).length
      
      return { 
        totalSchedules, 
        totalEmployees, 
        totalBuildings, 
        totalSystems,
        totalOvertime,
      }
    }
    
    // Fallback for other tabs (if any remain)
    const total = reportData.length
    const completed = reportData.filter(r => r.status === 'done').length
    const inProgress = reportData.filter(r => r.status === 'in_progress' || r.status === 'pending').length
    const pending = reportData.filter(r => r.status === 'pending').length
    
    return { total, completed, inProgress, pending }
  }

  const stats = getStatistics()

  // ========== COLUMNS ==========
  const getReportColumns = () => {
    // Columns for Lịch công tác (employee tab)
    if (activeTab === 'employee') {
      const extractEmployeeNames = (record, userNames) => {
        const userNamesArray = record.user_names || userNames || []
        if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
          return userNamesArray
            .map((u) => {
              if (typeof u === 'string' && u.trim()) return u.trim()
              if (typeof u === 'object' && u !== null) {
                const formatted = formatNameWithShift(u.user_name ?? u, u.shift)
                return formatted || null
              }
              return null
            })
            .filter(Boolean)
        }
        if (record.user_name && typeof record.user_name === 'string') {
          return record.user_name.split(',').map((n) => n.trim()).filter(Boolean)
        }
        return []
      }

      const renderOvertimeTooltip = (record) => {
        const ot = getOvertimeExportFields(record, scheduleConfig)
        const parts = []
        if (record.is_overtime) {
          parts.push(`Lý do: ${getOvertimeReasonLabel(record.overtime_reason, scheduleConfig)}`)
        }
        if (ot.overtime_time_period !== '-') parts.push(`Khoản TG: ${ot.overtime_time_period}`)
        if (ot.overtime_note_text !== '-') parts.push(`Ghi chú: ${ot.overtime_note_text}`)
        return parts.length ? parts.join('\n') : getOvertimeReasonLabel(record.overtime_reason, scheduleConfig)
      }

      return [
        {
          title: 'STT',
          key: 'stt',
          width: 48,
          align: 'center',
          render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
        },
        {
          title: 'Thời gian',
          dataIndex: 'execution_date',
          key: 'execution_date',
          width: 220,
          ellipsis: true,
          render: (date, record) => {
            if (!date) return '-'
            const showTime = record.work_type === 'incident' || record.work_type === 'repair' || record.work_type === 'maintenance' || record.work_type === 'construction' || record.work_type === 'project'
            const startDt = record.incident_execution_datetime || (showTime ? record.execution_date : null)
            const endDt = record.incident_end_datetime || (showTime ? record.end_date : null)
            const hasTime = showTime && (startDt || endDt) && (String(startDt || '').includes('T') || String(endDt || '').includes('T'))
            let dateLabel
            if (!hasTime) {
              dateLabel = dayjs(date).format('DD/MM/YYYY')
            } else {
              const start = startDt ? dayjs(startDt) : null
              const end = endDt ? dayjs(endDt) : null
              if (start?.isValid() && end?.isValid() && start.isSame(end, 'day')) {
                dateLabel = `${start.format('DD/MM/YYYY')} | ${start.format('HH:mm')}-${end.format('HH:mm')}`
              } else if (start?.isValid() || end?.isValid()) {
                dateLabel = formatDateRange(startDt || date, endDt)
              } else {
                dateLabel = dayjs(date).format('DD/MM/YYYY')
              }
            }
            const content = hasManualOvertimeAssignment(record) ? (
              <Space size={4}>
                <span style={CELL_NOWRAP}>{dateLabel}</span>
                <FieldTimeOutlined style={{ color: '#722ed1', flexShrink: 0 }} />
              </Space>
            ) : (
              <span style={CELL_NOWRAP}>{dateLabel}</span>
            )
            return <Tooltip title={dateLabel}>{content}</Tooltip>
          },
          sorter: (a, b) => {
            const dateA = a.execution_date ? dayjs(a.execution_date).valueOf() : 0
            const dateB = b.execution_date ? dayjs(b.execution_date).valueOf() : 0
            return dateB - dateA
          },
        },
        {
          title: 'Nhân viên',
          dataIndex: 'user_names',
          key: 'user_names',
          width: 220,
          ellipsis: { showTitle: false },
          render: (userNames, record) => {
            const names = extractEmployeeNames(record, userNames)
            const text = names.length > 0 ? names.join(', ') : 'Chưa phân công'
            return (
              <Tooltip title={text}>
                <span style={{ ...CELL_NOWRAP, color: names.length ? undefined : '#999' }}>{text}</span>
              </Tooltip>
            )
          },
        },
        {
          title: 'Công trình',
          dataIndex: 'building_name',
          key: 'building_name',
          width: 150,
          ellipsis: true,
          render: (text) => (
            <Tooltip title={text || '-'}>
              <span style={CELL_NOWRAP}>{text || '-'}</span>
            </Tooltip>
          ),
        },
        {
          title: 'Hệ thống',
          dataIndex: 'system_type_names',
          key: 'system_type_names',
          width: 170,
          ellipsis: true,
          render: (_, record) => {
            const systems = Array.isArray(record.system_type_names) && record.system_type_names.length
              ? record.system_type_names
              : (record.system_type_name ? [record.system_type_name] : [])
            if (!systems.length) return '-'
            const label = systems.join(', ')
            const maxShow = 2
            return (
              <Tooltip title={label}>
                <Space size={4} style={{ flexWrap: 'nowrap', maxWidth: '100%' }}>
                  {systems.slice(0, maxShow).map((name) => (
                    <Tag key={`${record.id}-${name}`} color="geekblue" style={{ margin: 0, maxWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {name}
                    </Tag>
                  ))}
                  {systems.length > maxShow && (
                    <Tag style={{ margin: 0 }}>+{systems.length - maxShow}</Tag>
                  )}
                </Space>
              </Tooltip>
            )
          },
        },
        {
          title: 'Đợt',
          dataIndex: 'so_thu_tu_dot',
          key: 'so_thu_tu_dot',
          width: 64,
          align: 'center',
          render: (_dot, record) => {
            const dots = Array.isArray(record.so_thu_tu_dot_list) && record.so_thu_tu_dot_list.length > 0
              ? record.so_thu_tu_dot_list
              : (record.so_thu_tu_dot != null ? [record.so_thu_tu_dot] : [])
            if (!dots.length) return '-'
            const label = dots.length === 1 ? `Đợt ${dots[0]}` : `Đợt ${dots.join(',')}`
            return <span style={CELL_NOWRAP}>{label}</span>
          },
        },
        {
          title: 'Trạng thái',
          dataIndex: 'status',
          key: 'status',
          width: 118,
          render: (status) => {
            const statusIcons = {
              completed: <CheckCircleOutlined />,
              in_progress: <ClockCircleOutlined />,
              active: <ClockCircleOutlined />,
              pending: <WarningOutlined />,
              cancelled: <WarningOutlined />,
              received: <ClockCircleOutlined />,
              returned: <CheckCircleOutlined />,
              paused: <WarningOutlined />,
            }
            return (
              <Tag color={STATUS_COLORS[status]} icon={statusIcons[status]} style={{ margin: 0 }}>
                {STATUS_LABELS[status] || status}
              </Tag>
            )
          },
        },
        {
          title: 'Loại',
          dataIndex: 'work_type',
          key: 'work_type',
          width: 96,
          render: (workType) => {
            if (!workType) return '-'
            const icons = {
              maintenance: <ToolOutlined />,
              incident: <WarningOutlined />,
              construction: <HomeOutlined />,
              repair: <ToolOutlined />,
              project: <AppstoreOutlined />,
            }
            return (
              <Tag color={WORK_TYPE_COLORS[workType]} icon={icons[workType]} style={{ margin: 0 }}>
                {WORK_TYPE_LABELS[workType] || workType}
              </Tag>
            )
          },
        },
        {
          title: 'Ngoài giờ',
          dataIndex: 'is_overtime',
          key: 'is_overtime',
          width: 88,
          align: 'center',
          render: (isOvertime, record) => {
            const ot = getOvertimeExportFields(record, scheduleConfig)
            if (!isOvertime && ot.overtime_time_period === '-' && ot.overtime_note_text === '-') {
              return <span style={{ color: '#999' }}>-</span>
            }
            return (
              <Tooltip title={renderOvertimeTooltip(record)}>
                <Tag color="purple" icon={<FieldTimeOutlined />} style={{ margin: 0 }}>
                  {isOvertime ? 'OT' : 'Ghi chú'}
                </Tag>
              </Tooltip>
            )
          },
        },
        {
          title: '',
          key: 'actions',
          width: 44,
          align: 'center',
          render: (_, record) => (canEditRowEmployees(user, record) ? (
            <Tooltip title={extractEmployeeNames(record).length ? 'Chỉnh sửa nhân viên' : 'Thêm nhân viên'}>
              <Button
                type="text"
                size="small"
                icon={extractEmployeeNames(record).length ? <EditOutlined /> : <PlusOutlined />}
                onClick={(e) => {
                  e.stopPropagation()
                  handleEditEmployees(record)
                }}
              />
            </Tooltip>
          ) : null),
        },
      ]
    }
    
    // Base columns for other tabs
    const baseColumns = [
      {
        title: 'Ngày',
        dataIndex: 'start_date',
        key: 'start_date',
        width: 120,
        render: (date) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
        sorter: (a, b) => dayjs(a.start_date).unix() - dayjs(b.start_date).unix(),
      },
      {
        title: 'Công trình',
        dataIndex: 'building_name',
        key: 'building_name',
        width: 180,
        render: (text) => (
          <Space>
            <HomeOutlined style={{ color: '#1890ff' }} />
            <span>{text || '-'}</span>
          </Space>
        ),
      },
      {
        title: 'Hệ thống',
        dataIndex: 'system_type_name',
        key: 'system_type_name',
        width: 150,
        render: (text) => (
          <Space>
            <ToolOutlined style={{ color: '#722ed1' }} />
            <span>{text || '-'}</span>
          </Space>
        ),
      },
      {
        title: 'Loại thực hiện',
        dataIndex: 'work_type',
        key: 'work_type',
        width: 130,
        render: (workType) => {
          const labels = {
            maintenance: 'Bảo trì',
            incident: 'Sự cố',
            construction: 'Thi công',
          }
          const colors = {
            maintenance: 'blue',
            incident: 'red',
            construction: 'orange',
          }
          const icons = {
            maintenance: <ToolOutlined />,
            incident: <WarningOutlined />,
            construction: <HomeOutlined />,
          }
          if (!workType) return '-'
          return (
            <Tag color={colors[workType]} icon={icons[workType]}>
              {labels[workType] || workType}
            </Tag>
          )
        },
      },
    ]

    return [
      ...baseColumns,
      {
        title: 'Thiết bị',
        dataIndex: 'equipment_count',
        key: 'equipment_count',
        width: 120,
        align: 'center',
        render: (count, record) => {
          if (count !== undefined && count !== null) {
            return (
              <Tag color="blue" style={{ margin: 0 }}>
                {count} thiết bị
              </Tag>
            )
          }
          return '-'
        },
      },
      {
        title: 'Nhân viên',
        dataIndex: 'user_name',
        key: 'user_name',
        width: 150,
        render: (text) => (
          <Space>
            <UserOutlined style={{ color: '#52c41a' }} />
            <span>{text || 'Chưa phân công'}</span>
          </Space>
        ),
      },
      {
        title: 'Mô tả',
        dataIndex: 'work_description',
        key: 'work_description',
        ellipsis: {
          showTitle: false,
        },
        render: (text) => (
          <Tooltip title={text}>
            {text || '-'}
          </Tooltip>
        ),
      },
      {
        title: 'Trạng thái',
        dataIndex: 'status',
        key: 'status',
        width: 120,
        render: (status) => {
          const colors = {
            done: 'success',
            in_progress: 'processing',
            pending: 'warning',
          }
          const labels = {
            done: 'Hoàn thành',
            in_progress: 'Đang làm',
            pending: 'Chờ thực hiện',
          }
          return (
            <Tag color={colors[status]} icon={status === 'done' ? <CheckCircleOutlined /> : status === 'in_progress' ? <ClockCircleOutlined /> : <WarningOutlined />}>
              {labels[status] || status}
            </Tag>
          )
        },
      },
    ]
  }

  const getReportTitle = () => {
    const titles = {
      employee: 'Lịch công tác',
      'maintenance-completed': 'Báo cáo bảo trì đã thực hiện',
      'maintenance-pending': 'Báo cáo bảo trì chưa thực hiện',
      equipment: 'Báo cáo danh mục thiết bị theo công trình',
    }
    return titles[activeTab] || 'Báo cáo'
  }

  const handleReset = () => {
    setDateRange(getTodayDateRange())
    setSelectedCategory(null)
    setSelectedZone(null)
    setSelectedBuilding(null)
    setSelectedUser(null)
    setSelectedSystem(null)
    setSelectedWorkType(null)
    setSelectedOvertimeFilter('all')
    setSelectedRowKeys([])
    setPagination((p) => ({ ...p, current: 1 }))
  }

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (dateRange?.length === 2) n += 1
    if (selectedCategory) n += 1
    if (selectedZone) n += 1
    if (selectedBuilding) n += 1
    if (selectedUser) n += 1
    if (selectedSystem) n += 1
    if (selectedWorkType) n += 1
    if (selectedOvertimeFilter && selectedOvertimeFilter !== 'all') n += 1
    return n
  }, [
    dateRange, selectedCategory, selectedZone, selectedBuilding,
    selectedUser, selectedSystem, selectedWorkType, selectedOvertimeFilter,
  ])

  const handleViewScheduleMobile = useCallback((record) => {
    if (!record) return
    const refs = Array.isArray(record.task_refs) ? record.task_refs : []
    const first = refs[0]
    const workType = record.work_type || first?.work_type
    // Sự cố: ưu tiên source_id (incident id); bảo trì: task_id (personnel task)
    const taskId = workType === 'incident'
      ? (first?.source_id || first?.task_id || record.source_id || record.task_id)
      : (first?.task_id || first?.source_id || record.task_id || record.source_id)
    if (!workType || !taskId) {
      message.warning('Không xác định được nguồn lịch để xem chi tiết')
      return
    }
    openScheduleTaskDetail(workType, Number(taskId), {
      date: record.execution_date || undefined,
      // Dòng danh sách đã gộp nhiều task → truyền đủ hệ/đợt để modal khớp list
      system_type_names: Array.isArray(record.system_type_names) ? record.system_type_names : undefined,
      so_thu_tu_dot_list: Array.isArray(record.so_thu_tu_dot_list) ? record.so_thu_tu_dot_list : undefined,
    })
  }, [openScheduleTaskDetail])

  const applyQuickDateRange = (days) => {
    setDateRange(getRecentDateRange(days))
    setFocusTaskId(null)
    setPagination((p) => ({ ...p, current: 1 }))
  }

  const activeQuickDateDays = (() => {
    if (!dateRange || dateRange.length !== 2 || !dateRange[0] || !dateRange[1]) return null
    const today = dayjs().startOf('day')
    const start = dateRange[0].startOf('day')
    const end = dateRange[1].startOf('day')
    // Nút nhanh: kết thúc = hôm nay, bắt đầu = hôm nay − (N-1)
    if (!end.isSame(today, 'day')) return null
    const days = end.diff(start, 'day') + 1
    return [1, 3, 7, 30].includes(days) ? days : null
  })()

  // Xử lý chỉnh sửa nhân viên cho một lịch trình
  const handleEditEmployees = (record) => {
    if (!record) return
    if (!canEditRowEmployees(user, record)) {
      message.warning('Bạn không có quyền sửa nhân viên của công việc này')
      return
    }
    setEditingRecord(record)

    // Ưu tiên overrides nếu có
    const override = employeeOverrides?.[record.id]
    const currentUserIds =
      override?.user_ids ||
      record.user_ids ||
      (record.user_names || []).map(u => u.user_id || u.user).filter(Boolean)
    form.setFieldsValue({
      user_ids: currentUserIds,
    })
    setEditEmployeeModalVisible(true)
  }

  // Lưu thay đổi nhân viên → ghi DB để đồng bộ Tổng quan Nhân sự
  const handleSaveEmployees = async (values) => {
    if (!editingRecord) return

    try {
      const userIds = values.user_ids || []
      const idToStore = editingRecord.id
      if (!idToStore) {
        message.error('Không thể lưu: thiếu ID dòng')
        return
      }

      await persistRowEmployeesToBackend(editingRecord, userIds)

      const userNameMap = new Map((users || []).map(u => [u.id, u.full_name || u.username || `User ${u.id}`]))
      const nextUserNames = userIds.map((id) => ({
        user_id: id,
        user_name: userNameMap.get(id) || `User ${id}`,
      }))

      // Xóa override local (đã có trên server)
      setEmployeeOverrides((prev) => {
        const next = { ...(prev || {}) }
        delete next[idToStore]
        try {
          localStorage.setItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY, JSON.stringify(next))
        } catch (_) {}
        return next
      })

      setReportData((prev) => {
        const arr = Array.isArray(prev) ? prev : []
        return arr.map((it) => {
          if (!it || it.id !== idToStore) return it
          return {
            ...it,
            user_ids: userIds,
            user_names: nextUserNames,
            user_name: nextUserNames.map((u) => u.user_name).join(', '),
          }
        })
      })

      message.success('Đã lưu nhân viên — đồng bộ Tổng quan Nhân sự')

      setEditEmployeeModalVisible(false)
      setEditingRecord(null)
      form.resetFields()
    } catch (error) {
      console.error('Error updating employees:', error)
      const errorMsg = error.response?.data?.detail || error.response?.data?.error || error.message || 'Lỗi khi cập nhật nhân viên'
      message.error(errorMsg)
    }
  }

  const clearEmployeeOverride = (rowId) => {
    if (!rowId) return
    setEmployeeOverrides((prev) => {
      const next = { ...(prev || {}) }
      delete next[rowId]
      try {
        localStorage.setItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY, JSON.stringify(next))
      } catch (_) {}
      return next
    })
    setReportData((prev) => {
      const arr = Array.isArray(prev) ? prev : []
      return arr.map((it) => {
        if (!it || it.id !== rowId) return it
        // revert to original from task_refs union if present
        const tr = Array.isArray(it.task_refs) ? it.task_refs : []
        const userSet = new Map()
        tr.forEach((x) => {
          ;(Array.isArray(x.user_names) ? x.user_names : []).forEach((u) => {
            const uid = u?.user_id || u?.user
            const rawName = u?.user_name
            const uname = typeof rawName === 'string'
              ? rawName
              : (rawName && typeof rawName === 'object' && typeof rawName.user_name === 'string'
                ? rawName.user_name
                : null)
            if (uid == null) return
            if (!userSet.has(uid)) userSet.set(uid, uname)
          })
        })
        const user_names = Array.from(userSet.entries()).map(([uid, uname]) => ({
          user_id: uid,
          user_name: typeof uname === 'string' ? uname : null,
        }))
        return {
          ...it,
          user_names,
          user_ids: user_names.map((u) => u.user_id),
          user_name: user_names.length > 0 ? user_names.map((u) => u.user_name).filter(Boolean).join(', ') : null,
        }
      })
    })
    message.success('Đã xóa chỉnh sửa tạm thời')
  }

  const openOvertimeSettingsModal = () => {
    overtimeSettingsForm.setFieldsValue({
      businessHourStart: dayjs().hour(scheduleConfig.businessHourStart).minute(0).second(0),
      businessHourEnd: dayjs().hour(scheduleConfig.businessHourEnd).minute(0).second(0),
      afterHoursGraceMinutes: scheduleConfig.afterHoursGraceMinutes ?? DEFAULT_AFTER_HOURS_GRACE_MINUTES,
      saturdayOff: scheduleConfig.saturdayOff === true,
      sundayOff: scheduleConfig.sundayOff !== false,
      defaultLunchBreakMinutes: scheduleConfig.defaultLunchBreakMinutes ?? DEFAULT_LUNCH_BREAK_MINUTES,
      autoBreakMinOtMinutes: scheduleConfig.autoBreakMinOtMinutes ?? DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
    })
    setOvertimeSettingsOpen(true)
  }

  const handleSaveOvertimeSettings = async () => {
    try {
      const values = await overtimeSettingsForm.validateFields()
      setSavingOvertimeSettings(true)
      await saveScheduleSettings({
        businessHourStart: values.businessHourStart.hour(),
        businessHourEnd: values.businessHourEnd.hour(),
        afterHoursGraceMinutes: values.afterHoursGraceMinutes,
        saturdayOff: values.saturdayOff,
        sundayOff: values.sundayOff,
        defaultLunchBreakMinutes: values.defaultLunchBreakMinutes,
        autoBreakMinOtMinutes: values.autoBreakMinOtMinutes,
      })
      message.success('Đã lưu khung giờ hành chính')
      setOvertimeSettingsOpen(false)
    } catch (error) {
      if (error?.errorFields) return
      message.error(error?.response?.data?.detail || error?.response?.data?.business_hour_end?.[0] || 'Lỗi khi lưu cài đặt')
    } finally {
      setSavingOvertimeSettings(false)
    }
  }

  const collectOvertimeUpdatesFromRows = (selectedRows, mode = 'add', notePayload = null) => {
    const updates = new Map()
    selectedRows.forEach((row) => {
      const dateStr = row.execution_date ? dayjs(row.execution_date).format('YYYY-MM-DD') : null
      if (!dateStr) return

      const refs = Array.isArray(row.task_refs) ? row.task_refs : []
      const effectiveRefs = refs.length > 0
        ? refs
        : [{
            source: row.source,
            task_id: row.task_id,
            source_id: row.source_id,
            work_type: row.work_type,
          }]

      effectiveRefs.forEach((tr) => {
        let key = null
        let source = tr.source
        let recordId = null
        if (source === 'personnel_task' && (tr.task_id != null || row.task_id != null)) {
          recordId = tr.task_id ?? row.task_id
          key = `personnel_task:${recordId}`
        } else if (source === 'construction_work' && (tr.source_id != null || row.source_id != null)) {
          recordId = tr.source_id ?? row.source_id
          key = `construction_work:${recordId}`
        } else if (source === 'repair' && (tr.source_id != null || row.source_id != null)) {
          recordId = tr.source_id ?? row.source_id
          key = `repair:${recordId}`
        } else if (source === 'incident' && (tr.source_id != null || row.source_id != null)) {
          recordId = tr.source_id ?? row.source_id
          key = `incident:${recordId}`
        } else if (source === 'project_task' && (tr.task_id != null || row.task_id != null)) {
          recordId = tr.task_id ?? row.task_id
          key = `project_task:${recordId}`
        }
        if (!key || recordId == null) return
        if (!updates.has(key)) {
          updates.set(key, { source, id: recordId, dates: new Set(), notes: {} })
        }
        const u = updates.get(key)
        u.dates.add(dateStr)
        if (mode === 'add') {
          u.notes[dateStr] = notePayload || buildOvertimeNotePayload({
            timeFrom: '',
            timeTo: '',
            note: 'Ghi nhận ngoài giờ từ Lịch công tác',
          })
        } else if (mode === 'remove') {
          // Chặn mọi OT (tay + tự động) cho ngày này
          u.notes[dateStr] = buildOtClearedNotePayload()
        }
      })
    })
    return updates
  }

  const openOvertimeNoteModal = () => {
    if (!canEditOvertime) {
      message.warning('Chỉ quản trị viên và quản lý mới được ghi chú ngoài giờ')
      return
    }
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng tick chọn ít nhất một dòng')
      return
    }
    const arr = Array.isArray(reportData) ? reportData : []
    const selectedRows = arr.filter((r) => r && selectedRowKeys.includes(r.id))
    if (selectedRows.length === 0) {
      message.warning('Vui lòng tick chọn ít nhất một dòng')
      return
    }
    const usersById = Object.fromEntries((users || []).map((u) => [u.id, u]))
    const eligibleRows = selectedRows.filter((r) => hasOtEligibleAssignee(r.user_ids, usersById))
    if (eligibleRows.length === 0) {
      message.warning('Nhân viên Đội ngoài không gắn OT — vui lòng chọn dòng có nhân viên Kỹ thuật')
      return
    }
    const primaryRow = eligibleRows.find(hasManualOvertimeAssignment) || eligibleRows[0]
    overtimeNoteForm.resetFields()
    overtimeNoteForm.setFieldsValue(getOvertimeNoteFormDefaults(primaryRow, scheduleConfig))
    setOvertimeNoteModalOpen(true)
  }

  const closeOvertimeNoteModal = () => {
    overtimeNoteForm.resetFields()
    setOvertimeNoteModalOpen(false)
  }

  const handleSubmitOvertimeNote = async () => {
    try {
      const values = await overtimeNoteForm.validateFields()
      const [timeFrom, timeTo] = values.overtimeTimeRange || []
      const notePayload = buildOvertimeNotePayload({
        timeFrom: timeFrom.format('HH:mm'),
        timeTo: timeTo.format('HH:mm'),
        note: values.note || '',
        breakMode: values.breakMode || 'auto',
        breakMinutes: values.breakMinutes,
      })
      const arr = Array.isArray(reportData) ? reportData : []
      const selectedRows = arr.filter((r) => r && selectedRowKeys.includes(r.id))
      const usersById = Object.fromEntries((users || []).map((u) => [u.id, u]))
      const eligibleRows = selectedRows.filter((r) => hasOtEligibleAssignee(r.user_ids, usersById))
      if (eligibleRows.length === 0) {
        message.warning('Nhân viên Đội ngoài không gắn OT')
        return
      }
      const taskUpdates = collectOvertimeUpdatesFromRows(eligibleRows, 'add', notePayload)
      if (taskUpdates.size === 0) {
        message.warning('Không có dòng phù hợp để ghi chú ngoài giờ.')
        return
      }
      setOvertimeLoading(true)
      for (const { source, id, dates, notes } of taskUpdates.values()) {
        await patchOvertimeForRecord(source, id, dates, notes, 'add')
      }
      setSelectedRowKeys([])
      closeOvertimeNoteModal()
      await fetchReportData()
      message.success(`Đã lưu ghi chú ngoài giờ cho ${eligibleRows.length} dòng`)
    } catch (error) {
      if (error?.errorFields) return
      console.error('Error saving overtime note:', error)
      message.error(error?.response?.data?.detail || 'Lỗi khi lưu ghi chú ngoài giờ')
    } finally {
      setOvertimeLoading(false)
    }
  }

  const patchOvertimeForRecord = async (source, id, dates, notes, mode = 'add') => {
    const datesArray = Array.from(dates)
    const patchRecord = async (getUrl, patchUrl, currentRecord) => {
      const curNotes = currentRecord?.overtime_date_notes && typeof currentRecord.overtime_date_notes === 'object'
        ? currentRecord.overtime_date_notes
        : {}
      const curDates = normalizeDateList(currentRecord?.overtime_dates)
      if (mode === 'remove') {
        const newNotes = { ...curNotes, ...(notes || {}) }
        // Gỡ khỏi overtime_dates + gắn ot_cleared để chặn OT tự động
        datesArray.forEach((d) => {
          newNotes[d] = (notes && notes[d]) || buildOtClearedNotePayload()
        })
        const newDates = removeOvertimeDates(curDates, datesArray)
        await api.patch(patchUrl, {
          overtime_dates: newDates.length ? newDates : [],
          overtime_date_notes: newNotes,
        })
        return
      }
      const newNotes = { ...curNotes, ...(notes || {}) }
      // Ghi chú mới ghi đè ot_cleared
      const newDates = mergeOvertimeDates(curDates, datesArray)
      await api.patch(patchUrl, {
        overtime_dates: newDates.length ? newDates : [],
        overtime_date_notes: newNotes,
      })
    }

    if (source === 'personnel_task') {
      const res = await api.get(`/personnel/tasks/${id}/`)
      await patchRecord(`/personnel/tasks/${id}/`, `/personnel/tasks/${id}/`, res?.data)
      return
    }
    if (source === 'construction_work') {
      const res = await api.get(`/construction-works/${id}/`)
      await patchRecord(`/construction-works/${id}/`, `/construction-works/${id}/`, res?.data)
      return
    }
    if (source === 'repair') {
      const res = await api.get(`/repairs/${id}/`)
      await patchRecord(`/repairs/${id}/`, `/repairs/${id}/`, res?.data)
      return
    }
    if (source === 'incident') {
      const res = await api.get(`/incidents/${id}/`)
      await patchRecord(`/incidents/${id}/`, `/incidents/${id}/`, res?.data)
      return
    }
    if (source === 'project_task') {
      const res = await api.get(`/project-tasks/${id}/`)
      await patchRecord(`/project-tasks/${id}/`, `/project-tasks/${id}/`, res?.data)
    }
  }

  const handleCancelOvertimeSelected = async () => {
    if (!canEditOvertime) {
      message.warning('Chỉ quản trị viên và quản lý mới được hủy ngoài giờ')
      return
    }
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng tick chọn ít nhất một dòng')
      return
    }
    const arr = Array.isArray(reportData) ? reportData : []
    const selectedRows = arr.filter((r) => r && selectedRowKeys.includes(r.id))
    // Quyền lực: xóa mọi OT — tay (ghi chú) lẫn tự động (CN / sau giờ HC)
    const overtimeRows = selectedRows.filter(
      (r) => r.is_overtime || r.overtime_note || hasManualOvertimeAssignment(r),
    )
    if (overtimeRows.length === 0) {
      message.warning('Chọn dòng đang gắn OT (tự động hoặc ghi chú) để xóa.')
      return
    }
    const taskUpdates = collectOvertimeUpdatesFromRows(overtimeRows, 'remove')
    if (taskUpdates.size === 0) {
      message.warning('Không tìm thấy nguồn task để xóa OT.')
      return
    }
    setOvertimeLoading(true)
    try {
      for (const { source, id, dates, notes } of taskUpdates.values()) {
        await patchOvertimeForRecord(source, id, dates, notes, 'remove')
      }
      setSelectedRowKeys([])
      await fetchReportData()
      message.success(`Đã xóa OT (tay + tự động) cho ${overtimeRows.length} dòng`)
    } catch (error) {
      console.error('Error canceling overtime:', error)
      message.error(error?.response?.data?.detail || 'Lỗi khi hủy ngoài giờ')
    } finally {
      setOvertimeLoading(false)
    }
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Bộ lọc + Actions — ẩn khi tab Thống kê (có filter riêng) */}
      {!isStatsView && (
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div
          className={`work-schedule-toolbar${isMobile ? ' is-mobile' : ''}`}
          style={{ marginBottom: (!isMobile && filterVisible) ? 12 : 4 }}
        >
          {/* Nhóm 1: Điều khiển */}
          <div className="ws-toolbar-group ws-toolbar-controls">
            <div className="work-schedule-year-control">
              {!isMobile && <span>Năm</span>}
              <Select
                value={availableYearsFromData.length > 0 && availableYearsFromData.includes(activeOperatingYear) ? activeOperatingYear : (availableYearsFromData[0] ?? dayjs().year())}
                onChange={(year) => setActiveOperatingYear(year)}
                size={isMobile ? 'small' : 'middle'}
                style={{ minWidth: isMobile ? 88 : 100 }}
                options={
                  availableYearsFromData.length > 0
                    ? availableYearsFromData.map((y) => ({ label: String(y), value: y }))
                    : [{ label: String(dayjs().year()), value: dayjs().year() }]
                }
              />
            </div>
            {isMobile ? (
              <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                  Lọc
                </Button>
              </Badge>
            ) : (
              <Badge count={activeFilterCount} size="small" offset={[-2, 2]}>
                <Button
                  icon={<FilterOutlined />}
                  onClick={() => setFilterVisible(!filterVisible)}
                  type={filterVisible ? 'primary' : 'default'}
                  ghost={filterVisible}
                >
                  Bộ lọc
                </Button>
              </Badge>
            )}
            <Tooltip title="Làm mới">
              <Button
                icon={<ReloadOutlined />}
                onClick={fetchReportData}
                loading={loading}
                aria-label="Làm mới"
              >
                {isMobile ? null : 'Làm mới'}
              </Button>
            </Tooltip>
          </div>

          {/* Nhóm 2: Lọc nhanh theo khoảng thời gian */}
          {activeTab === 'employee' && (
            <div className="ws-toolbar-group ws-toolbar-quick-dates">
              {[
                { label: 'Hôm nay', value: quickDateStats.today, days: 1, color: '#1890ff' },
                { label: '3 ngày', value: quickDateStats.last3, days: 3, color: '#52c41a' },
                { label: '7 ngày', value: quickDateStats.last7, days: 7, color: '#faad14' },
                { label: '30 ngày', value: quickDateStats.last30, days: 30, color: '#722ed1' },
              ].map(({ label, value, days, color }) => {
                const isActive = activeQuickDateDays === days
                return (
                  <Button
                    key={label}
                    type="text"
                    size={isMobile ? 'small' : 'middle'}
                    onClick={() => applyQuickDateRange(days)}
                    className={`work-schedule-quick-date-btn${isActive ? ' is-active' : ''}`}
                    style={{
                      borderColor: isActive ? color : `${color}44`,
                      background: isActive ? `${color}18` : `${color}0a`,
                      color,
                    }}
                  >
                    <span className="ws-qd-label">{label}</span>
                    <span className="ws-qd-value" style={{ color }}>{value}</span>
                  </Button>
                )
              })}
            </div>
          )}

          {/* Nhóm 3: Xuất */}
          <div className="ws-toolbar-group ws-toolbar-export">
            <ExportMenuButton
              iconOnly={isMobile}
              onPrint={handlePrint}
              onExcel={handleExportExcel}
              onPdf={() => handleExportPDF('pdf')}
              loading={exportLoading}
            />
          </div>
        </div>

        {!isMobile && filterVisible && (
          <div className="ws-filter-panel-wrap">
            <ScheduleFilterPanel
              dateRange={dateRange}
              onDateRangeChange={(dates) => {
                if (dates && dates.length === 2) {
                  const [startDate, endDate] = dates
                  if (startDate && endDate && startDate.isAfter(endDate)) {
                    message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                    return
                  }
                }
                setFocusTaskId(null)
                setDateRange(dates)
              }}
              selectedCategory={selectedCategory}
              onCategoryChange={setSelectedCategory}
              selectedZone={selectedZone}
              onZoneChange={setSelectedZone}
              selectedBuilding={selectedBuilding}
              onBuildingChange={setSelectedBuilding}
              selectedUser={selectedUser}
              onUserChange={(v) => {
                setFocusTaskId(null)
                setSelectedUser(v)
              }}
              selectedSystem={selectedSystem}
              onSystemChange={setSelectedSystem}
              selectedWorkType={selectedWorkType}
              onWorkTypeChange={(v) => {
                setFocusTaskId(null)
                setSelectedWorkType(v)
              }}
              selectedOvertimeFilter={selectedOvertimeFilter}
              onOvertimeFilterChange={setSelectedOvertimeFilter}
              categories={getCategories()}
              zones={selectedCategory ? getZonesByCategory(selectedCategory) : getZones()}
              buildings={getBuildingsForFilter().filter((b) => b && b.id)}
              users={users}
              systemTypes={systemTypes}
              canEditOvertime={canEditOvertime && activeTab === 'employee'}
              onSearch={fetchReportData}
              onReset={handleReset}
              onOpenOvertimeSettings={openOvertimeSettingsModal}
            />
          </div>
        )}

        <MaintenanceFilterDrawer
          open={isMobile && filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={handleReset}
          onApply={() => {
            setFilterOpen(false)
            fetchReportData()
          }}
        >
          <div className="ws-filter-section-head" style={{ marginBottom: 8 }}>Ưu tiên</div>
          <div className="mnt-m-filter-field">
            <label>Khoảng thời gian</label>
            <RangePicker
              value={dateRange}
              onChange={(dates) => {
                if (dates && dates.length === 2) {
                  const [startDate, endDate] = dates
                  if (startDate && endDate && startDate.isAfter(endDate)) {
                    message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                    return
                  }
                }
                setFocusTaskId(null)
                setDateRange(dates)
              }}
              format="DD/MM/YYYY"
              style={{ width: '100%' }}
            />
          </div>
          <div className="mnt-m-filter-field">
            <label style={{ color: '#0958d9' }}>Công trình</label>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn công trình"
              allowClear
              value={selectedBuilding || undefined}
              onChange={(value) => setSelectedBuilding(value || null)}
              showSearch
              optionFilterProp="children"
            >
              {getBuildingsForFilter().map((building) => {
                if (!building || !building.id) return null
                return (
                  <Select.Option key={building.id} value={building.id}>
                    {building.name}
                  </Select.Option>
                )
              }).filter(Boolean)}
            </Select>
          </div>
          <div className="mnt-m-filter-field">
            <label style={{ color: '#237804' }}>Nhân viên</label>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn nhân viên"
              allowClear
              value={selectedUser}
              onChange={(v) => {
                setFocusTaskId(null)
                setSelectedUser(v)
              }}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </div>
          <div className="mnt-m-filter-field">
            <label>Loại thực hiện</label>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn loại thực hiện"
              allowClear
              value={selectedWorkType}
              onChange={(v) => {
                setFocusTaskId(null)
                setSelectedWorkType(v)
              }}
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              <Select.Option value="maintenance">Bảo trì</Select.Option>
              <Select.Option value="incident">Sự cố</Select.Option>
              <Select.Option value="construction">Thi công</Select.Option>
              <Select.Option value="repair">Sửa chữa</Select.Option>
              <Select.Option value="project">Dự án</Select.Option>
            </Select>
          </div>

          <div className="ws-filter-section-head" style={{ margin: '12px 0 8px' }}>Tinh chỉnh</div>
          <div className="mnt-m-filter-field">
            <label>Danh mục</label>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn danh mục"
              allowClear
              value={selectedCategory}
              onChange={(value) => {
                setSelectedCategory(value)
                setSelectedZone(null)
                setSelectedBuilding(null)
              }}
              showSearch
              optionFilterProp="children"
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {getCategories().map((category) => (
                <Select.Option key={category.id} value={category.id}>
                  {category.name}
                </Select.Option>
              ))}
            </Select>
          </div>
          <div className="mnt-m-filter-field">
            <label>Khu vực</label>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn khu vực"
              allowClear
              value={selectedZone}
              onChange={(value) => {
                setSelectedZone(value)
                setSelectedBuilding(null)
              }}
              showSearch
              optionFilterProp="children"
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {(selectedCategory ? getZonesByCategory(selectedCategory) : getZones()).map((zone) => (
                <Select.Option key={zone.id} value={zone.id}>
                  {zone.name}
                </Select.Option>
              ))}
            </Select>
          </div>
          <div className="mnt-m-filter-field">
            <label>Hệ thống</label>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn hệ thống"
              allowClear
              value={selectedSystem}
              onChange={setSelectedSystem}
              showSearch
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {systemTypes.map((system) => (
                <Select.Option key={system.id} value={system.id}>
                  {system.name}
                </Select.Option>
              ))}
            </Select>
          </div>
          <div className="mnt-m-filter-field">
            <label>Ngoài giờ</label>
            <Select
              style={{ width: '100%' }}
              value={selectedOvertimeFilter}
              onChange={setSelectedOvertimeFilter}
              options={OVERTIME_FILTER_OPTIONS}
            />
          </div>
        </MaintenanceFilterDrawer>
      </Card>
      )}

      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
        bodyStyle={{ padding: isMobile ? 12 : 24 }}
      >
        <div>
          {activeTab === 'employee' && (
            <div className="ws-view-toolbar">
              <span className="ws-view-toolbar-label">Hiển thị</span>
              <Segmented
                size="small"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  {
                    label: 'Thẻ',
                    value: WORK_SCHEDULE_VIEW_MODES.CARD,
                    icon: <AppstoreOutlined />,
                  },
                  {
                    label: 'Danh sách',
                    value: WORK_SCHEDULE_VIEW_MODES.LIST,
                    icon: <UnorderedListOutlined />,
                  },
                  {
                    label: 'Thống kê',
                    value: WORK_SCHEDULE_VIEW_MODES.STATS,
                    icon: <BarChartOutlined />,
                  },
                ]}
              />
            </div>
          )}

          {isStatsView ? (
            <StaffAssignmentStatsPage
              userOptions={staffStatsUserOptions}
              isMobile={isMobile}
            />
          ) : (displayReportData.length > 0
            || (activeTab === 'employee'
              && viewMode === WORK_SCHEDULE_VIEW_MODES.CARD
              && [3, 7, 30].includes(activeQuickDateDays))) ? (
            <>
              {activeTab === 'employee' && (
                <ScheduleKpiRow stats={stats} isMobile={isMobile} />
              )}
              {!isMobile && activeTab === 'employee' && selectedRowKeys.length > 0 && canEditOvertime && (
                <div className="ws-selection-bar">
                  <span style={{ color: '#666', fontSize: 13 }}>Đã chọn {selectedRowKeys.length} dòng</span>
                  <Button
                    icon={<FieldTimeOutlined />}
                    loading={overtimeLoading}
                    className="page-pill-btn btn-ripple"
                    onClick={openOvertimeNoteModal}
                  >
                    Ghi chú ngoài giờ
                  </Button>
                  <Popconfirm
                    title="Xóa OT / ghi chú ngoài giờ"
                    description="Xóa mọi OT trên dòng đã chọn — gồm ghi chú thủ công và OT tự động (CN / sau giờ HC). Ngày đó sẽ không còn gắn OT."
                    onConfirm={handleCancelOvertimeSelected}
                    okText="Xác nhận xóa"
                    cancelText="Hủy"
                    okButtonProps={{ danger: true, loading: overtimeLoading }}
                  >
                    <Button danger loading={overtimeLoading} className="page-pill-btn btn-ripple">
                      Xóa ghi chú
                    </Button>
                  </Popconfirm>
                </div>
              )}
              {(() => {
                const isCardView = viewMode === WORK_SCHEDULE_VIEW_MODES.CARD
                // Card nhiều ngày: lấy toàn bộ dữ liệu trong khoảng — không cắt theo trang (tránh chỉ còn ~3 ngày)
                const sortedEmployee = activeTab === 'employee'
                  ? [...displayReportData].sort(
                    (a, b) => (dayjs(b.execution_date).valueOf() || 0) - (dayjs(a.execution_date).valueOf() || 0),
                  )
                  : null
                const fillDayGroups = isCardView
                  && activeTab === 'employee'
                  && [3, 7, 30].includes(activeQuickDateDays)
                const pageItems = activeTab === 'employee'
                  ? (isCardView
                    ? sortedEmployee
                    : sortedEmployee.slice(
                      (pagination.current - 1) * pagination.pageSize,
                      pagination.current * pagination.pageSize,
                    ))
                  : displayReportData.slice(
                    (pagination.current - 1) * pagination.pageSize,
                    pagination.current * pagination.pageSize,
                  )

                if (activeTab === 'employee' && isCardView) {
                  if (isMobile) {
                    return (
                      <ScheduleMobileList
                        items={pageItems}
                        loading={loading}
                        onView={handleViewScheduleMobile}
                        onEdit={handleEditEmployees}
                        canEditRecord={(record) => canEditRowEmployees(user, record)}
                      />
                    )
                  }
                  return (
                    <ScheduleDesktopList
                      items={pageItems}
                      loading={loading}
                      selectedRowKeys={canEditOvertime ? selectedRowKeys : []}
                      onSelectionChange={canEditOvertime ? setSelectedRowKeys : undefined}
                      onView={handleViewScheduleMobile}
                      onEdit={handleEditEmployees}
                      canEditRecord={(record) => canEditRowEmployees(user, record)}
                      dateRange={dateRange}
                      fillEmptyDays={fillDayGroups}
                    />
                  )
                }

                // Danh sách (table) — desktop & mobile
                return (
                  <Table
                    className="work-schedule-table"
                    columns={getReportColumns()}
                    dataSource={pageItems}
                    rowKey="id"
                    loading={loading}
                    sticky={isMobile ? false : { offsetHeader: 64 }}
                    pagination={false}
                    tableLayout="fixed"
                    size="small"
                    scroll={isMobile ? { x: 980 } : undefined}
                    onRow={(record) => ({
                      onClick: () => handleViewScheduleMobile(record),
                      style: { cursor: 'pointer' },
                    })}
                    rowSelection={
                      !isMobile && activeTab === 'employee' && canEditOvertime
                        ? {
                            selectedRowKeys,
                            onChange: setSelectedRowKeys,
                          }
                        : null
                    }
                  />
                )
              })()}
              {/* Thanh phân trang — ẩn khi card nhóm theo ngày (đã hiện đủ khoảng 3/7/30) */}
              {!(
                activeTab === 'employee'
                && viewMode === WORK_SCHEDULE_VIEW_MODES.CARD
                && [3, 7, 30].includes(activeQuickDateDays)
              ) && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: 16,
                  marginTop: 16,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ color: 'rgba(0,0,0,0.65)' }}>
                  {(pagination.current - 1) * pagination.pageSize + 1}-{Math.min(
                    pagination.current * pagination.pageSize,
                    displayReportData.length
                  )} của {displayReportData.length} bản ghi
                </span>
                <Space>
                  <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                  <Select
                    value={pagination.pageSize}
                    onChange={(size) => setPagination({ current: 1, pageSize: Number(size) })}
                    getPopupContainer={(node) => node?.parentElement || document.body}
                    options={[
                      { value: 10, label: '10 / trang' },
                      { value: 20, label: '20 / trang' },
                      { value: 50, label: '50 / trang' },
                      { value: 100, label: '100 / trang' },
                    ]}
                    style={{ width: 120 }}
                  />
                </Space>
                <Space>
                  <Button
                    size="small"
                    disabled={pagination.current <= 1}
                    onClick={() => setPagination((p) => ({ ...p, current: p.current - 1 }))}
                  >
                    Trước
                  </Button>
                  <span style={{ fontSize: 14 }}>
                    Trang {pagination.current} / {Math.max(1, Math.ceil(displayReportData.length / pagination.pageSize))}
                  </span>
                  <Button
                    size="small"
                    disabled={pagination.current >= Math.ceil(displayReportData.length / pagination.pageSize)}
                    onClick={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
                  >
                    Sau
                  </Button>
                </Space>
              </div>
              )}
              {activeTab === 'employee'
                && viewMode === WORK_SCHEDULE_VIEW_MODES.CARD
                && [3, 7, 30].includes(activeQuickDateDays) && (
                <div style={{ marginTop: 12, textAlign: 'right', color: 'rgba(0,0,0,0.55)', fontSize: 13 }}>
                  {activeQuickDateDays} ngày · {displayReportData.length} lịch
                </div>
              )}
            </>
          ) : (
            <Empty
              description="Không có dữ liệu báo cáo"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
            >
              <Button type="primary" onClick={fetchReportData}>
                Tải lại dữ liệu
              </Button>
            </Empty>
          )}
        </div>
      </Card>

      {/* Modal chỉnh sửa nhân viên */}
      <Modal
        title="Chỉnh sửa nhân viên"
        open={editEmployeeModalVisible}
        onCancel={() => {
          setEditEmployeeModalVisible(false)
          setEditingRecord(null)
          form.resetFields()
        }}
        onOk={() => form.submit()}
        okText="Lưu"
        cancelText="Hủy"
        width={600}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSaveEmployees}
        >
          <Form.Item
            label="Chọn nhân viên"
            name="user_ids"
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}
          >
            <Select
              mode="multiple"
              placeholder="Chọn nhân viên"
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          {editingRecord && (
            <div style={{ marginTop: 16, padding: 12, background: '#f5f5f5', borderRadius: 4 }}>
              <div><strong>Công trình:</strong> {editingRecord.building_name || '-'}</div>
              <div><strong>Ngày:</strong> {editingRecord.execution_date ? dayjs(editingRecord.execution_date).format('DD/MM/YYYY') : '-'}</div>
              <div><strong>Loại:</strong> {
                editingRecord.work_type === 'maintenance' ? 'Bảo trì' :
                editingRecord.work_type === 'incident' ? 'Sự cố' :
                editingRecord.work_type === 'construction' ? 'Thi công' :
                editingRecord.work_type === 'repair' ? 'Sửa chữa' : '-'
              }</div>
              {employeeOverrides?.[editingRecord.id] && (
                <div style={{ marginTop: 8 }}>
                  <Button danger size="small" onClick={() => clearEmployeeOverride(editingRecord.id)}>
                    Xóa chỉnh sửa tạm thời
                  </Button>
                  <div style={{ marginTop: 4, fontSize: 11, color: '#999' }}>
                    (Chỉnh sửa này chỉ lưu tại trang Lịch công tác trên trình duyệt hiện tại)
                  </div>
                </div>
              )}
            </div>
          )}
        </Form>
      </Modal>

      <Modal
        title="Cài đặt khung giờ ngoài giờ"
        open={overtimeSettingsOpen}
        onCancel={() => setOvertimeSettingsOpen(false)}
        onOk={handleSaveOvertimeSettings}
        okText="Lưu"
        cancelText="Hủy"
        confirmLoading={savingOvertimeSettings}
        width={520}
      >
        <Form form={overtimeSettingsForm} layout="vertical">
          <Form.Item
            label="Giờ bắt đầu hành chính"
            name="businessHourStart"
            rules={[{ required: true, message: 'Vui lòng chọn giờ bắt đầu' }]}
            extra="Công việc bắt đầu trước giờ này (ngày hành chính) được gắn ngoài giờ."
          >
            <TimePicker format="HH:mm" minuteStep={60} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="Giờ kết thúc hành chính"
            name="businessHourEnd"
            rules={[{ required: true, message: 'Vui lòng chọn giờ kết thúc' }]}
            extra="Công việc kết thúc sau giờ này (ngày hành chính) được gắn ngoài giờ."
          >
            <TimePicker format="HH:mm" minuteStep={60} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="Ngưỡng ngoài giờ sau HC (phút)"
            name="afterHoursGraceMinutes"
            rules={[{ required: true, message: 'Chọn ngưỡng' }]}
            extra="Chỉ tính OT weekday khi kết thúc ≥ giờ HC + ngưỡng này."
          >
            <Select
              options={[
                { value: 30, label: '30 phút' },
                { value: 45, label: '45 phút' },
                { value: 60, label: '60 phút' },
              ]}
            />
          </Form.Item>
          <Form.Item name="saturdayOff" valuePropName="checked">
            <Checkbox>Thứ Bảy là ngày nghỉ (mặc định: Thứ Bảy là ngày hành chính như Thứ 2–6)</Checkbox>
          </Form.Item>
          <Form.Item name="sundayOff" valuePropName="checked">
            <Checkbox>Chủ nhật là ngày nghỉ (tự gắn ngoài giờ — không áp dụng Đội ngoài)</Checkbox>
          </Form.Item>
          <Form.Item
            label="Nghỉ mặc định trừ khỏi OT (phút)"
            name="defaultLunchBreakMinutes"
            rules={[{ required: true, message: 'Nhập phút nghỉ mặc định' }]}
            extra="Dùng khi break_mode=auto (vd. CN full ca trừ nghỉ trưa)."
          >
            <InputNumber min={0} max={240} step={15} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
          <Form.Item
            label="Ngưỡng OT dài để auto-trừ nghỉ (phút)"
            name="autoBreakMinOtMinutes"
            rules={[{ required: true, message: 'Nhập ngưỡng' }]}
            extra="Ngày nghỉ: auto-trừ nghỉ nếu bao phủ full khung HC hoặc OT ≥ ngưỡng này."
          >
            <InputNumber min={0} max={1440} step={30} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Ghi chú khoản thời gian ngoài giờ"
        open={overtimeNoteModalOpen}
        onCancel={closeOvertimeNoteModal}
        onOk={handleSubmitOvertimeNote}
        okText="Lưu"
        cancelText="Hủy"
        confirmLoading={overtimeLoading}
        width={560}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Thời gian nghỉ không tính vào giờ OT. Đội ngoài không gắn OT."
        />
        <Form form={overtimeNoteForm} layout="vertical">
          <Form.Item
            label="Khoản thời gian ngoài giờ"
            name="overtimeTimeRange"
            rules={[{ required: true, message: 'Vui lòng chọn khoảng thời gian ngoài giờ' }]}
            extra={`Áp dụng cho mọi ngày đã chọn (Thứ 2 – Chủ nhật). ${OVERNIGHT_RANGE_HINT}`}
          >
            <TimePicker.RangePicker order={false} format="HH:mm" minuteStep={15} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="Cách trừ thời gian nghỉ"
            name="breakMode"
            initialValue="auto"
            rules={[{ required: true, message: 'Chọn cách trừ nghỉ' }]}
          >
            <Select
              options={[
                { value: 'auto', label: 'Tự động (theo cài đặt — ngày nghỉ dài / full ca)' },
                { value: 'manual', label: 'Nhập tay số phút nghỉ' },
                { value: 'none', label: 'Không trừ nghỉ' },
              ]}
            />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.breakMode !== cur.breakMode || prev.overtimeTimeRange !== cur.overtimeTimeRange || prev.breakMinutes !== cur.breakMinutes}>
            {() => {
              const breakMode = overtimeNoteForm.getFieldValue('breakMode') || 'auto'
              const range = overtimeNoteForm.getFieldValue('overtimeTimeRange') || []
              const [tf, tt] = range
              const breakMinutes = overtimeNoteForm.getFieldValue('breakMinutes')
              const offDay = selectedRowKeys.length > 0
                ? isOffDayDate(
                  (Array.isArray(reportData) ? reportData : []).find((r) => r?.id === selectedRowKeys[0])?.execution_date,
                  scheduleConfig,
                )
                : false
              const preview = (tf && tt)
                ? previewOtHours({
                  timeFrom: tf,
                  timeTo: tt,
                  breakMode,
                  breakMinutes,
                  isOffDay: offDay,
                  config: scheduleConfig,
                })
                : null
              return (
                <>
                  {breakMode === 'manual' && (
                    <Form.Item
                      label="Thời gian nghỉ trong khoảng OT"
                      name="breakMinutes"
                      rules={[{ required: true, message: 'Nhập phút nghỉ' }]}
                      extra="Không tính vào số giờ OT."
                    >
                      <InputNumber min={0} max={240} step={15} style={{ width: '100%' }} addonAfter="phút" />
                    </Form.Item>
                  )}
                  {preview && (
                    <Alert
                      type="success"
                      showIcon
                      style={{ marginBottom: 12 }}
                      message={formatOtPreviewLabel(preview)}
                    />
                  )}
                </>
              )
            }}
          </Form.Item>
          <Form.Item label="Ghi chú" name="note">
            <Input.TextArea rows={3} placeholder="Mô tả công việc ngoài giờ (tùy chọn)" />
          </Form.Item>
        </Form>
      </Modal>

      <ScheduleTaskDetailDrawer
        open={scheduleDetailOpen}
        record={scheduleDetailRecord}
        loading={scheduleDetailLoading}
        onClose={() => {
          setScheduleDetailOpen(false)
          setScheduleDetailRecord(null)
        }}
      />
    </div>
  )
}

export default Reports
