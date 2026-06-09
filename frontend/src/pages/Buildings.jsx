import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Card,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  message,
  Tree,
  Tabs,
  Dropdown,
  Popconfirm,
  Row,
  Col,
  Divider,
  Tooltip,
  Badge,
  Empty,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  DashboardOutlined,
  MoreOutlined,
  FolderOutlined,
  FolderOpenOutlined,
  HomeOutlined,
  EnvironmentOutlined,
  SaveOutlined,
  CloseOutlined,
  CheckOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  DownOutlined,
  RightOutlined,
  ExpandOutlined,
  CompressOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'

const Buildings = () => {
  const navigate = useNavigate()
  const [buildings, setBuildings] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [organizations, setOrganizations] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [editingBuilding, setEditingBuilding] = useState(null)
  const [viewMode, setViewMode] = useState('tree')

  // Expand/Collapse state - track which nodes are expanded
  const [expandedNodes, setExpandedNodes] = useState(new Set())

  // Modal form states
  const [modalVisible, setModalVisible] = useState(false)
  const [formType, setFormType] = useState('category') // category, zone, building
  const [parentForForm, setParentForForm] = useState(null)
  const [buildingForm] = Form.useForm()
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)

  // System type management states
  const [activeTab, setActiveTab] = useState('buildings')
  const [systemTypeModalVisible, setSystemTypeModalVisible] = useState(false)
  const [editingSystemType, setEditingSystemType] = useState(null)
  const [systemTypeForm] = Form.useForm()

  // Filter states
  const [filters, setFilters] = useState({
    category: null,
    zone: null,
    building: null,
  })

  useEffect(() => {
    fetchBuildings()
    fetchOrganizations()
    fetchSystemTypes()
    fetchUsers()
  }, [])

  // Helper function để tìm path và expand nodes
  const expandNodesForFilters = (treeData, currentFilters) => {
    if (!treeData || !Array.isArray(treeData) || treeData.length === 0) return
    
    // Chỉ chạy khi có filter được set
    if (!currentFilters.building && !currentFilters.zone && !currentFilters.category) return

    const nodesToExpand = new Set()

    // Tìm path từ root đến node được filter
    const findPathToNode = (nodes, targetId, targetType, path = []) => {
      for (const node of nodes) {
        const currentPath = [...path, node.id]
        
        if (node.id === targetId && node.building_type === targetType) {
          return currentPath
        }
        
        if (node.children && node.children.length > 0) {
          const found = findPathToNode(node.children, targetId, targetType, currentPath)
          if (found) return found
        }
      }
      return null
    }

    // Nếu có filter building, expand cả category và zone
    if (currentFilters.building) {
      const path = findPathToNode(treeData, currentFilters.building, 'building')
      if (path) {
        // Expand tất cả các node trong path (trừ node cuối cùng là building)
        path.forEach(nodeId => nodesToExpand.add(nodeId))
      }
    }
    // Nếu có filter zone, expand category
    else if (currentFilters.zone) {
      const path = findPathToNode(treeData, currentFilters.zone, 'zone')
      if (path) {
        // Expand tất cả các node trong path (trừ node cuối cùng là zone)
        path.forEach(nodeId => nodesToExpand.add(nodeId))
      }
    }
    // Nếu chỉ có filter category, expand category đó
    else if (currentFilters.category) {
      nodesToExpand.add(currentFilters.category)
    }

    // Cập nhật expanded nodes chỉ khi có nodes mới cần expand
    if (nodesToExpand.size > 0) {
      setExpandedNodes(prev => {
        // Kiểm tra xem có nodes mới không, tránh update không cần thiết
        const hasNewNodes = Array.from(nodesToExpand).some(nodeId => !prev.has(nodeId))
        if (!hasNewNodes) {
          return prev // Không có nodes mới, giữ nguyên
        }
        const newSet = new Set(prev)
        nodesToExpand.forEach(nodeId => newSet.add(nodeId))
        return newSet
      })
    }
  }

  // Auto-expand tree nodes based on filters - chỉ chạy khi filters thay đổi
  useEffect(() => {
    expandNodesForFilters(buildingsTree, filters)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.building, filters.zone, filters.category]) // Chỉ phụ thuộc vào filters

  // Auto-expand khi buildingsTree được load và có filters
  useEffect(() => {
    if (buildingsTree && buildingsTree.length > 0 && (filters.building || filters.zone || filters.category)) {
      expandNodesForFilters(buildingsTree, filters)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildingsTree.length]) // Chỉ chạy khi buildingsTree.length thay đổi (từ 0 sang > 0)

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types')
      const data = response?.data
      const normalized = Array.isArray(data)
        ? data
        : Array.isArray(data?.results)
          ? data.results
          : Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data?.data?.results)
              ? data.data.results
              : getResponseData(response)
      setSystemTypes(Array.isArray(normalized) ? normalized : [])
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    }
  }

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users')
      const allUsers = getResponseData(response)
      // Filter to only include employee users (nhân viên)
      // Không bao gồm admin và manager
      const employeeUsers = allUsers.filter(user => {
        const role = user.role
        return role && role !== 'admin' && role !== 'manager'
      })
      setUsers(employeeUsers)
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }

  // Sắp xếp đệ quy các node trong tree theo ID tăng dần để UI nhất quán
  // bất kể backend trả về thứ tự nào (đặc biệt sau khi thêm ordering = ['-id'])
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
      setLoading(true)
      const treeResponse = await api.get('/buildings?tree=true')
      const treeData = getResponseData(treeResponse)
      const rawTree = Array.isArray(treeData) ? treeData : (treeData?.results || [])
      setBuildingsTree(sortTreeByIdAsc(rawTree))

      // Fetch tất cả buildings (bao gồm category, zone, building) để tính toán thống kê chính xác
      // API có pagination với PAGE_SIZE = 20, cần fetch tất cả pages
      let allBuildingsList = []
      let page = 1
      let hasMore = true
      
      while (hasMore) {
        const listResponse = await api.get('/buildings', {
          params: { page, page_size: 1000 } // Request page_size lớn để giảm số lần fetch
        })
        
        // Kiểm tra pagination từ response.data trực tiếp, không dùng getResponseData
        const responseData = listResponse.data
        let pageBuildings = []
        
        if (Array.isArray(responseData)) {
          // Non-paginated: trả về array trực tiếp
          pageBuildings = responseData
          hasMore = false
        } else if (responseData?.results && Array.isArray(responseData.results)) {
          // Paginated: lấy từ results
          pageBuildings = responseData.results
          // Kiểm tra xem còn page tiếp theo không
          hasMore = !!responseData.next
          if (hasMore) {
            page++
          }
        } else {
          // Không có dữ liệu
          hasMore = false
        }
        
        if (pageBuildings.length > 0) {
          allBuildingsList = [...allBuildingsList, ...pageBuildings]
          console.log(`[Buildings] Fetched page ${page - (hasMore ? 1 : 0)}:`, pageBuildings.length, 'items, total so far:', allBuildingsList.length)
        }
        
        // Safety check: dừng nếu đã fetch quá nhiều pages hoặc không có thêm dữ liệu
        if (page > 100 || pageBuildings.length === 0) {
          if (page > 100) {
            console.warn('[Buildings] Stopped fetching after 100 pages')
          }
          hasMore = false
        }
      }
      
      // Sắp xếp theo ID tăng dần để giữ thứ tự nhất quán cho UI
      // (backend có ordering = ['-id'] trả về mới nhất trước, nhưng UI cần thứ tự ổn định)
      allBuildingsList.sort((a, b) => (a.id || 0) - (b.id || 0))
      setBuildings(allBuildingsList)
      
      const buildingCount = allBuildingsList.filter(b => b && b.building_type === 'building').length
      const categoryCount = allBuildingsList.filter(b => b && b.building_type === 'category').length
      const zoneCount = allBuildingsList.filter(b => b && b.building_type === 'zone').length
      // Chỉ đếm các công trình (building_type === 'building') có trạng thái "Hoạt động"
      const activeCount = allBuildingsList.filter(b => b && b.building_type === 'building' && b.status === 'active').length
      
      console.log('[Buildings] Fetched buildings:', allBuildingsList.length, 'total items')
      console.log('[Buildings] Category count:', categoryCount)
      console.log('[Buildings] Zone count:', zoneCount)
      console.log('[Buildings] Building count:', buildingCount)
      console.log('[Buildings] Active count:', activeCount)
      console.log('[Buildings] Buildings state will be set to:', allBuildingsList.length, 'items')
    } catch (error) {
      console.error('Error fetching buildings:', error)
      message.error('Lỗi khi tải danh sách công trình')
      setBuildingsTree([])
      setBuildings([])
    } finally {
      setLoading(false)
    }
  }

  const fetchOrganizations = async () => {
    try {
      const response = await api.get('/organizations')
      const data = response.data
      setOrganizations(Array.isArray(data) ? data : (data.results || []))
    } catch (error) {
      console.error('Error fetching organizations:', error)
      setOrganizations([])
    }
  }

  // ========== MODAL FORM HANDLERS ==========
  const handleShowModal = (type, parent = null, building = null) => {
    setFormType(type)
    setParentForForm(parent)
    setEditingBuilding(building)
    setSelectedCategoryInModal(null)
    buildingForm.resetFields()

    if (building) {
      // Edit mode
      const systemTypeIds = (
        Array.isArray(building.system_types)
          ? building.system_types.map(st => st?.id)
          : Array.isArray(building.system_type_ids)
            ? building.system_type_ids
            : []
      )
        .filter(id => id !== null && id !== undefined && id !== '')
        .map(id => String(id))
      
      // Tìm category của building này để set selectedCategoryInModal
      let categoryId = null
      if (type === 'building' && building.parent) {
        // Tìm zone chứa building này
        const zone = buildings.find(b => b.id === building.parent && b.building_type === 'zone')
        if (zone && zone.parent) {
          // Tìm category chứa zone này
          const category = buildings.find(b => b.id === zone.parent && b.building_type === 'category')
          if (category) {
            categoryId = category.id
          }
        }
      }
      
      buildingForm.setFieldsValue({
        ...building,
        organization: building.organization,
        system_type_ids: systemTypeIds,
        category: categoryId,
        responsible_user: building.responsible_user || building.responsible_user_id || null,
      })
      setSelectedCategoryInModal(categoryId)
    } else {
      // Create mode
      if (parent) {
        // Use parent's organization if available, otherwise use Công Ty Gia Bảo
        let organizationId = parent.organization
        if (!organizationId) {
          const giaBaoOrg = organizations.find(org => org.name === 'Công Ty Gia Bảo')
          organizationId = giaBaoOrg ? giaBaoOrg.id : (organizations.length > 0 ? organizations[0].id : null)
        }
        
        // Nếu parent là zone, tìm category của nó
        let categoryId = null
        if (parent.building_type === 'zone' && parent.parent) {
          const category = buildings.find(b => b.id === parent.parent && b.building_type === 'category')
          if (category) {
            categoryId = category.id
          }
        }
        
        buildingForm.setFieldsValue({
          organization: organizationId,
          parent: parent.id,
          category: categoryId,
        })
        setSelectedCategoryInModal(categoryId)
      }
    }

    setModalVisible(true)
  }

  const handleSaveBuilding = async () => {
    let payload = null
    try {
      const values = await buildingForm.validateFields()
      payload = {
        name: values.name,
        building_type: formType,
        status: values.status || 'active',
        region: values.region || null,
        address: values.address || null,
      }

      // Set code - required field
      // When updating, always include code (use existing code if not changed)
      if (editingBuilding) {
        // When updating: use code from form if provided, otherwise keep existing code
        payload.code = values.code || editingBuilding.code
        // Ensure code is always set (fallback to generated code if somehow missing)
        if (!payload.code) {
          payload.code = values.name
            ? values.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().substring(0, 50) || `BLD-${Date.now()}`
            : `BLD-${Date.now()}`
        }
      } else {
        // When creating: generate code if not provided
      if (formType === 'building') {
        // Code is still required by backend, so generate if not provided
        // Use building name to generate code, or use timestamp
        if (values.code) {
          payload.code = values.code
        } else {
          // Auto-generate code from name
          const generatedCode = values.name
            ? values.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().substring(0, 50) || `BLD-${Date.now()}`
            : `BLD-${Date.now()}`
          payload.code = generatedCode
        }
      } else {
        // For category and zone, code is required from form
        payload.code = values.code
        }
      }
      
      // Final validation: ensure code is always set
      if (!payload.code) {
        message.error('Mã công trình là bắt buộc. Vui lòng nhập mã hoặc đảm bảo tên công trình hợp lệ.')
        return
      }

      // Set responsible_user for building type (text field)
      // Always include responsible_user field, even if empty (to allow clearing it)
      if (formType === 'building') {
        payload.responsible_user = values.responsible_user ? values.responsible_user.trim() : null
      }

      // Set organization - ensure it's always set
      if (editingBuilding && editingBuilding.organization) {
        payload.organization = editingBuilding.organization
      } else if (parentForForm && parentForForm.organization) {
        payload.organization = parentForForm.organization
      } else if (values.organization) {
        payload.organization = values.organization
      } else {
        // Fallback: use first organization from filtered list (Công Ty Gia Bảo)
        const giaBaoOrg = organizations.find(org => org.name === 'Công Ty Gia Bảo')
        if (giaBaoOrg) {
          payload.organization = giaBaoOrg.id
        } else if (organizations.length > 0) {
          // If Công Ty Gia Bảo not found, use first available organization
          payload.organization = organizations[0].id
        }
      }

      // Validate that organization is set
      if (!payload.organization) {
        message.error('Vui lòng chọn tổ chức hoặc đảm bảo tổ chức "Công Ty Gia Bảo" đã được tạo trong hệ thống')
        return
      }

      // Set parent (only for zone and building, not category)
      if (formType !== 'category') {
        if (editingBuilding && editingBuilding.parent) {
          payload.parent = editingBuilding.parent
        } else if (parentForForm) {
          payload.parent = parentForForm.id
        } else if (values.parent) {
          payload.parent = values.parent
        }
      }

      // Set system_type_ids (only for building type)
      // Required field - must have at least one system type
      if (formType === 'building') {
        const systemTypeIdsRaw = Array.isArray(values.system_type_ids) ? values.system_type_ids : []
        const systemTypeIds = systemTypeIdsRaw
          .map(id => Number(id))
          .filter(id => Number.isInteger(id))
        if (systemTypeIds.length === 0) {
          message.error('Vui lòng chọn ít nhất một hệ thống kỹ thuật')
          return
        }
        payload.system_type_ids = systemTypeIds
      }

      if (editingBuilding) {
        // Update
        await api.put(`/buildings/${editingBuilding.id}/`, payload)
        message.success('Cập nhật thành công!')
      } else {
        // Create
        await api.post('/buildings/', payload)
        message.success('Tạo mới thành công!')
      }

      setModalVisible(false)
      setEditingBuilding(null)
      setParentForForm(null)
      setSelectedCategoryInModal(null)
      buildingForm.resetFields()
      fetchBuildings()
    } catch (error) {
      console.error('Error saving building:', error)
      console.error('Error response:', error.response?.data)
      if (payload) {
      console.error('Payload sent:', payload)
      }

      if (error.errorFields) {
        message.error('Vui lòng điền đầy đủ thông tin')
      } else {
        // Try to extract more detailed error messages
        let errorMsg = 'Có lỗi xảy ra khi lưu'
        if (error.response?.data) {
          if (typeof error.response.data === 'string') {
            errorMsg = error.response.data
          } else if (error.response.data.detail) {
            errorMsg = error.response.data.detail
          } else if (error.response.data.message) {
            errorMsg = error.response.data.message
          } else if (error.response.data.organization) {
            errorMsg = `Lỗi tổ chức: ${Array.isArray(error.response.data.organization) ? error.response.data.organization.join(', ') : error.response.data.organization}`
          } else if (error.response.data.code) {
            errorMsg = `Lỗi mã: ${Array.isArray(error.response.data.code) ? error.response.data.code.join(', ') : error.response.data.code}`
          } else if (error.response.data.name) {
            errorMsg = `Lỗi tên: ${Array.isArray(error.response.data.name) ? error.response.data.name.join(', ') : error.response.data.name}`
          } else {
            errorMsg = JSON.stringify(error.response.data)
          }
        }
        message.error(errorMsg)
      }
    }
  }

  const handleCancelModal = () => {
    setModalVisible(false)
    setEditingBuilding(null)
    setParentForForm(null)
    setSelectedCategoryInModal(null)
    buildingForm.resetFields()
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/buildings/${id}/`)
      message.success('Xóa thành công')
      fetchBuildings()
    } catch (error) {
      message.error('Lỗi khi xóa công trình')
    }
  }

  // ========== SYSTEM TYPE MANAGEMENT ==========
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

  // ========== RENDER HELPERS ==========
  const getTypeIcon = (type) => {
    switch (type) {
      case 'category':
        return <FolderOutlined style={{ color: '#1890ff', fontSize: 18 }} />
      case 'zone':
        return <EnvironmentOutlined style={{ color: '#52c41a', fontSize: 18 }} />
      case 'building':
        return <HomeOutlined style={{ color: '#722ed1', fontSize: 18 }} />
      default:
        return <FolderOutlined />
    }
  }

  const getTypeLabel = (type) => {
    switch (type) {
      case 'category': return 'Danh mục'
      case 'zone': return 'Khu vực'
      case 'building': return 'Công trình'
      default: return type
    }
  }

  const getTypeColor = (type) => {
    switch (type) {
      case 'category': return '#1890ff'
      case 'zone': return '#52c41a'
      case 'building': return '#722ed1'
      default: return '#666'
    }
  }

  const getNextType = (currentType) => {
    switch (currentType) {
      case 'category': return 'zone'
      case 'zone': return 'building'
      default: return null
    }
  }

  // ========== EXPAND/COLLAPSE HANDLERS ==========
  const toggleExpand = (nodeId) => {
    setExpandedNodes(prev => {
      const newSet = new Set(prev)
      if (newSet.has(nodeId)) {
        newSet.delete(nodeId)
      } else {
        newSet.add(nodeId)
      }
      return newSet
    })
  }

  const expandAll = () => {
    const getAllNodeIds = (nodes) => {
      let ids = []
      nodes.forEach(node => {
        if (node.children && node.children.length > 0) {
          ids.push(node.id)
          ids = ids.concat(getAllNodeIds(node.children))
        }
      })
      return ids
    }
    setExpandedNodes(new Set(getAllNodeIds(buildingsTree)))
  }

  const collapseAll = () => {
    setExpandedNodes(new Set())
  }

  const isExpanded = (nodeId) => {
    return expandedNodes.has(nodeId)
  }

  // ========== FILTER HELPERS ==========
  // Lấy tất cả categories từ buildingsTree
  const getCategories = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    return buildingsTree.filter(node => node.building_type === 'category')
  }

  // Lấy zones theo category
  const getZonesByCategory = (categoryId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !categoryId) return []
    const category = buildingsTree.find(node => node.id === categoryId && node.building_type === 'category')
    if (!category || !category.children) return []
    return category.children.filter(node => node.building_type === 'zone')
  }

  // Lấy buildings theo zone
  const getBuildingsByZone = (zoneId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []
    
    // Tìm zone trong tree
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

  const getModalSystemTypeOptions = () => {
    const fromMaster = Array.isArray(systemTypes) ? systemTypes : []
    const fromBuilding = Array.isArray(editingBuilding?.system_types) ? editingBuilding.system_types : []
    const mapById = new Map()

    fromMaster.forEach((st) => {
      if (!st || st.id === null || st.id === undefined) return
      const id = String(st.id)
      mapById.set(id, {
        id,
        name: st.name || '',
        code: st.code || '',
      })
    })

    fromBuilding.forEach((st) => {
      if (!st || st.id === null || st.id === undefined) return
      const id = String(st.id)
      if (!mapById.has(id)) {
        mapById.set(id, {
          id,
          name: st.name || '',
          code: st.code || '',
        })
      }
    })

    return Array.from(mapById.values())
  }

  // Lọc buildings theo filters
  const filteredBuildings = () => {
    let filtered = [...buildings]
    
    // Lọc theo category
    if (filters.category) {
      const category = buildingsTree.find(node => node.id === filters.category && node.building_type === 'category')
      if (category) {
        const getAllBuildingIds = (nodes) => {
          let ids = []
          for (const node of nodes) {
            if (node.building_type === 'building') {
              ids.push(node.id)
            }
            if (node.children) {
              ids = ids.concat(getAllBuildingIds(node.children))
            }
          }
          return ids
        }
        const categoryBuildingIds = getAllBuildingIds(category.children || [])
        filtered = filtered.filter(b => categoryBuildingIds.includes(b.id))
      }
    }
    
    // Lọc theo zone
    if (filters.zone) {
      const zoneBuildings = getBuildingsByZone(filters.zone).map(b => b.id)
      filtered = filtered.filter(b => zoneBuildings.includes(b.id))
    }
    
    // Lọc theo building
    if (filters.building) {
      filtered = filtered.filter(b => b.id === filters.building)
    }
    
    return filtered
  }

  // Lọc buildingsTree theo filters
  const filteredBuildingsTree = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return buildingsTree
    
    // Nếu không có filter, trả về toàn bộ tree
    if (!filters.category && !filters.zone && !filters.building) {
      return buildingsTree
    }
    
    // Lọc theo category
    if (filters.category) {
      const category = buildingsTree.find(node => node.id === filters.category && node.building_type === 'category')
      if (category) {
        // Nếu có zone filter, lọc tiếp
        if (filters.zone) {
          const zone = category.children?.find(node => node.id === filters.zone && node.building_type === 'zone')
          if (zone) {
            // Nếu có building filter, lọc tiếp
            if (filters.building) {
              const building = zone.children?.find(node => node.id === filters.building && node.building_type === 'building')
              if (building) {
                return [{
                  ...category,
                  children: [{
                    ...zone,
                    children: [building]
                  }]
                }]
              }
              return []
            }
            return [{
              ...category,
              children: [zone]
            }]
          }
          return []
        }
        return [category]
      }
      return []
    }
    
    return buildingsTree
  }

  // Handle filter change
  const handleFilterChange = (key, value) => {
    setFilters(prev => {
      const newFilters = { ...prev, [key]: value }
      
      // Reset dependent filters khi filter cha thay đổi
      if (key === 'category') {
        newFilters.zone = null
        newFilters.building = null
      } else if (key === 'zone') {
        newFilters.building = null
      }
      
      return newFilters
    })
  }

  // ========== TREE NODE RENDERER ==========
  // Count total buildings (building_type === 'building') inside a node's subtree
  const countBuildingsInSubtree = (node) => {
    if (!node || !Array.isArray(node.children) || node.children.length === 0) return 0
    let count = 0
    for (const child of node.children) {
      if (!child) continue
      if (child.building_type === 'building') {
        count += 1
      } else if (Array.isArray(child.children) && child.children.length > 0) {
        count += countBuildingsInSubtree(child)
      }
    }
    return count
  }

  const renderTreeNode = (building, level = 0) => {
    const nextType = getNextType(building.building_type)
    const hasChildren = building.children && building.children.length > 0
    const isNodeExpanded = isExpanded(building.id)
    const categoryBuildingsCount =
      building.building_type === 'category' ? countBuildingsInSubtree(building) : null

    return (
      <div key={building.id}>
        <Card
          size="small"
          className="card-hover fade-in"
          style={{
            marginBottom: 8,
            marginLeft: level * 32,
            borderLeft: `4px solid ${getTypeColor(building.building_type)}`,
            background: 'linear-gradient(90deg, rgba(255,255,255,0.95) 0%, #fff 100%)',
            transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
            borderRadius: 12,
            boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
            animationDelay: `${level * 0.05}s`,
          }}
          bodyStyle={{ padding: '12px 16px' }}
          hoverable
          onMouseEnter={(e) => {
            e.currentTarget.style.boxShadow = `0 8px 24px ${getTypeColor(building.building_type)}40`
            e.currentTarget.style.transform = 'translateX(4px)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.08)'
            e.currentTarget.style.transform = 'translateX(0)'
          }}
        >
          <Row gutter={16} align="middle" justify="space-between" style={{ width: '100%' }}>
            <Col>
              <Row gutter={12} align="middle">
                <Col flex="none">
                  {hasChildren ? (
                    <Button
                      type="text"
                      size="small"
                      icon={isNodeExpanded ? <DownOutlined /> : <RightOutlined />}
                      onClick={() => toggleExpand(building.id)}
                      className="btn-ripple"
                      style={{
                        padding: 0,
                        width: 28,
                        height: 28,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: getTypeColor(building.building_type),
                        borderRadius: '50%',
                        transition: 'all 0.3s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = `${getTypeColor(building.building_type)}20`
                        e.currentTarget.style.transform = 'scale(1.2)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent'
                        e.currentTarget.style.transform = 'scale(1)'
                      }}
                    />
                  ) : (
                    <span style={{ width: 28, display: 'inline-block' }} />
                  )}
                </Col>

                <Col flex="none">
                  {getTypeIcon(building.building_type)}
                </Col>

                <Col flex="none">
                  {building.building_type === 'building' ? (
                    <Tooltip title="Nhân viên phụ trách">
                      <Tag style={{ margin: 0 }}>{building.responsible_user || '-'}</Tag>
                    </Tooltip>
                  ) : (
                    <Tooltip title="Mã">
                      <Tag style={{ margin: 0, fontFamily: 'monospace' }}>{building.code}</Tag>
                    </Tooltip>
                  )}
                </Col>

                <Col flex="none">
                  <Space>
                    <span style={{ fontWeight: 500, fontSize: 14 }}>{building.name}</span>
                    {hasChildren && (
                      <Badge
                        count={building.building_type === 'category' ? categoryBuildingsCount : building.children.length}
                        overflowCount={999999}
                        style={{ backgroundColor: getTypeColor(building.building_type) }}
                        title={
                          building.building_type === 'category'
                            ? `${categoryBuildingsCount} công trình`
                            : `${building.children.length} mục con`
                        }
                      />
                    )}
                  </Space>
                </Col>

                <Col flex="none">
                  <Tag color={getTypeColor(building.building_type)} style={{ margin: 0 }}>
                    {getTypeLabel(building.building_type)}
                  </Tag>
                </Col>

                {building.region && (
                  <Col flex="none">
                    <Tooltip title="Khu vực">
                      <Tag icon={<EnvironmentOutlined />} color="cyan" style={{ margin: 0 }}>
                        {building.region}
                      </Tag>
                    </Tooltip>
                  </Col>
                )}

                {building.address && (
                  <Col flex="none">
                    <span style={{ color: '#666', fontSize: 13 }}>{building.address}</span>
                  </Col>
                )}

                <Col flex="none">
                  {!['category', 'zone'].includes(building.building_type) && (
                    <Tag color={building.status === 'active' ? 'success' : 'default'}>
                      {building.status === 'active' ? 'Hoạt động' : 'Ngừng'}
                    </Tag>
                  )}
                </Col>
              </Row>
            </Col>

            <Col flex="none">
              <Space size="small">
                {building.building_type === 'building' && (
                  <Tooltip title="Xem Dashboard">
                    <Button
                      type="primary"
                      size="small"
                      icon={<DashboardOutlined />}
                      className="btn-ripple"
                      onClick={() => navigate(`/buildings/${building.id}/dashboard`)}
                      style={{
                        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                        border: 'none',
                        boxShadow: '0 2px 8px rgba(102, 126, 234, 0.3)',
                        transition: 'all 0.3s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'scale(1.1) translateY(-2px)'
                        e.currentTarget.style.boxShadow = '0 4px 12px rgba(102, 126, 234, 0.5)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'scale(1) translateY(0)'
                        e.currentTarget.style.boxShadow = '0 2px 8px rgba(102, 126, 234, 0.3)'
                      }}
                    />
                  </Tooltip>
                )}

                {nextType && (
                  <Tooltip title={`Thêm ${getTypeLabel(nextType)}`}>
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      className="btn-ripple"
                      style={{
                        color: getTypeColor(nextType),
                        borderColor: getTypeColor(nextType),
                        transition: 'all 0.3s ease',
                      }}
                      onClick={() => handleShowModal(nextType, building)}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = getTypeColor(nextType)
                        e.currentTarget.style.color = '#fff'
                        e.currentTarget.style.transform = 'scale(1.1)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent'
                        e.currentTarget.style.color = getTypeColor(nextType)
                        e.currentTarget.style.transform = 'scale(1)'
                      }}
                    />
                  </Tooltip>
                )}

                <Tooltip title="Sửa">
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    className="btn-ripple"
                    onClick={() => handleShowModal(building.building_type, building.parent ? { id: building.parent } : null, building)}
                    style={{
                      transition: 'all 0.3s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = '#1890ff'
                      e.currentTarget.style.color = '#fff'
                      e.currentTarget.style.borderColor = '#1890ff'
                      e.currentTarget.style.transform = 'scale(1.1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent'
                      e.currentTarget.style.color = '#1890ff'
                      e.currentTarget.style.borderColor = '#1890ff'
                      e.currentTarget.style.transform = 'scale(1)'
                    }}
                  />
                </Tooltip>

                <Popconfirm
                  title="Xác nhận xóa"
                  description={hasChildren ? "Sẽ xóa cả các mục con!" : "Xóa mục này?"}
                  onConfirm={() => handleDelete(building.id)}
                  okText="Xóa"
                  okType="danger"
                >
                  <Tooltip title="Xóa">
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      className="btn-ripple"
                      style={{
                        transition: 'all 0.3s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'scale(1.1)'
                        e.currentTarget.style.boxShadow = '0 4px 12px rgba(255, 77, 79, 0.4)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'scale(1)'
                        e.currentTarget.style.boxShadow = 'none'
                      }}
                    />
                  </Tooltip>
                </Popconfirm>
              </Space>
            </Col>
          </Row>
        </Card>

        {/* Render children recursively - only if expanded */}
        {hasChildren && isNodeExpanded && (
          <div
            className="slide-down"
            style={{
              overflow: 'hidden',
              transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
              opacity: 1,
              marginTop: 8,
            }}
          >
            {building.children.map((child, index) => (
              <div
                key={child.id}
                style={{
                  animation: `fadeIn 0.3s ease-out ${index * 0.05}s both`,
                }}
              >
                {renderTreeNode(child, level + 1)}
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  // ========== QUICK ADD BUTTONS ==========
  const QuickAddButtons = () => (
    <Space>
      <Button
        type="primary"
        icon={<FolderOutlined />}
        onClick={() => handleShowModal('category')}
        className="btn-ripple"
        style={{
          background: 'linear-gradient(135deg, #1890ff 0%, #096dd9 100%)',
          border: 'none',
          boxShadow: '0 4px 12px rgba(24, 144, 255, 0.4)',
          fontWeight: 600,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.transform = 'translateY(-2px)'
          e.currentTarget.style.boxShadow = '0 6px 16px rgba(24, 144, 255, 0.5)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(24, 144, 255, 0.4)'
        }}
      >
        + Danh mục
      </Button>
      <Button
        icon={<EnvironmentOutlined />}
        onClick={() => handleShowModal('zone')}
        className="btn-ripple"
        style={{
          color: '#52c41a',
          borderColor: '#52c41a',
          fontWeight: 600,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = '#52c41a'
          e.currentTarget.style.color = '#fff'
          e.currentTarget.style.transform = 'translateY(-2px)'
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(82, 196, 26, 0.4)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent'
          e.currentTarget.style.color = '#52c41a'
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = 'none'
        }}
      >
        + Khu vực
      </Button>
      <Button
        icon={<HomeOutlined />}
        onClick={() => handleShowModal('building')}
        className="btn-ripple"
        style={{
          color: '#722ed1',
          borderColor: '#722ed1',
          fontWeight: 600,
          transition: 'all 0.3s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = '#722ed1'
          e.currentTarget.style.color = '#fff'
          e.currentTarget.style.transform = 'translateY(-2px)'
          e.currentTarget.style.boxShadow = '0 4px 12px rgba(114, 46, 209, 0.4)'
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent'
          e.currentTarget.style.color = '#722ed1'
          e.currentTarget.style.transform = 'translateY(0)'
          e.currentTarget.style.boxShadow = 'none'
        }}
      >
        + Công trình
      </Button>
    </Space>
  )

  // ========== STATS SUMMARY ==========
  const StatsSummary = () => {
    // Đảm bảo buildings là array hợp lệ và sử dụng dữ liệu mới nhất
    const buildingsList = Array.isArray(buildings) ? buildings : []
    
    // Debug: Log để kiểm tra dữ liệu
    if (buildingsList.length > 0) {
      console.log('[Buildings Stats] buildings state length:', buildingsList.length)
      const sampleBuildings = buildingsList.slice(0, 3).map(b => ({
        id: b?.id,
        name: b?.name,
        building_type: b?.building_type,
        status: b?.status
      }))
      console.log('[Buildings Stats] Sample buildings (first 3):', sampleBuildings)
    }
    
    const categories = buildingsList.filter(b => b && b.building_type === 'category').length
    const zones = buildingsList.filter(b => b && b.building_type === 'zone').length
    const buildingCount = buildingsList.filter(b => b && b.building_type === 'building').length
    // Chỉ đếm các công trình (building_type === 'building') có trạng thái "Hoạt động"
    const activeCount = buildingsList.filter(b => b && b.building_type === 'building' && b.status === 'active').length
    
    console.log('[Buildings Stats] Total items:', buildingsList.length, 'Categories:', categories, 'Zones:', zones, 'Buildings:', buildingCount, 'Active:', activeCount)

    const statCards = [
      { value: categories, label: 'Danh mục', color: '#1890ff', icon: <FolderOutlined /> },
      { value: zones, label: 'Khu vực', color: '#52c41a', icon: <EnvironmentOutlined /> },
      { value: buildingCount, label: 'Công trình', color: '#722ed1', icon: <HomeOutlined /> },
      { value: activeCount, label: 'Đang hoạt động', color: '#13c2c2', icon: <CheckOutlined /> },
    ]

    return (
      <Row gutter={16} style={{ marginBottom: 24 }}>
        {statCards.map((stat, index) => (
          <Col xs={12} sm={6} key={stat.label}>
            <Card
              size="small"
              className="card-hover"
              style={{
                textAlign: 'center',
                borderTop: `4px solid ${stat.color}`,
                borderRadius: 12,
                background: `linear-gradient(135deg, ${stat.color}08 0%, #fff 100%)`,
                boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                transition: 'all 0.3s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-4px)'
                e.currentTarget.style.boxShadow = `0 8px 24px ${stat.color}40`
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
              }}
            >
              <div style={{
                fontSize: 32,
                fontWeight: 'bold',
                color: stat.color,
                marginBottom: 8,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}>
                {stat.icon}
                <span>{stat.value}</span>
              </div>
              <div style={{ color: '#666', fontSize: 13, fontWeight: 500 }}>{stat.label}</div>
            </Card>
          </Col>
        ))}
      </Row>
    )
  }

  return (
    <div style={{ background: '#f5f5f5', minHeight: '100%', padding: 0, margin: -24 }}>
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
        <div
          style={{
            position: 'absolute',
            bottom: -30,
            left: -30,
            width: 150,
            height: 150,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(30px)',
            animation: 'float 4s ease-in-out infinite',
            animationDelay: '1s',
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
              <HomeOutlined />
              Quản lý Công trình
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Quản lý cấu trúc: Danh mục → Khu vực → Công trình
            </p>
          </Col>
          <Col>
            <QuickAddButtons />
          </Col>
        </Row>
      </div>

      <div style={{ padding: '0 24px 24px' }}>
        {/* Tabs */}
        <Card
          className="fade-in glass"
          style={{
            marginBottom: 24,
            borderRadius: 16,
            boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
          }}
        >
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            tabBarExtraContent={
              activeTab === 'buildings' ? (
                <Row gutter={12} align="middle" style={{ marginRight: 0 }}>
                  <Col>
                    <Select
                      placeholder="Danh mục"
                      style={{ width: 180 }}
                      allowClear
                      size="small"
                      showSearch
                      filterOption={(input, option) =>
                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                      }
                      value={filters.category}
                      onChange={(value) => handleFilterChange('category', value)}
                      options={getCategories().map(cat => ({
                        label: cat.name,
                        value: cat.id,
                      }))}
                    />
                  </Col>
                  <Col>
                    <Select
                      placeholder="Khu vực"
                      style={{ width: 180 }}
                      allowClear
                      size="small"
                      showSearch
                      filterOption={(input, option) =>
                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                      }
                      value={filters.zone}
                      onChange={(value) => handleFilterChange('zone', value)}
                      disabled={!filters.category}
                      options={filters.category 
                        ? getZonesByCategory(filters.category).map(zone => ({
                            label: zone.name,
                            value: zone.id,
                          }))
                        : []}
                    />
                  </Col>
                  <Col>
                    <Select
                      placeholder="Công trình"
                      style={{ width: 180 }}
                      allowClear
                      size="small"
                      showSearch
                      filterOption={(input, option) =>
                        (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                      }
                      value={filters.building}
                      onChange={(value) => handleFilterChange('building', value)}
                      disabled={!filters.zone}
                      options={filters.zone 
                        ? getBuildingsByZone(filters.zone).map(building => ({
                            label: building.name,
                            value: building.id,
                          }))
                        : []}
                    />
                  </Col>
                  {(filters.category || filters.zone || filters.building) && (
                    <Col>
                      <Button
                        size="small"
                        onClick={() => setFilters({ category: null, zone: null, building: null })}
                      >
                        Xóa
                      </Button>
                    </Col>
                  )}
                </Row>
              ) : null
            }
            items={[
              {
                key: 'buildings',
                label: (
                  <Space>
                    <HomeOutlined />
                    <span>Công trình</span>
                    <Badge count={buildings.length} style={{ backgroundColor: '#1890ff' }} />
                  </Space>
                ),
                children: (
                  <>

                    {/* Stats */}
                    <StatsSummary />

                    {/* Legend */}
                    <Card
                      size="small"
                      className="fade-in glass"
                      style={{
                        marginBottom: 16,
                        borderRadius: 12,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      }}
                    >
                      <Row align="middle" gutter={24}>
                        <Col>
                          <span style={{ color: '#666', marginRight: 16 }}>Chú thích:</span>
                        </Col>
                        <Col>
                          <Space size="large">
                            <Space size={4}>
                              <FolderOutlined style={{ color: '#1890ff' }} />
                              <span style={{ color: '#1890ff' }}>Danh mục</span>
                            </Space>
                            <Space size={4}>
                              <EnvironmentOutlined style={{ color: '#52c41a' }} />
                              <span style={{ color: '#52c41a' }}>Khu vực</span>
                            </Space>
                            <Space size={4}>
                              <HomeOutlined style={{ color: '#722ed1' }} />
                              <span style={{ color: '#722ed1' }}>Công trình</span>
                            </Space>
                          </Space>
                        </Col>
                        <Col flex="auto" />
                        <Col>
                          <Space>
                            {viewMode === 'tree' && (
                              <>
                                <Button
                                  size="small"
                                  icon={<ExpandOutlined />}
                                  onClick={expandAll}
                                  title="Mở rộng tất cả"
                                  className="btn-ripple"
                                  style={{
                                    background: 'linear-gradient(135deg, #52c41a 0%, #389e0d 100%)',
                                    border: 'none',
                                    color: '#fff',
                                    fontWeight: 600,
                                    transition: 'all 0.3s ease',
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.transform = 'translateY(-2px)'
                                    e.currentTarget.style.boxShadow = '0 4px 12px rgba(82, 196, 26, 0.4)'
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = 'translateY(0)'
                                    e.currentTarget.style.boxShadow = 'none'
                                  }}
                                >
                                  Mở tất cả
                                </Button>
                                <Button
                                  size="small"
                                  icon={<CompressOutlined />}
                                  onClick={collapseAll}
                                  title="Thu gọn tất cả"
                                  className="btn-ripple"
                                  style={{
                                    background: 'linear-gradient(135deg, #ff7875 0%, #ff4d4f 100%)',
                                    border: 'none',
                                    color: '#fff',
                                    fontWeight: 600,
                                    transition: 'all 0.3s ease',
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.transform = 'translateY(-2px)'
                                    e.currentTarget.style.boxShadow = '0 4px 12px rgba(255, 77, 79, 0.4)'
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = 'translateY(0)'
                                    e.currentTarget.style.boxShadow = 'none'
                                  }}
                                >
                                  Thu tất cả
                                </Button>
                                <Divider type="vertical" />
                              </>
                            )}
                            <span style={{ color: '#666' }}>Xem:</span>
                            <Space.Compact>
                              <Button
                                type={viewMode === 'tree' ? 'primary' : 'default'}
                                icon={<AppstoreOutlined />}
                                onClick={() => setViewMode('tree')}
                              >
                                Cây
                              </Button>
                              <Button
                                type={viewMode === 'list' ? 'primary' : 'default'}
                                icon={<UnorderedListOutlined />}
                                onClick={() => setViewMode('list')}
                              >
                                Danh sách
                              </Button>
                            </Space.Compact>
                          </Space>
                        </Col>
                      </Row>
                    </Card>

                    {/* Tree View */}
                    {viewMode === 'tree' && (
                      <div>
                        {filteredBuildingsTree().length > 0 ? (
                          filteredBuildingsTree().map(building => renderTreeNode(building, 0))
                        ) : (
                          <Card>
                            <Empty
                              description="Chưa có công trình nào"
                              image={Empty.PRESENTED_IMAGE_SIMPLE}
                            >
                              <Button
                                type="primary"
                                icon={<PlusOutlined />}
                                onClick={() => handleShowModal('category')}
                              >
                                Tạo danh mục đầu tiên
                              </Button>
                            </Empty>
                          </Card>
                        )}
                      </div>
                    )}

                    {/* List View */}
                    {viewMode === 'list' && (
                      <Card>
                        {filteredBuildings().length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {filteredBuildings().map(building => (
                              <div
                                key={building.id}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  padding: '12px 16px',
                                  background: '#fafafa',
                                  borderRadius: 8,
                                  borderLeft: `3px solid ${getTypeColor(building.building_type)}`,
                                }}
                              >
                                <Space style={{ flex: 1 }}>
                                  {getTypeIcon(building.building_type)}
                                  {building.building_type === 'building' ? (
                                    <Tag>{building.responsible_user || '-'}</Tag>
                                  ) : (
                                    <Tag style={{ fontFamily: 'monospace' }}>{building.code}</Tag>
                                  )}
                                  <span style={{ fontWeight: 500 }}>{building.name}</span>
                                  <Tag color={getTypeColor(building.building_type)}>
                                    {getTypeLabel(building.building_type)}
                                  </Tag>
                                  {building.region && <Tag color="cyan">{building.region}</Tag>}
                                  {building.address && (
                                    <span style={{ color: '#999' }}>{building.address}</span>
                                  )}
                                </Space>
                                <Space>
                                  {!['category', 'zone'].includes(building.building_type) && (
                                    <Tag color={building.status === 'active' ? 'success' : 'default'}>
                                      {building.status === 'active' ? 'Hoạt động' : 'Ngừng'}
                                    </Tag>
                                  )}
                                  {building.building_type === 'building' && (
                                    <Button
                                      size="small"
                                      type="primary"
                                      icon={<DashboardOutlined />}
                                      onClick={() => navigate(`/buildings/${building.id}/dashboard`)}
                                    >
                                      Dashboard
                                    </Button>
                                  )}
                                  <Button size="small" icon={<EditOutlined />} onClick={() => handleShowModal(building.building_type, building.parent ? { id: building.parent } : null, building)} />
                                  <Popconfirm
                                    title="Xác nhận xóa?"
                                    onConfirm={() => handleDelete(building.id)}
                                    okType="danger"
                                  >
                                    <Button size="small" danger icon={<DeleteOutlined />} />
                                  </Popconfirm>
                                </Space>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <Empty description="Chưa có công trình nào" />
                        )}
                      </Card>
                    )}
                  </>
                ),
              },
            ]}
          />
        </Card>
      </div>

      {/* Building Form Modal */}
      <Modal
        title={
          <Space>
            {formType === 'category' && <FolderOutlined style={{ color: '#1890ff' }} />}
            {formType === 'zone' && <EnvironmentOutlined style={{ color: '#52c41a' }} />}
            {formType === 'building' && <HomeOutlined style={{ color: '#722ed1' }} />}
            <span>{editingBuilding ? 'Sửa' : 'Thêm mới'} {getTypeLabel(formType)}</span>
          </Space>
        }
        open={modalVisible}
        onCancel={handleCancelModal}
        onOk={handleSaveBuilding}
        okText="Lưu"
        cancelText="Hủy"
        width={700}
      >
        <Form form={buildingForm} layout="vertical">
          {!parentForForm && (
            <Form.Item
              name="organization"
              label="Tổ chức"
              rules={[{ required: true, message: 'Vui lòng chọn tổ chức' }]}
            >
              <Select placeholder="Chọn tổ chức">
                {organizations
                  .filter((org) => org.name === 'Công Ty Gia Bảo')
                  .map((org) => (
                    <Select.Option key={org.id} value={org.id}>
                      {org.name}
                    </Select.Option>
                  ))}
              </Select>
            </Form.Item>
          )}

          {formType === 'building' && (
            <Form.Item
              name="category"
              label="Danh mục"
              rules={[{ required: true, message: 'Vui lòng chọn danh mục' }]}
            >
              <Select 
                placeholder="Chọn danh mục"
                onChange={(value) => {
                  setSelectedCategoryInModal(value)
                  // Reset parent khi đổi category
                  buildingForm.setFieldsValue({ parent: undefined })
                }}
              >
                {getCategories().map((cat) => (
                  <Select.Option key={cat.id} value={cat.id}>
                    {cat.name}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          )}

          {formType !== 'category' && (
            <Form.Item
              name="parent"
              label={formType === 'building' ? 'Khu vực' : 'Cấp cha'}
              rules={formType === 'building' ? [{ required: true, message: 'Vui lòng chọn khu vực' }] : []}
            >
              <Select 
                placeholder={formType === 'building' ? 'Chọn khu vực' : 'Chọn cấp cha'} 
                disabled={!!parentForForm || (formType === 'building' && !selectedCategoryInModal)}
              >
                {buildings
                  .filter(b => {
                    if (formType === 'zone' && b.building_type === 'category') {
                      return true
                    }
                    if (formType === 'building' && b.building_type === 'zone') {
                      // Nếu có selectedCategoryInModal, chỉ hiển thị zones thuộc category đó
                      if (selectedCategoryInModal) {
                        const zones = getZonesByCategory(selectedCategoryInModal)
                        return zones.some(z => z.id === b.id)
                      }
                      return true
                    }
                    return false
                  })
                  .map((b) => (
                    <Select.Option key={b.id} value={b.id}>
                      {b.name}
                    </Select.Option>
                  ))}
              </Select>
            </Form.Item>
          )}

          {formType === 'building' ? (
            <Form.Item
              name="responsible_user"
              label="Nhân viên phụ trách"
            >
              <Input placeholder="Nhập tên nhân viên phụ trách" />
            </Form.Item>
          ) : (
            <Form.Item
              name="code"
              label="Mã"
              rules={[{ required: true, message: 'Vui lòng nhập mã' }]}
            >
              <Input placeholder="Nhập mã" />
            </Form.Item>
          )}

          <Form.Item
            name="name"
            label={formType === 'building' ? 'Tên công trình' : 'Tên'}
            rules={[{ required: true, message: formType === 'building' ? 'Vui lòng nhập tên công trình' : 'Vui lòng nhập tên' }]}
          >
            <Input placeholder={formType === 'building' ? 'Nhập tên công trình' : `Nhập tên ${getTypeLabel(formType).toLowerCase()}`} />
          </Form.Item>

          {formType !== 'category' && (
            <Form.Item name="region" label="Khu vực">
              <Input placeholder="VD: HCM, Miền Tây..." />
            </Form.Item>
          )}

          {formType === 'building' && (
            <>
              <Form.Item name="address" label="Địa chỉ">
                <Input.TextArea rows={3} placeholder="Nhập địa chỉ" />
              </Form.Item>

              <Form.Item
                name="system_type_ids"
                label="Hệ thống kỹ thuật đang bảo trì"
                tooltip="Chọn các hệ thống kỹ thuật đang được bảo trì tại công trình này. Dashboard sẽ chỉ hiển thị các hệ thống được chọn."
                rules={[{ required: true, message: 'Vui lòng chọn ít nhất một hệ thống kỹ thuật' }]}
              >
                <Select
                  mode="multiple"
                  placeholder="Chọn hệ thống kỹ thuật"
                  showSearch
                  filterOption={(input, option) =>
                    option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                  }
                >
                  {getModalSystemTypeOptions().map((st) => (
                    <Select.Option key={st.id} value={st.id}>
                      {st.name || st.code || `Hệ thống ${st.id}`}{st.code ? ` (${st.code})` : ''}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </>
          )}

          {formType === 'building' && (
            <Form.Item name="status" label="Trạng thái" initialValue="active">
              <Select>
                <Select.Option value="active">Hoạt động</Select.Option>
                <Select.Option value="inactive">Ngừng</Select.Option>
              </Select>
            </Form.Item>
          )}
        </Form>
      </Modal>

    </div>
  )
}

export default Buildings
