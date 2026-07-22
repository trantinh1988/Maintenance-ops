import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { 
  Card, 
  Button, 
  Space, 
  Tag, 
  Drawer,
  Form, 
  Input, 
  Select, 
  InputNumber, 
  message,
  Row,
  Col,
  Statistic,
  Badge,
  Tooltip,
  Popconfirm,
  Empty,
  Tabs,
  Table,
} from 'antd'
import { 
  PlusOutlined, 
  EditOutlined, 
  DeleteOutlined,
  ToolOutlined,
  HomeOutlined,
  SearchOutlined,
  FilterOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  WarningOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  EnvironmentOutlined,
  DownOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { findCategoryForBuilding, findZoneForBuilding, getCategories, getZones, getZonesByCategory, getBuildingsByZone, getBuildingsByCategory } from './Maintenance/utils'
import { useModulePermission } from '../hooks/useModulePermission'
import { getEquipmentStatusLabel } from './equipment/equipmentReportData'
import { openEquipmentReportPrint } from './equipment/equipmentReportHtml'
import { exportEquipmentExcel } from './equipment/equipmentReportExcel'

const { TextArea } = Input

const Equipment = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('equipment')
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [equipment, setEquipment] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [allBuildings, setAllBuildings] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [editingEquipment, setEditingEquipment] = useState(null)
  const [exportLoading, setExportLoading] = useState(false)
  const [activeTab, setActiveTab] = useState('category')
  const [systemTypeModalVisible, setSystemTypeModalVisible] = useState(false)
  const [editingSystemType, setEditingSystemType] = useState(null)
  const [selectedZoneInModal, setSelectedZoneInModal] = useState(null)
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)
  const [selectedBuildingInModal, setSelectedBuildingInModal] = useState(null)
  const [buildingSystemTypes, setBuildingSystemTypes] = useState([])
  const [maintenanceSystemTypes, setMaintenanceSystemTypes] = useState([]) // Hệ thống đang bảo trì theo công trình
  const [filters, setFilters] = useState({
    category: null,
    zone: null,
    building: [], // Cho phép chọn nhiều công trình
    system_type: [], // Cho phép chọn nhiều hệ thống
    status: null,
    search: '',
  })
  const [form] = Form.useForm()
  const [systemTypeForm] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [allEquipment, setAllEquipment] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [statsData, setStatsData] = useState([])
  const [selectedRowKeys, setSelectedRowKeys] = useState([])
  const [filterVisible, setFilterVisible] = useState(false)

  useEffect(() => {
    fetchEquipment(true)
    fetchStats()
    fetchBuildingsTree()
    fetchAllBuildings()
    fetchSystemTypes()
  }, [])

  useEffect(() => {
    const interval = setInterval(() => {
      fetchEquipment(false)
    }, 30000)
    return () => clearInterval(interval)
  }, [filters])

  useEffect(() => {
    setPagination(prev => ({ ...prev, current: 1 }))
    fetchEquipment(true, 1)
    fetchStats()
  }, [filters, buildingsTree])

  const resolveBuildingIdsForFilters = () => {
    const buildingFilter = filters.building
    const buildingIds = Array.isArray(buildingFilter)
      ? buildingFilter.filter(Boolean)
      : (buildingFilter ? [buildingFilter] : [])
    if (buildingIds.length > 0) {
      return buildingIds
    }
    if (filters.zone) {
      return getBuildingsByZone(buildingsTree, filters.zone).map(b => b.id)
    }
    if (filters.category) {
      return getBuildingsByCategory(buildingsTree, filters.category).map(b => b.id)
    }
    return []
  }

  // Build filter params used by both fetchEquipment and fetchAllForExport
  const buildFilterParams = () => {
    const params = {}
    if (filters.status) params.status = filters.status
    if (filters.search) params.search = filters.search

    const buildingIds = resolveBuildingIdsForFilters()
    if (buildingIds.length > 0) params.building_ids = buildingIds.join(',')

    if (filters.system_type && filters.system_type.length > 0) {
      const ids = Array.isArray(filters.system_type) ? filters.system_type : [filters.system_type]
      params.system_type_ids = ids.join(',')
    }
    return params
  }

  // Fetch a single page — used for table display (server-side pagination)
  const fetchEquipment = async (showLoading = true, overridePage = null, overridePageSize = null) => {
    try {
      if (showLoading) setLoading(true)
      const params = buildFilterParams()
      const page = overridePage ?? pagination.current
      const pageSize = overridePageSize ?? pagination.pageSize
      const response = await api.get('/equipment/', { params: { ...params, page, page_size: pageSize } })
      const responseData = response.data
      let results = []
      let count = 0
      if (Array.isArray(responseData)) {
        results = responseData
        count = responseData.length
      } else if (responseData?.results) {
        results = responseData.results
        count = responseData.count ?? results.length
      }
      setEquipment(results)
      setAllEquipment(results)
      setTotalCount(count)
    } catch (error) {
      message.error('Lỗi khi tải danh sách thiết bị')
      setEquipment([])
      setAllEquipment([])
      setTotalCount(0)
    } finally {
      if (showLoading) setLoading(false)
    }
  }

  // Fetch aggregate stats by system type — single GROUP BY query, respects current filters
  const fetchStats = async () => {
    try {
      const params = buildFilterParams()
      const response = await api.get('/equipment/stats/', { params })
      const data = response.data
      setStatsData(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('[Equipment] fetchStats error:', error)
      setStatsData([])
    }
  }

  // Fetch ALL pages — only used for export and bulk-delete (explicit user action)
  const fetchAllForExport = async () => {
    const params = buildFilterParams()
    let allData = []
    let page = 1
    let hasMore = true
    while (hasMore) {
      const response = await api.get('/equipment/', { params: { ...params, page, page_size: 100 } })
      const responseData = response.data
      let results = []
      if (Array.isArray(responseData)) {
        results = responseData
        hasMore = false
      } else if (responseData?.results) {
        results = responseData.results
        hasMore = !!responseData.next
        page++
      } else {
        hasMore = false
      }
      allData = [...allData, ...results]
      if (page > 200 || results.length === 0) break
    }
    return allData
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

  const fetchAllBuildings = async () => {
    try {
      const response = await api.get('/buildings?building_type=building')
      setAllBuildings(getResponseData(response))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setAllBuildings([])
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

  // Lấy các hệ thống được gán cho (các) công trình từ BuildingSystemType (is_active=True)
  const fetchMaintenanceSystemTypes = async (buildingIds) => {
    const ids = Array.isArray(buildingIds) ? buildingIds : (buildingIds ? [buildingIds] : [])
    if (ids.length === 0) {
      setMaintenanceSystemTypes([])
      return
    }
    try {
      const seen = new Set()
      const allFormatted = []
      for (const buildingId of ids) {
        const response = await api.get(`/buildings/${buildingId}/`)
        const building = response.data
        const systemTypes = building?.system_types || []
        for (const st of systemTypes) {
          const id = st.id
          if (seen.has(id)) continue
          seen.add(id)
          allFormatted.push({
            id,
            name: st.name || st.code || 'Unknown',
            code: st.code || '',
          })
        }
      }
      setMaintenanceSystemTypes(allFormatted)
    } catch (error) {
      console.error('Error fetching building system types:', error)
      setMaintenanceSystemTypes([])
    }
  }

  const fetchBuildingSystemTypes = async (buildingId) => {
    if (!buildingId) {
      setBuildingSystemTypes([])
      return
    }
    try {
      // Lấy danh sách hệ thống kỹ thuật đang bảo trì từ Building
      // Building có field system_types được lấy từ BuildingSystemType (is_active=True)
      const response = await api.get(`/buildings/${buildingId}/`)
      const building = response.data
      
      console.log('[Equipment] Fetching system types for building:', buildingId)
      console.log('[Equipment] Building data:', building)
      
      // Lấy system_types từ building (đã được filter is_active=True)
      const systemTypes = building?.system_types || []
      
      console.log('[Equipment] System types found:', systemTypes.length)
      console.log('[Equipment] System types:', systemTypes)
      
      // Format để phù hợp với Select component
      const formattedSystemTypes = systemTypes.map(st => ({
        id: st.id,
        name: st.name || st.code || 'Unknown',
        code: st.code || '',
      }))
      
      setBuildingSystemTypes(formattedSystemTypes)
    } catch (error) {
      console.error('Error fetching building system types:', error)
      setBuildingSystemTypes([])
    }
  }

  // Đảm bảo form được set lại category và zone khi selectedCategoryInModal/selectedZoneInModal thay đổi và đang edit
  // Set form values khi modal mở và editing equipment có dữ liệu
  useEffect(() => {
    if (modalVisible && editingEquipment) {
      // Đợi một chút để đảm bảo Select components đã render với options
      const timer = setTimeout(() => {
        const formValues = {
          category: selectedCategoryInModal,
          zone: selectedZoneInModal,
          building: editingEquipment.building || editingEquipment.building_id,
          system_type: editingEquipment.system_type ?? editingEquipment.system_type_id ?? null,
          name: editingEquipment.name,
          model: editingEquipment.model,
          quantity: editingEquipment.quantity || 1,
          size: editingEquipment.size,
          diameter: editingEquipment.diameter,
          status: editingEquipment.status || 'active',
          notes: editingEquipment.notes,
        }
        form.setFieldsValue(formValues)
      }, 200)
      return () => clearTimeout(timer)
    }
  }, [modalVisible, editingEquipment, selectedCategoryInModal, selectedZoneInModal, form])

  // Helper functions for tree — dùng utils dùng chung (cùng logic với Sự cố / Bảo trì)
  const getBuildingsByZoneId = (zoneId) => getBuildingsByZone(buildingsTree, zoneId)

  const handleCreate = () => {
    setEditingEquipment(null)
    setSelectedZoneInModal(null)
    setSelectedCategoryInModal(null)
    setSelectedBuildingInModal(null)
    setBuildingSystemTypes([])
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = async (record) => {
    setEditingEquipment(record)
    
    const buildingId = record.building || record.building_id
    
    // Category: ưu tiên từ record.category_name, fallback từ buildingsTree
    let finalCategoryId = null
    if (record.category_name) {
      const categories = getCategories(buildingsTree)
      const foundCategory = categories.find(c => (c.name || '').trim() === (record.category_name || '').trim())
      if (foundCategory) {
        finalCategoryId = foundCategory.id
      }
    }
    // Fallback: tìm từ buildingsTree bằng buildingId (không cần building object)
    if (!finalCategoryId && buildingId) {
      const categoryObj = findCategoryForBuilding(buildingsTree, buildingId)
      finalCategoryId = categoryObj ? (categoryObj.id ?? categoryObj) : null
    }
    
    // Zone: ưu tiên từ record.zone_name, fallback từ buildingsTree
    let zoneId = null
    if (record.zone_name && finalCategoryId) {
      const zones = getZonesByCategory(buildingsTree, finalCategoryId)
      const foundZone = zones.find(z => (z.name || '').trim() === (record.zone_name || '').trim())
      if (foundZone) {
        zoneId = foundZone.id
      }
    }
    // Fallback: tìm từ buildingsTree bằng buildingId (không cần building object)
    if (!zoneId && buildingId) {
      zoneId = findZoneForBuilding(buildingsTree, buildingId)
    }
    
    setSelectedCategoryInModal(finalCategoryId)
    setSelectedZoneInModal(zoneId)
    setSelectedBuildingInModal(buildingId)
    
    if (buildingId) {
      await fetchBuildingSystemTypes(buildingId)
    } else {
      setBuildingSystemTypes([])
    }
    
    // Mở modal - useEffect sẽ tự động set form values khi modal đã mở và state đã sẵn sàng
    setModalVisible(true)
  }

  // Deep-link: /equipment?id=
  useEffect(() => {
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
        const { data } = await api.get(`/equipment/${id}/`)
        if (cancelled || !data) return
        await handleEdit(data)
      } catch {
        message.error('Không tải được thiết bị')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
          setSearchParams(next, { replace: true })
        }
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleDelete = async (id) => {
    try {
      await api.delete(`/equipment/${id}/`)
      message.success('Xóa thành công')
      setSelectedRowKeys(prev => prev.filter(key => key !== id))
      fetchEquipment()
    } catch (error) {
      message.error('Lỗi khi xóa thiết bị')
    }
  }

  const handleDeleteSelected = async () => {
    if (selectedRowKeys.length === 0) {
      message.warning('Vui lòng chọn ít nhất một thiết bị để xóa')
      return
    }

    try {
      setLoading(true)
      const deletePromises = selectedRowKeys.map(id => 
        api.delete(`/equipment/${id}/`)
      )
      await Promise.all(deletePromises)
      message.success(`Đã xóa thành công ${selectedRowKeys.length} thiết bị`)
      setSelectedRowKeys([])
      fetchEquipment()
    } catch (error) {
      message.error('Lỗi khi xóa thiết bị')
      console.error(error)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteAll = async () => {
    try {
      setLoading(true)
      const allData = await fetchAllForExport()
      const deletePromises = allData.map(item => api.delete(`/equipment/${item.id}/`))
      await Promise.all(deletePromises)
      message.success(`Đã xóa thành công ${allData.length} thiết bị`)
      fetchEquipment()
    } catch (error) {
      message.error('Lỗi khi xóa thiết bị')
      console.error(error)
    } finally {
      setLoading(false)
    }
  }

  const closeEquipmentDrawer = () => {
    setModalVisible(false)
    setEditingEquipment(null)
    setSelectedZoneInModal(null)
    setSelectedCategoryInModal(null)
    setSelectedBuildingInModal(null)
    setBuildingSystemTypes([])
    form.resetFields()
  }

  const handleSubmit = async (values, { keepOpen = false } = {}) => {
    try {
      const payload = {
        building: values.building,
        system_type: values.system_type,
        name: values.name,
        model: values.model || null,
        quantity: values.quantity || 1,
        size: values.size || null,
        diameter: values.diameter || null,
        notes: values.notes || null,
        status: values.status || 'active',
      }
      
      if (editingEquipment) {
        await api.put(`/equipment/${editingEquipment.id}/`, payload)
        message.success('Cập nhật thành công')
      } else {
        await api.post('/equipment/', payload)
        message.success('Tạo mới thành công')
      }

      if (keepOpen && !editingEquipment) {
        // Giữ ngữ cảnh vị trí để nhập tiếp; xóa thông tin thiết bị vừa lưu
        const keepValues = {
          category: values.category,
          zone: values.zone,
          building: values.building,
          system_type: values.system_type,
          quantity: 1,
          status: 'active',
        }
        form.resetFields()
        form.setFieldsValue(keepValues)
        fetchEquipment()
        return
      }

      closeEquipmentDrawer()
      fetchEquipment()
    } catch (error) {
      console.error('Error saving equipment:', error)
      const errorMsg = error.response?.data?.detail || 'Có lỗi xảy ra'
      message.error(errorMsg)
    }
  }

  const handleFilterChange = (key, value) => {
    setFilters(prev => {
      const normalized = value === 'all' ? null : value
      const newFilters = { ...prev, [key]: normalized }
      if (key === 'category') {
        newFilters.zone = null
        newFilters.building = []
      }
      if (key === 'zone') {
        newFilters.building = []
      }
      return newFilters
    })
  }

  const handleResetFilters = () => {
    setFilters({
      category: null,
      zone: null,
      building: [],
      system_type: [],
      status: null,
      search: '',
    })
    setMaintenanceSystemTypes([])
  }

  // Danh sách công trình cho dropdown: có thể lọc theo bất kỳ (category/zone) hoặc hiển thị tất cả
  const getBuildingsForFilter = () => {
    if (filters.zone) {
      return getBuildingsByZone(buildingsTree, filters.zone)
    }
    if (filters.category) {
      return getBuildingsByCategory(buildingsTree, filters.category)
    }
    return allBuildings || []
  }

  const handleStatsCardClick = (systemTypeName) => {
    let systemTypeId = null
    const st = systemTypes.find(s => (s.name || s.code || '').trim() === (systemTypeName || '').trim())
    if (st) {
      systemTypeId = st.id
    } else {
      const firstMatch = allEquipment.find(item => (item.system_type_name || '').trim() === (systemTypeName || '').trim())
      if (firstMatch) systemTypeId = firstMatch.system_type ?? firstMatch.system_type_id
    }
    if (systemTypeId != null) {
      setFilters(prev => ({ ...prev, system_type: [systemTypeId] }))
      setFilterVisible(true)
      setPagination(prev => ({ ...prev, current: 1 }))
    }
  }

  // Statistics by category (system type) — built from server-side aggregate (statsData)
  const statsByCategory = statsData.reduce((acc, row) => {
    acc[row.system_type_name] = {
      total: row.total,
      active: row.active,
      inactive: row.inactive,
      error: row.error,
    }
    return acc
  }, {})

  // Export functions
  const getZoneAndCategoryByBuilding = (buildingValue) => {
    const buildingId = typeof buildingValue === 'object' && buildingValue !== null ? buildingValue.id : buildingValue
    if (!buildingId || !buildingsTree || !Array.isArray(buildingsTree)) {
      return { zoneName: '-', categoryName: '-' }
    }

    const targetId = String(buildingId)

    const walk = (nodes, parentCategoryName = null) => {
      if (!nodes || !Array.isArray(nodes)) return null
      for (const node of nodes) {
        let currentCategoryName = parentCategoryName
        if (node?.building_type === 'category') {
          currentCategoryName = node?.name || parentCategoryName
        }

        if (node?.building_type === 'zone' && Array.isArray(node.children)) {
          const hasBuilding = node.children.some((child) => String(child?.id) === targetId)
          if (hasBuilding) {
            return { zoneName: node?.name || '-', categoryName: currentCategoryName || '-' }
          }
        }

        if (Array.isArray(node?.children) && node.children.length > 0) {
          const found = walk(node.children, currentCategoryName)
          if (found) return found
        }
      }
      return null
    }

    return walk(buildingsTree) || { zoneName: '-', categoryName: '-' }
  }

  /** Resolve nhãn bộ lọc hiện tại để ghi vào báo cáo. */
  const resolveExportFilterLabels = () => {
    const categories = getCategories(buildingsTree)
    const categoryName =
      filters.category && filters.category !== 'all'
        ? categories.find((c) => String(c.id) === String(filters.category))?.name
        : null

    const zones =
      filters.category && filters.category !== 'all'
        ? getZonesByCategory(buildingsTree, filters.category)
        : getZones(buildingsTree)
    const zoneName =
      filters.zone && filters.zone !== 'all'
        ? zones.find((z) => String(z.id) === String(filters.zone))?.name
        : null

    const buildingIds = Array.isArray(filters.building)
      ? filters.building.filter(Boolean)
      : filters.building
        ? [filters.building]
        : []
    const buildingNames = buildingIds
      .map((id) => {
        const fromFlat = (allBuildings || []).find((b) => String(b.id) === String(id))
        if (fromFlat?.name) return fromFlat.name
        const fromTree = getBuildingsForFilter().find((b) => String(b.id) === String(id))
        return fromTree?.name || null
      })
      .filter(Boolean)

    const systemIds = Array.isArray(filters.system_type)
      ? filters.system_type.filter(Boolean)
      : filters.system_type
        ? [filters.system_type]
        : []
    const systemNames = systemIds
      .map((id) => systemTypes.find((st) => String(st.id) === String(id))?.name)
      .filter(Boolean)

    return {
      category: categoryName || null,
      zone: zoneName || null,
      buildings: buildingNames,
      systems: systemNames,
      status: filters.status ? getEquipmentStatusLabel(filters.status) : null,
      search: filters.search?.trim() || null,
    }
  }

  /**
   * Lấy dữ liệu xuất: ưu tiên các dòng đã chọn (nếu có),
   * không thì lấy toàn bộ theo bộ lọc hiện tại.
   */
  const prepareExportItems = async () => {
    if (selectedRowKeys.length > 0) {
      const selectedSet = new Set(selectedRowKeys.map(String))
      const fromPage = (equipment || []).filter((item) => selectedSet.has(String(item.id)))
      const missingIds = selectedRowKeys.filter(
        (id) => !fromPage.some((item) => String(item.id) === String(id)),
      )
      if (missingIds.length === 0) {
        return { items: fromPage, scope: 'selected' }
      }
      // Có chọn ngoài trang hiện tại → tải full theo filter rồi cắt theo selection
      const allFiltered = await fetchAllForExport()
      const items = allFiltered.filter((item) => selectedSet.has(String(item.id)))
      return { items, scope: 'selected' }
    }
    const items = await fetchAllForExport()
    return { items, scope: 'filtered' }
  }

  const handleExportExcel = async () => {
    if (totalCount === 0 && selectedRowKeys.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      const { items, scope } = await prepareExportItems()
      if (!items.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const result = await exportEquipmentExcel({
        items,
        resolveZoneCategory: getZoneAndCategoryByBuilding,
        filterLabels: resolveExportFilterLabels(),
        scope,
      })
      if (!result.ok) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      message.success(
        scope === 'selected'
          ? `Đã xuất Excel ${result.count} thiết bị đã chọn (${result.quantity} SL)`
          : `Đã xuất Excel ${result.count} thiết bị (${result.quantity} SL)`,
      )
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const runPrintOrPdf = async (mode) => {
    if (totalCount === 0 && selectedRowKeys.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      const { items, scope } = await prepareExportItems()
      if (!items.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const result = await openEquipmentReportPrint({
        items,
        resolveZoneCategory: getZoneAndCategoryByBuilding,
        filterLabels: resolveExportFilterLabels(),
        scope,
        mode,
      })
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
        message.success(
          scope === 'selected'
            ? `Đang in ${result.count} thiết bị đã chọn`
            : `Đang in ${result.count} thiết bị`,
        )
      }
    } catch (error) {
      message.error(mode === 'pdf' ? 'Lỗi khi xuất PDF' : 'Lỗi khi in báo cáo')
      console.error(error)
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportPDF = () => runPrintOrPdf('pdf')
  const handlePrint = () => runPrintOrPdf('print')

  // Status helpers
  const getStatusIcon = (status) => {
    switch (status) {
      case 'active':
        return <CheckCircleOutlined style={{ color: '#52c41a' }} />
      case 'error':
        return <CloseCircleOutlined style={{ color: '#ff4d4f' }} />
      case 'inactive':
        return <WarningOutlined style={{ color: '#d9d9d9' }} />
      default:
        return <WarningOutlined />
    }
  }

  const getStatusLabel = (status) => getEquipmentStatusLabel(status)

  const getStatusColor = (status) => {
    const colors = {
      active: '#52c41a',
      inactive: '#d9d9d9',
      error: '#ff4d4f',
      maintenance: '#faad14',
      warranty: '#13c2c2',
    }
    return colors[status] || '#666'
  }

  // System Type Management
  const handleCreateSystemType = () => {
    setEditingSystemType(null)
    systemTypeForm.resetFields()
    setSystemTypeModalVisible(true)
  }

  const handleEditSystemType = (st) => {
    setEditingSystemType(st)
    systemTypeForm.setFieldsValue(st)
    setSystemTypeModalVisible(true)
  }

  const handleDeleteSystemType = async (id) => {
    try {
      await api.delete(`/system-types/${id}/`)
      message.success('Xóa hệ thống thành công')
      fetchSystemTypes()
    } catch (error) {
      message.error('Lỗi khi xóa hệ thống')
    }
  }

  const handleSaveSystemType = async () => {
    try {
      const values = await systemTypeForm.validateFields()
      if (editingSystemType) {
        await api.put(`/system-types/${editingSystemType.id}/`, values)
        message.success('Cập nhật hệ thống thành công')
      } else {
        await api.post('/system-types/', values)
        message.success('Tạo hệ thống mới thành công')
      }
      setSystemTypeModalVisible(false)
      setEditingSystemType(null)
      systemTypeForm.resetFields()
      fetchSystemTypes()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Có lỗi xảy ra')
    }
  }

  // Table columns
  const equipmentColumns = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      fixed: 'left',
      render: (_, __, index) => {
        const start = (pagination.current - 1) * pagination.pageSize
        return start + index + 1
      },
    },
    {
      title: 'Khu vực',
      key: 'zone',
      width: 150,
      sorter: (a, b) => {
        const getZoneName = (record) => {
          if (!record.building) return ''
          const findZoneForBuilding = (nodes, buildingId) => {
            if (!nodes || !Array.isArray(nodes)) return null
            for (const node of nodes) {
              if (node.building_type === 'zone' && node.children) {
                const buildingInZone = node.children.find(child => 
                  child.id === buildingId && child.building_type === 'building'
                )
                if (buildingInZone) return node.name
              }
              if (node.children) {
                const found = findZoneForBuilding(node.children, buildingId)
                if (found) return found
              }
            }
            return null
          }
          return findZoneForBuilding(buildingsTree, record.building) || ''
        }
        const zoneA = getZoneName(a)
        const zoneB = getZoneName(b)
        return zoneA.localeCompare(zoneB, 'vi')
      },
      render: (_, record) => {
        if (!record.building) return '-'
        
        // Tìm zone chứa building này trong buildingsTree
        const findZoneForBuilding = (nodes, buildingId) => {
          if (!nodes || !Array.isArray(nodes)) return null
          
          for (const node of nodes) {
            // Nếu node là zone và có children
            if (node.building_type === 'zone' && node.children) {
              // Kiểm tra xem building có trong children của zone này không
              const buildingInZone = node.children.find(child => 
                child.id === buildingId && child.building_type === 'building'
              )
              if (buildingInZone) {
                return node.name
              }
            }
            
            // Tiếp tục tìm trong children
            if (node.children) {
              const found = findZoneForBuilding(node.children, buildingId)
              if (found) return found
            }
          }
          
          return null
        }
        
        const zoneName = findZoneForBuilding(buildingsTree, record.building)
        return zoneName || '-'
      },
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 200,
      defaultSortOrder: 'ascend',
      sorter: (a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi')
      },
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 150,
      sorter: (a, b) => {
        const nameA = (a.system_type_name || '').toLowerCase()
        const nameB = (b.system_type_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi')
      },
    },
    {
      title: 'Tên thiết bị',
      dataIndex: 'name',
      key: 'name',
      width: 200,
      render: (text, record) => (
        <Space>
          {getStatusIcon(record.status)}
          <span style={{ fontWeight: 500 }}>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Model',
      dataIndex: 'model',
      key: 'model',
      width: 150,
    },
    {
      title: 'Số lượng',
      dataIndex: 'quantity',
      key: 'quantity',
      width: 100,
      render: (qty) => qty || 1,
    },
    {
      title: 'Kích thước',
      dataIndex: 'size',
      key: 'size',
      width: 120,
    },
    {
      title: 'Đường kính',
      dataIndex: 'diameter',
      key: 'diameter',
      width: 120,
    },
    {
      title: 'Tình trạng',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <Tag color={status === 'active' ? 'success' : status === 'error' ? 'error' : 'default'}>
          {getStatusLabel(status)}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      fixed: 'right',
      width: 80,
      render: (_, record) => (
        <Space>
          {canEdit && (
            <Tooltip title="Sửa">
              <Button
                type="link"
                icon={<EditOutlined />}
                onClick={() => handleEdit(record)}
              />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ]

  const tabBarExtraContent = {
    left:
      activeTab === 'system' && canCreate ? (
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={handleCreateSystemType}
          className="equipment-tab-bar-btn equipment-tab-add-btn equipment-tab-btn equipment-tab-btn-add-system btn-ripple"
        >
          Thêm hệ thống
        </Button>
      ) : null,
    right: (
      <Space size="small">
        <Button
          icon={<ReloadOutlined />}
          onClick={() => { fetchEquipment(true); fetchStats() }}
          size="small"
          title="Làm mới"
        />
        {activeTab === 'category' && (
          <>
            <Button
              icon={<PrinterOutlined />}
              onClick={handlePrint}
              loading={exportLoading}
              title={selectedRowKeys.length > 0 ? `In ${selectedRowKeys.length} thiết bị đã chọn` : 'In theo bộ lọc hiện tại'}
              className="page-pill-btn page-pill-btn-export btn-ripple"
            >
              In
            </Button>
            <Button
              icon={<FileExcelOutlined />}
              onClick={handleExportExcel}
              loading={exportLoading}
              title={selectedRowKeys.length > 0 ? `Xuất Excel ${selectedRowKeys.length} thiết bị đã chọn` : 'Xuất Excel theo bộ lọc hiện tại'}
              className="page-pill-btn page-pill-btn-export btn-ripple"
            >
              Xuất Excel
            </Button>
            <Button
              icon={<FilePdfOutlined />}
              onClick={handleExportPDF}
              loading={exportLoading}
              title={selectedRowKeys.length > 0 ? `Xuất PDF ${selectedRowKeys.length} thiết bị đã chọn` : 'Xuất PDF theo bộ lọc hiện tại (Lưu dưới dạng PDF)'}
              className="page-pill-btn page-pill-btn-export btn-ripple"
            >
              Xuất PDF
            </Button>
          </>
        )}
      </Space>
    ),
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Tabs */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs
          className="equipment-tabs equipment-page-tabs"
          activeKey={activeTab}
          onChange={(key) => {
            if (key === 'add') {
              handleCreate()
            } else if (key === 'filter') {
              setActiveTab('category')
              setFilterVisible(v => !v)
            } else {
              setActiveTab(key)
            }
          }}
          tabBarExtraContent={tabBarExtraContent}
          items={[
            ...(canCreate
              ? [{
                  key: 'add',
                  label: (
                    <div className="equipment-tab-btn equipment-tab-btn-add btn-ripple">
                      <PlusOutlined />
                      <span>Thêm thiết bị</span>
                    </div>
                  ),
                  children: <></>,
                }]
              : []),
            {
              key: 'category',
              label: (
                <div className="equipment-tab-btn equipment-tab-btn-category btn-ripple">
                  <ToolOutlined />
                  <span>Danh mục thiết bị</span>
                </div>
              ),
              children: (
                <>
                  {/* Statistics Cards by System Type */}
                  <Card
                    className="fade-in glass"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                    }}
                  >
                    <Row gutter={[12, 12]}>
                      {Object.entries(statsByCategory)
                        .sort((a, b) => b[1].total - a[1].total) // Sắp xếp theo số lượng giảm dần
                        .map(([category, stat], index) => {
                          // Mảng màu sắc cho các card
                          const colors = [
                            '#1890ff', // Xanh dương
                            '#52c41a', // Xanh lá
                            '#722ed1', // Tím
                            '#13c2c2', // Cyan
                            '#fa8c16', // Cam
                            '#eb2f96', // Hồng
                            '#2f54eb', // Xanh đậm
                            '#faad14', // Vàng
                          ]
                          const color = colors[index % colors.length]
                          
                          return (
                            <Col xs={12} sm={8} md={6} lg={4} key={category}>
                              <Card
                                className="fade-in card-hover"
                                size="small"
                                style={{
                                  textAlign: 'center',
                                  borderTop: `4px solid ${color}`,
                                  borderRadius: 16,
                                  background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
                                  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                                  transition: 'all 0.3s ease',
                                  cursor: 'pointer',
                                }}
                                bodyStyle={{ padding: '12px 16px' }}
                                onClick={() => handleStatsCardClick(category)}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.transform = 'translateY(-4px)'
                                  e.currentTarget.style.boxShadow = `0 8px 24px ${color}40`
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.transform = 'translateY(0)'
                                  e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                                }}
                              >
                                <div style={{ fontSize: 20, fontWeight: 'bold', color: color, marginBottom: 4 }}>
                                  {stat.total}
                                </div>
                                <div style={{ color: '#666', fontSize: 11 }}>
                                  {category}
                                </div>
                              </Card>
                            </Col>
                          )
                        })}
                      {Object.keys(statsByCategory).length === 0 && (
                        <Col span={24}>
                          <Empty 
                            description="Chưa có thiết bị nào" 
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            style={{ padding: '20px 0' }}
                          />
                        </Col>
                      )}
                    </Row>
                  </Card>

                  {/* Xóa đã chọn */}
                  {canDelete && selectedRowKeys.length > 0 && (
                    <div style={{ marginBottom: 16 }}>
                      <Popconfirm
                        title="Xác nhận xóa"
                        description={`Bạn có chắc chắn muốn xóa ${selectedRowKeys.length} thiết bị đã chọn?`}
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
                    </div>
                  )}

                  {filterVisible && (
                  <Card
                    size="small"
                    className="fade-in glass"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      backgroundColor: '#f5f5f5',
                    }}
                  >
                    <Row gutter={[12, 12]} align="middle">
                      <Col flex="1 1 0" style={{ minWidth: 200 }}>
                        <Input
                          placeholder="Tìm kiếm theo tên, model, serial number..."
                          prefix={<SearchOutlined />}
                          value={filters.search}
                          onChange={(e) => handleFilterChange('search', e.target.value)}
                          allowClear
                          size="large"
                        />
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 150 }}>
                        <Select
                          placeholder="Danh mục"
                          allowClear
                          value={filters.category}
                          onChange={(value) => handleFilterChange('category', value)}
                          style={{ width: '100%' }}
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getCategories(buildingsTree).map(category => (
                            <Select.Option key={category.id} value={category.id} label={category.name}>
                              {category.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 150 }}>
                        <Select
                          placeholder="Khu vực"
                          allowClear
                          value={filters.zone}
                          onChange={(value) => handleFilterChange('zone', value)}
                          style={{ width: '100%' }}
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {(filters.category ? getZonesByCategory(buildingsTree, filters.category) : getZones(buildingsTree)).map(zone => (
                            <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 150 }}>
                        <Select
                          mode="multiple"
                          placeholder="Công trình (chọn 1 hoặc nhiều)"
                          allowClear
                          value={Array.isArray(filters.building) ? filters.building : (filters.building ? [filters.building] : [])}
                          onChange={(value) => handleFilterChange('building', value)}
                          style={{ width: '100%' }}
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                          maxTagCount="responsive"
                        >
                          {getBuildingsForFilter().map(building => (
                            <Select.Option key={building.id} value={building.id} label={building.name}>
                              {building.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 150 }}>
                        <Select
                          mode="multiple"
                          placeholder="Hệ thống (chọn 1 hoặc nhiều)"
                          allowClear
                          value={Array.isArray(filters.system_type) ? filters.system_type : (filters.system_type ? [filters.system_type] : [])}
                          onChange={(value) => handleFilterChange('system_type', value)}
                          style={{ width: '100%' }}
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                          maxTagCount="responsive"
                        >
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id} label={st.name || st.code}>
                              {st.name || st.code}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 130 }}>
                        <Select
                          placeholder="Trạng thái"
                          allowClear
                          value={filters.status}
                          onChange={(value) => handleFilterChange('status', value)}
                          style={{ width: '100%' }}
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          <Select.Option value="active" label="Hoạt động">Hoạt động</Select.Option>
                          <Select.Option value="inactive" label="Ngừng">Ngừng</Select.Option>
                          <Select.Option value="error" label="Lỗi">Lỗi</Select.Option>
                          <Select.Option value="maintenance" label="Bảo trì">Bảo trì</Select.Option>
                          <Select.Option value="warranty" label="Còn bảo hành">Còn bảo hành</Select.Option>
                        </Select>
                      </Col>
                      <Col flex="0 0 auto">
                        <Button icon={<ReloadOutlined />} onClick={handleResetFilters}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}

                  {/* Nút "Xóa toàn bộ thiết bị" đã được ẩn theo yêu cầu */}
                  {/* {allEquipment.length > 0 && (
                      <Popconfirm
                        title="Xác nhận xóa toàn bộ thiết bị"
                        description={
                          <div>
                            <p style={{ marginBottom: 8, fontWeight: 600, color: '#ff4d4f' }}>
                              Cảnh báo: Hành động này không thể hoàn tác!
                            </p>
                            <p>Bạn có chắc chắn muốn xóa <strong>{totalCount}</strong> thiết bị (tất cả kết quả lọc)?</p>
                            <p style={{ marginTop: 8, fontSize: 12, color: '#999' }}>
                              Tất cả thiết bị sẽ bị xóa vĩnh viễn khỏi hệ thống.
                            </p>
                          </div>
                        }
                        onConfirm={handleDeleteAll}
                        okText="Xóa toàn bộ"
                        okType="danger"
                        cancelText="Hủy"
                        icon={<DeleteOutlined style={{ color: '#ff4d4f' }} />}
                      >
                        <Button
                          danger
                          icon={<DeleteOutlined />}
                          loading={loading}
                          disabled={totalCount === 0}
                        >
                          Xóa toàn bộ thiết bị
                        </Button>
                      </Popconfirm>
                    )} */}

                  {/* Table */}
                  <Table
                    columns={equipmentColumns}
                    dataSource={equipment}
                    rowKey="id"
                    loading={loading}
                    sticky={{ offsetHeader: 64 }}
                    rowSelection={{
                      selectedRowKeys,
                      onChange: (selectedKeys) => {
                        setSelectedRowKeys(selectedKeys)
                      },
                      onSelectAll: (selected, selectedRows, changeRows) => {
                        // Chỉ chọn các dòng trong trang hiện tại
                        if (selected) {
                          const currentPageIds = equipment.map(item => item.id)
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
                          const currentPageIds = equipment.map(item => item.id)
                          setSelectedRowKeys(prev => prev.filter(id => !currentPageIds.includes(id)))
                        }
                      },
                      getCheckboxProps: (record) => ({
                        name: record.name,
                      }),
                    }}
                    pagination={{
                      current: pagination.current,
                      pageSize: pagination.pageSize,
                      total: totalCount,
                      showSizeChanger: true,
                      showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} thiết bị`,
                      pageSizeOptions: ['10', '20', '50', '100'],
                      onChange: (page, pageSize) => {
                        setPagination({ current: page, pageSize })
                        fetchEquipment(true, page, pageSize)
                      },
                      onShowSizeChange: (current, size) => {
                        setPagination({ current: 1, pageSize: size })
                        fetchEquipment(true, 1, size)
                      },
                    }}
                    scroll={{ 
                      x: 1200, 
                    }}
                  />
                </>
              ),
            },
            {
              key: 'system',
              label: (
                <div className="equipment-tab-btn equipment-tab-btn-system btn-ripple">
                  <ToolOutlined />
                  <span>Hệ thống</span>
                </div>
              ),
              children: (
                <div>
                  {systemTypes.length > 0 ? (
                    <Table
                      dataSource={systemTypes}
                      rowKey="id"
                      sticky={{ offsetHeader: 64 }}
                      columns={[
                        {
                          title: 'Mã hệ thống',
                          dataIndex: 'code',
                          key: 'code',
                          width: 150,
                          render: (code) => <Tag color="purple">{code}</Tag>,
                        },
                        {
                          title: 'Tên hệ thống',
                          dataIndex: 'name',
                          key: 'name',
                          width: 200,
                        },
                        {
                          title: 'Mô tả',
                          dataIndex: 'description',
                          key: 'description',
                        },
                        {
                          title: 'Thao tác',
                          key: 'action',
                          width: 120,
                          fixed: 'right',
                          render: (_, record) => (
                            <Space>
                              {canEdit && (
                                <Tooltip title="Sửa">
                                  <Button
                                    type="link"
                                    icon={<EditOutlined />}
                                    onClick={() => handleEditSystemType(record)}
                                  />
                                </Tooltip>
                              )}
                              {canDelete && (
                                <Popconfirm
                                  title="Xác nhận xóa"
                                  description="Bạn có chắc chắn muốn xóa hệ thống này?"
                                  onConfirm={() => handleDeleteSystemType(record.id)}
                                  okText="Xóa"
                                  okType="danger"
                                >
                                  <Tooltip title="Xóa">
                                    <Button
                                      type="link"
                                      danger
                                      icon={<DeleteOutlined />}
                                    />
                                  </Tooltip>
                                </Popconfirm>
                              )}
                            </Space>
                          ),
                        },
                      ]}
                      pagination={false}
                    />
                  ) : (
                    <Empty description="Chưa có hệ thống nào" image={Empty.PRESENTED_IMAGE_SIMPLE}>
                      {canCreate && (
                        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateSystemType}>
                          Tạo hệ thống đầu tiên
                        </Button>
                      )}
                    </Empty>
                  )}
                </div>
              ),
            },
            {
              key: 'filter',
              label: (
                <div className={`equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}>
                  <FilterOutlined />
                  <span>Bộ lọc</span>
                  {(filters.search || filters.category || filters.zone || (filters.building && filters.building.length > 0) || (filters.system_type && filters.system_type.length > 0) || filters.status) && (
                    <Badge dot style={{ backgroundColor: '#ff4d4f' }} />
                  )}
                </div>
              ),
              children: <></>,
            },
          ]}
        />
      </Card>

      {/* Equipment Drawer */}
      <Drawer
        title={
          <Space>
            <ToolOutlined style={{ color: '#667eea' }} />
            <span>{editingEquipment ? 'Sửa thiết bị' : 'Thêm thiết bị mới'}</span>
          </Space>
        }
        open={modalVisible}
        onClose={closeEquipmentDrawer}
        width="min(700px, 96vw)"
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={closeEquipmentDrawer}>Đóng</Button>
            {!editingEquipment && (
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
        <Form form={form} layout="vertical" onFinish={(values) => handleSubmit(values)}>
          <Form.Item
            name="category"
            label="Danh mục"
            rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
          >
            <Select
              key={`category-select-${editingEquipment?.id || 'new'}-${selectedCategoryInModal || 'null'}`}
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
              key={`zone-select-${editingEquipment?.id || 'new'}-${selectedZoneInModal || 'null'}-${selectedCategoryInModal || 'null'}`}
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
                fetchBuildingSystemTypes(value)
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
            rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
          >
            <Select
              placeholder={selectedBuildingInModal ? "Chọn hệ thống" : "Vui lòng chọn công trình trước"}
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
            name="name"
            label="Tên thiết bị"
            rules={[{ required: true, message: 'Vui lòng nhập tên thiết bị' }]}
          >
            <Input placeholder="VD: Camera 1" />
          </Form.Item>

          <Form.Item name="model" label="Model">
            <Input placeholder="VD: CAMERA-MODEL-001" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="quantity" label="Số lượng" initialValue={1}>
                <InputNumber min={1} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="size" label="Kích thước">
                <Input placeholder="VD: 100x100mm" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="diameter" label="Đường kính">
                <Input placeholder="VD: 50mm" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="status" label="Tình trạng hoạt động" initialValue="active">
            <Select>
              <Select.Option value="active">Hoạt động</Select.Option>
              <Select.Option value="inactive">Ngừng</Select.Option>
              <Select.Option value="error">Lỗi</Select.Option>
              <Select.Option value="maintenance">Bảo trì</Select.Option>
              <Select.Option value="warranty">Còn bảo hành</Select.Option>
            </Select>
          </Form.Item>

          <Form.Item name="notes" label="Ghi chú">
            <TextArea rows={3} placeholder="Ghi chú về thiết bị..." />
          </Form.Item>
        </Form>
      </Drawer>

      {/* System Type Drawer */}
      <Drawer
        title={
          <Space>
            <ToolOutlined style={{ color: '#722ed1' }} />
            <span>{editingSystemType ? 'Sửa hệ thống' : 'Thêm hệ thống mới'}</span>
          </Space>
        }
        open={systemTypeModalVisible}
        onClose={() => {
          setSystemTypeModalVisible(false)
          setEditingSystemType(null)
          systemTypeForm.resetFields()
        }}
        width="min(600px, 96vw)"
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setSystemTypeModalVisible(false)
                setEditingSystemType(null)
                systemTypeForm.resetFields()
              }}
            >
              Đóng
            </Button>
            <Button type="primary" onClick={handleSaveSystemType}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Form form={systemTypeForm} layout="vertical">
          <Form.Item
            name="code"
            label="Mã hệ thống"
            rules={[{ required: true, message: 'Vui lòng nhập mã hệ thống' }]}
          >
            <Input placeholder="VD: camera, alarm..." />
          </Form.Item>
          <Form.Item
            name="name"
            label="Tên hệ thống"
            rules={[{ required: true, message: 'Vui lòng nhập tên hệ thống' }]}
          >
            <Input placeholder="VD: Camera, Báo động..." />
          </Form.Item>
          <Form.Item name="description" label="Mô tả">
            <TextArea rows={3} placeholder="Mô tả về hệ thống..." />
          </Form.Item>
        </Form>
      </Drawer>
    </div>
  )
}

export default Equipment
