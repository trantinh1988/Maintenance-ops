import { useEffect, useState, useMemo, useRef } from 'react'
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
  DatePicker,
  message,
  Popconfirm,
  Table,
  Select,
  Input,
  InputNumber,
  Tooltip,
  Alert,
  Statistic,
} from 'antd'
import {
  ToolOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  CalendarOutlined,
  FilterOutlined,
  ReloadOutlined,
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
} from '@ant-design/icons'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { 
  DUE_DAYS_THRESHOLD, 
  TAB_KEYS, 
  API_ENDPOINTS,
  EXPORT_FILENAMES 
} from './Maintenance/constants'
import { 
  getZones, 
  getBuildingsByZone, 
  findZoneForBuilding,
  filterSchedules,
  processPlanItems as processPlanItemsUtil,
  calculatePhases,
  getCategories,
  getBuildingsByCategory,
  getZonesByCategory,
  findCategoryForBuilding,
  getStoppedMaintenanceKeys,
  isStoppedMaintenanceEntry,
} from './Maintenance/utils'
import {
  useSchedules,
  usePlanItems,
  useCycles,
  useBuildingsTree,
  useAllBuildings,
  useSystemTypes,
  useOperatingYears,
  OPERATING_YEAR_STORAGE_KEY
} from './Maintenance/hooks'

const { TextArea } = Input

const Maintenance = () => {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  
  // Năm vận hành active: đọc từ localStorage, mặc định năm hiện tại (toàn bộ hệ thống lọc theo năm đó)
  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)

  // Hooks for data fetching (schedules lọc theo activeOperatingYear)
  const { schedules: rawSchedules, loading: schedulesLoading, refetch: refetchSchedules } = useSchedules({
    building: null,
    system_type: null,
    operating_year: activeOperatingYear
  })
  const { buildingsTree, refetch: refetchBuildingsTree } = useBuildingsTree()
  const { allBuildings, refetch: refetchAllBuildings } = useAllBuildings()
  const { systemTypes, refetch: refetchSystemTypes } = useSystemTypes()
  const { cycles, refetch: refetchCycles } = useCycles()
  const { planItems, refetch: refetchPlanItems } = usePlanItems()
  const { years: operatingYearsList, byBuilding: operatingYearsByBuilding, refetch: refetchOperatingYears } = useOperatingYears()

  // Local state
  const [schedules, setSchedules] = useState([])
  const [dueItems, setDueItems] = useState([])
  const [overdueItems, setOverdueItems] = useState([])
  const [batches, setBatches] = useState([])
  const [loading, setLoading] = useState(false)
  const batchesFetchingRef = useRef(false) // Tránh gọi fetchBatches trùng khi request trước chưa xong (504)
  const batchesCacheRef = useRef({ operatingYear: null, fetchedAt: 0, data: [] })
  const [currentTime, setCurrentTime] = useState(dayjs()) // Thời gian hiện tại để cập nhật real-time
  // Initialize activeTab from URL query parameter or default
  const tabFromUrl = searchParams.get('tab')
  const initialTab = tabFromUrl && Object.values(TAB_KEYS).includes(tabFromUrl) ? tabFromUrl : TAB_KEYS.BUILDINGS
  const [activeTab, setActiveTab] = useState(initialTab)
  
  // Update activeTab when URL query parameter changes
  useEffect(() => {
    const tabFromUrl = searchParams.get('tab')
    if (tabFromUrl && Object.values(TAB_KEYS).includes(tabFromUrl)) {
      setActiveTab(tabFromUrl)
    }
  }, [searchParams])

  // Khi chuyển sang các tab cần batches, ưu tiên load nhanh bằng cache + silent refresh
  useEffect(() => {
    if (activeTab === TAB_KEYS.PLAN || activeTab === TAB_KEYS.DUE || activeTab === TAB_KEYS.OVERDUE) {
      fetchBatches({ silent: true })
    }
  }, [activeTab, activeOperatingYear])

  // Lưu năm vận hành đã chọn vào localStorage (toàn bộ hệ thống dùng chung)
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])
  const [activeBatchTab, setActiveBatchTab] = useState(1) // Tab đợt hiện tại
  const [editBatchModalVisible, setEditBatchModalVisible] = useState(false)
  const [editingBatch, setEditingBatch] = useState(null)
  const [batchSaveLoading, setBatchSaveLoading] = useState(false)
  const [batchForm] = Form.useForm()
  const [modalVisible, setModalVisible] = useState(false)
  const [editingSchedule, setEditingSchedule] = useState(null)
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)
  const [selectedZoneInModal, setSelectedZoneInModal] = useState(null)
  const [selectedBuildingInModal, setSelectedBuildingInModal] = useState(null)
  const [buildingSystemTypes, setBuildingSystemTypes] = useState([])
  const [exportLoading, setExportLoading] = useState(false)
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

  // Bộ lọc nhanh theo card thống kê tab DUE
  // all | in7 | in14 | in20
  const [dueStatsFilter, setDueStatsFilter] = useState('all')

  // Base list cho tab DUE: UNIQUE theo (Tên công trình + Ngày đến hạn)
  // để card thống kê và danh sách khi click card luôn khớp số lượng.
  const dueItemsStatsBase = useMemo(() => {
    const normalizeDueDateKey = (raw) => {
      const v = raw || ''
      const d = dayjs(v)
      if (d.isValid()) return d.format('YYYY-MM-DD')
      return String(v).trim()
    }

    const map = new Map()
    ;(Array.isArray(dueItems) ? dueItems : []).forEach((item) => {
      const buildingName = String(item?.building_name || '').trim()
      const dueDateRaw = item?.ngay_toi_han || item?.dueDate || item?.next_maintenance_date || null
      const dueDateKey = normalizeDueDateKey(dueDateRaw)
      if (!buildingName || !dueDateKey) return
      const key = `${buildingName}|${dueDateKey}`

      if (!map.has(key)) {
        map.set(key, {
          representative: item,
          systems: new Set(item?.system_type_name ? [String(item.system_type_name)] : []),
          building_name: buildingName,
          ngay_toi_han: dueDateKey,
          daysUntil: item?.daysUntil ?? 0,
        })
        return
      }

      const agg = map.get(key)
      if (item?.system_type_name) agg.systems.add(String(item.system_type_name))

      const newDays = item?.daysUntil ?? 0
      if (newDays < (agg.daysUntil ?? 0)) {
        agg.representative = item
        agg.daysUntil = newDays
      }
    })

    return Array.from(map.values()).map((agg) => ({
      ...agg.representative,
      building_name: agg.building_name,
      ngay_toi_han: agg.ngay_toi_han,
      daysUntil: agg.daysUntil,
      system_type_name: Array.from(agg.systems).filter(Boolean).join(', ') || (agg.representative?.system_type_name || '-'),
    }))
  }, [dueItems])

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

  // Phân trang thủ công cho tab "Bảo trì quá hạn"
  const paginatedOverdueItems = useMemo(() => {
    const start = (overduePagination.current - 1) * overduePagination.pageSize
    return overdueItems.slice(start, start + overduePagination.pageSize)
  }, [overdueItems, overduePagination.current, overduePagination.pageSize])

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
    search: '',
  })
  const [form] = Form.useForm()

  // Cycle management state
  const [cycleModalVisible, setCycleModalVisible] = useState(false)
  const [editingCycle, setEditingCycle] = useState(null)
  const [cycleForm] = Form.useForm()

  // Helper: kiểm tra role có phải nhân viên kỹ thuật (không phải admin/manager)
  const isEmployeeRole = (roleCode) => {
    if (!roleCode) return false
    return roleCode !== 'admin' && roleCode !== 'manager'
  }

  // Filter schedules when filters change
  useEffect(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) {
      setSchedules(rawSchedules)
      return
    }
    const filtered = filterSchedules(rawSchedules, filters, buildingsTree, getBuildingsByZone)
    setSchedules(filtered)
  }, [rawSchedules, filters, buildingsTree])

  // Sort 1 lần theo schedules (không sort lại khi user chỉ đổi page)
  const sortedSchedules = useMemo(() => {
    return [...schedules].sort((a, b) => {
      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })
  }, [schedules])

  // Phân trang thủ công cho tab "Danh sách công trình bảo trì" — mặc định sắp xếp theo tên công trình (A–Z)
  const paginatedSchedules = useMemo(() => {
    const start = (buildingsPagination.current - 1) * buildingsPagination.pageSize
    const end = start + buildingsPagination.pageSize
    return sortedSchedules.slice(start, end)
  }, [sortedSchedules, buildingsPagination.current, buildingsPagination.pageSize])

  // Cập nhật thời gian hiện tại mỗi phút để tính toán real-time
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(dayjs())
      // Tự động refresh batches khi đang ở tab PLAN (bỏ qua nếu request trước chưa xong để tránh 504)
      if (activeTab === TAB_KEYS.PLAN || activeTab === TAB_KEYS.DUE || activeTab === TAB_KEYS.OVERDUE) {
        if (!batchesFetchingRef.current) fetchBatches({ silent: true })
      }
    }, 60000) // Cập nhật mỗi 1 phút

    return () => clearInterval(interval)
  }, [activeTab])

  // Công trình "Ngừng" (tab Danh sách công trình bảo trì) — ẩn khỏi Đợt / Tới hạn / Quá hạn
  const stoppedMaintenanceKeys = useMemo(
    () => getStoppedMaintenanceKeys(rawSchedules),
    [rawSchedules]
  )

  const batchesExcludingStopped = useMemo(() => {
    if (!batches?.length) return []
    return batches.filter((b) => !isStoppedMaintenanceEntry(b, stoppedMaintenanceKeys))
  }, [batches, stoppedMaintenanceKeys])

  // Helper dùng chung: lấy tên Danh mục theo building_id từ buildingsTree
  // (backend from_schedules chưa trả category_name)
  const getCategoryNameByBuildingId = (buildingId) => {
    if (!buildingId || !buildingsTree || !Array.isArray(buildingsTree)) return null
    const category = findCategoryForBuilding(buildingsTree, buildingId)
    return category?.name || null
  }

  // Process batches for due tab - cập nhật từ kế hoạch bảo trì theo thời gian thực
  // Logic chuẩn hóa: Tính toán "Bảo trì tới hạn" dựa trên từng đợt (so_thu_tu_dot) theo thời gian thực
  useEffect(() => {
    if (activeTab === TAB_KEYS.DUE) {
      if (!buildingsTree || !Array.isArray(buildingsTree)) {
        setDueItems([])
        return
      }
      
      // Lấy thời gian hiện tại (theo thời gian thực)
      const today = currentTime.startOf('day')
      let filteredBatches = [...batchesExcludingStopped]
      
      // Áp dụng filters
      if (dueFilters.category) {
        const categoryBuildings = getBuildingsByCategory(buildingsTree, dueFilters.category).map(b => b.id)
        filteredBatches = filteredBatches.filter(batch => categoryBuildings.includes(batch.building_id))
      }
      
      if (dueFilters.zone) {
        const zoneBuildings = getBuildingsByZoneId(dueFilters.zone).map(b => b.id)
        filteredBatches = filteredBatches.filter(batch => zoneBuildings.includes(batch.building_id))
      }
      
      if (dueFilters.building) {
        filteredBatches = filteredBatches.filter(batch => batch.building_id === dueFilters.building)
      }
      
      if (dueFilters.system_type) {
        filteredBatches = filteredBatches.filter(batch => batch.system_type_id === dueFilters.system_type)
      }
      
      // Enrich trước khi search để search theo Danh mục hoạt động và bảng hiển thị đúng
      filteredBatches = filteredBatches.map((batch) => ({
        ...batch,
        category_name: batch?.category_name || getCategoryNameByBuildingId(batch?.building_id),
      }))
      
      if (dueFilters.search) {
        const searchLower = dueFilters.search.toLowerCase()
        filteredBatches = filteredBatches.filter(batch =>
          (batch.category_name && batch.category_name.toLowerCase().includes(searchLower)) ||
          (batch.zone_name && batch.zone_name.toLowerCase().includes(searchLower)) ||
          (batch.building_name && batch.building_name.toLowerCase().includes(searchLower)) ||
          (batch.system_type_name && batch.system_type_name.toLowerCase().includes(searchLower))
        )
      }
      
      // Tính toán "Bảo trì tới hạn" theo thời gian hiện tại:
      // - Nếu đã có đợt DONE: ngày đến hạn = ngày thực hiện gần nhất + chu kỳ
      // - Nếu chưa có DONE: ngày đến hạn = ngày dự kiến gần nhất sắp tới (planned/in_progress)
      // => tránh bị rỗng dữ liệu khi "gần tới hạn" nhưng chưa update trạng thái/ ngày thực hiện
      const parseToStartOfDay = (v) => {
        if (!v) return null
        const d = dayjs(v).startOf('day')
        return d.isValid() ? d : null
      }

      // Group theo schedule để tính một "ngày đến hạn" duy nhất cho mỗi schedule
      const bySchedule = new Map()
      filteredBatches.forEach((b) => {
        const scheduleKey = `${b.schedule_id || 'no-schedule'}-${b.building_id}-${b.system_type_id}`
        if (!bySchedule.has(scheduleKey)) bySchedule.set(scheduleKey, [])
        bySchedule.get(scheduleKey).push(b)
      })

      const due = []

      bySchedule.forEach((items) => {
        if (!items || items.length === 0) return

        // cycleMonths: lấy từ item đầu tiên có giá trị hợp lệ
        const cycleMonthsRaw =
          items.find((x) => Number(x?.chu_ky_thang) > 0)?.chu_ky_thang ??
          items.find((x) => Number(x?.cycle_months) > 0)?.cycle_months ??
          3
        const cycleMonths = Number(cycleMonthsRaw) > 0 ? Number(cycleMonthsRaw) : 3

        // lastDone: ưu tiên DONE + có ngày thực hiện; fallback DONE + ngày dự kiến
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
        // QUAN TRỌNG (nghiệp vụ "tới hạn"): chỉ tính khi đã có đợt trước DONE
        // Tránh việc đợt 1 planned/in_progress (ngày dự kiến hôm nay) bị đưa vào danh sách "tới hạn"
        if (!lastDone?.baseDay) return

        const baseStartDateStr = lastDone.baseStr
        const dueDate = lastDone.baseDay.add(cycleMonths, 'month').startOf('day')
        const nextDot = Number(lastDone?.x?.so_thu_tu_dot || 0) + 1
        const nextDotItem = items.find((x) => Number(x?.so_thu_tu_dot) === nextDot) || null
        const representative = nextDotItem || lastDone.x

        if (!dueDate || !dueDate.isValid()) return

        // Không cảnh báo đợt "ảo" sau đợt cuối trong HĐ (backend chỉ sinh đợt tới khi ngay_du_kien <= end_date_hd)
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
      
      // Bước 5: Loại bỏ duplicate dựa trên building_id + system_type_id (KHÔNG bao gồm so_thu_tu_dot)
      // Vì trong tab "Bảo trì tới hạn", chỉ cần hiển thị một dòng cho mỗi công trình + hệ thống
      // Giữ lại item có ngày tới hạn gần nhất (daysUntil nhỏ nhất)
      const uniqueDueMap = new Map()
      const duplicateKeys = new Set()
      
      // Log tất cả items trước khi loại bỏ duplicate
      console.log('[DUE] All items before deduplication:', due.map(item => ({
        building_id: item.building_id,
        building_name: item.building_name,
        system_type_id: item.system_type_id,
        system_type_name: item.system_type_name,
        schedule_id: item.schedule_id,
        so_thu_tu_dot: item.so_thu_tu_dot,
        daysUntil: item.daysUntil,
        ngay_toi_han: item.ngay_toi_han
      })))
      
      due.forEach(item => {
        // Đảm bảo tất cả giá trị đều được convert về string và normalize
        const buildingId = String(item.building_id || '').trim()
        const systemTypeId = String(item.system_type_id || '').trim()
        
        // Tạo key duy nhất CHỈ từ building_id + system_type_id (KHÔNG bao gồm so_thu_tu_dot)
        // Vì trong tab "Bảo trì tới hạn", chỉ cần hiển thị một dòng cho mỗi công trình + hệ thống
        const uniqueKey = `${buildingId}-${systemTypeId}`
        
        // Nếu chưa có trong Map, thêm vào
        if (!uniqueDueMap.has(uniqueKey)) {
          uniqueDueMap.set(uniqueKey, item)
          console.log('[DUE] Added new item:', {
            key: uniqueKey,
            building_name: item.building_name,
            system_type_name: item.system_type_name,
            so_thu_tu_dot: item.so_thu_tu_dot,
            daysUntil: item.daysUntil
          })
        } else {
          // Đã có duplicate, đánh dấu
          duplicateKeys.add(uniqueKey)
          const existingItem = uniqueDueMap.get(uniqueKey)
          
          // Log thông tin duplicate để debug
          console.log('[DUE] Found duplicate:', {
            key: uniqueKey,
            building_name: item.building_name,
            system_type_name: item.system_type_name,
            existing_so_thu_tu_dot: existingItem.so_thu_tu_dot,
            new_so_thu_tu_dot: item.so_thu_tu_dot,
            existing_schedule_id: existingItem.schedule_id,
            new_schedule_id: item.schedule_id,
            existing_daysUntil: existingItem.daysUntil,
            new_daysUntil: item.daysUntil,
            existing_ngay_toi_han: existingItem.ngay_toi_han,
            new_ngay_toi_han: item.ngay_toi_han
          })
          
          // Giữ lại item có ngày tới hạn gần nhất (daysUntil nhỏ nhất)
          // Nếu bằng nhau, giữ lại item có so_thu_tu_dot nhỏ hơn (đợt sớm hơn)
          if (item.daysUntil < existingItem.daysUntil) {
            uniqueDueMap.set(uniqueKey, item)
            console.log('[DUE] Replaced with item having smaller daysUntil')
          } else if (item.daysUntil === existingItem.daysUntil && item.so_thu_tu_dot < existingItem.so_thu_tu_dot) {
            uniqueDueMap.set(uniqueKey, item)
            console.log('[DUE] Replaced with item having same daysUntil but smaller so_thu_tu_dot')
          } else {
            console.log('[DUE] Kept existing item')
          }
        }
      })
      
      if (duplicateKeys.size > 0) {
        console.log('[DUE] Found', duplicateKeys.size, 'duplicate keys:', Array.from(duplicateKeys))
      } else {
        console.log('[DUE] No duplicates found - all items have unique keys')
      }
      
      // Chuyển Map về mảng
      const uniqueDue = Array.from(uniqueDueMap.values())
      
      console.log('[DUE] After removing duplicates:', uniqueDue.length, '(removed', due.length - uniqueDue.length, 'duplicates)')
      
      // Bước 6: Sắp xếp theo số ngày còn lại (tăng dần - ít ngày nhất trước)
      // Sau đó sắp xếp theo đợt (so_thu_tu_dot) để nhóm các đợt cùng nhau
      uniqueDue.sort((a, b) => {
        // Ưu tiên sắp xếp theo số ngày còn lại
        if (a.daysUntil !== b.daysUntil) {
          return (a.daysUntil || 0) - (b.daysUntil || 0)
        }
        // Nếu số ngày còn lại bằng nhau, sắp xếp theo đợt
        return (a.so_thu_tu_dot || 0) - (b.so_thu_tu_dot || 0)
      })
      
      setDueItems(uniqueDue)
    }
  }, [batchesExcludingStopped, activeTab, dueFilters, buildingsTree, currentTime])

  // Process batches for overdue tab - cập nhật từ kế hoạch bảo trì theo thời gian thực
  useEffect(() => {
    if (activeTab === TAB_KEYS.OVERDUE) {
      if (!buildingsTree || !Array.isArray(buildingsTree)) {
        setOverdueItems([])
        return
      }
      
      const today = currentTime.startOf('day')
      let filteredBatches = [...batchesExcludingStopped]
      
      // Áp dụng filters
      if (overdueFilters.category) {
        const categoryBuildings = getBuildingsByCategory(buildingsTree, overdueFilters.category).map(b => b.id)
        filteredBatches = filteredBatches.filter(batch => categoryBuildings.includes(batch.building_id))
      }
      
      if (overdueFilters.zone) {
        const zoneBuildings = getBuildingsByZoneId(overdueFilters.zone).map(b => b.id)
        filteredBatches = filteredBatches.filter(batch => zoneBuildings.includes(batch.building_id))
      }
      
      if (overdueFilters.building) {
        filteredBatches = filteredBatches.filter(batch => batch.building_id === overdueFilters.building)
      }
      
      if (overdueFilters.system_type) {
        filteredBatches = filteredBatches.filter(batch => batch.system_type_id === overdueFilters.system_type)
      }
      
      // Enrich trước khi search để search theo Danh mục hoạt động và bảng hiển thị đúng
      filteredBatches = filteredBatches.map((batch) => ({
        ...batch,
        category_name: batch?.category_name || getCategoryNameByBuildingId(batch?.building_id),
      }))
      
      if (overdueFilters.search) {
        const searchLower = overdueFilters.search.toLowerCase()
        filteredBatches = filteredBatches.filter(batch =>
          (batch.category_name && batch.category_name.toLowerCase().includes(searchLower)) ||
          (batch.zone_name && batch.zone_name.toLowerCase().includes(searchLower)) ||
          (batch.building_name && batch.building_name.toLowerCase().includes(searchLower)) ||
          (batch.system_type_name && batch.system_type_name.toLowerCase().includes(searchLower))
        )
      }
      
      // Tính toán "Bảo trì quá hạn" theo thời gian hiện tại:
      // - Nếu đã có đợt DONE: ngày đến hạn = ngày thực hiện gần nhất + chu kỳ → quá hạn nếu ngày đến hạn < hôm nay
      // - Nếu chưa có DONE: quá hạn nếu có đợt planned/in_progress có ngày dự kiến < hôm nay
      // => tránh bị rỗng dữ liệu khi quá hạn nhưng thiếu ngay_thuc_hien/ chưa cập nhật trạng thái
      const parseToStartOfDay = (v) => {
        if (!v) return null
        const d = dayjs(v).startOf('day')
        return d.isValid() ? d : null
      }

      const cutoffDate = dayjs('2025-12-31').startOf('day')
      
      // Group theo schedule để tính một "overdue item" duy nhất cho mỗi schedule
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

        // lastDone: DONE + (ngay_thuc_hien || ngay_du_kien || ngay_bat_dau)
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
          // chưa có DONE: lấy các đợt non-done có ngày dự kiến < hôm nay
          const candidatesPast = items
            .filter((x) => String(x?.trang_thai || '').toLowerCase() !== 'done')
            .map((x) => {
              const dStr = x.ngay_du_kien || x.ngay_bat_dau
              const d = parseToStartOfDay(dStr)
              return { x, dStr, d }
            })
            .filter((r) => !!r.d)
            .filter((r) => r.d.diff(today, 'days') < 0)
            .sort((a, b) => a.d.valueOf() - b.d.valueOf()) // quá hạn lâu nhất trước

          const overdueCandidate = candidatesPast[0] || null
          if (!overdueCandidate?.d) return
          dueDate = overdueCandidate.d
          representative = overdueCandidate.x
          baseStartDateStr = null
          dotNum = Number(overdueCandidate?.x?.so_thu_tu_dot || 1)
        }

        if (!dueDate || !dueDate.isValid()) return

        const daysUntil = dueDate.diff(today, 'days') // âm nếu quá hạn
        if (daysUntil < 0) {
          // Chỉ bỏ qua cảnh báo cho các bản ghi legacy trước cutoff và đã DONE
          // (không bỏ qua các overdue sau cutoff chỉ vì base date trước cutoff)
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
            // đảm bảo cột "Ngày dự kiến" có giá trị
            ngay_du_kien: representative?.ngay_du_kien || representative?.ngay_bat_dau || dueDate.format('YYYY-MM-DD'),
          })
        }
      })
      
      // Bước 6: Loại bỏ duplicate dựa trên building_id + system_type_id (KHÔNG bao gồm so_thu_tu_dot)
      // Vì trong tab "Bảo trì quá hạn", chỉ cần hiển thị một dòng cho mỗi công trình + hệ thống
      // Giữ lại item có số ngày quá hạn nhiều nhất (daysOverdue lớn nhất)
      const uniqueOverdueMap = new Map()
      const duplicateKeys = new Set()
      
      overdue.forEach(item => {
        // Đảm bảo tất cả giá trị đều được convert về string và normalize
        const buildingId = String(item.building_id || '').trim()
        const systemTypeId = String(item.system_type_id || '').trim()
        
        // Tạo key duy nhất CHỈ từ building_id + system_type_id (KHÔNG bao gồm so_thu_tu_dot)
        const uniqueKey = `${buildingId}-${systemTypeId}`
        
        // Nếu chưa có trong Map, thêm vào
        if (!uniqueOverdueMap.has(uniqueKey)) {
          uniqueOverdueMap.set(uniqueKey, item)
          console.log('[OVERDUE] Added new item:', {
            key: uniqueKey,
            building_name: item.building_name,
            system_type_name: item.system_type_name,
            so_thu_tu_dot: item.so_thu_tu_dot,
            daysOverdue: item.daysOverdue
          })
        } else {
          // Đã có duplicate, đánh dấu
          duplicateKeys.add(uniqueKey)
          const existingItem = uniqueOverdueMap.get(uniqueKey)
          
          // Log thông tin duplicate để debug
          console.log('[OVERDUE] Found duplicate:', {
            key: uniqueKey,
            building_name: item.building_name,
            system_type_name: item.system_type_name,
            existing_so_thu_tu_dot: existingItem.so_thu_tu_dot,
            new_so_thu_tu_dot: item.so_thu_tu_dot,
            existing_daysOverdue: existingItem.daysOverdue,
            new_daysOverdue: item.daysOverdue
          })
          
          // Giữ lại item có số ngày quá hạn nhiều nhất (daysOverdue lớn nhất)
          // Nếu bằng nhau, giữ lại item có so_thu_tu_dot nhỏ hơn (đợt sớm hơn)
          if (item.daysOverdue > existingItem.daysOverdue) {
            uniqueOverdueMap.set(uniqueKey, item)
            console.log('[OVERDUE] Replaced with item having larger daysOverdue')
          } else if (item.daysOverdue === existingItem.daysOverdue && item.so_thu_tu_dot < existingItem.so_thu_tu_dot) {
            uniqueOverdueMap.set(uniqueKey, item)
            console.log('[OVERDUE] Replaced with item having same daysOverdue but smaller so_thu_tu_dot')
          } else {
            console.log('[OVERDUE] Kept existing item')
          }
        }
      })
      
      if (duplicateKeys.size > 0) {
        console.log('[OVERDUE] Found', duplicateKeys.size, 'duplicate keys:', Array.from(duplicateKeys))
      } else {
        console.log('[OVERDUE] No duplicates found - all items have unique keys')
      }
      
      // Chuyển Map về mảng
      const uniqueOverdue = Array.from(uniqueOverdueMap.values())
      
      console.log('[OVERDUE] After removing duplicates:', uniqueOverdue.length, '(removed', overdue.length - uniqueOverdue.length, 'duplicates)')
      
      // Bước 7: Sắp xếp theo tên công trình (A–Z)
      // (theo yêu cầu UI: danh sách "Bảo trì quá hạn" ưu tiên dễ tìm theo tên)
      uniqueOverdue.sort((a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        const cmp = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
        if (cmp !== 0) return cmp

        const sysA = (a.system_type_name || '').toLowerCase()
        const sysB = (b.system_type_name || '').toLowerCase()
        const cmpSys = sysA.localeCompare(sysB, 'vi', { sensitivity: 'base' })
        if (cmpSys !== 0) return cmpSys

        // Tie-breaker: quá hạn nhiều hơn trước
        if (a.daysOverdue !== b.daysOverdue) {
          return (b.daysOverdue || 0) - (a.daysOverdue || 0)
        }
        return (a.so_thu_tu_dot || 0) - (b.so_thu_tu_dot || 0)
      })
      
      setOverdueItems(uniqueOverdue)
    }
  }, [batchesExcludingStopped, activeTab, overdueFilters, buildingsTree, currentTime])

  // Fetch batches when plan tab, due tab, or overdue tab is active
  useEffect(() => {
    if (activeTab === TAB_KEYS.PLAN || activeTab === TAB_KEYS.DUE || activeTab === TAB_KEYS.OVERDUE) {
      fetchBatches()
    }
  }, [activeTab])

  // Lọc batches theo năm vận hành (đợt bảo trì thuộc năm được chọn)
  const batchesFilteredByYear = useMemo(() => {
    if (!batchesExcludingStopped || batchesExcludingStopped.length === 0) return []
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

  // Thống kê cho tab DUE
  // Thống kê cho tab DUE
  // Đếm UNIQUE theo Tên công trình (building_name).
  // Nếu một công trình có nhiều dòng DUE, sẽ lấy giá trị daysUntil nhỏ nhất để xếp vào các nhóm (7 / 14 / 20 ngày).
  const dueStats = useMemo(() => {
    const base = Array.isArray(dueItemsStatsBase) ? dueItemsStatsBase : []

    // Gom theo Tên công trình và lấy daysUntil nhỏ nhất cho mỗi công trình
    const byBuilding = new Map()
    base.forEach((item) => {
      const name = String(item?.building_name || '').trim()
      if (!name) return
      const days = item?.daysUntil ?? 0
      const prev = byBuilding.get(name)
      if (prev === undefined || days < prev) {
        byBuilding.set(name, days)
      }
    })

    let in7Days = 0
    let in14Days = 0
    let in20Days = 0

    byBuilding.forEach((days) => {
      const d = days || 0
      if (d <= 7) {
        in7Days += 1
      } else if (d > 7 && d <= 14) {
        in14Days += 1
      } else if (d > 14 && d <= 20) {
        in20Days += 1
      }
    })

    return {
      total: byBuilding.size,
      in7Days,
      in14Days,
      in20Days,
    }
  }, [dueItemsStatsBase])

  // Thống kê cho tab OVERDUE
  // Base list cho tab OVERDUE:
  // Chỉ nhóm cột "Hệ thống" khi cùng:
  // - Tên công trình
  // - Chu kỳ
  // - Ngày dự kiến
  // để card thống kê và danh sách khi click card luôn khớp số lượng.
  const overdueItemsStatsBase = useMemo(() => {
    const normalizeNgayDuKienKey = (raw) => {
      const v = raw || ''
      const d = dayjs(v)
      if (d.isValid()) return d.format('YYYY-MM-DD')
      return String(v).trim()
    }

    const map = new Map()
    ;(Array.isArray(overdueItems) ? overdueItems : []).forEach((item) => {
      const buildingName = String(item?.building_name || '').trim()
      const ngayDuKienRaw = item?.ngay_du_kien || item?.ngay_bat_dau || null
      const ngayDuKienKey = normalizeNgayDuKienKey(ngayDuKienRaw)
      if (!buildingName || !ngayDuKienKey) return
      // Chỉ nhóm theo (Tên công trình + Ngày dự kiến), không nhóm hệ thống
      const key = `${buildingName}|${ngayDuKienKey}`

      if (!map.has(key)) {
        // Lấy item đầu tiên làm đại diện
        map.set(key, {
          representative: item,
          building_name: buildingName,
          ngay_du_kien: ngayDuKienKey,
          daysOverdue: item?.daysOverdue || 0,
        })
        return
      }

      // Nếu đã có, chỉ cập nhật nếu daysOverdue lớn hơn (giữ item có số ngày quá hạn lớn nhất)
      const agg = map.get(key)
      const newDays = item?.daysOverdue || 0
      if (newDays > (agg.daysOverdue || 0)) {
        agg.representative = item
        agg.daysOverdue = newDays
      }
    })

    return Array.from(map.values()).map((agg) => ({
      ...agg.representative,
      building_name: agg.building_name,
      ngay_du_kien: agg.ngay_du_kien,
      daysOverdue: agg.daysOverdue,
      // Giữ nguyên system_type_name của item đại diện, không gộp
      system_type_name: agg.representative?.system_type_name || '-',
    }))
  }, [overdueItems])

  const overdueStats = useMemo(() => {
    // Tính thống kê unique theo Tên công trình (building_name)
    // Nếu cùng một công trình có nhiều dòng quá hạn, lấy daysOverdue lớn nhất để phân loại
    const allItems = Array.isArray(overdueItems) ? overdueItems : []
    const byBuilding = new Map() // building_name -> max daysOverdue
    
    allItems.forEach((item) => {
      const name = String(item?.building_name || '').trim()
      if (!name) return
      const days = item?.daysOverdue || 0
      const prev = byBuilding.get(name)
      if (prev === undefined || days > prev) {
        byBuilding.set(name, days)
      }
    })

    let under7Days = 0
    let between7And30Days = 0
    let over30Days = 0

    byBuilding.forEach((days) => {
      const d = days || 0
      // "Quá hạn < 7 ngày" phải là d > 0 (đã quá hạn) và d <= 7
      if (d > 0 && d <= 7) {
        under7Days += 1
      } else if (d > 7 && d <= 30) {
        between7And30Days += 1
      } else if (d > 30) {
        over30Days += 1
      }
      // Bỏ qua d <= 0 (chưa quá hạn hoặc không hợp lệ)
    })

    return {
      total: byBuilding.size,
      under7Days,
      between7And30Days,
      over30Days,
    }
  }, [overdueItems])

  // Danh sách OVERDUE sau khi áp dụng filter theo card thống kê
  // Card thống kê đếm unique theo Tên công trình (building_name) - logic mới
  // Danh sách hiển thị phải hiển thị TẤT CẢ các hệ thống của các công trình đã được filter
  const overdueItemsFiltered = useMemo(() => {
    const allItems = Array.isArray(overdueItems) ? overdueItems : []
    
    // Bước 1: Tính thống kê unique theo Tên công trình (giống logic trong overdueStats)
    const byBuilding = new Map() // building_name -> max daysOverdue
    allItems.forEach((item) => {
      const name = String(item?.building_name || '').trim()
      if (!name) return
      const days = item?.daysOverdue || 0
      const prev = byBuilding.get(name)
      if (prev === undefined || days > prev) {
        byBuilding.set(name, days)
      }
    })
    
    // Bước 2: Lọc các công trình theo card thống kê
    const allowedBuildings = new Set()
    byBuilding.forEach((maxDays, buildingName) => {
      const d = maxDays || 0
      let shouldInclude = false
      
      switch (overdueStatsFilter) {
        case 'under7':
          // "Quá hạn < 7 ngày" phải là d > 0 (đã quá hạn) và d <= 7
          shouldInclude = d > 0 && d <= 7
          break
        case 'between7and30':
          shouldInclude = d > 7 && d <= 30
          break
        case 'over30':
          shouldInclude = d > 30
          break
        case 'all':
        default:
          shouldInclude = d > 0 // Chỉ lấy các công trình đã quá hạn
          break
      }
      
      if (shouldInclude) {
        allowedBuildings.add(buildingName)
      }
    })
    
    // Bước 3: Filter overdueItems để chỉ giữ lại các item của các công trình đã được filter
    return allItems.filter((item) => {
      const buildingName = String(item?.building_name || '').trim()
      return buildingName && allowedBuildings.has(buildingName)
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

  // Helper function để lấy buildings theo zone ID
  const getBuildingsByZoneId = (zoneId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []
    return getBuildingsByZone(buildingsTree, zoneId)
  }

  // Lấy batches của đợt hiện tại và áp dụng filter
  const currentBatches = useMemo(() => {
    let filtered = batchesByDot[activeBatchTab] || []
    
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
  }, [batchesByDot, activeBatchTab, batchFilters])

  // Reset page khi đổi đợt hoặc đổi bộ lọc (để tránh rơi vào trang trống sau khi lọc)
  useEffect(() => {
    setPlanPagination((p) => ({ ...p, current: 1 }))
  }, [
    activeBatchTab,
    batchFilters.category,
    batchFilters.zone,
    batchFilters.building,
    batchFilters.dot,
    batchFilters.trang_thai,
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
    // Mặc định sắp xếp theo tên cột Công trình (building_name) A–Z
    const sorted = [...currentBatches].sort((a, b) => {
      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })
    const start = (planPagination.current - 1) * planPagination.pageSize
    return sorted.slice(start, start + planPagination.pageSize)
  }, [currentBatches, planPagination.current, planPagination.pageSize])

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
    const { silent = false } = opts || {}
    if (batchesFetchingRef.current) return
    batchesFetchingRef.current = true
    try {
      const nowMs = Date.now()
      const cacheTTLms = 0 // Tắt cache client: ngày đợt phải khớp Task vừa tạo
      const cached = batchesCacheRef.current
      const canUseCache =
        cached &&
        cached.operatingYear === activeOperatingYear &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < cacheTTLms

      // Nếu có cache và là silent refresh => render ngay từ cache, không block UI
      if (canUseCache && silent) {
        setBatches(cached.data)
      }

      if (!silent) setLoading(true)
      const response = await api.get('/maintenance/plans/from_schedules/', {
        timeout: 90000,
        // cache_ttl=0: luôn lấy dữ liệu mới sau khi tạo Task định kỳ (tránh cache 2 phút)
        params: { operating_year: activeOperatingYear, cache_ttl: 0 },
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
      await fetchBatches()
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
      
      fetchBatches()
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
    setSelectedCategoryInModal(null)
    setSelectedZoneInModal(null)
    setSelectedBuildingInModal(null)
    setBuildingSystemTypes([])
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = async (record) => {
    setEditingSchedule(record)
    
    const buildingId = record.building || record.building_id
    
    // Find category and zone trực tiếp từ buildingsTree bằng buildingId (không cần building object)
    const categoryObj = buildingId ? findCategoryForBuilding(buildingsTree, buildingId) : null
    const categoryId = categoryObj ? (categoryObj.id ?? categoryObj) : null
    
    // Fallback: tìm category từ record.category_name
    let finalCategoryId = categoryId
    if (!finalCategoryId && record.category_name) {
      const categories = getCategories(buildingsTree)
      const foundCategory = categories.find(c => (c.name || '').trim() === (record.category_name || '').trim())
      if (foundCategory) {
        finalCategoryId = foundCategory.id
      }
    }
    
    // Zone: ưu tiên từ buildingsTree, fallback từ record.zone_name
    let zoneId = buildingId ? findZoneForBuilding(buildingsTree, buildingId) : null
    if (!zoneId && record.zone_name && finalCategoryId) {
      const zones = getZonesByCategory(buildingsTree, finalCategoryId)
      const foundZone = zones.find(z => (z.name || '').trim() === (record.zone_name || '').trim())
      if (foundZone) {
        zoneId = foundZone.id
      }
    }
    
    setSelectedCategoryInModal(finalCategoryId)
    setSelectedZoneInModal(zoneId)
    setSelectedBuildingInModal(buildingId)
    
    // Fetch building system types
    if (buildingId) {
      try {
        const response = await api.get(`/buildings/${buildingId}/`)
        const buildingData = response.data
        const systemTypes = buildingData?.system_types || []
        const formattedSystemTypes = systemTypes.map(st => ({
          id: st.id,
          name: st.name || st.code || 'Unknown',
          code: st.code || '',
        }))
        setBuildingSystemTypes(formattedSystemTypes)
      } catch (error) {
        console.error('Error fetching building system types in handleEdit:', error)
        setBuildingSystemTypes([])
      }
    } else {
      setBuildingSystemTypes([])
    }
    
    const systemTypeId = record.system_type ?? record.system_type_id ?? null
    
    // Mở modal - useEffect sẽ tự động set form values khi modal đã mở và state đã sẵn sàng
    setModalVisible(true)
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

  const handleSubmit = async (values) => {
    try {
      const lastMaintenanceStr = values.last_maintenance_date ? dayjs(values.last_maintenance_date).format('YYYY-MM-DD') : null
      const nextMaintenanceStr = values.next_maintenance_date ? dayjs(values.next_maintenance_date).format('YYYY-MM-DD') : null

      // Khi thêm mới: cho phép chọn nhiều hệ thống — mỗi hệ thống tạo 1 schedule
      const systemTypeIds = editingSchedule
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
        message.success(created === 1 ? 'Tạo mới thành công' : `Đã tạo ${created} công trình bảo trì`)
      }

      setModalVisible(false)
      setEditingSchedule(null)
      setSelectedCategoryInModal(null)
      setSelectedZoneInModal(null)
      setSelectedBuildingInModal(null)
      setBuildingSystemTypes([])
      form.resetFields()
      setBuildingsPagination(prev => ({ ...prev, current: 1 }))
      await refetchSchedules()
      await refetchAllBuildings()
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

  const handleSubmitCycle = async (values) => {
    try {
      const payload = {
        ten_chu_ky: values.ten_chu_ky,
        so_thang_moi_dot: parseInt(values.so_thang_moi_dot), // Đảm bảo là số nguyên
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
      
      setCycleModalVisible(false)
      setEditingCycle(null)
      cycleForm.resetFields()
      refetchCycles()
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
        (item.building_status === 'inactive' || item.status === 'not_started') ? 'Ngừng' : 'Đang hoạt động',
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
                <td>${(item.building_status === 'inactive' || item.status === 'not_started') ? 'Ngừng' : 'Đang hoạt động'}</td>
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

  // Sort chuẩn cho report tab "Bảo trì tới hạn":
  // 1) Tên công trình A-Z
  // 2) Ngày bắt đầu tăng dần
  const getSortedDueReportItems = () => {
    const list = Array.isArray(dueItems) ? [...dueItems] : []
    const getStartDate = (item) => item?.ngay_bat_dau || item?.ngay_du_kien || item?.ngay_bat_dau_dot_cu || null
    list.sort((a, b) => {
      const nameA = String(a?.building_name || '').toLowerCase()
      const nameB = String(b?.building_name || '').toLowerCase()
      const byName = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      if (byName !== 0) return byName

      const dateA = getStartDate(a)
      const dateB = getStartDate(b)
      const validA = dateA && dayjs(dateA).isValid()
      const validB = dateB && dayjs(dateB).isValid()
      if (validA && validB) return dayjs(dateA).valueOf() - dayjs(dateB).valueOf()
      if (validA) return -1
      if (validB) return 1
      return 0
    })
    return list
  }

  // Export functions for due/overdue items
  const handleExportDueExcel = () => {
    if (dueItems.length === 0) {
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
        'Còn lại (ngày)',
        'Trạng thái',
      ]

      const reportItems = getSortedDueReportItems()
      const rows = reportItems.map(item => [
        item.building_name || '',
        item.system_type_name || '',
        `Đợt ${item.so_thu_tu_dot}`,
        `${item.chu_ky_thang || item.cycle_months} tháng`,
        item.ngay_du_kien ? dayjs(item.ngay_du_kien).format('DD/MM/YYYY') : '-',
        item.daysUntil || 0,
        'Tới hạn',
      ])

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO DANH SÁCH BẢO TRÌ TỚI HẠN"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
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
    const exportItems = Array.isArray(overdueItemsFiltered) ? overdueItemsFiltered : []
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
    if (dueItems.length === 0) {
      message.warning('Không có dữ liệu để in')
      return
    }

    const reportItems = getSortedDueReportItems()
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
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
              <th>STT</th>
              <th>Tên công trình</th>
              <th>Hệ thống</th>
              <th>Đợt</th>
              <th>Ngày dự kiến</th>
              <th>Còn lại (ngày)</th>
            </tr>
          </thead>
          <tbody>
            ${reportItems.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>Đợt ${item.so_thu_tu_dot}</td>
                <td>${item.ngay_du_kien ? dayjs(item.ngay_du_kien).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.daysUntil || 0}</td>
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

  const handleExportDuePDF = async () => {
    if (dueItems.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const reportItems = getSortedDueReportItems()
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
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
              <th>STT</th>
              <th>Tên công trình</th>
              <th>Hệ thống</th>
              <th>Đợt</th>
              <th>Ngày bắt đầu</th>
              <th>Ngày kết thúc</th>
              <th>Còn lại (ngày)</th>
            </tr>
          </thead>
          <tbody>
            ${reportItems.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>Đợt ${item.so_thu_tu_dot}</td>
                <td>${item.ngay_bat_dau ? dayjs(item.ngay_bat_dau).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.ngay_ket_thuc ? dayjs(item.ngay_ket_thuc).format('DD/MM/YYYY') : '-'}</td>
                <td>${item.daysUntil || 0}</td>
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

  const handleExportOverduePDF = async () => {
    // Xuất theo đúng bộ lọc hiện tại (card thống kê + bộ lọc nâng cao)
    const exportItems = Array.isArray(overdueItemsFiltered) ? overdueItemsFiltered : []
    if (exportItems.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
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
  // Mặc định sắp xếp theo "Tên công trình" (A–Z), sau đó theo "Ngày bắt đầu" (tăng dần)
  const getSortedPlanBatchesForExport = () => {
    const arr = Array.isArray(currentBatches) ? [...currentBatches] : []
    arr.sort((a, b) => {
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
        'Kế hoạch thực hiện',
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
        item.id !== null && item.id !== undefined ? 'Đã lập kế hoạch' : 'Chưa lập kế hoạch',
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
              <th>Kế hoạch thực hiện</th>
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
                <td>${item.id !== null && item.id !== undefined ? 'Đã lập kế hoạch' : 'Chưa lập kế hoạch'}</td>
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
              <th>Kế hoạch thực hiện</th>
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
                <td>${item.id !== null && item.id !== undefined ? 'Đã lập kế hoạch' : 'Chưa lập kế hoạch'}</td>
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

  // Table columns for buildings list
  const buildingColumns = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      fixed: 'left',
      render: (_value, _record, index) => {
        const start = (buildingsPagination.current - 1) * buildingsPagination.pageSize
        return start + index + 1
      },
    },
    {
      title: 'Danh mục',
      dataIndex: 'category_name',
      key: 'category_name',
      width: 150,
      render: (text) => (
        <Space>
          <AppstoreOutlined style={{ color: '#722ed1' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Khu vực',
      dataIndex: 'zone_name',
      key: 'zone_name',
      width: 150,
      render: (text) => (
        <Space>
          <EnvironmentOutlined style={{ color: '#faad14' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Tên công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 200,
      defaultSortOrder: 'ascend', // Sắp xếp mặc định theo tên công trình (A-Z)
      sorter: (a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
      },
      render: (text) => (
        <Space>
          <HomeOutlined style={{ color: '#1890ff' }} />
          <span style={{ fontWeight: 500 }}>{text}</span>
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
          <span>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Chu kỳ',
      dataIndex: 'cycle_months',
      key: 'cycle_months',
      width: 120,
      render: (months) => {
        const cycle = cycles.find(c => c.so_thang_moi_dot === months)
        return (
          <Space direction="vertical" size="small">
            <Tag color="blue">{months} tháng</Tag>
            {cycle && (
              <span style={{ fontSize: 11, color: '#999' }}>
                {cycle.so_dot_trong_nam} đợt/năm
              </span>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Ngày bắt đầu HĐ',
      dataIndex: 'last_maintenance_date',
      key: 'last_maintenance_date',
      width: 150,
      render: (date) => {
        if (!date) {
          return <span style={{ color: '#999' }}>Chưa có</span>
        }
        return (
          <Space>
            <CheckCircleOutlined style={{ color: '#52c41a' }} />
            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
          </Space>
        )
      },
    },
    {
      title: 'Ngày hết hạn HĐ',
      dataIndex: 'next_maintenance_date',
      key: 'next_maintenance_date',
      width: 150,
      render: (date) => {
        if (!date) return '-'
        const daysUntil = dayjs(date).diff(dayjs(), 'days')
        const isOverdue = daysUntil < 0
        const isUrgent = daysUntil <= 7 && daysUntil >= 0
        
        return (
          <Space direction="vertical" size="small">
            <Space>
              <CalendarOutlined style={{ color: '#1890ff' }} />
              <span>{dayjs(date).format('DD/MM/YYYY')}</span>
            </Space>
            {isOverdue && (
              <Tag color="error" size="small">Quá hạn {Math.abs(daysUntil)} ngày</Tag>
            )}
            {isUrgent && !isOverdue && (
              <Tag color="warning" size="small">Còn {daysUntil} ngày</Tag>
            )}
          </Space>
        )
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (status, record) => {
        const buildingStatus = record.building_status || record.building?.status || 'active'
        const isActive = buildingStatus === 'active'
        
        return (
          <Tag color={isActive ? 'success' : 'default'}>
            {isActive ? 'Đang hoạt động' : 'Ngừng'}
          </Tag>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      fixed: 'right',
      width: 80,
      render: (_, record) => (
        <Space>
          <Tooltip title="Sửa">
            <Button
              type="link"
              icon={<EditOutlined />}
              onClick={() => handleEdit(record)}
            />
          </Tooltip>
        </Space>
      ),
    },
  ]

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Header */}
      <div
        className="fade-in"
        style={{
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          padding: '24px 32px',
          borderRadius: 16,
          marginBottom: 24,
          boxShadow: '0 8px 32px rgba(102, 126, 234, 0.3)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -50,
            right: -50,
            width: 200,
            height: 200,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(40px)',
            animation: 'float 6s ease-in-out infinite',
          }}
        />
        <Row justify="space-between" align="middle" style={{ position: 'relative', zIndex: 1 }} gutter={16}>
          <Col>
            <h1 style={{ 
              color: '#fff', 
              margin: 0, 
              fontSize: 24, 
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}>
              <ToolOutlined className="pulse" />
              Quản lý Bảo trì
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Lịch bảo trì và quản lý công trình bảo trì
            </p>
          </Col>
          <Col>
            <Space>
              {activeTab === TAB_KEYS.BUILDINGS && (
                <>
                  <Button
                    className="export-button-hover"
                    icon={<PrinterOutlined />}
                    onClick={handlePrint}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    In
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FileExcelOutlined />}
                    onClick={handleExportExcel}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FilePdfOutlined />}
                    onClick={handleExportPDF}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
              {activeTab === TAB_KEYS.PLAN && (
                <>
                  <Button
                    className="export-button-hover"
                    icon={<PrinterOutlined />}
                    onClick={handlePrintPlan}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    In
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FileExcelOutlined />}
                    onClick={handleExportPlanExcel}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FilePdfOutlined />}
                    onClick={handleExportPlanPDF}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
              {activeTab === TAB_KEYS.DUE && (
                <>
                  <Button
                    className="export-button-hover"
                    icon={<PrinterOutlined />}
                    onClick={handlePrintDue}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    In
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FileExcelOutlined />}
                    onClick={handleExportDueExcel}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FilePdfOutlined />}
                    onClick={handleExportDuePDF}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
              {activeTab === TAB_KEYS.OVERDUE && (
                <>
                  <Button
                    className="export-button-hover"
                    icon={<PrinterOutlined />}
                    onClick={handleExportOverduePDF}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    In
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FileExcelOutlined />}
                    onClick={handleExportOverdueExcel}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="export-button-hover"
                    icon={<FilePdfOutlined />}
                    onClick={handleExportOverduePDF}
                    loading={exportLoading}
                    style={{
                      background: 'rgba(255,255,255,0.2)',
                      border: 'none',
                      color: '#fff',
                      fontWeight: 600,
                    }}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
            </Space>
          </Col>
        </Row>
      </div>

      {/* Tabs */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs
          activeKey={activeTab}
          onChange={(key) => {
            setActiveTab(key)
            // Update URL query parameter
            setSearchParams({ tab: key })
          }}
          items={[
            {
              key: TAB_KEYS.BUILDINGS,
              label: (
                <Space>
                  <HomeOutlined />
                  <span>Danh sách công trình bảo trì</span>
                  {/* Tổng thống kê: đếm UNIQUE theo Tên công trình */}
                  <Badge count={uniqueBuildingsCount} overflowCount={999999} style={{ backgroundColor: '#1890ff' }} />
                </Space>
              ),
              children: (
                <>
                  {/* Bộ lọc + Actions - Tab Danh sách công trình bảo trì */}
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Space wrap size="middle">
                      <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm vận hành:</span>
                      <Select
                        value={activeOperatingYear}
                        onChange={(year) => setActiveOperatingYear(year)}
                        style={{ minWidth: 130 }}
                        placeholder="Chọn năm"
                        options={(() => {
                          const currentYear = dayjs().year()
                          const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                          const fallbackRange = Array.from({ length: 8 }, (_, i) => currentYear - 5 + i)
                          const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
                            (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                          )
                          return merged.sort((a, b) => b - a).map((y) => ({ value: y, label: `Năm ${y}` }))
                        })()}
                      />
                      <Button
                        icon={<FilterOutlined />}
                        onClick={() => setFilterVisible(!filterVisible)}
                      >
                        Bộ lọc
                      </Button>
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => refetchSchedules()}
                      >
                        Làm mới
                      </Button>
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={handleCreate}
                      >
                        Thêm công trình bảo trì
                      </Button>
                      {selectedRowKeys.length > 0 && (
                        <Popconfirm
                          title="Xác nhận xóa"
                          description={`Bạn có chắc chắn muốn xóa ${selectedRowKeys.length} công trình bảo trì đã chọn?`}
                          onConfirm={handleDeleteSelected}
                          okText="Xóa"
                          okType="danger"
                          cancelText="Hủy"
                        >
                          <Button
                            danger
                            icon={<DeleteOutlined />}
                            loading={loading}
                          >
                            Xóa đã chọn ({selectedRowKeys.length})
                          </Button>
                        </Popconfirm>
                      )}
                    </Space>
                  </div>

                  {filterVisible && (
                  <Card
                    size="small"
                    className="fade-in glass filter-row-horizontal"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      backgroundColor: '#f5f5f5',
                    }}
                  >
                    <Row gutter={[12, 12]} align="middle">
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Danh mục</div>
                        <Select
                          placeholder="Chọn danh mục"
                          value={filters.category}
                          onChange={(value) => handleFilterChange('category', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {getCategoriesList().map(category => (
                            <Select.Option key={category.id} value={category.id} label={category.name}>
                              {category.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={filters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={filters.zone}
                          onChange={(value) => handleFilterChange('zone', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {getZonesList().map(zone => (
                            <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          mode="multiple"
                          placeholder={filters.zone ? "Chọn công trình (1 hoặc nhiều)" : filters.category ? "Chọn công trình trong danh mục" : "Chọn công trình (1 hoặc nhiều)"}
                          value={Array.isArray(filters.building) ? filters.building : (filters.building ? [filters.building] : [])}
                          onChange={(value) => handleFilterChange('building', value || [])}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                          maxTagCount="responsive"
                        >
                          {(() => {
                            // Logic cascade: Danh mục → Khu vực → Công trình
                            let buildingsToShow = []
                            
                            if (filters.zone) {
                              // Nếu đã chọn khu vực, hiển thị các công trình trong khu vực đó
                              // getBuildingsByZoneId đã filter buildings rồi, không cần filter lại
                              buildingsToShow = getBuildingsByZoneId(filters.zone)
                              console.log('[Maintenance] Filter by zone:', {
                                zoneId: filters.zone,
                                buildingsFound: buildingsToShow.length,
                                buildings: buildingsToShow.map(b => ({ id: b.id, name: b.name }))
                              })
                            } else if (filters.category) {
                              // Nếu chỉ chọn danh mục (chưa chọn khu vực), hiển thị tất cả công trình trong danh mục đó
                              const categoryBuildings = getBuildingsByCategory(buildingsTree, filters.category)
                              // getBuildingsByCategory đã filter buildings rồi
                              buildingsToShow = categoryBuildings
                              console.log('[Maintenance] Filter by category:', {
                                categoryId: filters.category,
                                buildingsFound: buildingsToShow.length
                              })
                            } else {
                              // Nếu không chọn gì, hiển thị tất cả công trình
                              buildingsToShow = allBuildings || []
                            }
                            
                            // Debug log để kiểm tra
                            if (filters.zone && buildingsToShow.length === 0) {
                              console.warn('[Maintenance] No buildings found for zone:', {
                                zoneId: filters.zone,
                                zoneBuildings: getBuildingsByZoneId(filters.zone),
                                buildingsTreeAvailable: !!buildingsTree,
                                buildingsTreeLength: buildingsTree?.length
                              })
                            }
                            
                            return buildingsToShow.map(building => {
                              if (!building || !building.id) {
                                console.warn('[Maintenance] Invalid building:', building)
                                return null
                              }
                              return (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              )
                            }).filter(Boolean)
                          })()}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          mode="multiple"
                          placeholder="Chọn hệ thống (1 hoặc nhiều)"
                          value={Array.isArray(filters.system_type) ? filters.system_type : (filters.system_type ? [filters.system_type] : [])}
                          onChange={(values) => handleFilterChange('system_type', values || [])}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                          maxTagCount="responsive"
                        >
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id} label={st.name}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col xs={24} sm={12} md={8} lg={0} flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Chu kỳ</div>
                        <Select
                          placeholder="Chọn chu kỳ"
                          value={filters.cycle_months}
                          onChange={(value) => handleFilterChange('cycle_months', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {cycles.map(cycle => (
                            <Select.Option key={cycle.id} value={cycle.so_thang_moi_dot} label={cycle.ten_chu_ky}>
                              {cycle.ten_chu_ky}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Trạng thái</div>
                        <Select
                          placeholder="Chọn trạng thái"
                          value={filters.status}
                          onChange={(value) => handleFilterChange('status', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          <Select.Option value="active" label="Đang hoạt động">Đang hoạt động</Select.Option>
                          <Select.Option value="inactive" label="Ngừng">Ngừng</Select.Option>
                        </Select>
                      </Col>
                      <Col xs={24} sm={12} md={8} lg={0} flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={handleResetFilters} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}

                  {/* Table */}
                  <Table
                    columns={buildingColumns}
                    dataSource={paginatedSchedules}
                    rowKey="id"
                    loading={loading}
                    rowSelection={{
                      selectedRowKeys,
                      onChange: (selectedKeys) => {
                        setSelectedRowKeys(selectedKeys)
                      },
                      onSelectAll: (selected, selectedRows, changeRows) => {
                        // Chỉ chọn các dòng trong trang hiện tại
                        if (selected) {
                          // Khi chọn tất cả, changeRows chứa các dòng được thêm vào
                          const currentPageIds = changeRows.map(item => item.id)
                          setSelectedRowKeys(prev => {
                            const newKeys = [...prev]
                            currentPageIds.forEach(id => {
                              if (!newKeys.includes(id)) {
                                newKeys.push(id)
                              }
                            })
                            return newKeys
                          })
                        } else {
                          // Khi bỏ chọn tất cả, changeRows chứa các dòng bị loại bỏ
                          const currentPageIds = changeRows.map(item => item.id)
                          setSelectedRowKeys(prev => prev.filter(id => !currentPageIds.includes(id)))
                        }
                      },
                      getCheckboxProps: (record) => ({
                        name: record.building_name,
                      }),
                    }}
                    pagination={false}
                    scroll={{ 
                      x: 1000,
                      y: 'calc(100vh - 400px)',
                      scrollToFirstRowOnChange: true
                    }}
                    sticky={{ 
                      offsetHeader: 64 
                    }}
                    defaultSortOrder="ascend" // Sắp xếp mặc định theo cột đầu tiên (Tên công trình)
                  />
                  {/* Thanh phân trang tùy chỉnh */}
                  {schedules.length > 0 && (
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
                        {(buildingsPagination.current - 1) * buildingsPagination.pageSize + 1}-{Math.min(
                          buildingsPagination.current * buildingsPagination.pageSize,
                          schedules.length
                        )} của {uniqueBuildingsCount} công trình
                      </span>
                      <Space>
                        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                        <Select
                          value={buildingsPagination.pageSize}
                          onChange={(size) => {
                            setBuildingsPagination({ current: 1, pageSize: Number(size) })
                          }}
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
                          disabled={buildingsPagination.current <= 1}
                          onClick={() => setBuildingsPagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <span style={{ fontSize: 14 }}>
                          Trang {buildingsPagination.current} / {Math.max(1, Math.ceil(schedules.length / buildingsPagination.pageSize))}
                        </span>
                        <Button
                          size="small"
                          disabled={buildingsPagination.current >= Math.ceil(schedules.length / buildingsPagination.pageSize)}
                          onClick={() => setBuildingsPagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                  )}
                </>
              ),
            },
            {
              key: TAB_KEYS.PLAN,
              label: (
                <Space>
                  <CalendarOutlined />
                  <span>Đợt bảo trì</span>
                  <Badge count={planStatsForCurrentDotFiltered.total} overflowCount={999999} style={{ backgroundColor: '#52c41a' }} />
                </Space>
              ),
              children: (
                <>
                  {/* Statistics Cards - Theo đợt hiện tại (Real-time) */}
                  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #52c41a',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() =>
                          setBatchFilters((prev) => ({
                            ...prev,
                            trang_thai: null, // Tổng = bỏ lọc trạng thái
                          }))
                        }
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(82, 196, 26, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Tổng đợt ${activeBatchTab}`}
                          value={planStatsForCurrentDotFiltered.total}
                          valueStyle={{ color: '#52c41a', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #1890ff',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() =>
                          setBatchFilters((prev) => ({
                            ...prev,
                            trang_thai: prev.trang_thai === 'done' ? null : 'done',
                          }))
                        }
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(24, 144, 255, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Đã xong đợt ${activeBatchTab}`}
                          value={planStatsForCurrentDotFiltered.done}
                          valueStyle={{ color: '#1890ff', fontSize: 24 }}
                          prefix={<CheckCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #faad14',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() =>
                          setBatchFilters((prev) => ({
                            ...prev,
                            trang_thai: prev.trang_thai === 'in_progress' ? null : 'in_progress',
                          }))
                        }
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Đang làm đợt ${activeBatchTab}`}
                          value={planStatsForCurrentDotFiltered.inProgress}
                          valueStyle={{ color: '#faad14', fontSize: 24 }}
                          prefix={<ClockCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #d9d9d9',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #f5f5f5 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() =>
                          setBatchFilters((prev) => ({
                            ...prev,
                            trang_thai: prev.trang_thai === 'planned' ? null : 'planned',
                          }))
                        }
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,0.2)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Chưa làm đợt ${activeBatchTab}`}
                          value={planStatsForCurrentDotFiltered.planned}
                          valueStyle={{ color: '#999', fontSize: 24 }}
                          prefix={<CalendarOutlined />}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Bộ lọc + Actions - Tab Kế hoạch bảo trì */}
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Space wrap size="middle">
                      <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm vận hành:</span>
                      <Select
                        value={activeOperatingYear}
                        onChange={(year) => setActiveOperatingYear(year)}
                        style={{ minWidth: 130 }}
                        placeholder="Chọn năm"
                        options={(() => {
                          const currentYear = dayjs().year()
                          const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                          const fallbackRange = Array.from({ length: 8 }, (_, i) => currentYear - 5 + i)
                          const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
                            (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                          )
                          return merged.sort((a, b) => b - a).map((y) => ({ value: y, label: `Năm ${y}` }))
                        })()}
                      />
                      <Button
                        icon={<FilterOutlined />}
                        onClick={() => setFilterVisible(!filterVisible)}
                      >
                        Bộ lọc
                      </Button>
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => { refetchPlanItems(); refetchCycles(); fetchBatches(); }}
                      >
                        Làm mới
                      </Button>
                    </Space>
                  </div>

                  {filterVisible && (
                  <Card
                    size="small"
                    className="fade-in glass filter-row-horizontal"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      backgroundColor: '#f5f5f5',
                    }}
                  >
                    <Row gutter={[12, 12]} align="middle">
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Danh mục</div>
                        <Select
                          placeholder="Chọn danh mục"
                          value={batchFilters.category}
                          onChange={(value) => setBatchFilters(prev => ({ 
                            ...prev, 
                            category: value === 'all' ? undefined : value,
                            zone: null,
                            building: null 
                          }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {buildingsTree && Array.isArray(buildingsTree) && getCategoriesList().length > 0 ? (
                            getCategoriesList().map(category => (
                              <Select.Option key={category.id} value={category.id} label={category.name}>
                                {category.name || category.label || `Danh mục ${category.id}`}
                            </Select.Option>
                            ))
                          ) : null}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={batchFilters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={batchFilters.zone}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, zone: value === 'all' ? null : value, building: null }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {getZonesListForBatch().map(zone => (
                            <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          placeholder="Chọn công trình"
                          value={batchFilters.building}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, building: value === 'all' ? null : value }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {batchFilters.zone
                            ? getBuildingsByZoneId(batchFilters.zone).map(building => (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : batchFilters.category
                            ? getBuildingsByCategory(buildingsTree, batchFilters.category).map(building => (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : (allBuildings || []).map(building => (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          mode="multiple"
                          placeholder="Chọn 1 hoặc nhiều hệ thống"
                          value={batchFilters.system_type}
                          onChange={(values) =>
                            setBatchFilters(prev => ({
                              ...prev,
                              system_type: Array.isArray(values) ? values : [],
                            }))
                          }
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id} label={st.name}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Đợt</div>
                        <Select
                          placeholder="Chọn đợt"
                          value={batchFilters.dot}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, dot: value === 'all' ? null : value }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {batchDots.map(dot => (
                            <Select.Option key={dot} value={dot} label={`Đợt ${dot}`}>
                              Đợt {dot}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Trạng thái</div>
                        <Select
                          placeholder="Chọn trạng thái"
                          value={batchFilters.trang_thai}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, trang_thai: value === 'all' ? null : value }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          <Select.Option value="planned" label="Chưa làm">Chưa làm</Select.Option>
                          <Select.Option value="in_progress" label="Đang làm">Đang làm</Select.Option>
                          <Select.Option value="done" label="Đã xong">Đã xong</Select.Option>
                        </Select>
                      </Col>
                      <Col flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={() => {
                          setBatchFilters({
                            category: null,
                            zone: null,
                            building: null,
                            system_type: null,
                            dot: null,
                            trang_thai: null,
                            search: '',
                          })
                        }} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}


                  {/* Tabs cho từng đợt */}
                  {batchDots.length > 0 ? (
                    <Card
                      className="fade-in glass"
                      style={{
                        borderRadius: 16,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      }}
                    >
                      <Tabs
                        activeKey={String(activeBatchTab)}
                        onChange={(key) => setActiveBatchTab(Number(key))}
                        items={batchDots.map(dot => ({
                          key: String(dot),
                          label: (
                            <Space>
                              <span>Đợt {dot}</span>
                                <Badge count={uniqueBuildingsCountByDot[dot] || 0} overflowCount={999999} style={{ backgroundColor: '#52c41a' }} />
                            </Space>
                          ),
                          children: (
                            <>
                              {/* Table cho đợt hiện tại */}
                              {currentBatches.length > 0 ? (
                                <>
                                <Table
                                  columns={[
                                    {
                                      title: 'STT',
                                      key: 'stt',
                                      width: 60,
                                      fixed: 'left',
                                      render: (_value, _record, index) => {
                                        const start = (planPagination.current - 1) * planPagination.pageSize
                                        return start + index + 1
                                      },
                                    },
                                    {
                                      title: 'Danh mục',
                                      dataIndex: 'category_name',
                                      key: 'category_name',
                                      width: 150,
                                      render: (text, record) => {
                                        // Nếu không có category_name trong record, tìm từ buildingsTree
                                        let categoryName = text
                                        if (!categoryName && record.building_id && buildingsTree) {
                                          const category = findCategoryForBuilding(buildingsTree, record.building_id)
                                          categoryName = category?.name || null
                                        }
                                        return (
                                        <Space>
                                          <AppstoreOutlined style={{ color: '#722ed1' }} />
                                            <span>{categoryName || '-'}</span>
                                        </Space>
                                        )
                                      },
                                    },
                                    {
                                      title: 'Khu vực',
                                      dataIndex: 'zone_name',
                                      key: 'zone_name',
                                      width: 150,
                                      render: (text) => (
                                        <Space>
                                          <EnvironmentOutlined style={{ color: '#1890ff' }} />
                                          <span>{text || '-'}</span>
                                        </Space>
                                      ),
                                    },
                                    {
                                      title: 'Công trình',
                                      dataIndex: 'building_name',
                                      key: 'building_name',
                                      width: 200,
                                      sorter: (a, b) => {
                                        const nameA = String(a?.building_name || '').toLowerCase()
                                        const nameB = String(b?.building_name || '').toLowerCase()
                                        return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
                                      },
                                      sortDirections: ['ascend', 'descend'],
                                      defaultSortOrder: 'ascend',
                                      render: (text) => (
                                        <Space>
                                          <HomeOutlined style={{ color: '#1890ff' }} />
                                          <span style={{ fontWeight: 500 }}>{text}</span>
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
                                          <span>{text}</span>
                                        </Space>
                                      ),
                                    },
                                    {
                                      title: 'Ngày bắt đầu',
                                      dataIndex: 'ngay_bat_dau',
                                      key: 'ngay_bat_dau',
                                      width: 150,
                                      sorter: (a, b) => {
                                        if (!a.ngay_bat_dau && !b.ngay_bat_dau) return 0
                                        if (!a.ngay_bat_dau) return 1
                                        if (!b.ngay_bat_dau) return -1
                                        return dayjs(a.ngay_bat_dau).unix() - dayjs(b.ngay_bat_dau).unix()
                                      },
                                      render: (date) => {
                                        if (!date) return '-'
                                        return (
                                          <Space>
                                            <CalendarOutlined style={{ color: '#1890ff' }} />
                                            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                                          </Space>
                                        )
                                      },
                                    },
                                    {
                                      title: 'Ngày kết thúc',
                                      dataIndex: 'ngay_ket_thuc',
                                      key: 'ngay_ket_thuc',
                                      width: 150,
                                      render: (date) => {
                                        if (!date) return '-'
                                        return (
                                          <Space>
                                            <CalendarOutlined style={{ color: '#52c41a' }} />
                                            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                                          </Space>
                                        )
                                      },
                                    },
                                    {
                                      title: 'Kế hoạch thực hiện',
                                      key: 'execution_plan',
                                      width: 200,
                                      render: (_, record) => {
                                        const hasPlan = record.id !== null && record.id !== undefined
                                        return (
                                          <Space>
                                            {hasPlan ? (
                                              <>
                                                <Tag color="green">Đã lập kế hoạch</Tag>
                                                <Button
                                                  type="link"
                                                  size="small"
                                                  icon={<EditOutlined />}
                                                  onClick={() => handleEditBatch(record)}
                                                >
                                                  Sửa
                                                </Button>
                                              </>
                                            ) : (
                                              <Button
                                                type="primary"
                                                size="small"
                                                icon={<PlusOutlined />}
                                                onClick={() => handleEditBatch(record)}
                                              >
                                                Lập kế hoạch
                                              </Button>
                                            )}
                                          </Space>
                                        )
                                      },
                                    },
                                    {
                                      title: 'Trạng thái',
                                      dataIndex: 'trang_thai',
                                      key: 'trang_thai',
                                      width: 150,
                                      render: (status) => {
                                        const statusMap = {
                                          planned: { color: 'default', text: 'Chưa làm' },
                                          in_progress: { color: 'processing', text: 'Đang làm' },
                                          done: { color: 'success', text: 'Đã xong' },
                                        }
                                        const currentStatus = status || 'planned'
                                        const statusInfo = statusMap[currentStatus] || { color: 'default', text: currentStatus }
                                        
                                        return (
                                          <Tag color={statusInfo.color}>
                                            {statusInfo.text}
                                          </Tag>
                                        )
                                      },
                                    },
                                  ]}
                                  dataSource={paginatedCurrentBatches}
                                  rowKey={(record) => `${record.schedule_id}-${record.so_thu_tu_dot}`}
                                  loading={loading}
                                  pagination={false}
                                  scroll={{ 
                                    x: 1200,
                                    y: 'calc(100vh - 400px)',
                                    scrollToFirstRowOnChange: true
                                  }}
                                  sticky={{ 
                                    offsetHeader: 64 
                                  }}
                                />
                                {/* Thanh phân trang tùy chỉnh cho tab Kế hoạch */}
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
                                    {(planPagination.current - 1) * planPagination.pageSize + 1}-{Math.min(
                                      planPagination.current * planPagination.pageSize,
                                      currentBatches.length
                                    )} của {currentBatches.length} công trình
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
                              ) : (
                                <Empty description={`Chưa có công trình nào trong Đợt ${dot}`} image={Empty.PRESENTED_IMAGE_SIMPLE} />
                              )}
                            </>
                          ),
                        }))}
                      />
                    </Card>
                  ) : (
                    <Empty description="Chưa có đợt bảo trì nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </>
              ),
            },
            {
              key: TAB_KEYS.DUE,
              label: (
                <Space>
                  <WarningOutlined />
                  <span>Bảo trì tới hạn</span>
                  <Badge count={dueStats.total} overflowCount={999999} style={{ backgroundColor: '#faad14' }} />
                </Space>
              ),
              children: (
                <>
                  {/* Statistics Cards */}
                  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #faad14',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Tổng tới hạn"
                          value={dueStats.total}
                          valueStyle={{ color: '#faad14', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff4d4f',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => setDueStatsFilter((prev) => (prev === 'in7' ? 'all' : 'in7'))}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 77, 79, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Trong 7 ngày"
                          value={dueStats.in7Days}
                          valueStyle={{ color: '#ff4d4f', fontSize: 24 }}
                          prefix={<WarningOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff7a45',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff7a4515 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => setDueStatsFilter((prev) => (prev === 'in14' ? 'all' : 'in14'))}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 122, 69, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Trong 14 ngày"
                          value={dueStats.in14Days}
                          valueStyle={{ color: '#ff7a45', fontSize: 24 }}
                          prefix={<WarningOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #faad14',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => setDueStatsFilter((prev) => (prev === 'in20' ? 'all' : 'in20'))}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Trong 20 ngày"
                          value={dueStats.in20Days}
                          valueStyle={{ color: '#faad14', fontSize: 24 }}
                          prefix={<WarningOutlined />}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Bộ lọc + Actions - Tab Bảo trì tới hạn */}
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Space>
                      <Button
                        icon={<FilterOutlined />}
                        onClick={() => setFilterVisible(!filterVisible)}
                      >
                        Bộ lọc
                      </Button>
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => { refetchSchedules(); refetchCycles(); }}
                      >
                        Làm mới
                      </Button>
                    </Space>
                  </div>

                  {filterVisible && (
                  <Card
                    size="small"
                    className="fade-in glass filter-row-horizontal"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      backgroundColor: '#f5f5f5',
                    }}
                  >
                    <Row gutter={[12, 12]} align="middle">
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Danh mục</div>
                        <Select
                          placeholder="Chọn danh mục"
                          value={dueFilters.category}
                          onChange={(value) => handleDueFilterChange('category', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getCategoriesList().map(category => (
                            <Select.Option key={category.id} value={category.id}>
                              {category.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={dueFilters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={dueFilters.zone}
                          onChange={(value) => handleDueFilterChange('zone', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getZonesListForDue().map(zone => (
                            <Select.Option key={zone.id} value={zone.id}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          placeholder="Chọn công trình"
                          value={dueFilters.building}
                          onChange={(value) => handleDueFilterChange('building', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {dueFilters.zone
                            ? getBuildingsByZoneId(dueFilters.zone).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : dueFilters.category
                            ? getBuildingsByCategory(buildingsTree, dueFilters.category).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : (allBuildings || []).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          placeholder="Chọn hệ thống"
                          value={dueFilters.system_type}
                          onChange={(value) => handleDueFilterChange('system_type', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={handleResetDueFilters} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}


                  {/* Table */}
                  {dueItemsFiltered.length > 0 ? (
                    <>
                    <Table
                                  columns={[
                                    {
                                      title: 'STT',
                                      key: 'stt',
                                      width: 60,
                                      fixed: 'left',
                                      render: (_value, _record, index) => {
                                        const start = (duePagination.current - 1) * duePagination.pageSize
                                        return start + index + 1
                                      },
                                    },
                                    {
                                      title: 'Danh mục',
                                      dataIndex: 'category_name',
                                      key: 'category_name',
                                      width: 150,
                                      render: (text) => (
                                        <Space>
                                          <AppstoreOutlined style={{ color: '#722ed1' }} />
                                          <span>{text || '-'}</span>
                                        </Space>
                                      ),
                                    },
                                    {
                                      title: 'Khu vực',
                                      dataIndex: 'zone_name',
                                      key: 'zone_name',
                                      width: 150,
                                      render: (text) => (
                                        <Space>
                                          <EnvironmentOutlined style={{ color: '#1890ff' }} />
                                          <span>{text || '-'}</span>
                                        </Space>
                                      ),
                                    },
                                    {
                                      title: 'Công trình',
                                      dataIndex: 'building_name',
                                      key: 'building_name',
                                      width: 200,
                                      render: (text) => (
                                        <Space>
                                          <HomeOutlined style={{ color: '#1890ff' }} />
                                          <span style={{ fontWeight: 500 }}>{text}</span>
                                        </Space>
                                      ),
                                    },
                                    {
                                      title: 'Ngày bảo trì (Đợt cũ)',
                                      dataIndex: 'ngay_bat_dau_dot_cu',
                                      key: 'ngay_bat_dau_dot_cu',
                                      width: 180,
                          render: (date) => {
                            if (!date) return '-'
                            return (
                              <Space>
                                <CalendarOutlined style={{ color: '#1890ff' }} />
                                <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                              </Space>
                            )
                          },
                        },
                        {
                                      title: 'Ngày đến hạn (Đợt tiếp theo)',
                                      dataIndex: 'ngay_toi_han',
                                      key: 'ngay_toi_han',
                                      width: 200,
                                      render: (date, record) => {
                                        if (!date) {
                                          // Fallback: tính từ ngay_bat_dau_dot_cu nếu có
                                          if (record.ngay_bat_dau_dot_cu) {
                                            const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
                                            const dueDate = dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month')
                            return (
                              <Space>
                                                <CalendarOutlined style={{ color: '#faad14' }} />
                                                <span>{dueDate.format('DD/MM/YYYY')}</span>
                              </Space>
                            )
                                          }
                                          return '-'
                                        }
                            return (
                                          <Space>
                                            <CalendarOutlined style={{ color: '#faad14' }} />
                                            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                                            {record.daysUntil !== undefined && (
                                              <Tag color={record.daysUntil <= 7 ? 'error' : record.daysUntil <= 15 ? 'warning' : 'default'}>
                                                Còn {record.daysUntil} ngày
                              </Tag>
                                )}
                              </Space>
                            )
                          },
                        },
                                    {
                                      title: 'Hệ thống',
                                      dataIndex: 'system_type_name',
                                      key: 'system_type_name',
                                      width: 150,
                                      render: (text) => (
                                        <Space>
                                          <ToolOutlined style={{ color: '#722ed1' }} />
                                          <span>{text}</span>
                                        </Space>
                          ),
                        },
                      ]}
                      dataSource={paginatedDueItems}
                      rowKey={(record) => `${record.building_id || record.building_name}-${record.ngay_toi_han || record.dueDate || ''}`}
                      loading={loading}
                      pagination={false}
                      scroll={{ 
                        x: 1000,
                        y: 'calc(100vh - 400px)',
                        scrollToFirstRowOnChange: true
                      }}
                      sticky={{ 
                        offsetHeader: 64 
                      }}
                      onRow={(record) => ({
                        onClick: () => handleViewDetail(record),
                        style: { cursor: 'pointer' },
                      })}
                    />
                    {/* Thanh phân trang tùy chỉnh cho tab Bảo trì tới hạn */}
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
                        {(duePagination.current - 1) * duePagination.pageSize + 1}-{Math.min(
                          duePagination.current * duePagination.pageSize,
                          dueItemsFiltered.length
                        )} của {dueItemsFiltered.length} đợt tới hạn
                      </span>
                      <Space>
                        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                        <Select
                          value={duePagination.pageSize}
                          onChange={(size) => setDuePagination({ current: 1, pageSize: Number(size) })}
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
                          disabled={duePagination.current <= 1}
                          onClick={() => setDuePagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <span style={{ fontSize: 14 }}>
                          Trang {duePagination.current} / {Math.max(1, Math.ceil(dueItemsFiltered.length / duePagination.pageSize))}
                        </span>
                        <Button
                          size="small"
                          disabled={duePagination.current >= Math.ceil(dueItemsFiltered.length / duePagination.pageSize)}
                          onClick={() => setDuePagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                    </>
                  ) : (
                    <Empty
                      description={
                        dueStatsFilter === 'all'
                          ? 'Không có đợt bảo trì nào tới hạn'
                          : 'Không có đợt bảo trì nào phù hợp bộ lọc'
                      }
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                    />
                  )}
                </>
              ),
            },
            {
              key: TAB_KEYS.OVERDUE,
              label: (
                <Space>
                  <ExclamationCircleOutlined />
                  <span>Bảo trì quá hạn</span>
                  <Badge count={overdueStats.total} overflowCount={999999} style={{ backgroundColor: '#ff4d4f' }} />
                </Space>
              ),
              children: (
                <>
                  {/* Statistics Cards */}
                  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff4d4f',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'all' ? 'all' : 'all'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 77, 79, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Tổng quá hạn"
                          value={overdueStats.total}
                          valueStyle={{ color: '#ff4d4f', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff7875',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff787515 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'under7' ? 'all' : 'under7'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 120, 117, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Quá hạn < 7 ngày"
                          value={overdueStats.under7Days}
                          valueStyle={{ color: '#ff7875', fontSize: 24 }}
                          prefix={<ExclamationCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff4d4f',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'between7and30' ? 'all' : 'between7and30'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 77, 79, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Quá hạn 7-30 ngày"
                          value={overdueStats.between7And30Days}
                          valueStyle={{ color: '#ff4d4f', fontSize: 24 }}
                          prefix={<ExclamationCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #cf1322',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #cf132215 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'over30' ? 'all' : 'over30'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(207, 19, 34, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Quá hạn > 30 ngày"
                          value={overdueStats.over30Days}
                          valueStyle={{ color: '#cf1322', fontSize: 24 }}
                          prefix={<ExclamationCircleOutlined />}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Bộ lọc + Actions - Tab Bảo trì quá hạn */}
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Space>
                      <Button
                        icon={<FilterOutlined />}
                        onClick={() => setFilterVisible(!filterVisible)}
                      >
                        Bộ lọc
                      </Button>
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => { refetchSchedules(); refetchCycles(); }}
                      >
                        Làm mới
                      </Button>
                    </Space>
                  </div>

                  {filterVisible && (
                  <Card
                    size="small"
                    className="fade-in glass filter-row-horizontal"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      backgroundColor: '#f5f5f5',
                    }}
                  >
                    <Row gutter={[12, 12]} align="middle">
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Danh mục</div>
                        <Select
                          placeholder="Chọn danh mục"
                          value={overdueFilters.category}
                          onChange={(value) => handleOverdueFilterChange('category', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getCategoriesList().map(category => (
                            <Select.Option key={category.id} value={category.id}>
                              {category.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={overdueFilters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={overdueFilters.zone}
                          onChange={(value) => handleOverdueFilterChange('zone', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getZonesListForOverdue().map(zone => (
                            <Select.Option key={zone.id} value={zone.id}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          placeholder="Chọn công trình"
                          value={overdueFilters.building}
                          onChange={(value) => handleOverdueFilterChange('building', value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="children"
                          filterOption={(input, option) => {
                            const raw = option?.label ?? option?.children ?? ''
                            return String(raw).toLowerCase().includes(String(input).toLowerCase())
                          }}
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {overdueFilters.zone
                            ? getBuildingsByZoneId(overdueFilters.zone).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : overdueFilters.category
                            ? getBuildingsByCategory(buildingsTree, overdueFilters.category).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : (allBuildings || []).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          placeholder="Chọn hệ thống"
                          value={overdueFilters.system_type}
                          onChange={(value) => handleOverdueFilterChange('system_type', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={handleResetOverdueFilters} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}


                  {/* Table */}
                  {overdueItemsFiltered.length > 0 ? (
                    <>
                    <Table
                      columns={[
                        {
                          title: 'STT',
                          key: 'stt',
                          width: 60,
                          fixed: 'left',
                          render: (_value, _record, index) => {
                            const start = (overduePagination.current - 1) * overduePagination.pageSize
                            return start + index + 1
                          },
                        },
                        {
                          title: 'Danh mục',
                          dataIndex: 'category_name',
                          key: 'category_name',
                          width: 150,
                          render: (text) => (
                            <Space>
                              <AppstoreOutlined style={{ color: '#722ed1' }} />
                              <span>{text || '-'}</span>
                            </Space>
                          ),
                        },
                        {
                          title: 'Tên công trình',
                          dataIndex: 'building_name',
                          key: 'building_name',
                          width: 200,
                          render: (text) => (
                            <Space>
                              <HomeOutlined style={{ color: '#1890ff' }} />
                              <span style={{ fontWeight: 500 }}>{text}</span>
                            </Space>
                          ),
                        },
                        {
                          title: 'Hệ thống',
                          dataIndex: 'system_type_name',
                          key: 'system_type_name',
                          width: 150,
                        },
                        {
                          title: 'Đợt',
                          dataIndex: 'so_thu_tu_dot',
                          key: 'so_thu_tu_dot',
                          width: 100,
                          render: (dot) => (
                            <Tag color="red">Đợt {dot}</Tag>
                          ),
                        },
                        {
                          title: 'Chu kỳ',
                          dataIndex: 'cycle_months',
                          key: 'cycle_months',
                          width: 120,
                          render: (months) => `${months || '-'} tháng`,
                        },
                        {
                          title: 'Ngày dự kiến',
                          dataIndex: 'ngay_du_kien',
                          key: 'ngay_du_kien',
                          width: 150,
                          render: (date) => {
                            if (!date) return '-'
                            return (
                              <Space>
                                <CalendarOutlined style={{ color: '#ff4d4f' }} />
                                <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                              </Space>
                            )
                          },
                        },
                        {
                          title: 'Quá hạn',
                          key: 'daysOverdue',
                          width: 120,
                          render: (_, record) => {
                            const days = record.daysOverdue || 0
                            return (
                              <Tag color="error">
                                {days} ngày
                              </Tag>
                            )
                          },
                        },
                        {
                          title: 'Thao tác',
                          key: 'action',
                          fixed: 'right',
                          width: 100,
                          render: (_, record) => (
                            <Button
                              type="link"
                              icon={<EyeOutlined />}
                              onClick={() => handleViewDetail(record)}
                            >
                              Chi tiết
                            </Button>
                          ),
                        },
                      ]}
                      dataSource={paginatedOverdueItemsFiltered}
                      rowKey={(record) => `${record.schedule_id}-${record.so_thu_tu_dot}`}
                      loading={loading}
                      pagination={false}
                      scroll={{ 
                        x: 1000,
                        y: 'calc(100vh - 400px)',
                        scrollToFirstRowOnChange: true
                      }}
                      sticky={{ 
                        offsetHeader: 64 
                      }}
                      onRow={(record) => ({
                        onClick: () => handleViewDetail(record),
                        style: { cursor: 'pointer' },
                      })}
                    />
                    {/* Thanh phân trang tùy chỉnh cho tab Bảo trì quá hạn */}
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
                        {(overduePagination.current - 1) * overduePagination.pageSize + 1}-{Math.min(
                          overduePagination.current * overduePagination.pageSize,
                          overdueItemsFiltered.length
                        )} của {overdueItemsFiltered.length} đợt quá hạn
                      </span>
                      <Space>
                        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                        <Select
                          value={overduePagination.pageSize}
                          onChange={(size) => setOverduePagination({ current: 1, pageSize: Number(size) })}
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
                          disabled={overduePagination.current <= 1}
                          onClick={() => setOverduePagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <span style={{ fontSize: 14 }}>
                          Trang {overduePagination.current} / {Math.max(1, Math.ceil(overdueItemsFiltered.length / overduePagination.pageSize))}
                        </span>
                        <Button
                          size="small"
                          disabled={overduePagination.current >= Math.ceil(overdueItemsFiltered.length / overduePagination.pageSize)}
                          onClick={() => setOverduePagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                    </>
                  ) : (
                    <Empty
                      description={
                        overdueStatsFilter === 'all'
                          ? 'Không có đợt bảo trì nào quá hạn'
                          : 'Không có đợt bảo trì nào phù hợp bộ lọc'
                      }
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                    />
                  )}
                </>
              ),
            },
            {
              key: TAB_KEYS.CYCLES,
              label: (
                <Space>
                  <ClockCircleOutlined />
                  <span>Chu kỳ bảo trì</span>
                  <Badge count={cycles.length} overflowCount={999999} style={{ backgroundColor: '#722ed1' }} />
                </Space>
              ),
              children: (
                <>
                  {/* Statistics Cards */}
                  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={8}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #722ed1',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #722ed115 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(114, 46, 209, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Tổng chu kỳ"
                          value={cycleStats.total}
                          valueStyle={{ color: '#722ed1', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={8}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #52c41a',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(82, 196, 26, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Đang dùng"
                          value={cycleStats.active}
                          valueStyle={{ color: '#52c41a', fontSize: 24 }}
                          prefix={<CheckCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={8}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #d9d9d9',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #f5f5f5 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,0.2)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Không dùng"
                          value={cycleStats.inactive}
                          valueStyle={{ color: '#999', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Actions */}
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'flex-start', alignItems: 'center' }}>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleCreateCycle}
                    >
                      Thêm chu kỳ
                    </Button>
                  </div>

                  {/* Table */}
                  {cycles.length > 0 ? (
                    <Table
                      columns={[
                        {
                          title: 'Tên chu kỳ',
                          dataIndex: 'ten_chu_ky',
                          key: 'ten_chu_ky',
                          width: 250,
                          render: (text) => (
                            <Space>
                              <ClockCircleOutlined style={{ color: '#722ed1' }} />
                              <span style={{ fontWeight: 500 }}>{text}</span>
                            </Space>
                          ),
                        },
                        {
                          title: 'Số tháng',
                          dataIndex: 'so_thang_moi_dot',
                          key: 'so_thang_moi_dot',
                          width: 150,
                          align: 'center',
                          render: (months) => (
                            <Tag color="blue">{months} tháng</Tag>
                          ),
                        },
                        {
                          title: 'Số đợt/năm',
                          dataIndex: 'so_dot_trong_nam',
                          key: 'so_dot_trong_nam',
                          width: 150,
                          align: 'center',
                          render: (dots) => (
                            <Tag color="green">{dots} đợt/năm</Tag>
                          ),
                        },
                        {
                          title: 'Mô tả',
                          dataIndex: 'mo_ta_chi_tiet',
                          key: 'mo_ta_chi_tiet',
                          ellipsis: true,
                          render: (text) => text || '-',
                        },
                        {
                          title: 'Trạng thái',
                          dataIndex: 'trang_thai',
                          key: 'trang_thai',
                          width: 120,
                          render: (status) => (
                            <Tag color={status === 'active' ? 'success' : 'default'}>
                              {status === 'active' ? 'Hoạt động' : 'Ngừng'}
                            </Tag>
                          ),
                        },
                        {
                          title: 'Thao tác',
                          key: 'action',
                          fixed: 'right',
                          width: 150,
                          render: (_, record) => (
                            <Space>
                              <Button
                                type="link"
                                icon={<EditOutlined />}
                                onClick={() => handleEditCycle(record)}
                              >
                                Sửa
                              </Button>
                              <Popconfirm
                                title="Bạn có chắc chắn muốn xóa chu kỳ này?"
                                onConfirm={() => handleDeleteCycle(record.id)}
                                okText="Xóa"
                                cancelText="Hủy"
                              >
                                <Button
                                  type="link"
                                  danger
                                  icon={<DeleteOutlined />}
                                >
                                  Xóa
                                </Button>
                              </Popconfirm>
                            </Space>
                          ),
                        },
                      ]}
                      dataSource={cycles}
                      rowKey="id"
                      loading={false}
                      pagination={{
                        pageSize: 20,
                        showSizeChanger: true,
                        showTotal: (total) => `Tổng ${total} chu kỳ`,
                      }}
                      scroll={{ 
                        x: 1000,
                        y: 'calc(100vh - 400px)',
                        scrollToFirstRowOnChange: true
                      }}
                      sticky={{ 
                        offsetHeader: 64 
                      }}
                    />
                  ) : (
                    <Empty description="Chưa có chu kỳ nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </>
              ),
            },
          ]}
        />
      </Card>

      {/* Modal */}
      <Modal
        title={
          <Space>
            <ToolOutlined style={{ color: '#667eea' }} />
            <span>{editingSchedule ? 'Sửa công trình bảo trì' : 'Thêm công trình bảo trì mới'}</span>
          </Space>
        }
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setEditingSchedule(null)
          setSelectedCategoryInModal(null)
          setSelectedZoneInModal(null)
          setSelectedBuildingInModal(null)
          setBuildingSystemTypes([])
          form.resetFields()
        }}
        onOk={() => form.submit()}
        width={700}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            name="category"
            label="Danh mục"
            rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
          >
            <Select
              key={`category-select-${editingSchedule?.id || 'new'}-${selectedCategoryInModal || 'null'}`}
              placeholder="Chọn danh mục"
              onChange={(value) => {
                setSelectedCategoryInModal(value)
                setSelectedZoneInModal(null)
                setSelectedBuildingInModal(null)
                setBuildingSystemTypes([])
                form.setFieldsValue({ zone: undefined, building: undefined, system_type: undefined })
              }}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {getCategories(buildingsTree).map(category => (
                <Select.Option key={category.id} value={category.id} label={category.name}>
                  {category.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            name="zone"
            label="Khu vực"
            rules={[{ required: true, message: 'Vui lòng chọn khu vực' }]}
          >
            <Select
              key={`zone-select-${editingSchedule?.id || 'new'}-${selectedZoneInModal || 'null'}-${selectedCategoryInModal || 'null'}`}
              placeholder={selectedCategoryInModal ? "Chọn khu vực" : "Vui lòng chọn danh mục trước"}
              disabled={!selectedCategoryInModal}
              onChange={(value) => {
                setSelectedZoneInModal(value)
                setSelectedBuildingInModal(null)
                setBuildingSystemTypes([])
                form.setFieldsValue({ building: undefined, system_type: undefined })
              }}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {selectedCategoryInModal
                ? getZonesByCategory(buildingsTree, selectedCategoryInModal).map(zone => (
                    <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                  {zone.name}
                </Select.Option>
                  ))
                : null}
            </Select>
          </Form.Item>

          <Form.Item
            name="building"
            label="Công trình"
            rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
          >
            <Select
              placeholder={selectedZoneInModal ? "Chọn công trình" : "Vui lòng chọn khu vực trước"}
              disabled={!selectedZoneInModal}
              onChange={(value) => {
                setSelectedBuildingInModal(value)
                form.setFieldsValue({ system_type: undefined })
              }}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {selectedZoneInModal
                ? getBuildingsByZoneId(selectedZoneInModal).map(building => (
                    <Select.Option key={building.id} value={building.id} label={building.name}>
                      {building.name}
                    </Select.Option>
                  ))
                : null}
            </Select>
          </Form.Item>

          <Form.Item
            name="system_type"
            label="Hệ thống"
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một hệ thống' }]}
            extra={!editingSchedule ? 'Chọn một hoặc nhiều hệ thống — mỗi hệ thống sẽ tạo một công trình bảo trì riêng.' : null}
          >
            <Select
              mode={editingSchedule ? undefined : 'multiple'}
              placeholder={selectedBuildingInModal ? (editingSchedule ? "Chọn hệ thống" : "Chọn một hoặc nhiều hệ thống") : "Vui lòng chọn công trình trước"}
              disabled={!selectedBuildingInModal}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {buildingSystemTypes.map(st => (
                <Select.Option key={st.id} value={st.id} label={st.name}>
                  {st.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            name="cycle_months"
            label="Chu kỳ (tháng)"
            rules={[{ required: true, message: 'Vui lòng chọn chu kỳ' }]}
          >
            <Select placeholder="Chọn chu kỳ">
              {cycles.map(cycle => (
                <Select.Option key={cycle.id} value={cycle.so_thang_moi_dot}>
                  {cycle.ten_chu_ky} ({cycle.so_dot_trong_nam} đợt/năm)
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="last_maintenance_date"
                label="Ngày bắt đầu HĐ"
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY"
                  placeholder="Chọn ngày bắt đầu hợp đồng"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="next_maintenance_date"
                label="Ngày hết hạn HĐ"
                rules={[{ required: true, message: 'Vui lòng chọn ngày hết hạn' }]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY"
                  placeholder="Chọn ngày hết hạn hợp đồng"
                />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="status"
            label="Trạng thái"
            initialValue="active"
          >
            <Select>
              <Select.Option value="active">Đang hoạt động</Select.Option>
              <Select.Option value="inactive">Ngừng</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>

      {/* Edit Batch Modal - giữ dùng cho chỉnh sửa ngày dự kiến trong tab Kế hoạch */}
      <Modal
        title={
          <Space>
            <CalendarOutlined style={{ color: '#52c41a' }} />
            <span>{editingBatch ? 'Sửa kế hoạch bảo trì' : 'Lập kế hoạch bảo trì'}</span>
          </Space>
        }
        open={editBatchModalVisible}
        onCancel={() => {
          setEditBatchModalVisible(false)
          setEditingBatch(null)
          batchForm.resetFields()
        }}
        onOk={handleSaveBatch}
        confirmLoading={batchSaveLoading}
        width={600}
        okText="Lưu"
        cancelText="Hủy"
      >
        {editingBatch && (
          <div style={{ marginBottom: 16 }}>
            <Row gutter={16}>
              <Col span={12}>
                <div style={{ marginBottom: 8 }}>
                  <strong>Khu vực:</strong> {editingBatch.zone_name || '-'}
                </div>
              </Col>
              <Col span={12}>
                <div style={{ marginBottom: 8 }}>
                  <strong>Công trình:</strong> {editingBatch.building_name}
                </div>
              </Col>
              <Col span={12}>
                <div style={{ marginBottom: 8 }}>
                  <strong>Hệ thống:</strong> {editingBatch.system_type_name}
                </div>
              </Col>
              <Col span={12}>
                <div style={{ marginBottom: 8 }}>
                  <strong>Đợt:</strong> Đợt {editingBatch.so_thu_tu_dot}
                </div>
              </Col>
            </Row>
          </div>
        )}
        <Form 
          form={batchForm} 
          layout="vertical"
          key={editingBatch ? `batch-form-${editingBatch.schedule_id}-${editingBatch.so_thu_tu_dot}-${editingBatch.id || 'new'}` : 'batch-form-default'}
        >
          <Form.Item
            name="ngay_bat_dau"
            label="Ngày bắt đầu (Kế hoạch bảo trì)"
            rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
          >
            <DatePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              placeholder="Chọn ngày bắt đầu"
            />
          </Form.Item>
          {editingBatch && editingBatch.id && (
            <>
              <Form.Item
                name="trang_thai"
                label="Trạng thái"
              >
                <Select placeholder="Chọn trạng thái">
                  <Select.Option value="planned">
                    <Tag color="default">Chưa làm</Tag>
                  </Select.Option>
                  <Select.Option value="in_progress">
                    <Tag color="processing">Đang làm</Tag>
                  </Select.Option>
                  <Select.Option value="done">
                    <Tag color="success">Đã xong</Tag>
                  </Select.Option>
                </Select>
              </Form.Item>
              <Alert
                message="Lưu ý"
                description={`Khi thay đổi ngày bắt đầu của đợt ${editingBatch.so_thu_tu_dot}, tất cả các đợt tiếp theo sẽ được tự động cập nhật theo chu kỳ ${editingBatch.chu_ky_thang} tháng.`}
                type="info"
                showIcon
                style={{ marginTop: 16 }}
              />
            </>
          )}
        </Form>
      </Modal>

      {/* Cycle Modal */}
      <Modal
        title={
          <Space>
            <ClockCircleOutlined style={{ color: '#722ed1' }} />
            <span>{editingCycle ? 'Sửa chu kỳ bảo trì' : 'Thêm chu kỳ bảo trì mới'}</span>
          </Space>
        }
        open={cycleModalVisible}
        onCancel={() => {
          setCycleModalVisible(false)
          setEditingCycle(null)
          cycleForm.resetFields()
        }}
        onOk={() => cycleForm.submit()}
        width={600}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form form={cycleForm} layout="vertical" onFinish={handleSubmitCycle}>
          <Form.Item
            name="ten_chu_ky"
            label="Tên chu kỳ"
            rules={[{ required: true, message: 'Vui lòng nhập tên chu kỳ' }]}
          >
            <Input placeholder="Ví dụ: Chu kỳ 3 tháng" />
          </Form.Item>

          <Form.Item
            name="so_thang_moi_dot"
            label="Số tháng mỗi đợt"
            rules={[
              { required: true, message: 'Vui lòng nhập số tháng' },
              { type: 'number', min: 1, max: 12, message: 'Số tháng phải từ 1 đến 12' },
            ]}
          >
            <InputNumber
              min={1}
              max={12}
              placeholder="Ví dụ: 3, 4, 6"
              style={{ width: '100%' }}
              onChange={(value) => {
                const months = value ? parseInt(value) : null
                if (months && months > 0 && months <= 12) {
                  const dotsPerYear = Math.floor(12 / months)
                  cycleForm.setFieldsValue({ so_dot_trong_nam: dotsPerYear })
                } else {
                  cycleForm.setFieldsValue({ so_dot_trong_nam: null })
                }
              }}
            />
          </Form.Item>

          <Form.Item
            name="so_dot_trong_nam"
            label="Số đợt trong năm (tự động tính)"
          >
            <Input disabled placeholder="Tự động tính = 12 / số tháng" />
          </Form.Item>

          <Form.Item
            name="mo_ta_chi_tiet"
            label="Mô tả chi tiết"
          >
            <TextArea
              rows={4}
              placeholder="Nhập mô tả chi tiết về chu kỳ bảo trì..."
            />
          </Form.Item>

          <Form.Item
            name="trang_thai"
            label="Trạng thái"
            initialValue="active"
          >
            <Select>
              <Select.Option value="active">Hoạt động</Select.Option>
              <Select.Option value="inactive">Ngừng</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default Maintenance
