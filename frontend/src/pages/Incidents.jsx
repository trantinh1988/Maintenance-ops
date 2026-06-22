import { useEffect, useState, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Table,
  Tag,
  Space,
  Button,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  message,
  Card,
  Descriptions,
  Timeline,
  Avatar,
  Popconfirm,
  Alert,
  Row,
  Col,
  Tooltip,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  UserOutlined,
  SwapOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  EyeOutlined,
  SearchOutlined,
  ReloadOutlined,
  FilterOutlined,
  HomeOutlined,
  ToolOutlined,
  CalendarOutlined,
  AppstoreOutlined,
  EnvironmentOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../utils/incidentRepairQuery'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { 
  getCategories, 
  getZonesByCategory, 
  getBuildingsByCategory,
  getBuildingsByZone,
  findCategoryForBuilding,
  findZoneForBuilding
} from './Maintenance/utils'
import { useBuildingsTree, useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'

const { TextArea } = Input
const { RangePicker } = DatePicker

const VALID_INCIDENT_STATUSES = ['open', 'in_progress', 'resolved', 'closed', 'transferred']

const Incidents = () => {
  const [searchParams] = useSearchParams()
  const [incidents, setIncidents] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [detailModalVisible, setDetailModalVisible] = useState(false)
  const [transferModalVisible, setTransferModalVisible] = useState(false)
  const [selectedIncident, setSelectedIncident] = useState(null)
  const [buildings, setBuildings] = useState([])
  const [buildingSystemTypes, setBuildingSystemTypes] = useState([])
  const [equipment, setEquipment] = useState([])
  const [users, setUsers] = useState([])
  const [form] = Form.useForm()
  const [transferForm] = Form.useForm()
  const selectedBuildingInForm = Form.useWatch('building_id', form)
  const selectedSystemTypeInForm = Form.useWatch('system_type_id', form)
  
  // Fetch buildings tree for cascade filter
  const { buildingsTree } = useBuildingsTree()
  
  // State for cascade dropdowns in form
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedZone, setSelectedZone] = useState(null)
  const [pendingEditIncident, setPendingEditIncident] = useState(null)
  
  const statusFromUrl = searchParams.get('status')
  const [filters, setFilters] = useState({
    dateRange: null,
    category: null,
    zone: null,
    building: null,
    priority: null,
    status: statusFromUrl && VALID_INCIDENT_STATUSES.includes(statusFromUrl) ? statusFromUrl : null,
  })
  const [filteredIncidents, setFilteredIncidents] = useState([])
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const incidentsFetchingRef = useRef(false)
  const [filterVisible, setFilterVisible] = useState(false)

  // Năm vận hành (cùng key với Bảo trì để đồng bộ)
  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  useEffect(() => {
    fetchBuildings()
    fetchUsers()
  }, [])

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
    fetchIncidents(true, 1)
  }, [filters, activeOperatingYear])

  const resolveBuildingIdsForFilters = () => {
    if (filters.building && filters.building !== 'all') {
      return [filters.building]
    }
    if (filters.zone && filters.zone !== 'all') {
      return getBuildingsByZone(buildingsTree, filters.zone).map((b) => b.id)
    }
    if (filters.category && filters.category !== 'all') {
      return getBuildingsByCategory(buildingsTree, filters.category).map((b) => b.id)
    }
    return []
  }

  const buildIncidentParams = (page, pageSize) => {
    const params = {
      page,
      page_size: pageSize,
      cache_ttl: 60,
    }
    if (activeOperatingYear) params.operating_year = activeOperatingYear
    if (filters.status && filters.status !== 'all') params.status = filters.status
    if (filters.priority && filters.priority !== 'all') params.priority = filters.priority
    const buildingIds = resolveBuildingIdsForFilters()
    if (buildingIds.length > 0) params.building_ids = buildingIds.join(',')
    if (filters.dateRange && filters.dateRange.length === 2) {
      params.start_date = filters.dateRange[0].format('YYYY-MM-DD')
      params.end_date = filters.dateRange[1].format('YYYY-MM-DD')
    }
    return params
  }

  const fetchIncidents = async (showLoading = true, overridePage = null, overridePageSize = null) => {
    if (incidentsFetchingRef.current) return
    incidentsFetchingRef.current = true
    try {
      if (showLoading) setLoading(true)
      const page = overridePage ?? pagination.current
      const pageSize = overridePageSize ?? pagination.pageSize
      const response = await api.get('/incidents', {
        params: buildIncidentParams(page, pageSize),
        timeout: 30000,
      })
      const { results, count } = parsePaginatedList(response)
      setIncidents(results)
      setFilteredIncidents(results)
      setTotalCount(count)
    } catch (error) {
      const status = error?.response?.status
      if (status !== 504 && status !== 502 && error?.code !== 'ECONNABORTED') {
        message.error('Lỗi khi tải danh sách sự cố')
      }
      console.error(error)
      setIncidents([])
      setFilteredIncidents([])
      setTotalCount(0)
    } finally {
      incidentsFetchingRef.current = false
      if (showLoading) setLoading(false)
    }
  }

  const handlePageChange = (nextPage, nextPageSize = pagination.pageSize) => {
    setPagination((p) => ({
      ...p,
      current: nextPage,
      pageSize: nextPageSize,
    }))
    fetchIncidents(true, nextPage, nextPageSize)
  }
  useEffect(() => {
    const statusParam = searchParams.get('status')
    if (statusParam && VALID_INCIDENT_STATUSES.includes(statusParam)) {
      setFilters((prev) => ({ ...prev, status: statusParam }))
    }
  }, [searchParams])

  const availableStatuses = useMemo(() => [...VALID_INCIDENT_STATUSES], [])

  // Get filtered zones based on selected category
  const filteredZones = useMemo(() => {
    if (!buildingsTree) return []
    if (!filters.category || filters.category === 'all') {
      // If no category or "all" selected, get all zones from buildings tree
      const allZones = []
      const collectZones = (nodes) => {
        if (!nodes || !Array.isArray(nodes)) return
        nodes.forEach(node => {
          if (node.building_type === 'zone') allZones.push(node)
          if (node.children) collectZones(node.children)
        })
      }
      collectZones(buildingsTree)
      return allZones
    }
    return getZonesByCategory(buildingsTree, filters.category)
  }, [buildingsTree, filters.category])

  // Get filtered buildings based on selected category or zone
  const filteredBuildings = useMemo(() => {
    if (!buildingsTree) return buildings
    
    if (filters.zone && filters.zone !== 'all') {
      // If zone is selected, get buildings from that zone
      return getBuildingsByZone(buildingsTree, filters.zone)
    } else if (filters.category && filters.category !== 'all') {
      // If category is selected, get all buildings from that category
      return getBuildingsByCategory(buildingsTree, filters.category)
    }
    
    // Otherwise return all buildings
    return buildings
  }, [buildingsTree, filters.category, filters.zone, buildings])

  // Get categories from buildings tree
  const categories = useMemo(() => {
    if (!buildingsTree) return []
    return getCategories(buildingsTree)
  }, [buildingsTree])

  // Get filtered zones based on selected category in form
  const formFilteredZones = useMemo(() => {
    if (!buildingsTree || !selectedCategory) return []
    return getZonesByCategory(buildingsTree, selectedCategory)
  }, [buildingsTree, selectedCategory])

  // Get filtered buildings based on selected zone in form
  const formFilteredBuildings = useMemo(() => {
    if (!buildingsTree || !selectedZone) return []
    return getBuildingsByZone(buildingsTree, selectedZone)
  }, [buildingsTree, selectedZone])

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

  const fetchEquipment = async (buildingId, systemTypeId) => {
    if (!buildingId || !systemTypeId) {
      setEquipment([])
      return
    }
    try {
      const response = await api.get('/equipment/', {
        params: { building: buildingId, system_type: systemTypeId },
      })
      setEquipment(getResponseData(response) || [])
    } catch (error) {
      console.error('Error fetching equipment:', error)
      setEquipment([])
    }
  }

  const fetchBuildingSystemTypes = async (buildingId) => {
    if (!buildingId) {
      setBuildingSystemTypes([])
      return
    }
    try {
      const response = await api.get(`/buildings/${buildingId}/`)
      const types = response.data?.system_types || []
      setBuildingSystemTypes(
        types.map((st) => ({
          id: st.id,
          name: st.name || st.code || 'Unknown',
          code: st.code || '',
        }))
      )
    } catch (error) {
      console.error('Error fetching building system types:', error)
      setBuildingSystemTypes([])
    }
  }

  // Lấy hệ thống theo công trình đã chọn trong modal
  useEffect(() => {
    if (!modalVisible) return
    if (selectedBuildingInForm) {
      fetchBuildingSystemTypes(selectedBuildingInForm)
    } else {
      setBuildingSystemTypes([])
    }
  }, [modalVisible, selectedBuildingInForm])

  // Lấy thiết bị theo công trình + hệ thống đã chọn trong modal
  useEffect(() => {
    if (!modalVisible) return
    if (selectedBuildingInForm && selectedSystemTypeInForm) {
      fetchEquipment(selectedBuildingInForm, selectedSystemTypeInForm)
    } else {
      setEquipment([])
    }
  }, [modalVisible, selectedBuildingInForm, selectedSystemTypeInForm])

  const formSystemTypeOptions = useMemo(() => {
    const options = [...buildingSystemTypes]
    if (modalVisible && selectedIncident) {
      const systemTypeId = selectedIncident.system_type || selectedIncident.system_type_id
      if (systemTypeId && !options.some((st) => st.id === systemTypeId)) {
        options.push({
          id: systemTypeId,
          name: selectedIncident.system_type_name || `Hệ thống #${systemTypeId}`,
          code: '',
        })
      }
    }
    return options
  }, [buildingSystemTypes, selectedIncident, modalVisible])

  const equipmentOptions = useMemo(() => {
    const map = new Map()
    ;(equipment || []).forEach((eq) => {
      if (eq?.id != null) map.set(eq.id, eq)
    })
    if (modalVisible && selectedIncident?.equipment_list) {
      selectedIncident.equipment_list.forEach((item) => {
        const id = item.equipment ?? item.equipment_id
        if (id != null && !map.has(id)) {
          map.set(id, {
            id,
            name: item.equipment_name || `Thiết bị #${id}`,
            model: item.equipment_model || null,
          })
        }
      })
    }
    return Array.from(map.values())
  }, [equipment, selectedIncident, modalVisible])

  const handleCreate = () => {
    setSelectedIncident(null)
    setSelectedCategory(null)
    setSelectedZone(null)
    setPendingEditIncident(null)
    setBuildingSystemTypes([])
    setEquipment([])
    form.resetFields()
    setModalVisible(true)
  }

  const handleViewDetail = async (incident) => {
    setSelectedIncident(incident)
    // Fetch full incident details with assignments, transfers, etc.
    try {
      const incidentId = incident?.id || incident
      if (!incidentId) {
        message.error('Không tìm thấy ID sự cố')
        return
      }
      const response = await api.get(`/incidents/${incidentId}/`)
      setSelectedIncident(response.data)
      setDetailModalVisible(true)
    } catch (error) {
      console.error('Error fetching incident details:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          'Lỗi khi tải chi tiết sự cố'
      message.error(errorMessage)
    }
  }

  const handleAssign = async (incidentId, userId) => {
    try {
      await api.post(`/incidents/${incidentId}/assign`, { user_id: userId })
      message.success('Phân công thành công')
      fetchIncidents(true, pagination.current, pagination.pageSize)
      if (detailModalVisible) {
        handleViewDetail({ id: incidentId })
      }
    } catch (error) {
      console.error('Error assigning incident:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Lỗi khi phân công'
      message.error(errorMessage)
    }
  }

  const handleStart = async (incidentId) => {
    try {
      await api.put(`/incidents/${incidentId}/`, {
        status: 'in_progress',
        started_at: new Date().toISOString(),
      })
      message.success('Đã bắt đầu xử lý')
      fetchIncidents(true, pagination.current, pagination.pageSize)
      if (detailModalVisible) {
        handleViewDetail({ id: incidentId })
      }
    } catch (error) {
      console.error('Error starting incident:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Lỗi khi cập nhật'
      message.error(errorMessage)
    }
  }

  const handleComplete = async (incidentId, values) => {
    try {
      await api.put(`/incidents/${incidentId}/`, {
        status: 'resolved',
        resolved_at: new Date().toISOString(),
        root_cause: values.root_cause,
        solution: values.solution,
      })
      message.success('Đã hoàn thành xử lý')
      setDetailModalVisible(false)
      fetchIncidents(true, pagination.current, pagination.pageSize)
    } catch (error) {
      console.error('Error completing incident:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Lỗi khi hoàn thành'
      message.error(errorMessage)
    }
  }

  const handleTransfer = async (incidentId, values) => {
    try {
      await api.post(`/incidents/${incidentId}/transfer`, {
        to_user_id: values.to_user_id,
        reason: values.reason || '',
        work_progress: values.work_progress || '',
      })
      message.success('Chuyển giao thành công')
      setTransferModalVisible(false)
      fetchIncidents(true, pagination.current, pagination.pageSize)
      if (detailModalVisible) {
        handleViewDetail({ id: incidentId })
      }
    } catch (error) {
      console.error('Error transferring incident:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Lỗi khi chuyển giao'
      message.error(errorMessage)
    }
  }

  const handleEdit = async (incident) => {
    const incidentId = incident?.id
    if (!incidentId) {
      message.error('Không tìm thấy ID sự cố')
      return
    }

    let fullIncident = incident
    try {
      const response = await api.get(`/incidents/${incidentId}/`)
      fullIncident = response.data
    } catch (error) {
      console.error('Error fetching incident for edit:', error)
    }

    setSelectedIncident(fullIncident)
    setPendingEditIncident(fullIncident)
    const buildingId = fullIncident.building || fullIncident.building_id
    const systemTypeId = fullIncident.system_type || fullIncident.system_type_id
    const equipmentIds = (fullIncident.equipment_list || [])
      .map((eq) => eq.equipment ?? eq.equipment_id)
      .filter((id) => id != null)
    
    // Tìm category và zone từ building_id
    let categoryId = null
    let zoneId = null
    if (buildingId && buildingsTree) {
      const category = findCategoryForBuilding(buildingsTree, buildingId)
      const zone = findZoneForBuilding(buildingsTree, buildingId)
      categoryId = category?.id || null
      zoneId = zone || null
    }
    
    setSelectedCategory(categoryId)
    setSelectedZone(zoneId)
    
    form.setFieldsValue({
      category_id: categoryId,
      zone_id: zoneId,
      building_id: buildingId,
      system_type_id: systemTypeId,
      title: fullIncident.title,
      error_description: fullIncident.error_description || null,
      priority: fullIncident.priority || 'medium',
      equipment_ids: equipmentIds,
    })

    setModalVisible(true)
  }

  // Khi edit sự cố nhưng buildingsTree load chậm, sync lại cascade fields sau khi tree sẵn sàng
  useEffect(() => {
    if (!modalVisible) return
    const incident = pendingEditIncident || selectedIncident
    if (!incident) return
    if (!buildingsTree) return

    const buildingId = incident.building || incident.building_id
    if (!buildingId) return

    const category = findCategoryForBuilding(buildingsTree, buildingId)
    const zoneId = findZoneForBuilding(buildingsTree, buildingId)
    const categoryId = category?.id || null

    // Chỉ set nếu tìm được (tránh overwrite khi user đang chỉnh)
    const currentCategory = form.getFieldValue('category_id')
    const currentZone = form.getFieldValue('zone_id')
    const currentBuilding = form.getFieldValue('building_id')

    const shouldUpdateCascade =
      (currentCategory == null && categoryId != null) ||
      (currentZone == null && zoneId != null) ||
      (currentBuilding == null && buildingId != null)

    if (!shouldUpdateCascade) return

    setSelectedCategory(categoryId)
    setSelectedZone(zoneId)
    form.setFieldsValue({
      category_id: categoryId,
      zone_id: zoneId,
      building_id: buildingId,
    })
  }, [modalVisible, pendingEditIncident, selectedIncident, buildingsTree, form])

  const handleDelete = async (incidentId) => {
    try {
      await api.delete(`/incidents/${incidentId}/`)
      message.success('Xóa sự cố thành công')
      fetchIncidents(true, pagination.current, pagination.pageSize)
    } catch (error) {
      console.error('Delete error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Lỗi khi xóa sự cố'
      message.error(errorMessage)
    }
  }

  const handleSubmit = async (values) => {
    try {
      const incidentData = {
        building: values.building_id,
        system_type: values.system_type_id,
        title: values.title,
        error_description: values.error_description || null,
        priority: values.priority || 'medium',
        equipment_ids: values.equipment_ids || [],
      }

      if (selectedIncident) {
        // Chỉ cập nhật các trường trên form — không gửi status để giữ nguyên trạng thái hiện tại
        await api.put(`/incidents/${selectedIncident.id}/`, incidentData)
        message.success('Cập nhật thành công')
      } else {
        await api.post('/incidents/', {
          ...incidentData,
          status: 'open',
          is_chargeable: false,
        })
        message.success('Tạo sự cố thành công')
      }
      
      setModalVisible(false)
      form.resetFields()
      setSelectedIncident(null)
      setSelectedCategory(null)
      setSelectedZone(null)
      setPendingEditIncident(null)
      setBuildingSystemTypes([])
      setEquipment([])
      fetchIncidents(true, pagination.current, pagination.pageSize)
    } catch (error) {
      console.error('Submit error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Có lỗi xảy ra'
      message.error(errorMessage)
    }
  }

  const handleCategoryChange = (categoryId) => {
    setSelectedCategory(categoryId)
    setSelectedZone(null)
    setBuildingSystemTypes([])
    form.setFieldsValue({ 
      zone_id: null,
      building_id: null,
      system_type_id: null,
      equipment_ids: [] 
    })
    setEquipment([])
  }

  const handleZoneChange = (zoneId) => {
    setSelectedZone(zoneId)
    setBuildingSystemTypes([])
    form.setFieldsValue({ 
      building_id: null,
      system_type_id: null,
      equipment_ids: [] 
    })
    setEquipment([])
  }

  const handleBuildingChange = () => {
    setBuildingSystemTypes([])
    form.setFieldsValue({ system_type_id: null, equipment_ids: [] })
    setEquipment([])
  }

  const handleSystemChange = () => {
    form.setFieldsValue({ equipment_ids: [] })
  }

  const handleExportExcel = () => {
    if (incidents.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const priorityLabels = {
        low: 'Thấp',
        medium: 'Trung bình',
        high: 'Cao',
        urgent: 'Khẩn cấp',
      }
      const statusLabels = {
        open: 'Mở',
        in_progress: 'Đang xử lý',
        resolved: 'Đã xử lý',
        closed: 'Đã đóng',
        transferred: 'Đã chuyển',
      }
      const headers = [
        'STT',
        'Thời gian báo',
        'Tiêu đề',
        'Công trình',
        'Hệ thống',
        'Trạng thái',
        'Mức độ',
        'Mô tả lỗi',
      ]

      const rows = filteredIncidents.map((item, index) => [
        index + 1,
        item.reported_at ? dayjs(item.reported_at).format('DD/MM/YYYY HH:mm') : '',
        item.title || '',
        item.building_name || '',
        item.system_type_name || '',
        statusLabels[item.status] || item.status || '',
        priorityLabels[item.priority] || item.priority || '',
        item.error_description || '',
      ])

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"DANH SÁCH SỰ CỐ"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `Danh_sach_su_co_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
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

  const handleExportPDF = async () => {
    if (filteredIncidents.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const printWindow = window.open('', '_blank')
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      // Load logo và generate header
      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title: 'DANH SÁCH SỰ CỐ',
        exportDate: dayjs().format('DD/MM/YYYY HH:mm')
      })
      
      const priorityLabels = {
        low: 'Thấp',
        medium: 'Trung bình',
        high: 'Cao',
        urgent: 'Khẩn cấp',
      }
      const statusLabels = {
        open: 'Mở',
        in_progress: 'Đang xử lý',
        resolved: 'Đã xử lý',
        closed: 'Đã đóng',
        transferred: 'Đã chuyển',
      }
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Danh sách sự cố</title>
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
          
          <table>
            <thead>
              <tr>
                <th style="width: 5%;">STT</th>
                <th style="width: 12%;">Thời gian báo</th>
                <th style="width: 15%;">Tiêu đề</th>
                <th style="width: 12%;">Công trình</th>
                <th style="width: 10%;">Hệ thống</th>
                <th style="width: 10%;">Trạng thái</th>
                <th style="width: 8%;">Mức độ</th>
                <th style="width: 28%;">Mô tả lỗi</th>
              </tr>
            </thead>
            <tbody>
              ${filteredIncidents.map((item, index) => `
                <tr>
                  <td>${index + 1}</td>
                  <td>${item.reported_at ? dayjs(item.reported_at).format('DD/MM/YYYY HH:mm') : ''}</td>
                  <td>${item.title || ''}</td>
                  <td>${item.building_name || ''}</td>
                  <td>${item.system_type_name || ''}</td>
                  <td>${statusLabels[item.status] || item.status || ''}</td>
                  <td>${priorityLabels[item.priority] || item.priority || ''}</td>
                  <td>${(item.error_description || '').substring(0, 80)}${(item.error_description || '').length > 80 ? '...' : ''}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          
          <div class="footer">
            <p>Trang 1 | Tổng số sự cố: ${filteredIncidents.length}</p>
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

  const handleFilterChange = (key, value) => {
    setFilters(prev => {
      const newFilters = { ...prev, [key]: value }
      
      // Cascade logic: when category changes (and not "all"), reset zone and building
      if (key === 'category' && value !== 'all' && value !== null) {
        newFilters.zone = null
        newFilters.building = null
      }
      
      // Cascade logic: when zone changes (and not "all"), reset building
      if (key === 'zone' && value !== 'all' && value !== null) {
        newFilters.building = null
      }
      
      // If category is cleared or set to "all", keep zone and building if they're valid
      if (key === 'category' && (value === null || value === 'all')) {
        // Keep zone and building as they are
      }
      
      return newFilters
    })
  }

  const handleResetFilters = () => {
    setFilters({
      dateRange: null,
      category: null,
      zone: null,
      building: null,
      priority: null,
      status: null,
    })
  }

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      fixed: 'left',
      render: (_value, _record, index) => index + 1,
    },
    {
      title: 'Thời gian báo',
      dataIndex: 'reported_at',
      key: 'reported_at',
      width: 150,
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-',
      sorter: (a, b) => {
        const tA = a.reported_at ? dayjs(a.reported_at).valueOf() : 0
        const tB = b.reported_at ? dayjs(b.reported_at).valueOf() : 0
        return tB - tA
      },
    },
    {
      title: 'Tiêu đề',
      dataIndex: 'title',
      key: 'title',
      width: 250,
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 150,
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 120,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => {
        const colors = {
          open: 'red',
          in_progress: 'blue',
          resolved: 'green',
          closed: 'default',
          transferred: 'orange',
        }
        const labels = {
          open: 'Mở',
          in_progress: 'Đang xử lý',
          resolved: 'Đã xử lý',
          closed: 'Đã đóng',
          transferred: 'Đã chuyển',
        }
        return <Tag color={colors[status]}>{labels[status] || status}</Tag>
      },
    },
    {
      title: 'Mức độ',
      dataIndex: 'priority',
      key: 'priority',
      width: 100,
      render: (priority) => {
        const colors = {
          low: 'blue',
          medium: 'orange',
          high: 'red',
          urgent: 'red',
        }
        const labels = {
          low: 'Thấp',
          medium: 'Trung bình',
          high: 'Cao',
          urgent: 'Khẩn cấp',
        }
        return <Tag color={colors[priority]}>{labels[priority] || priority}</Tag>
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 120,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Chi tiết">
            <Button 
              type="link" 
              size="small" 
              icon={<EyeOutlined />}
              onClick={() => handleViewDetail(record)}
            />
          </Tooltip>
          <Tooltip title="Sửa">
            <Button 
              type="link" 
              size="small" 
              icon={<EditOutlined />}
              onClick={() => handleEdit(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Xóa sự cố"
            description="Bạn có chắc chắn muốn xóa sự cố này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
          >
            <Tooltip title="Xóa">
              <Button 
                type="link" 
                size="small" 
                danger
                icon={<DeleteOutlined />}
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div className="page-action-bar page-action-bar-with-year">
          <div className="page-pill-toolbar page-pill-toolbar-left">
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={handleCreate}
              className="page-pill-btn page-pill-btn-add btn-ripple"
            >
              Ghi nhận sự cố
            </Button>
            <Button
              icon={<FilterOutlined />}
              onClick={() => setFilterVisible(!filterVisible)}
              className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
            >
              Bộ lọc
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={fetchIncidents}
              className="page-pill-btn page-pill-btn-reload btn-ripple"
            >
              Làm mới
            </Button>
          </div>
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
        </div>

        {filterVisible && (
        <Card size="small" style={{ marginBottom: 16, backgroundColor: '#f5f5f5' }} bodyStyle={{ padding: '16px' }}>
        <Row gutter={[12, 12]} align="bottom" wrap={false}>
          <Col flex="1" style={{ minWidth: 200 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <CalendarOutlined style={{ marginRight: 4 }} />
              Khoảng thời gian
            </div>
            <RangePicker
              value={filters.dateRange}
              onChange={(dates) => {
                if (dates && dates.length === 2) {
                  const [startDate, endDate] = dates
                  if (startDate && endDate && startDate.isAfter(endDate)) {
                    message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                    return
                  }
                }
                handleFilterChange('dateRange', dates)
              }}
              disabledDate={(current) => {
                if (!filters.dateRange || !filters.dateRange[0]) return false
                if (filters.dateRange[0] && !filters.dateRange[1]) {
                  return current && current.isBefore(filters.dateRange[0], 'day')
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
              value={filters.category}
              onChange={(value) => handleFilterChange('category', value)}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value="all">Tất cả</Select.Option>
              {categories.map((category) => (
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
              value={filters.zone}
              onChange={(value) => handleFilterChange('zone', value)}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value="all">Tất cả</Select.Option>
              {filteredZones.map((zone) => (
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
              value={filters.building}
              onChange={(value) => handleFilterChange('building', value)}
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              <Select.Option value="all">Tất cả</Select.Option>
              {filteredBuildings.map((building) => (
                <Select.Option key={building.id} value={building.id}>
                  {building.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          <Col flex="1" style={{ minWidth: 140 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <WarningOutlined style={{ marginRight: 4 }} />
              Mức độ
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn mức độ"
              allowClear
              value={filters.priority}
              onChange={(value) => handleFilterChange('priority', value)}
            >
              <Select.Option value="all">Tất cả</Select.Option>
              <Select.Option value="low">Thấp</Select.Option>
              <Select.Option value="medium">Trung bình</Select.Option>
              <Select.Option value="high">Cao</Select.Option>
              <Select.Option value="urgent">Khẩn cấp</Select.Option>
            </Select>
          </Col>
          <Col flex="1" style={{ minWidth: 140 }}>
            <div style={{ marginBottom: 6, fontSize: 12, color: '#666', fontWeight: 500 }}>
              <ClockCircleOutlined style={{ marginRight: 4 }} />
              Trạng thái
            </div>
            <Select
              style={{ width: '100%' }}
              placeholder="Chọn trạng thái"
              allowClear
              value={filters.status}
              onChange={(value) => handleFilterChange('status', value)}
            >
              <Select.Option value="all">Tất cả</Select.Option>
              {availableStatuses.map((status) => {
                const statusLabels = {
                  open: 'Mở',
                  in_progress: 'Đang xử lý',
                  resolved: 'Đã xử lý',
                  closed: 'Đã đóng',
                  transferred: 'Đã chuyển',
                }
                return (
                  <Select.Option key={status} value={status}>
                    {statusLabels[status] || status}
                  </Select.Option>
                )
              })}
            </Select>
          </Col>
          <Col flex="none" style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: '6px' }}>
            <Button
              icon={<ReloadOutlined />}
              onClick={handleResetFilters}
            >
              Đặt lại
            </Button>
          </Col>
        </Row>
        </Card>
        )}

        <Table
          columns={columns}
          dataSource={filteredIncidents}
          rowKey="id"
          loading={loading}
          sticky={{ offsetHeader: 64 }}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
        {/* Thanh phân trang tùy chỉnh (Select + Prev/Next) */}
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
            {totalCount === 0
              ? 'Không có sự cố nào'
              : `${(pagination.current - 1) * pagination.pageSize + 1}-${Math.min(
                  pagination.current * pagination.pageSize,
                  totalCount
                )} của ${totalCount} sự cố`}
          </span>
          <Space>
            <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
            <Select
              value={pagination.pageSize}
              onChange={(size) => handlePageChange(1, Number(size))}
              getPopupContainer={(node) => node?.parentElement || document.body}
              options={[
                { value: 10, label: '10 / trang' },
                { value: 20, label: '20 / trang' },
                { value: 50, label: '50 / trang' },
              ]}
              style={{ width: 120 }}
            />
          </Space>
          <Space>
            <Button
              size="small"
              disabled={pagination.current <= 1 || totalCount === 0}
              onClick={() => handlePageChange(pagination.current - 1)}
            >
              Trước
            </Button>
            <span style={{ fontSize: 14 }}>
              Trang {pagination.current} / {totalPages}
            </span>
            <Button
              size="small"
              disabled={pagination.current >= totalPages || totalCount === 0}
              onClick={() => handlePageChange(pagination.current + 1)}
            >
              Sau
            </Button>
          </Space>
        </div>
      </Card>

      {/* Modal tạo/sửa sự cố */}
      <Modal
        title={selectedIncident ? 'Sửa sự cố' : 'Ghi nhận sự cố mới'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setSelectedIncident(null)
          setSelectedCategory(null)
          setSelectedZone(null)
          setPendingEditIncident(null)
          setBuildingSystemTypes([])
          setEquipment([])
          form.resetFields()
        }}
        onOk={() => form.submit()}
        width={700}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Form.Item
            name="category_id"
            label="Danh mục"
            rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
          >
            <Select
              placeholder="Chọn danh mục"
              onChange={handleCategoryChange}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {categories.map((category) => (
                <Select.Option key={category.id} value={category.id} label={category.name}>
                  {category.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="zone_id"
            label="Khu vực"
            rules={[{ required: true, message: 'Vui lòng chọn khu vực' }]}
          >
            <Select
              placeholder="Chọn khu vực"
              onChange={handleZoneChange}
              disabled={!selectedCategory}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {formFilteredZones.map((zone) => (
                <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                  {zone.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="building_id"
            label="Công trình"
            rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
          >
            <Select
              placeholder="Chọn công trình"
              onChange={handleBuildingChange}
              disabled={!selectedZone}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {formFilteredBuildings.map((building) => (
                <Select.Option key={building.id} value={building.id} label={building.name}>
                  {building.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="system_type_id"
            label="Hệ thống"
            rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
          >
            <Select
              placeholder={selectedBuildingInForm ? 'Chọn hệ thống' : 'Vui lòng chọn công trình trước'}
              onChange={handleSystemChange}
              disabled={!selectedBuildingInForm || formSystemTypeOptions.length === 0}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {formSystemTypeOptions.map((system) => (
                <Select.Option key={system.id} value={system.id} label={system.name}>
                  {system.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="equipment_ids"
            label="Thiết bị (nếu có)"
          >
            <Select
              mode="multiple"
              placeholder={
                !selectedBuildingInForm || !selectedSystemTypeInForm
                  ? 'Vui lòng chọn công trình và hệ thống trước'
                  : equipmentOptions.length === 0
                    ? 'Không có thiết bị cho hệ thống này'
                    : 'Chọn thiết bị liên quan'
              }
              disabled={!selectedBuildingInForm || !selectedSystemTypeInForm || equipmentOptions.length === 0}
            >
              {equipmentOptions.map((eq) => (
                <Select.Option key={eq.id} value={eq.id}>
                  {eq.name} - {eq.model || 'N/A'}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="title"
            label="Tiêu đề"
            rules={[{ required: true, message: 'Vui lòng nhập tiêu đề' }]}
          >
            <Input placeholder="Mô tả ngắn gọn sự cố" />
          </Form.Item>
          <Form.Item
            name="error_description"
            label="Mô tả lỗi"
            rules={[{ required: true, message: 'Vui lòng mô tả lỗi' }]}
          >
            <TextArea rows={3} placeholder="Mô tả chi tiết lỗi gặp phải" />
          </Form.Item>
          <Form.Item
            name="priority"
            label="Mức độ"
            initialValue="medium"
          >
            <Select>
              <Select.Option value="low">Thấp</Select.Option>
              <Select.Option value="medium">Trung bình</Select.Option>
              <Select.Option value="high">Cao</Select.Option>
              <Select.Option value="urgent">Khẩn cấp</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal chi tiết sự cố với workflow */}
      <Modal
        title={`Chi tiết sự cố: ${selectedIncident?.title || ''}`}
        open={detailModalVisible}
        onCancel={() => {
          setDetailModalVisible(false)
          setSelectedIncident(null)
        }}
        footer={null}
        width={900}
      >
        {selectedIncident && (
          <div>
            <Descriptions bordered column={2} style={{ marginBottom: 24 }}>
              <Descriptions.Item label="Công trình">{selectedIncident.building_name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Hệ thống">{selectedIncident.system_type_name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Thiết bị" span={2}>
                {(() => {
                  const list = selectedIncident.equipment_list || []
                  if (list.length === 0) return '-'
                  return (
                    <Space wrap size={[4, 4]}>
                      {list.map((item, index) => {
                        const name = item.equipment_name || `Thiết bị #${item.equipment ?? item.equipment_id ?? index + 1}`
                        const label = item.equipment_model ? `${name} - ${item.equipment_model}` : name
                        return (
                          <Tag key={item.id ?? item.equipment ?? index} icon={<ToolOutlined />}>
                            {label}
                          </Tag>
                        )
                      })}
                    </Space>
                  )
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Mức độ">
                {(() => {
                  const priorityColors = {
                    low: 'blue',
                    medium: 'orange',
                    high: 'red',
                    urgent: 'red',
                  }
                  const priorityLabels = {
                    low: 'Thấp',
                    medium: 'Trung bình',
                    high: 'Cao',
                    urgent: 'Khẩn cấp',
                  }
                  return (
                    <Tag color={priorityColors[selectedIncident.priority]}>
                      {priorityLabels[selectedIncident.priority] || selectedIncident.priority}
                    </Tag>
                  )
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                {(() => {
                  const statusColors = {
                    open: 'red',
                    in_progress: 'blue',
                    resolved: 'green',
                    closed: 'default',
                    transferred: 'orange',
                  }
                  const statusLabels = {
                    open: 'Mở',
                    in_progress: 'Đang xử lý',
                    resolved: 'Đã xử lý',
                    closed: 'Đã đóng',
                    transferred: 'Đã chuyển',
                  }
                  return (
                    <Tag color={statusColors[selectedIncident.status]}>
                      {statusLabels[selectedIncident.status] || selectedIncident.status}
                    </Tag>
                  )
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Thời gian báo" span={2}>
                {dayjs(selectedIncident.reported_at).format('DD/MM/YYYY HH:mm')}
              </Descriptions.Item>
              <Descriptions.Item label="Mô tả lỗi" span={2}>
                {selectedIncident.error_description || '-'}
              </Descriptions.Item>
            </Descriptions>

            {/* Lịch sử xử lý */}
            {selectedIncident.assignments && selectedIncident.assignments.length > 0 && (
              <Card title="Lịch sử phân công">
                <Timeline>
                  {selectedIncident.assignments.map((assignment) => (
                    <Timeline.Item
                      key={assignment.id}
                      color={assignment.status === 'completed' ? 'green' : assignment.status === 'in_progress' ? 'blue' : 'gray'}
                    >
                      <div>
                        <strong>{assignment.user_name || 'N/A'}</strong>
                        <Tag color={assignment.status === 'completed' ? 'green' : 'blue'} style={{ marginLeft: 8 }}>
                          {assignment.status === 'completed' ? 'Hoàn thành' : assignment.status === 'in_progress' ? 'Đang xử lý' : 'Đã phân công'}
                        </Tag>
                        <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>
                          Phân công: {dayjs(assignment.assigned_at).format('DD/MM/YYYY HH:mm')}
                          {assignment.started_at && ` | Bắt đầu: ${dayjs(assignment.started_at).format('DD/MM/YYYY HH:mm')}`}
                          {assignment.completed_at && ` | Hoàn thành: ${dayjs(assignment.completed_at).format('DD/MM/YYYY HH:mm')}`}
                        </div>
                      </div>
                    </Timeline.Item>
                  ))}
                </Timeline>
              </Card>
            )}
          </div>
        )}
      </Modal>

      {/* Modal chuyển giao */}
      <Modal
        title="Chuyển giao sự cố"
        open={transferModalVisible}
        onCancel={() => setTransferModalVisible(false)}
        onOk={() => transferForm.submit()}
        width={600}
      >
        <Form
          form={transferForm}
          layout="vertical"
          onFinish={(values) => handleTransfer(selectedIncident?.id, values)}
        >
          <Form.Item
            name="to_user_id"
            label="Chuyển cho nhân viên"
            rules={[{ required: true, message: 'Vui lòng chọn nhân viên' }]}
          >
            <Select placeholder="Chọn nhân viên">
              {users.filter(u => u.role === 'technician' && u.status === 'active').map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            name="reason"
            label="Lý do chuyển giao"
            rules={[{ required: true, message: 'Vui lòng nhập lý do' }]}
          >
            <TextArea rows={3} placeholder="Lý do chuyển giao sự cố" />
          </Form.Item>
          <Form.Item
            name="work_progress"
            label="Tiến độ đã làm"
          >
            <TextArea rows={3} placeholder="Mô tả công việc đã thực hiện" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default Incidents
