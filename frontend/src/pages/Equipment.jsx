import { useEffect, useState } from 'react'
import { 
  Card, 
  Button, 
  Space, 
  Tag, 
  Modal, 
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
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { findCategoryForBuilding, findZoneForBuilding, getCategories as getCategoriesUtil } from './Maintenance/utils'

const { TextArea } = Input

const Equipment = () => {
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
  const [selectedRowKeys, setSelectedRowKeys] = useState([])
  const [filterVisible, setFilterVisible] = useState(false)

  useEffect(() => {
    fetchEquipment(true)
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
    fetchEquipment()
    // Reset pagination when filters change
    setPagination(prev => ({ current: 1, pageSize: prev.pageSize }))
  }, [filters])

  // Paginate data when pagination or allEquipment changes
  useEffect(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    const end = start + pagination.pageSize
    setEquipment(allEquipment.slice(start, end))
  }, [pagination, allEquipment])

  const fetchEquipment = async (showLoading = true) => {
    try {
      if (showLoading) setLoading(true)
      const params = {}
      // Lọc server-side để giảm tải (tránh kéo toàn bộ rồi filter client-side)
      if (filters.status) params.status = filters.status
      if (filters.search) params.search = filters.search

      // building_ids: gom từ category/zone/building (multi-select)
      const buildingIdsSet = new Set()
      if (filters.category) {
        try {
          const categoryZones = getZonesByCategory(filters.category).map(z => z.id)
          categoryZones.forEach(zoneId => {
            const buildings = getBuildingsByZone(zoneId)
            buildings.forEach(b => buildingIdsSet.add(b.id))
          })
        } catch (_) {}
      }
      if (filters.zone) {
        try {
          const zoneBuildings = getBuildingsByZone(filters.zone)
          zoneBuildings.forEach(b => buildingIdsSet.add(b.id))
        } catch (_) {}
      }
      if (filters.building && filters.building.length > 0) {
        const buildingIds = Array.isArray(filters.building) ? filters.building : [filters.building]
        buildingIds.forEach(id => buildingIdsSet.add(id))
      }
      if (buildingIdsSet.size > 0) {
        params.building_ids = Array.from(buildingIdsSet).join(',')
      }

      // system_type_ids: multi-select
      if (filters.system_type && filters.system_type.length > 0) {
        const systemTypeIds = Array.isArray(filters.system_type) ? filters.system_type : [filters.system_type]
        params.system_type_ids = systemTypeIds.join(',')
      }
      
      // Fetch tất cả pages để lấy đầy đủ danh sách thiết bị
      let allEquipmentData = []
      let page = 1
      let hasMore = true
      
      while (hasMore) {
        const response = await api.get('/equipment/', {
          params: { ...params, page, page_size: 1000 }
        })
        
        // Kiểm tra pagination từ response.data trực tiếp
        const responseData = response.data
        let pageEquipment = []
        
        if (Array.isArray(responseData)) {
          // Non-paginated: trả về array trực tiếp
          pageEquipment = responseData
          hasMore = false
        } else if (responseData?.results && Array.isArray(responseData.results)) {
          // Paginated: lấy từ results
          pageEquipment = responseData.results
          // Kiểm tra xem còn page tiếp theo không
          hasMore = !!responseData.next
          if (hasMore) {
            page++
          }
        } else {
          // Fallback: dùng getResponseData
          pageEquipment = getResponseData(response)
          if (!Array.isArray(pageEquipment)) {
            pageEquipment = []
          }
          hasMore = false
        }
        
        if (pageEquipment.length > 0) {
          allEquipmentData = [...allEquipmentData, ...pageEquipment]
        }
        
        // Safety check: dừng nếu đã fetch quá nhiều pages hoặc không có thêm dữ liệu
        if (page > 100 || pageEquipment.length === 0) {
          if (page > 100) {
            console.warn('[Equipment] Stopped fetching after 100 pages')
          }
          hasMore = false
        }
      }
      
      console.log('[Equipment] Fetched equipment:', allEquipmentData.length, 'total items')
      
      let data = allEquipmentData
      
      // Filter by category if selected
      if (filters.category) {
        const categoryZones = getZonesByCategory(filters.category).map(z => z.id)
        const categoryBuildings = []
        categoryZones.forEach(zoneId => {
          const buildings = getBuildingsByZone(zoneId)
          categoryBuildings.push(...buildings.map(b => b.id))
        })
        data = data.filter(item => categoryBuildings.includes(item.building))
      }
      
      // Filter by zone if selected
      if (filters.zone) {
        const zoneBuildings = getBuildingsByZone(filters.zone).map(b => b.id)
        data = data.filter(item => zoneBuildings.includes(item.building))
      }
      
      // Filter by building (có thể chọn nhiều)
      if (filters.building && filters.building.length > 0) {
        const buildingIds = Array.isArray(filters.building) ? filters.building : [filters.building]
        data = data.filter(item => buildingIds.includes(item.building || item.building_id))
      }
      
      // Filter by system_type (có thể chọn nhiều)
      if (filters.system_type && filters.system_type.length > 0) {
        const systemTypeIds = Array.isArray(filters.system_type) ? filters.system_type : [filters.system_type]
        data = data.filter(item => systemTypeIds.includes(item.system_type || item.system_type_id))
      }
      
      // Mặc định sắp xếp theo tên công trình (A-Z)
      data = [...data].sort((a, b) => {
        const nameA = (a.building_name || '').toLowerCase()
        const nameB = (b.building_name || '').toLowerCase()
        return nameA.localeCompare(nameB, 'vi')
      })
      
      setAllEquipment(data)
    } catch (error) {
      message.error('Lỗi khi tải danh sách thiết bị')
      setAllEquipment([])
    } finally {
      setLoading(false)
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
    if (!category || !category.children) return []
    return category.children.filter(child => child.building_type === 'zone')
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
      const categories = getCategories()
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
      const zones = getZonesByCategory(finalCategoryId)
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
      // Xóa từng thiết bị một
      const deletePromises = allEquipment.map(item => 
        api.delete(`/equipment/${item.id}/`)
      )
      await Promise.all(deletePromises)
      message.success(`Đã xóa thành công ${allEquipment.length} thiết bị`)
      fetchEquipment()
    } catch (error) {
      message.error('Lỗi khi xóa thiết bị')
      console.error(error)
    } finally {
      setLoading(false)
    }
  }

  const handleSubmit = async (values) => {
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
      setModalVisible(false)
      setEditingEquipment(null)
      setSelectedZoneInModal(null)
      setSelectedCategoryInModal(null)
      setSelectedBuildingInModal(null)
      setBuildingSystemTypes([])
      form.resetFields()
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
      return { ...prev, [key]: normalized }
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
      return getBuildingsByZone(filters.zone)
    }
    if (filters.category) {
      const categoryZones = getZonesByCategory(filters.category).map(z => z.id)
      const buildings = []
      categoryZones.forEach(zoneId => {
        buildings.push(...getBuildingsByZone(zoneId))
      })
      return buildings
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

  // Statistics by category (system type)
  const getStatsByCategory = () => {
    const stats = {}
    allEquipment.forEach(item => {
      const category = item.system_type_name || 'Khác'
      const quantity = item.quantity || 1 // Lấy số lượng từ cột quantity, mặc định là 1
      
      if (!stats[category]) {
        stats[category] = {
          total: 0,
          active: 0,
          inactive: 0,
          error: 0,
        }
      }
      // Cộng số lượng thay vì chỉ đếm số dòng
      stats[category].total += quantity
      if (item.status === 'active') stats[category].active += quantity
      else if (item.status === 'inactive') stats[category].inactive += quantity
      else if (item.status === 'error') stats[category].error += quantity
    })
    return stats
  }

  const statsByCategory = getStatsByCategory()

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

  const handleExportExcel = () => {
    if (allEquipment.length === 0) {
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
        'Tên thiết bị',
        'Model',
        'Số lượng',
        'Kích thước',
        'Đường kính',
        'Tình trạng',
      ]

      const rows = allEquipment.map((item, index) => {
        const { zoneName } = getZoneAndCategoryByBuilding(item.building)

        return [
          index + 1,
          zoneName,
          item.building_name || '',
          item.system_type_name || '',
          item.name || '',
          item.model || '',
          item.quantity || 1,
          item.size || '',
          item.diameter || '',
          getStatusLabel(item.status),
        ]
      })

      const totalQuantity = allEquipment.reduce((sum, item) => sum + (item.quantity || 1), 0)
      const sumRow = ['Tổng số thiết bị', '', '', '', '', '', totalQuantity, '', '', '']

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO DANH SÁCH THIẾT BỊ"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
        sumRow.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `DanhSachThietBi_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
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
    if (allEquipment.length === 0) {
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
      title: 'BÁO CÁO DANH SÁCH THIẾT BỊ',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Danh sách Thiết bị</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 11px; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
          th { background-color: #667eea; color: white; font-weight: bold; }
          td { max-width: 200px; word-wrap: break-word; }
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
              <th>Khu vực</th>
              <th>Công trình</th>
              <th>Hệ thống</th>
              <th>Tên thiết bị</th>
              <th>Model</th>
              <th>Số lượng</th>
              <th>Kích thước</th>
              <th>Đường kính</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            ${allEquipment.map((item, index) => {
              const { zoneName } = getZoneAndCategoryByBuilding(item.building)
              return `
              <tr>
                <td>${index + 1}</td>
                <td>${zoneName}</td>
                <td>${item.building_name || ''}</td>
                <td>${item.system_type_name || ''}</td>
                <td>${item.name || ''}</td>
                <td>${item.model || ''}</td>
                <td>${item.quantity || 1}</td>
                <td>${item.size || ''}</td>
                <td>${item.diameter || ''}</td>
                <td>${getStatusLabel(item.status)}</td>
              </tr>
            `
            }).join('')}
            <tr style="background-color: #f0f0f0; font-weight: bold;">
              <td colspan="6" style="text-align: center;">Tổng số thiết bị</td>
              <td style="text-align: center;">${allEquipment.reduce((sum, item) => sum + (item.quantity || 1), 0)}</td>
              <td colspan="3"></td>
            </tr>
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

  const getStatusLabel = (status) => {
    const labels = {
      active: 'Hoạt động',
      inactive: 'Ngừng',
      error: 'Lỗi',
      maintenance: 'Bảo trì',
      warranty: 'Còn bảo hành',
    }
    return labels[status] || status
  }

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
              <ToolOutlined className="pulse" />
              Quản lý Thiết bị
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Quản lý và theo dõi thiết bị kỹ thuật theo công trình và hệ thống
            </p>
          </Col>
          <Col>
            {activeTab === 'category' && (
              <Space>
                <Button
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
              </Space>
            )}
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
          onChange={setActiveTab}
          items={[
            {
              key: 'category',
              label: (
                <Space>
                  <ToolOutlined />
                  <span>Danh mục thiết bị</span>
                  <Badge count={equipment.length} style={{ backgroundColor: '#1890ff' }} />
                </Space>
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
                    title={
                      <Space>
                        <ToolOutlined style={{ color: '#1890ff' }} />
                        <span>Tổng số lượng thiết bị theo Hệ thống</span>
                        <Badge count={Object.keys(statsByCategory).length} style={{ backgroundColor: '#1890ff' }} />
                      </Space>
                    }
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
                                <div style={{ color: '#999', fontSize: 10, marginBottom: 4 }}>
                                  thiết bị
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

                  {/* Bộ lọc + Actions */}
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
                        onClick={() => fetchEquipment(true)}
                      >
                        Làm mới
                      </Button>
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={handleCreate}
                      >
                        Thêm thiết bị
                      </Button>
                      {selectedRowKeys.length > 0 && (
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
                      )}
                    </Space>
                  </div>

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
                          {getCategories().map(category => (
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
                          {(filters.category ? getZonesByCategory(filters.category) : getZones()).map(zone => (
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
                            <p>Bạn có chắc chắn muốn xóa <strong>{allEquipment.length}</strong> thiết bị?</p>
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
                          disabled={allEquipment.length === 0}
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
                      total: allEquipment.length,
                      showSizeChanger: true,
                      showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} thiết bị`,
                      pageSizeOptions: ['10', '20', '50', '100'],
                      onChange: (page, pageSize) => {
                        console.log('[Equipment] Pagination onChange:', { page, pageSize })
                        setPagination({ current: page, pageSize })
                      },
                      onShowSizeChange: (current, size) => {
                        console.log('[Equipment] Pagination onShowSizeChange:', { current, size })
                        setPagination({ current: 1, pageSize: size })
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
                <Space>
                  <ToolOutlined />
                  <span>Hệ thống</span>
                  <Badge count={systemTypes.length} style={{ backgroundColor: '#722ed1' }} />
                </Space>
              ),
              children: (
                <div>
                  <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <h3 style={{ margin: 0 }}>Quản lý Hệ thống Kỹ thuật</h3>
                      <p style={{ color: '#666', margin: '4px 0 0 0', fontSize: 13 }}>
                        Thêm, sửa, xóa các hệ thống kỹ thuật
                      </p>
                    </div>
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleCreateSystemType}
                    >
                      Thêm hệ thống
                    </Button>
                  </div>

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
                              <Tooltip title="Sửa">
                                <Button
                                  type="link"
                                  icon={<EditOutlined />}
                                  onClick={() => handleEditSystemType(record)}
                                />
                              </Tooltip>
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
                            </Space>
                          ),
                        },
                      ]}
                      pagination={false}
                    />
                  ) : (
                    <Empty description="Chưa có hệ thống nào" image={Empty.PRESENTED_IMAGE_SIMPLE}>
                      <Button type="primary" icon={<PlusOutlined />} onClick={handleCreateSystemType}>
                        Tạo hệ thống đầu tiên
                      </Button>
                    </Empty>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      {/* Equipment Modal */}
      <Modal
        title={
          <Space>
            <ToolOutlined style={{ color: '#667eea' }} />
            <span>{editingEquipment ? 'Sửa thiết bị' : 'Thêm thiết bị mới'}</span>
          </Space>
        }
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setEditingEquipment(null)
          setSelectedZoneInModal(null)
          setSelectedCategoryInModal(null)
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
              {getCategories().map(category => (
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
                ? getZonesByCategory(selectedCategoryInModal).map(zone => (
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
                ? getBuildingsByZone(selectedZoneInModal).map(building => (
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
      </Modal>

      {/* System Type Modal */}
      <Modal
        title={
          <Space>
            <ToolOutlined style={{ color: '#722ed1' }} />
            <span>{editingSystemType ? 'Sửa hệ thống' : 'Thêm hệ thống mới'}</span>
          </Space>
        }
        open={systemTypeModalVisible}
        onCancel={() => {
          setSystemTypeModalVisible(false)
          setEditingSystemType(null)
          systemTypeForm.resetFields()
        }}
        onOk={handleSaveSystemType}
        okText="Lưu"
        cancelText="Hủy"
        width={600}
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
      </Modal>
    </div>
  )
}

export default Equipment
