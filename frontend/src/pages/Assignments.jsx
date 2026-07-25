import { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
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
  DatePicker,
  Row,
  Col,
  Badge,
  Pagination,
  Tooltip,
} from 'antd'
import {
  PlusOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  TeamOutlined,
  FilterOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, generateHeaderHTML } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import AssignmentsActionBar from './assignments/components/AssignmentsActionBar'
import ExportMenuButton from './Maintenance/components/ExportMenuButton'
import PeriodicFiltersCard from './assignments/components/PeriodicFiltersCard'
import IncidentFiltersCard from './assignments/components/IncidentFiltersCard'
import { buildAssignmentsColumns } from './assignments/components/assignmentsTableColumns'
import AssignmentDetailModal from './assignments/components/AssignmentDetailModal'
import AssignmentDailyStaffingGrid from './assignments/components/AssignmentDailyStaffingGrid'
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
  fetchPersonnelTasksFilterMeta,
  fetchPersonnelTasksForExport,
  checkMaintenanceDuplicate,
} from './assignments/assignmentListApi'
import { useAssignmentLookups } from './assignments/hooks/useAssignmentLookups'
import { useMaintenanceDuplicateWarning } from './assignments/hooks/useMaintenanceDuplicateWarning'
import DispatchTableCard from '../components/workDispatch/DispatchTableCard'
import { useModulePermission } from '../hooks/useModulePermission'
import useIsMobile from '../hooks/useIsMobile'
import AssignmentsMobileList from './assignments/components/mobile/AssignmentsMobileList'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import './assignments/assignmentsPage.css'
import './Maintenance/maintenance.css'

const { TextArea } = Input

const buildDefaultFiltersByRoute = ({ isMaintenancePage, isIncidentPage }) => ({
  work_type: isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null,
  category: null,
  zone: null,
  building: null,
  system_type: null,
  dot: null,
  leader: null,
  user: null,
  status: null,
  search: '',
  date_range: isMaintenancePage ? buildDefaultMaintenanceDateRange() : null,
  task_id: null,
})

const Assignments = () => {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const isMaintenancePage = location.pathname === '/assignments/add'
  const isIncidentPage = location.pathname === '/assignments/list'
  const permissionModule = isMaintenancePage
    ? 'assignments_maintenance'
    : isIncidentPage
      ? 'assignments_incidents'
      : 'assignments_maintenance'
  const { canCreate, canEdit, canDelete } = useModulePermission(permissionModule)
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [assignments, setAssignments] = useState([])
  const {
    buildings,
    buildingsTree,
    users,
    incidents,
    systemTypes,
    allBuildings,
    setAllBuildings,
  } = useAssignmentLookups({ isIncidentPage })
  const [listTotal, setListTotal] = useState(0)
  const [availableDots, setAvailableDots] = useState([])
  const [maintenanceSchedules, setMaintenanceSchedules] = useState([])
  const [maintenancePlans, setMaintenancePlans] = useState([])
  const [maintenancePlanItems, setMaintenancePlanItems] = useState([])
  const [modalVisible, setModalVisible] = useState(false)
  const [editingAssignment, setEditingAssignment] = useState(null)
  const [selectedWorkType, setSelectedWorkType] = useState(null)
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)
  const [selectedZoneInModal, setSelectedZoneInModal] = useState(null)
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
    if (editingAssignment?.leader != null) {
      addGhost(editingAssignment.leader, editingAssignment.leader_name)
    }
    return Array.from(byId.values())
  }, [users, editingAssignment])
  const watchedSystemTypeIds = Form.useWatch('system_type_ids', form)
  const watchedSystemTypeId = Form.useWatch('system_type_id', form)
  const watchedDot = Form.useWatch('so_thu_tu_dot', form)
  const watchedTaskId = Form.useWatch('task_id', form)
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
  const [filters, setFilters] = useState(() => buildDefaultFiltersByRoute({ isMaintenancePage, isIncidentPage }))
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [viewingAssignment, setViewingAssignment] = useState(null)
  const [exportOptions, setExportOptions] = useState({ open: false, mode: 'pdf', scope: 'list', record: null })
  const [exportOptionsLoading, setExportOptionsLoading] = useState(false)
  const [viewForm] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
  })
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
    const newWorkType = isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null
    setFilters(prev => {
      if (prev.work_type === newWorkType) return prev
      return buildDefaultFiltersByRoute({ isMaintenancePage, isIncidentPage })
    })
  }, [location.pathname, isMaintenancePage, isIncidentPage])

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
    date_range: filters.date_range
      ? [
          filters.date_range[0]?.format?.('YYYY-MM-DD'),
          filters.date_range[1]?.format?.('YYYY-MM-DD'),
        ]
      : null,
    year: activeOperatingYear,
  }), [filters, activeOperatingYear])

  useEffect(() => {
    const filtersChanged = filtersKeyRef.current !== filtersKey
    filtersKeyRef.current = filtersKey
    if (filtersChanged && pagination.current !== 1) {
      setPagination((prev) => ({ ...prev, current: 1 }))
      return
    }
    fetchAssignments({
      page: filtersChanged ? 1 : pagination.current,
      pageSize: pagination.pageSize,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchAssignments closes over latest filters/sort
  }, [filtersKey, pagination.current, pagination.pageSize, sortState.field, sortState.order])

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

  const fetchAssignments = async ({ page, pageSize } = {}) => {
    const fetchId = assignmentsFetchIdRef.current + 1
    assignmentsFetchIdRef.current = fetchId

    const isStale = () => fetchId !== assignmentsFetchIdRef.current

    try {
      setLoading(true)
      const params = buildPersonnelTaskListParams({
        filters,
        activeOperatingYear,
        pagination,
        sortState,
        page,
        pageSize,
      })
      const { results, total } = await fetchPersonnelTasksPage(params)

      if (isStale()) return

      setAssignments(results)
      setListTotal(total)
    } catch (error) {
      if (isStale()) return
      message.error('Lỗi khi tải danh sách phân công')
      setAssignments([])
      setListTotal(0)
    } finally {
      if (!isStale()) {
        setLoading(false)
      }
    }
  }

  const fetchMaintenanceSchedules = async () => {
    try {
      const response = await api.get('/maintenance/schedules')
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

  // Các sự cố đã được phân công hoặc đã hoàn thành - ẩn khỏi dropdown khi tạo mới
  // Gồm: (1) có personnel task, (2) task trạng thái Hoàn thành, (3) incident đã resolved/closed
  // Khi sửa: vẫn hiển thị sự cố đang được sửa (editingAssignment.incident_id)
  const assignedIncidentIds = useMemo(() => {
    // Dùng assignments trang hiện tại + meta trên incidents (list) để ẩn sự cố đã phân công
    const ids = new Set()
    assignments.forEach(t => {
      if (t.work_type === 'incident') {
        const incId = t.incident_id || (t.incident && (typeof t.incident === 'object' ? t.incident.id : t.incident))
        if (incId) ids.add(incId)
      }
    })
    ;(incidents || []).forEach((inc) => {
      if (inc?.urgent_work_status || (inc?.urgent_work_employees && inc.urgent_work_employees.length > 0)) {
        if (inc.id) ids.add(inc.id)
      }
    })
    return ids
  }, [assignments, incidents])

  // Sự cố đã xử lý xong — không cho chọn khi tạo phân công mới
  const completedIncidentStatuses = ['resolved', 'closed']
  // Chưa hoàn thành: vẫn hiện trong danh sách chọn tiêu đề
  const unfinishedIncidentStatuses = ['open', 'in_progress', 'transferred']

  // Danh sách Hệ thống: ưu tiên từ API, fallback từ incidents/assignments khi rỗng
  const effectiveSystemTypes = useMemo(() => {
    if (systemTypes && systemTypes.length > 0) return systemTypes
    // Lấy từ incidents (mỗi incident có system_type + system_type_name)
    const fromIncidents = (incidents || [])
      .filter(inc => inc.system_type || inc.system_type_id)
      .map(inc => ({
        id: inc.system_type || inc.system_type_id,
        name: inc.system_type_name || `Hệ thống ${inc.system_type || inc.system_type_id}`,
      }))
    const seen = new Set()
    const unique = fromIncidents.filter(st => {
      if (seen.has(st.id)) return false
      seen.add(st.id)
      return true
    })
    if (unique.length > 0) return unique
    // Lấy từ assignments (task đã có system_type)
    const fromAssignments = (assignments || [])
      .filter(a => a.system_type || a.system_type_id || a.system_type_name)
      .map(a => ({
        id: a.system_type || a.system_type_id,
        name: a.system_type_name || `Hệ thống ${a.system_type || a.system_type_id}`,
      }))
    const seen2 = new Set()
    return fromAssignments.filter(st => {
      if (!st.id || seen2.has(st.id)) return false
      seen2.add(st.id)
      return true
    })
  }, [systemTypes, incidents, assignments])

  const getEditingTaskId = (values, editingRecord) => {
    const fromForm = values?.task_id ?? form.getFieldValue('task_id')
    const fromRecord = editingRecord?.id ?? editingRecord?.personnel_task_id
    const id = fromForm ?? fromRecord
    return id != null && id !== '' ? id : null
  }

  const handleCreate = () => {
    editStaffingFetchIdRef.current += 1
    setEditingAssignment(null)
    setDailyStaffingChecked(new Map())
    // Cố định work_type dựa trên trang hiện tại
    let defaultWorkType = null
    if (isMaintenancePage) {
      defaultWorkType = 'maintenance'
    } else if (isIncidentPage) {
      defaultWorkType = 'incident'
    }
    setSelectedWorkType(defaultWorkType)
    form.resetFields()
    if (isMaintenancePage) {
      form.setFieldsValue({
        work_type: 'maintenance',
        task_id: undefined,
        execution_date: dayjs().hour(8).minute(0).second(0).millisecond(0),
        end_date: dayjs().hour(17).minute(0).second(0).millisecond(0),
      })
    } else if (isIncidentPage) {
      form.setFieldsValue({ work_type: 'incident', task_id: undefined })
    } else {
      form.setFieldsValue({ task_id: undefined })
    }
    setSelectedCategoryInModal(null)
    setSelectedZoneInModal(null)
    setSelectedBuildingInModal(null)
    setModalVisible(true)
    fetchModalData()
  }

  const handleEdit = (record) => {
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
    
    setSelectedCategoryInModal(categoryId)
    setSelectedZoneInModal(zoneId)
    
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

    form.setFieldsValue({
      task_id: record.id,
      work_type: record.work_type,
      category: categoryId,
      zone: zoneId,
      building: record.building,
      leader: record.leader,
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

  const handleStatusChange = async (id, newStatus) => {
    try {
      const record = assignments.find((a) => a.id === id)
      const payload = { status: newStatus }
      const incidentId =
        record?.incident_id
        || (typeof record?.incident === 'object' ? record?.incident?.id : record?.incident)
      if (newStatus === 'completed' && incidentId) {
        payload.incident_id = incidentId
        if (!payload.end_date) {
          payload.end_date = dayjs().format('YYYY-MM-DDTHH:mm:ss')
        }
      }
      await api.patch(`/personnel/tasks/${id}/`, payload)
      message.success('Cập nhật trạng thái thành công')
      fetchAssignments()
    } catch (error) {
      message.error('Không thể cập nhật trạng thái')
      fetchAssignments() // Refresh to revert change
    }
  }

  const handleComplete = async (record) => {
    if (!record?.id) return
    if (record.status !== 'in_progress' && record.status !== 'active') return
    try {
      const incidentId =
        record.incident_id
        || (typeof record.incident === 'object' ? record.incident?.id : record.incident)
      const payload = {
        status: 'completed',
        end_date: dayjs().format('YYYY-MM-DDTHH:mm:ss'),
      }
      if (incidentId) payload.incident_id = incidentId
      await api.patch(`/personnel/tasks/${record.id}/`, payload)
      message.success(
        isMaintenancePage
          ? 'Đã xác nhận hoàn thành công việc bảo trì'
          : 'Đã xác nhận hoàn thành công việc sự cố'
      )
      fetchAssignments()
    } catch (error) {
      const errorDetail =
        error.response?.data?.detail ||
        (typeof error.response?.data === 'string'
          ? error.response.data
          : JSON.stringify(error.response?.data)) ||
        'Lỗi không xác định'
      message.error(`Lỗi khi xác nhận hoàn thành: ${errorDetail}`)
    }
  }

  const handleView = (record) => {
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

  // Deep-link: /assignments/add|list?id=123 → lọc đúng 1 task + mở drawer chi tiết
  // Hỗ trợ ?incident_id= (FAB Sự cố theo mã Incident → resolve PersonnelTask)
  useEffect(() => {
    if (!isMaintenancePage && !isIncidentPage) return

    const searchQ = searchParams.get('search')
    const raw = searchParams.get('id')
    const rawIncident = searchParams.get('incident_id')

    if (searchQ && !raw && !rawIncident) {
      setFilters((prev) => (prev.search === searchQ ? prev : { ...prev, search: searchQ, task_id: null }))
    }

    if (!raw && !rawIncident) {
      deepLinkHandledRef.current = null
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
        if (wantIncident && !isIncidentPage) {
          const q = new URLSearchParams({ id: String(taskId) })
          if (searchQ) q.set('search', searchQ)
          else if (data.incident_title) q.set('search', data.incident_title)
          else if (data.building_name) q.set('search', data.building_name)
          navigate(`/assignments/list?${q.toString()}`, { replace: true })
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
        handleView(data)
      } catch (err) {
        console.warn('[Assignments] deep-link task failed:', err)
        message.error('Không tải được chi tiết công việc')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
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
  }, [isMaintenancePage, isIncidentPage, searchParams])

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

  const buildListExportRows = (data) => {
    if (isIncidentPage) {
      return data.map((item, index) => {
        const labor = getLaborExportValues(item)
        return [
          index + 1,
          formatExportDateRange(item.execution_date, item.end_date),
          getZoneForItem(item),
          item.building_name || '-',
          item.system_type_name || '-',
          item.leader_name || '-',
          item.assignments?.map((a) => a.user_name).join(', ') || '-',
          labor.personDaysCell,
          labor.headcountCell,
          getStatusLabel(item.status, item.work_type),
        ]
      })
    }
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
          getStatusLabel(item.status, item.work_type),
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
        getStatusLabel(item.status, item.work_type),
        item.description || '-',
      ]
    })
  }

  const getListExportHeaders = () => {
    if (isIncidentPage) {
      return [
        'STT',
        'Thời gian',
        'Khu vực',
        'Công trình',
        'Hệ thống',
        'Người phụ trách',
        'Nhân viên',
        'Tổng ngày công',
        'Nhân sự/ngày',
        'Trạng thái',
      ]
    }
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
    if (isIncidentPage) {
      return {
        title: 'DANH SÁCH CÔNG VIỆC ĐỘT XUẤT (SỰ CỐ)',
        filename: 'DanhSachCongViecDotXuat',
      }
    }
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
    if (assignment.work_type === 'incident' || isIncidentPage) {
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

    if (assignment.work_type === 'incident' || isIncidentPage) {
      return [
        {
          title: 'Thông tin công việc',
          fields: [
            ['Thời gian', formatExportDateRange(assignment.execution_date, assignment.end_date)],
            ['Khu vực', zone],
            ['Công trình', assignment.building_name || '-'],
            ['Hệ thống', assignment.system_type_name || '-'],
            ['Người phụ trách', assignment.leader_name || '-'],
            ['Trạng thái', getStatusLabel(assignment.status, assignment.work_type)],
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
            ['Trạng thái', getStatusLabel(assignment.status, assignment.work_type)],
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
          ['Trạng thái', getStatusLabel(assignment.status, assignment.work_type)],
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
    if (assignment.daily_staffing?.staffing_summary || (assignment.daily_staffing?.days || []).length) {
      return assignment
    }
    try {
      const response = await api.get(`/personnel/tasks/${assignment.id}/daily-staffing/`)
      return mergeDailyStaffingPayload(assignment, response?.data)
    } catch {
      return assignment
    }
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

  const handleExportExcel = async ({ includeDailyDetail = false } = {}) => {
    const exportData = await loadExportAssignments()
    if (!exportData) return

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
            const isNum = idx === 0 || String(cell).match(/^\d+\*?$/) || String(cell).match(/^\d+–\d+$/)
            const cls = idx === 0 ? 'stt num' : isNum ? 'num' : ''
            return `<td class="${cls}">${escapeHtml(cell)}</td>`
          })
          .join('')
        return `<tr>${cells}</tr>`
      })
      .join('')
  }

  const handleExportPDF = async ({ includeDailyDetail = false } = {}) => {
    const exportData = await loadExportAssignments()
    if (!exportData) return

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
          { label: 'Loại báo cáo', value: isIncidentPage ? 'Sự cố' : isMaintenancePage ? 'Bảo trì' : 'Phân công' },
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
          { label: 'Trạng thái', value: getStatusLabel(enriched.status, enriched.work_type) },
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
    setEditingAssignment(null)
    setSelectedWorkType(null)
    setSelectedCategoryInModal(null)
    setSelectedZoneInModal(null)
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
    setSelectedCategoryInModal(values.category || null)
    setSelectedZoneInModal(values.zone || null)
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

  const handleSubmit = async (values, { keepOpen = false } = {}) => {
    const editingTaskId = getEditingTaskId(values, editingAssignment)
    const isEditing = editingTaskId != null

    if (!hasAnyDailyAssignment(dailyStaffingChecked)) {
      message.error('Vui lòng phân công ít nhất một nhân viên theo ngày')
      return
    }
    const { user_ids: staffingUserIds, days: staffingDays } = buildStaffingPayload()

    // Kiểm tra công việc đã tồn tại cho bảo trì (Khu vực -> Công trình -> Hệ thống -> Đợt)
    // Hỗ trợ cả system_type_id (single) và system_type_ids (multiple)
    const systemTypeIdsForValidation = values.system_type_ids || (values.system_type_id ? [values.system_type_id] : [])
    
    if (isMaintenancePage && values.building && systemTypeIdsForValidation.length > 0 && values.so_thu_tu_dot) {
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
    const workType = values.work_type || (isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null)
    
    // Lấy system_type từ sự cố đã chọn (cho công việc đột xuất)
    const selectedIncident = isIncidentPage && values.incident_id
      ? incidents.find(inc => inc.id === values.incident_id)
      : null
    const incidentSystemTypeId = selectedIncident
      ? (selectedIncident.system_type || selectedIncident.system_type_id || null)
      : null
    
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
          ? (isIncidentPage || isMaintenancePage ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss') : dayjs(values.execution_date).format('YYYY-MM-DD'))
          : null,
        end_date: endDate
          ? (isIncidentPage || isMaintenancePage ? dayjs(endDate).format('YYYY-MM-DDTHH:mm:ss') : dayjs(endDate).format('YYYY-MM-DD'))
          : null,
        so_thu_tu_dot: values.so_thu_tu_dot || null,
        system_type: isIncidentPage
          ? (incidentSystemTypeId || systemTypeIdsArray[0] || editingAssignment?.system_type || editingAssignment?.system_type_id)
          : (systemTypeIdsArray[0] || null),
        description: values.description || null,
        status: values.status || 'active',
        incident_id: isIncidentPage ? (values.incident_id || null) : null,
      }

      console.log('Submitting payload (edit):', payload)
      
      try {
        const response = await api.patch(`/personnel/tasks/${editingTaskId}/`, payload)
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
    console.log('[handleSubmit] isIncidentPage:', isIncidentPage)
    
    if (!isEditing && isMultipleSystemTypes && !isIncidentPage) {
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
              ? (isIncidentPage || isMaintenancePage ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss') : dayjs(values.execution_date).format('YYYY-MM-DD'))
              : null,
            end_date: endDate
              ? (isIncidentPage || isMaintenancePage ? dayjs(endDate).format('YYYY-MM-DDTHH:mm:ss') : dayjs(endDate).format('YYYY-MM-DD'))
              : null,
            so_thu_tu_dot: values.so_thu_tu_dot || null,
            system_type: systemTypeId,
            description: values.description || null,
            status: values.status || 'active',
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
        ? (isIncidentPage || isMaintenancePage ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss') : dayjs(values.execution_date).format('YYYY-MM-DD'))
        : null,
      end_date: endDate
        ? (isIncidentPage || isMaintenancePage ? dayjs(endDate).format('YYYY-MM-DDTHH:mm:ss') : dayjs(endDate).format('YYYY-MM-DD'))
        : null,
      so_thu_tu_dot: values.so_thu_tu_dot || null,
      system_type: isIncidentPage ? incidentSystemTypeId : (systemTypeIdsArray[0] || null),
      description: values.description || null,
      status: values.status || 'active',
      incident_id: isIncidentPage ? (values.incident_id || null) : null,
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
        { value: 'in_progress', label: 'Đang bảo trì' },
        { value: 'completed', label: 'Hoàn thành' },
      ]
    } else if (workType === 'incident') {
      return [
        { value: 'in_progress', label: 'Đang sửa chữa' },
        { value: 'completed', label: 'Hoàn thành' },
      ]
    } else if (workType === 'construction') {
      return [
        { value: 'in_progress', label: 'Đang thi công' },
        { value: 'completed', label: 'Hoàn thành' },
      ]
    }
    return [
      { value: 'in_progress', label: 'Đang thực hiện' },
      { value: 'completed', label: 'Hoàn thành' },
    ]
  }

  const getStatusLabel = (status, workType = null) => {
    // Nếu có work_type, dùng mapping theo work_type (active = đang làm, legacy)
    if (workType) {
      const normalized = status === 'active' ? 'in_progress' : status
      const options = getStatusOptions(workType)
      const option = options.find(opt => opt.value === normalized)
      if (option) return option.label
    }
    
    // Fallback cho các status cũ
    const labels = {
      active: 'Đang thực hiện',
      'in_progress': 'Đang thực hiện',
      completed: 'Hoàn thành',
    }
    return labels[status] || status
  }

  const getStatusColor = (status) => {
    const colors = {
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
    isIncidentPage,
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
    : isIncidentPage
      ? 'Chưa có công việc đột xuất phù hợp bộ lọc'
      : 'Chưa có dữ liệu điều phối công việc'

  const usePlainTableCard = isMaintenancePage || isIncidentPage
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
    setFilters(buildDefaultFiltersByRoute({ isMaintenancePage, isIncidentPage }))
  }

  const handleOperatingYearChange = (y) => {
    setFilters((prev) => (prev.task_id != null ? { ...prev, task_id: null } : prev))
    setActiveOperatingYear(y ?? null)
  }

  return (
    <div
      className={usePlainTableCard ? 'assignments-table-page' : undefined}
      style={{ background: 'transparent', minHeight: '100%' }}
    >
      {/* Bộ lọc + Actions */}
      {showMobileList ? (
        <>
          <div className="mnt-m-toolbar">
            <div className="mnt-m-toolbar-row">
              {canCreate && (
                <Tooltip title="Thêm">
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={handleCreate}
                    className="mnt-m-btn-icon mnt-m-btn-add"
                    aria-label="Thêm"
                  />
                </Tooltip>
              )}
              <Select
                className="mnt-m-year-select"
                value={activeOperatingYear}
                onChange={handleOperatingYearChange}
                options={operatingYearOptions}
                placeholder="Năm"
                allowClear
                style={{ minWidth: 100 }}
              />
              <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                  Lọc
                </Button>
              </Badge>
              <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                <Tooltip title="Làm mới">
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={fetchAssignments}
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

          <MaintenanceFilterDrawer
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            activeCount={activeFilterCount}
            onClear={handleClearFilters}
          >
            {isMaintenancePage && (
              <PeriodicFiltersCard
                bare
                filters={filters}
                onFiltersChange={patchFilters}
                getCategories={getCategories}
                getZones={getZones}
                getZonesByCategory={getZonesByCategory}
                getBuildingsByZone={getBuildingsByZone}
                getBuildingsByCategory={getBuildingsByCategory}
                allBuildings={allBuildings}
                effectiveSystemTypes={effectiveSystemTypes}
                availableDots={availableDots}
              />
            )}
            {isIncidentPage && (
              <IncidentFiltersCard
                bare
                filters={filters}
                users={users}
                onFiltersChange={patchFilters}
                getCategories={getCategories}
                getZones={getZones}
                getZonesByCategory={getZonesByCategory}
                getBuildingsByZone={getBuildingsByZone}
                getBuildingsByCategory={getBuildingsByCategory}
                allBuildings={allBuildings}
                effectiveSystemTypes={effectiveSystemTypes}
              />
            )}
          </MaintenanceFilterDrawer>
        </>
      ) : (
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <AssignmentsActionBar
          isMaintenancePage={isMaintenancePage}
          isIncidentPage={isIncidentPage}
          filterVisible={filterVisible}
          onToggleFilter={() => setFilterVisible(!filterVisible)}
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

      {/* Advanced Filters - Chỉ hiển thị cho Công việc định kỳ */}
      {isMaintenancePage && filterVisible && (
      <PeriodicFiltersCard
        filters={filters}
        onFiltersChange={patchFilters}
        getCategories={getCategories}
        getZones={getZones}
        getZonesByCategory={getZonesByCategory}
        getBuildingsByZone={getBuildingsByZone}
        getBuildingsByCategory={getBuildingsByCategory}
        allBuildings={allBuildings}
        effectiveSystemTypes={effectiveSystemTypes}
        availableDots={availableDots}
      />
      )}

      {/* Advanced Filters - Chỉ hiển thị cho Công việc đột xuất */}
      {isIncidentPage && filterVisible && (
        <IncidentFiltersCard
          filters={filters}
          users={users}
          onFiltersChange={patchFilters}
          getCategories={getCategories}
          getZones={getZones}
          getZonesByCategory={getZonesByCategory}
          getBuildingsByZone={getBuildingsByZone}
          getBuildingsByCategory={getBuildingsByCategory}
          allBuildings={allBuildings}
          effectiveSystemTypes={effectiveSystemTypes}
        />
      )}
      </Card>
      )}

      {/* Table / Mobile list */}
      {showMobileList ? (
        <>
          <Spin spinning={loading}>
            <AssignmentsMobileList
              items={sortedAssignments}
              mode={isIncidentPage ? 'incident' : 'maintenance'}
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
          style={{ borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
        >
          <Table
            className="dispatch-modern-table assignments-table"
            columns={columns}
            dataSource={sortedAssignments}
            rowKey="id"
            loading={loading}
            size="middle"
            tableLayout="fixed"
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
            scroll={{ x: isMaintenancePage ? 1240 : 1100 }}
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
            <TeamOutlined style={{ color: '#667eea' }} />
            <span>{editingAssignment ? 'Sửa phân công' : 'Thêm phân công mới'}</span>
          </Space>
        }
        open={modalVisible}
        onClose={closeAssignmentDrawer}
        width={isMobile ? '100%' : 'min(720px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={closeAssignmentDrawer}>Đóng</Button>
            {!editingAssignment && (
              <Button
                onClick={() =>
                  form.validateFields().then((values) => handleSubmit(values, { keepOpen: true }))
                }
              >
                Thêm mới
              </Button>
            )}
            <Button type="primary" onClick={() => form.submit()}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Form
          form={form}
          layout="vertical"
          size="small"
          onFinish={(values) => handleSubmit(values)}
        >
          <Form.Item name="task_id" hidden>
            <Input />
          </Form.Item>
          {/* Loại thực hiện cố định theo route — ẩn trên trang bảo trì/sự cố */}
          <Form.Item
            name="work_type"
            label={isMaintenancePage || isIncidentPage ? undefined : 'Loại thực hiện'}
            rules={[{ required: true, message: 'Vui lòng chọn loại thực hiện' }]}
            initialValue={
              isMaintenancePage ? 'maintenance' :
              isIncidentPage ? 'incident' :
              undefined
            }
            hidden={isMaintenancePage || isIncidentPage}
          >
            <Select placeholder="Chọn loại thực hiện" disabled={isMaintenancePage || isIncidentPage}>
              {isMaintenancePage && <Select.Option value="maintenance">Bảo trì</Select.Option>}
              {isIncidentPage && <Select.Option value="incident">Sự cố</Select.Option>}
              {!isMaintenancePage && !isIncidentPage && (
                <>
                  <Select.Option value="maintenance">Bảo trì</Select.Option>
                  <Select.Option value="incident">Sự cố</Select.Option>
                  <Select.Option value="construction">Thi công</Select.Option>
                </>
              )}
            </Select>
          </Form.Item>

          {isMaintenancePage && (
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item
                  name="category"
                  label="Danh mục"
                  rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
                >
                  <Select
                    placeholder="Chọn danh mục"
                    onChange={(value) => {
                      setSelectedCategoryInModal(value)
                      setSelectedZoneInModal(null)
                      setSelectedBuildingInModal(null)
                      form.setFieldsValue({ zone: undefined, building: undefined, system_type_ids: undefined, system_type_id: undefined })
                    }}
                    showSearch
                    filterOption={(input, option) =>
                      (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                    }
                  >
                    {getCategories().map(category => (
                      <Select.Option key={category.id} value={category.id} label={category.name}>
                        {category.name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  name="zone"
                  label="Khu vực"
                  rules={[{ required: true, message: 'Vui lòng chọn khu vực' }]}
                >
                  <Select
                    placeholder={selectedCategoryInModal ? 'Chọn khu vực' : 'Chọn danh mục trước'}
                    disabled={!selectedCategoryInModal}
                    onChange={(value) => {
                      setSelectedZoneInModal(value)
                      setSelectedBuildingInModal(null)
                      form.setFieldsValue({ building: undefined, system_type_ids: undefined, system_type_id: undefined })
                    }}
                    showSearch
                    filterOption={(input, option) =>
                      (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                    }
                  >
                    {selectedCategoryInModal
                      ? getZonesByCategory(selectedCategoryInModal).map(zone => (
                          <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                            {zone.name}
                          </Select.Option>
                        ))
                      : null}
                  </Select>
                </Form.Item>
              </Col>
            </Row>
          )}

          <Row gutter={12}>
            <Col span={isMaintenancePage ? 12 : 24}>
              <Form.Item
                name="building"
                label="Công trình"
                rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
              >
                <Select
                  placeholder={
                    isIncidentPage
                      ? 'Chọn công trình từ danh sách sự cố'
                      : isMaintenancePage && selectedZoneInModal
                      ? 'Chọn công trình'
                      : isMaintenancePage
                      ? 'Chọn khu vực trước'
                      : 'Chọn công trình'
                  }
                  disabled={isMaintenancePage && !selectedZoneInModal}
                  showSearch
                  optionFilterProp="children"
                  filterOption={(input, option) => {
                    const searchText = input.toLowerCase()
                    const optionText = option?.children?.toLowerCase() || ''
                    return optionText.includes(searchText)
                  }}
                  onChange={async (value) => {
                    setSelectedBuildingInModal(value)
                    form.setFieldsValue({ system_type_ids: undefined, system_type_id: undefined })
                    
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
                  {isIncidentPage
                    ? (() => {
                        // Chỉ hiển thị công trình từ incidents có status = 'open'
                        const openIncidents = incidents.filter(incident => incident.status === 'open')
                        // Loại bỏ duplicate buildings (nhiều incidents có thể cùng một building)
                        const uniqueBuildings = new Map()
                        openIncidents.forEach(incident => {
                          const buildingId = incident.building || incident.building_id
                          const buildingName = incident.building_name
                          if (buildingId && !uniqueBuildings.has(buildingId)) {
                            uniqueBuildings.set(buildingId, buildingName)
                          }
                        })
                        return Array.from(uniqueBuildings.entries()).map(([buildingId, buildingName]) => (
                          <Select.Option key={buildingId} value={buildingId}>
                            {buildingName}
                          </Select.Option>
                        ))
                      })()
                    : isMaintenancePage && selectedZoneInModal
                    ? getBuildingsByZone(selectedZoneInModal).map(building => (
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

          {/* Tiêu đề - Chỉ hiển thị khi loại thực hiện là sự cố - ĐẶT SAU CÔNG TRÌNH */}
          {selectedWorkType === 'incident' && (
            <Form.Item
              noStyle
              shouldUpdate={(prevValues, currentValues) => 
                prevValues.building !== currentValues.building
              }
            >
              {({ getFieldValue }) => {
                const buildingId = getFieldValue('building') || selectedBuildingInModal
                const currentIncidentId = editingAssignment?.incident_id || (editingAssignment?.incident && (typeof editingAssignment.incident === 'object' ? editingAssignment.incident.id : editingAssignment.incident))
                // Lọc incidents theo building, loại trừ:
                // - Sự cố đã được phân công (có task)
                // - Sự cố đã hoàn thành (resolved/closed)
                // Giữ lại sự cố chưa hoàn thành (open / in_progress / transferred)
                const byBuilding = buildingId 
                  ? incidents.filter(incident => incident.building === buildingId || incident.building_id === buildingId)
                  : []
                const filteredIncidents = byBuilding.filter(inc => {
                  // Khi sửa: vẫn hiển thị incident đang được sửa (bất kể status)
                  if (inc.id === currentIncidentId) return true
                  // Chỉ ẩn khi đã hoàn thành — chưa hoàn thành vẫn hiện
                  if (completedIncidentStatuses.includes(inc.status)) return false
                  if (!unfinishedIncidentStatuses.includes(inc.status)) return false
                  // Loại trừ incidents đã được phân công
                  if (assignedIncidentIds.has(inc.id)) return false
                  return true
                })
                
                return (
                  <Form.Item
                    name="incident_id"
                    label="Tiêu đề"
                    rules={[{ required: true, message: 'Vui lòng chọn tiêu đề' }]}
                  >
                    <Select
                      placeholder={
                        !buildingId 
                          ? "Vui lòng chọn công trình trước" 
                          : byBuilding.length === 0 
                            ? "Công trình này chưa có sự cố nào" 
                            : filteredIncidents.length === 0
                              ? "Tất cả sự cố đã được phân công hoặc đã hoàn thành"
                              : "Chọn tiêu đề sự cố"
                      }
                      disabled={!buildingId || filteredIncidents.length === 0}
                      showSearch
                      filterOption={(input, option) =>
                        option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                      }
                      notFoundContent={
                        filteredIncidents.length === 0 && buildingId
                          ? (byBuilding.length === 0 ? "Công trình này chưa có sự cố nào" : "Tất cả sự cố đã được phân công hoặc đã hoàn thành")
                          : "Không tìm thấy"
                      }
                      onChange={(value) => {
                        // Tự động điền description từ incident đã chọn
                        const selectedIncident = incidents.find(inc => inc.id === value)
                        if (selectedIncident && selectedIncident.description) {
                          form.setFieldsValue({ description: selectedIncident.description })
                        }
                      }}
                    >
                      {filteredIncidents.map(incident => (
                        <Select.Option key={incident.id} value={incident.id}>
                          {incident.title}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                )
              }}
            </Form.Item>
          )}

          <Row gutter={12}>
            <Col span={24}>
              <Form.Item
                name="leader"
                label="Người phụ trách"
                rules={[{ required: true, message: 'Vui lòng chọn người phụ trách' }]}
              >
                <Select
                  placeholder="Tìm theo tên hoặc mã NV"
                  showSearch
                  filterOption={(input, option) => {
                    const s = input.toLowerCase().trim()
                    const user = formUsers.find(u => u.id === option?.value)
                    if (!user) return false
                    const name = (user.full_name || user.username || '').toLowerCase()
                    const code = (user.employee_code || '').toLowerCase()
                    return `${name} ${code}`.includes(s)
                  }}
                >
                  {formUsers.map(user => {
                    const codePart = user.employee_code ? ` [${user.employee_code}]` : ''
                    const deptPart = user.department ? ` (${user.department})` : ''
                    return (
                      <Select.Option key={user.id} value={user.id}>
                        {`${user.full_name || user.username || ''}${codePart}${deptPart}`.trim()}
                      </Select.Option>
                    )
                  })}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item
                name="execution_date"
                label="Ngày bắt đầu"
                rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  showTime={
                    isIncidentPage
                      ? { format: 'HH:mm' }
                      : isMaintenancePage
                        ? { format: 'HH:mm', defaultValue: dayjs('08:00', 'HH:mm') }
                        : false
                  }
                  format={isIncidentPage || isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY'}
                  placeholder={isIncidentPage || isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'Chọn ngày bắt đầu'}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="end_date"
                label="Ngày kết thúc"
              >
                <DatePicker
                  style={{ width: '100%' }}
                  showTime={
                    isIncidentPage
                      ? { format: 'HH:mm' }
                      : isMaintenancePage
                        ? { format: 'HH:mm', defaultValue: dayjs('17:00', 'HH:mm') }
                        : false
                  }
                  format={isIncidentPage || isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY'}
                  placeholder={isIncidentPage || isMaintenancePage ? 'DD/MM/YYYY HH:mm' : 'Chọn ngày kết thúc'}
                />
              </Form.Item>
            </Col>
          </Row>

          {/* Đợt + Trạng thái */}
          <Row gutter={12}>
            {isMaintenancePage && (
              <Col span={12}>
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
                const mismatchError = getDotMismatchError(currentDot, calculatedDot)
                const dotValidationError = mismatchError || baseDotError
                // Auto-set đợt: useEffect trên watched fields (không setState trong render)
                // Cảnh báo trùng: hook useMaintenanceDuplicateWarning (API check-duplicate)
                const duplicateWarning = formDuplicateWarning
                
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
                    validateStatus={dotValidationError ? 'error' : duplicateWarning ? 'warning' : ''}
                    help={
                      <>
                        {schedule && (
                          <span style={{ fontSize: 12 }}>
                            Chu kỳ: {schedule.cycle_months} tháng ({Math.floor(12 / schedule.cycle_months)} đợt/năm)
                          </span>
                        )}
                        {calculatedDot && !dotValidationError && (
                          <div style={{ color: '#52c41a', fontSize: 12 }}>Đợt phù hợp: {calculatedDot}</div>
                        )}
                        {dotValidationError && (
                          <div style={{ color: '#ff4d4f', fontSize: 12 }}>{dotValidationError}</div>
                        )}
                        {duplicateWarning && (
                          <div style={{ color: '#faad14', fontSize: 12 }}>{duplicateWarning}</div>
                        )}
                      </>
                    }
                    >
                    <InputNumber
                      min={1}
                      style={{ width: '100%' }}
                      placeholder="Tự động tính"
                      disabled={!buildingId || !systemTypeId || !executionDate}
                    />
                  </Form.Item>
                )
              }}
            </Form.Item>
              </Col>
            )}
            <Col span={isMaintenancePage ? 12 : 24}>
          <Form.Item
            name="status"
            label="Trạng thái"
            initialValue="in_progress"
          >
            <Select placeholder="Chọn trạng thái">
              {getStatusOptions(isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : selectedWorkType).map(option => (
                <Select.Option key={option.value} value={option.value}>
                  {option.label}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="description"
            label="Mô tả"
            rules={[{ required: true, message: 'Vui lòng nhập mô tả' }]}
            style={{ marginBottom: 4 }}
          >
            <TextArea rows={2} placeholder="Mô tả công việc..." />
          </Form.Item>

          <AssignmentDailyStaffingGrid
            key={editingAssignment?.id ? `edit-${editingAssignment.id}` : `new-${modalVisible}`}
            startDate={watchedExecutionDate}
            endDate={watchedEndDate || watchedExecutionDate}
            users={formUsers}
            checked={dailyStaffingChecked}
            onChange={setDailyStaffingChecked}
            canEdit={canCreate || canEdit}
            defaultShiftForDate={(d) =>
              inferShiftForWorkDate(d, watchedExecutionDate, watchedEndDate || watchedExecutionDate)
            }
          />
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
        onClose={() => {
          setViewModalVisible(false)
          setViewingAssignment(null)
          setInspectionImageFiles([])
          inspectionImageFilesRef.current = []
          setInspectionImageRemovedSlots([])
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
