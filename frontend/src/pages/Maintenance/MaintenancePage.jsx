import { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import { 
  Tabs, 
  Tag, 
  Card, 
  Row, 
  Col, 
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
  SearchOutlined,
  EnvironmentOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  AppstoreOutlined,
  RedoOutlined,
  FileExclamationOutlined,
} from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { TabLabel } from '../../components/ui'
import api, { getApiErrorMessage, getResponseData, getResponseObject } from '../../utils/api'
import { fetchFromSchedules } from '../../utils/apiCache'
import { setVisibleInterval } from '../../utils/visibilityPoll'
import dayjs from 'dayjs'
import { useModulePermission } from '../../hooks/useModulePermission'
import { 
  DUE_DAYS_THRESHOLD, 
  TAB_KEYS, 
  API_ENDPOINTS,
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
  countUniqueBuildings,
  sortDueItems,
  sortPlanBatches,
  PLAN_BATCH_STATUS_LABELS,
} from './export/maintenanceReportData'
import { openMaintenanceReportPrint } from './export/maintenanceReportHtml'
import { exportMaintenanceExcel } from './export/maintenanceReportExcel'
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
import CyclesTab from './components/CyclesTab'
import RoundStatusTab from './components/RoundStatusTab'
import ScheduleDrawer from './components/ScheduleDrawer'
import EditBatchDrawer from './components/EditBatchDrawer'
import CycleDrawer from './components/CycleDrawer'
import TablePagination from './components/TablePagination'
import { createBuildingColumns } from './components/columns/buildingColumns'
import { createPlanBatchColumns } from './components/columns/planBatchColumns'
import useIsMobile from '../../hooks/useIsMobile'
import './maintenance.css'

const MaintenancePage = () => {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { canCreate, canEdit, canDelete } = useModulePermission('maintenance_plans')
  const isMobile = useIsMobile()
  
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
  const batchesFetchQueuedRef = useRef(null) // Request bị chặn khi đang fetch → chạy lại sau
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


  const [selectedRowKeys, setSelectedRowKeys] = useState([])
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

  // Trang Công trình bảo trì → "Kế hoạch" (?tab=plan&all_dots=1&building=ID): lọc đợt theo công trình
  useEffect(() => {
    const b = Number(searchParams.get('building'))
    if (!Number.isFinite(b) || b <= 0) return
    if (searchParams.get('tab') && searchParams.get('tab') !== TAB_KEYS.PLAN) return
    const st = Number(searchParams.get('system_type'))
    const systems = Number.isFinite(st) && st > 0 ? [st] : []
    setBatchFilters((prev) =>
      prev.building === b && String(prev.system_type) === String(systems)
        ? prev
        : { ...prev, category: null, zone: null, building: b, system_type: systems }
    )
  }, [searchParams])

  // Dashboard KPI -> tab Danh sách công trình bảo trì (?hd_status=expired|expiring|inactive|renewed)
  useEffect(() => {
    const hdStatus = String(searchParams.get('hd_status') || '').toLowerCase()
    if (!['expired', 'expiring', 'inactive', 'active', 'renewed'].includes(hdStatus)) return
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

  // Refresh batches tối đa 5 phút/lần khi tab Plan/Due/Overdue (tab Tới hạn / Quá hạn tải lại theo batches).
  useEffect(() => {
    const clearBatchPoll = setVisibleInterval(() => {
      if (activeTab === TAB_KEYS.PLAN || activeTab === TAB_KEYS.DUE || activeTab === TAB_KEYS.OVERDUE || activeTab === TAB_KEYS.OWED) {
        if (!batchesFetchingRef.current) fetchBatches({ silent: true })
      }
    }, 5 * 60 * 1000)
    return () => clearBatchPoll()
  }, [activeTab])

  // Trạng thái theo khung đợt (tab Tới hạn / Quá hạn) — backend services/maintenance_overview.py,
  // cùng nguồn với Tổng quan. Tải lại mỗi khi danh sách đợt đổi.
  const [roundStates, setRoundStates] = useState(null)
  const [roundStatesLoading, setRoundStatesLoading] = useState(false)
  const roundStatesSeqRef = useRef(0)
  const loadRoundStates = useCallback(async ({ force = false } = {}) => {
    const seq = ++roundStatesSeqRef.current
    setRoundStatesLoading(true)
    try {
      const res = await api.get('/maintenance-overview/states/', {
        params: force ? { cache_ttl: 0 } : undefined,
        timeout: 60000,
      })
      if (seq === roundStatesSeqRef.current) setRoundStates(res.data || null)
    } catch (error) {
      if (seq === roundStatesSeqRef.current) {
        message.error(getApiErrorMessage(error, 'Không tải được danh sách tới hạn / quá hạn'))
      }
    } finally {
      if (seq === roundStatesSeqRef.current) setRoundStatesLoading(false)
    }
  }, [])
  useEffect(() => {
    loadRoundStates()
  }, [batches, loadRoundStates])
  const reloadRoundStates = () => {
    loadRoundStates({ force: true })
  }

  // "Xem các đợt" từ tab Tới hạn / Quá hạn → tab Đợt bảo trì lọc đúng công trình + hệ thống, mọi đợt
  const openRoundInPlan = (row) => {
    setBatchFilters((prev) => ({
      ...prev,
      category: null,
      zone: null,
      building: row.building_id,
      system_type: row.system_type_id ? [row.system_type_id] : [],
      dot: null,
      trang_thai: null,
      month: null,
      search: '',
    }))
    setActiveTab(TAB_KEYS.PLAN)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', TAB_KEYS.PLAN)
      next.set('all_dots', '1')
      ;['month', 'trang_thai', 'status', 'due_bucket', 'overdue_bucket', 'building'].forEach((k) => next.delete(k))
      return next
    })
  }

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










  // Lọc batches theo năm vận hành (đợt bảo trì thuộc năm được chọn)
  // Đợt của HĐ cũ: cùng công trình + hệ thống đã có HĐ hiện tại (HĐ chứa hôm nay, không có thì HĐ bắt đầu
  // muộn nhất) và HĐ này kết thúc trước HĐ hiện tại → ẩn mặc định ở tab Đợt để không lẫn "Đợt 1" của hai HĐ.
  const [showOldContracts, setShowOldContracts] = useState(false)
  const oldContractScheduleIds = useMemo(() => {
    const today = dayjs().startOf('day')
    const byPair = new Map()
    ;(batchesExcludingStopped || []).forEach((b) => {
      const key = `${b.building_id}-${b.system_type_id}`
      const list = byPair.get(key) || new Map()
      if (!list.has(b.schedule_id)) {
        list.set(b.schedule_id, {
          id: b.schedule_id,
          start: b.start_date_hd ? dayjs(b.start_date_hd) : null,
          end: b.end_date_hd ? dayjs(b.end_date_hd) : null,
        })
      }
      byPair.set(key, list)
    })
    const old = new Set()
    byPair.forEach((list) => {
      const contracts = [...list.values()]
      if (contracts.length < 2) return
      const current =
        contracts.find((c) => c.start && !c.start.isAfter(today) && (!c.end || !c.end.isBefore(today))) ||
        contracts.reduce((a, c) => (c.start && (!a.start || c.start.isAfter(a.start)) ? c : a), contracts[0])
      contracts.forEach((c) => {
        if (c.id !== current.id && c.end && current.start && c.end.isBefore(current.start)) old.add(c.id)
      })
    })
    return old
  }, [batchesExcludingStopped])

  const batchesFilteredByYear = useMemo(() => {
    if (!batchesExcludingStopped || batchesExcludingStopped.length === 0) return []
    const base = batchesExcludingStopped
      .filter((b) => showOldContracts || !oldContractScheduleIds.has(b.schedule_id))
      .map((b) => (oldContractScheduleIds.has(b.schedule_id) ? { ...b, is_old_contract: true } : b))
    // "Tất cả năm" / chưa chọn năm → không lọc (L3)
    if (activeOperatingYear == null) return base
    const Y = activeOperatingYear
    const yearStart = dayjs(`${Y}-01-01`)
    const yearEnd = dayjs(`${Y}-12-31`)
    return base.filter(b => {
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
  }, [batchesExcludingStopped, activeOperatingYear, showOldContracts, oldContractScheduleIds])

  // Số đợt HĐ cũ trong năm đang xem (hiện trên công tắc "Gồm đợt HĐ cũ")
  const oldContractBatchCount = useMemo(() => {
    if (!oldContractScheduleIds.size) return 0
    return (batchesExcludingStopped || []).filter((b) => {
      if (!oldContractScheduleIds.has(b.schedule_id)) return false
      if (activeOperatingYear == null) return true
      const s = b.ngay_bat_dau ? dayjs(b.ngay_bat_dau) : null
      const e = b.ngay_ket_thuc ? dayjs(b.ngay_ket_thuc) : s
      return s && e && s.year() <= activeOperatingYear && e.year() >= activeOperatingYear
    }).length
  }, [batchesExcludingStopped, oldContractScheduleIds, activeOperatingYear])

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
    // Nhiều hệ thống cùng một công trình: đang làm thắng đã xong và chưa làm.
    const statusRank = { planned: 0, done: 1, in_progress: 2 }
    const normalizeStatus = (s) => {
      if (s === 'done' || s === 'in_progress' || s === 'planned') return s
      return 'planned'
    }
    const buildUniqueKey = (b) => {
      const buildingName = String(b?.building_name || '').trim().toLowerCase()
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
  // Nhiều hệ thống cùng một công trình: đang làm thắng đã xong và chưa làm.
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

    const statusRank = { planned: 0, done: 1, in_progress: 2 }
    const normalizeStatus = (s) => {
      if (s === 'done' || s === 'in_progress' || s === 'planned') return s
      return 'planned'
    }
    const buildUniqueKey = (b) => {
      const buildingName = String(b?.building_name || '').trim().toLowerCase()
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

  // Chế độ gộp tất cả đợt: từ Dashboard/Tổng quan (?all_dots=1) hoặc khi đang lọc trạng thái/tháng
  const isAllDotsBatchView = useMemo(() => {
    if (batchFilters.dot) return false
    const allDotsParam = searchParams.get('all_dots')
    const enabledByUrl = allDotsParam === '1' || allDotsParam === 'true'
    const hasStatus = !!(batchFilters.trang_thai && batchFilters.trang_thai !== 'all')
    const hasMonth = !!(batchFilters.month && batchFilters.month >= 1 && batchFilters.month <= 12)
    // Lọc tháng/trạng thái luôn xem tất cả đợt (khớp KPI Tổng quan)
    if (hasStatus || hasMonth) return true
    return enabledByUrl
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

  const normalizePlanBatchStatus = (s) => {
    const v = String(s || '').toLowerCase().trim()
    if (v === 'done' || v === 'completed' || v === 'da_xong' || v === 'đã xong') return 'done'
    if (v === 'in_progress' || v === 'doing' || v === 'dang_lam' || v === 'đang làm') return 'in_progress'
    if (v === 'planned' || v === 'pending' || v === 'chua_lam' || v === 'chưa làm') return 'planned'
    return 'planned'
  }

  // Bộ lọc đợt (trừ trạng thái) — dùng chung cho KPI + danh sách
  const filteredPlanBatchesBase = useMemo(() => {
    let filtered = isAllDotsBatchView
      ? (Array.isArray(batchesFilteredByYear) ? [...batchesFilteredByYear] : [])
      : (batchesByDot[activeBatchTab] || [])

    filtered = filtered.map((batch) => ({
      ...batch,
      category_name: batch?.category_name || getCategoryNameByBuildingId(batch?.building_id),
      zone_name: batch?.zone_name || getZoneNameByBuildingId(batch?.building_id),
    }))

    if (batchFilters.category) {
      const categoryBuildings = getBuildingsByCategory(buildingsTree, batchFilters.category).map((b) => b.id)
      filtered = filtered.filter((b) => categoryBuildings.includes(b.building_id))
    }
    if (batchFilters.zone && batchFilters.zone !== 'all') {
      const zoneBuildings = getBuildingsByZoneId(batchFilters.zone).map((b) => b.id)
      filtered = filtered.filter((b) => zoneBuildings.includes(b.building_id))
    }
    if (batchFilters.building && batchFilters.building !== 'all') {
      filtered = filtered.filter((b) => b.building_id === batchFilters.building)
    }
    if (Array.isArray(batchFilters.system_type) && batchFilters.system_type.length > 0) {
      filtered = filtered.filter((b) => batchFilters.system_type.includes(b.system_type_id))
    }
    if (batchFilters.dot && batchFilters.dot !== 'all') {
      filtered = filtered.filter((b) => b.so_thu_tu_dot === batchFilters.dot)
    }
    // Lọc theo tháng của "Ngày bắt đầu" đợt (ngay_bat_dau) — khớp Tổng quan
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
      filtered = filtered.filter(
        (b) =>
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
    batchFilters.month,
    batchFilters.search,
  ])

  // Danh sách sau khi lọc thêm trạng thái (card Đã xong / Đang làm / …)
  const filteredPlanBatches = useMemo(() => {
    if (!batchFilters.trang_thai || batchFilters.trang_thai === 'all') {
      return filteredPlanBatchesBase
    }
    const want = normalizePlanBatchStatus(batchFilters.trang_thai)
    return filteredPlanBatchesBase.filter((b) => normalizePlanBatchStatus(b.trang_thai) === want)
  }, [filteredPlanBatchesBase, batchFilters.trang_thai])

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

  // KPI tab PLAN: đếm trên scope tháng/đợt/… — KHÔNG trừ lọc trạng thái
  // (tránh mọi card = 0 khi đang lọc 'done' mà không có dòng khớp)
  const planStatsForCurrentDotFiltered = useMemo(() => {
    const arr = Array.isArray(filteredPlanBatchesBase) ? filteredPlanBatchesBase : []
    if (arr.length === 0) {
      return { total: 0, done: 0, inProgress: 0, planned: 0 }
    }

    const statusRank = { planned: 0, done: 1, in_progress: 2 }
    const buildUniqueKey = (b) => {
      const buildingName = String(b?.building_name || '').trim().toLowerCase()
      if (!buildingName) return null
      return buildingName
    }

    const statusByKey = new Map()
    arr.forEach((b) => {
      const key = buildUniqueKey(b)
      if (!key) return
      const s = normalizePlanBatchStatus(b?.trang_thai)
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
  }, [filteredPlanBatchesBase])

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
    if (batchesFetchingRef.current) {
      // Đổi năm / force khi request cũ chưa xong → xếp hàng chạy lại sau
      batchesFetchQueuedRef.current = { silent, force: true }
      return
    }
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
      const queued = batchesFetchQueuedRef.current
      if (queued) {
        batchesFetchQueuedRef.current = null
        fetchBatches(queued)
      }
    }
  }

  const handleEditBatch = (batch) => {
    setEditingBatch(batch)
    setEditBatchModalVisible(true)
  }

  /**
   * Kế hoạch (MaintenancePlan) của hợp đồng chứa đợt: dùng plan_id có sẵn, chưa có thì tạo;
   * backend báo «already exists» → lấy kế hoạch đã có theo schedule. Trả null khi đã báo lỗi.
   */
  const ensurePlanId = async (batch) => {
    if (batch.plan_id) return batch.plan_id
    const toDateStr = (value) => {
      if (!value) return null
      return typeof value === 'string' ? value : dayjs(value).format('YYYY-MM-DD')
    }
    const startDate = toDateStr(batch.start_date_hd)
    const endDate = toDateStr(batch.end_date_hd)
    if (!startDate || !endDate) {
      message.error('Thông tin ngày hợp đồng không hợp lệ')
      return null
    }
    try {
      const planResponse = await api.post('/maintenance/plans/', {
        schedule: batch.schedule_id,
        start_date: startDate,
        end_date: endDate,
        status: 'active',
      })
      // POST trả object — getResponseData() sẽ ra [] và mất id
      return getResponseObject(planResponse)?.id
    } catch (error) {
      if (error.response?.status !== 400 || !error.response?.data?.error?.includes('already exists')) {
        throw error
      }
      const existingPlansResponse = await api.get('/maintenance/plans/', {
        params: { schedule: batch.schedule_id },
      })
      const existingPlans = getResponseData(existingPlansResponse)
      if (existingPlans && existingPlans.length > 0) return existingPlans[0].id
      message.error('Không thể tìm thấy kế hoạch đã có')
      return null
    }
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
        const planId = await ensurePlanId(editingBatch)
        if (!planId) return
        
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
        const planId = await ensurePlanId(record)
        if (!planId) return
        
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
          in_progress: 'Đã điều phối',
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
      message.error({
        content: error?.response?.data?.detail || 'Lỗi khi xóa bảo trì',
        duration: 6,
      })
    }
  }

  const handleDeleteSelected = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng chọn ít nhất một công trình bảo trì để xóa')
      return
    }

    try {
      setLoading(true)
      // allSettled: hợp đồng đã có lịch sử bị backend chặn (409) không che các hợp đồng đã xóa
      const results = await Promise.allSettled(
        selectedRowKeys.map((id) => api.delete(`/maintenance/schedules/${id}/`))
      )
      const failedIds = selectedRowKeys.filter((_, i) => results[i].status === 'rejected')
      const deleted = selectedRowKeys.length - failedIds.length
      if (failedIds.length === 0) {
        message.success(`Đã xóa thành công ${deleted} công trình bảo trì`)
      } else {
        const firstReason = results.find((r) => r.status === 'rejected')?.reason?.response?.data?.detail
        message.warning({
          content: `Đã xóa ${deleted}, giữ lại ${failedIds.length} công trình bảo trì.${firstReason ? ` ${firstReason}` : ''}`,
          duration: 8,
        })
      }
      setSelectedRowKeys(failedIds)
      // Reset pagination về trang 1 sau khi xóa
      setBuildingsPagination(prev => ({ ...prev, current: 1 }))
      await refetchSchedules()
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
      message.error(getApiErrorMessage(error))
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

  // ─── Export helpers (In / Excel / PDF) ─────────────────────────────────────

  const resolveNameById = (list, id) => {
    if (id == null || id === '' || id === 'all') return null
    const found = (list || []).find((x) => String(x.id) === String(id))
    return found?.name || null
  }

  const resolveSystemNames = (ids) => {
    const arr = Array.isArray(ids) ? ids.filter(Boolean) : ids ? [ids] : []
    return arr
      .map((id) => systemTypes.find((st) => String(st.id) === String(id))?.name)
      .filter(Boolean)
  }

  const resolveBuildingNames = (ids) => {
    const arr = Array.isArray(ids) ? ids.filter(Boolean) : ids ? [ids] : []
    return arr
      .map((id) => {
        const fromFlat = (allBuildings || []).find((b) => String(b.id) === String(id))
        return fromFlat?.name || null
      })
      .filter(Boolean)
  }

  const scheduleStatusFilterLabel = (status) =>
    ({
      active: 'Đang hoạt động',
      inactive: 'Ngừng',
      expired: 'Hết hạn HĐ',
      renewed: 'Đã gia hạn',
    }[status] || status || null)

  const overdueBucketLabel = (bucket) =>
    ({
      under7: 'Quá hạn < 7 ngày',
      between7and30: 'Quá hạn 7–30 ngày',
      over30: 'Quá hạn > 30 ngày',
      all: null,
    }[bucket] || null)

  const buildBuildingsFilterLabels = () => ({
    operatingYear: activeOperatingYear,
    category: resolveNameById(getCategories(buildingsTree), filters.category),
    zone: resolveNameById(
      filters.category ? getZonesByCategory(buildingsTree, filters.category) : getZones(buildingsTree),
      filters.zone,
    ),
    buildings: resolveBuildingNames(filters.building),
    systems: resolveSystemNames(filters.system_type),
    status: scheduleStatusFilterLabel(filters.status),
    cycle: filters.cycle_months != null ? `${filters.cycle_months} tháng` : null,
    search: filters.search?.trim() || null,
  })

  const buildPlanFilterLabels = () => ({
    operatingYear: activeOperatingYear,
    scope: isAllDotsBatchView ? 'Tất cả đợt' : `Đợt ${activeBatchTab}`,
    batchTab: isAllDotsBatchView ? 'Tất cả đợt' : `Đợt ${activeBatchTab}`,
    month: batchFilters.month || null,
    category: resolveNameById(getCategories(buildingsTree), batchFilters.category),
    zone: resolveNameById(
      batchFilters.category
        ? getZonesByCategory(buildingsTree, batchFilters.category)
        : getZones(buildingsTree),
      batchFilters.zone,
    ),
    buildings: resolveBuildingNames(batchFilters.building),
    systems: resolveSystemNames(batchFilters.system_type),
    status: PLAN_BATCH_STATUS_LABELS[batchFilters.trang_thai] || batchFilters.trang_thai || null,
    search: batchFilters.search?.trim() || null,
  })



  const runMaintenanceExcel = async (kind, items, extra = {}) => {
    if (!items?.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    try {
      setExportLoading(true)
      const result = await exportMaintenanceExcel({ kind, items, ...extra })
      if (!result.ok) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      message.success(
        `Đã xuất Excel ${result.count} dòng (${result.uniqueBuildings} công trình)`,
      )
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const runMaintenancePrint = async (kind, items, mode, extra = {}) => {
    if (!items?.length) {
      message.warning(mode === 'print' ? 'Không có dữ liệu để in' : 'Không có dữ liệu để xuất')
      return
    }
    try {
      setExportLoading(true)
      const result = await openMaintenanceReportPrint({ kind, items, mode, ...extra })
      if (!result.ok) {
        if (result.reason === 'popup_blocked') {
          message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up rồi thử lại.')
        } else {
          message.warning('Không có dữ liệu để xuất')
        }
        return
      }
      if (mode === 'pdf') {
        message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
      } else {
        message.success(`Đang in ${result.count} dòng (${result.uniqueBuildings} công trình)`)
      }
    } catch (error) {
      message.error(mode === 'pdf' ? 'Lỗi khi xuất PDF' : 'Lỗi khi in báo cáo')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  // Context-compatible helpers (tab components may destructure these)
  const formatDueExportDate = (dateStr) => {
    if (!dateStr) return '-'
    const d = dayjs(dateStr)
    return d.isValid() ? d.format('DD/MM/YYYY') : '-'
  }




  const getSortedPlanBatchesForExport = () =>
    sortPlanBatches(currentBatches, { isAllDotsBatchView })
  const getUniqueBuildingsCount = (batches) => countUniqueBuildings(batches)

  // Buildings tab
  const handleExportExcel = () =>
    runMaintenanceExcel('buildings', schedules, {
      filterLabels: buildBuildingsFilterLabels(),
      activeContractKeys,
    })
  const handleExportPDF = () =>
    runMaintenancePrint('buildings', schedules, 'pdf', {
      filterLabels: buildBuildingsFilterLabels(),
      activeContractKeys,
    })
  const handlePrint = () =>
    runMaintenancePrint('buildings', schedules, 'print', {
      filterLabels: buildBuildingsFilterLabels(),
      activeContractKeys,
    })



  // Plan tab
  const handleExportPlanExcel = () =>
    runMaintenanceExcel('plan', currentBatches, {
      filterLabels: buildPlanFilterLabels(),
      isAllDotsBatchView,
      resolveCategoryName: getCategoryNameByBuildingId,
      resolveZoneName: getZoneNameByBuildingId,
    })
  const handleExportPlanPDF = () =>
    runMaintenancePrint('plan', currentBatches, 'pdf', {
      filterLabels: buildPlanFilterLabels(),
      isAllDotsBatchView,
      resolveCategoryName: getCategoryNameByBuildingId,
      resolveZoneName: getZoneNameByBuildingId,
    })
  const handlePrintPlan = () =>
    runMaintenancePrint('plan', currentBatches, 'print', {
      filterLabels: buildPlanFilterLabels(),
      isAllDotsBatchView,
      resolveCategoryName: getCategoryNameByBuildingId,
      resolveZoneName: getZoneNameByBuildingId,
    })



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
        cyclesByMonths,
        handleRenewContract,
        handleEdit,
        canEdit,
        activeContractKeys,
      }),
    [cyclesByMonths, handleRenewContract, handleEdit, canEdit, activeContractKeys]
  )

  const tabExportActions = useMemo(() => ({
    [TAB_KEYS.BUILDINGS]: { print: handlePrint, excel: handleExportExcel, pdf: handleExportPDF },
    [TAB_KEYS.PLAN]: { print: handlePrintPlan, excel: handleExportPlanExcel, pdf: handleExportPlanPDF },
  }[activeTab]), [activeTab, handlePrint, handleExportExcel, handleExportPDF, handlePrintPlan, handleExportPlanExcel, handleExportPlanPDF])

  const planBatchStatusFilterLabel = useMemo(() => ({
    planned: 'Chưa làm',
    in_progress: 'Đã điều phối (chưa xong)',
    done: 'Đã xong',
  }[batchFilters.trang_thai] || batchFilters.trang_thai), [batchFilters.trang_thai])

  const planBatchTableColumns = useMemo(
    () =>
      createPlanBatchColumns({
        isAllDotsBatchView,
        buildingsTree,
      }),
    [isAllDotsBatchView, buildingsTree]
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
          scroll={{ x: 940 }}
        />
        <TablePagination
          total={currentBatches.length}
          current={planPagination.current}
          pageSize={planPagination.pageSize}
          onChange={setPlanPagination}
          unitLabel={isAllDotsBatchView ? 'mục' : 'công trình'}
        />
      </>
    )
  }, [currentBatches, loading, paginatedCurrentBatches, planBatchTableColumns, planPagination.current, planPagination.pageSize, isAllDotsBatchView, setPlanPagination])

  const maintenancePageCtx = {
    activeBatchTab,
    activeContractKeys,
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
    editBatchModalVisible,
    editingBatch,
    editingCycle,
    editingSchedule,
    enrichedRawSchedules,
    exportLoading,
    fetchBatches,
    filterVisible,
    filteredPlanBatches,
    filteredSchedules,
    filters,
    form,
    formatDueExportDate,
    getBuildingsByZoneId,
    getCategoriesList,
    getCategoryNameByBuildingId,
    getCompletedPhases,
    getInitialOperatingYear,
    getSortedPlanBatchesForExport,
    getUniqueBuildingsCount,
    getZoneNameByBuildingId,
    getZonesList,
    getZonesListForBatch,
    handleCreate,
    handleCreateCycle,
    handleDelete,
    handleDeleteCycle,
    handleDeleteSelected,
    handleEdit,
    handleEditBatch,
    handleEditCycle,
    handleExportExcel,
    handleExportPDF,
    handleExportPlanExcel,
    handleExportPlanPDF,
    handleFilterChange,
    handlePrint,
    handlePrintPlan,
    handleRenewContract,
    handleResetFilters,
    handleSaveBatch,
    handleStatusChange,
    handleSubmit,
    handleSubmitCycle,
    handleSyncMissingSchedules,
    handleViewSystemDetails,
    initialTab,
    isAllDotsBatchView,
    loading,
    modalVisible,
    navigate,
    openScheduleModalFromRecord,
    operatingYearSelectOptions,
    operatingYearsByBuilding,
    operatingYearsList,
    paginatedCurrentBatches,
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
    setEditBatchModalVisible,
    setEditingBatch,
    setEditingCycle,
    setEditingSchedule,
    setExportLoading,
    setFilterVisible,
    setFilters,
    setLoading,
    setModalVisible,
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
    roundStates,
    roundStatesLoading,
    showOldContracts,
    setShowOldContracts,
    oldContractBatchCount,
    reloadRoundStates,
    openRoundInPlan,
    tabExportActions,
    tabFromUrl,
    totalBatchesCount,
    uniqueBuildingsCount,
    uniqueBuildingsCountByDot,
  }

  return (
    <MaintenancePageContext.Provider value={maintenancePageCtx}>
    <div className={`maintenance-page${isMobile ? ' maintenance-page-mobile' : ''}`} style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Tabs */}
      <Card className="fade-in glass">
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
          items={[
            {
              key: TAB_KEYS.BUILDINGS,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-buildings btn-ripple">
                  <TabLabel icon={<HomeOutlined />} label={isMobile ? 'Hợp đồng' : 'Thời hạn hợp đồng'} count={uniqueBuildingsCount} />
                </div>
              ),
              children: <BuildingsTab />,
            },
            {
              key: TAB_KEYS.PLAN,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-plan btn-ripple">
                  <TabLabel icon={<CalendarOutlined />} label={isMobile ? 'Đợt' : 'Đợt bảo trì'} count={planStatsForCurrentDotFiltered.total} />
                </div>
              ),
              children: <PlanBatchesTab />,
            },
            {
              key: TAB_KEYS.DUE,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-due btn-ripple">
                  <TabLabel icon={<WarningOutlined />} label={isMobile ? 'Tới hạn' : 'Bảo trì tới hạn'} count={roundStates?.summary?.due_buildings ?? null} tone="warning" />
                </div>
              ),
              children: <RoundStatusTab mode="due" />,
            },
            {
              key: TAB_KEYS.OVERDUE,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-overdue btn-ripple">
                  <TabLabel icon={<ExclamationCircleOutlined />} label={isMobile ? 'Quá hạn' : 'Bảo trì quá hạn'} count={roundStates?.summary?.overdue_buildings ?? null} tone="danger" />
                </div>
              ),
              children: <RoundStatusTab mode="overdue" />,
            },
            // Chỉ hiện khi có HĐ hết hạn còn nợ đợt (hoặc mở thẳng từ link ?tab=owed)
            ...((roundStates?.summary?.owed_buildings || activeTab === TAB_KEYS.OWED)
              ? [{
                  key: TAB_KEYS.OWED,
                  label: (
                    <div className="equipment-tab-btn maintenance-tab-btn-overdue btn-ripple">
                      <TabLabel icon={<FileExclamationOutlined />} label="Nợ đợt" count={roundStates?.summary?.owed_buildings ?? null} tone="danger" />
                    </div>
                  ),
                  children: <RoundStatusTab mode="owed" />,
                }]
              : []),
            {
              key: TAB_KEYS.CYCLES,
              label: (
                <div className="equipment-tab-btn maintenance-tab-btn-cycles btn-ripple">
                  <TabLabel icon={<ClockCircleOutlined />} label="Chu kỳ" count={cycles.length} />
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
