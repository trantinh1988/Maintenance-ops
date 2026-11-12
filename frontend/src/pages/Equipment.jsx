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
  Badge,
  Tooltip,
  Popconfirm,
  Empty,
  Tabs,
  Table,
  Pagination,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ToolOutlined,
  FilterOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  WarningOutlined,
  AppstoreOutlined,
  ApartmentOutlined,
  HomeOutlined,
  ExclamationCircleOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { findCategoryForBuilding, findZoneForBuilding, getCategories, getZones, getZonesByCategory, getBuildingsByZone, getBuildingsByCategory } from './Maintenance/utils'
import { BulkBar, ExportMenu, ReloadButton, RowActions, StatCards, StatusTag, TabLabel } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import { useAuthStore } from '../store/authStore'
import { hasPermission } from '../utils/permissions'
import { buildCoverageTable, getEquipmentStatusLabel } from './equipment/equipmentReportData'
import { openEquipmentReportPrint } from './equipment/equipmentReportHtml'
import { exportEquipmentExcel } from './equipment/equipmentReportExcel'
import {
  buildActiveFilterTags,
  buildStatsStripItems,
  countActiveFilters,
} from './equipment/equipmentFilterHelpers'
import {
  EquipmentFilterBar,
  EquipmentFilterPanel,
  EquipmentStatsStrip,
  EquipmentDetailModal,
} from './equipment/components'
import useIsMobile from '../hooks/useIsMobile'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import EquipmentMobileList from './equipment/components/mobile/EquipmentMobileList'
import SystemTypesMobileList from './equipment/components/mobile/SystemTypesMobileList'
import EquipmentCoverageMatrix from './equipment/components/EquipmentCoverageMatrix'
import useEquipmentCoverage from './equipment/useEquipmentCoverage'
import './Maintenance/maintenance.css'
import './equipment/equipment.css'

const { TextArea } = Input

const Equipment = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('equipment')
  // Danh mục hệ thống kỹ thuật dùng chung cho Công trình và Thiết bị — khớp backend write_modules
  const authUser = useAuthStore((state) => state.user)
  const canManageSystemTypes = canEdit || hasPermission(authUser, 'buildings', 'edit')
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [equipment, setEquipment] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [allBuildings, setAllBuildings] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [editingEquipment, setEditingEquipment] = useState(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailEquipment, setDetailEquipment] = useState(null)
  const [exportLoading, setExportLoading] = useState(false)
  const [activeTab, setActiveTab] = useState('category')
  const [systemTypeModalVisible, setSystemTypeModalVisible] = useState(false)
  const [editingSystemType, setEditingSystemType] = useState(null)
  const [selectedZoneInModal, setSelectedZoneInModal] = useState(null)
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)
  const [selectedBuildingInModal, setSelectedBuildingInModal] = useState(null)
  const [buildingSystemTypes, setBuildingSystemTypes] = useState([])
  const [maintenanceSystemTypes, setMaintenanceSystemTypes] = useState([]) // Hệ thống đang bảo trì theo công trình
  // ?building=&system_type= (từ Dashboard công trình / Chi tiết hệ thống) → lọc sẵn
  const [filters, setFilters] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const b = Number(params.get('building'))
    const st = Number(params.get('system_type'))
    return {
      category: null,
      zone: null,
      building: Number.isFinite(b) && b > 0 ? [b] : [], // Cho phép chọn nhiều công trình
      system_type: Number.isFinite(st) && st > 0 ? [st] : [], // Cho phép chọn nhiều hệ thống
      status: null,
      search: '',
    }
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
  const [filterVisible, setFilterVisible] = useState(() => new URLSearchParams(window.location.search).has('building'))
  const coverage = useEquipmentCoverage()
  const [coverageView, setCoverageView] = useState('all')

  useEffect(() => {
    fetchEquipment(true)
    fetchStats()
    fetchBuildingsTree()
    fetchAllBuildings()
    fetchSystemTypes()
  }, [])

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
  const fetchAllForExport = async (overrideParams = null) => {
    const params = overrideParams || buildFilterParams()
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

  // Sau thêm / sửa / xóa: danh sách, thống kê theo hệ thống và ma trận độ phủ cùng tải lại
  const refreshAfterChange = () => {
    fetchEquipment()
    fetchStats()
    coverage.reload()
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/equipment/${id}/`)
      message.success('Xóa thành công')
      setSelectedRowKeys(prev => prev.filter(key => key !== id))
      refreshAfterChange()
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
      // allSettled: một phiếu lỗi không che mất các phiếu đã xóa thành công
      const results = await Promise.allSettled(
        selectedRowKeys.map((id) => api.delete(`/equipment/${id}/`))
      )
      const failedIds = selectedRowKeys.filter((_, i) => results[i].status === 'rejected')
      const deleted = selectedRowKeys.length - failedIds.length
      if (failedIds.length === 0) {
        message.success(`Đã xóa thành công ${deleted} thiết bị`)
      } else {
        message.warning(`Đã xóa ${deleted} thiết bị, ${failedIds.length} thiết bị xóa không thành công`)
      }
      setSelectedRowKeys(failedIds)
      refreshAfterChange()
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

  const resolveZoneName = (record) => {
    if (record?.zone_name) return record.zone_name
    const buildingId = record?.building || record?.building_id
    if (!buildingId || !buildingsTree?.length) return null
    const walk = (nodes) => {
      if (!Array.isArray(nodes)) return null
      for (const node of nodes) {
        if (node.building_type === 'zone' && node.children) {
          if (node.children.some((c) => c.id === buildingId && c.building_type === 'building')) {
            return node.name
          }
        }
        if (node.children) {
          const found = walk(node.children)
          if (found) return found
        }
      }
      return null
    }
    return walk(buildingsTree)
  }

  const openEquipmentDetail = (record) => {
    if (!record) return
    setDetailEquipment({
      ...record,
      zone_name: resolveZoneName(record) || record.zone_name || null,
    })
    setDetailOpen(true)
  }

  const closeEquipmentDetail = () => {
    setDetailOpen(false)
    setDetailEquipment(null)
  }

  const handleEditFromDetail = async (record) => {
    closeEquipmentDetail()
    await handleEdit(record)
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
        refreshAfterChange()
        return
      }

      closeEquipmentDrawer()
      refreshAfterChange()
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

  /** Tab "Theo công trình": xuất các công trình đã chọn (bảng công trình × hệ thống + danh sách thiết bị). */
  const handleCoverageExport = async (mode, rows, systems) => {
    if (!rows?.length) return
    try {
      setExportLoading(true)
      const ids = rows.map((r) => r.building_id)
      const items = []
      // Chia lô để URL không quá dài khi chọn nhiều công trình
      for (let i = 0; i < ids.length; i += 50) {
        items.push(...(await fetchAllForExport({ building_ids: ids.slice(i, i + 50).join(',') })))
      }
      const args = {
        items,
        resolveZoneCategory: getZoneAndCategoryByBuilding,
        filterLabels: { buildings: rows.map((r) => r.building_name) },
        scope: 'buildings',
        coverage: buildCoverageTable(rows, systems),
      }
      const result = mode === 'excel'
        ? await exportEquipmentExcel(args)
        : await openEquipmentReportPrint({ ...args, mode })
      if (!result.ok) {
        if (result.reason === 'popup_blocked') {
          message.error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép pop-up rồi thử lại.')
        } else {
          message.warning('Không có dữ liệu để xuất')
        }
        return
      }
      if (mode === 'excel') {
        message.success(`Đã xuất Excel ${rows.length} công trình (${result.count} dòng thiết bị)`)
      } else if (mode === 'pdf') {
        message.success('Đã mở hộp thoại in — chọn “Lưu dưới dạng PDF” để xuất file PDF')
      }
    } catch (error) {
      message.error(mode === 'excel' ? 'Lỗi khi xuất file Excel' : 'Lỗi khi xuất PDF')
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
        return <CheckCircleOutlined style={{ color: 'var(--c-tx-52c41a)' }} />
      case 'error':
        return <CloseCircleOutlined style={{ color: '#ff4d4f' }} />
      case 'inactive':
        return <WarningOutlined style={{ color: '#d9d9d9' }} />
      default:
        return <WarningOutlined />
    }
  }

  const getStatusLabel = (status) => getEquipmentStatusLabel(status)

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
      message.error({
        content: error?.response?.data?.detail || 'Lỗi khi xóa hệ thống',
        duration: 6,
      })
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
      render: (text, record) => (
        <Button
          type="link"
          style={{ padding: 0, height: 'auto' }}
          onClick={(e) => {
            e.stopPropagation()
            openEquipmentDetail(record)
          }}
        >
          {text || '—'}
        </Button>
      ),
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
        <StatusTag tone={status === 'active' ? 'success' : status === 'error' ? 'danger' : 'neutral'}>
          {getStatusLabel(status)}
        </StatusTag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      fixed: 'right',
      width: 72,
      align: 'right',
      render: (_, record) => (
        <RowActions
          actions={[
            { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => handleEdit(record) },
          ]}
        />
      ),
    },
  ]

  const exportScope = selectedRowKeys.length > 0 ? `${selectedRowKeys.length} thiết bị đã chọn` : 'theo bộ lọc'
  const tabBarExtraContent = {
    // Nút chính bên trái (trước các tab), tiện ích bên phải — cùng quy ước toàn app
    left:
      activeTab === 'category' && canCreate && !isMobile ? (
        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate} style={{ marginRight: 12 }}>
          Thêm thiết bị
        </Button>
      ) : activeTab === 'system' && canManageSystemTypes && !isMobile ? (
        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateSystemType} style={{ marginRight: 12 }}>
          Thêm hệ thống
        </Button>
      ) : null,
    right: (
      <Space size="small">
        <ReloadButton onClick={() => { fetchEquipment(true); fetchStats(); coverage.reload() }} />
        {activeTab === 'category' && (
          <ExportMenu
            loading={exportLoading}
            items={[
              { key: 'excel', label: `Xuất Excel (${exportScope})`, onClick: handleExportExcel },
              { key: 'pdf', label: `Xuất PDF (${exportScope})`, onClick: handleExportPDF },
              { key: 'print', label: `In (${exportScope})`, onClick: handlePrint },
            ]}
          />
        )}
      </Space>
    ),
  }

  const filterCategories = getCategories(buildingsTree)
  const filterZones = filters.category
    ? getZonesByCategory(buildingsTree, filters.category)
    : getZones(buildingsTree)
  const filterBuildings = getBuildingsForFilter()
  const activeFilterCount = countActiveFilters(filters)
  const activeFilterTags = buildActiveFilterTags(filters, {
    categories: filterCategories,
    zones: filterZones,
    buildings: filterBuildings,
    systemTypes,
  })
  const statsStripItems = buildStatsStripItems(statsByCategory)

  const cov = coverage.data?.summary
  const equipmentCards = [
    {
      key: 'qty',
      label: 'Tổng thiết bị',
      value: cov ? cov.qty.toLocaleString('vi-VN') : null,
      tone: 'neutral',
      icon: <ToolOutlined />,
      hint: cov ? `${cov.rows.toLocaleString('vi-VN')} dòng khai báo` : null,
    },
    {
      key: 'buildings',
      label: 'Công trình đã khai báo',
      value: cov ? `${cov.buildings_with_equipment}` : null,
      tone: 'info',
      icon: <HomeOutlined />,
      hint: cov ? `${cov.buildings_tracked} công trình có HĐ bảo trì` : null,
    },
    {
      key: 'missing',
      label: 'Hệ thống có HĐ thiếu thiết bị',
      value: cov?.missing_pairs,
      tone: cov?.missing_pairs ? 'danger' : 'neutral',
      icon: <ExclamationCircleOutlined />,
      hint: cov ? `${cov.missing_buildings} công trình — bấm để xem` : null,
    },
    {
      key: 'attention',
      label: 'Lỗi / đang bảo trì',
      value: cov?.attention_qty,
      tone: cov?.attention_qty ? 'warning' : 'neutral',
      icon: <WarningOutlined />,
      hint: cov ? `Lỗi ${cov.by_status.error} · Bảo trì ${cov.by_status.maintenance}` : null,
    },
    {
      key: 'warranty',
      label: 'Còn bảo hành',
      value: cov?.by_status?.warranty,
      tone: 'neutral',
      icon: <SafetyCertificateOutlined />,
    },
  ]

  const handleEquipmentCardClick = (key) => {
    if (key === 'missing') {
      setCoverageView('missing')
      setActiveTab('coverage')
      return
    }
    if (key === 'buildings') {
      setCoverageView('all')
      setActiveTab('coverage')
      return
    }
    const status = key === 'attention' ? 'error' : key === 'warranty' ? 'warranty' : null
    setActiveTab('category')
    setFilters((prev) => ({ ...prev, status }))
    if (status) setFilterVisible(true)
  }

  // Bấm ô ma trận → danh sách thiết bị của công trình (+ hệ thống)
  function openCoverageCell(row, system) {
    setFilters((prev) => ({
      ...prev,
      category: row.category_id ?? null,
      zone: row.zone_id ?? null,
      building: [row.building_id],
      system_type: system ? [system.id] : [],
      status: null,
      search: '',
    }))
    setFilterVisible(true)
    setActiveTab('category')
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Tabs */}
      <Card className="fade-in">
        <StatCards
          className="eq-stats"
          loading={coverage.loading && !coverage.data}
          items={equipmentCards}
          onItemClick={handleEquipmentCardClick}
        />
        <Tabs
          className="equipment-tabs equipment-page-tabs"
          activeKey={activeTab}
          onChange={setActiveTab}
          tabBarExtraContent={tabBarExtraContent}
          items={[
            {
              key: 'category',
              label: <TabLabel icon={<AppstoreOutlined />} label="Danh sách thiết bị" count={totalCount} />,
              children: isMobile ? (
                <div className="equipment-list-layout">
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
                      <Input
                        allowClear
                        className="mnt-m-search"
                        placeholder="Tìm tên / model / serial..."
                        value={filters.search || ''}
                        onChange={(e) => handleFilterChange('search', e.target.value)}
                      />
                      <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                        <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                          Lọc
                        </Button>
                      </Badge>
                    </div>
                  </div>

                  {canDelete && (
                    <BulkBar count={selectedRowKeys.length} onClear={() => setSelectedRowKeys([])}>
                      <Popconfirm
                        title="Xác nhận xóa"
                        description={`Xóa ${selectedRowKeys.length} thiết bị đã chọn?`}
                        onConfirm={handleDeleteSelected}
                        okText="Xóa"
                        okType="danger"
                      >
                        <Button danger size="small" icon={<DeleteOutlined />} loading={loading}>
                          Xóa
                        </Button>
                      </Popconfirm>
                    </BulkBar>
                  )}

                  <EquipmentStatsStrip items={statsStripItems} onChipClick={handleStatsCardClick} />

                  <MaintenanceFilterDrawer
                    open={filterOpen}
                    onClose={() => setFilterOpen(false)}
                    activeCount={activeFilterCount}
                    onClear={handleResetFilters}
                  >
                    <div className="mnt-m-filter-field">
                      <label>Danh mục</label>
                      <Select
                        allowClear
                        placeholder="Tất cả danh mục"
                        style={{ width: '100%' }}
                        value={filters.category}
                        onChange={(v) => handleFilterChange('category', v)}
                        options={[
                          { value: 'all', label: 'Tất cả' },
                          ...filterCategories.map((c) => ({ value: c.id, label: c.name })),
                        ]}
                      />
                    </div>
                    <div className="mnt-m-filter-field">
                      <label>Khu vực</label>
                      <Select
                        allowClear
                        placeholder="Tất cả khu vực"
                        style={{ width: '100%' }}
                        value={filters.zone}
                        onChange={(v) => handleFilterChange('zone', v)}
                        options={[
                          { value: 'all', label: 'Tất cả' },
                          ...filterZones.map((z) => ({ value: z.id, label: z.name })),
                        ]}
                      />
                    </div>
                    <div className="mnt-m-filter-field">
                      <label>Công trình</label>
                      <Select
                        mode="multiple"
                        allowClear
                        placeholder="Chọn công trình"
                        style={{ width: '100%' }}
                        value={Array.isArray(filters.building) ? filters.building : []}
                        onChange={(v) => handleFilterChange('building', v)}
                        maxTagCount="responsive"
                        options={filterBuildings.map((b) => ({ value: b.id, label: b.name }))}
                      />
                    </div>
                    <div className="mnt-m-filter-field">
                      <label>Hệ thống</label>
                      <Select
                        mode="multiple"
                        allowClear
                        placeholder="Chọn hệ thống"
                        style={{ width: '100%' }}
                        value={Array.isArray(filters.system_type) ? filters.system_type : []}
                        onChange={(v) => handleFilterChange('system_type', v)}
                        maxTagCount="responsive"
                        options={systemTypes.map((st) => ({ value: st.id, label: st.name }))}
                      />
                    </div>
                    <div className="mnt-m-filter-field">
                      <label>Trạng thái</label>
                      <Select
                        allowClear
                        placeholder="Tất cả trạng thái"
                        style={{ width: '100%' }}
                        value={filters.status}
                        onChange={(v) => handleFilterChange('status', v)}
                        options={[
                          { value: 'all', label: 'Tất cả' },
                          { value: 'active', label: 'Hoạt động' },
                          { value: 'inactive', label: 'Ngừng' },
                          { value: 'error', label: 'Lỗi' },
                          { value: 'maintenance', label: 'Bảo trì' },
                          { value: 'warranty', label: 'Bảo hành' },
                        ]}
                      />
                    </div>
                  </MaintenanceFilterDrawer>

                  <EquipmentMobileList
                    items={equipment}
                    loading={loading}
                    buildingsTree={buildingsTree}
                    selectedRowKeys={selectedRowKeys}
                    setSelectedRowKeys={setSelectedRowKeys}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    onOpenDetail={openEquipmentDetail}
                    onEdit={handleEdit}
                  />

                  {totalCount > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                      <Pagination
                        size="small"
                        current={pagination.current}
                        pageSize={pagination.pageSize}
                        total={totalCount}
                        showSizeChanger
                        pageSizeOptions={['10', '20', '50', '100']}
                        onChange={(page, pageSize) => {
                          setPagination({ current: page, pageSize })
                          fetchEquipment(true, page, pageSize)
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="equipment-list-layout">
                  <EquipmentFilterBar
                    searchValue={filters.search}
                    onSearchChange={(value) => handleFilterChange('search', value)}
                    filterVisible={filterVisible}
                    onToggleFilter={() => setFilterVisible((v) => !v)}
                    activeFilterCount={activeFilterCount}
                    onResetFilters={handleResetFilters}
                  />

                  {canDelete && (
                    <BulkBar count={selectedRowKeys.length} onClear={() => setSelectedRowKeys([])}>
                      <Popconfirm
                        title={`Xóa ${selectedRowKeys.length} thiết bị đã chọn?`}
                        onConfirm={handleDeleteSelected}
                        okText="Xóa"
                        okButtonProps={{ danger: true }}
                      >
                        <Button danger size="small" icon={<DeleteOutlined />} loading={loading}>
                          Xóa
                        </Button>
                      </Popconfirm>
                    </BulkBar>
                  )}

                  <EquipmentFilterPanel
                    visible={filterVisible}
                    filters={filters}
                    categories={filterCategories}
                    zones={filterZones}
                    buildings={filterBuildings}
                    systemTypes={systemTypes}
                    activeTags={activeFilterTags}
                    onFilterChange={handleFilterChange}
                    onResetFilters={handleResetFilters}
                    onClearTag={(tag) => handleFilterChange(tag.clearKey, tag.clearValue)}
                  />

                  <EquipmentStatsStrip
                    items={statsStripItems}
                    onChipClick={handleStatsCardClick}
                  />

                  <Table
                    columns={equipmentColumns}
                    dataSource={equipment}
                    rowKey="id"
                    loading={loading}
                    sticky={{ offsetHeader: 64 }}
                    onRow={(record) => ({
                      onClick: () => openEquipmentDetail(record),
                      style: { cursor: 'pointer' },
                    })}
                    rowSelection={{
                      selectedRowKeys,
                      onChange: (selectedKeys) => {
                        setSelectedRowKeys(selectedKeys)
                      },
                      onSelectAll: (selected) => {
                        // Chỉ chọn các dòng trong trang hiện tại
                        if (selected) {
                          const currentPageIds = equipment.map((item) => item.id)
                          setSelectedRowKeys((prev) => {
                            const newKeys = [...prev]
                            currentPageIds.forEach((id) => {
                              if (!newKeys.includes(id)) {
                                newKeys.push(id)
                              }
                            })
                            return newKeys
                          })
                        } else {
                          const currentPageIds = equipment.map((item) => item.id)
                          setSelectedRowKeys((prev) =>
                            prev.filter((id) => !currentPageIds.includes(id)),
                          )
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
                </div>
              ),
            },
            {
              key: 'coverage',
              label: (
                <TabLabel
                  icon={<ApartmentOutlined />}
                  label="Theo công trình"
                  count={coverage.data?.summary?.missing_buildings || null}
                  tone="danger"
                />
              ),
              children: (
                <EquipmentCoverageMatrix
                  key={coverageView}
                  data={coverage.data}
                  loading={coverage.loading}
                  initialView={coverageView}
                  onOpenCell={openCoverageCell}
                  onExport={handleCoverageExport}
                  exporting={exportLoading}
                />
              ),
            },
            {
              key: 'system',
              label: <TabLabel icon={<ToolOutlined />} label="Hệ thống" count={systemTypes.length} />,
              children: isMobile ? (
                <>
                  <div className="mnt-m-toolbar">
                    <div className="mnt-m-toolbar-row">
                      {canManageSystemTypes && (
                        <Tooltip title="Thêm">
                          <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={handleCreateSystemType}
                            className="mnt-m-btn-icon mnt-m-btn-add"
                            aria-label="Thêm"
                          />
                        </Tooltip>
                      )}
                    </div>
                  </div>
                  <SystemTypesMobileList
                    items={systemTypes}
                    canEdit={canManageSystemTypes}
                    canDelete={canManageSystemTypes}
                    canCreate={canManageSystemTypes}
                    onEdit={handleEditSystemType}
                    onDelete={handleDeleteSystemType}
                    onCreate={handleCreateSystemType}
                  />
                </>
              ) : (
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
                              {canManageSystemTypes && (
                                <Tooltip title="Sửa">
                                  <Button
                                    type="link"
                                    icon={<EditOutlined />}
                                    onClick={() => handleEditSystemType(record)}
                                  />
                                </Tooltip>
                              )}
                              {canManageSystemTypes && (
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
                      {canManageSystemTypes && (
                        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateSystemType}>
                          Tạo hệ thống đầu tiên
                        </Button>
                      )}
                    </Empty>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <EquipmentDetailModal
        open={detailOpen}
        equipment={detailEquipment}
        onClose={closeEquipmentDetail}
        canEdit={canEdit}
        onEdit={handleEditFromDetail}
      />

      {/* Equipment Drawer */}
      <Drawer
        className="mnt-form-drawer"
        title={
          <Space>
            <ToolOutlined style={{ color: '#1677ff' }} />
            <span>{editingEquipment ? 'Sửa thiết bị' : 'Thêm thiết bị mới'}</span>
          </Space>
        }
        open={modalVisible}
        onClose={closeEquipmentDrawer}
        width={isMobile ? '100%' : 'min(700px, 96vw)'}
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

          <Row gutter={16} className="mnt-form-drawer-row">
            <Col xs={24} sm={8}>
              <Form.Item name="quantity" label="Số lượng" initialValue={1}>
                <InputNumber min={1} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="size" label="Kích thước">
                <Input placeholder="VD: 100x100mm" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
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
        width={isMobile ? '100%' : 'min(600px, 96vw)'}
        destroyOnClose
        className="mnt-form-drawer"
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
