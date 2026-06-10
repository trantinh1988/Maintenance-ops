import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Card,
  Tabs,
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
} from 'antd'
import {
  FileExcelOutlined,
  FilePdfOutlined,
  DownloadOutlined,
  SearchOutlined,
  FilterOutlined,
  ReloadOutlined,
  PrinterOutlined,
  BarChartOutlined,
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
  PauseCircleOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML, LOGO_CONFIG, preloadLogo } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'

const { RangePicker } = DatePicker
const WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY = 'work_schedule_employee_overrides_v1'

const Reports = () => {
  const location = useLocation()
  const [loading, setLoading] = useState(false)
  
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
  
  // Get default work_type from URL search params (for construction work)
  const getDefaultWorkType = () => {
    const searchParams = new URLSearchParams(location.search)
    const workTypeParam = searchParams.get('work_type')
    // If work_type=construction in URL, default to construction
    if (workTypeParam === 'construction') {
      return 'construction'
    }
    return null
  }
  
  const [activeTab, setActiveTab] = useState(getActiveTabFromRoute())
  // Mặc định dateRange để trống (null), nhưng dữ liệu vẫn được lọc theo ngày hiện tại
  const [dateRange, setDateRange] = useState(null)
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedZone, setSelectedZone] = useState(null)
  const [selectedBuilding, setSelectedBuilding] = useState(null)
  const [selectedUser, setSelectedUser] = useState(null)
  const [selectedSystem, setSelectedSystem] = useState(null)
  const [selectedWorkType, setSelectedWorkType] = useState(getDefaultWorkType())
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
  const [pauseLoading, setPauseLoading] = useState(false)
  const refreshAfterPauseRef = useRef(false)
  const justPausedRowKeysRef = useRef([])
  const [editEmployeeModalVisible, setEditEmployeeModalVisible] = useState(false)
  const [editingRecord, setEditingRecord] = useState(null)
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(false)
  const [autoRefreshInterval, setAutoRefreshInterval] = useState(30000) // 30 giây mặc định
  const [form] = Form.useForm()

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
    // Update work_type filter if URL param changes
    const defaultWorkType = getDefaultWorkType()
    if (defaultWorkType !== null) {
      setSelectedWorkType(defaultWorkType)
    }
  }, [location.pathname, location.search])

  // Cập nhật thời gian hiện tại mỗi phút để tính toán real-time và tự động refresh dữ liệu
  useEffect(() => {
    const interval = setInterval(() => {
      const now = dayjs()
      setCurrentTime(now)
      // Không tự động cập nhật dateRange, để người dùng tự chọn
      // Nhưng dữ liệu vẫn được lọc theo ngày hiện tại nếu dateRange là null
    }, 60000) // Cập nhật mỗi 1 phút

    return () => clearInterval(interval)
  }, [currentTime])

  // Auto-refresh dữ liệu khi bật tính năng
  useEffect(() => {
    if (!autoRefreshEnabled || activeTab !== 'employee') return
    
    const refreshInterval = setInterval(() => {
      fetchReportData()
    }, autoRefreshInterval)

    return () => clearInterval(refreshInterval)
  }, [autoRefreshEnabled, autoRefreshInterval, activeTab])

  useEffect(() => {
    if (activeTab) {
      fetchReportData()
    }
  }, [activeTab, dateRange, selectedCategory, selectedZone, selectedBuilding, selectedUser, selectedSystem, selectedWorkType, activeOperatingYear, currentTime])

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
      const response = await api.get('/users')
      const allUsers = getResponseData(response) || []
      // Filter to only include employee users (nhân viên từ tab "Nhân viên")
      // Không bao gồm admin và manager
      const employeeUsers = allUsers.filter(user => 
        user.role !== 'admin' && user.role !== 'manager'
      )
      setUsers(employeeUsers)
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
        params.page_size = 500 // Lấy nhiều dòng (API max 500/trang)
        // Không lấy dữ liệu được tạo từ trang "Kế hoạch thực hiện"
        params.exclude_from_execution_plan = 1
        if (selectedUser) {
          params.user_id = selectedUser
        }
        if (selectedBuilding) params.building = selectedBuilding
        if (selectedSystem) params.system_type = selectedSystem
        
        // Fetch personnel tasks từ 2 nguồn: maintenance và incident
        // Chỉ fetch nếu không filter theo construction hoặc repair
        let data = []
        const summary = {}
        if (selectedWorkType !== 'construction' && selectedWorkType !== 'repair') {
          // Nếu có selectedWorkType, chỉ fetch loại đó
          // Nếu không có, fetch cả maintenance và incident
          if (selectedWorkType) {
            params.work_type = selectedWorkType
          }
          // Nếu không có selectedWorkType, fetch tất cả (maintenance và incident)
          // Không set work_type trong params để lấy tất cả
          const refreshParam = refreshAfterPauseRef.current ? { _refresh: Date.now() } : {}
          if (refreshAfterPauseRef.current) refreshAfterPauseRef.current = false
          // Cache-bust: tránh browser cache khi Refresh trang (đảm bảo excluded_dates mới từ server)
          const cacheBust = { _t: Date.now() }
          // Fetch tất cả trang để lấy đủ dữ liệu từ Công việc định kỳ (Bảo trì)
          const allTasks = []
          const pageSize = params.page_size || 500
          let page = 1
          let hasMore = true
          while (hasMore) {
            const response = await api.get(endpoint, { params: { ...params, page, ...refreshParam, ...cacheBust } })
            const respData = response?.data
            // Backend PersonnelTaskViewSet có pagination_class=None → trả về flat array (không phải {results,next,count})
            // Khi respData là array → không có pagination → dừng sau trang đầu tiên để tránh infinite loop
            const isPaginatedResponse = respData != null && !Array.isArray(respData) &&
              (respData.results !== undefined || respData.next !== undefined || respData.count !== undefined)
            const pageResults = respData?.results ?? respData?.data ?? (Array.isArray(respData) ? respData : [])
            const items = Array.isArray(pageResults) ? pageResults : []
            allTasks.push(...items)
            // Chỉ tiếp tục khi backend TRẢ VỀ paginated response VÀ còn trang kế
            const hasNext = isPaginatedResponse && (respData.next != null && respData.next !== '')
            hasMore = hasNext || (isPaginatedResponse && items.length >= pageSize)
            page += 1
            if (page > 100) break // Giới hạn tối đa 100 trang (50.000 bản ghi)
          }
          const result = { data: allTasks }
          
          // Nếu không có selectedWorkType, lọc để chỉ lấy maintenance và incident
          if (!selectedWorkType) {
            data = allTasks.filter(task => 
              (task.work_type === 'maintenance' || task.work_type === 'incident') &&
              !task.from_execution_plan
            )
          } else {
            // Dù đã gửi exclude_from_execution_plan=1 ở backend,
            // vẫn lọc lại trên client để đảm bảo an toàn.
            data = allTasks.filter(task => !task.from_execution_plan)
          }
          
          Object.assign(summary, result?.summary || {})
        }
        
        // Fetch ConstructionWork data (Công việc thi công)
        // Fetch nếu không có selectedWorkType hoặc selectedWorkType === 'construction'
        if (!selectedWorkType || selectedWorkType === 'construction') {
          try {
            const constructionParams = {}
            if (selectedUser) {
              constructionParams.employee = selectedUser
            }
            if (selectedBuilding) {
              constructionParams.building = selectedBuilding
            }
            
            const constructionResponse = await api.get('/construction-works/', { params: constructionParams })
            const constructionData = getResponseData(constructionResponse) || []
            
            // Transform ConstructionWork to match PersonnelTask format
            const transformedConstructionData = constructionData.map(cw => {
              // Map ConstructionWork fields to PersonnelTask format
              // Lấy đầy đủ nhân viên từ ConstructionWork - ưu tiên từ assignments (employee_ids)
              const assignments = []
              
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
              if (assignments.length === 0 && cw.employee_ids && Array.isArray(cw.employee_ids) && cw.employee_ids.length > 0) {
                // Map employee_ids với users list để lấy tên
                cw.employee_ids.forEach(userId => {
                  if (userId) {
                    const user = users.find(u => u.id === userId)
                    if (user) {
                      assignments.push({
                        user_id: user.id,
                        user_name: user.full_name || user.username || `User ${userId}`
                      })
                    }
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
                employee: cw.employee_id || cw.employee, // Giữ lại để filter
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
            const repairParams = { repair_location: 'at_site' }
            const repairsResponse = await api.get('/repairs/', { params: repairParams })
            const repairsList = getResponseData(repairsResponse) || []
            const transformedRepairs = (Array.isArray(repairsList) ? repairsList : []).map(r => {
              const ids = r.assigned_to_ids || []
              const names = r.assigned_to_names || []
              const assignments = ids.map((userId, i) => ({
                user_id: userId,
                user_name: names[i] || (users.find(u => u.id === userId)?.full_name) || null
              }))
              const buildingName = r.building_name || (r.equipment?.building_name) || (r.equipment?.building?.name) || null
              return {
                id: `repair_${r.id}`,
                execution_date: r.actual_return_date || r.receive_date,
                incident_execution_datetime: r.receive_date,   // Ngày thực hiện (Giờ bắt đầu) từ trang Sửa chữa
                incident_end_datetime: r.actual_return_date,  // Ngày kết thúc (Giờ kết thúc) từ trang Sửa chữa
                building_name: buildingName,
                system_type_name: r.system_type_name || (r.equipment?.system_type_name) || (r.equipment?.system_type?.name) || null,
                so_thu_tu_dot: null,
                assignments,
                status: r.status,
                work_type: 'repair',
                building: null,
                building_id: r.equipment?.building || null,
                system_type_id: r.equipment?.system_type || null,
                source: 'repair',
                leader_name: null,
                leader_id: null,
              }
            })
            data = [...data, ...transformedRepairs]
          } catch (error) {
            console.error('Error fetching repairs (at_site):', error)
          }
        }
        
        // Giữ giờ bắt đầu/kết thúc cho Sự cố, Bảo trì, Sửa chữa (để hiển thị dd/mm/yyyy | HH:mm-HH:mm)
        data = data.map(task => {
          if ((task.work_type === 'incident' || task.work_type === 'maintenance') && (task.execution_date || task.end_date)) {
            return { ...task, incident_execution_datetime: task.execution_date, incident_end_datetime: task.end_date }
          }
          // Sửa chữa: incident_* đã set khi transform repairs (receive_date, actual_return_date)
          return task
        })
        // Phát sinh nhiều dòng theo ngày: từ ngày bắt đầu đến ngày kết thúc, mỗi ngày 1 task (theo calendar day)
        // Ngày đầu: giữ giờ bắt đầu -> 17:00; ngày cuối: 8:00 -> giờ kết thúc; ngày giữa: 8:00-17:00
        // Quy ước: Chủ nhật là ngày nghỉ -> KHÔNG hiển thị task BẢO TRÌ (maintenance) vào Chủ nhật
        // Ngày tạm ngưng (excluded_dates): vẫn đưa vào Lịch công tác nhưng đánh dấu status = 'paused' (Đang tạm ngừng)
        const expandedData = []
        data.forEach(task => {
          // Đảm bảo excluded_dates được lấy đúng cách từ task
          // Xử lý cả trường hợp excluded_dates là string hoặc array
          let rawExcluded = []
          if (task.excluded_dates != null) {
            if (Array.isArray(task.excluded_dates)) {
              rawExcluded = task.excluded_dates
            } else if (typeof task.excluded_dates === 'string' && task.excluded_dates.trim() !== '') {
              // Nếu là string, chuyển thành array
              rawExcluded = [task.excluded_dates]
            }
          }
          
          // Normalize excluded_dates to YYYY-MM-DD format for consistent comparison
          const excludedSet = new Set(
            rawExcluded
              .map((d) => {
                if (d == null) return null
                // Normalize date to YYYY-MM-DD format for consistent comparison
                let dateStr = null
                if (typeof d === 'string') {
                  // Handle various date formats: YYYY-MM-DD, YYYY-MM-DDTHH:mm:ss, etc.
                  dateStr = d.length >= 10 ? d.slice(0, 10) : d
                  const parsed = dayjs(dateStr)
                  if (parsed.isValid()) {
                    return parsed.format('YYYY-MM-DD')
                  }
                  // If invalid, try to use as-is if it's already YYYY-MM-DD format
                  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                    return dateStr
                  }
                  return null
                }
                if (typeof d === 'object' && d.date) {
                  const parsed = dayjs(d.date)
                  return parsed.isValid() ? parsed.format('YYYY-MM-DD') : null
                }
                const parsed = dayjs(d)
                return parsed.isValid() ? parsed.format('YYYY-MM-DD') : null
              })
              .filter(Boolean)
          )
          const startDt = task.execution_date ? dayjs(task.execution_date) : null
          const endDt = task.end_date ? dayjs(task.end_date) : null
          if (!startDt || !startDt.isValid()) {
            expandedData.push(task)
            return
          }
          // Clone để tránh mutate object
          const startDay = startDt.startOf('day').clone()
          const endDay = endDt && endDt.isValid() ? endDt.startOf('day').clone() : startDay.clone()
          const calendarDays = endDay.diff(startDay, 'day') + 1
          if (calendarDays <= 1) {
            if (task.work_type === 'maintenance' && startDay.day() === 0) return
            const dayStr = startDay.format('YYYY-MM-DD')
            // Check if this date is in excluded_dates
            if (excludedSet.has(dayStr)) {
              expandedData.push({ ...task, status: 'paused' })
              return
            }
            expandedData.push(task)
            return
          }
          for (let i = 0; i < calendarDays; i++) {
            // Clone startDay và add days để tránh mutate object
            const dayDate = startDay.clone().add(i, 'day')
            const dayStr = dayDate.format('YYYY-MM-DD')
            // Check if this date is in excluded_dates - ensure consistent date format comparison
            const isPaused = excludedSet.has(dayStr)
            
            if (task.work_type === 'maintenance' && dayDate.day() === 0 && !isPaused) continue
            if (task.work_type === 'maintenance' && dayDate.day() === 0 && isPaused) {
              expandedData.push({
                ...task,
                id: `${task.id}_day_${dayStr}`,
                original_task_id: task.id,
                execution_date: dayStr,
                incident_execution_datetime: dayDate.toISOString(),
                incident_end_datetime: dayDate.toISOString(),
                status: 'paused',
              })
              continue
            }
            const isFirst = i === 0
            const isLast = i === calendarDays - 1
            let rowStart = task.incident_execution_datetime || task.execution_date
            let rowEnd = task.incident_end_datetime || task.end_date
            if (isFirst && isLast) {
              rowStart = task.incident_execution_datetime || task.execution_date
              rowEnd = task.incident_end_datetime || task.end_date
            } else if (isFirst) {
              rowStart = task.incident_execution_datetime || task.execution_date
              rowEnd = dayDate.hour(17).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
            } else if (isLast) {
              rowStart = dayDate.hour(8).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
              rowEnd = task.incident_end_datetime || task.end_date
            } else {
              rowStart = dayDate.hour(8).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
              rowEnd = dayDate.hour(17).minute(0).second(0).format('YYYY-MM-DDTHH:mm:ss')
            }
            if (isPaused) {
              // Đảm bảo status 'paused' được set đúng cách
              const pausedTask = {
                ...task,
                id: `${task.id}_day_${dayStr}`,
                original_task_id: task.id,
                execution_date: dayStr,
                incident_execution_datetime: rowStart,
                incident_end_datetime: rowEnd,
                status: 'paused', // Explicitly set status to 'paused'
              }
              expandedData.push(pausedTask)
            } else {
              expandedData.push({
                ...task,
                id: `${task.id}_day_${dayStr}`,
                original_task_id: task.id,
                execution_date: dayStr,
                incident_execution_datetime: rowStart,
                incident_end_datetime: rowEnd,
                // Giữ nguyên status từ task gốc nếu có
                status: task.status || 'pending',
              })
            }
          }
        })
        data = expandedData
        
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
            // For PersonnelTask, use building (ID)
            if (task.building) {
              return filteredBuildingIds.includes(task.building)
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
          let workType = task.work_type || (task.source === 'construction_work' ? 'construction' : (task.source === 'repair' ? 'repair' : null))
          if (!workType && task.source === 'construction_work') workType = 'construction'
          if (task.source === 'repair') workType = 'repair'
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
            assignments = assignments.filter(a => {
              const userId = a.user_id || a.user
              return userId === selectedUser || userId === selectedUser.toString()
            })
            if (assignments.length === 0) {
              if (task.source === 'construction_work') {
                const employeeId = task.employee_id || task.employee
                if (employeeId !== selectedUser && employeeId !== selectedUser.toString()) {
                  return
                }
                assignments = [{
                  user_id: employeeId,
                  user_name: task.employee_name || null
                }]
              } else {
                return
              }
            }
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
            ((workType === 'incident' || workType === 'maintenance' || workType === 'construction') ? task.execution_date : null)
          const taskEnd =
            task.incident_end_datetime ||
            ((workType === 'incident' || workType === 'maintenance' || workType === 'construction') ? task.end_date : null)
          
          // Xác định nguồn + ID thực tế để edit/delete đúng 1 task
          const source = task.source === 'construction_work'
            ? 'construction_work'
            : task.source === 'repair'
              ? 'repair'
              : 'personnel_task'

          const sourceIdValue = task.original_task_id ?? task.id
          const constructionId = source === 'construction_work' ? parseIdFromPrefixed(sourceIdValue, 'construction_') : null
          const repairId = source === 'repair' ? parseIdFromPrefixed(sourceIdValue, 'repair_') : null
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
            : `pt:${personnelTaskId}`

          if (baseKey.includes('null')) return

          // Row key includes date so expanded multi-day rows remain unique
          const rowKey = `${baseKey}:${datePart}`
          if (seenRowKeys.has(rowKey)) return
          seenRowKeys.add(rowKey)

            const userNames = assignments.length > 0
              ? assignments.map(a => ({ user_id: a.user_id, user_name: a.user_name }))
              : []
            
          // Đảm bảo status 'paused' được giữ lại từ expandedData
          // Ưu tiên status từ task (có thể là 'paused' nếu ngày đó trong excluded_dates)
          const rowStatus = task.status || 'pending'
          
          const row = {
            id: rowKey, // rowKey for Table + selection
            source,
            source_id: source === 'construction_work' ? constructionId : (source === 'repair' ? repairId : null),
            task_id: source === 'personnel_task' ? personnelTaskId : null,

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

              status: rowStatus, // Đảm bảo status được giữ lại đúng cách (bao gồm 'paused')
              work_type: workType || 'maintenance',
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
          pending: 1,
          received: 1,
          active: 2,
          in_progress: 2,
          returned: 3,
          completed: 4,
          done: 4,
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
            source: r.source, // 'personnel_task' | 'construction_work' | 'repair'
            source_id: r.source_id || null, // for construction/repair
            task_id: r.task_id || null, // for personnel_task
            execution_date: r.execution_date,
            building_name: r.building_name,
            work_type: r.work_type,
            status: r.status,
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
              task_refs: [taskRef],
            })
          } else {
            const existing = groupedMap.get(groupKey)
            existing.task_refs.push(taskRef)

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
              const uname = u?.user_name || null
              if (uid == null) return
              if (!userSet.has(uid)) userSet.set(uid, uname)
            })
          })
          const user_names = Array.from(userSet.entries()).map(([uid, uname]) => ({ user_id: uid, user_name: uname }))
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
          const inLastDays = (d, days) => {
            const start = today.subtract(days - 1, 'day').startOf('day')
            const end = today.endOf('day')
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
            if (inLastDays(d, 3)) c3 += 1
            if (inLastDays(d, 7)) c7 += 1
            if (inLastDays(d, 30)) c30 += 1
          })
          setQuickDateStats({ today: cToday, last3: c3, last7: c7, last30: c30 })
        })()
        
        // Client-side filter by dateRange (Từ ngày - Đến ngày)
        // Lọc theo đúng ngày hiển thị ở cột Ngày: dùng incident_execution_datetime || execution_date
        if (dateRange && dateRange.length === 2) {
          const startDate = dateRange[0].format('YYYY-MM-DD')
          const endDate = dateRange[1].format('YYYY-MM-DD')
          data = data.filter(item => {
            const dateSource = item.incident_execution_datetime || item.execution_date
            if (!dateSource) return false
            const d = dayjs(dateSource)
            if (!d.isValid()) return false
            const itemDate = d.format('YYYY-MM-DD')
            return itemDate >= startDate && itemDate <= endDate
          })
        }
        // Luôn sắp xếp: ngày gần nhất (mới nhất) đầu danh sách
        data = [...data].sort(sortByDateNewestFirst)
        // Sau khi nhấn Tạm ngưng: đảm bảo các dòng vừa tạm ngừng có trạng thái 'paused' (Đang tạm ngừng)
        if (justPausedRowKeysRef.current.length > 0) {
          const keys = justPausedRowKeysRef.current
          data = Array.isArray(data) ? data.map((row) => (row && keys.includes(row.id) ? { ...row, status: 'paused' } : row)) : data
          justPausedRowKeysRef.current = []
        }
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
          api.get('/incidents', { params: incidentParams }).catch(() => ({ data: [] }))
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
  const exportToCSV = (data, filename) => {
    if (!data || data.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    const reportTitle = getReportTitle()
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'

    const headers = getReportColumns().map(col => col.title)
    const rows = data.map((item, rowIndex) => {
      return getReportColumns().map(col => {
        if (col.key === 'stt') return rowIndex + 1
        const value = item[col.dataIndex] || item[col.key]
        if (col.render) {
          // For rendered values, get the text content
          if (col.dataIndex === 'status' || col.key === 'status') {
            const statusLabels = {
              done: 'Hoàn thành',
              in_progress: 'Đang thực hiện',
              pending: 'Chờ xử lý',
            }
            return statusLabels[value] || value
          }
          if (col.dataIndex === 'start_date' || col.key === 'start_date' || col.dataIndex === 'execution_date' || col.key === 'execution_date') {
            const showTime = item.work_type === 'incident' || item.work_type === 'repair' || item.work_type === 'maintenance' || item.work_type === 'construction'
            const startDt = item.incident_execution_datetime || (item.work_type === 'incident' || item.work_type === 'maintenance' || item.work_type === 'construction' ? item.execution_date : null)
            const endDt = item.incident_end_datetime || (item.work_type === 'incident' || item.work_type === 'maintenance' || item.work_type === 'construction' ? item.end_date : null)
            const hasTime = showTime && (startDt || endDt) && (String(startDt || '').includes('T') || String(endDt || '').includes('T'))
            if (hasTime) {
              const d = dayjs(startDt || value)
              const startTime = d.isValid() ? d.format('HH:mm') : ''
              const endTime = endDt && dayjs(endDt).isValid() ? dayjs(endDt).format('HH:mm') : ''
              const datePart = d.format('DD/MM/YYYY')
              const timePart = [startTime, endTime].filter(Boolean).join('-')
              return timePart ? `${datePart} | ${timePart}` : d.format('DD/MM/YYYY')
            }
            return dayjs(value).format('DD/MM/YYYY')
          }
          // Xử lý đặc biệt cho user_names (Nhân viên)
          if (col.dataIndex === 'user_names' || col.key === 'user_names') {
            const userNamesArray = item.user_names || []
            if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
              // Lấy tên từ array of objects
              const names = userNamesArray
                .map(u => {
                  if (typeof u === 'object' && u !== null && u.user_name) {
                    return u.user_name
                  } else if (typeof u === 'string') {
                    return u
                  }
                  return null
                })
                .filter(n => n)
              return names.length > 0 ? names.join(', ') : '-'
            }
            // Fallback về user_name string nếu có
            if (item.user_name && typeof item.user_name === 'string') {
              return item.user_name
            }
            return '-'
          }
        }
        return value || '-'
      })
    })

    const csvContent = [
      `"${companyName}"`,
      `"Hotline: ${hotline}"`,
      `"${reportTitle}"`,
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
  }

  const handleExportExcel = async () => {
    try {
      setExportLoading(true)
      const reportTitle = getReportTitle()
      const dataToExport = activeTab === 'employee' ? (Array.isArray(reportData) ? reportData.filter((r) => r && r.status !== 'paused') : []) : reportData
      exportToCSV(dataToExport, `BaoCao_${activeTab}`)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPDF = async () => {
    try {
      const printWindow = window.open('', '_blank')
      const reportTitle = getReportTitle()
      const stats = getStatistics()
      const dataForPrint = activeTab === 'employee' ? (Array.isArray(reportData) ? reportData.filter((r) => r && r.status !== 'paused') : []) : reportData
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title: reportTitle,
        subtitle: 'Hệ thống quản lý bảo trì & dự án kỹ thuật',
        exportDate: dayjs().format('DD/MM/YYYY HH:mm')
      })
      
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>${reportTitle}</title>
          <style>
            @page { margin: 20mm; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            .filters { margin-bottom: 20px; padding: 15px; background: #f5f5f5; border-radius: 8px; }
            .filters h3 { margin-top: 0; color: #333; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
            th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
            th { background-color: #667eea; color: white; white-space: nowrap; }
            td { white-space: nowrap; }
            td.td-employee { white-space: normal !important; word-wrap: break-word; overflow-wrap: break-word; max-width: 220px; min-width: 120px; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
          </style>
        </head>
        <body>
          ${headerHtml}
          
          <table>
            <thead>
              <tr>
                ${getReportColumns().map(col => `<th>${col.title}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${dataForPrint.map((item, rowIndex) => `
                <tr>
                  ${getReportColumns().map(col => {
                    let value = col.key === 'stt' ? rowIndex + 1 : (item[col.dataIndex] || item[col.key] || '-')
                    if (col.key !== 'stt' && (col.dataIndex === 'start_date' || col.key === 'start_date' || col.dataIndex === 'execution_date' || col.key === 'execution_date')) {
                      const showTime = item.work_type === 'incident' || item.work_type === 'repair' || item.work_type === 'maintenance' || item.work_type === 'construction'
                      const startDt = item.incident_execution_datetime || (item.work_type === 'incident' || item.work_type === 'maintenance' || item.work_type === 'construction' ? item.execution_date : null)
                      const endDt = item.incident_end_datetime || (item.work_type === 'incident' || item.work_type === 'maintenance' || item.work_type === 'construction' ? item.end_date : null)
                      const hasTime = showTime && (startDt || endDt) && (String(startDt || '').includes('T') || String(endDt || '').includes('T'))
                      if (hasTime) {
                        const d = dayjs(startDt || value)
                        const startTime = d.isValid() ? d.format('HH:mm') : ''
                        const endTime = endDt && dayjs(endDt).isValid() ? dayjs(endDt).format('HH:mm') : ''
                        value = [d.format('DD/MM/YYYY'), [startTime, endTime].filter(Boolean).join('-')].filter(Boolean).join(' | ')
                      } else {
                        value = dayjs(value).format('DD/MM/YYYY')
                      }
                    } else if (col.dataIndex === 'status' || col.key === 'status') {
                      const statusLabels = {
                        completed: 'Hoàn thành',
                        done: 'Hoàn thành',
                        in_progress: 'Đang thực hiện',
                        active: 'Đang hoạt động',
                        pending: 'Chờ xử lý',
                        cancelled: 'Đã hủy',
                        received: 'Đã tiếp nhận',
                        returned: 'Đã trả',
                      }
                      value = statusLabels[value] || value
                    } else if (col.dataIndex === 'work_type' || col.key === 'work_type') {
                      const workTypeLabels = {
                        maintenance: 'Bảo trì',
                        incident: 'Sự cố',
                        construction: 'Thi công',
                        repair: 'Sửa chữa',
                      }
                      value = workTypeLabels[value] || value
                    } else if (col.dataIndex === 'user_names' || col.key === 'user_names') {
                      // Xử lý đặc biệt cho user_names (Nhân viên)
                      const userNamesArray = item.user_names || []
                      if (Array.isArray(userNamesArray) && userNamesArray.length > 0) {
                        // Lấy tên từ array of objects
                        const names = userNamesArray
                          .map(u => {
                            if (typeof u === 'object' && u !== null && u.user_name) {
                              return u.user_name
                            } else if (typeof u === 'string') {
                              return u
                            }
                            return null
                          })
                          .filter(n => n)
                        value = names.length > 0 ? names.join(', ') : '-'
                      } else if (item.user_name && typeof item.user_name === 'string') {
                        // Fallback về user_name string nếu có
                        value = item.user_name
                      } else {
                        value = '-'
                      }
                    }
                    const cellClass = (col.dataIndex === 'user_names' || col.key === 'user_names') ? 'td-employee' : ''
                    return `<td${cellClass ? ` class="${cellClass}"` : ''}>${String(value)}</td>`
                  }).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
          
          <div class="footer">
            <p>Trang 1 | Tổng số bản ghi: ${dataForPrint.length}</p>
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

  // ========== STATISTICS ==========
  const getStatistics = () => {
    if (activeTab === 'employee') {
      // Tính tổng theo dữ liệu đã được lọc (reportData), loại trừ dòng "Đang tạm ngừng"
      const filteredData = Array.isArray(reportData) ? reportData.filter((r) => r && r.status !== 'paused') : []
      
      const totalSchedules = filteredData.length // Tổng số lịch công tác
      
      // Tổng số nhân viên unique (từ user_ids hoặc user_name)
      const uniqueUsers = new Set()
      filteredData.forEach(item => {
        if (item.user_ids && item.user_ids.length > 0) {
          item.user_ids.forEach(userId => uniqueUsers.add(userId))
        } else if (item.user_name) {
          // Fallback: extract user IDs from user_name if user_ids not available
          // In this case, we'll count unique user_name strings
          uniqueUsers.add(item.user_name)
        }
      })
      const totalEmployees = uniqueUsers.size
      
      // Tổng số công trình unique
      const uniqueBuildings = new Set(filteredData.map(item => item.building_id || item.building_name).filter(Boolean))
      const totalBuildings = uniqueBuildings.size
      
      // Tổng số hệ thống unique
      const uniqueSystems = new Set(filteredData.map(item => item.system_type_id || item.system_type_name).filter(Boolean))
      const totalSystems = uniqueSystems.size
      
      return { 
        totalSchedules, 
        totalEmployees, 
        totalBuildings, 
        totalSystems 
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
      return [
        {
          title: 'STT',
          key: 'stt',
          width: 60,
          align: 'center',
          render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
        },
        {
          title: 'Ngày',
          dataIndex: 'execution_date',
          key: 'execution_date',
          width: 180,
          render: (date, record) => {
            if (!date) return '-'
            // Sự cố / Bảo trì / Sửa chữa / Thi công: hiển thị thêm Giờ bắt đầu, Giờ kết thúc (Ngày thực hiện / Ngày kết thúc)
            const showTime = record.work_type === 'incident' || record.work_type === 'repair' || record.work_type === 'maintenance' || record.work_type === 'construction'
            const startDt = record.incident_execution_datetime || (record.work_type === 'incident' || record.work_type === 'maintenance' || record.work_type === 'construction' ? record.execution_date : null)
            const endDt = record.incident_end_datetime || (record.work_type === 'incident' || record.work_type === 'maintenance' || record.work_type === 'construction' ? record.end_date : null)
            const hasTime = showTime && (startDt || endDt) && (String(startDt || '').includes('T') || String(endDt || '').includes('T'))
            if (hasTime) {
              const d = dayjs(startDt || date)
              const startTime = d.isValid() ? d.format('HH:mm') : ''
              const endTime = endDt && dayjs(endDt).isValid() ? dayjs(endDt).format('HH:mm') : ''
              const datePart = d.format('DD/MM/YYYY')
              const timePart = [startTime, endTime].filter(Boolean).join('-')
              return timePart ? `${datePart} | ${timePart}` : d.format('DD/MM/YYYY')
            }
            return dayjs(date).format('DD/MM/YYYY')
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
          width: 300,
          render: (userNames, record) => {
            // Luôn lấy từ record.user_names để đảm bảo có đúng structure
            const userNamesArray = record.user_names || userNames || []
            // Key theo nội dung nhân viên để cột luôn cập nhật khi lưu từ modal
            const cellKey = `${record.id}-${(userNamesArray || []).map(u => (u && (u.user_id ?? u.user_name)) || '').join(',')}-${record.user_name || ''}`

            // Đảm bảo là array và có dữ liệu
            if (!Array.isArray(userNamesArray) || userNamesArray.length === 0) {
              // Fallback: thử lấy từ user_name string
              if (record.user_name && typeof record.user_name === 'string') {
                const names = record.user_name.split(', ').map(name => name.trim()).filter(n => n)
                if (names.length > 0) {
                  return (
                    <span key={cellKey}>
                      <Space size={[4, 4]} wrap>
                        {names.map((name, index) => (
                          <Tag key={`${record.id}-${index}`} color="green" icon={<UserOutlined />}>
                            {name}
                          </Tag>
                        ))}
                      </Space>
                    </span>
                  )
                }
              }

              return (
                <span key={cellKey}>
                  <Space wrap>
                    <UserOutlined style={{ color: '#999' }} />
                    <span style={{ color: '#999' }}>Chưa phân công</span>
                  </Space>
                </span>
              )
            }

            // Map và filter để đảm bảo có user_name
            const employees = userNamesArray
              .map(u => {
                if (typeof u === 'object' && u !== null && u.user_name) {
                  return { user_id: u.user_id || u.user, user_name: u.user_name }
                } else if (typeof u === 'string' && u.trim()) {
                  return { user_name: u.trim() }
                }
                return null
              })
              .filter(u => u && u.user_name)

            if (employees.length > 0) {
              return (
                <span key={cellKey}>
                  <Space direction="vertical" size="small" style={{ width: '100%' }}>
                    <div>
                      <Space size={[4, 4]} wrap>
                        {employees.map((emp, index) => (
                          <Tag key={`${record.id}-${index}`} color="green" icon={<UserOutlined />}>
                            {emp.user_name}
                          </Tag>
                        ))}
                      </Space>
                    </div>
                    <Button
                      type="link"
                      size="small"
                      icon={<EditOutlined />}
                      onClick={() => handleEditEmployees(record)}
                      style={{ padding: 0, height: 'auto' }}
                    >
                      Chỉnh sửa
                    </Button>
                  </Space>
                </span>
              )
            }

            return (
              <span key={cellKey}>
                <Space direction="vertical" size="small" style={{ width: '100%' }}>
                  <div>
                    <Space wrap>
                      <UserOutlined style={{ color: '#999' }} />
                      <span style={{ color: '#999' }}>Chưa phân công</span>
                    </Space>
                  </div>
                  <Button
                    type="link"
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => handleEditEmployees(record)}
                    style={{ padding: 0, height: 'auto' }}
                  >
                    Thêm nhân viên
                  </Button>
                </Space>
              </span>
            )
          },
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
          dataIndex: 'system_type_names',
          key: 'system_type_names',
          width: 220,
          render: (_, record) => {
            const systems = Array.isArray(record.system_type_names) && record.system_type_names.length
              ? record.system_type_names
              : (record.system_type_name ? [record.system_type_name] : [])
            if (!systems.length) {
              return '-'
            }

            return (
              <Space size={[4, 4]} wrap>
                {systems.map((name) => {
                  return (
                    <Tag
                      key={`${record.id}-${name}`}
                      color="geekblue"
                      icon={<ToolOutlined />}
                    >
                    {name}
                  </Tag>
                  )
                })}
              </Space>
            )
          },
        },
        {
          title: 'Đợt',
          dataIndex: 'so_thu_tu_dot',
          key: 'so_thu_tu_dot',
          width: 100,
          render: (_dot, record) => {
            const dots = Array.isArray(record.so_thu_tu_dot_list) && record.so_thu_tu_dot_list.length > 0
              ? record.so_thu_tu_dot_list
              : (record.so_thu_tu_dot != null ? [record.so_thu_tu_dot] : [])
            if (!dots.length) return '-'
            if (dots.length === 1) return `Đợt ${dots[0]}`
            return `Đợt ${dots.join(', ')}`
          },
        },
        {
          title: 'Trạng thái',
          dataIndex: 'status',
          key: 'status',
          width: 140,
          render: (status, record) => {
            const statusLabels = {
              completed: 'Hoàn thành',
              in_progress: 'Đang thực hiện',
              active: 'Đang hoạt động',
              pending: 'Chờ xử lý',
              cancelled: 'Đã hủy',
              received: 'Đã tiếp nhận',
              returned: 'Đã trả',
              paused: 'Đang tạm ngừng',
            }
            const statusColors = {
              completed: 'success',
              in_progress: 'processing',
              active: 'processing',
              pending: 'warning',
              cancelled: 'default',
              received: 'cyan',
              returned: 'green',
              paused: 'orange',
            }
            const statusIcons = {
              completed: <CheckCircleOutlined />,
              in_progress: <ClockCircleOutlined />,
              active: <ClockCircleOutlined />,
              pending: <WarningOutlined />,
              cancelled: <WarningOutlined />,
              received: <ClockCircleOutlined />,
              returned: <CheckCircleOutlined />,
              paused: <PauseCircleOutlined />,
            }
            return (
              <Tag color={statusColors[status]} icon={statusIcons[status]}>
                {statusLabels[status] || status}
              </Tag>
            )
          },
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
              repair: 'Sửa chữa',
            }
            const colors = {
              maintenance: 'blue',
              incident: 'red',
              construction: 'orange',
              repair: 'purple',
            }
            const icons = {
              maintenance: <ToolOutlined />,
              incident: <WarningOutlined />,
              construction: <HomeOutlined />,
              repair: <ToolOutlined />,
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
            in_progress: 'Đang thực hiện',
            pending: 'Chờ xử lý',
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
    setDateRange([dayjs().subtract(30, 'days'), dayjs()])
    setSelectedBuilding(null)
    setSelectedUser(null)
    setSelectedSystem(null)
    setSelectedWorkType(null)
    setSelectedRowKeys([])
  }

  const applyQuickDateRange = (days) => {
    const end = dayjs().startOf('day')
    const start = end.subtract(days - 1, 'day')
    setDateRange([start, end])
    setPagination((p) => ({ ...p, current: 1 }))
  }

  // Xử lý chỉnh sửa nhân viên cho một lịch trình
  const handleEditEmployees = (record) => {
    if (!record) return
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

  // Lưu thay đổi nhân viên
  const handleSaveEmployees = async (values) => {
    if (!editingRecord) return

    try {
      const userIds = values.user_ids || []

      // Frontend-only: lưu override theo row id (groupKey) để KHÔNG ảnh hưởng trang khác
      const idToStore = editingRecord.id
      if (!idToStore) {
        message.error('Không thể lưu: thiếu ID dòng')
        return
      }

      const userNameMap = new Map((users || []).map(u => [u.id, u.full_name || u.username || `User ${u.id}`]))
      const overridePayload = {
        user_ids: userIds,
        user_names: userIds.map((id) => ({ user_id: id, user_name: userNameMap.get(id) || `User ${id}` })),
        updated_at: new Date().toISOString(),
      }

      setEmployeeOverrides((prev) => {
        const next = { ...(prev || {}) }
        next[idToStore] = overridePayload
        try {
          localStorage.setItem(WORK_SCHEDULE_EMPLOYEE_OVERRIDES_KEY, JSON.stringify(next))
        } catch (_) {}
        return next
      })

      // Cập nhật ngay cột Nhân viên của dòng trong bảng (trước khi đóng modal)
      setReportData((prev) => {
        const arr = Array.isArray(prev) ? prev : []
        return arr.map((it) => {
          if (!it || it.id !== idToStore) return it
          return {
            ...it,
            user_ids: overridePayload.user_ids,
            user_names: [...(overridePayload.user_names || [])],
            user_name: overridePayload.user_names.map(u => u.user_name).join(', '),
          }
        })
      })

      message.success('Đã lưu chỉnh sửa (chỉ áp dụng tại trang Lịch công tác)')

      setEditEmployeeModalVisible(false)
      setEditingRecord(null)
      form.resetFields()
    } catch (error) {
      console.error('Error updating employees:', error)
      const errorMsg = error.response?.data?.detail || error.response?.data?.error || 'Lỗi khi cập nhật nhân viên'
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
            const uname = u?.user_name || null
            if (uid == null) return
            if (!userSet.has(uid)) userSet.set(uid, uname)
          })
        })
        const user_names = Array.from(userSet.entries()).map(([uid, uname]) => ({ user_id: uid, user_name: uname }))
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

  // Xử lý xóa nhiều dòng đã chọn
  const handleDeleteSelected = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng chọn ít nhất một dòng để xóa')
      return
    }

    try {
      // Với dữ liệu đã group, selectedRowKeys là groupKey; xóa sẽ xóa toàn bộ task_refs trong nhóm.
      // Với dữ liệu chưa group (nếu có), selectedRowKeys có thể là "pt:<id>:<date>" | "cw:<id>:<date>" | "rp:<id>:<date>"
      const uniqueDeletes = new Map() // key -> { kind, id }

      const addDelete = (kind, id) => {
        if (!kind || id == null) return
        uniqueDeletes.set(`${kind}:${id}`, { kind, id })
      }

      selectedRowKeys.forEach((rowKey) => {
        if (!rowKey || typeof rowKey !== 'string') return

        // Case 1: per-task key
        if (rowKey.startsWith('pt:') || rowKey.startsWith('cw:') || rowKey.startsWith('rp:')) {
          const parts = rowKey.split(':')
          if (parts.length < 3) return
          const kind = parts[0]
          const idStr = parts[1]
          if (!/^\d+$/.test(idStr)) return
          addDelete(kind, parseInt(idStr, 10))
          return
        }

        // Case 2: groupKey -> lookup record in reportData and delete its task_refs
        const rec = (Array.isArray(reportData) ? reportData : []).find((r) => r && r.id === rowKey)
        if (!rec || !Array.isArray(rec.task_refs)) return
        rec.task_refs.forEach((tr) => {
          if (tr.source === 'construction_work') addDelete('cw', tr.source_id)
          else if (tr.source === 'repair') addDelete('rp', tr.source_id)
          else addDelete('pt', tr.task_id)
        })
      })

      const deletePromises = Array.from(uniqueDeletes.values()).map(({ kind, id }) => {
        if (kind === 'cw') return api.delete(`/construction-works/${id}/`)
        if (kind === 'rp') return api.delete(`/repairs/${id}/`)
        return api.delete(`/personnel/tasks/${id}/`)
      })

      await Promise.all(deletePromises)
      message.success(`Đã xóa thành công ${deletePromises.length} lịch trình`)
      setSelectedRowKeys([])
      
      // Refresh dữ liệu
      await fetchReportData()
    } catch (error) {
      console.error('Error deleting records:', error)
      message.error('Lỗi khi xóa lịch trình')
    }
  }

  // Tạm ngưng: thêm ngày đã chọn vào excluded_dates của task -> không ghi vào lịch công tác (ẩn dòng, In/PDF/Excel và Dashboard cũng ẩn)
  const handlePauseSelected = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng tick chọn ít nhất một dòng để tạm ngưng')
      return
    }
    const arr = Array.isArray(reportData) ? reportData : []
    const selectedRows = arr.filter((r) => r && selectedRowKeys.includes(r.id))
    
    const taskUpdates = new Map()
    selectedRows.forEach((row) => {
      const dateStr = row.execution_date ? dayjs(row.execution_date).format('YYYY-MM-DD') : null
      if (!dateStr) {
        return
      }
      const refs = Array.isArray(row.task_refs) ? row.task_refs : []
      refs.forEach((tr) => {
        if (tr.source !== 'personnel_task' || tr.task_id == null) return
        const tid = tr.task_id
        if (!taskUpdates.has(tid)) taskUpdates.set(tid, { dates: new Set(), notes: {} })
        const u = taskUpdates.get(tid)
        u.dates.add(dateStr)
        u.notes[dateStr] = u.notes[dateStr] || 'Tạm ngưng từ Lịch công tác'
      })
    })
    
    if (taskUpdates.size === 0) {
      message.warning('Chỉ áp dụng cho công việc Bảo trì / Sự cố. Các dòng đã chọn không có task phù hợp.')
      return
    }
    setPauseLoading(true)
    try {
      for (const [taskId, { dates, notes }] of taskUpdates.entries()) {
        // Lấy dữ liệu task hiện tại từ API
        const res = await api.get(`/personnel/tasks/${taskId}/`)
        const task = res?.data
        
        // Xử lý excluded_dates có thể là string hoặc array
        let curDates = []
        if (task?.excluded_dates) {
          if (Array.isArray(task.excluded_dates)) {
            curDates = task.excluded_dates
          } else if (typeof task.excluded_dates === 'string') {
            // Nếu là string, chuyển thành array
            curDates = [task.excluded_dates]
          }
        }
        
        const curNotes = task?.excluded_date_notes && typeof task?.excluded_date_notes === 'object' ? task.excluded_date_notes : {}
        
        // Convert Set to Array before spreading
        const datesArray = Array.isArray(dates) ? dates : Array.from(dates)
        // Normalize all dates to YYYY-MM-DD format and remove duplicates
        const normalizedDates = [...new Set([
          ...curDates.map(d => {
            if (typeof d === 'string') {
              const parsed = dayjs(d)
              return parsed.isValid() ? parsed.format('YYYY-MM-DD') : d.slice(0, 10)
            }
            return d
          }),
          ...datesArray.map(d => {
            if (typeof d === 'string') {
              const parsed = dayjs(d)
              return parsed.isValid() ? parsed.format('YYYY-MM-DD') : d.slice(0, 10)
            }
            return d
          })
        ])].sort()
        
        const newNotes = { ...curNotes, ...notes }
        
        try {
          await api.patch(`/personnel/tasks/${taskId}/`, { excluded_dates: normalizedDates, excluded_date_notes: newNotes })
        } catch (patchError) {
          console.error(`[Reports] Task ${taskId} - LỖI KHI PATCH:`, patchError)
          throw patchError // Re-throw để catch ở ngoài xử lý
        }
      }
      const count = selectedRowKeys.length
      const keysToMarkPaused = [...selectedRowKeys]
      setSelectedRowKeys([])
      justPausedRowKeysRef.current = keysToMarkPaused
      refreshAfterPauseRef.current = true
      
      await fetchReportData()
      
      message.success(`Đã tạm ngưng ${count} dòng. Cột Trạng thái hiển thị "Đang tạm ngừng".`)
    } catch (error) {
      console.error('Error pausing selected:', error)
      justPausedRowKeysRef.current = []
      message.error(error?.response?.data?.detail || error?.response?.data?.error || 'Lỗi khi tạm ngưng')
    } finally {
      setPauseLoading(false)
    }
  }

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
              <BarChartOutlined className="pulse" />
              Lịch công tác
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Xem và xuất lịch công tác chi tiết theo nhiều tiêu chí
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                className="export-button-hover"
                icon={<PrinterOutlined />}
                onClick={handleExportPDF}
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
                type="primary"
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
                type="primary"
                danger
                icon={<FilePdfOutlined />}
                onClick={handleExportPDF}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  fontWeight: 600,
                }}
              >
                Xuất PDF
              </Button>
            </Space>
          </Col>
        </Row>
      </div>

      {/* Bộ lọc + Actions */}
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <Space wrap>
            <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
            <Select
              value={availableYearsFromData.length > 0 && availableYearsFromData.includes(activeOperatingYear) ? activeOperatingYear : (availableYearsFromData[0] ?? dayjs().year())}
              onChange={(year) => setActiveOperatingYear(year)}
              style={{ minWidth: 130 }}
              options={
                availableYearsFromData.length > 0
                  ? availableYearsFromData.map((y) => ({ label: String(y), value: y }))
                  : [{ label: String(dayjs().year()), value: dayjs().year() }]
              }
            />
            <Button
              icon={<FilterOutlined />}
              onClick={() => setFilterVisible(!filterVisible)}
            >
              Bộ lọc
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={fetchReportData}
            >
              Làm mới
            </Button>
            <Button
              type="primary"
              icon={<SearchOutlined />}
              onClick={fetchReportData}
            >
              Tìm kiếm
            </Button>
          </Space>
        </div>

        {/* Quick stats cards */}
        <Row gutter={[12, 12]} style={{ marginBottom: 12 }}>
          <Col xs={12} sm={12} md={6}>
            <Card
              size="small"
              className="fade-in card-hover"
              style={{
                textAlign: 'center',
                borderTop: '4px solid #1890ff',
                borderRadius: 16,
                background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
                boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                transition: 'all 0.3s ease',
                cursor: 'pointer',
              }}
              styles={{ body: { padding: '12px 16px' } }}
              onClick={() => applyQuickDateRange(1)}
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
                title="Hôm nay"
                value={quickDateStats.today}
                valueStyle={{ fontSize: 24, color: '#1890ff', fontWeight: 800, lineHeight: 1.1 }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} md={6}>
            <Card
              size="small"
              className="fade-in card-hover"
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
              onClick={() => applyQuickDateRange(3)}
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
                title="3 ngày gần nhất"
                value={quickDateStats.last3}
                valueStyle={{ fontSize: 24, color: '#52c41a', fontWeight: 800, lineHeight: 1.1 }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} md={6}>
            <Card
              size="small"
              className="fade-in card-hover"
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
              onClick={() => applyQuickDateRange(7)}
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
                title="7 ngày gần nhất"
                value={quickDateStats.last7}
                valueStyle={{ fontSize: 24, color: '#faad14', fontWeight: 800, lineHeight: 1.1 }}
              />
            </Card>
          </Col>
          <Col xs={12} sm={12} md={6}>
            <Card
              size="small"
              className="fade-in card-hover"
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
              onClick={() => applyQuickDateRange(30)}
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
                title="30 ngày gần nhất"
                value={quickDateStats.last30}
                valueStyle={{ fontSize: 24, color: '#722ed1', fontWeight: 800, lineHeight: 1.1 }}
              />
            </Card>
          </Col>
        </Row>

        {filterVisible && (
      <Card 
        size="small"
        className="fade-in glass"
        style={{ 
          marginBottom: 0,
          borderRadius: 12,
          boxShadow: 'none',
          backgroundColor: '#f5f5f5',
        }}
        bodyStyle={{ padding: '16px' }}
      >
        <Row gutter={[12, 12]} align="bottom" wrap={false}>
          <Col flex="1" style={{ minWidth: 200, maxWidth: 300 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <CalendarOutlined style={{ marginRight: 4 }} />
              Khoảng thời gian
            </div>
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
                setDateRange(dates)
              }}
              disabledDate={(current) => {
                if (!dateRange || !dateRange[0]) return false
                // Nếu đã chọn ngày bắt đầu, vô hiệu hóa các ngày trước ngày bắt đầu khi chọn ngày kết thúc
                if (dateRange[0] && !dateRange[1]) {
                  return current && current.isBefore(dateRange[0], 'day')
                }
                return false
              }}
              format="DD/MM/YYYY"
              style={{ width: '100%' }}
            />
          </Col>
          <Col flex="1" style={{ minWidth: 160 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <AppstoreOutlined style={{ marginRight: 4 }} />
              Danh mục
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn danh mục"
              allowClear
              value={selectedCategory}
              onChange={(value) => setSelectedCategory(value)}
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {getCategories().map((category) => (
                <Select.Option key={category.id} value={category.id}>
                  {category.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          <Col flex="1" style={{ minWidth: 160 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <EnvironmentOutlined style={{ marginRight: 4 }} />
              Khu vực
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn khu vực"
              allowClear
              value={selectedZone}
              onChange={(value) => setSelectedZone(value)}
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {(selectedCategory ? getZonesByCategory(selectedCategory) : getZones()).map((zone) => (
                <Select.Option key={zone.id} value={zone.id}>
                  {zone.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          <Col flex="1" style={{ minWidth: 160 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <HomeOutlined style={{ marginRight: 4 }} />
              Công trình
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn công trình"
              allowClear
              value={selectedBuilding || undefined}
              onChange={(value) => setSelectedBuilding(value || null)}
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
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
          </Col>
          <Col flex="1" style={{ minWidth: 160 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <UserOutlined style={{ marginRight: 4 }} />
              Nhân viên
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn nhân viên"
              allowClear
              value={selectedUser}
              onChange={setSelectedUser}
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
          </Col>
          <Col flex="1" style={{ minWidth: 160 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <ToolOutlined style={{ marginRight: 4 }} />
              Hệ thống
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn hệ thống"
              allowClear
              value={selectedSystem}
              onChange={setSelectedSystem}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              {systemTypes.map((system) => (
                <Select.Option key={system.id} value={system.id}>
                  {system.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          <Col flex="1" style={{ minWidth: 160 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <ToolOutlined style={{ marginRight: 4 }} />
              Loại thực hiện
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn loại thực hiện"
              allowClear
              value={selectedWorkType}
              onChange={setSelectedWorkType}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value={null}>Tất cả</Select.Option>
              <Select.Option value="maintenance">Bảo trì</Select.Option>
              <Select.Option value="incident">Sự cố</Select.Option>
              <Select.Option value="construction">Thi công</Select.Option>
              <Select.Option value="repair">Sửa chữa</Select.Option>
            </Select>
          </Col>
          <Col flex="none" style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: '6px' }}>
            <Space>
              <Button
                type="primary"
                icon={<SearchOutlined />}
                onClick={fetchReportData}
                className="btn-ripple"
              >
                Tìm kiếm
              </Button>
              <Button
                icon={<ReloadOutlined />}
                onClick={handleReset}
              >
                Đặt lại
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>
        )}
      </Card>

      {/* Report Tabs */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
        bodyStyle={{ padding: '24px' }}
      >
        <Tabs
          activeKey={activeTab}
          onChange={(key) => {
            setActiveTab(key)
          }}
          items={[
            {
              key: 'employee',
              label: (
                <Space>
                  <UserOutlined />
                  <span>Lịch công tác</span>
                </Space>
              ),
            },
          ]}
        />
        <div style={{ marginTop: 16 }}>
          {reportData.length > 0 ? (
            <>
              {activeTab === 'employee' && selectedRowKeys.length > 0 && (
                <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ color: '#666', fontSize: 13 }}>Đã chọn {selectedRowKeys.length} dòng</span>
                  <Popconfirm
                    title="Xác nhận tạm ngưng"
                    description="Bạn có chắc muốn tạm ngưng các dòng đã chọn? Các ngày này sẽ không hiển thị trên Lịch công tác, In, Xuất PDF/Excel và Card Dashboard."
                    onConfirm={handlePauseSelected}
                    okText="Xác nhận"
                    cancelText="Hủy"
                    okButtonProps={{ loading: pauseLoading }}
                    overlayStyle={{ maxWidth: '350px', textAlign: 'center' }}
                    placement="top"
                    overlayClassName="pause-confirm-popup"
                  >
                    <Button
                      type="primary"
                      icon={<PauseCircleOutlined />}
                      loading={pauseLoading}
                      style={{ background: '#fa8c16', borderColor: '#fa8c16' }}
                    >
                      Tạm ngưng
                    </Button>
                  </Popconfirm>
                  <span style={{ fontSize: 12, color: '#999' }}>Các ngày đã chọn sẽ không hiển thị trên Lịch công tác</span>
                </div>
              )}
              <Table
                columns={getReportColumns()}
                dataSource={
                  activeTab === 'employee'
                    ? [...reportData]
                        .sort((a, b) => (dayjs(b.execution_date).valueOf() || 0) - (dayjs(a.execution_date).valueOf() || 0))
                        .slice(
                          (pagination.current - 1) * pagination.pageSize,
                          pagination.current * pagination.pageSize
                        )
                    : reportData.slice(
                        (pagination.current - 1) * pagination.pageSize,
                        pagination.current * pagination.pageSize
                      )
                }
                rowKey="id"
                loading={loading}
                sticky={{ offsetHeader: 64 }}
                pagination={false}
                scroll={{
                  x: 1200,
                }}
                size="middle"
                rowSelection={
                  activeTab === 'employee'
                    ? {
                        selectedRowKeys,
                        onChange: setSelectedRowKeys,
                        getCheckboxProps: (record) => ({
                          disabled: record.source === 'repair', // Không cho xóa repair từ đây
                        }),
                      }
                    : null
                }
              />
              {/* Thanh phân trang tùy chỉnh */}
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
                    reportData.length
                  )} của {reportData.length} bản ghi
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
                    Trang {pagination.current} / {Math.max(1, Math.ceil(reportData.length / pagination.pageSize))}
                  </span>
                  <Button
                    size="small"
                    disabled={pagination.current >= Math.ceil(reportData.length / pagination.pageSize)}
                    onClick={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
                  >
                    Sau
                  </Button>
                </Space>
              </div>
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
    </div>
  )
}

export default Reports
