import { useEffect, useState, useMemo, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Select,
  Input,
  InputNumber,
  message,
  Spin,
  Row,
  Col,
  Popconfirm,
  DatePicker,
  Badge,
  Tooltip,
  Collapse,
  Descriptions,
  Divider,
  Image,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  TeamOutlined,
  HomeOutlined,
  EnvironmentOutlined,
  UserOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  SearchOutlined,
  EyeOutlined,
  FilterOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import api, { getResponseData, getAllPaginatedData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'

const { TextArea } = Input
const { RangePicker } = DatePicker
const { Panel } = Collapse

/** 7 ngày liền kề: 2 ngày trước + hôm nay + 4 ngày sau */
const getDefaultMaintenanceDateRange = () => [dayjs().subtract(2, 'day'), dayjs().add(4, 'day')]

const Assignments = () => {
  const location = useLocation()
  const isMaintenancePage = location.pathname === '/assignments/add'
  const isIncidentPage = location.pathname === '/assignments/list'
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
  const [form] = Form.useForm()
  const [filters, setFilters] = useState(() => ({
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
    date_range: isMaintenancePage ? getDefaultMaintenanceDateRange() : null,
  }))
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [viewingAssignment, setViewingAssignment] = useState(null)
  const [viewForm] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 50, // Hiển thị nhiều dòng hơn cho Sự cố đột xuất / Công việc định kỳ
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
  const assignmentsAbortRef = useRef(null)

  useEffect(() => {
    fetchBuildings()
    fetchBuildingsTree()
    fetchAllBuildings()
    fetchUsers()
    fetchIncidents()
    fetchSystemTypes()
  }, [])

  useEffect(() => {
    // Cập nhật work_type khi route thay đổi.
    // Guard: trả về cùng object prev nếu work_type không đổi → không trigger fetchAssignments dư thừa.
    const newWorkType = isMaintenancePage ? 'maintenance' : isIncidentPage ? 'incident' : null
    setFilters(prev => {
      if (prev.work_type === newWorkType) return prev
      return {
        ...prev,
        work_type: newWorkType,
        date_range: isMaintenancePage ? getDefaultMaintenanceDateRange() : prev.date_range,
      }
    })
  }, [location.pathname, isMaintenancePage, isIncidentPage])

  useEffect(() => {
    // Reset pagination về trang 1 khi filter thay đổi
    setPagination(prev => ({ current: 1, pageSize: prev.pageSize }))
  }, [filters.category, filters.zone, filters.building, filters.system_type, filters.leader, filters.user, filters.status, filters.search, filters.date_range, filters.work_type])

  useEffect(() => {
    fetchAssignments()
  }, [filters, activeOperatingYear])

  useEffect(() => {
    return () => {
      if (assignmentsAbortRef.current) {
        assignmentsAbortRef.current.abort()
      }
    }
  }, [])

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

    if (assignmentsAbortRef.current) {
      assignmentsAbortRef.current.abort()
    }
    const abortController = new AbortController()
    assignmentsAbortRef.current = abortController

    const isStale = () =>
      fetchId !== assignmentsFetchIdRef.current || abortController.signal.aborted

    try {
      setLoading(true)
      setPagination(prev => ({ ...prev, current: 1 }))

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
        signal: abortController.signal,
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
      setPagination(prev => ({ ...prev, current: 1 }))
    } catch (error) {
      if (error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED' || error?.name === 'AbortError') {
        return
      }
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
    try {
      const response = await api.get('/buildings?building_type=building')
      const list = getResponseData(response) || []
      setBuildings((Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0)))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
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
    try {
      const response = await api.get('/buildings?tree=true')
      setBuildingsTree(sortTreeByIdAsc(getResponseData(response) || []))
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
    }
  }

  // Helper function to check if a role code is an employee role (nhân viên)
  // Nhân viên: role !== 'admin' && role !== 'manager' (chỉ lấy từ tab "Nhân viên")
  const isEmployeeRole = (roleCode) => {
    if (!roleCode) return false
    // Chỉ lấy nhân viên, không bao gồm admin và manager
    return roleCode !== 'admin' && roleCode !== 'manager'
  }

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users')
      const allUsers = getResponseData(response)
      // Filter to only include employee users (nhân viên từ tab "Nhân viên")
      // Không bao gồm admin và manager
      const employeeUsers = allUsers.filter(user => isEmployeeRole(user.role))
      setUsers(employeeUsers)
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }

  const fetchIncidents = async () => {
    try {
      // Fetch all incidents (not just open) để có thể chọn tiêu đề từ tất cả sự cố
      const response = await api.get('/incidents', {
        params: { page: 1, page_size: 20, cache_ttl: 60 },
      })
      setIncidents(getResponseData(response))
    } catch (error) {
      console.error('Error fetching incidents:', error)
      setIncidents([])
    }
  }

  const fetchAllBuildings = async () => {
    try {
      const response = await api.get('/buildings')
      const data = getResponseData(response)
      setAllBuildings(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Error fetching all buildings:', error)
      setAllBuildings([])
    }
  }

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types/')
      const data = getResponseData(response)
      const list = Array.isArray(data) ? data : []
      setSystemTypes(list)
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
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

  // Sự cố đã xử lý xong (resolved/closed) - không hiển thị khi thêm phân công mới
  const completedIncidentStatuses = ['resolved', 'closed', 'transferred']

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
      user_ids: assignedUserIds,
      execution_date: normExecDate,
      end_date: normEndDate,
      so_thu_tu_dot: record.so_thu_tu_dot,
      system_type_ids: systemTypeIds,
      system_type_id: systemTypeId, // Keep for backward compatibility
      description: record.description,
      status: record.status,
      incident_id: incidentId,
    })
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
      await api.patch(`/personnel/tasks/${id}/`, { status: newStatus })
      message.success('Cập nhật trạng thái thành công')
      fetchAssignments()
    } catch (error) {
      message.error('Không thể cập nhật trạng thái')
      fetchAssignments() // Refresh to revert change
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

  const buildListExportRows = (data) => {
    if (isIncidentPage) {
      return data.map((item, index) => [
        index + 1,
        formatExportDateTime(item.execution_date),
        formatExportDateTime(item.end_date),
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
        'Ngày thực hiện',
        'Ngày kết thúc',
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
        ['Ngày thực hiện', formatExportDateTime(assignment.execution_date)],
        ['Ngày kết thúc', formatExportDateTime(assignment.end_date)],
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

  const handleSubmit = async (values) => {
    const editingTaskId = getEditingTaskId(values, editingAssignment)
    const isEditing = editingTaskId != null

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
        user_ids: values.user_ids || [],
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
        
        // Đóng modal và reset form sau khi lưu thành công
        setModalVisible(false)
        setEditingAssignment(null)
        setSelectedWorkType(null)
        setSelectedCategoryInModal(null)
        setSelectedZoneInModal(null)
        setSelectedBuildingInModal(null)
        form.resetFields()
        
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
            user_ids: values.user_ids || [],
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
          
          // Đóng modal và reset form sau khi lưu thành công
          setModalVisible(false)
          setEditingAssignment(null)
          setSelectedWorkType(null)
          setSelectedCategoryInModal(null)
          setSelectedZoneInModal(null)
          setSelectedBuildingInModal(null)
          form.resetFields()
          
          // Refresh dữ liệu
          await fetchAssignments()
          await fetchTasks()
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
      user_ids: values.user_ids || [],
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
      
      // Đóng modal và reset form sau khi lưu thành công
      setModalVisible(false)
      setEditingAssignment(null)
      setSelectedWorkType(null)
      setSelectedCategoryInModal(null)
      setSelectedZoneInModal(null)
      setSelectedBuildingInModal(null)
      form.resetFields()
      
      // Refresh dữ liệu
      fetchAssignments()
      fetchTasks()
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
      const aVal = getTime(a, field)
      const bVal = getTime(b, field)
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

  const tablePageSize = Number(pagination.pageSize) || 50
  const tableCurrent = Number(pagination.current) || 1

  // Định nghĩa các cột dùng lại cho nhiều chế độ
  const sttColumn = {
    title: 'STT',
    key: 'stt',
    width: '5%',
    align: 'center',
    render: (_, __, index) => (tableCurrent - 1) * tablePageSize + index + 1,
  }

  const createdAtColumn = {
    title: 'Ngày phân công',
    dataIndex: 'created_at',
    key: 'created_at',
    render: (date) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
    width: '8%',
    sorter: (a, b) => {
      if (!a.created_at && !b.created_at) return 0
      if (!a.created_at) return 1
      if (!b.created_at) return -1
      return dayjs(b.created_at).valueOf() - dayjs(a.created_at).valueOf()
    },
    sortOrder: sortState.field === 'created_at' ? sortState.order : null,
  }

  const zoneColumn = {
    title: 'Khu vực',
    key: 'zone',
    render: (_, record) => {
      if (record.zone_name) {
        return record.zone_name
      }
      const building = buildings.find((b) => b.id === record.building)
      if (!building) return '-'
      const findZoneName = (nodes) => {
        if (!nodes || !Array.isArray(nodes)) return null
        for (const node of nodes) {
          if (node.building_type === 'zone' && node.children) {
            if (node.children.some((child) => child.id === building.id)) {
              return node.name
            }
          }
          if (node.children) {
            const found = findZoneName(node.children)
            if (found) return found
          }
        }
        return null
      }
      const zoneName = findZoneName(buildingsTree)
      return zoneName || '-'
    },
    width: '10%',
  }

  const buildingColumn = {
    title: 'Công trình',
    dataIndex: 'building_name',
    key: 'building_name',
    width: '12%',
  }

  const workTypeColumn = {
    title: 'Loại thực hiện',
    dataIndex: 'work_type',
    key: 'work_type',
    render: (type) => <Tag color="blue">{getWorkTypeLabel(type)}</Tag>,
    width: '8%',
  }

  const systemColumn = {
    title: 'Hệ thống',
    dataIndex: 'system_type_name',
    key: 'system_type_name',
    render: (name) => name || '-',
    width: '10%',
  }

  const dotColumn = {
    title: 'Đợt',
    dataIndex: 'so_thu_tu_dot',
    key: 'so_thu_tu_dot',
    render: (dot) => (dot ? `Đợt ${dot}` : '-'),
    width: '6%',
  }

  const executionDateColumn = {
    title: 'Ngày thực hiện',
    dataIndex: 'execution_date',
    key: 'execution_date',
    render: (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-'),
    width: '10%',
    sorter: (a, b) => {
      if (!a.execution_date && !b.execution_date) return 0
      if (!a.execution_date) return 1
      if (!b.execution_date) return -1
      return dayjs(b.execution_date).valueOf() - dayjs(a.execution_date).valueOf()
    },
    sortOrder: sortState.field === 'execution_date' ? sortState.order : null,
  }

  const endDateColumn = {
    title: 'Ngày kết thúc',
    dataIndex: 'end_date',
    key: 'end_date',
    render: (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-'),
    width: '10%',
    sorter: (a, b) => {
      if (!a.end_date && !b.end_date) return 0
      if (!a.end_date) return 1
      if (!b.end_date) return -1
      return dayjs(b.end_date).valueOf() - dayjs(a.end_date).valueOf()
    },
  }

  const leaderColumn = {
    title: 'Người phụ trách',
    dataIndex: 'leader_name',
    key: 'leader_name',
    width: '10%',
  }

  const assignmentsColumn = {
    title: 'Nhân viên',
    key: 'assignments',
    render: (_, record) => {
      const assignmentCount = record.assignments?.length || 0
      if (assignmentCount === 0) return '-'
      const userNames = record.assignments
        ?.map((a) => a.user_name)
        .filter(Boolean)
        .join(', ') || '-'
      if (userNames.length > 30) {
        return (
          <Tooltip title={userNames}>
            <span>{userNames.substring(0, 30)}...</span>
          </Tooltip>
        )
      }
      return userNames
    },
    width: '12%',
  }

  const statusColumn = {
    title: 'Trạng thái',
    dataIndex: 'status',
    key: 'status',
    render: (status, record) => {
      return (
        <Select
          value={status}
          onChange={(value) => handleStatusChange(record.id, value)}
          style={{
            width: '100%',
          }}
          size="small"
          className={`status-select status-${status}`}
        >
          {getStatusOptions(record.work_type).map((option) => (
            <Select.Option key={option.value} value={option.value}>
              {option.label}
            </Select.Option>
          ))}
        </Select>
      )
    },
    width: '10%',
  }

  const actionColumn = {
    title: 'Thao tác',
    key: 'action',
    width: '10%',
    render: (_, record) => (
      <Space>
        <Tooltip title="Xem chi tiết">
          <Button type="link" icon={<EyeOutlined />} onClick={() => handleView(record)} />
        </Tooltip>
        <Tooltip title="Sửa">
          <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(record)} />
        </Tooltip>
        <Popconfirm
          title="Xác nhận xóa"
          description="Bạn có chắc chắn muốn xóa phân công này?"
          onConfirm={() => handleDelete(record.id)}
          okText="Xóa"
          okType="danger"
        >
          <Tooltip title="Xóa">
            <Button type="link" danger icon={<DeleteOutlined />} />
          </Tooltip>
        </Popconfirm>
      </Space>
    ),
  }

  // Cột cho trang Công việc định kỳ (Bảo trì)
  const maintenanceColumns = [
    sttColumn,
    executionDateColumn,
    endDateColumn,
    leaderColumn,
    assignmentsColumn,
    zoneColumn,
    buildingColumn,
    systemColumn,
    dotColumn,
    statusColumn,
    actionColumn,
  ]

  // Cột cho trang Công việc đột xuất (Sự cố)
  const incidentColumns = [
    sttColumn,
    executionDateColumn,
    endDateColumn,
    zoneColumn,
    buildingColumn,
    systemColumn,
    leaderColumn,
    assignmentsColumn,
    statusColumn,
    actionColumn,
  ]

  // Cột mặc định cho các trang khác (giữ cấu trúc cũ)
  const defaultColumns = [
    createdAtColumn,
    zoneColumn,
    buildingColumn,
    workTypeColumn,
    systemColumn,
    executionDateColumn,
    endDateColumn,
    leaderColumn,
    assignmentsColumn,
    statusColumn,
    actionColumn,
  ]

  const columns = isMaintenancePage
    ? maintenanceColumns
    : isIncidentPage
      ? incidentColumns
      : defaultColumns

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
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
        `}
      </style>
      {/* Header - ẩn trên trang Bảo trì / Sự cố */}
      {!isMaintenancePage && !isIncidentPage && (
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
        <Row justify="space-between" align="middle" style={{ position: 'relative', zIndex: 1 }}>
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
              <TeamOutlined className="pulse" />
              Quản lý Phân công
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Phân công công việc cho nhân viên
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                className="export-button-hover"
                icon={<PrinterOutlined />}
                onClick={handlePrint}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                }}
              >
                In
              </Button>
              <Button
                className="export-button-hover"
                icon={<FileExcelOutlined />}
                onClick={handleExportExcel}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                }}
              >
                Xuất Excel
              </Button>
              <Button
                className="export-button-hover"
                icon={<FilePdfOutlined />}
                onClick={handleExportPDF}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                }}
              >
                Xuất PDF
              </Button>
            </Space>
          </Col>
        </Row>
      </div>
      )}

      {/* Bộ lọc + Actions - Card chung */}
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div className={`page-action-bar${(isMaintenancePage || isIncidentPage) ? ' page-action-bar-with-year' : ''}`}>
          <div className="page-pill-toolbar page-pill-toolbar-left">
            {(isMaintenancePage || isIncidentPage) && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleCreate}
                className="page-pill-btn page-pill-btn-add btn-ripple"
              >
                Thêm phân công
              </Button>
            )}
            {(isMaintenancePage || isIncidentPage) ? null : (
              <Select
                value={activeOperatingYear}
                onChange={(year) => setActiveOperatingYear(year)}
                style={{ minWidth: 130 }}
                options={(() => {
                  const currentYear = dayjs().year()
                  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                  const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
                  const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
                    (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                  ).sort((a, b) => b - a)
                  return merged.map((y) => ({ label: String(y), value: y }))
                })()}
              />
            )}
            <Button
              icon={<FilterOutlined />}
              onClick={() => setFilterVisible(!filterVisible)}
              className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
            >
              Bộ lọc
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={fetchAssignments}
              className="page-pill-btn page-pill-btn-reload btn-ripple"
            >
              Làm mới
            </Button>
            {!isMaintenancePage && !isIncidentPage && (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={handleCreate}
                className="page-pill-btn page-pill-btn-add btn-ripple"
              >
                Thêm phân công
              </Button>
            )}
          </div>
          {(isMaintenancePage || isIncidentPage) && (
            <div className="page-pill-toolbar page-pill-toolbar-center">
              <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
              <Select
                value={activeOperatingYear}
                onChange={(year) => setActiveOperatingYear(year)}
                style={{ minWidth: 130 }}
                options={(() => {
                  const currentYear = dayjs().year()
                  const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                  const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
                  const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
                    (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                  ).sort((a, b) => b - a)
                  return merged.map((y) => ({ label: String(y), value: y }))
                })()}
              />
            </div>
          )}
          {(isMaintenancePage || isIncidentPage) && (
            <div className="page-pill-toolbar page-pill-toolbar-right">
              <Button
                className="page-pill-btn page-pill-btn-export btn-ripple"
                icon={<PrinterOutlined />}
                onClick={handlePrint}
              >
                In
              </Button>
              <Button
                className="page-pill-btn page-pill-btn-export btn-ripple"
                icon={<FileExcelOutlined />}
                onClick={handleExportExcel}
              >
                Xuất Excel
              </Button>
              <Button
                className="page-pill-btn page-pill-btn-export btn-ripple"
                icon={<FilePdfOutlined />}
                onClick={handleExportPDF}
              >
                Xuất PDF
              </Button>
            </div>
          )}
        </div>

      {/* Advanced Filters - Chỉ hiển thị cho Công việc định kỳ */}
      {isMaintenancePage && filterVisible && (
      <Card
        size="small"
        className="fade-in glass filter-row-horizontal"
        style={{
          marginBottom: 0,
          borderRadius: 12,
          boxShadow: 'none',
          backgroundColor: '#f5f5f5',
        }}
      >
          <Row gutter={[12, 12]} align="middle" wrap={false}>
            {/* Từ ngày - Đến ngày */}
            <Col flex="1 1 0" style={{ minWidth: 140 }}>
              <RangePicker
                placeholder={['Từ ngày', 'Đến ngày']}
                value={filters.date_range && filters.date_range.length === 2 ? [filters.date_range[0], filters.date_range[1]] : null}
                onChange={(dates) => setFilters({ ...filters, date_range: dates && dates.length === 2 ? dates : null })}
                style={{ width: '100%' }}
                size="small"
                format="DD/MM/YYYY"
              />
            </Col>
            {/* Danh mục */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Danh mục"
              allowClear
                value={filters.category}
                onChange={(value) => setFilters({ ...filters, category: value === 'all' ? null : value })}
                style={{ width: '100%' }}
              size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {getCategories().map(category => (
                  <Select.Option key={category.id} value={category.id}>
                    {category.name}
                  </Select.Option>
                ))}
              </Select>
          </Col>
            {/* Khu Vực */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Khu vực"
                allowClear
                value={filters.zone}
                onChange={(value) => setFilters({ ...filters, zone: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {(filters.category ? getZonesByCategory(filters.category) : getZones()).map(zone => (
                  <Select.Option key={zone.id} value={zone.id}>
                    {zone.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Công Trình - có thể nhập để tìm kiếm */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Công trình"
                allowClear
                value={filters.building}
                onChange={(value) => setFilters({ ...filters, building: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                optionFilterProp="label"
                filterOption={(input, option) =>
                  (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                }
              >
                <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                {(filters.zone
                  ? getBuildingsByZone(filters.zone)
                  : filters.category
                  ? getBuildingsByCategory(filters.category)
                  : allBuildings
                ).map(building => (
                  <Select.Option key={building.id} value={building.id} label={building.name}>
                    {building.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Hệ Thống */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              placeholder="Hệ thống"
              allowClear
              value={filters.system_type}
                onChange={(value) => setFilters({ ...filters, system_type: value === 'all' ? null : value })}
              style={{ width: '100%' }}
              size="small"
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
                <Select.Option value="all">Tất cả</Select.Option>
              {effectiveSystemTypes.map(system => (
                <Select.Option key={system.id} value={system.id}>
                  {system.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
            {/* Đợt */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Đợt"
                allowClear
                value={filters.dot}
                onChange={(value) => setFilters({ ...filters, dot: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {availableDots.map(dot => (
                  <Select.Option key={dot} value={dot}>
                    Đợt {dot}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Trạng Thái */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              placeholder="Trạng thái"
              allowClear
              value={filters.status}
                onChange={(value) => setFilters({ ...filters, status: value === 'all' ? null : value })}
              style={{ width: '100%' }}
              size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
            >
                <Select.Option value="all">Tất cả</Select.Option>
              <Select.Option value="in_progress">Đang thực hiện</Select.Option>
              <Select.Option value="completed">Hoàn thành</Select.Option>
            </Select>
          </Col>
            {/* Đặt lại */}
            <Col flex="0 0 auto" className="reset-button-col">
              <Button
                icon={<ReloadOutlined />}
                onClick={() => {
                  setFilters({
                    work_type: 'maintenance',
                    category: null,
                    zone: null,
                    building: null,
                    system_type: null,
                    dot: null,
                    status: null,
                    search: '',
                    date_range: getDefaultMaintenanceDateRange(),
                  })
                }}
                size="small"
              >
                Đặt lại
              </Button>
            </Col>
          </Row>
        </Card>
      )}

      {/* Advanced Filters - Chỉ hiển thị cho Công việc đột xuất */}
      {isIncidentPage && filterVisible && (
        <Card
          size="small"
          className="fade-in glass filter-row-horizontal"
          style={{
            marginBottom: 0,
            borderRadius: 12,
            boxShadow: 'none',
            backgroundColor: '#f5f5f5',
          }}
        >
          <Row gutter={[12, 12]} align="middle" wrap={false}>
            {/* Danh mục */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Danh mục"
                allowClear
                value={filters.category}
                onChange={(value) => setFilters({ ...filters, category: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {getCategories().map(category => (
                  <Select.Option key={category.id} value={category.id}>
                    {category.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Khu Vực */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Khu vực"
                allowClear
                value={filters.zone}
                onChange={(value) => setFilters({ ...filters, zone: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {(filters.category ? getZonesByCategory(filters.category) : getZones()).map(zone => (
                  <Select.Option key={zone.id} value={zone.id}>
                    {zone.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Công Trình */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Công trình"
                allowClear
                value={filters.building}
                onChange={(value) => setFilters({ ...filters, building: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {(filters.zone
                  ? getBuildingsByZone(filters.zone)
                  : filters.category
                  ? getBuildingsByCategory(filters.category)
                  : allBuildings
                ).map(building => (
                  <Select.Option key={building.id} value={building.id}>
                    {building.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Hệ Thống */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Hệ thống"
                allowClear
                value={filters.system_type}
                onChange={(value) => setFilters({ ...filters, system_type: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {effectiveSystemTypes.map(system => (
                  <Select.Option key={system.id} value={system.id}>
                    {system.name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Người Phụ Trách */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Người phụ trách"
                allowClear
                value={filters.leader}
                onChange={(value) => setFilters({ ...filters, leader: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {users.map(user => (
                  <Select.Option key={user.id} value={user.id}>
                    {user.full_name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Nhân Viên */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Nhân viên"
                allowClear
                value={filters.user}
                onChange={(value) => setFilters({ ...filters, user: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                {users.map(user => (
                  <Select.Option key={user.id} value={user.id}>
                    {user.full_name}
                  </Select.Option>
                ))}
              </Select>
            </Col>
            {/* Trạng Thái */}
            <Col flex="1 1 0" style={{ minWidth: 0 }}>
              <Select
                placeholder="Trạng thái"
                allowClear
                value={filters.status}
                onChange={(value) => setFilters({ ...filters, status: value === 'all' ? null : value })}
                style={{ width: '100%' }}
                size="small"
                showSearch
                filterOption={(input, option) =>
                  option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                }
              >
                <Select.Option value="all">Tất cả</Select.Option>
                <Select.Option value="in_progress">Đang thực hiện</Select.Option>
                <Select.Option value="completed">Hoàn thành</Select.Option>
              </Select>
            </Col>
            {/* Đặt lại */}
            <Col flex="0 0 auto" className="reset-button-col">
              <Button
                icon={<ReloadOutlined />}
                onClick={() => {
                  setFilters({
                    work_type: 'incident',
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
                }}
                size="small"
              >
                Đặt lại
              </Button>
          </Col>
        </Row>
      </Card>
      )}
      </Card>

      {/* Table */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Table
          columns={columns}
          dataSource={sortedAssignments}
          rowKey="id"
          loading={loading}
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
          scroll={{
            x: 1000,
          }}
        />
      </Card>

      {/* Modal */}
      <Modal
        title={
          <Space>
            <TeamOutlined style={{ color: '#667eea' }} />
            <span>{editingAssignment ? 'Sửa phân công' : 'Thêm phân công mới'}</span>
          </Space>
        }
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setEditingAssignment(null)
          setSelectedWorkType(null)
          setSelectedCategoryInModal(null)
          setSelectedZoneInModal(null)
          setSelectedBuildingInModal(null)
          form.resetFields()
        }}
        onOk={() =>
          form
            .validateFields()
            .then((values) => handleSubmit(values))
            .catch(() => Promise.reject())
        }
        width={700}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
        >
          <Form.Item name="task_id" hidden>
            <Input />
          </Form.Item>
          {/* Loại thực hiện cố định theo route */}
          <Form.Item
            name="work_type"
            label="Loại thực hiện"
            rules={[{ required: true, message: 'Vui lòng chọn loại thực hiện' }]}
            initialValue={
              isMaintenancePage ? 'maintenance' :
              isIncidentPage ? 'incident' :
              undefined
            }
          >
            <Select
              placeholder="Chọn loại thực hiện"
              disabled={true}
            >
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

          {/* Danh mục - chỉ hiển thị cho maintenance */}
          {isMaintenancePage && (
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
          )}

          {/* Khu vực - chỉ hiển thị cho maintenance (không hiển thị cho incident) */}
          {isMaintenancePage && (
            <Form.Item
              name="zone"
              label="Khu vực"
              rules={[{ required: true, message: 'Vui lòng chọn khu vực' }]}
            >
              <Select
                placeholder={selectedCategoryInModal ? "Chọn khu vực" : "Vui lòng chọn danh mục trước"}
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
          )}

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
                  ? 'Vui lòng chọn khu vực trước'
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

          {/* Hệ thống - Chỉ hiển thị khi loại thực hiện là bảo trì - ĐẶT SAU CÔNG TRÌNH */}
          {(selectedWorkType === 'maintenance' || isMaintenancePage) && (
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
                      placeholder={
                        !buildingId 
                          ? "Vui lòng chọn công trình trước" 
                          : availableSystemTypes.length === 0 
                            ? "Công trình này chưa có hệ thống nào" 
                            : "Chọn hệ thống (có thể chọn nhiều)"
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
          )}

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
                // - Sự cố đã được phân công (có task, kể cả Hoàn thành)
                // - Sự cố đã xử lý xong (resolved/closed/transferred)
                // Khi sửa: vẫn hiển thị sự cố đang được sửa
                const byBuilding = buildingId 
                  ? incidents.filter(incident => incident.building === buildingId || incident.building_id === buildingId)
                  : []
                const filteredIncidents = byBuilding.filter(inc => {
                  // Khi sửa: vẫn hiển thị incident đang được sửa (bất kể status)
                  if (inc.id === currentIncidentId) return true
                  // Chỉ hiển thị incidents có status = 'open' khi tạo mới
                  if (!editingAssignment && inc.status !== 'open') return false
                  // Khi sửa: chỉ hiển thị incidents có status = 'open' (ngoài incident đang sửa)
                  if (editingAssignment && inc.status !== 'open') return false
                  // Loại trừ incidents đã được phân công
                  if (assignedIncidentIds.has(inc.id)) return false
                  // Loại trừ incidents đã hoàn thành
                  if (completedIncidentStatuses.includes(inc.status)) return false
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

          <Form.Item
            name="leader"
            label="Người phụ trách"
            rules={[{ required: true, message: 'Vui lòng chọn người phụ trách' }]}
          >
            <Select
              placeholder="Chọn người phụ trách"
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().includes(input.toLowerCase())
              }
            >
              {users.map(user => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            name="user_ids"
            label="Nhân viên"
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}
          >
            <Select
              mode="multiple"
              placeholder="Chọn nhân viên (có thể chọn nhiều)"
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) => {
                const searchText = input.toLowerCase()
                const optionText = option?.children?.toLowerCase() || ''
                const optionValue = option?.value?.toString().toLowerCase() || ''
                // Tìm kiếm theo tên hoặc ID
                return optionText.includes(searchText) || optionValue.includes(searchText)
              }}
              style={{ width: '100%' }}
            >
              {users.map(user => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name || user.username || `User ${user.id}`}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Row gutter={16}>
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
                  placeholder={isIncidentPage || isMaintenancePage ? 'Chọn ngày và giờ bắt đầu (mặc định 8:00)' : 'Chọn ngày bắt đầu'}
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
                  placeholder={isIncidentPage || isMaintenancePage ? 'Chọn ngày và giờ kết thúc (mặc định 17:00)' : 'Chọn ngày kết thúc'}
                />
              </Form.Item>
            </Col>
          </Row>

          {/* Đợt - Chỉ hiển thị cho trang maintenance - TỰ ĐỘNG TÍNH */}
          {isMaintenancePage && (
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
                    dotValidationError = 'Ngày bắt đầu và ngày kết thúc không khớp với bất kỳ đợt nào trong kế hoạch bảo trì'
                  }
                  
                  // Validate đợt nếu người dùng nhập thủ công
                  if (currentDot && calculatedDot && currentDot !== calculatedDot) {
                    dotValidationError = `Đợt ${currentDot} không khớp với khoảng thời gian đã chọn. Đợt phù hợp là đợt ${calculatedDot}`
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
                      duplicateWarning = 'Công việc bảo trì đã tồn tại với cùng Khu vực -> Công trình -> Hệ thống -> Đợt'
                      console.log('Duplicate check - Found existing tasks:', {
                        buildingId,
                        systemTypeId,
                        dotToCheck,
                        zoneToCheck,
                        existingTasks: existingTasks.map(t => ({
                          id: t.id,
                          building: t.building || t.building_id,
                          system_type: t.system_type || t.system_type_id,
                          so_thu_tu_dot: t.so_thu_tu_dot,
                          zone: getZoneForBuilding(t.building || t.building_id),
                          status: t.status
                        }))
                      })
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
                        {schedule && `Chu kỳ: ${schedule.cycle_months} tháng (${Math.floor(12 / schedule.cycle_months)} đợt/năm)`}
                        {calculatedDot && !dotValidationError && (
                          <div style={{ color: '#52c41a', marginTop: 4 }}>
                            Đợt phù hợp: Đợt {calculatedDot}
                          </div>
                        )}
                        {dotValidationError && (
                          <div style={{ color: '#ff4d4f', marginTop: 4 }}>
                            {dotValidationError}
                          </div>
                        )}
                        {duplicateWarning && (
                          <div style={{ color: '#faad14', marginTop: 4 }}>
                            {duplicateWarning}
                          </div>
                        )}
                      </>
                    }
                    >
                    <InputNumber
                      min={1}
                      style={{ width: '100%' }}
                      placeholder="Số thứ tự đợt (tự động tính)"
                      disabled={!buildingId || !systemTypeId || !executionDate}
                    />
                  </Form.Item>
                )
              }}
            </Form.Item>
          )}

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

          <Form.Item
            name="description"
            label="Mô tả"
            rules={[{ required: true, message: 'Vui lòng nhập mô tả' }]}
          >
            <TextArea rows={3} placeholder="Mô tả công việc..." />
          </Form.Item>
        </Form>
      </Modal>

      {/* View Detail Modal */}
      <Modal
        title={
          <Space>
            <EyeOutlined style={{ color: '#667eea' }} />
            <span>Chi tiết phân công</span>
          </Space>
        }
        open={viewModalVisible}
        onCancel={() => {
          setViewModalVisible(false)
          setViewingAssignment(null)
          setInspectionImageFiles([])
          inspectionImageFilesRef.current = []
          setInspectionImageRemovedSlots([])
        }}
        footer={[
          <Button key="save" type="primary" onClick={handleSavePhuongAn}>
            Lưu
          </Button>,
          <Button key="print" className="export-button-hover" icon={<PrinterOutlined />} onClick={() => handleExportPDFSingle(viewingAssignment)}>
            In
          </Button>,
          <Button key="excel" className="export-button-hover" icon={<FileExcelOutlined />} onClick={() => handleExportExcelSingle(viewingAssignment)}>
            Xuất Excel
          </Button>,
          <Button key="pdf" className="export-button-hover" icon={<FilePdfOutlined />} onClick={() => handleExportPDFSingle(viewingAssignment)}>
            Xuất PDF
          </Button>,
        ]}
        width={800}
      >
        {viewingAssignment && (
          <Form form={viewForm} layout="vertical">
          <Descriptions bordered column={2}>
            <Descriptions.Item label="Ngày phân công" span={2}>
              {viewingAssignment.created_at ? dayjs(viewingAssignment.created_at).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Khu vực" span={1}>
              {(() => {
                if (viewingAssignment.zone_name) return viewingAssignment.zone_name
                const building = buildings.find(b => b.id === viewingAssignment.building)
                if (!building) return '-'
                const findZone = (nodes) => {
                  if (!nodes || !Array.isArray(nodes)) return null
                  for (const node of nodes) {
                    if (node.building_type === 'zone' && node.children) {
                      if (node.children.some(child => child.id === building.id)) return node.name
                    }
                    if (node.children) {
                      const found = findZone(node.children)
                      if (found) return found
                    }
                  }
                  return null
                }
                return findZone(buildingsTree) || '-'
              })()}
            </Descriptions.Item>
            <Descriptions.Item label="Công trình" span={1}>
              {viewingAssignment.building_name || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Loại thực hiện" span={1}>
              <Tag color="blue">{getWorkTypeLabel(viewingAssignment.work_type)}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Hệ thống" span={1}>
              {viewingAssignment.system_type_name || '-'}
            </Descriptions.Item>
            {viewingAssignment.work_type === 'incident' && viewingAssignment.incident_title && (
              <Descriptions.Item label="Tiêu đề" span={2}>
                {viewingAssignment.incident_title}
              </Descriptions.Item>
            )}
            {viewingAssignment.work_type === 'maintenance' && viewingAssignment.so_thu_tu_dot && (
              <Descriptions.Item label="Đợt" span={1}>
                Đợt {viewingAssignment.so_thu_tu_dot}
              </Descriptions.Item>
            )}
            <Descriptions.Item label="Ngày thực hiện" span={1}>
              {viewingAssignment.execution_date ? dayjs(viewingAssignment.execution_date).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Ngày kết thúc" span={1}>
              {viewingAssignment.end_date ? dayjs(viewingAssignment.end_date).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Người phụ trách" span={1}>
              {viewingAssignment.leader_name || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái" span={1}>
              <Tag color={getStatusColor(viewingAssignment.status)}>
                {getStatusLabel(viewingAssignment.status, viewingAssignment.work_type)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Nhân viên" span={2}>
              {viewingAssignment.assignments && viewingAssignment.assignments.length > 0 ? (
                <Space wrap>
                  {viewingAssignment.assignments.map(a => (
                    <Tag key={a.user_id}>{a.user_name}</Tag>
                  ))}
                </Space>
              ) : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Mô tả" span={2}>
              {viewingAssignment.description || '-'}
            </Descriptions.Item>
          </Descriptions>
          <Divider />
          <Form.Item
            name="phuong_an_khac_phuc"
            label={viewingAssignment.work_type === 'maintenance' ? "Đề xuất" : "Phương án khắc phục"}
          >
            <TextArea 
              rows={4} 
              placeholder={viewingAssignment.work_type === 'maintenance' ? "Nhập đề xuất..." : "Nhập phương án khắc phục..."}
            />
          </Form.Item>
          {viewingAssignment.work_type === 'incident' && (
            <Form.Item label="Ảnh biên bản kiểm tra sự cố (tối đa 3)">
              <div>
                <input
                  id="detail-inspection-image-input"
                  ref={inspectionImageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleInspectionImageInputChange}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  {(() => {
                    const base = api.defaults.baseURL?.replace('/api', '') || 'http://localhost:8000'
                    const getUrl = (img) => img ? (img.startsWith('http') ? img : base + img) : null
                    const removed = inspectionImageRemovedSlots || []
                    const serverList = [
                      [viewingAssignment.inspection_image, 0],
                      [viewingAssignment.inspection_image_2, 1],
                      [viewingAssignment.inspection_image_3, 2],
                    ].filter(([img]) => img).filter(([, slotIdx]) => !removed[slotIdx])
                    return (
                      <>
                        {serverList.map(([img, slotIdx]) => (
                          <div key={`s-${slotIdx}`} style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                            <Image
                              src={getUrl(img)}
                              alt={`Ảnh biên bản ${slotIdx + 1}`}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                              preview={{ mask: 'Xem ảnh' }}
                            />
                            <Button type="text" danger size="small" style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }} onClick={(e) => { e.stopPropagation(); setInspectionImageRemovedSlots((prev) => { const arr = [...(prev || [])]; arr[slotIdx] = true; return arr }) }}>×</Button>
                          </div>
                        ))}
                        {inspectionImageFiles.map((f, i) => (
                          <div key={`n-${i}`} style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                            <Image
                              src={f.preview}
                              alt={`Ảnh mới ${i + 1}`}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                              preview={{ mask: 'Xem ảnh' }}
                            />
                            <Button type="text" danger size="small" style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }} onClick={(e) => { e.stopPropagation(); if (f.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview); inspectionImageFilesRef.current = inspectionImageFilesRef.current.filter((_, idx) => idx !== i); setInspectionImageFiles([...inspectionImageFilesRef.current]) }}>×</Button>
                          </div>
                        ))}
                      </>
                    )
                  })()}
                </div>
                {(() => {
                  const removed = inspectionImageRemovedSlots || []
                  const serverCount = [viewingAssignment.inspection_image, viewingAssignment.inspection_image_2, viewingAssignment.inspection_image_3].filter((img, i) => img && !removed[i]).length
                  const total = serverCount + inspectionImageFiles.length
                  return total < 3 ? (
                    <label
                      htmlFor="detail-inspection-image-input"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 104,
                        height: 104,
                        border: '1px dashed #d9d9d9',
                        borderRadius: 8,
                        cursor: 'pointer',
                        background: '#fafafa',
                        marginTop: 8,
                      }}
                    >
                      <PlusOutlined style={{ fontSize: 24, color: '#999', marginBottom: 4 }} />
                      <span style={{ fontSize: 12, color: '#999' }}>Upload</span>
                      <span style={{ fontSize: 11, color: '#bbb' }}>(tối đa {3 - total})</span>
                    </label>
                  ) : null
                })()}
              </div>
            </Form.Item>
          )}
          </Form>
        )}
      </Modal>
    </div>
  )
}

export default Assignments
