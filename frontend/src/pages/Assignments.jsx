import useCustomerFilters, { customerFilterFromUrl } from '../components/customers/useCustomerFilters'
import { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import { confirmStaffingRemoval } from '../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../components/staffingReason/staffingRemovalModel'
import DurationDaysField, { plannedDaysPayload } from '../components/workCompletion/DurationDaysField'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Alert,
  Card,
  Table,
  Button,
  Space,
  Drawer,
  Form,
  Select,
  Input,
  InputNumber,
  message,
  Spin,
  Row,
  Col,
  Pagination,
  Tooltip,
  Grid,
  Popconfirm,
} from 'antd'
import {
  PlusOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  TeamOutlined,
  ReloadOutlined,
  CheckOutlined,
  DeleteOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, generateHeaderHTML } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import AssignmentsActionBar from './assignments/components/AssignmentsActionBar'
import ExportMenuButton from './Maintenance/components/ExportMenuButton'
import FilterBar, { peopleOptions } from '../components/filters/FilterBar'
import { buildPlaceTreeData, buildZoneTreeData, placePatch, placeValue } from '../components/filters/filterBarModel'
import { buildAssignmentsColumns } from './assignments/components/assignmentsTableColumns'
import AssignmentDetailModal from './assignments/components/AssignmentDetailModal'
import AssignmentDailyStaffingGrid from './assignments/components/AssignmentDailyStaffingGrid'
import { formDrawerWidth, StaffingFooterSummary } from './assignments/components/staffingGridParts'
import { BulkBar, DateTimeField, ExportMenu, FormDrawerFooter, FormSection, ReloadButton } from '../components/ui'
import { BRAND, TONE } from '../theme'
import ExportOptionsModal from './assignments/components/ExportOptionsModal'
import {
  enumerateTaskDates,
  gridToDaysPayload,
  unionUserIdsFromChecked,
  daysToCheckedMap,
  seedCheckedForRange,
  pruneCheckedToDates,
  hasAnyDailyAssignment,
  formatPersonDaysNumber,
  inferShiftForWorkDate,
} from './assignments/staffingUtils'
import {
  COMPANY_NAME,
  COMPANY_HOTLINE,
  getLaborExportValues,
  summarizeLaborExports,
  buildReportCsv,
  downloadCsvFile,
  buildListReportHtml,
  buildDetailReportHtml,
  openPrintHtml,
  escapeHtml,
  mergeDailyStaffingPayload,
  appendDailyDetailCsvLines,
  buildDailyDetailListHtml,
  getDailyStaffingDetailRows,
} from './assignments/exportReportUtils'
import { exportAssignmentDetailExcel } from './assignments/assignmentDetailReportExcel'
import {
  getCategories as collectCategories,
  getZones as collectZones,
  getZonesByCategory as collectZonesByCategory,
  getBuildingsByZone as collectBuildingsByZone,
  getBuildingsByCategory as collectBuildingsByCategory,
  getCategoryAndZoneForBuilding as resolveCategoryAndZone,
  getZoneForBuilding as resolveZoneForBuilding,
} from './assignments/buildingTreeUtils'
import {
  calculateMaintenanceDot,
  getDotMismatchError,
} from './assignments/maintenanceDotUtils'
import {
  buildPersonnelTaskListParams,
  buildDefaultMaintenanceDateRange,
  fetchPersonnelTasksPage,
  fetchAllPersonnelTasks,
  fetchPersonnelTasksForBuildings,
  personnelTaskRoundParams,
  fetchPersonnelTasksFilterMeta,
  fetchPersonnelTasksForExport,
  checkMaintenanceDuplicate,
  mergeMaintenanceFiltersFromSearchParams,
  parseOperatingYearFromSearchParams,
} from './assignments/assignmentListApi'
import { useAssignmentLookups } from './assignments/hooks/useAssignmentLookups'
import { useMaintenanceDuplicateWarning } from './assignments/hooks/useMaintenanceDuplicateWarning'
import DispatchTableCard from '../components/workDispatch/DispatchTableCard'
import { useModulePermission } from '../hooks/useModulePermission'
import useIsMobile from '../hooks/useIsMobile'
import { useAuthStore } from '../store/authStore'
import { canViewModule, isTechnicianRole } from '../utils/permissions'
import AssignmentsMobileList from './assignments/components/mobile/AssignmentsMobileList'
import useCompleteWork from '../components/workCompletion/useCompleteWork'
import MaintenanceSiteBoard from './assignments/components/MaintenanceSiteBoard'
import NeedDispatchPanel from './assignments/components/NeedDispatchPanel'
import OverdueDispatchGroup from './assignments/components/OverdueDispatchGroup'
import { useDispatchSummary } from './assignments/hooks/useDispatchSummary'
import { useWorkQueue } from '../components/workQueue/useWorkQueue'
import {
  MAINTENANCE_QUEUE_HINTS,
  MAINTENANCE_QUEUE_LABELS,
  MAINTENANCE_STEPS,
  maintenanceStepFromParts,
  maintenanceStepNote,
  maintenanceListRow,
  fetchMaintenanceQueue,
  toMaintenanceQueueItem,
  toMaintenanceStepItem,
} from './assignments/maintenanceQueueModel'
import PageHeader from '../components/workQueue/PageHeader'
import KpiFilterCards from '../components/workQueue/KpiFilterCards'
import SummaryList from '../components/workQueue/SummaryList'
import SuggestionBar from '../components/workQueue/SuggestionBar'
import ViewSwitch from '../components/workQueue/ViewSwitch'
import StepQueue from '../components/workQueue/StepQueue'
import StepProgress from '../components/workQueue/StepProgress'
import TechWeekCalendar from './assignments/components/TechWeekCalendar'
import PendingDispatchList from './assignments/components/PendingDispatchList'
import MaintenanceDetailPanel from './assignments/components/MaintenanceDetailPanel'
import { useMaintenanceWeekBoard } from './assignments/hooks/useMaintenanceWeekBoard'
import {
  buildTechRows,
  buildWeekDays,
  weekLabel as calendarWeekLabel,
  weekStartOf,
  weekSummary,
} from './assignments/dispatchCalendarModel'
import './assignments/assignmentsPage.css'
import './Maintenance/maintenance.css'
import { focusFirstError } from '../utils/formErrors'

const { TextArea } = Input

const buildDefaultFiltersByRoute = ({ isMaintenancePage, user }) => ({
  work_type: isMaintenancePage ? 'maintenance' : null,
  category: null,
  zone: null,
  building: null,
  system_type: null,
  dot: null,
  leader: null,
  user: null,
  customer: null, // Khách hàng / Nhóm KH (theo công trình)
  customer_group: null,
  status: null,
  search: '',
  // Kỹ thuật viên cần thấy mọi công trình đã giao, không chỉ ±3 ngày.
  date_range: isMaintenancePage && !isTechnicianRole(user) ? buildDefaultMaintenanceDateRange() : null,
  task_id: null,
  attention: null,
})

const DISPATCH_ATTENTIONS = [
  'active', 'today', 'upcoming', 'late', 'no_staff',
  'step_scheduled', 'step_staffed', 'step_working', 'step_done',
]
const DISPATCH_ATTENTION_LABELS = {
  active: 'Chưa hoàn thành (mọi bước)',
  today: 'Làm hôm nay',
  upcoming: 'Sắp bắt đầu trong 7 ngày',
  late: 'Quá ngày kết thúc, chưa xác nhận Hoàn thành',
  no_staff: 'Lên lịch — lưới chưa có người',
  // 4 bước (backend maintenance_dispatch: step_*) — cùng luật cột Bước
  step_scheduled: 'Bước Lên lịch — lưới chưa có người',
  step_staffed: 'Bước Có người làm — chưa tới ngày bắt đầu',
  step_working: 'Bước Đang làm — có người, đã tới ngày',
  step_done: 'Hoàn thành tháng này',
}
const NEED_STATES = ['overdue', 'due', 'all']

const Assignments = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const isMaintenancePage = location.pathname === '/assignments/add'
  const permissionModule = 'assignments_maintenance'
  const { canCreate, canEdit, canDelete } = useModulePermission(permissionModule)
  const { openComplete, completeModal } = useCompleteWork()
  const isMobile = useIsMobile()
  const currentUser = useAuthStore((state) => state.user)
  const lockOwnLeader = isTechnicianRole(currentUser)
  const [loading, setLoading] = useState(false)
  const [assignments, setAssignments] = useState([])
  const {
    buildings,
    buildingsTree,
    users,
    leaderUsers,
    systemTypes,
    allBuildings,
    setAllBuildings,
  } = useAssignmentLookups()
  const [listTotal, setListTotal] = useState(0)
  const [availableDots, setAvailableDots] = useState([])
  const [maintenanceSchedules, setMaintenanceSchedules] = useState([])
  const [maintenancePlans, setMaintenancePlans] = useState([])
  const [maintenancePlanItems, setMaintenancePlanItems] = useState([])
  const [modalVisible, setModalVisible] = useState(false)
  // Làm bù đợt nợ của HĐ đã hết hạn (?makeup=<schedule_id>, services/round_debts.py): {scheduleId, building, dot}
  const [makeup, setMakeup] = useState(null)
  const [editingAssignment, setEditingAssignment] = useState(null)
  const [selectedWorkType, setSelectedWorkType] = useState(null)
  const [selectedBuildingInModal, setSelectedBuildingInModal] = useState(null)
  const [dailyStaffingChecked, setDailyStaffingChecked] = useState(() => new Map())
  const [form] = Form.useForm()
  const watchedExecutionDate = Form.useWatch('execution_date', form)
  const watchedEndDate = Form.useWatch('end_date', form)
  const watchedBuilding = Form.useWatch('building', form)

  /** Pool Select/grid: giữ NV đã nghỉ nếu đang nằm trên bản ghi đang sửa */
  const formUsers = useMemo(() => {
    const byId = new Map((users || []).map((u) => [Number(u.id), u]))
    const addGhost = (id, name) => {
      const uid = Number(id)
      if (!Number.isFinite(uid) || byId.has(uid)) return
      byId.set(uid, {
        id: uid,
        full_name: `${name || `NV #${uid}`} (Đã nghỉ)`,
        is_terminated: true,
        status: 'inactive',
      })
    }
    ;(editingAssignment?.assignments || []).forEach((a) => {
      if (a?.user_id != null) addGhost(a.user_id, a.user_name)
    })
    return Array.from(byId.values())
  }, [users, editingAssignment])

  const formLeaderUsers = useMemo(() => {
    const byId = new Map((leaderUsers || []).map((u) => [Number(u.id), u]))
    const leaderId = editingAssignment?.leader
    if (leaderId != null) {
      const uid = Number(leaderId)
      if (Number.isFinite(uid) && !byId.has(uid)) {
        byId.set(uid, {
          id: uid,
          full_name: editingAssignment.leader_name || `User #${uid}`,
          status: 'inactive',
        })
      }
    }
    return Array.from(byId.values())
  }, [leaderUsers, editingAssignment])
  const watchedSystemTypeIds = Form.useWatch('system_type_ids', form)
  const watchedSystemTypeId = Form.useWatch('system_type_id', form)
  const watchedDot = Form.useWatch('so_thu_tu_dot', form)
  const watchedTaskId = Form.useWatch('task_id', form)
  const watchedStatus = Form.useWatch('status', form)
  const formSystemTypeId =
    (Array.isArray(watchedSystemTypeIds) && watchedSystemTypeIds.length > 0
      ? watchedSystemTypeIds[0]
      : null) || watchedSystemTypeId
  const { duplicateWarning: formDuplicateWarning } =
    useMaintenanceDuplicateWarning({
      enabled: modalVisible && isMaintenancePage,
      buildingId: watchedBuilding || selectedBuildingInModal,
      systemTypeId: formSystemTypeId,
      soThuTuDot: watchedDot,
      excludeTaskId: watchedTaskId || editingAssignment?.id,
    })
  const [filters, setFilters] = useState(() => ({
    ...buildDefaultFiltersByRoute({
      isMaintenancePage,
      user: useAuthStore.getState().user,
    }),
    ...customerFilterFromUrl(),
  }))
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [viewingAssignment, setViewingAssignment] = useState(null)
  const [exportOptions, setExportOptions] = useState({ open: false, mode: 'pdf', scope: 'list', record: null })
  const [exportOptionsLoading, setExportOptionsLoading] = useState(false)
  const [viewForm] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
  })
  // Mặc định Hàng đợi; link có bộ lọc (Tổng quan, ?attention=, ?id=, ?view=list) mở Danh sách
  const [maintenanceView, setMaintenanceView] = useState(() => (
    ['view', 'attention', 'status', 'start_date', 'building', 'building_ids', 'id', 'incident_id'].some((k) => searchParams.has(k))
      ? 'table'
      : 'queue'
  ))
  const { records: queueRecords, loading: queueLoading, reload: reloadQueue } = useWorkQueue(
    fetchMaintenanceQueue,
    isMaintenancePage && maintenanceView === 'queue',
  )
  // Bảng "Cần điều phối" (đợt Quá hạn / Tới hạn chưa có việc): overdue | due | all | null
  const [needState, setNeedStateRaw] = useState(() => (
    NEED_STATES.includes(searchParams.get('need')) ? searchParams.get('need') : null
  ))
  const [needOnlyUnplanned, setNeedOnlyUnplanned] = useState(false)
  const { data: dispatchData, loading: dispatchLoading, refresh: refreshDispatch } = useDispatchSummary({
    enabled: isMaintenancePage,
  })
  const [boardPage, setBoardPage] = useState({ current: 1, pageSize: 6 })
  // State giao diện của layout mới (không ảnh hưởng dữ liệu)
  const screens = Grid.useBreakpoint()
  const [queueKeyword, setQueueKeyword] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set(['done']))
  const [selectedQueueId, setSelectedQueueId] = useState(null)
  const [calendarWeek, setCalendarWeek] = useState(() => weekStartOf())
  const boardYearRangeRef = useRef(false)
  const [boardRounds, setBoardRounds] = useState([])
  const boardCacheRef = useRef(null)
  const [filterVisible, setFilterVisible] = useState(false)
  const [sortState, setSortState] = useState({
    // Không chọn cột sort mặc định (bỏ mũi tên);
    // API mặc định: Đang bảo trì → Hoàn thành, rồi ngày thực hiện mới nhất
    field: null,
    order: null,
  })
  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    // Trả null thay vì năm hiện tại: hiển thị toàn bộ dữ liệu mọi năm khi chưa có giá trị lưu.
    // Người dùng chọn năm qua selector để lọc nếu cần.
    return null
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])
  // Ảnh biên bản kiểm tra sự cố (Công việc đột xuất)
  const [inspectionImageFiles, setInspectionImageFiles] = useState([])
  const [inspectionImageRemovedSlots, setInspectionImageRemovedSlots] = useState([])
  const inspectionImageFilesRef = useRef([])
  const inspectionImageInputRef = useRef(null)
  const assignmentsFetchIdRef = useRef(0)
  const editStaffingFetchIdRef = useRef(0)
  const filtersKeyRef = useRef('')

  useEffect(() => {
    // Đồng bộ filter theo route để tránh "lọc sót" do giữ lại filter của trang trước.
    // Đây là nguyên nhân chính gây thiếu task khi chuyển /assignments/add -> /assignments/list mà không F5.
    const newWorkType = isMaintenancePage ? 'maintenance' : null
    setFilters(prev => {
      if (prev.work_type === newWorkType) return prev
      return buildDefaultFiltersByRoute({ isMaintenancePage, user: currentUser })
    })
  }, [location.pathname, isMaintenancePage, currentUser])

  const technicianDateClearedRef = useRef(false)
  useEffect(() => {
    if (!isMaintenancePage || !isTechnicianRole(currentUser) || technicianDateClearedRef.current) return
    technicianDateClearedRef.current = true
    setFilters((prev) => (prev.date_range ? { ...prev, date_range: null } : prev))
  }, [isMaintenancePage, currentUser])

  const filtersKey = useMemo(() => JSON.stringify({
    work_type: filters.work_type,
    category: filters.category,
    zone: filters.zone,
    building: filters.building,
    system_type: filters.system_type,
    dot: filters.dot,
    leader: filters.leader,
    user: filters.user,
    status: filters.status,
    search: filters.search,
    task_id: filters.task_id ?? null,
    attention: filters.attention ?? null,
    date_range: filters.date_range
      ? [
          filters.date_range[0]?.format?.('YYYY-MM-DD'),
          filters.date_range[1]?.format?.('YYYY-MM-DD'),
        ]
      : null,
    year: activeOperatingYear,
  }), [filters, activeOperatingYear])

  useEffect(() => {
    if (isMaintenancePage && (maintenanceView === 'board' || maintenanceView === 'queue')) return undefined
    const filtersChanged = filtersKeyRef.current !== filtersKey
    filtersKeyRef.current = filtersKey
    if (filtersChanged && pagination.current !== 1) {
      setPagination((prev) => ({ ...prev, current: 1 }))
      return undefined
    }
    fetchAssignments({
      page: filtersChanged ? 1 : pagination.current,
      pageSize: pagination.pageSize,
      scope: 'page',
    })
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchAssignments closes over latest filters/sort
  }, [filtersKey, pagination.current, pagination.pageSize, sortState.field, sortState.order, isMaintenancePage, maintenanceView])

  useEffect(() => {
    if (!isMaintenancePage || maintenanceView !== 'board') return undefined
    setBoardPage((prev) => (prev.current === 1 ? prev : { ...prev, current: 1 }))
    fetchAssignments({ scope: 'all' })
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchAssignments closes over latest filters
  }, [filtersKey, isMaintenancePage, maintenanceView])

  useEffect(() => {
    if (!isMaintenancePage) {
      setAvailableDots([])
      return undefined
    }
    const params = buildPersonnelTaskListParams({
      filters,
      activeOperatingYear,
      pagination: { current: 1, pageSize: 10 },
      sortState,
    })
    let cancelled = false
    fetchPersonnelTasksFilterMeta(params)
      .then((dots) => {
        if (!cancelled) setAvailableDots(dots)
      })
      .catch(() => {
        if (!cancelled) setAvailableDots([])
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey, isMaintenancePage])

  // Điền sẵn form tạo từ deep link (?create=1&building=&system_type=&dot=) khi công trình đã có trong danh sách
  const createPrefillRef = useRef(null)
  useEffect(() => {
    const prefill = createPrefillRef.current
    if (!prefill || !modalVisible || editingAssignment || !isMaintenancePage) return
    // `allBuildings` (GET /buildings) chỉ có trang đầu → tìm cả trong danh sách đầy đủ của ô Công trình (cây)
    const known = allBuildings.find((b) => b.id === prefill.building)
    const building = known || buildings.find((b) => b.id === prefill.building)
    if (!building) return
    createPrefillRef.current = null
    const place = getCategoryAndZoneForBuilding(prefill.building)
    setSelectedBuildingInModal(prefill.building)
    form.setFieldsValue({
      building: prefill.building,
      category: place?.categoryId,
      zone: place?.zoneId,
      system_type_ids: prefill.systemTypeId ? [prefill.systemTypeId] : undefined,
      so_thu_tu_dot: prefill.dot || undefined,
    })
    if (!known || !Array.isArray(known.system_types) || known.system_types.length === 0) {
      // Ô Hệ thống đọc system_types từ allBuildings → nạp chi tiết, thêm công trình nếu chưa có
      api.get(`/buildings/${prefill.building}/`)
        .then((response) => {
          const data = response.data
          if (!Array.isArray(data?.system_types)) return
          setAllBuildings((prev) => (
            prev.some((b) => b.id === prefill.building)
              ? prev.map((b) => (b.id === prefill.building ? { ...b, system_types: data.system_types } : b))
              : [...prev, data]
          ))
        })
        .catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalVisible, allBuildings, buildings, editingAssignment, isMaintenancePage])

  // Khi mở modal "Sửa phân công" (bảo trì), đảm bảo công trình có system_types trong allBuildings để dropdown "Hệ thống" hiển thị
  useEffect(() => {
    if (!modalVisible || !editingAssignment || !isMaintenancePage || !editingAssignment.building) return
    const buildingId = editingAssignment.building
    const building = allBuildings.find(b => b.id === buildingId)
    if (building?.system_types && Array.isArray(building.system_types) && building.system_types.length > 0) return
    api.get(`/buildings/${buildingId}/`)
      .then((response) => {
        const data = response.data
        if (data?.system_types && Array.isArray(data.system_types)) {
          setAllBuildings(prev => {
            const idx = prev.findIndex(b => b.id === buildingId)
            if (idx >= 0) {
              const next = [...prev]
              next[idx] = { ...next[idx], system_types: data.system_types }
              return next
            }
            return [...prev, data]
          })
        }
      })
      .catch(() => {})
  }, [modalVisible, editingAssignment?.id, editingAssignment?.building, isMaintenancePage])

  const fetchAssignments = async ({ page, pageSize, scope } = {}) => {
    // Gọi không kèm scope = sau thao tác (thêm / sửa / xóa / hoàn thành) hoặc nút Làm mới → số điều phối mới nhất
    if (!scope && isMaintenancePage) {
      refreshDispatch({ force: true })
      reloadQueue()
    }
    const fetchId = assignmentsFetchIdRef.current + 1
    assignmentsFetchIdRef.current = fetchId

    const isStale = () => fetchId !== assignmentsFetchIdRef.current

    try {
      const params = buildPersonnelTaskListParams({
        filters,
        activeOperatingYear,
        pagination,
        sortState,
        page,
        pageSize,
      })
      const loadAll = scope === 'all' || (scope !== 'page' && isMaintenancePage && maintenanceView === 'board')
      // Tab "Theo công trình": quay lại cùng bộ lọc thì hiện ngay bản đã tải, tải lại ở nền (không che Spin)
      const { page: _p, page_size: _ps, ...cacheParams } = params
      const boardCacheKey = loadAll ? JSON.stringify(cacheParams) : null
      const cached = loadAll && boardCacheRef.current?.key === boardCacheKey ? boardCacheRef.current : null
      if (cached && scope === 'all') {
        setAssignments(cached.results)
        setListTotal(cached.results.length)
        setBoardRounds(cached.rounds)
      } else {
        setLoading(true)
      }
      const { results, total } = loadAll
        ? await fetchAllPersonnelTasks(params)
        : await fetchPersonnelTasksPage(params)

      if (isStale()) return

      setAssignments(results)
      setListTotal(total)
      if (loadAll) setBoardRounds(results)
      if (loadAll) boardCacheRef.current = { key: boardCacheKey, results, rounds: results }
      setLoading(false)

      if (loadAll) {
        const narrowed = Boolean(
          params.execution_date_after
          || params.execution_date_before
          || params.status
          || params.attention
          || params.so_thu_tu_dot
          || params.leader
          || params.user
          || params.search
          || params.customer
          || params.customer_group
        )
        const buildingIds = [...new Set(
          results.map((item) => item?.building).filter((id) => id != null),
        )]
        if (narrowed && buildingIds.length) {
          try {
            const rounds = await fetchPersonnelTasksForBuildings(
              personnelTaskRoundParams(params),
              buildingIds,
            )
            if (isStale()) return
            if (rounds.results.length) {
              setBoardRounds(rounds.results)
              boardCacheRef.current = { key: boardCacheKey, results, rounds: rounds.results }
            }
          } catch {
            if (isStale()) return
          }
        }
      }
    } catch (error) {
      if (isStale()) return
      message.error('Lỗi khi tải danh sách phân công')
      setAssignments([])
      setListTotal(0)
      setBoardRounds([])
    } finally {
      if (!isStale()) {
        setLoading(false)
      }
    }
  }

  const fetchMaintenanceSchedules = async () => {
    try {
      const response = await api.get('/maintenance/schedules/')
      const data = getResponseData(response)
      setMaintenanceSchedules(Array.isArray(data) ? data : (data.results || []))
    } catch (error) {
      console.error('Error fetching maintenance schedules:', error)
      setMaintenanceSchedules([])
    }
  }

  const fetchMaintenancePlans = async () => {
    try {
      const response = await api.get('/maintenance/plans/')
      const data = getResponseData(response)
      setMaintenancePlans(Array.isArray(data) ? data : (data.results || []))
    } catch (error) {
      console.error('Error fetching maintenance plans:', error)
      setMaintenancePlans([])
    }
  }

  const fetchMaintenancePlanItems = async () => {
    try {
      const response = await api.get('/maintenance/plan-items/')
      const data = getResponseData(response)
      setMaintenancePlanItems(Array.isArray(data) ? data : (data.results || []))
    } catch (error) {
      console.error('Error fetching maintenance plan items:', error)
      setMaintenancePlanItems([])
    }
  }

  // Lazy-load: chỉ khi mở modal Add/Edit trên trang bảo trì (đợt / validate kế hoạch)
  const fetchModalData = () => {
    if (!isMaintenancePage) return
    fetchMaintenanceSchedules()
    fetchMaintenancePlans()
    fetchMaintenancePlanItems()
  }

  const getCategories = useCallback(() => collectCategories(buildingsTree), [buildingsTree])
  const getZones = useCallback(() => collectZones(buildingsTree), [buildingsTree])
  const getZonesByCategory = useCallback(
    (categoryId) => collectZonesByCategory(buildingsTree, categoryId),
    [buildingsTree],
  )
  const getBuildingsByZone = useCallback(
    (zoneId) => collectBuildingsByZone(buildingsTree, zoneId),
    [buildingsTree],
  )
  const getCategoryAndZoneForBuilding = useCallback(
    (buildingId) => resolveCategoryAndZone(buildingsTree, buildingId),
    [buildingsTree],
  )
  const getZoneForBuilding = useCallback(
    (buildingId) => resolveZoneForBuilding(buildingsTree, buildingId),
    [buildingsTree],
  )
  const getBuildingsByCategory = useCallback(
    (categoryId) => collectBuildingsByCategory(buildingsTree, categoryId),
    [buildingsTree],
  )

  // Tự động điền đợt khi form bảo trì đủ building + hệ thống + ngày (tránh setFieldsValue trong render)
  useEffect(() => {
    if (!modalVisible || !isMaintenancePage) return
    const systemTypeId =
      (Array.isArray(watchedSystemTypeIds) && watchedSystemTypeIds.length > 0
        ? watchedSystemTypeIds[0]
        : null) || watchedSystemTypeId
    if (!watchedBuilding || !systemTypeId || !watchedExecutionDate || watchedDot) return

    const { calculatedDot } = calculateMaintenanceDot({
      buildingId: watchedBuilding,
      systemTypeId,
      executionDate: watchedExecutionDate,
      endDate: watchedEndDate,
      maintenanceSchedules,
      maintenancePlans,
      maintenancePlanItems,
    })
    if (calculatedDot) {
      form.setFieldsValue({ so_thu_tu_dot: calculatedDot })
    }
  }, [
    modalVisible,
    isMaintenancePage,
    watchedBuilding,
    watchedSystemTypeIds,
    watchedSystemTypeId,
    watchedExecutionDate,
    watchedEndDate,
    watchedDot,
    maintenanceSchedules,
    maintenancePlans,
    maintenancePlanItems,
    form,
  ])

  // Danh sách Hệ thống: ưu tiên từ API, fallback từ assignments khi rỗng
  const effectiveSystemTypes = useMemo(() => {
    if (systemTypes && systemTypes.length > 0) return systemTypes
    const fromAssignments = (assignments || [])
      .filter(a => a.system_type || a.system_type_id || a.system_type_name)
      .map(a => ({
        id: a.system_type || a.system_type_id,
        name: a.system_type_name || `Hệ thống ${a.system_type || a.system_type_id}`,
      }))
    const seen = new Set()
    return fromAssignments.filter(st => {
      if (!st.id || seen.has(st.id)) return false
      seen.add(st.id)
      return true
    })
  }, [systemTypes, assignments])

  const getEditingTaskId = (values, editingRecord) => {
    const fromForm = values?.task_id ?? form.getFieldValue('task_id')
    const fromRecord = editingRecord?.id ?? editingRecord?.personnel_task_id
    const id = fromForm ?? fromRecord
    return id != null && id !== '' ? id : null
  }

  const navigateToIncident = (record) => {
    const incidentId =
      record?.incident_id
      || (record?.incident && (typeof record.incident === 'object' ? record.incident.id : record.incident))
    if (incidentId) {
      navigate(`/incidents?id=${incidentId}`)
    } else {
      navigate('/incidents')
    }
  }

  const handleCreate = () => {
    editStaffingFetchIdRef.current += 1
    setEditingAssignment(null)
    setMakeup(null)
    setDailyStaffingChecked(new Map())
    // Cố định work_type dựa trên trang hiện tại
    let defaultWorkType = null
    if (isMaintenancePage) {
      defaultWorkType = 'maintenance'
    }
    setSelectedWorkType(defaultWorkType)
    form.resetFields()
    if (isMaintenancePage) {
      form.setFieldsValue({
        work_type: 'maintenance',
        task_id: undefined,
        leader: lockOwnLeader ? currentUser.id : undefined,
        execution_date: dayjs().hour(8).minute(0).second(0).millisecond(0),
        end_date: dayjs().hour(17).minute(0).second(0).millisecond(0),
      })
    } else {
      form.setFieldsValue({ task_id: undefined })
    }
    setSelectedBuildingInModal(null)
    setModalVisible(true)
    fetchModalData()
  }

  const handleEdit = (record) => {
    if (record.work_type === 'incident') {
      navigateToIncident(record)
      return
    }
    setEditingAssignment(record)
    setSelectedWorkType(record.work_type)
    
    // Tìm Danh mục và Khu vực từ cây công trình theo building ID (không phụ thuộc danh sách buildings phẳng)
    const buildingId = record.building
    let categoryId = null
    let zoneId = null
    if (buildingId && buildingsTree?.length) {
      const result = getCategoryAndZoneForBuilding(buildingId)
      if (result) {
        categoryId = result.categoryId
        zoneId = result.zoneId
      }
    }
    
    // Get assigned user IDs
    const assignedUserIds = record.assignments?.map(a => a.user_id) || []
    
    // Get system_type_id from record (could be in system_type or system_type_id field)
    const systemTypeId = record.system_type_id || (record.system_type && typeof record.system_type === 'object' ? record.system_type.id : record.system_type) || null
    // Set system_type_ids as array (for multiple selection support)
    const systemTypeIds = systemTypeId ? [systemTypeId] : []
    
    // incident_id cho công việc đột xuất (từ incident hoặc incident_id)
    const incidentId = record.incident_id || (record.incident && (typeof record.incident === 'object' ? record.incident.id : record.incident)) || null

    // Chuẩn hóa giờ khi sửa: Công việc định kỳ nếu đang là 00:00 thì hiển thị 8:00 / 17:00
    const execDate = record.execution_date ? dayjs(record.execution_date) : null
    const endDateVal = record.end_date ? dayjs(record.end_date) : null
    const normExecDate = execDate && isMaintenancePage && execDate.hour() === 0 && execDate.minute() === 0
      ? execDate.hour(8).minute(0).second(0).millisecond(0) : execDate
    const normEndDate = endDateVal && isMaintenancePage && endDateVal.hour() === 0 && endDateVal.minute() === 0
      ? endDateVal.hour(17).minute(0).second(0).millisecond(0) : endDateVal

    // Việc làm bù đợt nợ: không so đợt với HĐ hiện hành (makeup_schedule_id từ API)
    setMakeup(
      record.makeup_schedule_id
        ? { scheduleId: record.makeup_schedule_id, building: record.building?.id ?? record.building, dot: record.so_thu_tu_dot }
        : null
    )
    form.setFieldsValue({
      task_id: record.id,
      work_type: record.work_type,
      category: categoryId,
      zone: zoneId,
      building: record.building,
      leader: lockOwnLeader ? currentUser.id : record.leader,
      execution_date: normExecDate,
      end_date: normEndDate,
      so_thu_tu_dot: record.so_thu_tu_dot,
      system_type_ids: systemTypeIds,
      system_type_id: systemTypeId, // Keep for backward compatibility
      description: record.description,
      status: record.status,
      incident_id: incidentId,
    })

    const dateCols = enumerateTaskDates(normExecDate, normEndDate || normExecDate)
    const rangeStart = normExecDate
    const rangeEnd = normEndDate || normExecDate
    // List API không còn embed daily_staffing — seed tạm từ assignments, rồi hydrate từ endpoint riêng
    setDailyStaffingChecked(
      seedCheckedForRange(assignedUserIds, dateCols, (d) =>
        inferShiftForWorkDate(d, rangeStart, rangeEnd),
      ),
    )

    setSelectedBuildingInModal(record.building)
    setModalVisible(true)
    fetchModalData()

    if (record.id) {
      const staffingFetchId = editStaffingFetchIdRef.current + 1
      editStaffingFetchIdRef.current = staffingFetchId
      api.get(`/personnel/tasks/${record.id}/daily-staffing/`)
        .then((response) => {
          if (staffingFetchId !== editStaffingFetchIdRef.current) return
          const dailyDays = response?.data?.days
          const hasDaily = Array.isArray(dailyDays) && dailyDays.some(
            (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
          )
          if (hasDaily) {
            setDailyStaffingChecked(
              daysToCheckedMap(dailyDays, { rangeStart, rangeEnd }),
            )
          }
        })
        .catch(() => {
          // Giữ seed từ assignments nếu endpoint lỗi
        })
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/personnel/tasks/${id}/`)
      message.success('Xóa phân công thành công')
      fetchAssignments()
    } catch (error) {
      message.error('Lỗi khi xóa phân công')
    }
  }

  // Tab Danh sách: chọn nhiều dòng → Hoàn thành / Xóa hàng loạt
  const [selectedListIds, setSelectedListIds] = useState([])
  useEffect(() => {
    // Danh sách đổi (trang, bộ lọc, tải lại) → bỏ dòng không còn trên trang
    setSelectedListIds((prev) => {
      const ids = new Set(assignments.map((a) => a.id))
      const next = prev.filter((id) => ids.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [assignments])
  const selectedCompletable = useMemo(() => {
    const ids = new Set(selectedListIds)
    return assignments.filter((a) => ids.has(a.id) && (a.status === 'in_progress' || a.status === 'active'))
  }, [assignments, selectedListIds])

  const handleBulkDelete = async () => {
    const ids = [...selectedListIds]
    const results = await Promise.allSettled(ids.map((id) => api.delete(`/personnel/tasks/${id}/`)))
    const failed = results.filter((r) => r.status === 'rejected').length
    if (failed) message.warning(`Đã xóa ${ids.length - failed}/${ids.length} phân công. ${failed} việc chưa xóa được.`)
    else message.success(`Đã xóa ${ids.length} phân công`)
    setSelectedListIds([])
    fetchAssignments()
  }

  const handleStatusChange = async (id, newStatus) => {
    try {
      const record = assignments.find((a) => a.id === id)
      const payload = { status: newStatus }
      const incidentId =
        record?.incident_id
        || (typeof record?.incident === 'object' ? record?.incident?.id : record?.incident)
      if (newStatus === 'completed' && incidentId) {
        // Không gửi giờ bấm: máy chủ đặt «Hoàn thành lúc» = giờ sớm hơn giữa bây giờ và giờ kết thúc kế hoạch
        payload.incident_id = incidentId
      }
      await api.patch(`/personnel/tasks/${id}/`, payload)
      message.success('Cập nhật trạng thái thành công')
      fetchAssignments()
    } catch (error) {
      message.error('Không thể cập nhật trạng thái')
      fetchAssignments() // Refresh to revert change
    }
  }

  const recordIncidentId = (record) => record?.incident_id
    || (typeof record?.incident === 'object' ? record?.incident?.id : record?.incident)

  /**
   * Hoàn thành: một việc → hộp «Xác nhận hoàn thành» (giờ thực tế tách khỏi lúc bấm, chọn người làm phần kéo dài —
   * components/workCompletion); nhiều việc → mỗi việc theo luật mặc định (giờ sớm hơn giữa bây giờ và kế hoạch).
   */
  const handleComplete = async (recordOrList) => {
    const list = (Array.isArray(recordOrList) ? recordOrList : [recordOrList]).filter(
      (record) => record?.id && (record.status === 'in_progress' || record.status === 'active'),
    )
    if (!list.length) return
    if (list.length === 1) {
      const record = list[0]
      const incidentId = recordIncidentId(record)
      const asIncident = record.work_type === 'incident' && incidentId
      openComplete({
        kind: asIncident ? 'incident' : 'maintenance',
        id: asIncident ? incidentId : record.id,
        title: [record.building_name, record.system_type_name, record.so_thu_tu_dot ? `Đợt ${record.so_thu_tu_dot}` : '']
          .filter(Boolean).join(' · '),
        submit: (completedAt) => api.patch(`/personnel/tasks/${record.id}/`, {
          status: 'completed',
          ...(completedAt ? { end_date: completedAt } : {}),
          ...(incidentId ? { incident_id: incidentId } : {}),
        }),
        onDone: () => fetchAssignments(),
      })
      return
    }
    const results = await Promise.allSettled(list.map((record) => {
      const incidentId = recordIncidentId(record)
      const payload = { status: 'completed' }
      if (incidentId) payload.incident_id = incidentId
      return api.patch(`/personnel/tasks/${record.id}/`, payload)
    }))
    const failed = results.filter((item) => item.status === 'rejected')
    const done = results.length - failed.length
    if (done > 0 && failed.length === 0) {
      message.success(
        list.length > 1
          ? `Đã xác nhận hoàn thành ${done} công việc bảo trì`
          : (isMaintenancePage
            ? 'Đã xác nhận hoàn thành công việc bảo trì'
            : 'Đã xác nhận hoàn thành công việc sự cố')
      )
      fetchAssignments()
      return
    }
    if (done > 0) {
      message.warning(`Đã hoàn thành ${done}/${results.length} công việc. ${failed.length} việc chưa cập nhật được.`)
      fetchAssignments()
      return
    }
    const error = failed[0]?.reason
    const errorDetail =
      error?.response?.data?.detail ||
      (typeof error?.response?.data === 'string'
        ? error.response.data
        : JSON.stringify(error?.response?.data)) ||
      'Lỗi không xác định'
    message.error(`Lỗi khi xác nhận hoàn thành: ${errorDetail}`)
  }

  const closeViewModal = () => {
    setViewModalVisible(false)
    setViewingAssignment(null)
    setInspectionImageFiles([])
    inspectionImageFilesRef.current = []
    setInspectionImageRemovedSlots([])
  }

  const handleView = (record) => {
    if (record.work_type === 'incident') {
      navigateToIncident(record)
      return
    }
    setViewingAssignment(record)
    viewForm.setFieldsValue({
      phuong_an_khac_phuc: record.phuong_an_khac_phuc || ''
    })
    setInspectionImageFiles([])
    inspectionImageFilesRef.current = []
    setInspectionImageRemovedSlots([])
    setViewModalVisible(true)

    // List API bỏ daily_staffing — hydrate để thống kê ngày công chỉ đếm ngày được tick
    if (record?.id) {
      const viewId = record.id
      api.get(`/personnel/tasks/${viewId}/daily-staffing/`)
        .then((response) => {
          const data = response?.data
          if (!data) return
          setViewingAssignment((prev) => {
            if (!prev || prev.id !== viewId) return prev
            return {
              ...prev,
              daily_staffing: {
                staffing_summary: data.staffing_summary,
                days: data.days || [],
              },
            }
          })
        })
        .catch(() => {
          // Giữ bản list; helper sẽ fallback ước tính legacy nếu cần
        })
    }
  }

  // Deep-link từ Tổng quan: ?status=&building=&start_date=&end_date=&operating_year=
  useEffect(() => {
    if (!isMaintenancePage) return
    const hasOverviewLink =
      searchParams.has('status')
      || searchParams.has('building')
      || searchParams.has('building_ids')
      || (searchParams.has('start_date') && searchParams.has('end_date'))
      || (searchParams.has('execution_date_after') && searchParams.has('execution_date_before'))
      || searchParams.has('operating_year')
      || searchParams.has('clear_dates')
    if (!hasOverviewLink || searchParams.has('id') || searchParams.has('incident_id')) return

    setFilters((prev) => mergeMaintenanceFiltersFromSearchParams(prev, searchParams))
    const yearFromUrl = parseOperatingYearFromSearchParams(searchParams, null)
    if (yearFromUrl != null) setActiveOperatingYear(yearFromUrl)
  }, [isMaintenancePage, searchParams])

  // Deep-link từ Tổng quan Bảo trì & Sửa chữa: ?need=overdue|due|all (bảng Cần điều phối), ?attention=late|…
  useEffect(() => {
    if (!isMaintenancePage) return
    const need = searchParams.get('need')
    if (NEED_STATES.includes(need)) setNeedStateRaw(need)
    const attention = searchParams.get('attention')
    if (DISPATCH_ATTENTIONS.includes(attention)) {
      setNeedStateRaw(null)
      setMaintenanceView((v) => (v === 'queue' ? 'table' : v))
      setFilters((prev) => (prev.attention === attention ? prev : { ...prev, attention, task_id: null }))
    }
    if (searchParams.get('view') === 'list') setMaintenanceView('table')
  }, [isMaintenancePage, searchParams])

  const setNeedState = (value) => {
    setNeedStateRaw(value)
    if (!value && searchParams.has('need')) {
      const next = new URLSearchParams(searchParams)
      next.delete('need')
      setSearchParams(next, { replace: true })
    }
  }

  /** Bấm thẻ: need:* mở / đóng bảng Cần điều phối; attention:* lọc danh sách việc (bấm lại để bỏ) */
  const handleSelectDispatchKpi = (key) => {
    const [kind, value] = key.split(':')
    if (kind === 'need') {
      setNeedState(needState === value ? null : value)
      return
    }
    setNeedState(null)
    if (filters.attention !== value) setMaintenanceView((v) => (v === 'queue' ? 'table' : v))
    setFilters((prev) => ({ ...prev, attention: prev.attention === value ? null : value, task_id: null }))
  }

  /** Mở form tạo việc đã điền sẵn công trình + hệ thống + đợt (dùng deep-link ?create=1 sẵn có) */
  const handleDispatchRound = (row) => {
    const next = new URLSearchParams(searchParams)
    next.set('create', '1')
    next.set('building', String(row.building_id))
    if (row.system_type_id) next.set('system_type', String(row.system_type_id))
    if (row.dot) next.set('dot', String(row.dot))
    setSearchParams(next, { replace: true })
  }

  // Deep-link: /assignments/add?create=1 → mở form thêm phân công bảo trì
  useEffect(() => {
    if (!isMaintenancePage) return
    if (searchParams.get('create') !== '1') return
    if (searchParams.has('id') || searchParams.has('incident_id')) return
    if (!canCreate) {
      const next = new URLSearchParams(searchParams)
      next.delete('create')
      setSearchParams(next, { replace: true })
      return
    }
    if (deepLinkHandledRef.current === 'create') return
    deepLinkHandledRef.current = 'create'
    handleCreate()
    const makeupSchedule = Number(searchParams.get('makeup'))
    setMakeup(
      makeupSchedule > 0 && Number(searchParams.get('dot')) > 0
        ? { scheduleId: makeupSchedule, building: Number(searchParams.get('building')), dot: Number(searchParams.get('dot')) }
        : null
    )
    // ?building=&system_type=&dot= (từ tab Tới hạn / Quá hạn của Kế hoạch) → điền sẵn khi danh sách công trình đã tải
    const prefillBuilding = Number(searchParams.get('building'))
    if (Number.isFinite(prefillBuilding) && prefillBuilding > 0) {
      createPrefillRef.current = {
        building: prefillBuilding,
        systemTypeId: Number(searchParams.get('system_type')) || null,
        dot: Number(searchParams.get('dot')) || null,
      }
    }
    const next = new URLSearchParams(searchParams)
    ;['create', 'building', 'system_type', 'dot', 'makeup'].forEach((k) => next.delete(k))
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMaintenancePage, searchParams, canCreate])

  // Deep-link: /assignments/add|list?id=123 → lọc đúng 1 task + mở drawer chi tiết
  // Hỗ trợ ?incident_id= (FAB Sự cố theo mã Incident → resolve PersonnelTask)
  useEffect(() => {
    if (!isMaintenancePage) return

    const searchQ = searchParams.get('search')
    const raw = searchParams.get('id')
    const rawIncident = searchParams.get('incident_id')

    if (searchQ && !raw && !rawIncident) {
      setFilters((prev) => (prev.search === searchQ ? prev : { ...prev, search: searchQ, task_id: null }))
    }

    if (!raw && !rawIncident) {
      if (searchParams.get('create') !== '1') deepLinkHandledRef.current = null
      return
    }
    const id = raw ? Number(raw) : null
    const incidentId = rawIncident ? Number(rawIncident) : null
    if (raw && (!Number.isFinite(id) || id <= 0)) return
    if (!raw && (!Number.isFinite(incidentId) || incidentId <= 0)) return

    const handleKey = raw ? `t:${id}` : `i:${incidentId}`
    if (deepLinkHandledRef.current === handleKey) return
    deepLinkHandledRef.current = handleKey

    let cancelled = false
    ;(async () => {
      try {
        let data = null
        if (raw) {
          const res = await api.get(`/personnel/tasks/${id}/`)
          data = res?.data
        } else {
          const res = await api.get('/personnel/tasks/', {
            params: {
              incident: incidentId,
              work_type: 'incident',
              page_size: 5,
              ordering: '-updated_at',
            },
          })
          const list = getResponseData(res) || []
          data = Array.isArray(list) ? list[0] : null
        }
        if (cancelled || !data) {
          if (!cancelled && !data) message.error('Không tìm thấy công việc gắn với sự cố này')
          return
        }

        const taskId = data.id

        // Đúng trang theo work_type (tránh mở nhầm /add vs /list)
        const wantMaintenance = data.work_type === 'maintenance'
        const wantIncident = data.work_type === 'incident'
        if (wantMaintenance && !isMaintenancePage) {
          const q = new URLSearchParams({ id: String(taskId) })
          if (searchQ) q.set('search', searchQ)
          else if (data.incident_title) q.set('search', data.incident_title)
          else if (data.building_name) q.set('search', data.building_name)
          navigate(`/assignments/add?${q.toString()}`, { replace: true })
          return
        }
        if (wantIncident) {
          // Trang Công việc sự cố đã gỡ — mở phiếu Sự cố
          const incidentId = data.incident_id || data.incident || null
          if (incidentId) {
            const q = new URLSearchParams({ id: String(incidentId) })
            if (searchQ) q.set('search', searchQ)
            else if (data.incident_title) q.set('search', data.incident_title)
            navigate(`/incidents?${q.toString()}`, { replace: true })
          } else {
            navigate('/incidents', { replace: true })
          }
          return
        }

        // Pin đúng 1 task trên list (API ?id=) — bỏ lọc ngày/năm để không loại nhầm
        const hint =
          searchQ
          || data.incident_title
          || data.building_name
          || data.description
          || ''
        setActiveOperatingYear(null)
        setFilters((prev) => ({
          ...prev,
          task_id: taskId,
          search: hint,
          date_range: null,
          building: null,
          category: null,
          zone: null,
          system_type: null,
          dot: null,
          leader: null,
          user: null,
          status: null,
        }))
        setPagination((p) => ({ ...p, current: 1 }))
        // &assign=1 (Dashboard «Phân công»): mở form Sửa để xếp người vào lưới
        if (searchParams.get('assign') === '1' && canEdit) handleEdit(data)
        else handleView(data)
      } catch (err) {
        console.warn('[Assignments] deep-link task failed:', err)
        message.error('Không tải được chi tiết công việc')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
          next.delete('assign')
          next.delete('incident_id')
          // giữ search trên URL không cần — đã gắn vào filters
          next.delete('search')
          setSearchParams(next, { replace: true })
        }
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMaintenancePage, searchParams])

  const handleInspectionImageInputChange = (e) => {
    const files = e.target.files
    if (!files?.length) return
    const removed = inspectionImageRemovedSlots || []
    const serverCount = [viewingAssignment?.inspection_image, viewingAssignment?.inspection_image_2, viewingAssignment?.inspection_image_3].filter((img, i) => img && !removed[i]).length
    let added = 0
    for (let i = 0; i < files.length; i++) {
      if (serverCount + inspectionImageFilesRef.current.length >= 3) break
      const file = files[i]
      if (!file?.type?.startsWith('image/')) continue
      const preview = URL.createObjectURL(file)
      inspectionImageFilesRef.current = [...inspectionImageFilesRef.current, { file, preview }].slice(0, 3)
      setInspectionImageFiles([...inspectionImageFilesRef.current])
      added++
    }
    if (added > 0) message.success(`Đã thêm ${added} ảnh biên bản kiểm tra sự cố`)
    e.target.value = ''
  }

  const handleSavePhuongAn = async () => {
    if (!viewingAssignment) return
    
    try {
      const values = await viewForm.validateFields()
      const isIncident = viewingAssignment.work_type === 'incident'
      const hasNewImages = (inspectionImageFilesRef.current || []).length > 0
      const hasRemovedImages = (inspectionImageRemovedSlots || []).some(Boolean)
      const useFormData = isIncident && (hasNewImages || hasRemovedImages)

      if (useFormData) {
        const formData = new FormData()
        formData.append('phuong_an_khac_phuc', values.phuong_an_khac_phuc ?? '')
        const removed = inspectionImageRemovedSlots || []
        const serverImgs = [
          viewingAssignment.inspection_image,
          viewingAssignment.inspection_image_2,
          viewingAssignment.inspection_image_3,
        ]
        const keys = ['inspection_image', 'inspection_image_2', 'inspection_image_3']
        const deleteKeys = ['delete_inspection_image', 'delete_inspection_image_2', 'delete_inspection_image_3']
        ;[0, 1, 2].forEach((i) => {
          if (removed[i] && serverImgs[i]) {
            formData.append(deleteKeys[i], 'true')
          }
        })
        const availSlots = [0, 1, 2].filter(i => !serverImgs[i] || removed[i])
        ;(inspectionImageFilesRef.current || []).forEach((f, i) => {
          const slot = availSlots[i]
          if (slot !== undefined && f?.file instanceof File) {
            formData.append(keys[slot], f.file)
          }
        })
        await api.patch(`/personnel/tasks/${viewingAssignment.id}/`, formData)
        inspectionImageFilesRef.current.forEach((f) => {
          if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview)
        })
        inspectionImageFilesRef.current = []
        setInspectionImageFiles([])
        setInspectionImageRemovedSlots([])
      } else {
        const payload = {
          phuong_an_khac_phuc: values.phuong_an_khac_phuc || null
        }
        await api.patch(`/personnel/tasks/${viewingAssignment.id}/`, payload)
      }
      
      message.success('Lưu thành công')
      
      // Đóng modal và refresh dữ liệu
      setViewModalVisible(false)
      setViewingAssignment(null)
      setInspectionImageFiles([])
      inspectionImageFilesRef.current = []
      setInspectionImageRemovedSlots([])
      fetchAssignments()
    } catch (error) {
      console.error('Error saving phuong an:', error)
      console.error('Backend response:', error.response?.data)
      const errData = error.response?.data
      let errMsg = 'Có lỗi xảy ra khi lưu'
      if (errData) {
        if (typeof errData.detail === 'string') errMsg = errData.detail
        else if (errData.detail) errMsg = JSON.stringify(errData.detail)
        else if (typeof errData === 'object') errMsg = Object.entries(errData).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('; ') || errMsg
      }
      message.error(errMsg)
    }
  }

  const getZoneForItem = (item) => {
    if (item.zone_name) return item.zone_name
    const building = buildings.find((b) => b.id === item.building)
    if (!building) return '-'
    const findZone = (nodes) => {
      if (!nodes || !Array.isArray(nodes)) return null
      for (const node of nodes) {
        if (node.building_type === 'zone' && node.children) {
          if (node.children.some((child) => child.id === building.id)) return node.name
        }
        if (node.children) {
          const found = findZone(node.children)
          if (found) return found
        }
      }
      return null
    }
    return findZone(buildingsTree) || '-'
  }

  const formatExportDateTime = (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-')

  const formatExportDateRange = (startDate, endDate) => {
    const start = startDate && dayjs(startDate).isValid() ? dayjs(startDate).format('DD/MM/YYYY HH:mm') : null
    const end = endDate && dayjs(endDate).isValid() ? dayjs(endDate).format('DD/MM/YYYY HH:mm') : null
    if (start && end) return `${start} → ${end}`
    if (start) return start
    if (end) return end
    return '-'
  }

  // Bảo trì: cột Trạng thái của file xuất = bước 4 bước (cùng tab Danh sách: Lên lịch · Có người làm · Đang làm ·
  // Hoàn thành, trễ = Quá ngày kết thúc) — không dùng `status` thô (mọi việc đã điều phối đều in_progress)
  const exportStatusLabel = (item) => (
    item?.work_type === 'maintenance' || (isMaintenancePage && item?.work_type !== 'incident')
      ? maintenanceListRow(item).stepLabel
      : getStatusLabel(item?.status, item?.work_type)
  )

  const buildListExportRows = (data) => {
    if (isMaintenancePage) {
      return data.map((item, index) => {
        const labor = getLaborExportValues(item)
        return [
          index + 1,
          formatExportDateTime(item.execution_date),
          formatExportDateTime(item.end_date),
          item.leader_name || '-',
          item.assignments?.map((a) => a.user_name).join(', ') || '-',
          labor.personDaysCell,
          labor.headcountCell,
          getZoneForItem(item),
          item.building_name || '-',
          item.system_type_name || '-',
          item.so_thu_tu_dot ? `Đợt ${item.so_thu_tu_dot}` : '-',
          exportStatusLabel(item),
        ]
      })
    }
    return data.map((item) => {
      const labor = getLaborExportValues(item)
      return [
        item.created_at ? dayjs(item.created_at).format('DD/MM/YYYY') : '-',
        getZoneForItem(item),
        item.building_name || '-',
        getWorkTypeLabel(item.work_type),
        item.system_type_name || '-',
        item.so_thu_tu_dot ? `Đợt ${item.so_thu_tu_dot}` : '-',
        formatExportDateTime(item.execution_date),
        formatExportDateTime(item.end_date),
        item.leader_name || '-',
        item.assignments?.map((a) => a.user_name).join(', ') || '-',
        labor.personDaysCell,
        labor.headcountCell,
        exportStatusLabel(item),
        item.description || '-',
      ]
    })
  }

  const getListExportHeaders = () => {
    if (isMaintenancePage) {
      return [
        'STT',
        'Ngày thực hiện',
        'Ngày kết thúc',
        'Người phụ trách',
        'Nhân viên',
        'Tổng ngày công',
        'Nhân sự/ngày',
        'Khu vực',
        'Công trình',
        'Hệ thống',
        'Đợt',
        'Trạng thái',
      ]
    }
    return [
      'Ngày phân công',
      'Khu vực',
      'Công trình',
      'Loại thực hiện',
      'Hệ thống',
      'Đợt',
      'Ngày thực hiện',
      'Ngày kết thúc',
      'Người phụ trách',
      'Nhân viên',
      'Tổng ngày công',
      'Nhân sự/ngày',
      'Trạng thái',
      'Mô tả',
    ]
  }

  const getListExportMeta = () => {
    if (isMaintenancePage) {
      return {
        title: 'DANH SÁCH CÔNG VIỆC ĐỊNH KỲ (BẢO TRÌ)',
        filename: 'DanhSachCongViecDinhKy',
      }
    }
    return {
      title: 'DANH SÁCH PHÂN CÔNG',
      filename: 'DanhSachPhanCong',
    }
  }

  const getSingleExportMeta = (assignment) => {
    if (assignment.work_type === 'incident') {
      return {
        title: 'CHI TIẾT CÔNG VIỆC ĐỘT XUẤT (SỰ CỐ)',
        filename: 'ChiTietCongViecDotXuat',
      }
    }
    if (assignment.work_type === 'maintenance' || isMaintenancePage) {
      return {
        title: 'CHI TIẾT CÔNG VIỆC ĐỊNH KỲ (BẢO TRÌ)',
        filename: 'ChiTietCongViecDinhKy',
      }
    }
    return {
      title: 'CHI TIẾT PHÂN CÔNG',
      filename: 'ChiTietPhanCong',
    }
  }

  const buildSingleExportSections = (assignment) => {
    const zone = getZoneForItem(assignment)
    const userNames = assignment.assignments?.map((a) => a.user_name).join(', ') || '-'
    const labor = getLaborExportValues(assignment)

    const laborFields = [
      ['Nhân viên', userNames],
      ['Tổng ngày công', labor.personDaysDisplay],
      ['Nhân sự/ngày', labor.headcountDisplay],
    ]

    if (assignment.work_type === 'incident') {
      return [
        {
          title: 'Thông tin công việc',
          fields: [
            ['Thời gian', formatExportDateRange(assignment.execution_date, assignment.end_date)],
            ['Khu vực', zone],
            ['Công trình', assignment.building_name || '-'],
            ['Hệ thống', assignment.system_type_name || '-'],
            ['Người phụ trách', assignment.leader_name || '-'],
            ['Trạng thái', exportStatusLabel(assignment)],
          ],
        },
        { title: 'Nhân sự & ngày công', fields: laborFields },
        {
          title: 'Nội dung',
          fields: [
            ['Mô tả', assignment.description || '-'],
            ['Phương án khắc phục', assignment.phuong_an_khac_phuc || '-'],
          ],
        },
      ]
    }
    if (assignment.work_type === 'maintenance' || isMaintenancePage) {
      return [
        {
          title: 'Thông tin công việc',
          fields: [
            ['Ngày thực hiện', formatExportDateTime(assignment.execution_date)],
            ['Ngày kết thúc', formatExportDateTime(assignment.end_date)],
            ['Khu vực', zone],
            ['Công trình', assignment.building_name || '-'],
            ['Hệ thống', assignment.system_type_name || '-'],
            ['Đợt', assignment.so_thu_tu_dot ? `Đợt ${assignment.so_thu_tu_dot}` : '-'],
            ['Người phụ trách', assignment.leader_name || '-'],
            ['Trạng thái', exportStatusLabel(assignment)],
          ],
        },
        { title: 'Nhân sự & ngày công', fields: laborFields },
        {
          title: 'Nội dung',
          fields: [
            ['Mô tả', assignment.description || '-'],
            ['Đề xuất', assignment.phuong_an_khac_phuc || '-'],
          ],
        },
      ]
    }
    return [
      {
        title: 'Thông tin công việc',
        fields: [
          ['Ngày phân công', assignment.created_at ? dayjs(assignment.created_at).format('DD/MM/YYYY HH:mm') : '-'],
          ['Khu vực', zone],
          ['Công trình', assignment.building_name || '-'],
          ['Loại thực hiện', getWorkTypeLabel(assignment.work_type)],
          ['Hệ thống', assignment.system_type_name || '-'],
          ['Ngày thực hiện', formatExportDateTime(assignment.execution_date)],
          ['Ngày kết thúc', formatExportDateTime(assignment.end_date)],
          ['Người phụ trách', assignment.leader_name || '-'],
          ['Trạng thái', exportStatusLabel(assignment)],
        ],
      },
      { title: 'Nhân sự & ngày công', fields: laborFields },
      {
        title: 'Nội dung',
        fields: [['Mô tả', assignment.description || '-']],
      },
    ]
  }

  const ensureAssignmentStaffingForExport = async (assignment) => {
    if (!assignment?.id) return assignment
    try {
      const response = await api.get(`/personnel/tasks/${assignment.id}/daily-staffing/`)
      return mergeDailyStaffingPayload(assignment, response?.data)
    } catch {
      return assignment
    }
  }

  /** Báo cáo dùng cùng lịch ngày công với màn Chi tiết, không ước tính theo cả khoảng ngày. */
  const hydrateExportStaffing = async (records) => {
    const list = records || []
    const pending = list.filter((item) => item?.id != null)
    if (!pending.length) return list
    const byId = new Map()
    const chunkSize = 6
    for (let index = 0; index < pending.length; index += chunkSize) {
      const chunk = pending.slice(index, index + chunkSize)
      const enriched = await Promise.all(chunk.map((item) => ensureAssignmentStaffingForExport(item)))
      enriched.forEach((item) => {
        if (item?.id != null) byId.set(item.id, item)
      })
    }
    return list.map((item) => byId.get(item.id) || item)
  }

  const loadExportAssignments = async () => {
    const hide = message.loading('Đang tải dữ liệu xuất...', 0)
    try {
      const params = buildPersonnelTaskListParams({
        filters,
        activeOperatingYear,
        pagination: { current: 1, pageSize: 100 },
        sortState,
      })
      const data = await fetchPersonnelTasksForExport(params, { pageSize: 100, maxPages: 100 })
      if (!data.length) {
        message.warning('Không có dữ liệu để xuất')
        return null
      }
      if (data.length >= 100 * 100) {
        message.warning('Đã xuất tối đa 10.000 bản ghi theo bộ lọc hiện tại')
      }
      return data
    } catch (error) {
      console.error(error)
      message.error('Lỗi khi tải dữ liệu xuất')
      return null
    } finally {
      hide()
    }
  }

  const getExportFootnote = (summary) => {
    const base =
      'Tổng ngày công = Σ (số NV × hệ số ca). Sáng (kết thúc ≤13:00) hoặc Chiều (bắt đầu ≥13:00) = 0.5; qua 13:00 = 1.'
    if (!summary?.estimatedCount) return base
    return `${base} Dấu * = ước tính (chưa lập lịch theo ngày) — ${summary.estimatedCount} dòng.`
  }

  const openExportOptions = (mode, scope = 'list', record = null) => {
    setExportOptions({ open: true, mode, scope, record })
  }

  const closeExportOptions = () => {
    setExportOptions((prev) => ({ ...prev, open: false }))
    setExportOptionsLoading(false)
  }

  const getAssignmentDailyTitle = (item, index) => {
    const building = item.building_name || '—'
    const system = item.system_type_name ? ` / ${item.system_type_name}` : ''
    const dot = item.so_thu_tu_dot ? ` — Đợt ${item.so_thu_tu_dot}` : ''
    return `#${index + 1} ${building}${system}${dot}`
  }

  const handleExportExcel = async ({ includeDailyDetail = false, presetData = null, buildingName = '' } = {}) => {
    const loaded = presetData || await loadExportAssignments()
    if (!loaded?.length) {
      if (presetData) message.warning('Không có dữ liệu để xuất')
      return
    }

    const hide = message.loading('Đang tính ngày công...', 0)
    let exportData = loaded
    try {
      exportData = await hydrateExportStaffing(loaded)
    } finally {
      hide()
    }

    try {
      const headers = getListExportHeaders()
      const rows = buildListExportRows(exportData)
      const { title, filename } = getListExportMeta()
      const summary = summarizeLaborExports(exportData)
      const exportDate = dayjs().format('DD/MM/YYYY HH:mm')

      const extraLines = []
      if (includeDailyDetail) {
        appendDailyDetailCsvLines(extraLines, exportData, { getTitle: getAssignmentDailyTitle })
      }

      const csvContent = buildReportCsv({
        title,
        exportDate,
        summaryLines: [
          buildingName ? `Công trình: ${buildingName}` : null,
          `Số bản ghi: ${summary.recordCount}`,
          `Tổng ngày công: ${summary.totalPersonDays}`,
          includeDailyDetail ? 'Có kèm chi tiết ngày công' : null,
        ].filter(Boolean),
        headers,
        rows,
        extraLines,
        footnote: getExportFootnote(summary),
      })

      downloadCsvFile(`${filename}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`, csvContent)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const buildListExportTableRowsHtml = (data) => {
    const rows = buildListExportRows(data)
    return rows
      .map((row) => {
        const cells = row
          .map((cell, idx) => {
            const isNum = idx === 0 || String(cell).match(/^\d+(?:[.,]\d+)?\*?$/) || String(cell).match(/^\d+–\d+$/)
            const cls = idx === 0 ? 'stt num' : isNum ? 'num' : ''
            return `<td class="${cls}">${escapeHtml(cell)}</td>`
          })
          .join('')
        return `<tr>${cells}</tr>`
      })
      .join('')
  }

  const handleExportPDF = async ({ includeDailyDetail = false, presetData = null, buildingName = '' } = {}) => {
    const loaded = presetData || await loadExportAssignments()
    if (!loaded?.length) {
      if (presetData) message.warning('Không có dữ liệu để xuất')
      return
    }

    const hide = message.loading('Đang tính ngày công...', 0)
    let exportData = loaded
    try {
      exportData = await hydrateExportStaffing(loaded)
    } finally {
      hide()
    }

    try {
      const { title } = getListExportMeta()
      const headers = getListExportHeaders()
      const summary = summarizeLaborExports(exportData)
      const exportDate = dayjs().format('DD/MM/YYYY HH:mm')
      await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName: COMPANY_NAME,
        hotline: COMPANY_HOTLINE,
        title,
        exportDate,
      })

      const extraHtml = includeDailyDetail
        ? buildDailyDetailListHtml(exportData, { getTitle: getAssignmentDailyTitle })
        : ''

      const html = buildListReportHtml({
        title,
        headerHtml,
        metaItems: [
          { label: 'Loại báo cáo', value: isMaintenancePage ? 'Bảo trì' : 'Phân công' },
          ...(buildingName ? [{ label: 'Công trình', value: buildingName }] : []),
          { label: 'Ngày xuất', value: exportDate },
          ...(includeDailyDetail ? [{ label: 'Tùy chọn', value: 'Kèm chi tiết ngày công' }] : []),
        ],
        kpis: [
          { label: 'Số bản ghi', value: String(summary.recordCount) },
        { label: 'Tổng ngày công', value: formatPersonDaysNumber(summary.totalPersonDays) },
        ],
        tableHeaders: headers,
        tableRowsHtml: buildListExportTableRowsHtml(exportData),
        extraHtml,
        footnote: getExportFootnote(summary),
        landscape: true,
      })

      openPrintHtml(html)
      message.success('Đang mở cửa sổ in PDF...')
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const handleExportPDFSingle = async (assignment, { includeDailyDetail = false } = {}) => {
    try {
      const enriched = await ensureAssignmentStaffingForExport(assignment)
      const { title } = getSingleExportMeta(enriched)
      const sections = buildSingleExportSections(enriched)
      const labor = getLaborExportValues(enriched)
      const exportDate = dayjs().format('DD/MM/YYYY HH:mm')

      if (includeDailyDetail) {
        const dailyRows = getDailyStaffingDetailRows(enriched)
        sections.push({
          title: 'Chi tiết ngày công',
          fields: dailyRows.length
            ? dailyRows.map((r) => [
                `Ngày ${r.shortLabel}`,
                `${r.names} · hệ số ${formatPersonDaysNumber(r.weight)} → ${formatPersonDaysNumber(r.personDays)} NC`,
              ])
            : [['Chi tiết', 'Chưa có lịch phân công theo ngày']],
        })
      }

      await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName: COMPANY_NAME,
        hotline: COMPANY_HOTLINE,
        title,
        exportDate,
      })

      const html = buildDetailReportHtml({
        title,
        headerHtml,
        metaItems: [
          { label: 'Công trình', value: enriched.building_name || '-' },
          { label: 'Trạng thái', value: exportStatusLabel(enriched) },
          { label: 'Ngày xuất', value: exportDate },
        ],
        kpis: [
          { label: 'Tổng ngày công', value: formatPersonDaysNumber(labor.totalPersonDays) },
          { label: 'Nhân sự/ngày', value: labor.headcountDisplay },
        ],
        sections,
        footnote: labor.isEstimate
          ? 'Tổng ngày công đang ở dạng ước tính (chưa lập lịch theo ngày).'
          : 'Tổng ngày công chỉ tính các ngày đã được phân công nhân viên.',
      })

      openPrintHtml(html)
      message.success('Đang mở cửa sổ in PDF...')
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const handleExportExcelSingle = async (assignment, { includeDailyDetail = false } = {}) => {
    try {
      const enriched = await ensureAssignmentStaffingForExport(assignment)
      const { title, filename } = getSingleExportMeta(enriched)
      const sections = buildSingleExportSections(enriched)
      const labor = getLaborExportValues(enriched)
      const dailyRows = includeDailyDetail ? getDailyStaffingDetailRows(enriched) : null

      await exportAssignmentDetailExcel({
        title,
        filenamePrefix: filename,
        sections,
        footnote: labor.isEstimate
          ? 'Tổng ngày công đang ở dạng ước tính (chưa lập lịch theo ngày).'
          : 'Tổng ngày công chỉ tính các ngày đã được phân công nhân viên.',
        dailyRows,
      })
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const handleExportBuilding = async (type, records, buildingName) => {
    const rows = (records || []).filter((item) => item?.id != null)
    if (!rows.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    if (type === 'excel') await handleExportExcel({ presetData: rows, buildingName })
    else await handleExportPDF({ presetData: rows, buildingName })
  }

  const handleConfirmExportOptions = async ({ includeDailyDetail }) => {
    const { mode, scope, record } = exportOptions
    setExportOptionsLoading(true)
    try {
      if (scope === 'single' && record) {
        if (mode === 'excel') await handleExportExcelSingle(record, { includeDailyDetail })
        else await handleExportPDFSingle(record, { includeDailyDetail })
      } else if (mode === 'excel') {
        await handleExportExcel({ includeDailyDetail })
      } else {
        await handleExportPDF({ includeDailyDetail })
      }
      closeExportOptions()
    } catch (error) {
      console.error(error)
      setExportOptionsLoading(false)
    }
  }

  const closeAssignmentDrawer = () => {
    editStaffingFetchIdRef.current += 1
    setModalVisible(false)
    setMakeup(null)
    setEditingAssignment(null)
    setSelectedWorkType(null)
    setSelectedBuildingInModal(null)
    setDailyStaffingChecked(new Map())
    form.resetFields()
  }

  const resetFormForNextCreate = (values) => {
    const keepValues = {
      work_type: values.work_type,
      category: values.category,
      zone: values.zone,
      building: values.building,
      status: values.status || 'active',
    }
    form.resetFields()
    form.setFieldsValue(keepValues)
    setSelectedBuildingInModal(values.building || null)
    setSelectedWorkType(values.work_type || null)
    setDailyStaffingChecked(new Map())
  }

  // Khi đổi khoảng ngày: giữ tick trong giao khoảng mới
  useEffect(() => {
    if (!modalVisible) return
    const cols = enumerateTaskDates(watchedExecutionDate, watchedEndDate || watchedExecutionDate)
    if (!cols.length) return
    setDailyStaffingChecked((prev) => pruneCheckedToDates(prev, cols))
  }, [modalVisible, watchedExecutionDate, watchedEndDate])

  const buildStaffingPayload = () => {
    const dateCols = enumerateTaskDates(watchedExecutionDate, watchedEndDate || watchedExecutionDate)
    const rowIds = unionUserIdsFromChecked(dailyStaffingChecked)
    const days = gridToDaysPayload(dateCols, rowIds, dailyStaffingChecked)
      .filter((day) => (day.user_ids || []).length > 0)
    return { user_ids: rowIds, days }
  }

  // Thiếu trường bắt buộc: cuộn tới ô lỗi đầu tiên (lỗi hiện ngay dưới ô)
  const handleFormFinishFailed = (info) => focusFirstError(form, info)

  const handleSubmit = async (values, { keepOpen = false } = {}) => {
    const editingTaskId = getEditingTaskId(values, editingAssignment)
    const isEditing = editingTaskId != null

    // Bảo trì: được lưu khi lưới chưa có người (bước 1 · Lên lịch — lên lịch đợt trước, giao người sau;
    // hiện ở thẻ "Chưa có nhân sự"). Loại việc khác vẫn bắt buộc ít nhất một người.
    if (!isMaintenancePage && !hasAnyDailyAssignment(dailyStaffingChecked)) {
      message.error('Vui lòng phân công ít nhất một nhân viên theo ngày')
      return
    }
    const { user_ids: staffingUserIds, days: staffingDays } = buildStaffingPayload()

    // Kiểm tra công việc đã tồn tại cho bảo trì (Khu vực -> Công trình -> Hệ thống -> Đợt)
    // Hỗ trợ cả system_type_id (single) và system_type_ids (multiple)
    const systemTypeIdsForValidation = values.system_type_ids || (values.system_type_id ? [values.system_type_id] : [])
    
    const makeupScheduleId =
      !isEditing && makeup && makeup.building === values.building && makeup.dot === values.so_thu_tu_dot && systemTypeIdsForValidation.length === 1
        ? makeup.scheduleId
        : null
    if (isMaintenancePage && values.building && systemTypeIdsForValidation.length > 0 && values.so_thu_tu_dot && !makeupScheduleId) {
      const buildingId = values.building
      const dot = values.so_thu_tu_dot
      for (const systemTypeId of systemTypeIdsForValidation) {
        try {
          const result = await checkMaintenanceDuplicate({
            building: buildingId,
            systemType: systemTypeId,
            soThuTuDot: dot,
            excludeId: isEditing ? editingTaskId : null,
          })
          if (result?.exists) {
            const systemTypeName = systemTypes.find(st => st.id === systemTypeId)?.name || systemTypeId
            message.error(`Công việc bảo trì đã tồn tại với cùng Khu vực -> Công trình -> Hệ thống "${systemTypeName}" -> Đợt ${dot}`)
            return
          }
        } catch (_) {
          // Nếu API check lỗi, để backend chặn khi create/update
        }
      }
    }
    
    // Tự động cập nhật end_date với giờ hiện tại nếu status = 'completed'
    let endDate = values.end_date ? dayjs(values.end_date) : null
    if (values.status === 'completed' && !endDate) {
      endDate = dayjs()
    }
    
    // Đảm bảo work_type luôn có giá trị dựa trên route
    const workType = values.work_type || (isMaintenancePage ? 'maintenance' : null)
    const useDateTimeFormat = isMaintenancePage
    
    // Xử lý system_type_ids (có thể là array hoặc single value)
    // Ưu tiên system_type_ids (multiple selection) nếu có
    const systemTypeIds = values.system_type_ids || (values.system_type_id ? [values.system_type_id] : null)
    const systemTypeIdsArray = Array.isArray(systemTypeIds) ? systemTypeIds : (systemTypeIds ? [systemTypeIds] : [])
    
    console.log('[handleSubmit] values.system_type_ids:', values.system_type_ids)
    console.log('[handleSubmit] values.system_type_id:', values.system_type_id)
    console.log('[handleSubmit] systemTypeIds:', systemTypeIds)
    console.log('[handleSubmit] systemTypeIdsArray:', systemTypeIdsArray)
    console.log('[handleSubmit] systemTypeIdsArray.length:', systemTypeIdsArray.length)
    console.log('[handleSubmit] isMaintenancePage:', isMaintenancePage)
    console.log('[handleSubmit] editingTaskId:', editingTaskId)
    console.log('[handleSubmit] isEditing:', isEditing)
    
    // Nếu đang edit, chỉ cập nhật một task (task_id lưu trong form để tránh mất context khi submit)
    if (isEditing) {
      const payload = {
        work_type: workType,
        building: values.building,
        leader: values.leader,
        user_ids: staffingUserIds,
        days: staffingDays,
        execution_date: values.execution_date
          ? (useDateTimeFormat ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss') : dayjs(values.execution_date).format('YYYY-MM-DD'))
          : null,
        end_date: endDate
          ? (useDateTimeFormat ? dayjs(endDate).format('YYYY-MM-DDTHH:mm:ss') : dayjs(endDate).format('YYYY-MM-DD'))
          : null,
        so_thu_tu_dot: values.so_thu_tu_dot || null,
        system_type: systemTypeIdsArray[0] || null,
        description: values.description || null,
        status: values.status || 'active',
        ...(isMaintenancePage ? plannedDaysPayload(values) : {}),
      }

      console.log('Submitting payload (edit):', payload)
      
      // Người bị rút khỏi lưới (từ hôm nay) → hỏi nguyên nhân, gửi kèm tin Telegram
      const reasonHeaders = await confirmStaffingRemoval({
        loadBefore: async () => (await api.get(`/personnel/tasks/${editingTaskId}/daily-staffing/`))?.data?.days,
        afterDays: staffingDays,
        nameOf: nameLookup(users, leaderUsers),
      })
      if (reasonHeaders === null) return

      try {
        const response = await api.patch(`/personnel/tasks/${editingTaskId}/`, payload, { headers: reasonHeaders })
        message.success('Cập nhật phân công thành công')
        
        if (response.data?.warning) {
          message.warning(response.data.warning)
        }
        
        closeAssignmentDrawer()
        fetchAssignments()
      } catch (error) {
        console.error('Error updating assignment:', error)
        console.error('Error response:', error.response?.data)
        console.error('Payload sent:', payload)
        
        const errorDetail = error.response?.data
        let errorMessage = 'Có lỗi xảy ra'
        
        if (errorDetail) {
          if (errorDetail.detail) {
            errorMessage = errorDetail.detail
          } else if (typeof errorDetail === 'object') {
            const errorFields = Object.keys(errorDetail)
            if (errorFields.length > 0) {
              errorMessage = errorFields.map(field => {
                const fieldErrors = Array.isArray(errorDetail[field]) ? errorDetail[field].join(', ') : errorDetail[field]
                return `${field}: ${fieldErrors}`
              }).join('\n')
            } else {
              errorMessage = JSON.stringify(errorDetail)
            }
          } else {
            errorMessage = String(errorDetail)
          }
        }
        
        message.error(errorMessage)
      }
      return
    }
    
    // Nếu đang tạo mới và có system_type_ids (array) với nhiều hơn 1 hệ thống, tạo nhiều tasks (mỗi hệ thống một dòng)
    // Kiểm tra: nếu values.system_type_ids tồn tại và là array với length > 1, HOẶC systemTypeIdsArray có length > 1
    const isMultipleSystemTypes = (values.system_type_ids && Array.isArray(values.system_type_ids) && values.system_type_ids.length > 1) || 
                                  (systemTypeIdsArray.length > 1)
    
    console.log('[handleSubmit] ===== DEBUG INFO =====')
    console.log('[handleSubmit] values.system_type_ids:', values.system_type_ids)
    console.log('[handleSubmit] values.system_type_id:', values.system_type_id)
    console.log('[handleSubmit] systemTypeIds:', systemTypeIds)
    console.log('[handleSubmit] systemTypeIdsArray:', systemTypeIdsArray)
    console.log('[handleSubmit] systemTypeIdsArray.length:', systemTypeIdsArray.length)
    console.log('[handleSubmit] isMultipleSystemTypes:', isMultipleSystemTypes)
    console.log('[handleSubmit] editingAssignment:', editingAssignment)
    
    if (!isEditing && isMultipleSystemTypes) {
      console.log('[handleSubmit] ✓ Creating multiple tasks for system types:', systemTypeIdsArray)
      
      try {
        // Tạo từng task một cách tuần tự để đảm bảo tất cả được tạo thành công
        const createdTasks = []
        const warnings = []
        
        for (const systemTypeId of systemTypeIdsArray) {
          const payload = {
            work_type: workType,
            building: values.building,
            leader: values.leader,
            user_ids: staffingUserIds,
            days: staffingDays,
            execution_date: values.execution_date
              ? (useDateTimeFormat ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss') : dayjs(values.execution_date).format('YYYY-MM-DD'))
              : null,
            end_date: endDate
              ? (useDateTimeFormat ? dayjs(endDate).format('YYYY-MM-DDTHH:mm:ss') : dayjs(endDate).format('YYYY-MM-DD'))
              : null,
            so_thu_tu_dot: values.so_thu_tu_dot || null,
            system_type: systemTypeId,
            description: values.description || null,
            status: values.status || 'active',
            ...(isMaintenancePage ? plannedDaysPayload(values) : {}),
          }
          
          console.log(`[handleSubmit] Creating task ${createdTasks.length + 1}/${systemTypeIdsArray.length} for system_type ${systemTypeId}:`, payload)
          
          try {
            const response = await api.post('/personnel/tasks/', payload)
            createdTasks.push(response.data)
            
            if (response.data?.warning) {
              warnings.push(response.data.warning)
            }
            
            console.log(`[handleSubmit] ✓ Created task for system_type ${systemTypeId}:`, response.data)
          } catch (taskError) {
            console.error(`Error creating task for system_type ${systemTypeId}:`, taskError)
            // Tiếp tục tạo các task khác ngay cả khi một task lỗi
            const errorDetail = taskError.response?.data
            const errorMsg = errorDetail?.detail || errorDetail || 'Lỗi không xác định'
            warnings.push(`Hệ thống ${systemTypes.find(st => st.id === systemTypeId)?.name || systemTypeId}: ${errorMsg}`)
          }
        }
        
        if (createdTasks.length > 0) {
          message.success(`Đã tạo ${createdTasks.length}/${systemTypeIdsArray.length} phân công thành công`)
          await fetchAssignments()
          if (keepOpen) {
            resetFormForNextCreate(values)
          } else {
            closeAssignmentDrawer()
          }
        } else {
          message.error('Không thể tạo phân công nào')
        }
        
        if (warnings.length > 0) {
          warnings.forEach(warning => message.warning(warning))
        }
      } catch (error) {
        console.error('Error creating assignments:', error)
        const errorDetail = error.response?.data
        let errorMessage = 'Có lỗi xảy ra khi tạo phân công'
        
        if (errorDetail) {
          if (errorDetail.detail) {
            errorMessage = errorDetail.detail
          } else if (typeof errorDetail === 'object') {
            errorMessage = JSON.stringify(errorDetail)
          } else {
            errorMessage = String(errorDetail)
          }
        }
        
        message.error(errorMessage)
      }
      return
    }
    
    // Tạo một task duy nhất
    const payload = {
      work_type: workType,
      building: values.building,
      leader: values.leader,
      user_ids: staffingUserIds,
      days: staffingDays,
      execution_date: values.execution_date
        ? (useDateTimeFormat ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss') : dayjs(values.execution_date).format('YYYY-MM-DD'))
        : null,
      end_date: endDate
        ? (useDateTimeFormat ? dayjs(endDate).format('YYYY-MM-DDTHH:mm:ss') : dayjs(endDate).format('YYYY-MM-DD'))
        : null,
      so_thu_tu_dot: values.so_thu_tu_dot || null,
      system_type: systemTypeIdsArray[0] || null,
      description: values.description || null,
      status: values.status || 'active',
      ...(isMaintenancePage ? plannedDaysPayload(values) : {}),
      ...(makeupScheduleId ? { makeup_schedule_id: makeupScheduleId } : {}),
    }

    console.log('Submitting payload:', payload)
    
    try {
      const response = await api.post('/personnel/tasks/', payload)
      message.success('Tạo phân công thành công')
      
      if (response.data?.warning) {
        message.warning(response.data.warning)
      }
      
      fetchAssignments()
      if (keepOpen) {
        resetFormForNextCreate(values)
      } else {
        closeAssignmentDrawer()
      }
    } catch (error) {
      console.error('Error saving assignment:', error)
      console.error('Error response:', error.response?.data)
      console.error('Payload sent:', payload)
      
      // Hiển thị lỗi chi tiết từ backend
      const errorDetail = error.response?.data
      let errorMessage = 'Có lỗi xảy ra'
      
      if (errorDetail) {
        if (errorDetail.detail) {
          errorMessage = errorDetail.detail
        } else if (typeof errorDetail === 'object') {
          // Nếu là object với validation errors
          const errorFields = Object.keys(errorDetail)
          if (errorFields.length > 0) {
            errorMessage = errorFields.map(field => {
              const fieldErrors = Array.isArray(errorDetail[field]) ? errorDetail[field].join(', ') : errorDetail[field]
              return `${field}: ${fieldErrors}`
            }).join('\n')
          } else {
            errorMessage = JSON.stringify(errorDetail)
          }
        } else {
          errorMessage = String(errorDetail)
        }
      }
      
      message.error(errorMessage)
    }
  }

  const getWorkTypeLabel = (type) => {
    const labels = {
      maintenance: 'Bảo trì',
      incident: 'Sự cố',
      construction: 'Thi công',
    }
    return labels[type] || type
  }

  const getStatusOptions = (workType) => {
    if (workType === 'maintenance') {
      return [
        { value: 'pending', label: 'Chờ thực hiện' },
        { value: 'in_progress', label: 'Đang làm' },
        { value: 'completed', label: 'Hoàn thành' },
      ]
    } else if (workType === 'incident') {
      return [
        { value: 'in_progress', label: 'Đang làm' },
        { value: 'completed', label: 'Hoàn thành' },
      ]
    } else if (workType === 'construction') {
      return [
        { value: 'in_progress', label: 'Đang làm' },
        { value: 'completed', label: 'Hoàn thành' },
      ]
    }
    return [
      { value: 'in_progress', label: 'Đang làm' },
      { value: 'completed', label: 'Hoàn thành' },
    ]
  }

  const getStatusLabel = (status, workType = null) => {
    // Nếu có work_type, dùng mapping theo work_type (active = đang làm, legacy)
    if (workType) {
      const normalized = status === 'active' ? 'in_progress' : (status || 'pending')
      const options = getStatusOptions(workType)
      const option = options.find(opt => opt.value === normalized)
      if (option) return option.label
    }
    
    // Fallback cho các status cũ
    const labels = {
      pending: 'Chờ thực hiện',
      active: 'Đang làm',
      'in_progress': 'Đang làm',
      completed: 'Hoàn thành',
    }
    return labels[status] || status
  }

  const getStatusColor = (status) => {
    const colors = {
      pending: 'default',
      'in_progress': 'processing',
      completed: 'success',
      active: 'processing',
    }
    return colors[status] || 'default'
  }

  // Server đã sắp xếp; giữ reference ổn định cho Table
  const sortedAssignments = assignments

  const tablePageSize = Number(pagination.pageSize) || 10
  const tableCurrent = Number(pagination.current) || 1

  const columns = buildAssignmentsColumns({
    isMaintenancePage,
    tableCurrent,
    tablePageSize,
    sortState,
    buildings,
    buildingsTree,
    getWorkTypeLabel,
    getStatusOptions,
    getStatusLabel,
    getStatusColor,
    handleStatusChange,
    handleComplete,
    handleView,
    handleEdit,
    handleDelete,
    canEdit,
    canDelete,
  })

  const customerFilters = useCustomerFilters({ value: filters, onChange: (patch) => patchFilters(patch) })
  const patchFilters = (patch, replace = false) => {
    if (replace) {
      setFilters({ ...patch, task_id: patch.task_id ?? null })
      return
    }
    setFilters((prev) => {
      const next = { ...prev, ...patch }
      // User đổi bộ lọc thủ công → bỏ pin FAB (trừ khi patch cố ý giữ task_id)
      if (prev.task_id != null && patch.task_id === undefined) {
        next.task_id = null
      }
      return next
    })
  }

  const mediaBaseUrl = api.defaults.baseURL?.replace('/api', '') || 'http://localhost:8000'

  const emptyStateTitle = isMaintenancePage
    ? 'Chưa có công việc định kỳ phù hợp bộ lọc'
    : 'Chưa có dữ liệu điều phối công việc'

  const usePlainTableCard = isMaintenancePage
  const showMobileList = isMobile && usePlainTableCard

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (filters.category) count += 1
    if (filters.zone) count += 1
    if (filters.building) count += 1
    if (filters.system_type) count += 1
    if (filters.dot) count += 1
    if (filters.leader) count += 1
    if (filters.user) count += 1
    if (filters.status) count += 1
    if (filters.search) count += 1
    if (filters.date_range) count += 1
    if (filters.task_id) count += 1
    if (filters.attention) count += 1
    return count
  }, [filters])

  const operatingYearOptions = useMemo(() => {
    const currentYear = dayjs().year()
    const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
    const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
    return [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])]
      .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
      .sort((a, b) => b - a)
      .map((y) => ({ label: String(y), value: y }))
  }, [operatingYearsList, activeOperatingYear])

  const handleClearFilters = () => {
    setFilters(buildDefaultFiltersByRoute({ isMaintenancePage, user: currentUser }))
  }

  const handleOperatingYearChange = (y) => {
    setFilters((prev) => (prev.task_id != null ? { ...prev, task_id: null } : prev))
    setActiveOperatingYear(y ?? null)
  }

  // ── Layout mới trang Điều phối bảo trì (chỉ trình bày; số liệu / handler như cũ) ──
  const canSeeSchedule = canViewModule(currentUser, 'hr_schedule')
  const weekBoard = useMaintenanceWeekBoard({
    weekStart: calendarWeek,
    enabled: isMaintenancePage && maintenanceView === 'calendar' && canSeeSchedule,
  })
  const calendarDays = buildWeekDays(weekBoard.board, calendarWeek)
  const calendarRows = buildTechRows(weekBoard.board, calendarDays)

  const toggleQueueGroup = (key) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const maintenanceQueueItems = queueRecords.map((r) => toMaintenanceStepItem(toMaintenanceQueueItem(r, {
    canEdit,
    onComplete: handleComplete,
    onEdit: handleEdit,
  })))
  // ≥ 1200px ở Hàng đợi: bấm việc mở khung chi tiết bên cạnh; còn lại mở modal chi tiết như cũ
  const inlineDetail = Boolean(screens.xl) && maintenanceView === 'queue'
  const selectedQueueItem = inlineDetail && selectedQueueId != null
    ? maintenanceQueueItems.find((i) => i.key === selectedQueueId) || null
    : null
  const openFromQueue = (record) => {
    if (inlineDetail) setSelectedQueueId(record.id)
    else handleView(record)
  }

  /** Bấm khối trên lịch: tải việc (chỉ đọc) rồi mở modal chi tiết sẵn có */
  const openTaskFromCalendar = async (taskId) => {
    try {
      const res = await api.get(`/personnel/tasks/${taskId}/`)
      if (res?.data) handleView(res.data)
    } catch (err) {
      message.error('Không tải được việc bảo trì')
    }
  }

  const dispatchRounds = dispatchData?.rounds
  const dispatchTasks = dispatchData?.tasks || {}
  const dispatchHeadline = dispatchRounds
    ? `${dispatchRounds.overdue_unplanned_buildings ?? 0} công trình quá hạn chưa điều phối · ${dispatchData?.task_buildings?.late ?? dispatchTasks.late ?? 0} công trình quá ngày kết thúc`
    : null
  const dispatchKpiKey = needState ? `need:${needState}` : (filters.attention ? `attention:${filters.attention}` : null)
  // Mọi thẻ đếm CÔNG TRÌNH (một công trình nhiều hệ thống / đợt = 1) — cùng đơn vị với Bảo trì quá hạn / Tới hạn.
  // Bấm thẻ việc → danh sách hiện từng việc (mỗi hệ thống · đợt một dòng), số việc ghi trong «?».
  const dispatchBuildings = dispatchData?.task_buildings || {}
  const taskCt = (key) => dispatchBuildings[key] ?? dispatchTasks[key]
  const taskHint = (text, key) => `${text} · ${dispatchTasks[key] ?? 0} việc (mỗi hệ thống · đợt một việc)`
  const dispatchTiles = [
    dispatchRounds && {
      key: 'need:overdue',
      label: 'Bảo trì quá hạn',
      value: dispatchRounds.overdue_buildings,
      suffix: 'CT',
      tone: dispatchRounds.overdue_buildings ? 'danger' : 'neutral',
      hint: `${dispatchRounds.overdue_unplanned_buildings} chưa điều phối · ${dispatchRounds.overdue_scheduled_buildings} đã lên lịch trễ`,
    },
    {
      key: 'attention:late',
      label: 'Quá ngày kết thúc',
      value: taskCt('late'),
      suffix: 'CT',
      tone: dispatchTasks.late ? 'danger' : 'neutral',
      hint: taskHint('Hết ngày làm, chưa xác nhận hoàn thành', 'late'),
    },
    {
      key: 'attention:today',
      label: 'Làm hôm nay',
      value: taskCt('today'),
      suffix: 'CT',
      tone: dispatchTasks.today ? 'info' : 'neutral',
      hint: taskHint('Hôm nay nằm trong khoảng ngày làm', 'today'),
    },
    dispatchRounds && {
      key: 'need:due',
      label: `Tới hạn ≤ ${dispatchData.due_days} ngày`,
      value: dispatchRounds.due_buildings,
      suffix: 'CT',
      tone: dispatchRounds.due_buildings ? 'warning' : 'neutral',
      hint: `${dispatchRounds.need_due_buildings} chưa điều phối · nên lên lịch trước`,
    },
  ].filter(Boolean)
  // Thẻ theo 4 bước (Lên lịch → Có người làm → Đang làm → Hoàn thành), cùng luật cột «Bước» của danh sách:
  // Đang làm = lưới có người + đã tới ngày bắt đầu. Công trình có việc ở nhiều bước được tính ở mỗi bước đó.
  const dispatchStepTiles = [
    {
      key: 'attention:step_scheduled',
      groupStart: true,
      label: '1 · Lên lịch',
      value: taskCt('step_scheduled'),
      suffix: 'CT',
      tone: dispatchTasks.step_scheduled ? 'warning' : 'neutral',
      hint: taskHint('Đã lưu việc, lưới phân công theo ngày chưa có người — mở việc để xếp người', 'step_scheduled'),
    },
    {
      key: 'attention:step_staffed',
      label: '2 · Có người làm',
      value: taskCt('step_staffed'),
      suffix: 'CT',
      tone: 'neutral',
      hint: taskHint('Lưới đã có người, chưa tới ngày bắt đầu — tự sang Đang làm từ ngày bắt đầu', 'step_staffed'),
    },
    {
      key: 'attention:step_working',
      label: '3 · Đang làm',
      value: taskCt('step_working'),
      suffix: 'CT',
      tone: dispatchTasks.step_working ? 'info' : 'neutral',
      hint: taskHint('Có người + đã tới ngày, chưa xác nhận Hoàn thành', 'step_working'),
    },
    {
      key: 'attention:step_done',
      label: `4 · Hoàn thành T${dayjs().month() + 1}`,
      value: taskCt('step_done'),
      suffix: 'CT',
      tone: dispatchTasks.step_done ? 'success' : 'neutral',
      hint: taskHint('Đã xác nhận Hoàn thành, ngày kết thúc trong tháng này', 'step_done'),
    },
  ]
  const dispatchSummary = [
    {
      key: 'attention:upcoming',
      label: <><b>{taskCt('upcoming') ?? 0}</b> CT sắp bắt đầu ({dispatchData?.upcoming_days ?? 7} ngày)</>,
    },
  ].filter(Boolean)

  // Bộ lọc của trang chỉ tác dụng ở Theo công trình và Danh sách (Hàng đợi / Lịch có nguồn riêng)
  const filtersApply = maintenanceView === 'board' || maintenanceView === 'table'
  // Theo công trình: ô Đợt · Trạng thái trùng với ma trận đợt → ẩn (ô tìm của danh sách công trình bỏ, dùng ô tìm của thanh lọc),
  // nếu còn đặt từ Danh sách thì hiện thành thẻ có nút bỏ trên thanh lọc
  const isBoardView = maintenanceView === 'board'

  // Theo công trình xem cả năm vận hành: khoảng ngày mặc định (±3 ngày, người dùng chưa chọn) được bỏ khi vào tab
  // và trả lại khi rời tab, để Danh sách giữ mặc định cũ. Khoảng ngày người dùng tự chọn thì giữ nguyên.
  const isDefaultDateRange = (range) => {
    if (!Array.isArray(range) || range.length !== 2) return false
    const [from, to] = buildDefaultMaintenanceDateRange()
    return Boolean(range[0]?.isSame?.(from, 'day') && range[1]?.isSame?.(to, 'day'))
  }
  const changeMaintenanceView = (next) => {
    if (next === 'board' && isDefaultDateRange(filters.date_range)) {
      boardYearRangeRef.current = true
      patchFilters({ date_range: null })
    } else if (next !== 'board' && boardYearRangeRef.current) {
      boardYearRangeRef.current = false
      if (!filters.date_range) patchFilters({ date_range: buildDefaultMaintenanceDateRange() })
    }
    setMaintenanceView(next)
  }

  const dispatchViewOptions = [
    { label: 'Hàng đợi', value: 'queue' },
    canSeeSchedule && { label: isMobile ? 'Lịch KTV' : 'Lịch theo kỹ thuật viên', value: 'calendar' },
    { label: isMobile ? 'Công trình' : 'Theo công trình', value: 'board' },
    { label: 'Danh sách', value: 'table' },
  ].filter(Boolean)

  const reloadDispatchPage = () => {
    fetchAssignments()
    if (maintenanceView === 'calendar') weekBoard.reload()
  }

  const dispatchDesktopActions = (
    <>
      <ReloadButton onClick={reloadDispatchPage} />
      <ExportMenu
        items={[
          { key: 'excel', label: 'Xuất Excel', onClick: () => openExportOptions('excel', 'list') },
          { key: 'pdf', label: 'Xuất PDF', onClick: () => openExportOptions('pdf', 'list') },
          { key: 'print', label: 'In', onClick: () => openExportOptions('print', 'list') },
        ]}
      />
      {canCreate && (
        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
          Thêm phân công
        </Button>
      )}
    </>
  )

  // Thanh lọc mới (Theo công trình + Danh sách; Hàng đợi / Lịch có nguồn riêng)
  const placeTree = buildPlaceTreeData(buildingsTree)
  // Theo công trình chọn công trình ở danh sách bên trái → cây Nơi chỉ tới Khu vực
  const placeTreeNoBuildings = buildZoneTreeData(buildingsTree)
  const dispatchAttentionReason = filters.attention
    ? `Đang xem thẻ «${DISPATCH_ATTENTION_LABELS[filters.attention] || filters.attention}» — tính mọi thời điểm. Bỏ thẻ để lọc theo khoảng ngày / trạng thái.`
    : null
  const defaultRange = buildDefaultMaintenanceDateRange()
  const listUsesDefaultRange = !isTechnicianRole(currentUser)
  const resetDispatchFilters = () => {
    handleClearFilters()
    if (isBoardView) patchFilters({ date_range: null })
  }
  const dispatchFilterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.search,
        options: [],
        placeholder: 'Công trình / khu vực / hệ thống / người phụ trách',
        onChange: (v) => patchFilters({ search: v || '' }),
      }}
      period={{
        value: Array.isArray(filters.date_range) && filters.date_range.length === 2
          ? { start: filters.date_range[0], end: filters.date_range[1] }
          : null,
        onChange: (p) => patchFilters({ date_range: p ? [p.start.startOf('day'), p.end.startOf('day')] : null }),
        emptyLabel: activeOperatingYear ? `Cả năm ${activeOperatingYear}` : 'Mọi ngày',
        // Năm vận hành chọn trong nút Thời gian (bỏ ô Năm vận hành rời trên thanh công cụ)
        years: { value: activeOperatingYear, options: operatingYearOptions, onChange: handleOperatingYearChange },
        extraPresets: !isBoardView && listUsesDefaultRange
          ? [{ key: 'default', label: 'Quanh hôm nay (±3 ngày)', start: defaultRange[0], end: defaultRange[1] }]
          : [],
        disabled: Boolean(filters.attention),
        disabledReason: dispatchAttentionReason,
      }}
      fields={[
        {
          key: 'place',
          label: 'Nơi',
          type: 'tree',
          width: 170,
          treeData: isBoardView ? placeTreeNoBuildings : placeTree,
          value: isBoardView
            ? placeValue({ category: filters.category, zone: filters.zone })
            : placeValue(filters),
          onChange: (v) => patchFilters(placePatch(v)),
        },
        {
          key: 'system_type',
          label: 'Hệ thống',
          value: filters.system_type,
          options: (effectiveSystemTypes || []).map((st) => ({ value: st.id, label: st.name })),
          onChange: (v) => patchFilters({ system_type: v }),
        },
        {
          key: 'dot',
          label: 'Đợt',
          hidden: isBoardView,
          width: 110,
          value: filters.dot,
          options: (availableDots || []).map((dot) => ({ value: dot, label: `Đợt ${dot}` })),
          onChange: (v) => patchFilters({ dot: v }),
        },
        {
          key: 'status',
          label: 'Trạng thái',
          hidden: isBoardView,
          value: filters.status,
          options: [
            { value: 'pending', label: 'Chờ thực hiện' },
            { value: 'in_progress', label: 'Đang làm' },
            { value: 'completed', label: 'Hoàn thành' },
          ],
          onChange: (v) => patchFilters({ status: v }),
          disabled: Boolean(filters.attention),
          disabledReason: dispatchAttentionReason,
        },
        ...customerFilters.fields,
        {
          key: 'leader',
          label: 'Phụ trách',
          more: true,
          hidden: lockOwnLeader,
          value: filters.leader,
          options: peopleOptions(leaderUsers),
          onChange: (v) => patchFilters({ leader: v }),
        },
        {
          key: 'user',
          label: 'Nhân viên',
          more: true,
          value: filters.user,
          options: peopleOptions(users),
          onChange: (v) => patchFilters({ user: v }),
        },
      ]}
      tags={[
        filters.attention && {
          key: 'attention',
          label: `Thẻ: ${DISPATCH_ATTENTION_LABELS[filters.attention] || filters.attention} (mọi thời điểm)`,
          onClear: () => patchFilters({ attention: null }),
        },
        filters.task_id && {
          key: 'task',
          label: 'Chỉ việc mở từ liên kết',
          onClear: () => patchFilters({ task_id: null }),
        },
        isBoardView && filters.building && {
          key: 'building',
          label: 'Công trình (đặt ở Danh sách)',
          onClear: () => patchFilters({ building: null }),
        },
        isBoardView && filters.dot && {
          key: 'dot',
          label: `Đợt ${filters.dot} (đặt ở Danh sách)`,
          onClear: () => patchFilters({ dot: null }),
        },
        isBoardView && filters.status && {
          key: 'status',
          label: 'Trạng thái (đặt ở Danh sách)',
          onClear: () => patchFilters({ status: null }),
        },
      ]}
      onReset={resetDispatchFilters}
    />
  )

  return (
    <div
      className={usePlainTableCard ? 'assignments-table-page' : undefined}
      style={{ background: 'transparent', minHeight: '100%' }}
    >
      {completeModal}
      {/* Đầu trang + thẻ + chọn kiểu xem */}
      {isMaintenancePage ? (
        <div className="dispatch-page-top">
          <PageHeader headline={dispatchHeadline} actions={isMobile ? null : dispatchDesktopActions}>
            {isMobile && (
              <div className="mnt-m-toolbar">
                <div className="mnt-m-toolbar-row">
                  {canCreate && (
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleCreate}
                      className="mnt-m-btn-add mnt-m-btn-add-text"
                    >
                      Thêm phân công
                    </Button>
                  )}
                  <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                    <Tooltip title="Làm mới">
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={reloadDispatchPage}
                        loading={loading}
                        className="mnt-m-btn-icon mnt-m-btn-reload"
                        aria-label="Làm mới"
                      />
                    </Tooltip>
                    <ExportMenuButton
                      iconOnly
                      onPrint={() => openExportOptions('print', 'list')}
                      onExcel={() => openExportOptions('excel', 'list')}
                      onPdf={() => openExportOptions('pdf', 'list')}
                    />
                  </div>
                </div>
              </div>
            )}
          </PageHeader>


          {/* 4 thẻ cần xử lý | 4 thẻ theo bước — một hàng (hẹp hơn 1280px: 2 hàng × 4) */}
          <KpiFilterCards
            compact
            items={[...dispatchTiles, ...dispatchStepTiles]}
            loading={dispatchLoading && !dispatchData}
            activeKey={dispatchKpiKey}
            onSelect={handleSelectDispatchKpi}
          />

          {/* Dòng «N CT sắp bắt đầu» nằm bên phải hàng chọn kiểu xem; bảng Cần điều phối mở (không có hàng đó) thì để riêng */}
          {needState && (
            <SummaryList items={dispatchSummary} activeKey={dispatchKpiKey} onSelect={handleSelectDispatchKpi} />
          )}

          {/* Theo công trình / Danh sách: thẻ đang xem hiện trên thanh lọc */}
          {!needState && filters.attention && !filtersApply && (
            <Alert
              type="info"
              showIcon
              className="dispatch-attention-alert"
              message={`Đang xem: ${DISPATCH_ATTENTION_LABELS[filters.attention] || filters.attention} — mọi thời điểm, không theo năm / khoảng ngày / trạng thái.`}
              action={<Button size="small" onClick={() => patchFilters({ attention: null })}>Bỏ lọc</Button>}
            />
          )}

          {needState && (
            <NeedDispatchPanel
              data={dispatchData}
              loading={dispatchLoading}
              state={needState}
              onStateChange={setNeedState}
              onDispatch={handleDispatchRound}
              onOpenTask={(row) => {
                setNeedState(null)
                const next = new URLSearchParams(searchParams)
                next.delete('need')
                next.set('id', String(row.task_id))
                setSearchParams(next, { replace: true })
              }}
              onClose={() => { setNeedState(null); setNeedOnlyUnplanned(false) }}
              canCreate={canCreate}
              isMobile={isMobile}
              defaultOnlyUnplanned={needOnlyUnplanned}
            />
          )}

          {/* Gợi ý xếp lịch — giai đoạn sau */}
          <SuggestionBar visible={false} />

          {!needState && (
            <ViewSwitch
              value={maintenanceView}
              onChange={changeMaintenanceView}
              options={dispatchViewOptions}
              extra={(
                <>
                  {maintenanceView === 'queue' && (
                    <Input.Search
                      allowClear
                      placeholder="Tìm công trình, hệ thống, người…"
                      value={queueKeyword}
                      onChange={(e) => setQueueKeyword(e.target.value)}
                      aria-label="Tìm việc trong hàng đợi"
                    />
                  )}
                  <SummaryList items={dispatchSummary} activeKey={dispatchKpiKey} onSelect={handleSelectDispatchKpi} />
                </>
              )}
            />
          )}

          {!needState && filtersApply && dispatchFilterBar}
        </div>
      ) : (
        <Card className="fade-in glass" style={{ marginBottom: 16 }}>
          <AssignmentsActionBar
            isMaintenancePage={isMaintenancePage}
            filterVisible={filterVisible}
            onToggleFilter={() => setFilterVisible(!filterVisible)}
            activeFilterCount={activeFilterCount}
            onCreate={handleCreate}
            canCreate={canCreate}
            onRefresh={fetchAssignments}
            activeOperatingYear={activeOperatingYear}
            onOperatingYearChange={handleOperatingYearChange}
            operatingYearsList={operatingYearsList}
            onPrint={() => openExportOptions('print', 'list')}
            onExportExcel={() => openExportOptions('excel', 'list')}
            onExportPDF={() => openExportOptions('pdf', 'list')}
          />
        </Card>
      )}

      {/* Nội dung theo kiểu xem (ẩn khi đang mở bảng Cần điều phối) */}
      {isMaintenancePage && needState ? null : isMaintenancePage && maintenanceView === 'queue' ? (
        <>
        <OverdueDispatchGroup
          rows={dispatchData?.rows || []}
          count={dispatchRounds?.overdue_unplanned_buildings}
          canCreate={canCreate}
          onDispatch={handleDispatchRound}
          onShowAll={() => { setNeedOnlyUnplanned(true); setNeedState('overdue') }}
        />
        <div className="dispatch-queue-layout">
          <StepQueue
            items={maintenanceQueueItems}
            loading={queueLoading}
            labels={MAINTENANCE_QUEUE_LABELS}
            hints={MAINTENANCE_QUEUE_HINTS}
            keyword={queueKeyword}
            collapsed={collapsedGroups}
            onToggleGroup={toggleQueueGroup}
            selectedKey={selectedQueueItem?.key ?? null}
            columns={['Công trình · hệ thống', 'Tiến độ', 'Phụ trách · nhân viên', 'Hạn']}
            unassignedLabel="Chưa có phụ trách"
            emptyText="Không có việc bảo trì đang thực hiện"
            onOpen={openFromQueue}
          />
          {selectedQueueItem && (
            <MaintenanceDetailPanel
              item={selectedQueueItem}
              onClose={() => setSelectedQueueId(null)}
              onOpenFull={handleView}
            />
          )}
        </div>
        </>
      ) : isMaintenancePage && maintenanceView === 'calendar' ? (
        <div className="dispatch-cal-layout">
          <PendingDispatchList
            rows={dispatchData?.rows || []}
            loading={dispatchLoading}
            canCreate={canCreate}
            onDispatch={handleDispatchRound}
            onShowAll={() => setNeedState('overdue')}
          />
          <TechWeekCalendar
            days={calendarDays}
            rows={calendarRows}
            loading={weekBoard.loading}
            error={weekBoard.error}
            weekLabel={calendarWeekLabel(calendarWeek)}
            summary={weekBoard.board ? weekSummary(calendarRows) : null}
            onPrev={() => setCalendarWeek((w) => w.subtract(7, 'day'))}
            onNext={() => setCalendarWeek((w) => w.add(7, 'day'))}
            onToday={() => setCalendarWeek(weekStartOf())}
            onOpenTask={openTaskFromCalendar}
          />
        </div>
      ) : isMaintenancePage && maintenanceView === 'board' ? (
        <Spin spinning={loading}>
          <MaintenanceSiteBoard
            showSearch={false}
            items={sortedAssignments}
            rounds={boardRounds}
            loading={loading}
            canEdit={canEdit}
            canDelete={canDelete}
            onView={handleView}
            onEdit={handleEdit}
            onComplete={handleComplete}
            onDelete={handleDelete}
            onExportBuilding={handleExportBuilding}
          />
        </Spin>
      ) : showMobileList ? (
        <>
          <Spin spinning={loading}>
            <AssignmentsMobileList
              items={sortedAssignments}
              canEdit={canEdit}
              canDelete={canDelete}
              onView={handleView}
              onEdit={handleEdit}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
          </Spin>
          {listTotal > 0 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                marginTop: 12,
                paddingBottom: 16,
              }}
            >
              <Pagination
                size="small"
                current={tableCurrent}
                pageSize={tablePageSize}
                total={listTotal}
                showSizeChanger
                pageSizeOptions={[10, 20, 50, 100]}
                onChange={(page, pageSize) => {
                  setPagination({
                    current: page,
                    pageSize: pageSize || tablePageSize,
                  })
                }}
              />
            </div>
          )}
        </>
      ) : usePlainTableCard ? (
        <Card
          className="fade-in glass assignments-table-card"
        >
          <BulkBar count={selectedListIds.length} onClear={() => setSelectedListIds([])}>
            {canEdit && (
              <Popconfirm
                title={`Xác nhận hoàn thành ${selectedCompletable.length} việc?`}
                description={selectedCompletable.length < selectedListIds.length ? 'Chỉ việc chưa hoàn thành mới được cập nhật.' : undefined}
                okText="Hoàn thành"
                cancelText="Hủy"
                disabled={!selectedCompletable.length}
                onConfirm={async () => {
                  await handleComplete(selectedCompletable)
                  setSelectedListIds([])
                }}
              >
                <Button size="small" icon={<CheckOutlined />} disabled={!selectedCompletable.length}>
                  Hoàn thành ({selectedCompletable.length})
                </Button>
              </Popconfirm>
            )}
            {canDelete && (
              <Popconfirm
                title={`Xóa ${selectedListIds.length} phân công đã chọn?`}
                okText="Xóa"
                okButtonProps={{ danger: true }}
                cancelText="Hủy"
                onConfirm={handleBulkDelete}
              >
                <Button size="small" danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            )}
          </BulkBar>
          <Table
            className="dispatch-modern-table assignments-table mlist-table"
            columns={columns}
            dataSource={sortedAssignments}
            rowKey="id"
            loading={loading}
            size="middle"
            tableLayout="fixed"
            rowSelection={canEdit || canDelete ? {
              selectedRowKeys: selectedListIds,
              onChange: (keys) => setSelectedListIds(keys),
              columnWidth: 40,
            } : undefined}
            onRow={(record) => ({
              onClick: (event) => {
                if (event.target.closest('.ant-table-selection-column, button, a, .ant-dropdown, .ant-popover')) return
                handleView(record)
              },
            })}
            rowClassName={(record) => {
              const status = record?.status === 'active' ? 'in_progress' : (record?.status || 'pending')
              return `ant-table-row-status-${status} mlist-row${maintenanceListRow(record).overdue ? ' is-overdue' : ''}`
            }}
            locale={{
              emptyText: (
                <div className="dispatch-table-empty-state">
                  <div className="dispatch-table-empty-title">{emptyStateTitle}</div>
                  <div className="dispatch-table-empty-subtitle">Thử đổi bộ lọc hoặc làm mới dữ liệu để tiếp tục.</div>
                </div>
              ),
            }}
            sticky={{ offsetHeader: 64 }}
            onChange={(tablePagination, _filters, sorter) => {
              if (tablePagination) {
                setPagination({
                  current: tablePagination.current || 1,
                  pageSize: Number(tablePagination.pageSize) || tablePageSize,
                })
              }
              if (sorter) {
                const s = Array.isArray(sorter) ? sorter[0] : sorter
                const field = s?.field || s?.columnKey
                const order = s?.order
                if (field && order) {
                  setSortState({ field, order })
                } else if (field && !order) {
                  setSortState({ field: null, order: null })
                }
              }
            }}
            pagination={{
              current: tableCurrent,
              pageSize: tablePageSize,
              total: listTotal,
              showSizeChanger: true,
              pageSizeOptions: [10, 20, 50, 100],
              showTotal: (total, range) =>
                total === 0
                  ? 'Không có phân công nào'
                  : `${range[0]}-${range[1]} của ${total} phân công`,
              locale: {
                items_per_page: 'Dòng / trang',
              },
            }}
            scroll={{ x: isMaintenancePage ? 1050 : 1100 }}
          />
        </Card>
      ) : (
        <DispatchTableCard
          title="Danh sách điều phối công việc"
          subtitle="Toàn bộ dữ liệu phân công công việc trong hệ thống"
        >
          <Table
            className="dispatch-modern-table assignments-table"
            columns={columns}
            dataSource={sortedAssignments}
            rowKey="id"
            loading={loading}
            rowClassName={(record) => {
              const status = record?.status === 'active' ? 'in_progress' : (record?.status || 'pending')
              return `ant-table-row-status-${status}`
            }}
            locale={{
              emptyText: (
                <div className="dispatch-table-empty-state">
                  <div className="dispatch-table-empty-title">{emptyStateTitle}</div>
                  <div className="dispatch-table-empty-subtitle">Thử đổi bộ lọc hoặc làm mới dữ liệu để tiếp tục.</div>
                </div>
              ),
            }}
            sticky={{ offsetHeader: 0 }}
            onChange={(tablePagination, _filters, sorter) => {
              if (tablePagination) {
                setPagination({
                  current: tablePagination.current || 1,
                  pageSize: Number(tablePagination.pageSize) || tablePageSize,
                })
              }
              if (sorter) {
                const s = Array.isArray(sorter) ? sorter[0] : sorter
                const field = s?.field || s?.columnKey
                const order = s?.order
                if (field && order) {
                  setSortState({ field, order })
                } else if (field && !order) {
                  setSortState({ field: null, order: null })
                }
              }
            }}
            pagination={{
              current: tableCurrent,
              pageSize: tablePageSize,
              total: listTotal,
              showSizeChanger: true,
              pageSizeOptions: [10, 20, 50, 100],
              showTotal: (total, range) =>
                total === 0
                  ? 'Không có phân công nào'
                  : `${range[0]}-${range[1]} của ${total} phân công`,
              locale: {
                items_per_page: 'Dòng / trang',
              },
            }}
            scroll={{ x: 1000 }}
          />
        </DispatchTableCard>
      )}

      {/* Form Drawer */}
      <Drawer
        className={`assignments-form-drawer mnt-form-drawer`}
        title={
          <Space>
            <TeamOutlined style={{ color: BRAND.primary }} />
            <span>{editingAssignment ? 'Sửa phân công' : 'Thêm phân công mới'}</span>
          </Space>
        }
        open={modalVisible}
        onClose={closeAssignmentDrawer}
        width={formDrawerWidth(isMobile, true)}
        destroyOnClose
        footer={
          <FormDrawerFooter
            summary={(
              <StaffingFooterSummary
                checked={dailyStaffingChecked}
                startDate={watchedExecutionDate}
                endDate={watchedEndDate || watchedExecutionDate}
              />
            )}
          >
            <Button onClick={closeAssignmentDrawer}>Đóng</Button>
            {!editingAssignment && (
              <Button
                onClick={() =>
                  form
                    .validateFields()
                    .then((values) => handleSubmit(values, { keepOpen: true }))
                    .catch((info) => {
                      if (info?.errorFields) handleFormFinishFailed(info)
                    })
                }
              >
                Thêm mới
              </Button>
            )}
            <Button type="primary" onClick={() => form.submit()}>
              Lưu
            </Button>
          </FormDrawerFooter>
        }
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => handleSubmit(values)}
          onFinishFailed={handleFormFinishFailed}
        >
          {isMaintenancePage && editingAssignment?.status !== 'completed' && (() => {
            const parts = {
              status: watchedStatus,
              startDate: watchedExecutionDate,
              hasStaff: unionUserIdsFromChecked(dailyStaffingChecked).length > 0,
            }
            const step = maintenanceStepFromParts(parts)
            const note = maintenanceStepNote(parts)
            return (
              <div className="assignment-form-steps">
                <StepProgress steps={MAINTENANCE_STEPS} current={step} showLabels />
                <div className="assignment-form-steps-caption">
                  <strong>{editingAssignment ? 'Hiện tại' : 'Khi lưu'}: Bước {step + 1}/{MAINTENANCE_STEPS.length} · {MAINTENANCE_STEPS[step]}</strong>
                  {note && <span> — {note}</span>}
                </div>
              </div>
            )
          })()}
          <FormSection step={1} title="Thông tin công việc">
            <Form.Item name="task_id" hidden>
              <Input />
            </Form.Item>
            {/* Danh mục / Khu vực ẩn — vẫn resolve từ công trình khi chọn (giữ logic submit / keepOpen) */}
            {isMaintenancePage && (
              <>
                <Form.Item name="category" hidden>
                  <Input />
                </Form.Item>
                <Form.Item name="zone" hidden>
                  <Input />
                </Form.Item>
              </>
            )}
            {/* Loại thực hiện cố định theo route — ẩn trên trang bảo trì */}
            <Form.Item
              name="work_type"
              label={isMaintenancePage ? undefined : 'Loại thực hiện'}
              rules={[{ required: true, message: 'Vui lòng chọn loại thực hiện' }]}
              initialValue={isMaintenancePage ? 'maintenance' : undefined}
              hidden={isMaintenancePage}
            >
              <Select placeholder="Chọn loại thực hiện" disabled={isMaintenancePage}>
                {isMaintenancePage && <Select.Option value="maintenance">Bảo trì</Select.Option>}
                {!isMaintenancePage && (
                  <>
                    <Select.Option value="maintenance">Bảo trì</Select.Option>
                    <Select.Option value="incident">Sự cố</Select.Option>
                    <Select.Option value="construction">Thi công</Select.Option>
                  </>
                )}
              </Select>
            </Form.Item>

            <Row gutter={12}>
              <Col span={isMaintenancePage ? 12 : 24}>
                <Form.Item
                  name="building"
                  label="Công trình"
                  rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
                >
                  <Select
                    placeholder="Chọn công trình"
                    showSearch
                    optionFilterProp="children"
                    filterOption={(input, option) => {
                      const searchText = input.toLowerCase()
                      const optionText = option?.children?.toLowerCase() || ''
                      return optionText.includes(searchText)
                    }}
                    onChange={async (value) => {
                      setSelectedBuildingInModal(value)

                      if (isMaintenancePage) {
                        const result = value ? getCategoryAndZoneForBuilding(value) : null
                        form.setFieldsValue({
                          category: result?.categoryId,
                          zone: result?.zoneId,
                          system_type_ids: undefined,
                          system_type_id: undefined,
                        })
                      } else {
                        form.setFieldsValue({ system_type_ids: undefined, system_type_id: undefined })
                      }

                      // Fetch building details để lấy system_types nếu chưa có
                      if (value) {
                        const building = allBuildings.find(b => b.id === value)
                        console.log('[Assignments] Selected building:', building)
                        console.log('[Assignments] Building has system_types?', building?.system_types)
                      
                        if (!building || !building.system_types || building.system_types.length === 0) {
                          console.log('[Assignments] Fetching building details for ID:', value)
                          try {
                            const response = await api.get(`/buildings/${value}/`)
                            // API trả về object, không phải array, nên dùng response.data trực tiếp
                            const buildingData = response.data
                            console.log('[Assignments] Fetched building data:', buildingData)
                            console.log('[Assignments] Fetched building system_types:', buildingData?.system_types)
                          
                            if (buildingData && buildingData.system_types && Array.isArray(buildingData.system_types)) {
                              // Update building in allBuildings
                              setAllBuildings(prev => {
                                const index = prev.findIndex(b => b.id === value)
                                if (index >= 0) {
                                  const updated = [...prev]
                                  updated[index] = { ...updated[index], system_types: buildingData.system_types }
                                  console.log('[Assignments] Updated building in allBuildings:', updated[index])
                                  return updated
                                } else {
                                  // Nếu không tìm thấy, thêm vào
                                  console.log('[Assignments] Building not found, adding to allBuildings')
                                  return [...prev, buildingData]
                                }
                              })
                            } else {
                              console.log('[Assignments] Building data has no system_types or system_types is not an array')
                              console.log('[Assignments] Building data:', buildingData)
                            }
                          } catch (error) {
                            console.error('[Assignments] Error fetching building details:', error)
                            console.error('[Assignments] Error response:', error.response)
                          }
                        } else {
                          console.log('[Assignments] Building already has system_types, no need to fetch')
                        }
                      }
                    }}
                  >
                    {isMaintenancePage
                      ? [...buildings]
                          .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'))
                          .map((building) => (
                            <Select.Option key={building.id} value={building.id}>
                              {building.name}
                            </Select.Option>
                          ))
                      : null}
                  </Select>
                </Form.Item>
              </Col>

              {(selectedWorkType === 'maintenance' || isMaintenancePage) && (
                <Col span={12}>
                  <Form.Item
                    noStyle
                    shouldUpdate={(prevValues, currentValues) => 
                      prevValues.building !== currentValues.building
                    }
                    key={`system-type-${selectedBuildingInModal || 'none'}`}
                  >
                    {({ getFieldValue }) => {
                      const buildingId = getFieldValue('building') || selectedBuildingInModal
                      const building = allBuildings.find(b => b.id === buildingId)
                      let availableSystemTypes = []
                    
                      console.log('[Assignments] Building ID:', buildingId)
                      console.log('[Assignments] Building found:', building)
                      console.log('[Assignments] Building system_types:', building?.system_types)
                      console.log('[Assignments] All systemTypes count:', systemTypes.length)
                    
                      if (building && building.system_types && Array.isArray(building.system_types) && building.system_types.length > 0) {
                        const buildingSystemTypeIds = building.system_types.map(bst => 
                          typeof bst === 'object' ? bst.id : bst
                        )
                        console.log('[Assignments] Building system type IDs:', buildingSystemTypeIds)
                        availableSystemTypes = systemTypes.filter(st => 
                          buildingSystemTypeIds.includes(st.id)
                        )
                        console.log('[Assignments] Available system types:', availableSystemTypes)
                      } else if (building && (!building.system_types || building.system_types.length === 0)) {
                        console.log('[Assignments] Building has no system_types or empty array')
                      } else if (!building) {
                        console.log('[Assignments] Building not found in allBuildings')
                      }
                    
                      return (
                        <Form.Item
                          name="system_type_ids"
                          label="Hệ thống"
                          rules={[{ required: true, message: 'Vui lòng chọn ít nhất một hệ thống' }]}
                        >
                          <Select
                            mode="multiple"
                            maxTagCount="responsive"
                            placeholder={
                              !buildingId 
                                ? "Chọn công trình trước" 
                                : availableSystemTypes.length === 0 
                                  ? "Chưa có hệ thống" 
                                  : "Chọn hệ thống"
                            }
                            disabled={!buildingId || availableSystemTypes.length === 0}
                            showSearch
                            optionFilterProp="children"
                            filterOption={(input, option) => {
                              const searchText = input.toLowerCase()
                              const optionText = option?.children?.toLowerCase() || ''
                              return optionText.includes(searchText)
                            }}
                            notFoundContent={
                              availableSystemTypes.length === 0 && buildingId
                                ? "Công trình này chưa có hệ thống nào"
                                : "Không tìm thấy"
                            }
                          >
                            {availableSystemTypes.map(systemType => (
                              <Select.Option key={systemType.id} value={systemType.id}>
                                {systemType.name}
                              </Select.Option>
                            ))}
                          </Select>
                        </Form.Item>
                      )
                    }}
                  </Form.Item>
                </Col>
              )}
            </Row>

            {/* Đợt + Trạng thái (bảo trì chưa Hoàn thành: không có ô Trạng thái → Đợt rộng hết hàng) */}
            <Row gutter={12}>
              {isMaintenancePage && (
                <Col span={editingAssignment?.status === 'completed' ? 12 : 24}>
              <Form.Item
                noStyle
                shouldUpdate={(prevValues, currentValues) => 
                  prevValues.building !== currentValues.building ||
                  prevValues.system_type_ids !== currentValues.system_type_ids ||
                  prevValues.system_type_id !== currentValues.system_type_id ||
                  prevValues.execution_date !== currentValues.execution_date ||
                  prevValues.end_date !== currentValues.end_date ||
                  prevValues.so_thu_tu_dot !== currentValues.so_thu_tu_dot
                }
              >
                {({ getFieldValue }) => {
                  const buildingId = getFieldValue('building') || selectedBuildingInModal
                  // Hỗ trợ cả system_type_ids (multiple) và system_type_id (single)
                  const systemTypeIds = getFieldValue('system_type_ids') || []
                  const systemTypeId = Array.isArray(systemTypeIds) && systemTypeIds.length > 0 
                    ? systemTypeIds[0] 
                    : getFieldValue('system_type_id')
                  const executionDate = getFieldValue('execution_date')
                  const endDate = getFieldValue('end_date')
                  const currentDot = getFieldValue('so_thu_tu_dot')

                  const {
                    calculatedDot,
                    schedule,
                    dotValidationError: baseDotError,
                  } = calculateMaintenanceDot({
                    buildingId,
                    systemTypeId,
                    executionDate,
                    endDate,
                    maintenanceSchedules,
                    maintenancePlans,
                    maintenancePlanItems,
                  })
                  // Làm bù đợt nợ: đợt thuộc HĐ đã hết hạn, ngày làm sau hạn HĐ — không so với HĐ hiện hành
                  const isMakeup = !!makeup && makeup.building === buildingId && makeup.dot === currentDot
                  const mismatchError = getDotMismatchError(currentDot, calculatedDot)
                  const dotValidationError = isMakeup ? null : mismatchError || baseDotError
                  // Auto-set đợt: useEffect trên watched fields (không setState trong render)
                  // Cảnh báo trùng: hook useMaintenanceDuplicateWarning (API check-duplicate)
                  const duplicateWarning = isMakeup ? null : formDuplicateWarning
                
                  return (
                    <Form.Item
                      name="so_thu_tu_dot"
                      label="Đợt"
                      rules={[
                        { required: true, message: 'Vui lòng nhập số thứ tự đợt' },
                        () => ({
                          validator(_, value) {
                            if (dotValidationError) {
                              return Promise.reject(new Error(dotValidationError))
                            }
                            return Promise.resolve()
                          },
                        }),
                      ]}
                      // Không ghi đè help/validateStatus khi không có lỗi riêng — để lỗi «bắt buộc» hiện tại ô
                      validateStatus={dotValidationError ? 'error' : duplicateWarning ? 'warning' : undefined}
                      help={dotValidationError || undefined}
                      extra={
                        <>
                          {isMakeup && (
                            <div style={{ color: TONE.danger.color, fontSize: 12 }}>
                              Làm bù đợt {makeup.dot} của hợp đồng đã hết hạn — việc này tính cho HĐ đó, không tính cho HĐ hiện hành.
                            </div>
                          )}
                          {schedule && !isMakeup && (
                            <span style={{ fontSize: 12 }}>
                              Chu kỳ: {schedule.cycle_months} tháng ({Math.floor(12 / schedule.cycle_months)} đợt/năm)
                            </span>
                          )}
                          {calculatedDot && !dotValidationError && !isMakeup && (
                            <div style={{ color: TONE.success.color, fontSize: 12 }}>Đợt phù hợp: {calculatedDot}</div>
                          )}
                          {duplicateWarning && (
                            <div style={{ color: TONE.warning.color, fontSize: 12 }}>{duplicateWarning}</div>
                          )}
                        </>
                      }
                      >
                      <InputNumber
                        min={1}
                        style={{ width: '100%' }}
                        placeholder="Tự điền khi chọn ngày bắt đầu"
                        disabled={!buildingId || !systemTypeId || !executionDate}
                      />
                    </Form.Item>
                  )
                }}
              </Form.Item>
                </Col>
              )}
              <Col span={isMaintenancePage ? 12 : 24}>
            {isMaintenancePage && editingAssignment?.status !== 'completed' ? (
              // Bảo trì: trạng thái không chọn tay — việc mới = đã điều phối (in_progress), hoàn thành bằng nút Hoàn thành
              <Form.Item name="status" initialValue="in_progress" hidden>
                <Input />
              </Form.Item>
            ) : (
            <Form.Item
              name="status"
              label="Trạng thái"
              initialValue="in_progress"
            >
              <Select placeholder="Chọn trạng thái">
                {(isMaintenancePage
                  ? [{ value: 'completed', label: 'Hoàn thành' }, { value: 'in_progress', label: 'Mở lại (Đang làm)' }]
                  : getStatusOptions(selectedWorkType)
                ).map(option => (
                  <Select.Option key={option.value} value={option.value}>
                    {option.label}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
            )}
              </Col>
            </Row>

            <Form.Item
              name="description"
              label="Mô tả"
              rules={[{ required: true, message: 'Vui lòng nhập mô tả' }]}
            >
              <TextArea rows={2} placeholder="Mô tả công việc..." />
            </Form.Item>

          </FormSection>

          <FormSection step={2} title="Thời gian & phân công">
            <Row gutter={12}>
              <Col span={24}>
                <Form.Item
                  name="leader"
                  label="Người phụ trách"
                  rules={[{ required: true, message: 'Vui lòng chọn người phụ trách' }]}
                >
                  <Select
                    placeholder="Chọn người phụ trách"
                    showSearch
                    disabled={lockOwnLeader}
                    optionFilterProp="label"
                    options={(lockOwnLeader
                      ? [{ id: currentUser.id, full_name: currentUser.full_name || currentUser.username }]
                      : formLeaderUsers
                    ).map((user) => ({
                      value: user.id,
                      label: user.full_name || user.username || `User #${user.id}`,
                    }))}
                  />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={12}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="execution_date"
                  label="Ngày bắt đầu"
                  rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
                >
                  <DateTimeField
                    style={{ width: '100%' }}
                    showTime={
                      isMaintenancePage
                        ? { format: 'HH:mm', defaultValue: dayjs('08:00', 'HH:mm') }
                        : false
                    }
                    format={isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY'}
                    placeholder={isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'Chọn ngày bắt đầu'}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="end_date"
                  label="Ngày kết thúc"
                >
                  <DateTimeField
                    style={{ width: '100%' }}
                    showTime={
                      isMaintenancePage
                        ? { format: 'HH:mm', defaultValue: dayjs('17:00', 'HH:mm') }
                        : false
                    }
                    format={isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY'}
                    placeholder={isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'Chọn ngày kết thúc'}
                  />
                </Form.Item>
              </Col>
            </Row>
            {isMaintenancePage ? <DurationDaysField startName="execution_date" endName="end_date" kind="maintenance" sourceId={editingAssignment?.id} /> : null}

            <AssignmentDailyStaffingGrid
              key={editingAssignment?.id ? `edit-${editingAssignment.id}` : `new-${modalVisible}`}
              startDate={watchedExecutionDate}
              endDate={watchedEndDate || watchedExecutionDate}
              users={formUsers}
              checked={dailyStaffingChecked}
              onChange={setDailyStaffingChecked}
              canEdit={canCreate || canEdit}
              otSource={editingAssignment?.id ? { sourceType: 'maintenance', sourceId: editingAssignment.id } : null}
              busyCheck={{ exclude: editingAssignment?.id ? { kind: 'maintenance', id: editingAssignment.id } : null }}
            />
          </FormSection>
        </Form>
      </Drawer>

      <AssignmentDetailModal
        open={viewModalVisible}
        viewingAssignment={viewingAssignment}
        viewForm={viewForm}
        buildings={buildings}
        buildingsTree={buildingsTree}
        getWorkTypeLabel={getWorkTypeLabel}
        getStatusColor={getStatusColor}
        getStatusLabel={getStatusLabel}
        isMobile={isMobile}
        canEdit={canEdit}
        onClose={closeViewModal}
        onEdit={(record) => {
          closeViewModal()
          handleEdit(record)
        }}
        onComplete={async (record) => {
          await handleComplete(record)
          closeViewModal()
        }}
        onSave={handleSavePhuongAn}
        onPrint={() => openExportOptions('print', 'single', viewingAssignment)}
        onExportExcel={() => openExportOptions('excel', 'single', viewingAssignment)}
        onExportPDF={() => openExportOptions('pdf', 'single', viewingAssignment)}
        inspectionImageInputRef={inspectionImageInputRef}
        handleInspectionImageInputChange={handleInspectionImageInputChange}
        inspectionImageRemovedSlots={inspectionImageRemovedSlots}
        setInspectionImageRemovedSlots={setInspectionImageRemovedSlots}
        inspectionImageFiles={inspectionImageFiles}
        inspectionImageFilesRef={inspectionImageFilesRef}
        setInspectionImageFiles={setInspectionImageFiles}
        mediaBaseUrl={mediaBaseUrl}
      />

      <ExportOptionsModal
        open={exportOptions.open}
        mode={exportOptions.mode}
        confirmLoading={exportOptionsLoading}
        onCancel={closeExportOptions}
        onConfirm={handleConfirmExportOptions}
      />
    </div>
  )
}

export default Assignments
