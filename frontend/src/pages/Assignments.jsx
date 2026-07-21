import { useEffect, useState, useMemo, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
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
} from 'antd'
import {
  PlusOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import api, { getResponseData, getAllPaginatedData } from '../utils/api'
import { filterTechnicianUsers, filterTechDepartmentUsers } from '../utils/rolePermissions'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import AssignmentsActionBar from './assignments/components/AssignmentsActionBar'
import PeriodicFiltersCard from './assignments/components/PeriodicFiltersCard'
import IncidentFiltersCard from './assignments/components/IncidentFiltersCard'
import { buildAssignmentsColumns } from './assignments/components/assignmentsTableColumns'
import AssignmentDetailModal from './assignments/components/AssignmentDetailModal'
import AssignmentDailyStaffingGrid from './assignments/components/AssignmentDailyStaffingGrid'
import {
  enumerateTaskDates,
  gridToDaysPayload,
  unionUserIdsFromChecked,
  daysToCheckedMap,
  seedCheckedForRange,
  pruneCheckedToDates,
  hasAnyDailyAssignment,
} from './assignments/staffingUtils'
import DispatchTableCard from '../components/workDispatch/DispatchTableCard'
import { useModulePermission } from '../hooks/useModulePermission'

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
  date_range: null,
})

const Assignments = () => {
  const location = useLocation()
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
  const [loading, setLoading] = useState(false)
  const [assignments, setAssignments] = useState([])
  const [buildings, setBuildings] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])
  const [incidents, setIncidents] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [allBuildings, setAllBuildings] = useState([])
  const [maintenanceSchedules, setMaintenanceSchedules] = useState([])
  const [maintenancePlans, setMaintenancePlans] = useState([])
  const [maintenancePlanItems, setMaintenancePlanItems] = useState([])
  const [tasks, setTasks] = useState([])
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
  const [filters, setFilters] = useState(() => buildDefaultFiltersByRoute({ isMaintenancePage, isIncidentPage }))
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [viewingAssignment, setViewingAssignment] = useState(null)
  const [viewForm] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
  })
  const [filterVisible, setFilterVisible] = useState(false)
  const [sortState, setSortState] = useState({
    field: null, // Không chọn cột sort mặc định (bỏ mũi tên); dữ liệu vẫn hiển thị giảm dần theo Ngày thực hiện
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
  const buildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingsTreeCacheRef = useRef({ fetchedAt: 0, data: [] })
  const usersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const incidentsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const allBuildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const systemTypesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingsInflightRef = useRef(null)
  const buildingsTreeInflightRef = useRef(null)
  const usersInflightRef = useRef(null)
  const incidentsInflightRef = useRef(null)
  const allBuildingsInflightRef = useRef(null)
  const systemTypesInflightRef = useRef(null)

  // Ưu tiên tải danh sách phân công; dữ liệu phụ (dropdown/filter) defer để tránh nghẽn queue API
  useEffect(() => {
    const deferTimer = setTimeout(() => {
      fetchBuildings()
      fetchBuildingsTree()
      fetchAllBuildings()
      fetchUsers()
      fetchIncidents()
      fetchSystemTypes()
    }, 150)
    return () => clearTimeout(deferTimer)
  }, [])

  useEffect(() => {
    // Đồng bộ filter theo route để tránh "lọc sót" do giữ lại filter của trang trước.
    // Đây là nguyên nhân chính gây thiếu task khi chuyển /assignments/add -> /assignments/list mà không F5.
    const newWorkType = isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null
    setFilters(prev => {
      if (prev.work_type === newWorkType) return prev
      return buildDefaultFiltersByRoute({ isMaintenancePage, isIncidentPage })
    })
  }, [location.pathname, isMaintenancePage, isIncidentPage])

  useEffect(() => {
    // Reset pagination về trang 1 khi filter thay đổi
    setPagination(prev => ({ current: 1, pageSize: prev.pageSize }))
  }, [filters.category, filters.zone, filters.building, filters.system_type, filters.leader, filters.user, filters.status, filters.search, filters.date_range, filters.work_type])

  useEffect(() => {
    fetchAssignments()
  }, [filters, activeOperatingYear])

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

  const fetchAssignments = async () => {
    const fetchId = assignmentsFetchIdRef.current + 1
    assignmentsFetchIdRef.current = fetchId

    const isStale = () => fetchId !== assignmentsFetchIdRef.current

    try {
      setLoading(true)

      const params = {
        work_type: filters.work_type,
        building: filters.building,
        status: filters.status,
        system_type: filters.system_type,
        leader: filters.leader,
        // Không lấy dữ liệu được tạo từ trang "Kế hoạch thực hiện"
        exclude_from_execution_plan: 1,
      }
      if (activeOperatingYear) params.operating_year = activeOperatingYear

      // Add date range if selected
      if (filters.date_range && filters.date_range.length === 2) {
        params.execution_date_after = filters.date_range[0].format('YYYY-MM-DD')
        params.execution_date_before = filters.date_range[1].format('YYYY-MM-DD')
      }

      // Server-side filters (đã migrate từ client-side):
      // - category → building__parent__parent_id
      // - zone    → building__parent_id
      // - dot     → so_thu_tu_dot (exact match)
      // - user    → assignments__user_id (với .distinct() phía server)
      if (filters.category) params.category = filters.category
      if (filters.zone) params.zone = filters.zone
      if (filters.dot) params.so_thu_tu_dot = filters.dot
      if (filters.user) params.user = filters.user
      
      let data = await getAllPaginatedData('/personnel/tasks/', params, {
        pageSize: 50,
        maxPages: 200,
        maxRetries: 2,
        skipConcurrencyQueue: true,
      })

      if (isStale()) return
      
      // Safety net: loại bỏ bản ghi từ "Kế hoạch thực hiện" (backend đã lọc, đây là double-check)
      data = (Array.isArray(data) ? data : []).filter(item => !item.from_execution_plan)

      // Client-side search
      if (filters.search) {
        const searchLower = filters.search.toLowerCase()
        data = data.filter(item =>
          item.building_name?.toLowerCase().includes(searchLower) ||
          item.leader_name?.toLowerCase().includes(searchLower) ||
          item.description?.toLowerCase().includes(searchLower)
        )
      }
      
      // Sắp xếp mặc định: Ngày thực hiện (execution_date) mới nhất -> cũ nhất
      // Fallback: Ngày phân công (created_at)
      data = (Array.isArray(data) ? data : []).slice().sort((a, b) => {
        const aExec = a?.execution_date ? dayjs(a.execution_date) : null
        const bExec = b?.execution_date ? dayjs(b.execution_date) : null
        const aCreated = a?.created_at ? dayjs(a.created_at) : null
        const bCreated = b?.created_at ? dayjs(b.created_at) : null

        const aExecVal = aExec && aExec.isValid() ? aExec.valueOf() : null
        const bExecVal = bExec && bExec.isValid() ? bExec.valueOf() : null
        if (aExecVal !== null || bExecVal !== null) {
          if (aExecVal === null) return 1
          if (bExecVal === null) return -1
          if (bExecVal !== aExecVal) return bExecVal - aExecVal
        }

        const aCreatedVal = aCreated && aCreated.isValid() ? aCreated.valueOf() : null
        const bCreatedVal = bCreated && bCreated.isValid() ? bCreated.valueOf() : null
        if (aCreatedVal !== null || bCreatedVal !== null) {
          if (aCreatedVal === null) return 1
          if (bCreatedVal === null) return -1
          return bCreatedVal - aCreatedVal
        }
        return 0
      })

      if (isStale()) return

      setAssignments(data)
    } catch (error) {
      if (isStale()) return
      message.error('Lỗi khi tải danh sách phân công')
      setAssignments([])
    } finally {
      if (!isStale()) {
        setLoading(false)
      }
    }
  }

  const fetchBuildings = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = buildingsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setBuildings(cached.data)
      return cached.data
    }
    if (buildingsInflightRef.current) return buildingsInflightRef.current

    try {
      const promise = api.get('/buildings?building_type=building', { params: { cache_ttl: 300 } }).then((response) => {
        const list = getResponseData(response) || []
        const normalized = (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
        buildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setBuildings(normalized)
        return normalized
      })
      buildingsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
      return []
    } finally {
      buildingsInflightRef.current = null
    }
  }

  const sortTreeByIdAsc = (nodes) => {
    if (!Array.isArray(nodes)) return []
    return nodes.slice().sort((a, b) => (a.id || 0) - (b.id || 0)).map(node => ({
      ...node,
      children: node.children ? sortTreeByIdAsc(node.children) : node.children,
    }))
  }

  const fetchBuildingsTree = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = buildingsTreeCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setBuildingsTree(cached.data)
      return cached.data
    }
    if (buildingsTreeInflightRef.current) return buildingsTreeInflightRef.current

    try {
      const promise = api.get('/buildings?tree=true', { params: { cache_ttl: 300 } }).then((response) => {
        const normalized = sortTreeByIdAsc(getResponseData(response) || [])
        buildingsTreeCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setBuildingsTree(normalized)
        return normalized
      })
      buildingsTreeInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
      return []
    } finally {
      buildingsTreeInflightRef.current = null
    }
  }

  const fetchUsers = async () => {
    const nowMs = Date.now()
    const ttlMs = 5 * 60 * 1000
    const cached = usersCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setUsers(cached.data)
      return cached.data
    }
    if (usersInflightRef.current) return usersInflightRef.current

    try {
      const promise = api.get('/users', {
        params: { status: 'active', cache_ttl: 300 },
      }).then((response) => {
        const normalized = filterTechDepartmentUsers(getResponseData(response) || [])
        usersCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setUsers(normalized)
        return normalized
      })
      usersInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
      return []
    } finally {
      usersInflightRef.current = null
    }
  }

  const fetchIncidents = async () => {
    const nowMs = Date.now()
    const ttlMs = 5 * 60 * 1000
    const cached = incidentsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setIncidents(cached.data)
      return cached.data
    }
    if (incidentsInflightRef.current) return incidentsInflightRef.current

    try {
      // Lấy đủ danh sách (không chỉ 20 dòng) — sự cố chưa hoàn thành phải hiện khi chọn tiêu đề
      const promise = getAllPaginatedData('/incidents', {
        cache_ttl: 60,
      }, {
        pageSize: 100,
        maxPages: 50,
        maxRetries: 2,
      }).then((list) => {
        const normalized = (Array.isArray(list) ? list : [])
          .slice()
          .sort((a, b) => (b.id || 0) - (a.id || 0))
        incidentsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setIncidents(normalized)
        return normalized
      })
      incidentsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching incidents:', error)
      setIncidents([])
      return []
    } finally {
      incidentsInflightRef.current = null
    }
  }

  const fetchAllBuildings = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = allBuildingsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setAllBuildings(cached.data)
      return cached.data
    }
    if (allBuildingsInflightRef.current) return allBuildingsInflightRef.current

    try {
      const promise = api.get('/buildings', { params: { cache_ttl: 300 } }).then((response) => {
        const data = getResponseData(response)
        const normalized = Array.isArray(data) ? data : []
        allBuildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setAllBuildings(normalized)
        return normalized
      })
      allBuildingsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching all buildings:', error)
      setAllBuildings([])
      return []
    } finally {
      allBuildingsInflightRef.current = null
    }
  }

  const fetchSystemTypes = async () => {
    const nowMs = Date.now()
    const ttlMs = 15 * 60 * 1000
    const cached = systemTypesCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setSystemTypes(cached.data)
      return cached.data
    }
    if (systemTypesInflightRef.current) return systemTypesInflightRef.current

    try {
      const promise = api.get('/system-types/', { params: { cache_ttl: 300 } }).then((response) => {
        const data = getResponseData(response)
        const list = Array.isArray(data) ? data : []
        systemTypesCacheRef.current = { fetchedAt: Date.now(), data: list }
        setSystemTypes(list)
        return list
      })
      systemTypesInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
      return []
    } finally {
      systemTypesInflightRef.current = null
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

  // Lazy-load: chỉ gọi khi mở modal Add/Edit, không gọi khi trang mount
  // Chạy song song để không chặn UI (không await)
  const fetchModalData = () => {
    fetchTasks()
    fetchMaintenanceSchedules()
    fetchMaintenancePlans()
    fetchMaintenancePlanItems()
  }

  const fetchTasks = async () => {
    try {
      const data = await getAllPaginatedData('/personnel/tasks/', {
        // Không lấy dữ liệu được tạo từ trang "Kế hoạch thực hiện"
        exclude_from_execution_plan: 1,
      })
      const tasksList = Array.isArray(data) ? data : []
      // Lọc lại trên client để đảm bảo không có dữ liệu từ "Kế hoạch thực hiện"
      setTasks(tasksList.filter(task => !task.from_execution_plan))
    } catch (error) {
      console.error('Error fetching tasks:', error)
      setTasks([])
    }
  }

  // Helper functions for tree
  const getCategories = () => {
    const categories = []
    const collectCategories = (nodes) => {
      nodes.forEach(node => {
        if (node.building_type === 'category') categories.push(node)
        if (node.children) collectCategories(node.children)
      })
    }
    collectCategories(buildingsTree)
    return categories
  }

  const getZones = () => {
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

  const getZonesByCategory = (categoryId) => {
    const findCategory = (nodes) => {
      for (const node of nodes) {
        if (node.id === categoryId && node.building_type === 'category') return node
        if (node.children) {
          const found = findCategory(node.children)
          if (found) return found
        }
      }
      return null
    }
    const category = findCategory(buildingsTree)
    return category?.children || []
  }

  const getBuildingsByZone = (zoneId) => {
    const findZone = (nodes) => {
      for (const node of nodes) {
        if (node.id === zoneId && node.building_type === 'zone') return node
        if (node.children) {
          const found = findZone(node.children)
          if (found) return found
        }
      }
      return null
    }
    const zone = findZone(buildingsTree)
    return zone?.children || []
  }

  // Helper function để tìm zone của một building
  const getZoneForBuilding = (buildingId) => {
    const result = getCategoryAndZoneForBuilding(buildingId)
    return result?.zoneId ?? null
  }

  // Helper: tìm category và zone của một building từ cây (chỉ cần buildingId, không cần building trong danh sách phẳng)
  const getCategoryAndZoneForBuilding = (buildingId) => {
    if (!buildingId || !buildingsTree || buildingsTree.length === 0) return null
    const findCategoryAndZone = (nodes, parentCategory = null) => {
      for (const node of nodes) {
        let currentCategory = parentCategory
        if (node.building_type === 'category') {
          currentCategory = node.id
        }
        if (node.building_type === 'zone' && node.children) {
          if (node.children.some(child => child.id === buildingId)) {
            return { categoryId: currentCategory, zoneId: node.id }
          }
        }
        if (node.children) {
          const found = findCategoryAndZone(node.children, currentCategory)
          if (found) return found
        }
      }
      return null
    }
    return findCategoryAndZone(buildingsTree)
  }

  const getBuildingsByCategory = (categoryId) => {
    const zones = getZonesByCategory(categoryId)
    const buildings = []
    zones.forEach(zone => {
      if (zone.children) {
        buildings.push(...zone.children)
      }
    })
    return buildings
  }

  // Tính toán danh sách đợt từ assignments
  const availableDots = useMemo(() => {
    const dots = [...new Set(assignments.map(a => a.so_thu_tu_dot).filter(Boolean))]
    return dots.sort((a, b) => a - b)
  }, [assignments])

  // Các sự cố đã được phân công hoặc đã hoàn thành - ẩn khỏi dropdown khi tạo mới
  // Gồm: (1) có personnel task, (2) task trạng thái Hoàn thành, (3) incident đã resolved/closed
  // Khi sửa: vẫn hiển thị sự cố đang được sửa (editingAssignment.incident_id)
  const assignedIncidentIds = useMemo(() => {
    // Dùng assignments (không dùng tasks) vì:
    // - Trang sự cố (/assignments/list): assignments đã lấy toàn bộ incident tasks (không lọc date)
    // - Trang bảo trì (/assignments/add): dropdown sự cố không hiển thị (gated bởi isIncidentPage)
    const ids = new Set()
    assignments.forEach(t => {
      if (t.work_type === 'incident') {
        const incId = t.incident_id || (t.incident && (typeof t.incident === 'object' ? t.incident.id : t.incident))
        if (incId) ids.add(incId)
      }
    })
    return ids
  }, [assignments])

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
    const dailyDays = record.daily_staffing?.days
    const hasDaily = Array.isArray(dailyDays) && dailyDays.some((d) => (d.user_ids || []).length > 0)
    if (hasDaily) {
      setDailyStaffingChecked(daysToCheckedMap(dailyDays))
    } else {
      setDailyStaffingChecked(seedCheckedForRange(assignedUserIds, dateCols))
    }

    setSelectedBuildingInModal(record.building)
    setModalVisible(true)
    fetchModalData()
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
  }

  // Deep-link: /assignments/add|list?id=123 → mở drawer chi tiết
  useEffect(() => {
    if (!isMaintenancePage && !isIncidentPage) return
    const raw = searchParams.get('id')
    if (!raw) {
      deepLinkHandledRef.current = null
      return
    }
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) return
    if (deepLinkHandledRef.current === id) return
    deepLinkHandledRef.current = id

    let cancelled = false
    ;(async () => {
      try {
        const { data } = await api.get(`/personnel/tasks/${id}/`)
        if (cancelled || !data) return
        handleView(data)
      } catch (err) {
        console.warn('[Assignments] deep-link task failed:', err)
        message.error('Không tải được chi tiết công việc')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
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
      return data.map((item, index) => [
        index + 1,
        formatExportDateRange(item.execution_date, item.end_date),
        getZoneForItem(item),
        item.building_name || '-',
        item.system_type_name || '-',
        item.leader_name || '-',
        item.assignments?.map((a) => a.user_name).join(', ') || '-',
        getStatusLabel(item.status, item.work_type),
      ])
    }
    if (isMaintenancePage) {
      return data.map((item, index) => [
        index + 1,
        formatExportDateTime(item.execution_date),
        formatExportDateTime(item.end_date),
        item.leader_name || '-',
        item.assignments?.map((a) => a.user_name).join(', ') || '-',
        getZoneForItem(item),
        item.building_name || '-',
        item.system_type_name || '-',
        item.so_thu_tu_dot ? `Đợt ${item.so_thu_tu_dot}` : '-',
        getStatusLabel(item.status, item.work_type),
      ])
    }
    return data.map((item) => [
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
      getStatusLabel(item.status, item.work_type),
      item.description || '-',
    ])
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

  const buildSingleExportFields = (assignment) => {
    const zone = getZoneForItem(assignment)
    const userNames = assignment.assignments?.map((a) => a.user_name).join(', ') || '-'

    if (assignment.work_type === 'incident' || isIncidentPage) {
      return [
        ['Thời gian', formatExportDateRange(assignment.execution_date, assignment.end_date)],
        ['Khu vực', zone],
        ['Công trình', assignment.building_name || '-'],
        ['Hệ thống', assignment.system_type_name || '-'],
        ['Người phụ trách', assignment.leader_name || '-'],
        ['Nhân viên', userNames],
        ['Trạng thái', getStatusLabel(assignment.status, assignment.work_type)],
        ['Mô tả', assignment.description || '-'],
        ['Phương án khắc phục', assignment.phuong_an_khac_phuc || '-'],
      ]
    }
    if (assignment.work_type === 'maintenance' || isMaintenancePage) {
      return [
        ['Ngày thực hiện', formatExportDateTime(assignment.execution_date)],
        ['Ngày kết thúc', formatExportDateTime(assignment.end_date)],
        ['Người phụ trách', assignment.leader_name || '-'],
        ['Nhân viên', userNames],
        ['Khu vực', zone],
        ['Công trình', assignment.building_name || '-'],
        ['Hệ thống', assignment.system_type_name || '-'],
        ['Đợt', assignment.so_thu_tu_dot ? `Đợt ${assignment.so_thu_tu_dot}` : '-'],
        ['Trạng thái', getStatusLabel(assignment.status, assignment.work_type)],
        ['Mô tả', assignment.description || '-'],
        ['Đề xuất', assignment.phuong_an_khac_phuc || '-'],
      ]
    }
    return [
      ['Ngày phân công', assignment.created_at ? dayjs(assignment.created_at).format('DD/MM/YYYY HH:mm') : '-'],
      ['Khu vực', zone],
      ['Công trình', assignment.building_name || '-'],
      ['Loại thực hiện', getWorkTypeLabel(assignment.work_type)],
      ['Hệ thống', assignment.system_type_name || '-'],
      ['Ngày thực hiện', formatExportDateTime(assignment.execution_date)],
      ['Ngày kết thúc', formatExportDateTime(assignment.end_date)],
      ['Người phụ trách', assignment.leader_name || '-'],
      ['Nhân viên', userNames],
      ['Trạng thái', getStatusLabel(assignment.status, assignment.work_type)],
      ['Mô tả', assignment.description || '-'],
    ]
  }

  const handleExportExcel = () => {
    if (sortedAssignments.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const headers = getListExportHeaders()
      const rows = buildListExportRows(sortedAssignments)
      const { title, filename } = getListExportMeta()

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        `"${title}"`,
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `${filename}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const buildListExportTableHtml = (data) => {
    const headers = getListExportHeaders()
    const rows = buildListExportRows(data)
    const headerCells = headers.map((h) => `<th>${h}</th>`).join('')
    const bodyRows = rows
      .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
      .join('')
    return `
      <table>
        <thead><tr>${headerCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    `
  }

  const handleExportPDF = async () => {
    if (sortedAssignments.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const printWindow = window.open('', '_blank')
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      const { title } = getListExportMeta()
      
      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title,
        exportDate: dayjs().format('DD/MM/YYYY HH:mm')
      })
      
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>${title}</title>
          <style>
            @page { margin: 20mm; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 0; font-size: 11px; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
            th, td { border: 1px solid #ddd; padding: 6px; text-align: left; font-size: 10px; white-space: nowrap; }
            th { background-color: #667eea; color: white; font-weight: bold; }
            td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 10px; padding: 10px 20px; }
          </style>
        </head>
        <body>
          ${headerHtml}
          ${buildListExportTableHtml(sortedAssignments)}
          <div class="footer">
            <p>Trang 1 | Tổng số bản ghi: ${sortedAssignments.length}</p>
          </div>
        </body>
        </html>
      `)
      
      printWindow.document.close()
      setTimeout(() => {
        printWindow.print()
      }, 250)
      message.success('Đang mở cửa sổ in PDF...')
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const handleExportPDFSingle = async (assignment) => {
    try {
      const printWindow = window.open('', '_blank')
      const { title } = getSingleExportMeta(assignment)
      const fields = buildSingleExportFields(assignment)
      const infoRows = fields
        .map(([label, value]) => `<tr><td>${label}</td><td>${value}</td></tr>`)
        .join('')

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title,
        exportDate: dayjs().format('DD/MM/YYYY HH:mm')
      })
      
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>${title}</title>
          <style>
            @page { 
              size: A4;
              margin: 15mm;
            }
            body { 
              font-family: Arial, sans-serif; 
              margin: 0; 
              padding: 0;
              font-size: 11px;
            }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            .header h1 { font-size: 18px; }
            .header p { font-size: 10px; margin: 3px 0; }
            .info-table { 
              width: 100%; 
              border-collapse: collapse; 
              margin-top: 0;
              page-break-inside: avoid;
            }
            .info-table td { 
              padding: 8px; 
              border: 1px solid #ddd;
              vertical-align: top;
            }
            .info-table { 
              table-layout: auto;
            }
            .info-table td { 
              white-space: nowrap;
            }
            .info-table td:first-child { 
              background-color: #f5f5f5; 
              font-weight: bold; 
              min-width: 25%;
            }
            .info-table td:last-child {
              max-width: 75%;
              overflow: hidden;
              text-overflow: ellipsis;
            }
            .footer { 
              position: fixed; 
              bottom: 0; 
              left: 0; 
              width: 100%; 
              text-align: left; 
              color: #666; 
              font-size: 10px;
              padding: 10px 20px;
            }
          </style>
        </head>
        <body>
          ${headerHtml}
          
          <table class="info-table">
            ${infoRows}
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
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const handleExportExcelSingle = (assignment) => {
    try {
      const { title, filename } = getSingleExportMeta(assignment)
      const fields = buildSingleExportFields(assignment)
      const headers = fields.map(([label]) => label)
      const row = fields.map(([, value]) => value)

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        `"${title}"`,
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `${filename}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const closeAssignmentDrawer = () => {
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
      const selectedZone = values.zone || selectedZoneInModal
      
      // Nếu không có zone, lấy từ building
      const buildingZone = getZoneForBuilding(buildingId)
      const zoneToCheck = selectedZone || buildingZone
      
      if (!zoneToCheck) {
        console.warn('Không thể xác định zone để kiểm tra duplicate')
      } else {
        // Kiểm tra từng system type được chọn
        // Sử dụng cả assignments và tasks để đảm bảo kiểm tra đầy đủ (loại bỏ duplicate theo id)
        const tasksMap = new Map()
        assignments.forEach(t => { if (t.id) tasksMap.set(t.id, t) })
        tasks.forEach(t => { if (t.id) tasksMap.set(t.id, t) })
        const allTasksToCheck = Array.from(tasksMap.values())
        for (const systemTypeId of systemTypeIdsForValidation) {
          const existingTasks = allTasksToCheck.filter(t => {
            // Loại trừ task đang chỉnh sửa trước
            if (isEditing && Number(t.id) === Number(editingTaskId)) return false
            
            // Kiểm tra work_type
            if (t.work_type !== 'maintenance') return false
            
            // Kiểm tra building
            const taskBuildingId = t.building || t.building_id
            if (taskBuildingId !== buildingId) return false
            
            // Kiểm tra system_type
            const taskSystemTypeId = t.system_type || t.system_type_id
            if (taskSystemTypeId !== systemTypeId) return false
            
            // Kiểm tra đợt
            if (t.so_thu_tu_dot !== dot) return false
            
            // Kiểm tra zone của task (từ building của task)
            const taskZone = getZoneForBuilding(taskBuildingId)
            // So sánh zone: phải khớp với zone đã chọn
            if (taskZone !== zoneToCheck) return false
            
            // Kiểm tra status (chỉ kiểm tra active hoặc không có status hoặc in_progress)
            if (t.status && t.status !== 'active' && t.status !== 'in_progress') return false
            
            return true
          })
          
          if (existingTasks.length > 0) {
            const systemTypeName = systemTypes.find(st => st.id === systemTypeId)?.name || systemTypeId
            message.error(`Công việc bảo trì đã tồn tại với cùng Khu vực -> Công trình -> Hệ thống "${systemTypeName}" -> Đợt ${dot}`)
            console.log('Duplicate check in handleSubmit - Found existing tasks:', {
              buildingId,
              systemTypeId,
              systemTypeName,
              dot,
              zoneToCheck,
              existingTasks: existingTasks.map(t => ({
                id: t.id,
                building: t.building || t.building_id,
                system_type: t.system_type || t.system_type_id,
                so_thu_tu_dot: t.so_thu_tu_dot,
                zone: getZoneForBuilding(t.building || t.building_id),
                status: t.status
              })),
              allTasks: allTasksToCheck.length,
              maintenanceTasks: allTasksToCheck.filter(t => t.work_type === 'maintenance').length
            })
            return
          }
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
        fetchTasks()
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
          await fetchTasks()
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
      fetchTasks()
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
    // Nếu có work_type, dùng mapping theo work_type
    if (workType) {
      const options = getStatusOptions(workType)
      const option = options.find(opt => opt.value === status)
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

  // Phân trang thủ công: slice data và dùng thanh phân trang tùy chỉnh (tránh bug dropdown của Table)
  const sortedAssignments = useMemo(() => {
    const list = Array.isArray(assignments) ? assignments.slice() : []

    const getTime = (obj, field) => {
      const v = obj?.[field]
      if (!v) return null
      const t = dayjs(v)
      return t.isValid() ? t.valueOf() : null
    }

    const compare = (a, b, field, order) => {
      const sortField = field === 'date_range' ? 'execution_date' : field
      const aVal = getTime(a, sortField)
      const bVal = getTime(b, sortField)
      if (aVal === null && bVal === null) return 0
      if (aVal === null) return 1
      if (bVal === null) return -1
      return order === 'ascend' ? aVal - bVal : bVal - aVal
    }

    list.sort((a, b) => {
      // Khi user chọn sort theo cột thì dùng sortState; không thì mặc định giảm dần theo Ngày thực hiện
      const primary =
        sortState.field && sortState.order
          ? compare(a, b, sortState.field, sortState.order)
          : 0
      if (primary !== 0) return primary
      // Mặc định: Ngày thực hiện giảm dần (mới nhất trước)
      const execFallback = compare(a, b, 'execution_date', 'descend')
      if (execFallback !== 0) return execFallback
      return compare(a, b, 'created_at', 'descend')
    })

    return list
  }, [assignments, sortState.field, sortState.order])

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
      setFilters(patch)
      return
    }
    setFilters((prev) => ({ ...prev, ...patch }))
  }

  const mediaBaseUrl = api.defaults.baseURL?.replace('/api', '') || 'http://localhost:8000'

  const emptyStateTitle = isMaintenancePage
    ? 'Chưa có công việc định kỳ phù hợp bộ lọc'
    : isIncidentPage
      ? 'Chưa có công việc đột xuất phù hợp bộ lọc'
      : 'Chưa có dữ liệu điều phối công việc'

  const usePlainTableCard = isMaintenancePage || isIncidentPage

  return (
    <div
      className={usePlainTableCard ? 'assignments-table-page' : undefined}
      style={{ background: 'transparent', minHeight: '100%' }}
    >
      <style>
        {`
          .status-select.status-completed .ant-select-selector {
            background-color: #52c41a !important;
            border-color: #52c41a !important;
          }
          .status-select.status-completed .ant-select-selection-item {
            color: #ffffff !important;
          }
          .status-select.status-in_progress .ant-select-selector {
            background-color: #ffffff !important;
            border-color: #d9d9d9 !important;
          }
          .status-select.status-in_progress .ant-select-selection-item {
            color: #000000 !important;
          }
          /* Sticky header + Thời gian 2 dòng (bảo trì / sự cố) */
          .assignments-table-page .dispatch-modern-table .ant-table,
          .assignments-table-page .assignments-table-card .ant-card-body,
          .assignments-table-page .assignments-table-card {
            overflow: visible !important;
          }
          .assignments-table-page .assignments-table .ant-table-sticky-holder {
            z-index: 6 !important;
            background: linear-gradient(180deg, #eef6fb 0%, #e6f1f8 100%) !important;
          }
          .assignments-table-page .assignments-table .ant-table-sticky-holder .ant-table-thead > tr > th {
            background: linear-gradient(180deg, #eef6fb 0%, #e6f1f8 100%) !important;
          }
          .assignments-table-page .assignments-table .ant-table-sticky-scroll {
            z-index: 7 !important;
          }
          .assignments-date-range {
            display: flex;
            flex-direction: column;
            line-height: 1.35;
            font-size: 12px;
            white-space: normal;
            color: rgba(0, 0, 0, 0.88);
          }
          .assignments-table-page .assignments-table .ant-table-tbody > tr > td {
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .assignments-table .assignments-col-date {
            white-space: normal;
            overflow: visible;
            text-overflow: unset;
          }
          /* Modal thêm/sửa phân công: gọn, không cuộn */
          .assignments-form-modal .ant-modal-body {
            padding: 12px 20px 8px;
            overflow: hidden;
          }
          .assignments-form-modal .ant-form-item {
            margin-bottom: 10px;
          }
          .assignments-form-modal .ant-form-item-label {
            padding-bottom: 2px;
          }
          .assignments-form-modal .ant-form-item-label > label {
            height: auto;
            font-size: 13px;
          }
          .assignments-form-modal .ant-form-item-explain,
          .assignments-form-modal .ant-form-item-extra {
            font-size: 12px;
            min-height: 0;
          }
          .assignments-form-modal .ant-select-selection-overflow {
            max-height: 56px;
            overflow-y: auto;
          }
          /* Modal chi tiết phân công — đồng bộ với form thêm/sửa */
          .assignments-detail-modal .ant-modal-body {
            padding: 12px 20px 8px;
            overflow: hidden;
          }
          .assignments-detail-modal .ant-form-item {
            margin-bottom: 10px;
          }
          .assignments-detail-modal .ant-form-item-label {
            padding-bottom: 2px;
          }
          .assignments-detail-modal .ant-form-item-label > label {
            height: auto;
            font-size: 13px;
          }
          .assignments-detail-descriptions .ant-descriptions-item-label {
            width: 120px;
            font-size: 13px;
            padding: 8px 12px !important;
          }
          .assignments-detail-descriptions .ant-descriptions-item-content {
            font-size: 13px;
            padding: 8px 12px !important;
          }
        `}
      </style>

      {/* Bộ lọc + Actions - Card chung */}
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
          onOperatingYearChange={setActiveOperatingYear}
          operatingYearsList={operatingYearsList}
          onPrint={handlePrint}
          onExportExcel={handleExportExcel}
          onExportPDF={handleExportPDF}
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

      {/* Table */}
      {usePlainTableCard ? (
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
                  setSortState({ field: 'execution_date', order: 'descend' })
                }
              }
            }}
            pagination={{
              current: tableCurrent,
              pageSize: tablePageSize,
              total: sortedAssignments.length,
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
                  setSortState({ field: 'execution_date', order: 'descend' })
                }
              }
            }}
            pagination={{
              current: tableCurrent,
              pageSize: tablePageSize,
              total: sortedAssignments.length,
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
        className="assignments-form-drawer"
        title={
          <Space>
            <TeamOutlined style={{ color: '#667eea' }} />
            <span>{editingAssignment ? 'Sửa phân công' : 'Thêm phân công mới'}</span>
          </Space>
        }
        open={modalVisible}
        onClose={closeAssignmentDrawer}
        width="min(720px, 96vw)"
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
                    const user = users.find(u => u.id === option?.value)
                    if (!user) return false
                    const name = (user.full_name || user.username || '').toLowerCase()
                    const code = (user.employee_code || '').toLowerCase()
                    return `${name} ${code}`.includes(s)
                  }}
                >
                  {users.map(user => {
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
                
                // Tìm maintenance schedule và plan cho building + system_type (lấy hệ thống đầu tiên để tính đợt)
                const schedule = systemTypeId ? maintenanceSchedules.find(s => 
                  s.building === buildingId && s.system_type === systemTypeId
                ) : null
                const plan = systemTypeId ? maintenancePlans.find(p => 
                  p.schedule && (p.schedule === schedule?.id || (p.building_id === buildingId && p.system_type_id === systemTypeId))
                ) : null
                
                // Lấy các plan items của plan này
                const planItems = plan ? maintenancePlanItems.filter(item => 
                  item.plan === plan.id || item.plan_id === plan.id
                ).sort((a, b) => a.so_thu_tu_dot - b.so_thu_tu_dot) : []
                
                // Tìm đợt phù hợp dựa trên ngày bắt đầu và ngày kết thúc
                let calculatedDot = null
                let dotValidationError = null
                
                if (buildingId && systemTypeId && executionDate && plan && schedule && planItems.length > 0) {
                  const execDate = dayjs(executionDate)
                  const endDateObj = endDate ? dayjs(endDate) : null
                  
                  // Kiểm tra execDate và endDateObj có hợp lệ không
                  if (!execDate.isValid()) {
                    dotValidationError = 'Ngày bắt đầu không hợp lệ'
                  } else if (endDateObj && !endDateObj.isValid()) {
                    dotValidationError = 'Ngày kết thúc không hợp lệ'
                  } else {
                    // Tìm đợt có khoảng thời gian chứa execution_date và end_date
                    for (const item of planItems) {
                      if (!item.ngay_du_kien) continue
                      
                      const itemStartDate = dayjs(item.ngay_du_kien)
                      const itemEndDate = itemStartDate.add(item.chu_ky_thang || schedule.cycle_months, 'month')
                      
                      // Kiểm tra xem execution_date và end_date có nằm trong khoảng thời gian của đợt này không
                      // Sử dụng isAfter hoặc isSame thay vì isSameOrAfter
                      const execDateValue = execDate.startOf('day').valueOf()
                      const endDateValue = endDateObj ? endDateObj.startOf('day').valueOf() : null
                      const itemStartValue = itemStartDate.startOf('day').valueOf()
                      const itemEndValue = itemEndDate.startOf('day').valueOf()
                      
                      const isExecutionDateInRange = execDateValue >= itemStartValue && execDateValue < itemEndValue
                      const isEndDateInRange = !endDateValue || (endDateValue >= itemStartValue && endDateValue < itemEndValue)
                      
                      if (isExecutionDateInRange && isEndDateInRange) {
                        calculatedDot = item.so_thu_tu_dot
                        break
                      }
                    }
                  }
                  
                  // Nếu không tìm thấy đợt phù hợp, cảnh báo
                  if (executionDate && !calculatedDot && planItems.length > 0) {
                    dotValidationError = 'Ngày không khớp với đợt nào trong kế hoạch bảo trì'
                  }
                  
                  // Validate đợt nếu người dùng nhập thủ công
                  if (currentDot && calculatedDot && currentDot !== calculatedDot) {
                    dotValidationError = `Đợt ${currentDot} không khớp. Đợt phù hợp: ${calculatedDot}`
                  }
                  
                  // Tự động set đợt nếu chưa có
                  if (!currentDot && calculatedDot) {
                    setTimeout(() => {
                      form.setFieldsValue({ so_thu_tu_dot: calculatedDot })
                    }, 100)
                  }
                }
                
                // Kiểm tra công việc đã tồn tại chưa (Khu vực -> Công trình -> Hệ thống -> Đợt)
                let duplicateWarning = null
                if (buildingId && systemTypeId) {
                  const dotToCheck = currentDot || calculatedDot
                  const selectedZone = getFieldValue('zone') || selectedZoneInModal
                  
                  // Lấy zone của building đã chọn (fallback nếu không có selectedZone)
                  const buildingZone = getZoneForBuilding(buildingId)
                  const zoneToCheck = selectedZone || buildingZone
                  
                  if (dotToCheck && zoneToCheck) {
                    // Kiểm tra các tasks hiện có
                    const editingTaskIdInForm = getFieldValue('task_id')
                    const existingTasks = tasks.filter(t => {
                      // Loại trừ task đang chỉnh sửa trước
                      if (editingTaskIdInForm != null && Number(t.id) === Number(editingTaskIdInForm)) return false
                      
                      // Kiểm tra work_type
                      if (t.work_type !== 'maintenance') return false
                      
                      // Kiểm tra building
                      const taskBuildingId = t.building || t.building_id
                      if (taskBuildingId !== buildingId) return false
                      
                      // Kiểm tra system_type
                      const taskSystemTypeId = t.system_type || t.system_type_id
                      if (taskSystemTypeId !== systemTypeId) return false
                      
                      // Kiểm tra đợt
                      if (t.so_thu_tu_dot !== dotToCheck) return false
                      
                      // Kiểm tra zone của task (từ building của task)
                      const taskZone = getZoneForBuilding(taskBuildingId)
                      // So sánh zone: phải khớp với zone đã chọn
                      if (taskZone !== zoneToCheck) return false
                      
                      // Kiểm tra status (chỉ kiểm tra active hoặc không có status hoặc in_progress)
                      if (t.status && t.status !== 'active' && t.status !== 'in_progress') return false
                      
                      return true
                    })
                    
                    if (existingTasks.length > 0) {
                      duplicateWarning = 'Đã tồn tại công việc cùng Khu vực → Công trình → Hệ thống → Đợt'
                    }
                  }
                }
                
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
            users={users}
            checked={dailyStaffingChecked}
            onChange={setDailyStaffingChecked}
            canEdit={canCreate || canEdit}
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
        onClose={() => {
          setViewModalVisible(false)
          setViewingAssignment(null)
          setInspectionImageFiles([])
          inspectionImageFilesRef.current = []
          setInspectionImageRemovedSlots([])
        }}
        onSave={handleSavePhuongAn}
        onPrint={() => handleExportPDFSingle(viewingAssignment)}
        onExportExcel={() => handleExportExcelSingle(viewingAssignment)}
        onExportPDF={() => handleExportPDFSingle(viewingAssignment)}
        inspectionImageInputRef={inspectionImageInputRef}
        handleInspectionImageInputChange={handleInspectionImageInputChange}
        inspectionImageRemovedSlots={inspectionImageRemovedSlots}
        setInspectionImageRemovedSlots={setInspectionImageRemovedSlots}
        inspectionImageFiles={inspectionImageFiles}
        inspectionImageFilesRef={inspectionImageFilesRef}
        setInspectionImageFiles={setInspectionImageFiles}
        mediaBaseUrl={mediaBaseUrl}
      />
    </div>
  )
}

export default Assignments
