import { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import { 
  Tabs, 
  Tag, 
  Space, 
  Card, 
  Row, 
  Col, 
  Badge, 
  Button, 
  Empty,
  Modal,
  Form,
  message,
  Table,
  Select,
  Input,
  Tooltip,
} from 'antd'
import {
  ToolOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  CalendarOutlined,
  FilterOutlined,
  ReloadOutlined,
  SyncOutlined,
  HomeOutlined,
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  SearchOutlined,
  EnvironmentOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  AppstoreOutlined,
  RedoOutlined,
} from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api, { getResponseData } from '../../utils/api'
import { fetchFromSchedules } from '../../utils/apiCache'
import { setVisibleInterval } from '../../utils/visibilityPoll'
import dayjs from 'dayjs'
import { useModulePermission } from '../../hooks/useModulePermission'
import { 
  DUE_DAYS_THRESHOLD, 
  TAB_KEYS, 
  API_ENDPOINTS,
  EXPORT_FILENAMES,
  OPERATING_YEAR_ALL,
} from './constants'
import { 
  getZones, 
  getBuildingsByZone, 
  findZoneForBuilding,
  filterSchedules,
  getCategories,
  getBuildingsByCategory,
  getZonesByCategory,
  findCategoryForBuilding,
  filterBatchesExcludingStopped,
  isMaintenanceContractExpired,
  getMaintenanceScheduleStatus,
  getActiveMaintenanceContractKeys,
  sortOverdueItemsByExpectedDate,
  formatMaintenanceContractPeriod,
  computeRenewalContractDates,
  formatDueDaysLabel,
} from './utils'
import {
  useSchedules,
  usePlanItems,
  useCycles,
  useBuildingsTree,
  useSystemTypes,
  useOperatingYears,
  flattenBuildingsFromTree,
  OPERATING_YEAR_STORAGE_KEY
} from './hooks'
import { MaintenancePageContext } from './MaintenancePageContext'
import BuildingsTab from './components/BuildingsTab'
import PlanBatchesTab from './components/PlanBatchesTab'
import DueTab from './components/DueTab'
import OverdueTab from './components/OverdueTab'
import CyclesTab from './components/CyclesTab'
import ScheduleDrawer from './components/ScheduleDrawer'
import EditBatchDrawer from './components/EditBatchDrawer'
import CycleDrawer from './components/CycleDrawer'
import { createBuildingColumns } from './components/columns/buildingColumns'
import { createPlanBatchColumns } from './components/columns/planBatchColumns'
import { DUE_EXPORT_HEADERS } from './export/dueExportHeaders'
import './maintenance.css'

async function loadReportLogo() {
  return import('../../utils/reportLogo')
}

const MaintenancePage = () => {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { canCreate, canEdit, canDelete } = useModulePermission('maintenance_plans')
  
  // Năm vận hành active: đọc từ localStorage.
  // Trả null khi chưa có giá trị hợp lệ — hiển thị toàn bộ dữ liệu mọi năm thay vì chỉ năm hiện tại.
  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return null
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  // Initialize activeTab from URL query parameter or default
  const tabFromUrl = searchParams.get('tab')
  const initialTab = tabFromUrl && Object.values(TAB_KEYS).includes(tabFromUrl) ? tabFromUrl : TAB_KEYS.BUILDINGS
  const [activeTab, setActiveTab] = useState(initialTab)
  const [modalVisible, setModalVisible] = useState(false)

  // Schedules cần cho Buildings + lọc "Ngừng" trên Plan/Due/Overdue; Cycles khi tab chu kỳ hoặc mở drawer lịch
  const schedulesEnabled = activeTab !== TAB_KEYS.CYCLES
  const cyclesEnabled = activeTab === TAB_KEYS.CYCLES || modalVisible

  // Hooks for data fetching (schedules lọc theo activeOperatingYear)
  const { schedules: rawSchedules, loading: schedulesLoading, refetch: refetchSchedules } = useSchedules({
    building: null,
    system_type: null,
    operating_year: activeOperatingYear,
    enabled: schedulesEnabled,
  })
  const { buildingsTree, refetch: refetchBuildingsTree } = useBuildingsTree()
  const allBuildings = useMemo(() => flattenBuildingsFromTree(buildingsTree), [buildingsTree])
  const refetchAllBuildings = refetchBuildingsTree
  const { systemTypes, refetch: refetchSystemTypes } = useSystemTypes()
  const { cycles, refetch: refetchCycles } = useCycles({ enabled: cyclesEnabled })
  const { refetch: refetchPlanItems } = usePlanItems({ autoFetch: false })
  const { years: operatingYearsList, byBuilding: operatingYearsByBuilding, refetch: refetchOperatingYears } = useOperatingYears()

  const operatingYearSelectOptions = useMemo(() => {
    const currentYear = dayjs().year()
    const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
    const fallbackRange = Array.from({ length: 8 }, (_, i) => currentYear - 5 + i)
    const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
      (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
    )
    return [
      { value: OPERATING_YEAR_ALL, label: 'Tất cả năm' },
      ...merged.sort((a, b) => b - a).map((y) => ({ value: y, label: `Năm ${y}` })),
    ]
  }, [operatingYearsList, activeOperatingYear])

  // Local state
  const [batches, setBatches] = useState([])
  const [loading, setLoading] = useState(false)
  const batchesFetchingRef = useRef(false) // Tránh gọi fetchBatches trùng khi request trước chưa xong (504)
  const batchesCacheRef = useRef({ operatingYear: null, fetchedAt: 0, data: [] })
  const [currentTime, setCurrentTime] = useState(dayjs()) // Thời gian hiện tại để cập nhật real-time
  
  // Update activeTab when URL query parameter changes
  useEffect(() => {
    const tabFromUrl = searchParams.get('tab')
    if (tabFromUrl && Object.values(TAB_KEYS).includes(tabFromUrl)) {
      setActiveTab(tabFromUrl)
    }
  }, [searchParams])

  // Prefetch batches (silent) để badge Due/Overdue đúng trên mọi tab; cache trong fetchBatches
  useEffect(() => {
    fetchBatches({ silent: true })
  }, [activeOperatingYear])

  // Lưu năm vận hành đã chọn vào localStorage (toàn bộ hệ thống dùng chung).
  // Bỏ qua khi null để không ghi chuỗi "null" làm hỏng parseInt khi đọc lại.
  useEffect(() => {
    if (activeOperatingYear == null) return
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])
  const [activeBatchTab, setActiveBatchTab] = useState(1) // Tab đợt hiện tại
  const [editBatchModalVisible, setEditBatchModalVisible] = useState(false)
  const [editingBatch, setEditingBatch] = useState(null)
  const [batchSaveLoading, setBatchSaveLoading] = useState(false)
  const [batchForm] = Form.useForm()
  const [editingSchedule, setEditingSchedule] = useState(null)
  const [renewalSourceSchedule, setRenewalSourceSchedule] = useState(null)
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)
  const [selectedZoneInModal, setSelectedZoneInModal] = useState(null)
  const [selectedBuildingInModal, setSelectedBuildingInModal] = useState(null)
  const [buildingSystemTypes, setBuildingSystemTypes] = useState([])
  const [exportLoading, setExportLoading] = useState(false)
  const [syncSchedulesLoading, setSyncSchedulesLoading] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [dueDaysThreshold] = useState(DUE_DAYS_THRESHOLD)
  const [filters, setFilters] = useState({
    category: null,
    zone: null,
    building: [], // Cho phép chọn nhiều công trình
    // Cho phép chọn nhiều hệ thống trong tab Danh sách công trình bảo trì
    system_type: [],
    cycle_months: null,
    status: null,
    search: '',
  })
  // Pagination state cho tab "Danh sách công trình bảo trì"
  const [buildingsPagination, setBuildingsPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  // Pagination state cho các tab: Kế hoạch / Tới hạn / Quá hạn
  const [planPagination, setPlanPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [duePagination, setDuePagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [overduePagination, setOverduePagination] = useState({
    current: 1,
    pageSize: 20,
  })

  // Bộ lọc nhanh theo card thống kê tab DUE
  // all | in7 | in14 | in20
  const [dueStatsFilter, setDueStatsFilter] = useState('all')

  const [selectedRowKeys, setSelectedRowKeys] = useState([])
  const [dueFilters, setDueFilters] = useState({
    category: null,
    zone: null,
    building: null,
    system_type: null,
    search: '',
  })
  const [overdueFilters, setOverdueFilters] = useState({
    category: null,
    zone: null,
    building: null,
    system_type: null,
    search: '',
  })
  // Bộ lọc nhanh theo card thống kê tab OVERDUE
  // all | under7 | between7and30 | over30
  const [overdueStatsFilter, setOverdueStatsFilter] = useState('all')
  const [batchFilters, setBatchFilters] = useState({
    category: null,
    zone: null,
    building: null,
    // Cho phép chọn nhiều hệ thống trong bộ lọc nâng cao tab Kế hoạch
    system_type: [],
    dot: null,
    trang_thai: null,
    month: null, // 1–12 — từ Tổng quan (?month=)
    search: '',
  })

  // Áp dụng năm vận hành từ URL (Tổng quan -> ?operating_year=2026)
  useEffect(() => {
    const yearFromUrl = searchParams.get('operating_year')
    if (!yearFromUrl) return
    const y = parseInt(yearFromUrl, 10)
    if (!Number.isFinite(y) || y < 2000 || y > 2100) return
    setActiveOperatingYear((prev) => (prev === y ? prev : y))
  }, [searchParams])

  // Áp dụng bộ lọc trạng thái đợt bảo trì từ URL (vd: Dashboard -> ?tab=plan&trang_thai=in_progress&all_dots=1)
  useEffect(() => {
    const statusFromUrl = searchParams.get('trang_thai') || searchParams.get('status')
    const monthFromUrl = searchParams.get('month')
    const monthNum = monthFromUrl != null && monthFromUrl !== ''
      ? parseInt(monthFromUrl, 10)
      : null
    const validMonth = Number.isFinite(monthNum) && monthNum >= 1 && monthNum <= 12 ? monthNum : null

    setBatchFilters((prev) => {
      let next = prev
      if (statusFromUrl) {
        const normalized = String(statusFromUrl).toLowerCase()
        if (['planned', 'in_progress', 'done'].includes(normalized) && prev.trang_thai !== normalized) {
          next = { ...next, trang_thai: normalized }
        }
      }
      if (validMonth != null && prev.month !== validMonth) {
        next = next === prev ? { ...prev, month: validMonth } : { ...next, month: validMonth }
      }
      return next
    })
  }, [searchParams])

  // Dashboard KPI -> tab Danh sách công trình bảo trì (?hd_status=expired|inactive|renewed)
  useEffect(() => {
    const hdStatus = String(searchParams.get('hd_status') || '').toLowerCase()
    if (!['expired', 'inactive', 'active', 'renewed'].includes(hdStatus)) return
    setFilters((prev) => (prev.status === hdStatus ? prev : { ...prev, status: hdStatus }))
    setFilterVisible(true)
  }, [searchParams])

  const clearAllDotsSearchParam = () => {
    const next = new URLSearchParams(searchParams)
    let changed = false
    if (next.has('all_dots')) {
      next.delete('all_dots')
      changed = true
    }
    if (next.has('month')) {
      next.delete('month')
      changed = true
    }
    if (next.has('trang_thai')) {
      next.delete('trang_thai')
      changed = true
    }
    if (next.has('status')) {
      next.delete('status')
      changed = true
    }
    if (changed) setSearchParams(next, { replace: true })
  }

  const [form] = Form.useForm()

  // Cycle management state
  const [cycleModalVisible, setCycleModalVisible] = useState(false)
  const [editingCycle, setEditingCycle] = useState(null)
  const [cycleForm] = Form.useForm()

  // Bổ sung Danh mục / Khu vực từ buildingsTree khi API chưa trả đủ
  const getCategoryNameByBuildingId = (buildingId) => {
    if (!buildingId || !buildingsTree || !Array.isArray(buildingsTree)) return null
    const category = findCategoryForBuilding(buildingsTree, buildingId)
    return category?.name || null
  }

  const getZoneNameByBuildingId = (buildingId) => {
    if (!buildingId || !buildingsTree || !Array.isArray(buildingsTree)) return null
    const zoneId = findZoneForBuilding(buildingsTree, buildingId)
    if (!zoneId) return null
    return getZones(buildingsTree).find((z) => z.id === zoneId)?.name || null
  }

  const enrichedRawSchedules = useMemo(() => {
    const base = Array.isArray(rawSchedules) ? rawSchedules : []
    if (!buildingsTree?.length) return base
    return base.map((item) => ({
      ...item,
      category_name: item.category_name || getCategoryNameByBuildingId(item.building),
      zone_name: item.zone_name || getZoneNameByBuildingId(item.building),
    }))
  }, [rawSchedules, buildingsTree])

  const schedules = useMemo(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return enrichedRawSchedules
    return filterSchedules(enrichedRawSchedules, filters, buildingsTree, getBuildingsByZone)
  }, [enrichedRawSchedules, filters, buildingsTree])

  const activeContractKeys = useMemo(
    () => getActiveMaintenanceContractKeys(enrichedRawSchedules),
    [enrichedRawSchedules]
  )

  // Tổng số công trình UNIQUE cho tab "Danh sách công trình bảo trì"
  // Nếu nhiều dòng có cùng "Tên công trình" thì được tính là 1
  const uniqueBuildingsCount = useMemo(() => {
    const set = new Set()
    ;(Array.isArray(schedules) ? schedules : []).forEach((item) => {
      const name = String(item?.building_name || '').trim()
      if (name) set.add(name)
    })
    return set.size
  }, [schedules])

  const filteredSchedules = schedules

  // Sort 1 lần theo schedules (không sort lại khi user chỉ đổi page)
  const sortedSchedules = useMemo(() => {
    return [...filteredSchedules].sort((a, b) => {
      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })
  }, [filteredSchedules])

  // Phân trang thủ công cho tab "Danh sách công trình bảo trì" — mặc định sắp xếp theo tên công trình (A–Z)
  const paginatedSchedules = useMemo(() => {
    const start = (buildingsPagination.current - 1) * buildingsPagination.pageSize
    const end = start + buildingsPagination.pageSize
    return sortedSchedules.slice(start, end)
  }, [sortedSchedules, buildingsPagination.current, buildingsPagination.pageSize])

  // currentTime chỉ cần cho Due/Overdue; refresh batches tối đa 5 phút/lần khi tab Plan/Due/Overdue.
  useEffect(() => {
    let clearClock = null
    if (activeTab === TAB_KEYS.DUE || activeTab === TAB_KEYS.OVERDUE) {
      clearClock = setInterval(() => setCurrentTime(dayjs()), 60000)
    }
    const clearBatchPoll = setVisibleInterval(() => {
      if (activeTab === TAB_KEYS.PLAN || activeTab === TAB_KEYS.DUE || activeTab === TAB_KEYS.OVERDUE) {
        if (!batchesFetchingRef.current) fetchBatches({ silent: true })
      }
    }, 5 * 60 * 1000)

    return () => {
      if (clearClock) clearInterval(clearClock)
      clearBatchPoll()
    }
  }, [activeTab])

  // Helper để lấy danh sách công trình theo khu vực (cần khai báo trước các useMemo dùng nó)
  const getBuildingsByZoneId = (zoneId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []
    return getBuildingsByZone(buildingsTree, zoneId)
  }

  // Công trình "Ngừng" (tab Danh sách công trình bảo trì) — ẩn khỏi Đợt / Tới hạn / Quá hạn
  const batchesExcludingStopped = useMemo(() => {
    if (!batches?.length) return []
    return filterBatchesExcludingStopped(batches, enrichedRawSchedules)
  }, [batches, enrichedRawSchedules])

  const filteredDueBatches = useMemo(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return batchesExcludingStopped
    let filtered = [...batchesExcludingStopped]

    if (dueFilters.category) {
      const categoryBuildings = getBuildingsByCategory(buildingsTree, dueFilters.category).map((b) => b.id)
      filtered = filtered.filter((batch) => categoryBuildings.includes(batch.building_id))
    }

    if (dueFilters.zone) {
      const zoneBuildings = getBuildingsByZoneId(dueFilters.zone).map((b) => b.id)
      filtered = filtered.filter((batch) => zoneBuildings.includes(batch.building_id))
    }

    if (dueFilters.building) {
      filtered = filtered.filter((batch) => batch.building_id === dueFilters.building)
    }

    if (dueFilters.system_type) {
      filtered = filtered.filter((batch) => batch.system_type_id === dueFilters.system_type)
    }

    return filtered
  }, [batchesExcludingStopped, buildingsTree, dueFilters.category, dueFilters.zone, dueFilters.building, dueFilters.system_type])

  const filteredOverdueBatches = useMemo(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return batchesExcludingStopped
    let filtered = [...batchesExcludingStopped]

    if (overdueFilters.category) {
      const categoryBuildings = getBuildingsByCategory(buildingsTree, overdueFilters.category).map((b) => b.id)
      filtered = filtered.filter((batch) => categoryBuildings.includes(batch.building_id))
    }

    if (overdueFilters.zone) {
      const zoneBuildings = getBuildingsByZoneId(overdueFilters.zone).map((b) => b.id)
      filtered = filtered.filter((batch) => zoneBuildings.includes(batch.building_id))
    }

    if (overdueFilters.building) {
      filtered = filtered.filter((batch) => batch.building_id === overdueFilters.building)
    }

    if (overdueFilters.system_type) {
      filtered = filtered.filter((batch) => batch.system_type_id === overdueFilters.system_type)
    }

    return filtered
  }, [batchesExcludingStopped, buildingsTree, overdueFilters.category, overdueFilters.zone, overdueFilters.building, overdueFilters.system_type])

  const dueItems = useMemo(() => {
    // Luôn compute khi có data — badge tab không phụ thuộc activeTab (L1)
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []

    const today = currentTime.startOf('day')
    let filteredBatches = [...filteredDueBatches]

    filteredBatches = filteredBatches.map((batch) => ({
      ...batch,
      category_name: batch?.category_name || getCategoryNameByBuildingId(batch?.building_id),
    }))

    if (dueFilters.search) {
      const searchLower = dueFilters.search.toLowerCase()
      filteredBatches = filteredBatches.filter((batch) =>
        (batch.category_name && batch.category_name.toLowerCase().includes(searchLower)) ||
        (batch.zone_name && batch.zone_name.toLowerCase().includes(searchLower)) ||
        (batch.building_name && batch.building_name.toLowerCase().includes(searchLower)) ||
        (batch.system_type_name && batch.system_type_name.toLowerCase().includes(searchLower))
      )
    }

    const parseToStartOfDay = (v) => {
      if (!v) return null
      const d = dayjs(v).startOf('day')
      return d.isValid() ? d : null
    }

    const bySchedule = new Map()
    filteredBatches.forEach((b) => {
      const scheduleKey = `${b.schedule_id || 'no-schedule'}-${b.building_id}-${b.system_type_id}`
      if (!bySchedule.has(scheduleKey)) bySchedule.set(scheduleKey, [])
      bySchedule.get(scheduleKey).push(b)
    })

    const due = []

    bySchedule.forEach((items) => {
      if (!items || items.length === 0) return

      const cycleMonthsRaw =
        items.find((x) => Number(x?.chu_ky_thang) > 0)?.chu_ky_thang ??
        items.find((x) => Number(x?.cycle_months) > 0)?.cycle_months ??
        3
      const cycleMonths = Number(cycleMonthsRaw) > 0 ? Number(cycleMonthsRaw) : 3

      const doneItems = items
        .filter((x) => String(x?.trang_thai || '').toLowerCase() === 'done')
        .map((x) => {
          const baseStr = x.ngay_thuc_hien || x.ngay_du_kien || x.ngay_bat_dau
          const baseDay = parseToStartOfDay(baseStr)
          return { x, baseStr, baseDay }
        })
        .filter((r) => !!r.baseDay)
        .sort((a, b) => b.baseDay.valueOf() - a.baseDay.valueOf())

      const lastDone = doneItems[0] || null
      if (!lastDone?.baseDay) return

      const baseStartDateStr = lastDone.baseStr
      const dueDate = lastDone.baseDay.add(cycleMonths, 'month').startOf('day')
      const nextDot = Number(lastDone?.x?.so_thu_tu_dot || 0) + 1
      const nextDotItem = items.find((x) => Number(x?.so_thu_tu_dot) === nextDot) || null
      const representative = nextDotItem || lastDone.x

      if (!dueDate || !dueDate.isValid()) return

      const positiveDots = items
        .map((x) => Number(x?.so_thu_tu_dot))
        .filter((n) => Number.isFinite(n) && n > 0)
      const maxContractDot = positiveDots.length ? Math.max(...positiveDots) : 0
      const endHd = parseToStartOfDay(items.find((x) => x?.end_date_hd)?.end_date_hd)
      if (maxContractDot > 0 && nextDot > maxContractDot) return
      if (endHd && dueDate.isAfter(endHd)) return

      const daysUntil = dueDate.diff(today, 'days')
      if (daysUntil >= 0 && daysUntil <= DUE_DAYS_THRESHOLD) {
        due.push({
          ...representative,
          category_name: representative?.category_name || getCategoryNameByBuildingId(representative?.building_id),
          so_thu_tu_dot: nextDot,
          daysUntil,
          ngay_toi_han: dueDate.format('YYYY-MM-DD'),
          ngay_bat_dau_dot_cu: baseStartDateStr,
        })
      }
    })

    const uniqueDueMap = new Map()
    due.forEach((item) => {
      const buildingId = String(item.building_id || '').trim()
      const systemTypeId = String(item.system_type_id || '').trim()
      const uniqueKey = `${buildingId}-${systemTypeId}`

      if (!uniqueDueMap.has(uniqueKey)) {
        uniqueDueMap.set(uniqueKey, item)
      } else {
        const existingItem = uniqueDueMap.get(uniqueKey)

        if (item.daysUntil < existingItem.daysUntil) {
          uniqueDueMap.set(uniqueKey, item)
        } else if (item.daysUntil === existingItem.daysUntil && item.so_thu_tu_dot < existingItem.so_thu_tu_dot) {
          uniqueDueMap.set(uniqueKey, item)
        }
      }
    })

    const uniqueDue = Array.from(uniqueDueMap.values())
    uniqueDue.sort((a, b) => {
      if (a.daysUntil !== b.daysUntil) {
        return (a.daysUntil || 0) - (b.daysUntil || 0)
      }
      return (a.so_thu_tu_dot || 0) - (b.so_thu_tu_dot || 0)
    })

    return uniqueDue
  }, [buildingsTree, currentTime, filteredDueBatches, dueFilters.search])

  const overdueItems = useMemo(() => {
    // Luôn compute khi có data — badge tab không phụ thuộc activeTab (L1)
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []

    const today = currentTime.startOf('day')
    let filteredBatches = [...filteredOverdueBatches]

    filteredBatches = filteredBatches.map((batch) => ({
      ...batch,
      category_name: batch?.category_name || getCategoryNameByBuildingId(batch?.building_id),
    }))

    if (overdueFilters.search) {
      const searchLower = overdueFilters.search.toLowerCase()
      filteredBatches = filteredBatches.filter((batch) =>
        (batch.category_name && batch.category_name.toLowerCase().includes(searchLower)) ||
        (batch.zone_name && batch.zone_name.toLowerCase().includes(searchLower)) ||
        (batch.building_name && batch.building_name.toLowerCase().includes(searchLower)) ||
        (batch.system_type_name && batch.system_type_name.toLowerCase().includes(searchLower))
      )
    }

    const parseToStartOfDay = (v) => {
      if (!v) return null
      const d = dayjs(v).startOf('day')
      return d.isValid() ? d : null
    }

    const cutoffDate = dayjs('2025-12-31').startOf('day')
    const bySchedule = new Map()
    filteredBatches.forEach((b) => {
      const scheduleKey = `${b.schedule_id || 'no-schedule'}-${b.building_id}-${b.system_type_id}`
      if (!bySchedule.has(scheduleKey)) bySchedule.set(scheduleKey, [])
      bySchedule.get(scheduleKey).push(b)
    })

    const overdue = []

    bySchedule.forEach((items) => {
      if (!items || items.length === 0) return

      const cycleMonthsRaw =
        items.find((x) => Number(x?.chu_ky_thang) > 0)?.chu_ky_thang ??
        items.find((x) => Number(x?.cycle_months) > 0)?.cycle_months ??
        3
      const cycleMonths = Number(cycleMonthsRaw) > 0 ? Number(cycleMonthsRaw) : 3

      const doneItems = items
        .filter((x) => String(x?.trang_thai || '').toLowerCase() === 'done')
        .map((x) => {
          const baseStr = x.ngay_thuc_hien || x.ngay_du_kien || x.ngay_bat_dau
          const baseDay = parseToStartOfDay(baseStr)
          return { x, baseStr, baseDay }
        })
        .filter((r) => !!r.baseDay)
        .sort((a, b) => b.baseDay.valueOf() - a.baseDay.valueOf())

      const lastDone = doneItems[0] || null

      let dueDate = null
      let representative = items[0]
      let baseStartDateStr = null
      let dotNum = Number(representative?.so_thu_tu_dot || 1)

      if (lastDone?.baseDay) {
        baseStartDateStr = lastDone.baseStr
        dueDate = lastDone.baseDay.add(cycleMonths, 'month').startOf('day')
        dotNum = Number(lastDone?.x?.so_thu_tu_dot || 0) + 1

        const nextDotItem = items.find((x) => Number(x?.so_thu_tu_dot) === dotNum) || null
        representative = nextDotItem || lastDone.x

        const positiveDots = items
          .map((x) => Number(x?.so_thu_tu_dot))
          .filter((n) => Number.isFinite(n) && n > 0)
        const maxContractDot = positiveDots.length ? Math.max(...positiveDots) : 0
        const endHd = parseToStartOfDay(items.find((x) => x?.end_date_hd)?.end_date_hd)
        if (maxContractDot > 0 && dotNum > maxContractDot) return
        if (endHd && dueDate.isAfter(endHd)) return
      } else {
        const candidatesPast = items
          .filter((x) => String(x?.trang_thai || '').toLowerCase() !== 'done')
          .map((x) => {
            const dStr = x.ngay_du_kien || x.ngay_bat_dau
            const d = parseToStartOfDay(dStr)
            return { x, dStr, d }
          })
          .filter((r) => !!r.d)
          .filter((r) => r.d.diff(today, 'days') < 0)
          .sort((a, b) => a.d.valueOf() - b.d.valueOf())

        const overdueCandidate = candidatesPast[0] || null
        if (!overdueCandidate?.d) return
        dueDate = overdueCandidate.d
        representative = overdueCandidate.x
        baseStartDateStr = null
        dotNum = Number(overdueCandidate?.x?.so_thu_tu_dot || 1)
      }

      if (!dueDate || !dueDate.isValid()) return

      const daysUntil = dueDate.diff(today, 'days')
      if (daysUntil < 0) {
        if (
          dueDate.isBefore(cutoffDate.add(1, 'day')) &&
          String(representative?.trang_thai || '').toLowerCase() === 'done'
        ) {
          return
        }

        const daysOverdue = Math.abs(daysUntil)

        overdue.push({
          ...representative,
          so_thu_tu_dot: dotNum,
          category_name: representative?.category_name || getCategoryNameByBuildingId(representative?.building_id),
          cycle_months: representative?.cycle_months || representative?.chu_ky_thang || cycleMonths,
          daysOverdue,
          daysUntil,
          ngay_toi_han: dueDate.format('YYYY-MM-DD'),
          ngay_bat_dau_dot_cu: baseStartDateStr,
          ngay_du_kien: representative?.ngay_du_kien || representative?.ngay_bat_dau || dueDate.format('YYYY-MM-DD'),
        })
      }
    })

    const uniqueOverdueMap = new Map()
    overdue.forEach((item) => {
      const buildingId = String(item.building_id || '').trim()
      const systemTypeId = String(item.system_type_id || '').trim()
      const uniqueKey = `${buildingId}-${systemTypeId}`

      if (!uniqueOverdueMap.has(uniqueKey)) {
        uniqueOverdueMap.set(uniqueKey, item)
      } else {
        const existingItem = uniqueOverdueMap.get(uniqueKey)

        if (item.daysOverdue > existingItem.daysOverdue) {
          uniqueOverdueMap.set(uniqueKey, item)
        } else if (item.daysOverdue === existingItem.daysOverdue && item.so_thu_tu_dot < existingItem.so_thu_tu_dot) {
          uniqueOverdueMap.set(uniqueKey, item)
        }
      }
    })

    const uniqueOverdue = Array.from(uniqueOverdueMap.values())
    return sortOverdueItemsByExpectedDate(uniqueOverdue)
  }, [buildingsTree, currentTime, filteredOverdueBatches, overdueFilters.search])

  // Base list cho tab DUE: khớp dueItems (dedupe building_id + system_type_id — giống Dashboard)
  const dueItemsStatsBase = useMemo(() => {
    const map = new Map()
    ;(Array.isArray(dueItems) ? dueItems : []).forEach((item) => {
      const buildingId = String(item?.building_id ?? '').trim()
      const systemTypeId = String(item?.system_type_id ?? '').trim()
      if (!buildingId || !systemTypeId) return
      const key = `${buildingId}-${systemTypeId}`

      if (!map.has(key)) {
        map.set(key, item)
        return
      }

      const existing = map.get(key)
      const newDays = item?.daysUntil ?? 0
      const existingDays = existing?.daysUntil ?? 0
      if (newDays < existingDays) {
        map.set(key, item)
      } else if (
        newDays === existingDays &&
        Number(item?.so_thu_tu_dot || 0) < Number(existing?.so_thu_tu_dot || 0)
      ) {
        map.set(key, item)
      }
    })
    return Array.from(map.values())
  }, [dueItems])

  // Nhóm đếm thống kê card: cùng công trình + cùng ngày đến hạn (đợt tiếp theo) = 1
  const dueStatsGrouped = useMemo(() => {
    const normalizeDueDateKey = (raw) => {
      const v = raw || ''
      const d = dayjs(v)
      if (d.isValid()) return d.format('YYYY-MM-DD')
      return String(v).trim()
    }

    const map = new Map()
    ;(Array.isArray(dueItemsStatsBase) ? dueItemsStatsBase : []).forEach((item) => {
      const buildingId = String(item?.building_id ?? '').trim()
      const buildingName = String(item?.building_name ?? '').trim()
      const dueDateKey = normalizeDueDateKey(
        item?.ngay_toi_han || item?.dueDate || item?.next_maintenance_date
      )
      if ((!buildingId && !buildingName) || !dueDateKey) return
      const key = buildingId ? `${buildingId}|${dueDateKey}` : `${buildingName}|${dueDateKey}`

      if (!map.has(key)) {
        map.set(key, { daysUntil: item?.daysUntil ?? 0 })
        return
      }

      const existing = map.get(key)
      const newDays = item?.daysUntil ?? 0
      if (newDays < (existing?.daysUntil ?? 0)) {
        map.set(key, { daysUntil: newDays })
      }
    })
    return Array.from(map.values())
  }, [dueItemsStatsBase])

  // Danh sách DUE sau khi áp dụng filter theo card thống kê
  const dueItemsFiltered = useMemo(() => {
    const arr = Array.isArray(dueItemsStatsBase) ? dueItemsStatsBase : []
    switch (dueStatsFilter) {
      case 'in7':
        return arr.filter((x) => (x?.daysUntil || 0) <= 7)
      case 'in14':
        return arr.filter((x) => (x?.daysUntil || 0) > 7 && (x?.daysUntil || 0) <= 14)
      case 'in20':
        return arr.filter((x) => (x?.daysUntil || 0) > 14 && (x?.daysUntil || 0) <= 20)
      case 'all':
      default:
        return arr
    }
  }, [dueItemsStatsBase, dueStatsFilter])

  // Reset page khi đổi filter theo card
  useEffect(() => {
    setDuePagination((p) => ({ ...p, current: 1 }))
  }, [dueStatsFilter])

  // Phân trang thủ công cho tab "Bảo trì tới hạn"
  const paginatedDueItems = useMemo(() => {
    const start = (duePagination.current - 1) * duePagination.pageSize
    return dueItemsFiltered.slice(start, start + duePagination.pageSize)
  }, [dueItemsFiltered, duePagination.current, duePagination.pageSize])

  // Lọc batches theo năm vận hành (đợt bảo trì thuộc năm được chọn)
  const batchesFilteredByYear = useMemo(() => {
    if (!batchesExcludingStopped || batchesExcludingStopped.length === 0) return []
    // "Tất cả năm" / chưa chọn năm → không lọc (L3)
    if (activeOperatingYear == null) return batchesExcludingStopped
    const Y = activeOperatingYear
    const yearStart = dayjs(`${Y}-01-01`)
    const yearEnd = dayjs(`${Y}-12-31`)
    return batchesExcludingStopped.filter(b => {
      const start = b.ngay_bat_dau || b.ngay_du_kien
      const end = b.ngay_ket_thuc
      if (!start && !end) return false
      const startDate = start ? dayjs(start) : null
      const endDate = end ? dayjs(end) : null
      if (startDate && endDate) {
        return !(endDate.isBefore(yearStart) || startDate.isAfter(yearEnd))
      }
      if (endDate) return endDate.year() === Y
      if (startDate) return startDate.year() === Y
      return false
    })
  }, [batchesExcludingStopped, activeOperatingYear])

  // Tính toán danh sách các đợt từ batches (đã lọc theo năm)
  const batchDots = useMemo(() => {
    if (!batchesFilteredByYear || batchesFilteredByYear.length === 0) return []
    const dots = [...new Set(batchesFilteredByYear.map(b => b.so_thu_tu_dot))].sort((a, b) => a - b)
    return dots
  }, [batchesFilteredByYear])

  // Nhóm batches theo đợt (đã lọc theo năm)
  const batchesByDot = useMemo(() => {
    if (!batchesFilteredByYear || batchesFilteredByYear.length === 0) return {}
    const grouped = {}
    batchesFilteredByYear.forEach(batch => {
      const dot = batch.so_thu_tu_dot
      if (!grouped[dot]) {
        grouped[dot] = []
      }
      grouped[dot].push(batch)
    })
    return grouped
  }, [batchesFilteredByYear])

  // Tính số công trình UNIQUE cho mỗi đợt (đếm unique theo Tên công trình)
  const uniqueBuildingsCountByDot = useMemo(() => {
    const counts = {}
    Object.entries(batchesByDot).forEach(([dot, batches]) => {
      const set = new Set()
      ;(Array.isArray(batches) ? batches : []).forEach((item) => {
        const name = String(item?.building_name || '').trim()
        if (name) set.add(name)
      })
      counts[dot] = set.size
    })
    return counts
  }, [batchesByDot])

  // Tính tổng số đợt (sum theo từng đợt)
  const totalBatchesCount = useMemo(() => {
    if (!batchesByDot || Object.keys(batchesByDot).length === 0) return 0
    // Đếm UNIQUE theo (Đợt + Công trình + Ngày thực hiện) để tránh đếm trùng
    const uniqueKeys = new Set()
    Object.entries(batchesByDot).forEach(([dot, dotBatches]) => {
      const arr = Array.isArray(dotBatches) ? dotBatches : []
      arr.forEach((b) => {
        const buildingKey = (b?.building_id ?? b?.building ?? b?.building_name ?? '')
          .toString()
          .trim()
        const dateSrc = b?.ngay_thuc_hien || b?.ngay_bat_dau || b?.ngay_du_kien || null
        const dayKey = dateSrc && dayjs(dateSrc).isValid() ? dayjs(dateSrc).format('YYYY-MM-DD') : ''
        if (!buildingKey || !dayKey) return
        uniqueKeys.add(`${dot}|${buildingKey}|${dayKey}`)
      })
    })
    return uniqueKeys.size
  }, [batchesByDot])

  // Fetch building system types khi building được chọn
  useEffect(() => {
    const fetchBuildingSystemTypes = async () => {
      if (!selectedBuildingInModal) {
        setBuildingSystemTypes([])
        return
      }
      try {
        // Lấy danh sách hệ thống kỹ thuật đang bảo trì từ Building
        const response = await api.get(`/buildings/${selectedBuildingInModal}/`)
        const building = response.data
        
        // Lấy system_types từ building (đã được filter is_active=True)
        const systemTypes = building?.system_types || []
        
        // Format để phù hợp với Select component
        const formattedSystemTypes = systemTypes.map(st => ({
          id: st.id,
          name: st.name || st.code || 'Unknown',
          code: st.code || '',
        }))
        
        setBuildingSystemTypes(formattedSystemTypes)
        
        // Nếu đang edit và đã có system_type trong form, đảm bảo nó vẫn được giữ lại
        if (editingSchedule && modalVisible) {
          const currentSystemType = form.getFieldValue('system_type')
          if (currentSystemType) {
            // Kiểm tra xem system_type hiện tại có trong danh sách mới không
            const exists = formattedSystemTypes.some(st => st.id === currentSystemType)
            if (!exists) {
              // Nếu không có, thử set lại từ editingSchedule
              const systemTypeId = editingSchedule.system_type || editingSchedule.system_type_id
              if (systemTypeId) {
                form.setFieldsValue({ system_type: systemTypeId })
              }
            }
          }
        }
      } catch (error) {
        console.error('Error fetching building system types:', error)
        setBuildingSystemTypes([])
      }
    }
    
    fetchBuildingSystemTypes()
  }, [selectedBuildingInModal, editingSchedule, modalVisible])

  // Đảm bảo form được set lại category khi selectedCategoryInModal thay đổi và đang edit
  // Set form values khi modal mở và editing schedule có dữ liệu
  useEffect(() => {
    if (modalVisible && editingSchedule) {
      // Đợi một chút để đảm bảo Select components đã render với options
      const timer = setTimeout(() => {
        const formValues = {
          category: selectedCategoryInModal,
          zone: selectedZoneInModal,
          building: editingSchedule.building || editingSchedule.building_id,
          system_type: editingSchedule.system_type ?? editingSchedule.system_type_id ?? null,
          cycle_months: editingSchedule.cycle_months || 3,
          last_maintenance_date: editingSchedule.last_maintenance_date ? dayjs(editingSchedule.last_maintenance_date) : null,
          next_maintenance_date: editingSchedule.next_maintenance_date ? dayjs(editingSchedule.next_maintenance_date) : null,
          status: (editingSchedule.building_status || editingSchedule.building?.status || 'active') === 'active' ? 'active' : 'inactive',
        }
        form.setFieldsValue(formValues)
      }, 200)
      return () => clearTimeout(timer)
    }
  }, [modalVisible, editingSchedule, selectedCategoryInModal, selectedZoneInModal, form])

  // Prefill form gia hạn HĐ (tạo mới từ bản ghi hết hạn)
  useEffect(() => {
    if (!modalVisible || editingSchedule || !renewalSourceSchedule) return
    const timer = setTimeout(() => {
      const { start, end } = computeRenewalContractDates(renewalSourceSchedule)
      form.setFieldsValue({
        category: selectedCategoryInModal,
        zone: selectedZoneInModal,
        building: renewalSourceSchedule.building || renewalSourceSchedule.building_id,
        system_type: renewalSourceSchedule.system_type ?? renewalSourceSchedule.system_type_id ?? null,
        cycle_months: renewalSourceSchedule.cycle_months || 3,
        last_maintenance_date: start,
        next_maintenance_date: end,
        status: 'active',
      })
    }, 200)
    return () => clearTimeout(timer)
  }, [modalVisible, editingSchedule, renewalSourceSchedule, selectedCategoryInModal, selectedZoneInModal, form])

  // Thống kê cho tab PLAN - theo đợt hiện tại đang chọn (real-time)
  // Cập nhật từ "Trạng thái" theo thời gian thực
  const planStatsForCurrentDot = useMemo(() => {
    if (!batchesByDot || Object.keys(batchesByDot).length === 0) {
      return {
        total: 0,
        done: 0,
        inProgress: 0,
        planned: 0,
      }
    }
    
    // Lấy batches của đợt hiện tại
    const currentDotBatches = batchesByDot[activeBatchTab] || []

    // Đếm UNIQUE theo Tên công trình (building_name) để tránh đếm trùng.
    // Nếu có nhiều dòng cùng tên công trình nhưng khác trạng thái, ưu tiên: done > in_progress > planned
    const statusRank = { planned: 0, in_progress: 1, done: 2 }
    const normalizeStatus = (s) => {
      if (s === 'done' || s === 'in_progress' || s === 'planned') return s
      return 'planned'
    }
    const buildUniqueKey = (b) => {
      const buildingName = String(b?.building_name || '').trim()
      if (!buildingName) return null
      return buildingName
    }

    const statusByKey = new Map()
    ;(Array.isArray(currentDotBatches) ? currentDotBatches : []).forEach((b) => {
      const key = buildUniqueKey(b)
      if (!key) return
      const s = normalizeStatus(b?.trang_thai)
      const prev = statusByKey.get(key)
      if (!prev) {
        statusByKey.set(key, s)
        return
      }
      if ((statusRank[s] ?? 0) > (statusRank[prev] ?? 0)) {
        statusByKey.set(key, s)
      }
    })

    let done = 0
    let inProgress = 0
    let planned = 0
    statusByKey.forEach((s) => {
      if (s === 'done') done += 1
      else if (s === 'in_progress') inProgress += 1
      else planned += 1
    })

    return {
      total: statusByKey.size,
      done,
      inProgress,
      planned,
    }
  }, [batchesByDot, activeBatchTab, currentTime])

  // Thống kê tổng cho tab PLAN (giữ lại để tương thích)
  // Đếm UNIQUE theo Tên công trình (building_name) để tránh đếm trùng.
  // Nếu có nhiều dòng cùng tên công trình nhưng khác trạng thái, ưu tiên: done > in_progress > planned
  const planStats = useMemo(() => {
    const allBatches = Array.isArray(batchesFilteredByYear) ? batchesFilteredByYear : []
    if (allBatches.length === 0) {
    return {
        total: 0,
        done: 0,
        inProgress: 0,
        planned: 0,
      }
    }

    const statusRank = { planned: 0, in_progress: 1, done: 2 }
    const normalizeStatus = (s) => {
      if (s === 'done' || s === 'in_progress' || s === 'planned') return s
      return 'planned'
    }
    const buildUniqueKey = (b) => {
      const buildingName = String(b?.building_name || '').trim()
      if (!buildingName) return null
      return buildingName
    }

    const statusByKey = new Map()
    allBatches.forEach((b) => {
      const key = buildUniqueKey(b)
      if (!key) return
      const s = normalizeStatus(b?.trang_thai)
      const prev = statusByKey.get(key)
      if (!prev) {
        statusByKey.set(key, s)
        return
      }
      if ((statusRank[s] ?? 0) > (statusRank[prev] ?? 0)) {
        statusByKey.set(key, s)
      }
    })

    let done = 0
    let inProgress = 0
    let planned = 0
    statusByKey.forEach((s) => {
      if (s === 'done') done += 1
      else if (s === 'in_progress') inProgress += 1
      else planned += 1
    })

    return {
      total: statusByKey.size,
      done,
      inProgress,
      planned,
    }
  }, [batchesFilteredByYear])

  // Thống kê cho tab DUE — đếm theo (công trình + ngày đến hạn), mỗi nhóm = 1
  const dueStats = useMemo(() => {
    const base = Array.isArray(dueStatsGrouped) ? dueStatsGrouped : []

    let in7Days = 0
    let in14Days = 0
    let in20Days = 0

    base.forEach((item) => {
      const d = item?.daysUntil ?? 0
      if (d <= 7) {
        in7Days += 1
      } else if (d > 7 && d <= 14) {
        in14Days += 1
      } else if (d > 14 && d <= 20) {
        in20Days += 1
      }
    })

    return {
      total: base.length,
      in7Days,
      in14Days,
      in20Days,
    }
  }, [dueStatsGrouped])

  // Nhóm đếm thống kê card OVERDUE: cùng công trình + cùng ngày đến hạn = 1
  const overdueStatsGrouped = useMemo(() => {
    const normalizeDueDateKey = (raw) => {
      const v = raw || ''
      const d = dayjs(v)
      if (d.isValid()) return d.format('YYYY-MM-DD')
      return String(v).trim()
    }

    const map = new Map()
    ;(Array.isArray(overdueItems) ? overdueItems : []).forEach((item) => {
      const buildingId = String(item?.building_id ?? '').trim()
      const buildingName = String(item?.building_name ?? '').trim()
      const dueDateKey = normalizeDueDateKey(
        item?.ngay_toi_han || item?.dueDate || item?.ngay_du_kien || item?.ngay_bat_dau
      )
      if ((!buildingId && !buildingName) || !dueDateKey) return
      const key = buildingId ? `${buildingId}|${dueDateKey}` : `${buildingName}|${dueDateKey}`

      if (!map.has(key)) {
        map.set(key, { daysOverdue: item?.daysOverdue ?? 0 })
        return
      }

      const existing = map.get(key)
      const newDays = item?.daysOverdue ?? 0
      if (newDays > (existing?.daysOverdue ?? 0)) {
        map.set(key, { daysOverdue: newDays })
      }
    })
    return Array.from(map.values())
  }, [overdueItems])

  const overdueStats = useMemo(() => {
    const base = Array.isArray(overdueStatsGrouped) ? overdueStatsGrouped : []

    let under7Days = 0
    let between7And30Days = 0
    let over30Days = 0

    base.forEach((item) => {
      const d = item?.daysOverdue || 0
      if (d > 0 && d <= 7) {
        under7Days += 1
      } else if (d > 7 && d <= 30) {
        between7And30Days += 1
      } else if (d > 30) {
        over30Days += 1
      }
    })

    return {
      total: base.length,
      under7Days,
      between7And30Days,
      over30Days,
    }
  }, [overdueStatsGrouped])

  // Danh sách OVERDUE sau khi áp dụng filter theo card thống kê
  const overdueItemsFiltered = useMemo(() => {
    const allItems = Array.isArray(overdueItems) ? overdueItems : []

    return allItems.filter((item) => {
      const d = item?.daysOverdue || 0
      switch (overdueStatsFilter) {
        case 'under7':
          return d > 0 && d <= 7
        case 'between7and30':
          return d > 7 && d <= 30
        case 'over30':
          return d > 30
        case 'all':
        default:
          return d > 0
      }
    })
  }, [overdueStatsFilter, overdueItems])

  // Reset page khi đổi filter theo card
  useEffect(() => {
    setOverduePagination((p) => ({ ...p, current: 1 }))
  }, [overdueStatsFilter])

  // Phân trang thủ công cho tab "Bảo trì quá hạn" sau khi lọc theo card
  const paginatedOverdueItemsFiltered = useMemo(() => {
    const start = (overduePagination.current - 1) * overduePagination.pageSize
    return overdueItemsFiltered.slice(start, start + overduePagination.pageSize)
  }, [overdueItemsFiltered, overduePagination.current, overduePagination.pageSize])

  // Thống kê cho tab CYCLES
  const cycleStats = useMemo(() => {
    const activeCount = cycles.filter(c => c.trang_thai === 'active').length
    const inactiveCount = cycles.filter(c => c.trang_thai === 'inactive').length
    return {
      total: cycles.length,
      active: activeCount,
      inactive: inactiveCount,
    }
  }, [cycles])

  // Chế độ gộp tất cả đợt: từ Dashboard/Tổng quan (?all_dots=1) khi lọc trạng thái hoặc tháng
  const isAllDotsBatchView = useMemo(() => {
    const allDotsParam = searchParams.get('all_dots')
    const enabled = allDotsParam === '1' || allDotsParam === 'true'
    if (!enabled || batchFilters.dot) return false
    const hasStatus = !!(batchFilters.trang_thai && batchFilters.trang_thai !== 'all')
    const hasMonth = !!(batchFilters.month && batchFilters.month >= 1 && batchFilters.month <= 12)
    return hasStatus || hasMonth
  }, [searchParams, batchFilters.trang_thai, batchFilters.dot, batchFilters.month])

  const planBatchScopeLabel = (() => {
    const parts = []
    if (isAllDotsBatchView) parts.push('tất cả đợt')
    else parts.push(`đợt ${activeBatchTab}`)
    if (batchFilters.month >= 1 && batchFilters.month <= 12) {
      parts.push(`tháng ${batchFilters.month}`)
    }
    return parts.join(' · ')
  })()

  // Lấy batches của đợt hiện tại (hoặc tất cả đợt khi lọc trạng thái) và áp dụng filter
  const filteredPlanBatches = useMemo(() => {
    let filtered = isAllDotsBatchView
      ? (Array.isArray(batchesFilteredByYear) ? [...batchesFilteredByYear] : [])
      : (batchesByDot[activeBatchTab] || [])
    
    // Áp dụng các filter (chỉ filter nếu không phải "all")
    if (batchFilters.category) {
      const categoryBuildings = getBuildingsByCategory(buildingsTree, batchFilters.category).map(b => b.id)
      filtered = filtered.filter(b => categoryBuildings.includes(b.building_id))
    }
    if (batchFilters.zone && batchFilters.zone !== 'all') {
      const zoneBuildings = getBuildingsByZoneId(batchFilters.zone).map(b => b.id)
      filtered = filtered.filter(b => zoneBuildings.includes(b.building_id))
    }
    if (batchFilters.building && batchFilters.building !== 'all') {
      filtered = filtered.filter(b => b.building_id === batchFilters.building)
    }
    // Lọc theo nhiều hệ thống nếu người dùng chọn
    if (Array.isArray(batchFilters.system_type) && batchFilters.system_type.length > 0) {
      filtered = filtered.filter(b => batchFilters.system_type.includes(b.system_type_id))
    }
    if (batchFilters.dot && batchFilters.dot !== 'all') {
      filtered = filtered.filter(b => b.so_thu_tu_dot === batchFilters.dot)
    }
    if (batchFilters.trang_thai && batchFilters.trang_thai !== 'all') {
      filtered = filtered.filter(b => b.trang_thai === batchFilters.trang_thai)
    }
    // Lọc theo tháng của "Ngày bắt đầu" đợt (ngay_bat_dau)
    if (batchFilters.month >= 1 && batchFilters.month <= 12) {
      const m = batchFilters.month
      const y = activeOperatingYear
      filtered = filtered.filter((b) => {
        const raw = b?.ngay_bat_dau
        if (!raw) return false
        const d = dayjs(raw)
        if (!d.isValid()) return false
        if (d.month() + 1 !== m) return false
        if (y != null && d.year() !== y) return false
        return true
      })
    }
    if (batchFilters.search) {
      const searchLower = batchFilters.search.toLowerCase()
      filtered = filtered.filter(b => 
        (b.zone_name && b.zone_name.toLowerCase().includes(searchLower)) ||
        (b.category_name && b.category_name.toLowerCase().includes(searchLower)) ||
        (b.building_name && b.building_name.toLowerCase().includes(searchLower)) ||
        (b.system_type_name && b.system_type_name.toLowerCase().includes(searchLower))
      )
    }

    return filtered
  }, [
    isAllDotsBatchView,
    batchesFilteredByYear,
    activeBatchTab,
    batchesByDot,
    buildingsTree,
    activeOperatingYear,
    batchFilters.category,
    batchFilters.zone,
    batchFilters.building,
    batchFilters.system_type,
    batchFilters.dot,
    batchFilters.trang_thai,
    batchFilters.month,
    batchFilters.search,
  ])

  const currentBatches = useMemo(() => filteredPlanBatches, [filteredPlanBatches])

  // Reset page khi đổi đợt hoặc đổi bộ lọc (để tránh rơi vào trang trống sau khi lọc)
  useEffect(() => {
    setPlanPagination((p) => ({ ...p, current: 1 }))
  }, [
    isAllDotsBatchView,
    activeBatchTab,
    batchFilters.category,
    batchFilters.zone,
    batchFilters.building,
    batchFilters.dot,
    batchFilters.trang_thai,
    batchFilters.month,
    batchFilters.search,
    batchFilters.system_type,
  ])

  // Thống kê cho tab PLAN - theo đợt hiện tại, nhưng TÍNH SAU KHI LỌC (Danh mục / Khu vực / Công trình / ...)
  // Đếm UNIQUE theo Tên công trình (building_name) và ưu tiên trạng thái: done > in_progress > planned
  const planStatsForCurrentDotFiltered = useMemo(() => {
    const arr = Array.isArray(currentBatches) ? currentBatches : []
    if (arr.length === 0) {
      return { total: 0, done: 0, inProgress: 0, planned: 0 }
    }

    const statusRank = { planned: 0, in_progress: 1, done: 2 }
    const normalizeStatus = (s) => {
      if (s === 'done' || s === 'in_progress' || s === 'planned') return s
      return 'planned'
    }
    const buildUniqueKey = (b) => {
      const buildingName = String(b?.building_name || '').trim()
      if (!buildingName) return null
      return buildingName
    }

    const statusByKey = new Map()
    arr.forEach((b) => {
      const key = buildUniqueKey(b)
      if (!key) return
      const s = normalizeStatus(b?.trang_thai)
      const prev = statusByKey.get(key)
      if (!prev) {
        statusByKey.set(key, s)
        return
      }
      if ((statusRank[s] ?? 0) > (statusRank[prev] ?? 0)) {
        statusByKey.set(key, s)
      }
    })

    let done = 0
    let inProgress = 0
    let planned = 0
    statusByKey.forEach((s) => {
      if (s === 'done') done += 1
      else if (s === 'in_progress') inProgress += 1
      else planned += 1
    })

    return {
      total: statusByKey.size,
      done,
      inProgress,
      planned,
    }
  }, [currentBatches])

  // Phân trang thủ công cho tab "Kế hoạch bảo trì"
  const paginatedCurrentBatches = useMemo(() => {
    const sorted = [...currentBatches].sort((a, b) => {
      if (isAllDotsBatchView) {
        const dA = a.ngay_bat_dau ? dayjs(a.ngay_bat_dau) : null
        const dB = b.ngay_bat_dau ? dayjs(b.ngay_bat_dau) : null
        const validA = dA && dA.isValid()
        const validB = dB && dB.isValid()
        if (validA && validB) {
          const dateDiff = dA.valueOf() - dB.valueOf()
          if (dateDiff !== 0) return dateDiff
        } else if (validA && !validB) return -1
        else if (!validA && validB) return 1
      }
      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })
    const start = (planPagination.current - 1) * planPagination.pageSize
    return sorted.slice(start, start + planPagination.pageSize)
  }, [currentBatches, planPagination.current, planPagination.pageSize, isAllDotsBatchView])

  // Reset activeBatchTab khi batches thay đổi
  useEffect(() => {
    if (batchDots.length > 0 && !batchDots.includes(activeBatchTab)) {
      setActiveBatchTab(batchDots[0])
    }
  }, [batchDots, activeBatchTab])

  // Cập nhật form khi editingBatch thay đổi
  useEffect(() => {
    if (editBatchModalVisible && editingBatch) {
      batchForm.resetFields()
      const dateValue = editingBatch.ngay_bat_dau || editingBatch.ngay_du_kien
      batchForm.setFieldsValue({
        ngay_bat_dau: dateValue ? dayjs(dateValue) : null,
        trang_thai: editingBatch.trang_thai || 'planned',
      })
    }
  }, [editingBatch, editBatchModalVisible, batchForm])

  const fetchBatches = async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    if (batchesFetchingRef.current) return
    batchesFetchingRef.current = true
    try {
      const nowMs = Date.now()
      const cacheTTLms = 30 * 1000
      const cached = batchesCacheRef.current
      const canUseCache =
        !force &&
        cached &&
        cached.operatingYear === activeOperatingYear &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < cacheTTLms

      if (canUseCache) {
        setBatches(cached.data)
        return
      }

      if (!silent) setLoading(true)
      const response = await fetchFromSchedules(api, {
        operating_year: activeOperatingYear,
        timeout: 90000,
        force,
      })
      const data = getResponseData(response)
      const arr = Array.isArray(data) ? data : []
      setBatches(arr)
      batchesCacheRef.current = { operatingYear: activeOperatingYear, fetchedAt: nowMs, data: arr }
    } catch (error) {
      console.error('Error fetching batches:', error)
      const detail = error?.response?.data?.detail
      const hint = error?.response?.data?.hint
      if (detail || hint) {
        message.error(`${detail || 'Không thể tải danh sách đợt bảo trì'}${hint ? `.${hint}` : ''}`)
      } else {
      message.error('Không thể tải danh sách đợt bảo trì')
      }
      setBatches([])
    } finally {
      setLoading(false)
      batchesFetchingRef.current = false
    }
  }

  const handleEditBatch = (batch) => {
    setEditingBatch(batch)
    setEditBatchModalVisible(true)
  }

  const handleSaveBatch = async () => {
    if (!editingBatch) return
    setBatchSaveLoading(true)
    try {
      const values = await batchForm.validateFields()
      const rawDate = values.ngay_bat_dau
      const ngay_bat_dau = rawDate && (typeof rawDate === 'string' ? rawDate : dayjs(rawDate).format('YYYY-MM-DD'))
      
      // Kiểm tra ngày bắt đầu
      if (!ngay_bat_dau) {
        message.error('Vui lòng chọn ngày bắt đầu')
        return
      }
      
      // Nếu có plan_id và id, cập nhật plan item
      if (editingBatch.plan_id && editingBatch.id) {
        const updateData = {
          ngay_du_kien: ngay_bat_dau,
        }
        
        // Cập nhật trạng thái nếu có
        if (values.trang_thai) {
          updateData.trang_thai = values.trang_thai
          
          // Nếu chuyển sang "done" và chưa có ngày thực hiện, tự động set ngày thực hiện = ngày dự kiến
          if (values.trang_thai === 'done' && !editingBatch.ngay_thuc_hien) {
            updateData.ngay_thuc_hien = ngay_bat_dau
          }
        }
        
        await api.patch(`/maintenance/plan-items/${editingBatch.id}/`, updateData)
        message.success('Cập nhật thành công. Các đợt tiếp theo sẽ được tự động cập nhật theo chu kỳ.')
      } else {
        // Nếu chưa có plan item, tạo mới
        // Trước tiên cần tạo plan nếu chưa có
        let planId = editingBatch.plan_id
        if (!planId) {
          // Format ngày cho plan
          const startDate = editingBatch.start_date_hd 
            ? (typeof editingBatch.start_date_hd === 'string' 
                ? editingBatch.start_date_hd 
                : dayjs(editingBatch.start_date_hd).format('YYYY-MM-DD'))
            : null
          const endDate = editingBatch.end_date_hd 
            ? (typeof editingBatch.end_date_hd === 'string' 
                ? editingBatch.end_date_hd 
                : dayjs(editingBatch.end_date_hd).format('YYYY-MM-DD'))
            : null
          
          if (!startDate || !endDate) {
            message.error('Thông tin ngày hợp đồng không hợp lệ')
            return
          }
          
          // Kiểm tra xem plan đã tồn tại chưa
          try {
            // Thử tạo plan mới
            const planResponse = await api.post('/maintenance/plans/', {
              schedule: editingBatch.schedule_id,
              start_date: startDate,
              end_date: endDate,
              status: 'active',
            })
            const planData = getResponseData(planResponse)
            planId = planData.id
          } catch (error) {
            // Nếu lỗi là "Plan already exists", tìm plan đã có
            if (error.response?.status === 400 && error.response?.data?.error?.includes('already exists')) {
              // Tìm plan đã có cho schedule này
              const existingPlansResponse = await api.get('/maintenance/plans/', {
                params: { schedule: editingBatch.schedule_id }
              })
              const existingPlans = getResponseData(existingPlansResponse)
              if (existingPlans && existingPlans.length > 0) {
                planId = existingPlans[0].id
    } else {
                message.error('Không thể tìm thấy kế hoạch đã có')
                return
              }
            } else {
              throw error
            }
          }
        }
        
        // Tạo plan item mới
        // Khi lập kế hoạch thực hiện, trạng thái tự động chuyển thành "Đã làm"
        await api.post('/maintenance/plan-items/', {
          plan: planId,
          so_thu_tu_dot: editingBatch.so_thu_tu_dot,
          chu_ky_thang: editingBatch.chu_ky_thang,
          ngay_du_kien: ngay_bat_dau,
          trang_thai: 'done',
        })
        message.success('Lập kế hoạch thực hiện thành công. Trạng thái đã chuyển thành "Đã làm".')
      }
      
      setEditBatchModalVisible(false)
      setEditingBatch(null)
      batchForm.resetFields()
      await fetchBatches({ force: true })
    } catch (error) {
      console.error('Error saving batch:', error)
      const errMsg = error.response?.data?.ngay_du_kien?.[0] || error.response?.data?.error || error.response?.data?.detail || error.message || 'Không thể lưu kế hoạch'
      message.error(errMsg)
    } finally {
      setBatchSaveLoading(false)
    }
  }

  // Handle status change
  const handleStatusChange = async (record, newStatus) => {
    try {
      // Nếu chưa có plan item, tự động tạo plan item mới
      if (!record.id) {
        // Tạo plan nếu chưa có
        let planId = record.plan_id
        if (!planId) {
          const startDate = record.start_date_hd 
            ? (typeof record.start_date_hd === 'string' 
                ? record.start_date_hd 
                : dayjs(record.start_date_hd).format('YYYY-MM-DD'))
            : null
          const endDate = record.end_date_hd 
            ? (typeof record.end_date_hd === 'string' 
                ? record.end_date_hd 
                : dayjs(record.end_date_hd).format('YYYY-MM-DD'))
            : null
          
          if (!startDate || !endDate) {
            message.error('Thông tin ngày hợp đồng không hợp lệ')
            return
          }
          
          try {
            const planResponse = await api.post('/maintenance/plans/', {
              schedule: record.schedule_id,
              start_date: startDate,
              end_date: endDate,
              status: 'active',
            })
            const planData = getResponseData(planResponse)
            planId = planData.id
          } catch (error) {
            if (error.response?.status === 400 && error.response?.data?.error?.includes('already exists')) {
              const existingPlansResponse = await api.get('/maintenance/plans/', {
                params: { schedule: record.schedule_id }
              })
              const existingPlans = getResponseData(existingPlansResponse)
              if (existingPlans && existingPlans.length > 0) {
                planId = existingPlans[0].id
              } else {
                message.error('Không thể tìm thấy kế hoạch đã có')
                return
              }
            } else {
              throw error
            }
          }
        }
        
        // Tạo plan item mới với trạng thái mới
        // Kiểm tra các trường bắt buộc
        if (!record.so_thu_tu_dot) {
          message.error('Thiếu thông tin số thứ tự đợt')
          return
        }
        
        if (!record.chu_ky_thang) {
          message.error('Thiếu thông tin chu kỳ tháng')
          return
        }
        
        const ngayDuKien = record.ngay_du_kien || record.ngay_bat_dau || record.ngay_bat_dau_dot_cu
        if (!ngayDuKien) {
          message.error('Thiếu thông tin ngày dự kiến')
          return
        }
        
        // Format ngày đúng định dạng YYYY-MM-DD
        const ngayDuKienFormatted = typeof ngayDuKien === 'string' 
          ? ngayDuKien 
          : dayjs(ngayDuKien).format('YYYY-MM-DD')
        
        const itemData = {
          plan: planId,
          so_thu_tu_dot: record.so_thu_tu_dot,
          chu_ky_thang: record.chu_ky_thang,
          ngay_du_kien: ngayDuKienFormatted,
          trang_thai: newStatus,
        }
        
        // Nếu chuyển sang "done", tự động set ngày thực hiện
        if (newStatus === 'done') {
          itemData.ngay_thuc_hien = ngayDuKienFormatted
        }
        
        try {
          await api.post('/maintenance/plan-items/', itemData)
          message.success('Đã tạo kế hoạch và cập nhật trạng thái thành công')
        } catch (createError) {
          // Nếu lỗi là "Đợt đã tồn tại", thử cập nhật thay vì tạo mới
          if (createError.response?.status === 400 && 
              (createError.response?.data?.error?.includes('đã tồn tại') || 
               createError.response?.data?.error?.includes('already exists'))) {
            // Tìm plan item đã có và cập nhật
            try {
              const planItemsResponse = await api.get('/maintenance/plan-items/', {
                params: { plan: planId, so_thu_tu_dot: record.so_thu_tu_dot }
              })
              const planItems = getResponseData(planItemsResponse)
              if (planItems && planItems.length > 0) {
                const existingItem = planItems[0]
                const updateData = {
                  trang_thai: newStatus,
                }
                if (newStatus === 'done' && !existingItem.ngay_thuc_hien) {
                  updateData.ngay_thuc_hien = ngayDuKienFormatted
                }
                await api.patch(`/maintenance/plan-items/${existingItem.id}/`, updateData)
                message.success('Đã cập nhật trạng thái thành công')
              } else {
                throw createError
              }
            } catch (updateError) {
              throw createError
            }
          } else {
            throw createError
          }
        }
      } else {
        // Cập nhật trạng thái cho plan item đã có
        const updateData = {
          trang_thai: newStatus,
        }
        
        // Nếu chuyển sang "done" và chưa có ngày thực hiện, tự động set ngày thực hiện = ngày dự kiến
        if (newStatus === 'done' && !record.ngay_thuc_hien) {
          updateData.ngay_thuc_hien = record.ngay_du_kien || record.ngay_bat_dau
        }
        
        await api.patch(`/maintenance/plan-items/${record.id}/`, updateData)
        
        const statusText = {
          planned: 'Chưa làm',
          in_progress: 'Đang làm',
          done: 'Đã xong',
        }[newStatus] || newStatus
        
        message.success(`Đã cập nhật trạng thái thành "${statusText}"`)
      }
      
      fetchBatches({ force: true })
    } catch (error) {
      console.error('Error changing status:', error)
      const errorMessage = error.response?.data?.error || 
                          error.response?.data?.detail || 
                          error.message || 
                          'Không thể thay đổi trạng thái'
      message.error(typeof errorMessage === 'string' ? errorMessage : JSON.stringify(errorMessage))
    }
  }

  // Helper functions using utils
  const getCategoriesList = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    return getCategories(buildingsTree)
  }
  const getZonesList = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    // Nếu có chọn danh mục, chỉ hiển thị các zones trong danh mục đó
    if (filters.category) {
      return getZonesByCategory(buildingsTree, filters.category)
    }
    return getZones(buildingsTree)
  }

  // Helper function để lấy zones list cho batch filters
  const getZonesListForBatch = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    if (batchFilters.category) {
      return getZonesByCategory(buildingsTree, batchFilters.category)
    }
    return getZones(buildingsTree)
  }

  // Helper function để lấy zones list cho due filters
  const getZonesListForDue = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    if (dueFilters.category) {
      return getZonesByCategory(buildingsTree, dueFilters.category)
    }
    return getZones(buildingsTree)
  }

  // Helper function để lấy zones list cho overdue filters
  const getZonesListForOverdue = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    if (overdueFilters.category) {
      return getZonesByCategory(buildingsTree, overdueFilters.category)
    }
    return getZones(buildingsTree)
  }

  const handleCreate = () => {
    setEditingSchedule(null)
    setRenewalSourceSchedule(null)
    setSelectedCategoryInModal(null)
    setSelectedZoneInModal(null)
    setSelectedBuildingInModal(null)
    setBuildingSystemTypes([])
    form.resetFields()
    setModalVisible(true)
  }

  const openScheduleModalFromRecord = async (record, { isRenewal = false } = {}) => {
    const buildingId = record.building || record.building_id
    const categoryObj = buildingId ? findCategoryForBuilding(buildingsTree, buildingId) : null
    let finalCategoryId = categoryObj ? (categoryObj.id ?? categoryObj) : null
    if (!finalCategoryId && record.category_name) {
      const categories = getCategories(buildingsTree)
      const foundCategory = categories.find(
        (c) => (c.name || '').trim() === (record.category_name || '').trim()
      )
      if (foundCategory) finalCategoryId = foundCategory.id
    }
    let zoneId = buildingId ? findZoneForBuilding(buildingsTree, buildingId) : null
    if (!zoneId && record.zone_name && finalCategoryId) {
      const zones = getZonesByCategory(buildingsTree, finalCategoryId)
      const foundZone = zones.find((z) => (z.name || '').trim() === (record.zone_name || '').trim())
      if (foundZone) zoneId = foundZone.id
    }
    setSelectedCategoryInModal(finalCategoryId)
    setSelectedZoneInModal(zoneId)
    setSelectedBuildingInModal(buildingId)
    if (buildingId) {
      try {
        const response = await api.get(`/buildings/${buildingId}/`)
        const systemTypes = response.data?.system_types || []
        setBuildingSystemTypes(
          systemTypes.map((st) => ({
            id: st.id,
            name: st.name || st.code || 'Unknown',
            code: st.code || '',
          }))
        )
      } catch {
        setBuildingSystemTypes([])
      }
    } else {
      setBuildingSystemTypes([])
    }
    setEditingSchedule(isRenewal ? null : record)
    setRenewalSourceSchedule(isRenewal ? record : null)
    setModalVisible(true)
  }

  const handleRenewContract = (record) => {
    openScheduleModalFromRecord(record, { isRenewal: true })
  }

  const handleEdit = async (record) => {
    if (isMaintenanceContractExpired(record)) {
      Modal.confirm({
        title: 'Sửa hợp đồng đã hết hạn?',
        icon: <ExclamationCircleOutlined />,
        content:
          'Hợp đồng này đã hết hạn. Nên dùng "Gia hạn HĐ" để tạo hợp đồng mới và giữ lịch sử. Bạn vẫn muốn sửa bản ghi cũ?',
        okText: 'Vẫn sửa',
        cancelText: 'Gia hạn HĐ',
        onCancel: () => handleRenewContract(record),
        onOk: () => openScheduleModalFromRecord(record, { isRenewal: false }),
      })
      return
    }
    await openScheduleModalFromRecord(record, { isRenewal: false })
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/maintenance/schedules/${id}/`)
      message.success('Xóa thành công')
      setSelectedRowKeys(prev => prev.filter(key => key !== id))
      // Reset pagination về trang 1 sau khi xóa
      setBuildingsPagination(prev => ({ ...prev, current: 1 }))
      await refetchSchedules()
    } catch (error) {
      message.error('Lỗi khi xóa bảo trì')
    }
  }

  const handleDeleteSelected = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng chọn ít nhất một công trình bảo trì để xóa')
      return
    }

    try {
      setLoading(true)
      const deletePromises = selectedRowKeys.map(id => 
        api.delete(`/maintenance/schedules/${id}/`)
      )
      await Promise.all(deletePromises)
      message.success(`Đã xóa thành công ${selectedRowKeys.length} công trình bảo trì`)
      setSelectedRowKeys([])
      // Reset pagination về trang 1 sau khi xóa
      setBuildingsPagination(prev => ({ ...prev, current: 1 }))
      await refetchSchedules()
    } catch (error) {
      message.error('Lỗi khi xóa công trình bảo trì')
      console.error(error)
    } finally {
      setLoading(false)
    }
  }

  const closeScheduleDrawer = () => {
    setModalVisible(false)
    setEditingSchedule(null)
    setRenewalSourceSchedule(null)
    setSelectedCategoryInModal(null)
    setSelectedZoneInModal(null)
    setSelectedBuildingInModal(null)
    setBuildingSystemTypes([])
    form.resetFields()
  }

  const handleSubmit = async (values, { keepOpen = false } = {}) => {
    const isRenewalSubmit = !!renewalSourceSchedule
    try {
      const lastMaintenanceStr = values.last_maintenance_date ? dayjs(values.last_maintenance_date).format('YYYY-MM-DD') : null
      const nextMaintenanceStr = values.next_maintenance_date ? dayjs(values.next_maintenance_date).format('YYYY-MM-DD') : null

      // Khi thêm mới: cho phép chọn nhiều hệ thống — mỗi hệ thống tạo 1 schedule
      const isSingleSystemMode = !!(editingSchedule || renewalSourceSchedule)
      const systemTypeIds = isSingleSystemMode
        ? [values.system_type]
        : (Array.isArray(values.system_type) ? values.system_type : (values.system_type != null ? [values.system_type] : []))

      if (!editingSchedule) {
        if (systemTypeIds.length === 0) {
          message.error('Vui lòng chọn ít nhất một hệ thống')
          return
        }
        const buildingId = values.building
        const cycleMonths = values.cycle_months
        const duplicates = systemTypeIds.filter((systemTypeId) =>
          (rawSchedules || []).some((s) => {
            // HĐ đã hết hạn (ngày hiện tại > ngày hết hạn HĐ) — không chặn tạo mới (gia hạn)
            if (isMaintenanceContractExpired(s)) return false
            const sBuildingId = s.building_id ?? s.building
            const sSystemTypeId = s.system_type_id ?? s.system_type
            const sLast = s.last_maintenance_date ? dayjs(s.last_maintenance_date).format('YYYY-MM-DD') : null
            const sNext = s.next_maintenance_date ? dayjs(s.next_maintenance_date).format('YYYY-MM-DD') : null
            return (
              Number(sBuildingId) === Number(buildingId) &&
              Number(sSystemTypeId) === Number(systemTypeId) &&
              Number(s.cycle_months) === Number(cycleMonths) &&
              sLast === lastMaintenanceStr &&
              sNext === nextMaintenanceStr
            )
          })
        )
        if (duplicates.length > 0) {
          message.error('Đã tồn tại công trình bảo trì với cùng Công trình, Chu kỳ, Hệ thống, Ngày bắt đầu HĐ và Ngày hết hạn HĐ. Vui lòng bỏ chọn hệ thống trùng hoặc không tạo trùng.')
          return
        }
      }

      if (editingSchedule) {
        const payload = {
          building: values.building,
          system_type: values.system_type,
          cycle_months: values.cycle_months,
          last_maintenance_date: lastMaintenanceStr,
          next_maintenance_date: nextMaintenanceStr,
          warning_days: 15,
          status: 'active',
        }
        await api.put(`/maintenance/schedules/${editingSchedule.id}/`, payload)
        if (values.building) {
          await api.patch(`/buildings/${values.building}/`, {
            status: values.status === 'active' ? 'active' : 'inactive',
          })
        }
        message.success('Cập nhật thành công')
      } else {
        let created = 0
        for (const systemTypeId of systemTypeIds) {
          const payload = {
            building: values.building,
            system_type: systemTypeId,
            cycle_months: values.cycle_months,
            last_maintenance_date: lastMaintenanceStr,
            next_maintenance_date: nextMaintenanceStr,
            warning_days: 15,
            status: 'active',
          }
          await api.post('/maintenance/schedules/', payload)
          created += 1
        }
        if (values.building) {
          await api.patch(`/buildings/${values.building}/`, {
            status: values.status === 'active' ? 'active' : 'inactive',
          })
        }
        message.success(
          isRenewalSubmit
            ? (created === 1 ? 'Gia hạn hợp đồng thành công' : `Đã gia hạn ${created} hợp đồng bảo trì`)
            : (created === 1 ? 'Tạo mới thành công' : `Đã tạo ${created} công trình bảo trì`)
        )
      }

      setBuildingsPagination(prev => ({ ...prev, current: 1 }))
      await refetchSchedules()
      await refetchAllBuildings()

      if (keepOpen && !editingSchedule && !isRenewalSubmit) {
        const keepValues = {
          category: values.category,
          zone: values.zone,
          building: values.building,
          cycle_months: values.cycle_months,
          status: values.status || 'active',
        }
        form.resetFields()
        form.setFieldsValue(keepValues)
        return
      }

      closeScheduleDrawer()
    } catch (error) {
      console.error('Error saving schedule:', error)
      message.error(error.response?.data?.detail || 'Có lỗi xảy ra')
    }
  }

  const handleFilterChange = (key, value) => {
    setFilters(prev => {
      const normalized = value === 'all' || value === undefined ? (key === 'building' ? [] : null) : value
      const newFilters = { ...prev, [key]: normalized }
      if (key === 'category') {
        newFilters.zone = null
        newFilters.building = []
      } else if (key === 'zone') {
        newFilters.building = []
      }
      return newFilters
    })
    setBuildingsPagination(prev => ({ ...prev, current: 1 }))
  }

  const handleResetFilters = () => {
    setFilters({
      category: null,
      zone: null,
      building: [],
      system_type: [],
      cycle_months: null,
      status: null,
      search: '',
    })
    setBuildingsPagination({ current: 1, pageSize: 20 })
  }

  /** Tạo MaintenanceSchedule từ hệ đã gán trên công trình nhưng chưa có lịch (vd. PCCC thiếu). */
  const handleSyncMissingSchedules = async () => {
    try {
      setSyncSchedulesLoading(true)
      const body = {}
      if (filters.category) body.category_id = filters.category
      const stFilter = Array.isArray(filters.system_type) ? filters.system_type.filter(Boolean) : []
      if (stFilter.length === 1) {
        body.system_type_id = stFilter[0]
      }
      const res = await api.post('/maintenance/schedules/sync-from-building-systems/', body)
      const data = res.data || {}
      const created = Number(data.created) || 0
      const missing = Number(data.missing) || 0
      if (created > 0) {
        message.success(`Đã bổ sung ${created} dòng lịch bảo trì còn thiếu (phát hiện ${missing})`)
        await refetchSchedules({ force: true })
        setBuildingsPagination((p) => ({ ...p, current: 1 }))
      } else if (missing === 0) {
        message.info('Mọi hệ đã gán trên công trình đều có lịch bảo trì trong phạm vi lọc')
      } else {
        message.warning(`Có ${missing} hệ thiếu lịch nhưng chưa tạo được bản ghi mới`)
      }
    } catch (error) {
      console.error('[Maintenance] sync missing schedules:', error)
      message.error(error.response?.data?.detail || 'Không thể đồng bộ lịch bảo trì thiếu')
    } finally {
      setSyncSchedulesLoading(false)
    }
  }

  const handleDueFilterChange = (key, value) => {
    setDueFilters(prev => {
      const newFilters = { ...prev, [key]: value === 'all' ? undefined : value }
      if (key === 'category') {
        // Khi đổi category, reset zone và building
        newFilters.zone = null
        newFilters.building = null
      } else if (key === 'zone') {
        // Khi đổi zone, reset building
        newFilters.building = null
      }
      return newFilters
    })
  }

  const handleOverdueFilterChange = (key, value) => {
    setOverdueFilters(prev => {
      const newFilters = { ...prev, [key]: value === 'all' ? undefined : value }
      if (key === 'category') {
        // Khi đổi category, reset zone và building
        newFilters.zone = null
        newFilters.building = null
      } else if (key === 'zone') {
        // Khi đổi zone, reset building
        newFilters.building = null
      }
      return newFilters
    })
  }

  const handleResetDueFilters = () => {
    setDueFilters({
      category: null,
      zone: null,
      building: null,
      system_type: null,
      search: '',
    })
  }

  const handleResetOverdueFilters = () => {
    setOverdueFilters({
      category: null,
      zone: null,
      building: null,
      system_type: null,
      search: '',
    })
  }

  const handleViewDetail = (item) => {
    // Navigate to maintenance plan detail page
    // You may need to adjust the route based on your routing structure
    navigate(`/maintenance/plans?schedule_id=${item.schedule_id}&dot=${item.so_thu_tu_dot}`)
  }

  const handleViewSystemDetails = (record) => {
    const buildingId = record?.building ?? record?.building_id
    const systemTypeId = record?.system_type ?? record?.system_type_id
    const scheduleId = record?.id
    if (!buildingId || !systemTypeId) return
    const query = scheduleId ? `?schedule_id=${scheduleId}` : ''
    navigate(`/buildings/${buildingId}/systems/${systemTypeId}${query}`)
  }

  // Cycle management handlers
  const handleCreateCycle = () => {
    setEditingCycle(null)
    cycleForm.resetFields()
    setCycleModalVisible(true)
  }

  const handleEditCycle = (cycle) => {
    setEditingCycle(cycle)
    cycleForm.setFieldsValue({
      ten_chu_ky: cycle.ten_chu_ky,
      so_thang_moi_dot: cycle.so_thang_moi_dot,
      mo_ta_chi_tiet: cycle.mo_ta_chi_tiet || '',
      trang_thai: cycle.trang_thai || 'active',
    })
    setCycleModalVisible(true)
  }

  const handleDeleteCycle = async (id) => {
    try {
      await api.delete(`/maintenance/cycles/${id}/`)
      message.success('Xóa chu kỳ thành công')
      refetchCycles()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Lỗi khi xóa chu kỳ')
    }
  }

  const closeCycleDrawer = () => {
    setCycleModalVisible(false)
    setEditingCycle(null)
    cycleForm.resetFields()
  }

  const handleSubmitCycle = async (values, { keepOpen = false } = {}) => {
    try {
      const months = parseInt(values.so_thang_moi_dot)
      const payload = {
        ten_chu_ky: values.ten_chu_ky,
        so_thang_moi_dot: months,
        so_dot_trong_nam: Math.floor(12 / months),
        mo_ta_chi_tiet: values.mo_ta_chi_tiet || '',
        trang_thai: values.trang_thai || 'active',
      }

      if (editingCycle) {
        await api.put(`/maintenance/cycles/${editingCycle.id}/`, payload)
        message.success('Cập nhật chu kỳ thành công')
      } else {
        await api.post('/maintenance/cycles/', payload)
        message.success('Tạo chu kỳ mới thành công')
      }

      refetchCycles({ force: true })

      if (keepOpen && !editingCycle) {
        cycleForm.resetFields()
        cycleForm.setFieldsValue({ trang_thai: 'active' })
        return
      }

      closeCycleDrawer()
    } catch (error) {
      console.error('Error saving cycle:', error)
      message.error(error.response?.data?.detail || error.response?.data?.error || 'Có lỗi xảy ra')
    }
  }

  // Export functions
  const handleExportExcel = () => {
    if (schedules.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'

      const sorted = [...schedules].sort((a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      })

      const headers = [
        'STT',
        'Tên công trình',
        'Hệ thống',
        'Chu kỳ',
        'Ngày bắt đầu HĐ',
        'Ngày hết hạn HĐ',
        'Trạng thái',
      ]

      const rows = sorted.map((item, index) => [
        index + 1,
        item.building_name || '',
        item.system_type_name || '',
        `${item.cycle_months} tháng`,
        item.last_maintenance_date ? dayjs(item.last_maintenance_date).format('DD/MM/YYYY') : 'Chưa có',
        item.next_maintenance_date ? dayjs(item.next_maintenance_date).format('DD/MM/YYYY') : '-',
        getMaintenanceScheduleStatus(item, activeContractKeys).label,
      ])

      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO TRÌ"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `${EXPORT_FILENAMES.BUILDINGS}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPDF = async () => {
    if (schedules.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const sorted = [...schedules].sort((a, b) => {
      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })

    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO DANH SÁCH CÔNG TRÌNH BẢO TRÌ',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Bảo trì</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 12px; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; white-space: nowrap; }
          th { background-color: #667eea; color: white; }
          td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Tên công trình</th>
              <th>Hệ thống</th>
              <th>Chu kỳ</th>
              <th>Ngày bắt đầu HĐ</th>
              <th>Ngày hết hạn HĐ</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${sorted.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>${item.cycle_months || '-'} tháng</td>
                <td>${item.last_maintenance_date ? dayjs(item.last_maintenance_date).format('DD/MM/YYYY') : 'Chưa có'}</td>
                <td>${item.next_maintenance_date ? dayjs(item.next_maintenance_date).format('DD/MM/YYYY') : '-'}</td>
                <td>${getMaintenanceScheduleStatus(item, activeContractKeys).label}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="footer">
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const formatDueExportDate = (dateStr) => {
    if (!dateStr) return '-'
    const d = dayjs(dateStr)
    return d.isValid() ? d.format('DD/MM/YYYY') : '-'
  }

  const getDueDateForExport = (record) => {
    let dateStr = '-'
    if (record?.ngay_toi_han) {
      dateStr = formatDueExportDate(record.ngay_toi_han)
    } else if (record?.ngay_bat_dau_dot_cu) {
      const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
      dateStr = dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month').format('DD/MM/YYYY')
    }
    if (dateStr === '-') return '-'
    if (record?.daysUntil !== undefined && record?.daysUntil !== null) {
      return `${dateStr} - ${formatDueDaysLabel(record.daysUntil)}`
    }
    return dateStr
  }

  const getDueDateSortValue = (record) => {
    if (record?.ngay_toi_han && dayjs(record.ngay_toi_han).isValid()) {
      return dayjs(record.ngay_toi_han)
    }
    if (record?.ngay_bat_dau_dot_cu && dayjs(record.ngay_bat_dau_dot_cu).isValid()) {
      const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
      return dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month')
    }
    return null
  }

  const mapDueItemToExportRow = (item, index) => [
    index + 1,
    item.category_name || '-',
    item.zone_name || '-',
    item.building_name || '-',
    formatDueExportDate(item.ngay_bat_dau_dot_cu),
    getDueDateForExport(item),
    item.system_type_name || '-',
  ]

  const getSortedDueReportItems = () => {
    const list = Array.isArray(dueItemsFiltered) ? [...dueItemsFiltered] : []
    list.sort((a, b) => {
      const dA = getDueDateSortValue(a)
      const dB = getDueDateSortValue(b)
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

  const getSortedOverdueReportItems = () => {
    return sortOverdueItemsByExpectedDate(overdueItemsFiltered)
  }

  // Export functions for due/overdue items
  const handleExportDueExcel = () => {
    if (dueItemsFiltered.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)

      const reportItems = getSortedDueReportItems()
      const rows = reportItems.map(mapDueItemToExportRow)

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO DANH SÁCH BẢO TRÌ TỚI HẠN"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        DUE_EXPORT_HEADERS.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `${EXPORT_FILENAMES.DUE}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportOverdueExcel = () => {
    // Xuất theo đúng bộ lọc hiện tại (card thống kê + bộ lọc nâng cao)
    const exportItems = getSortedOverdueReportItems()
    if (exportItems.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      
      const headers = [
        'Tên công trình',
        'Hệ thống',
        'Đợt',
        'Chu kỳ',
        'Ngày dự kiến',
        'Quá hạn (ngày)',
        'Trạng thái',
      ]

      const rows = exportItems.map(item => [
        item.building_name || '',
        item.system_type_name || '',
        `Đợt ${item.so_thu_tu_dot}`,
        `${item.chu_ky_thang || item.cycle_months} tháng`,
        item.ngay_du_kien ? dayjs(item.ngay_du_kien).format('DD/MM/YYYY') : '-',
        item.daysOverdue || 0,
        'Quá hạn',
      ])

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      // Tính số công trình unique theo logic mới
      const uniqueBuildingsSet = new Set()
      exportItems.forEach(item => {
        const name = String(item?.building_name || '').trim()
        if (name) uniqueBuildingsSet.add(name)
      })
      const uniqueBuildingsCount = uniqueBuildingsSet.size
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO DANH SÁCH BẢO TRÌ QUÁ HẠN"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        `"Tổng số công trình: ${uniqueBuildingsCount}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `${EXPORT_FILENAMES.OVERDUE}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handlePrintDue = async () => {
    if (dueItemsFiltered.length === 0) {
      message.warning('Không có dữ liệu để in')
      return
    }

    const reportItems = getSortedDueReportItems()
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO DANH SÁCH BẢO TRÌ TỚI HẠN',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Bảo trì Tới hạn</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          .header h1 { color: #faad14; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 12px; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
          th { background-color: #faad14; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <table>
          <thead>
            <tr>
              ${DUE_EXPORT_HEADERS.map((h) => `<th>${h}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${reportItems.map((item, index) => {
              const row = mapDueItemToExportRow(item, index)
              return `
              <tr>
                ${row.map((cell) => `<td>${cell}</td>`).join('')}
              </tr>
            `
            }).join('')}
          </tbody>
        </table>
        <div class="footer">
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in...')
  }

  const handleExportDuePDF = async () => {
    if (dueItemsFiltered.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const reportItems = getSortedDueReportItems()
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO DANH SÁCH BẢO TRÌ TỚI HẠN',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Bảo trì Tới hạn</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          .header h1 { color: #faad14; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 12px; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
          th { background-color: #faad14; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <table>
          <thead>
            <tr>
              ${DUE_EXPORT_HEADERS.map((h) => `<th>${h}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${reportItems.map((item, index) => {
              const row = mapDueItemToExportRow(item, index)
              return `
              <tr>
                ${row.map((cell) => `<td>${cell}</td>`).join('')}
              </tr>
            `
            }).join('')}
          </tbody>
        </table>
        <div class="footer">
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in PDF...')
  }

  const handleExportOverduePDF = async () => {
    // Xuất theo đúng bộ lọc hiện tại (card thống kê + bộ lọc nâng cao)
    const exportItems = getSortedOverdueReportItems()
    if (exportItems.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()
    const overdueFilterLabel =
      overdueStatsFilter === 'under7'
        ? 'Quá hạn < 7 ngày'
        : overdueStatsFilter === 'between7and30'
        ? 'Quá hạn 7–30 ngày'
        : overdueStatsFilter === 'over30'
        ? 'Quá hạn > 30 ngày'
        : 'Tổng quá hạn'

    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO DANH SÁCH BẢO TRÌ QUÁ HẠN',
      subtitle: `Bộ lọc: ${overdueFilterLabel} • Tổng: ${exportItems.length}`,
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Bảo trì Quá hạn</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          .header h1 { color: #ff4d4f; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 12px; }
          th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
          th { background-color: #ff4d4f; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <div class="filter-info" style="margin-bottom: 20px; padding: 15px; background: #f5f5f5; border-radius: 8px;">
          <p style="margin: 5px 0;"><strong>Tổng số công trình:</strong> ${(() => {
            const uniqueSet = new Set()
            exportItems.forEach(item => {
              const name = String(item?.building_name || '').trim()
              if (name) uniqueSet.add(name)
            })
            return uniqueSet.size
          })()}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Tên công trình</th>
              <th>Hệ thống</th>
              <th>Đợt</th>
              <th>Ngày dự kiến</th>
              <th>Quá hạn (ngày)</th>
            </tr>
          </thead>
          <tbody>
            ${exportItems.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>Đợt ${item.so_thu_tu_dot}</td>
                <td>${item.ngay_du_kien ? dayjs(item.ngay_du_kien).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.daysOverdue || 0}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="footer">
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in PDF...')
  }

  // Helper: sắp xếp dữ liệu ĐỢT BẢO TRÌ dùng chung cho In / Xuất Excel / Xuất PDF
  const getSortedPlanBatchesForExport = () => {
    const arr = Array.isArray(currentBatches) ? [...currentBatches] : []
    arr.sort((a, b) => {
      if (isAllDotsBatchView) {
        const dA = a.ngay_bat_dau ? dayjs(a.ngay_bat_dau) : null
        const dB = b.ngay_bat_dau ? dayjs(b.ngay_bat_dau) : null
        const validA = dA && dA.isValid()
        const validB = dB && dB.isValid()
        if (validA && validB) {
          const dateDiff = dA.valueOf() - dB.valueOf()
          if (dateDiff !== 0) return dateDiff
        } else if (validA && !validB) return -1
        else if (!validA && validB) return 1
      } else {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        const cmpName = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
        if (cmpName !== 0) return cmpName

        const dA = a.ngay_bat_dau ? dayjs(a.ngay_bat_dau) : null
        const dB = b.ngay_bat_dau ? dayjs(b.ngay_bat_dau) : null
        const validA = dA && dA.isValid()
        const validB = dB && dB.isValid()
        if (validA && validB) return dA.valueOf() - dB.valueOf()
        if (validA && !validB) return -1
        if (!validA && validB) return 1
        return 0
      }

      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })
    return arr
  }

  // Helper: tính số công trình UNIQUE từ danh sách batches (đếm unique theo Tên công trình)
  const getUniqueBuildingsCount = (batches) => {
    const set = new Set()
    ;(Array.isArray(batches) ? batches : []).forEach((item) => {
      const name = String(item?.building_name || '').trim()
      if (name) set.add(name)
    })
    return set.size
  }

  // Export functions for Plan tab
  const handleExportPlanExcel = () => {
    const sortedBatches = getSortedPlanBatchesForExport()
    if (sortedBatches.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      
      const headers = [
        'STT',
        'Khu vực',
        'Công trình',
        'Hệ thống',
        'Đợt',
        'Ngày bắt đầu',
        'Ngày kết thúc',
        'Trạng thái',
      ]

      const rows = sortedBatches.map((item, index) => [
        index + 1,
        item.zone_name || '',
        item.building_name || '',
        item.system_type_name || '',
        `Đợt ${item.so_thu_tu_dot}`,
        item.ngay_bat_dau ? dayjs(item.ngay_bat_dau).format('DD/MM/YYYY') : '-',
        item.ngay_ket_thuc ? dayjs(item.ngay_ket_thuc).format('DD/MM/YYYY') : '-',
        item.trang_thai === 'done' ? 'Đã xong' : item.trang_thai === 'in_progress' ? 'Đang làm' : 'Chưa làm',
      ])

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"THỐNG KÊ BẢO TRÌ THEO ĐỢT"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        `"Đợt: ${activeBatchTab}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `${EXPORT_FILENAMES.PLAN}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPlanPDF = async () => {
    const sortedBatches = getSortedPlanBatchesForExport()
    if (sortedBatches.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'THỐNG KÊ BẢO TRÌ THEO ĐỢT',
      subtitle: `Đợt: ${activeBatchTab}`,
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Thống kê Bảo trì theo đợt</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          .header h1 { color: #52c41a; }
          .filter-info { margin-bottom: 20px; padding: 15px; background: #f5f5f5; border-radius: 8px; }
          .filter-info p { margin: 5px 0; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 11px; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
          th { background-color: #52c41a; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <div class="filter-info">
          <p><strong>Tổng số công trình:</strong> ${(() => {
            const uniqueSet = new Set()
            sortedBatches.forEach(item => {
              const name = String(item?.building_name || '').trim()
              if (name) uniqueSet.add(name)
            })
            return uniqueSet.size
          })()}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Khu vực</th>
              <th>Công trình</th>
              <th>Hệ thống</th>
              <th>Đợt</th>
              <th>Ngày bắt đầu</th>
              <th>Ngày kết thúc</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${sortedBatches.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.zone_name || '-'}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>Đợt ${item.so_thu_tu_dot}</td>
                <td>${item.ngay_bat_dau ? dayjs(item.ngay_bat_dau).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.ngay_ket_thuc ? dayjs(item.ngay_ket_thuc).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.trang_thai === 'done' ? 'Đã xong' : item.trang_thai === 'in_progress' ? 'Đang làm' : 'Chưa làm'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="footer">
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in PDF...')
  }

  const handlePrintPlan = async () => {
    const sortedBatches = getSortedPlanBatchesForExport()
    if (sortedBatches.length === 0) {
      message.warning('Không có dữ liệu để in')
      return
    }

    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const { loadLogoHTML, getHeaderCSS, generateHeaderHTML } = await loadReportLogo()
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'THỐNG KÊ BẢO TRÌ THEO ĐỢT',
      subtitle: `Đợt: ${activeBatchTab}`,
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Thống kê Bảo trì theo đợt</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          .header h1 { color: #52c41a; }
          .filter-info { margin-bottom: 20px; padding: 15px; background: #f5f5f5; border-radius: 8px; }
          .filter-info p { margin: 5px 0; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 11px; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
          th { background-color: #52c41a; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
          .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <div class="filter-info">
          <p><strong>Tổng số công trình:</strong> ${(() => {
            const uniqueSet = new Set()
            sortedBatches.forEach(item => {
              const name = String(item?.building_name || '').trim()
              if (name) uniqueSet.add(name)
            })
            return uniqueSet.size
          })()}</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>STT</th>
              <th>Khu vực</th>
              <th>Công trình</th>
              <th>Hệ thống</th>
              <th>Đợt</th>
              <th>Ngày bắt đầu</th>
              <th>Ngày kết thúc</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${sortedBatches.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.zone_name || '-'}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>Đợt ${item.so_thu_tu_dot}</td>
                <td>${item.ngay_bat_dau ? dayjs(item.ngay_bat_dau).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.ngay_ket_thuc ? dayjs(item.ngay_ket_thuc).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.trang_thai === 'done' ? 'Đã xong' : item.trang_thai === 'in_progress' ? 'Đang làm' : 'Chưa làm'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="footer">
        </div>
      </body>
      </html>
    `)
    
    printWindow.document.close()
    setTimeout(() => {
      printWindow.print()
    }, 250)
    message.success('Đang mở cửa sổ in...')
  }

  // Calculate phases for a cycle
  const calculatePhases = (cycleMonths, startDate, completedPhases = []) => {
    if (!startDate) return []
    
    const phases = []
    const soDotTrongNam = 12 / cycleMonths
    
    for (let i = 1; i <= soDotTrongNam; i++) {
      let ngayDuKien = null
      
      if (i === 1) {
        // Đợt 1: tính từ ngày bắt đầu hợp đồng
        ngayDuKien = dayjs(startDate)
      } else {
        // Đợt sau: tính từ ngày hoàn thành đợt trước
        const prevPhase = completedPhases[i - 2] // i-2 vì array index 0-based
        if (prevPhase && prevPhase.ngayThucHien) {
          ngayDuKien = dayjs(prevPhase.ngayThucHien).add(cycleMonths, 'month')
        } else if (phases[i - 2] && phases[i - 2].ngayDuKien) {
          // Nếu chưa hoàn thành, tính từ ngày dự kiến
          ngayDuKien = dayjs(phases[i - 2].ngayDuKien).add(cycleMonths, 'month')
        } else {
          // Fallback: tính từ startDate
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

  // Get completed phases from maintenance plans
  const getCompletedPhases = async (scheduleId) => {
    try {
      const response = await api.get('/maintenance/plans/from_assignments/', {
        params: activeOperatingYear
          ? { operating_year: activeOperatingYear, cache_ttl: 30 }
          : { cache_ttl: 30 }
      })
      const plans = getResponseData(response)
      const plan = plans.find(p => p.schedule_id === scheduleId)
      
      if (plan && plan.items) {
        return plan.items
          .filter(item => item.trang_thai === 'done' && item.ngay_thuc_hien)
          .map(item => ({
            soThuTuDot: item.so_thu_tu_dot,
            ngayThucHien: item.ngay_thuc_hien,
          }))
      }
      
      return []
    } catch (error) {
      console.error('Error fetching completed phases:', error)
      return []
    }
  }

  const cyclesByMonths = useMemo(() => {
    const map = new Map()
    ;(Array.isArray(cycles) ? cycles : []).forEach((cycle) => {
      const months = Number(cycle?.so_thang_moi_dot)
      if (Number.isFinite(months)) {
        map.set(months, cycle)
      }
    })
    return map
  }, [cycles])

  // Table columns for buildings list
  const buildingColumns = useMemo(
    () =>
      createBuildingColumns({
        buildingsPagination,
        cyclesByMonths,
        handleRenewContract,
        handleEdit,
        canEdit,
        activeContractKeys,
      }),
    [buildingsPagination.current, buildingsPagination.pageSize, cyclesByMonths, handleRenewContract, handleEdit, canEdit, activeContractKeys]
  )

  const tabExportActions = useMemo(() => ({
    [TAB_KEYS.BUILDINGS]: { print: handlePrint, excel: handleExportExcel, pdf: handleExportPDF },
    [TAB_KEYS.PLAN]: { print: handlePrintPlan, excel: handleExportPlanExcel, pdf: handleExportPlanPDF },
    [TAB_KEYS.DUE]: { print: handlePrintDue, excel: handleExportDueExcel, pdf: handleExportDuePDF },
    [TAB_KEYS.OVERDUE]: { print: handleExportOverduePDF, excel: handleExportOverdueExcel, pdf: handleExportOverduePDF },
  }[activeTab]), [activeTab, handlePrint, handleExportExcel, handleExportPDF, handlePrintPlan, handleExportPlanExcel, handleExportPlanPDF, handlePrintDue, handleExportDueExcel, handleExportDuePDF, handleExportOverduePDF, handleExportOverdueExcel])

  const planBatchStatusFilterLabel = useMemo(() => ({
    planned: 'Chưa làm',
    in_progress: 'Đang làm',
    done: 'Đã xong',
  }[batchFilters.trang_thai] || batchFilters.trang_thai), [batchFilters.trang_thai])

  const planBatchTableColumns = useMemo(
    () =>
      createPlanBatchColumns({
        isAllDotsBatchView,
        buildingsTree,
        planPagination,
      }),
    [isAllDotsBatchView, buildingsTree, planPagination.current, planPagination.pageSize]
  )

  const renderPlanBatchesTable = useCallback((emptyDescription) => {
    if (currentBatches.length === 0) {
      return <Empty description={emptyDescription} image={Empty.PRESENTED_IMAGE_SIMPLE} />
    }
    return (
      <>
        <Table
          columns={planBatchTableColumns}
          dataSource={paginatedCurrentBatches}
          rowKey={(record) => `${record.schedule_id}-${record.so_thu_tu_dot}-${record.system_type_id || ''}`}
          loading={loading}
          sticky={{ offsetHeader: 64 }}
          pagination={false}
          scroll={{ x: 1200 }}
        />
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
            {(planPagination.current - 1) * planPagination.pageSize + 1}-
            {Math.min(planPagination.current * planPagination.pageSize, currentBatches.length)} của {currentBatches.length}{' '}
            {isAllDotsBatchView ? 'mục' : 'công trình'}
          </span>
          <Space>
            <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
            <Select
              value={planPagination.pageSize}
              onChange={(size) => setPlanPagination({ current: 1, pageSize: Number(size) })}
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
              disabled={planPagination.current <= 1}
              onClick={() => setPlanPagination((p) => ({ ...p, current: p.current - 1 }))}
            >
              Trước
            </Button>
            <span style={{ fontSize: 14 }}>
              Trang {planPagination.current} / {Math.max(1, Math.ceil(currentBatches.length / planPagination.pageSize))}
            </span>
            <Button
              size="small"
              disabled={planPagination.current >= Math.ceil(currentBatches.length / planPagination.pageSize)}
              onClick={() => setPlanPagination((p) => ({ ...p, current: p.current + 1 }))}
            >
              Sau
            </Button>
          </Space>
        </div>
      </>
    )
  }, [currentBatches, loading, paginatedCurrentBatches, planBatchTableColumns, planPagination.current, planPagination.pageSize, isAllDotsBatchView, setPlanPagination])

  const tabBarExtraContent = useMemo(() =>
    activeTab === TAB_KEYS.BUILDINGS || tabExportActions
      ? {
          left:
            activeTab === TAB_KEYS.BUILDINGS && canCreate ? (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleCreate}
                className="maintenance-tab-add-btn equipment-tab-btn equipment-tab-btn-add btn-ripple"
              >
                Thêm Công Trình
              </Button>
            ) : undefined,
          right: tabExportActions ? (
            <Space size="small">
              <Button
                icon={<PrinterOutlined />}
                onClick={tabExportActions.print}
                loading={exportLoading}
                className="page-pill-btn page-pill-btn-export btn-ripple"
              >
                In
              </Button>
              <Button
                icon={<FileExcelOutlined />}
                onClick={tabExportActions.excel}
                loading={exportLoading}
                className="page-pill-btn page-pill-btn-export btn-ripple"
              >
                Xuất Excel
              </Button>
              <Button
                icon={<FilePdfOutlined />}
                onClick={tabExportActions.pdf}
                loading={exportLoading}
                className="page-pill-btn page-pill-btn-export btn-ripple"
              >
                Xuất PDF
              </Button>
            </Space>
          ) : undefined,
        }
      : undefined,
    [activeTab, tabExportActions, handleCreate, canCreate]
  )

  const maintenancePageCtx = {
    DUE_EXPORT_HEADERS,
    activeBatchTab,
    activeOperatingYear,
    activeTab,
    allBuildings,
    batchDots,
    batchFilters,
    batchForm,
    batchSaveLoading,
    batches,
    batchesByDot,
    batchesCacheRef,
    batchesExcludingStopped,
    batchesFetchingRef,
    batchesFilteredByYear,
    buildingColumns,
    buildingSystemTypes,
    buildingsPagination,
    buildingsTree,
    calculatePhases,
    canCreate,
    canDelete,
    canEdit,
    clearAllDotsSearchParam,
    closeCycleDrawer,
    closeScheduleDrawer,
    currentBatches,
    currentTime,
    cycleForm,
    cycleModalVisible,
    cycleStats,
    cycles,
    cyclesByMonths,
    cyclesEnabled,
    dueDaysThreshold,
    dueFilters,
    dueItems,
    dueItemsFiltered,
    dueItemsStatsBase,
    duePagination,
    dueStats,
    dueStatsFilter,
    dueStatsGrouped,
    editBatchModalVisible,
    editingBatch,
    editingCycle,
    editingSchedule,
    enrichedRawSchedules,
    exportLoading,
    fetchBatches,
    filterVisible,
    filteredDueBatches,
    filteredOverdueBatches,
    filteredPlanBatches,
    filteredSchedules,
    filters,
    form,
    formatDueExportDate,
    getBuildingsByZoneId,
    getCategoriesList,
    getCategoryNameByBuildingId,
    getCompletedPhases,
    getDueDateForExport,
    getDueDateSortValue,
    getInitialOperatingYear,
    getSortedDueReportItems,
    getSortedOverdueReportItems,
    getSortedPlanBatchesForExport,
    getUniqueBuildingsCount,
    getZoneNameByBuildingId,
    getZonesList,
    getZonesListForBatch,
    getZonesListForDue,
    getZonesListForOverdue,
    handleCreate,
    handleCreateCycle,
    handleDelete,
    handleDeleteCycle,
    handleDeleteSelected,
    handleDueFilterChange,
    handleEdit,
    handleEditBatch,
    handleEditCycle,
    handleExportDueExcel,
    handleExportDuePDF,
    handleExportExcel,
    handleExportOverdueExcel,
    handleExportOverduePDF,
    handleExportPDF,
    handleExportPlanExcel,
    handleExportPlanPDF,
    handleFilterChange,
    handleOverdueFilterChange,
    handlePrint,
    handlePrintDue,
    handlePrintPlan,
    handleRenewContract,
    handleResetDueFilters,
    handleResetFilters,
    handleResetOverdueFilters,
    handleSaveBatch,
    handleStatusChange,
    handleSubmit,
    handleSubmitCycle,
    handleSyncMissingSchedules,
    handleViewDetail,
    handleViewSystemDetails,
    initialTab,
    isAllDotsBatchView,
    loading,
    mapDueItemToExportRow,
    modalVisible,
    navigate,
    openScheduleModalFromRecord,
    operatingYearSelectOptions,
    operatingYearsByBuilding,
    operatingYearsList,
    overdueFilters,
    overdueItems,
    overdueItemsFiltered,
    overduePagination,
    overdueStats,
    overdueStatsFilter,
    overdueStatsGrouped,
    paginatedCurrentBatches,
    paginatedDueItems,
    paginatedOverdueItemsFiltered,
    paginatedSchedules,
    planBatchScopeLabel,
    planBatchStatusFilterLabel,
    planBatchTableColumns,
    planPagination,
    planStats,
    planStatsForCurrentDot,
    planStatsForCurrentDotFiltered,
    rawSchedules,
    refetchAllBuildings,
    refetchBuildingsTree,
    refetchCycles,
    refetchOperatingYears,
    refetchPlanItems,
    refetchSchedules,
    refetchSystemTypes,
    renderPlanBatchesTable,
    renewalSourceSchedule,
    schedules,
    schedulesEnabled,
    schedulesLoading,
    searchParams,
    selectedBuildingInModal,
    selectedCategoryInModal,
    selectedRowKeys,
    selectedZoneInModal,
    setActiveBatchTab,
    setActiveOperatingYear,
    setActiveTab,
    setBatchFilters,
    setBatchSaveLoading,
    setBatches,
    setBuildingSystemTypes,
    setBuildingsPagination,
    setCurrentTime,
    setCycleModalVisible,
    setDueFilters,
    setDuePagination,
    setDueStatsFilter,
    setEditBatchModalVisible,
    setEditingBatch,
    setEditingCycle,
    setEditingSchedule,
    setExportLoading,
    setFilterVisible,
    setFilters,
    setLoading,
    setModalVisible,
    setOverdueFilters,
    setOverduePagination,
    setOverdueStatsFilter,
    setPlanPagination,
    setRenewalSourceSchedule,
    setSearchParams,
    setSelectedBuildingInModal,
    setSelectedCategoryInModal,
    setSelectedRowKeys,
    setSelectedZoneInModal,
    setSyncSchedulesLoading,
    sortedSchedules,
    syncSchedulesLoading,
    systemTypes,
    tabBarExtraContent,
    tabExportActions,
    tabFromUrl,
    totalBatchesCount,
    uniqueBuildingsCount,
    uniqueBuildingsCountByDot,
  }

  return (
    <MaintenancePageContext.Provider value={maintenancePageCtx}>
    <div className="maintenance-page" style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Tabs */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs
          className="maintenance-tabs maintenance-page-tabs"
          destroyInactiveTabPane
          activeKey={activeTab}
          onChange={(key) => {
            setActiveTab(key)
            // Giữ các query khác (trang_thai, all_dots, …) khi đổi tab (L2)
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev)
              next.set('tab', key)
              return next
            })
          }}
          tabBarExtraContent={tabBarExtraContent}
          items={[
            {
              key: TAB_KEYS.BUILDINGS,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-buildings btn-ripple">
                  <HomeOutlined />
                  <span>Danh sách công trình</span>
                  <Badge count={uniqueBuildingsCount} overflowCount={999999} style={{ backgroundColor: '#1890ff' }} />
                </div>
              ),
              children: <BuildingsTab />,
            },
            {
              key: TAB_KEYS.PLAN,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-plan btn-ripple">
                  <CalendarOutlined />
                  <span>Đợt bảo trì</span>
                  <Badge count={planStatsForCurrentDotFiltered.total} overflowCount={999999} style={{ backgroundColor: '#52c41a' }} />
                </div>
              ),
              children: <PlanBatchesTab />,
            },
            {
              key: TAB_KEYS.DUE,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-due btn-ripple">
                  <WarningOutlined />
                  <span>Bảo tới hạn</span>
                  <Badge count={dueStats.total} overflowCount={999999} style={{ backgroundColor: '#faad14' }} />
                </div>
              ),
              children: <DueTab />,
            },
            {
              key: TAB_KEYS.OVERDUE,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-overdue btn-ripple">
                  <ExclamationCircleOutlined />
                  <span>Bảo trì quá hạn</span>
                  <Badge count={overdueStats.total} overflowCount={999999} style={{ backgroundColor: '#ff4d4f' }} />
                </div>
              ),
              children: <OverdueTab />,
            },
            {
              key: TAB_KEYS.CYCLES,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-cycles btn-ripple">
                  <ClockCircleOutlined />
                  <span>Chu kỳ</span>
                  <Badge count={cycles.length} overflowCount={999999} style={{ backgroundColor: '#722ed1' }} />
                </div>
              ),
              children: <CyclesTab />,
            },
          ]}
        />
      </Card>

      <ScheduleDrawer />

      <EditBatchDrawer />

      <CycleDrawer />
    </div>
    </MaintenancePageContext.Provider>
  )
}

export default MaintenancePage
