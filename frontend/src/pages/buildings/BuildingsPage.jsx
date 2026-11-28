import UnplacedBuildingsDrawer, { UnplacedBuildingsBar, useUnplacedBuildings } from './components/UnplacedBuildings'
import { customerFieldValue, customerPayload } from '../../components/customers/customerOptions'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Drawer, Form, message, Space, Spin, Tooltip } from 'antd'
import {
  ClearOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  FileProtectOutlined,
  HomeOutlined,
  LinkOutlined,
  SyncOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { StatCards } from '../../components/ui'
import api, { getApiErrorMessage, getResponseData } from '../../utils/api'
import { useModulePermission } from '../../hooks/useModulePermission'
import BuildingsPageShell from './components/BuildingsPageShell'
import QuickAddButtons from './components/QuickAddButtons'
import CategoryColumn from './components/CategoryColumn'
import ZoneColumn from './components/ZoneColumn'
import BuildingMasterList from './components/BuildingMasterList'
import BuildingDetailPanel from './components/BuildingDetailPanel'
import BuildingsSplitPane from './components/BuildingsSplitPane'
import BuildingFormModal from './components/BuildingFormModal'
import useMediaQuery from './hooks/useMediaQuery'
import useBuildingsSelectionSync from './hooks/useBuildingsSelectionSync'
import useBuildingsHealth from './hooks/useBuildingsHealth'
import { HEALTH_FILTERS } from './utils/healthModel'
import {
  flattenTreeNodes,
  getBuildingsByZoneFromTree,
  getCategoriesFromTree,
  getZonesByCategoryFromTree,
  isCatalogBuilding,
  sortTreeByIdAsc,
} from './utils/treeHelpers'
import {
  resolveDefaultSelection,
  sanitizeFiltersAgainstTree,
} from './utils/selectionStorage'
import {
  buildBuildingsListLocation,
  buildFromBuildingsNavState,
  filtersEqual,
} from './utils/urlSelection'
import './buildings.css'
import '../Maintenance/maintenance.css'

const EMPTY_FILTERS = { category: null, zone: null, building: null }

const BuildingsPage = () => {
  const navigate = useNavigate()
  const { canCreate, canEdit, canDelete } = useModulePermission('buildings')
  // Công trình chưa xếp khu vực (Sự cố tự tạo, mã SITE-…) — dải nhắc + Drawer xếp / gộp
  const unplaced = useUnplacedBuildings(canEdit || canDelete)
  const [unplacedOpen, setUnplacedOpen] = useState(false)
  const [savingBuilding, setSavingBuilding] = useState(false)
  const isMobile = useMediaQuery('(max-width: 900px)')
  const { filters, setFilters, detailOpen, setDetailOpen } = useBuildingsSelectionSync()
  const [searchParams] = useSearchParams()
  // ?health= từ Tổng quan; không ghi lại URL (URL do useBuildingsSelectionSync quản lý)
  const [healthFilter, setHealthFilter] = useState(() => {
    const h = searchParams.get('health')
    return h && HEALTH_FILTERS[h] ? h : null
  })
  const { healthById, summary: healthSummary, loading: healthLoading, reload: reloadHealth, expiringDays } =
    useBuildingsHealth()

  const [buildings, setBuildings] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [organizations, setOrganizations] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [editingBuilding, setEditingBuilding] = useState(null)

  const [modalVisible, setModalVisible] = useState(false)
  const [formType, setFormType] = useState('category')
  const [parentForForm, setParentForForm] = useState(null)
  const [buildingForm] = Form.useForm()
  const [selectedCategoryInModal, setSelectedCategoryInModal] = useState(null)

  const [navDrawerOpen, setNavDrawerOpen] = useState(false)
  const defaultSelectionAppliedRef = useRef(false)

  useEffect(() => {
    fetchBuildings()
    fetchOrganizations()
    fetchSystemTypes()
    fetchUsers()
  }, [])

  // Validate selection once tree is available; if empty, land on Coopmart / KV HCM
  useEffect(() => {
    if (!buildingsTree.length) return

    setFilters((prev) => {
      const sanitized = sanitizeFiltersAgainstTree(prev, buildingsTree)

      // Keep a valid category+zone from URL / session
      if (sanitized.category != null && sanitized.zone != null) {
        defaultSelectionAppliedRef.current = true
        return filtersEqual(prev, sanitized) ? prev : sanitized
      }

      // First empty load (or stale selection) → preferred defaults
      if (!defaultSelectionAppliedRef.current && sanitized.category == null) {
        defaultSelectionAppliedRef.current = true
        const defaults = resolveDefaultSelection(buildingsTree)
        if (defaults.category != null) {
          return defaults
        }
        return filtersEqual(prev, sanitized) ? prev : sanitized
      }

      // Have category but missing zone → pick preferred / first zone once
      if (
        !defaultSelectionAppliedRef.current &&
        sanitized.category != null &&
        sanitized.zone == null
      ) {
        defaultSelectionAppliedRef.current = true
        const defaults = resolveDefaultSelection(buildingsTree)
        if (
          defaults.category === sanitized.category &&
          defaults.zone != null
        ) {
          return { ...sanitized, zone: defaults.zone, building: null }
        }
        const zones = getZonesByCategoryFromTree(buildingsTree, sanitized.category)
        if (zones[0]) {
          return { ...sanitized, zone: zones[0].id, building: null }
        }
      }

      return filtersEqual(prev, sanitized) ? prev : sanitized
    })
  }, [buildingsTree, setFilters])

  useEffect(() => {
    if (filters.building == null) {
      setDetailOpen(false)
    }
  }, [filters.building, setDetailOpen])

  useEffect(() => {
    if (!isMobile) setNavDrawerOpen(false)
  }, [isMobile])

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types/')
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
      const response = await api.get('/users/')
      const allUsers = getResponseData(response)
      const employeeUsers = allUsers.filter((user) => {
        const role = user.role
        return role && role !== 'admin' && role !== 'manager'
      })
      setUsers(employeeUsers)
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }

  useEffect(() => {
    unplaced.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildings])

  const fetchBuildings = async () => {
    try {
      setLoading(true)
      const treeResponse = await api.get('/buildings/?tree=true')
      const treeData = getResponseData(treeResponse)
      const rawTree = Array.isArray(treeData) ? treeData : treeData?.results || []
      setBuildingsTree(sortTreeByIdAsc(rawTree))

      const allBuildingsList = flattenTreeNodes(rawTree).sort(
        (a, b) => (a.id || 0) - (b.id || 0)
      )
      setBuildings(allBuildingsList)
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
      const response = await api.get('/organizations/')
      const data = response.data
      setOrganizations(Array.isArray(data) ? data : data.results || [])
    } catch (error) {
      console.error('Error fetching organizations:', error)
      setOrganizations([])
    }
  }

  const handleShowModal = (type, parent = null, building = null) => {
    setFormType(type)
    setParentForForm(parent)
    setEditingBuilding(building)
    setSelectedCategoryInModal(null)
    buildingForm.resetFields()

    if (building) {
      const systemTypeIds = (
        Array.isArray(building.system_types)
          ? building.system_types.map((st) => st?.id)
          : Array.isArray(building.system_type_ids)
            ? building.system_type_ids
            : []
      )
        .filter((id) => id !== null && id !== undefined && id !== '')
        .map((id) => String(id))

      let categoryId = null
      if (type === 'building' && building.parent != null) {
        const zone = buildings.find(
          (b) => String(b.id) === String(building.parent) && b.building_type === 'zone'
        )
        if (zone?.parent != null) {
          const category = buildings.find(
            (b) => String(b.id) === String(zone.parent) && b.building_type === 'category'
          )
          if (category) {
            categoryId = category.id
          }
        }
      }

      buildingForm.setFieldsValue({
        ...building,
        organization: building.organization,
        system_type_ids: systemTypeIds,
        customer_id: customerFieldValue(building),
        category: categoryId,
        responsible_user: building.responsible_user || building.responsible_user_id || null,
      })
      setSelectedCategoryInModal(categoryId)
    } else if (parent) {
      let organizationId = parent.organization
      if (!organizationId) {
        const giaBaoOrg = organizations.find((org) => org.name === 'Công Ty Gia Bảo')
        organizationId = giaBaoOrg
          ? giaBaoOrg.id
          : organizations.length > 0
            ? organizations[0].id
            : null
      }

      let categoryId = null
      if (parent.building_type === 'zone' && parent.parent) {
        const category = buildings.find(
          (b) => b.id === parent.parent && b.building_type === 'category'
        )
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

    setModalVisible(true)
  }

  const handleSaveBuilding = async () => {
    if (savingBuilding) return
    let payload = null
    try {
      const values = await buildingForm.validateFields()
      setSavingBuilding(true)
      payload = {
        name: values.name,
        building_type: formType,
        status: values.status || 'active',
        region: values.region || null,
        address: values.address || null,
      }

      if (editingBuilding) {
        payload.code = values.code || editingBuilding.code
        if (!payload.code) {
          payload.code = values.name
            ? values.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().substring(0, 50) ||
              `BLD-${Date.now()}`
            : `BLD-${Date.now()}`
        }
      } else if (formType === 'building') {
        if (values.code) {
          payload.code = values.code
        } else {
          const generatedCode = values.name
            ? values.name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().substring(0, 50) ||
              `BLD-${Date.now()}`
            : `BLD-${Date.now()}`
          payload.code = generatedCode
        }
      } else {
        payload.code = values.code
      }

      if (!payload.code) {
        message.error(
          'Mã công trình là bắt buộc. Vui lòng nhập mã hoặc đảm bảo tên công trình hợp lệ.'
        )
        return
      }

      if (formType === 'building') {
        // Khách hàng của công trình (Sự cố / Bảo trì theo công trình đi theo khách hàng này)
        Object.assign(payload, customerPayload(values.customer_id))
        payload.responsible_user = values.responsible_user
          ? values.responsible_user.trim()
          : null
      }

      if (editingBuilding && editingBuilding.organization) {
        payload.organization = editingBuilding.organization
      } else if (parentForForm && parentForForm.organization) {
        payload.organization = parentForForm.organization
      } else if (values.organization) {
        payload.organization = values.organization
      } else {
        const giaBaoOrg = organizations.find((org) => org.name === 'Công Ty Gia Bảo')
        if (giaBaoOrg) {
          payload.organization = giaBaoOrg.id
        } else if (organizations.length > 0) {
          payload.organization = organizations[0].id
        }
      }

      if (!payload.organization) {
        message.error(
          'Vui lòng chọn tổ chức hoặc đảm bảo tổ chức "Công Ty Gia Bảo" đã được tạo trong hệ thống'
        )
        return
      }

      if (formType !== 'category') {
        if (values.parent != null && values.parent !== '') {
          payload.parent = values.parent
        } else if (!editingBuilding && parentForForm?.id != null) {
          payload.parent = parentForForm.id
        } else if (editingBuilding?.parent != null) {
          payload.parent = editingBuilding.parent
        }
      }

      if (formType === 'building') {
        const systemTypeIdsRaw = Array.isArray(values.system_type_ids)
          ? values.system_type_ids
          : []
        const systemTypeIds = systemTypeIdsRaw
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id))
        if (systemTypeIds.length === 0) {
          message.error('Vui lòng chọn ít nhất một hệ thống kỹ thuật')
          return
        }
        payload.system_type_ids = systemTypeIds
      }

      if (editingBuilding) {
        await api.put(`/buildings/${editingBuilding.id}/`, payload)
        message.success('Cập nhật thành công!')
      } else {
        await api.post('/buildings/', payload)
        message.success('Tạo mới thành công!')
      }

      setModalVisible(false)
      setEditingBuilding(null)
      setParentForForm(null)
      setSelectedCategoryInModal(null)
      buildingForm.resetFields()
      fetchBuildings()
      reloadHealth()
    } catch (error) {
      console.error('Error saving building:', error)
      console.error('Error response:', error.response?.data)
      if (payload) {
        console.error('Payload sent:', payload)
      }

      if (error.errorFields) {
        message.error('Vui lòng điền đầy đủ thông tin')
      } else {
        let errorMsg = 'Có lỗi xảy ra khi lưu'
        if (error.response?.data) {
          if (typeof error.response.data === 'string') {
            errorMsg = error.response.data
          } else if (error.response.data.detail) {
            errorMsg = error.response.data.detail
          } else if (error.response.data.message) {
            errorMsg = error.response.data.message
          } else if (error.response.data.organization) {
            errorMsg = `Lỗi tổ chức: ${
              Array.isArray(error.response.data.organization)
                ? error.response.data.organization.join(', ')
                : error.response.data.organization
            }`
          } else if (error.response.data.code) {
            errorMsg = `Lỗi mã: ${
              Array.isArray(error.response.data.code)
                ? error.response.data.code.join(', ')
                : error.response.data.code
            }`
          } else if (error.response.data.name) {
            errorMsg = `Lỗi tên: ${
              Array.isArray(error.response.data.name)
                ? error.response.data.name.join(', ')
                : error.response.data.name
            }`
          } else if (error.response.data.parent) {
            errorMsg = [].concat(error.response.data.parent).join(', ')
          } else {
            const first = Object.values(error.response.data)[0]
            errorMsg = first ? [].concat(first).join(', ') : errorMsg
          }
        }
        message.error(errorMsg)
      }
    } finally {
      setSavingBuilding(false)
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
      const clearingSelection =
        filters.building === id || filters.zone === id || filters.category === id
      if (clearingSelection) {
        setDetailOpen(false)
        setFilters((prev) => {
          if (prev.building === id) return { ...prev, building: null }
          if (prev.zone === id) return { ...prev, zone: null, building: null }
          if (prev.category === id) {
            return { ...prev, category: null, zone: null, building: null }
          }
          return prev
        })
      }
      fetchBuildings()
      reloadHealth()
    } catch (error) {
      message.error({
        content: error?.response?.data?.detail || 'Lỗi khi xóa',
        duration: 6,
      })
    }
  }

  const handleEditCategory = (category) => {
    handleShowModal('category', null, category)
  }

  const handleEditZone = (zone) => {
    const parent =
      zone.parent != null
        ? buildings.find((b) => b.id === zone.parent && b.building_type === 'category') || {
            id: zone.parent,
          }
        : filters.category != null
          ? { id: filters.category }
          : null
    handleShowModal('zone', parent, zone)
  }

  const getCategories = () => getCategoriesFromTree(buildingsTree)
  const getZonesByCategory = (categoryId) =>
    getZonesByCategoryFromTree(buildingsTree, categoryId)
  const getBuildingsByZone = (zoneId) => getBuildingsByZoneFromTree(buildingsTree, zoneId)

  // Công trình nằm dưới Danh mục → Khu vực (dùng cho lọc theo tình trạng trên mọi khu vực)
  const buildingsById = useMemo(
    () => new Map(buildings.filter((b) => b?.id != null).map((b) => [String(b.id), b])),
    [buildings]
  )
  const catalogBuildings = useMemo(
    () =>
      buildings
        .filter((b) => isCatalogBuilding(b, buildingsById))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi', { sensitivity: 'base' })),
    [buildings, buildingsById]
  )
  const zoneNameOf = (building) => buildingsById.get(String(building.parent))?.name || ''

  const getModalSystemTypeOptions = () => {
    const fromMaster = Array.isArray(systemTypes) ? systemTypes : []
    const fromBuilding = Array.isArray(editingBuilding?.system_types)
      ? editingBuilding.system_types
      : []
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

  const handleFilterChange = (key, value) => {
    setFilters((prev) => {
      const newFilters = { ...prev, [key]: value }

      if (key === 'category') {
        newFilters.zone = null
        newFilters.building = null
      } else if (key === 'zone') {
        newFilters.building = null
      }

      return newFilters
    })

    if (key === 'category' || key === 'zone') {
      setDetailOpen(false)
    }
  }

  const handleSelectCategory = (id) => {
    // Toggle off when clicking the active category
    handleFilterChange('category', filters.category === id ? null : id)
    if (isMobile) setNavDrawerOpen(false)
  }

  const handleSelectZone = (id) => {
    handleFilterChange('zone', filters.zone === id ? null : id)
    if (isMobile && filters.zone !== id) {
      setNavDrawerOpen(false)
    }
  }

  const handleClearSelection = () => {
    setFilters(EMPTY_FILTERS)
    setDetailOpen(false)
  }

  const handleBuildingRowClick = (building, e) => {
    if (building.building_type !== 'building') return
    if (
      e?.target?.closest?.('button') ||
      e?.target?.closest?.('a') ||
      e?.target?.closest?.('.ant-popconfirm')
    ) {
      return
    }
    // Đang lọc trên mọi khu vực: chọn luôn danh mục / khu vực của công trình để URL và cột trái khớp
    const zone = buildingsById.get(String(building.parent))
    const category = zone ? buildingsById.get(String(zone.parent)) : null
    setFilters((prev) =>
      healthFilter && zone && category
        ? { category: category.id, zone: zone.id, building: building.id }
        : { ...prev, building: building.id }
    )
    setDetailOpen(true)
  }

  const handleOpenDashboard = (building) => {
    navigate(`/buildings/${building.id}/dashboard`, {
      state: buildFromBuildingsNavState({
        filters: { ...filters, building: building.id },
        detailOpen: true,
      }),
    })
  }

  const handleCloseDetail = () => {
    setDetailOpen(false)
  }

  const handleCopyLink = async () => {
    try {
      const loc = buildBuildingsListLocation({ filters, detailOpen })
      const url = `${window.location.origin}${loc.pathname}${loc.search}`
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
      } else {
        const input = document.createElement('input')
        input.value = url
        document.body.appendChild(input)
        input.select()
        document.execCommand('copy')
        document.body.removeChild(input)
      }
      message.success('Đã sao chép liên kết lựa chọn hiện tại')
    } catch (error) {
      console.error('Copy link failed:', error)
      message.error('Không sao chép được liên kết')
    }
  }

  const categories = getCategories()
  const zones = filters.category ? getZonesByCategory(filters.category) : []
  const masterBuildings = healthFilter
    ? catalogBuildings.filter((b) => HEALTH_FILTERS[healthFilter].match(healthById[b.id]))
    : filters.zone
      ? getBuildingsByZone(filters.zone)
      : []
  const selectedCategoryNode =
    filters.category != null
      ? categories.find((c) => c.id === filters.category) ||
        buildings.find((b) => b.id === filters.category && b.building_type === 'category')
      : null
  const selectedZoneNode =
    filters.zone != null
      ? buildings.find((b) => b.id === filters.zone && b.building_type === 'zone') ||
        zones.find((z) => z.id === filters.zone)
      : null
  const selectedBuilding =
    filters.building != null
      ? masterBuildings.find((b) => b.id === filters.building) ||
        buildings.find((b) => b.id === filters.building && b.building_type === 'building')
      : null

  const selectionLabel = [
    selectedCategoryNode?.name,
    selectedZoneNode?.name,
  ]
    .filter(Boolean)
    .join(' / ')

  const hasSelection = !!(filters.category || filters.zone || filters.building)

  const toggleHealth = (key) => {
    setHealthFilter((prev) => (prev === key ? null : key))
  }

  const hs = healthSummary
  const healthCards = [
    {
      key: 'all',
      label: 'Công trình hoạt động',
      value: hs?.buildings,
      tone: 'neutral',
      icon: <HomeOutlined />,
      hint: hs ? `${hs.with_contract || 0} có HĐ · ${hs.no_contract || 0} chưa có HĐ` : null,
    },
    {
      key: 'overdue',
      label: 'Quá hạn bảo trì',
      value: hs?.overdue || 0,
      tone: hs?.overdue ? 'danger' : 'neutral',
      icon: <ExclamationCircleOutlined />,
      hint: 'Đã qua ngày bắt đầu đợt',
    },
    {
      key: 'due',
      label: 'Tới hạn ≤ 20 ngày',
      value: hs?.due || 0,
      tone: hs?.due ? 'warning' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: 'Đợt bắt đầu trong 20 ngày',
    },
    {
      key: 'in_progress',
      label: 'Đang bảo trì',
      value: hs?.in_progress || 0,
      tone: 'info',
      icon: <SyncOutlined />,
      hint: 'Có việc đang thực hiện trên Điều phối',
    },
    {
      key: 'expiring',
      label: `HĐ hết / sắp hết hạn`,
      value: hs?.expiring || 0,
      tone: hs?.expiring ? 'warning' : 'neutral',
      icon: <FileProtectOutlined />,
      hint: `Trong ${expiringDays} ngày tới`,
    },
    {
      key: 'incidents',
      label: 'Có sự cố đang mở',
      value: hs?.with_incidents || 0,
      tone: hs?.with_incidents ? 'danger' : 'neutral',
      icon: <WarningOutlined />,
    },
  ]

  const navColumns = (
    <>
      <CategoryColumn
        categories={categories}
        selectedCategoryId={filters.category}
        onSelect={handleSelectCategory}
        onEdit={handleEditCategory}
        onDelete={handleDelete}
        canEdit={canEdit}
        canDelete={canDelete}
      />
      {!isMobile && (
        <ZoneColumn
          zones={zones}
          selectedZoneId={filters.zone}
          selectedCategoryId={filters.category}
          onSelect={handleSelectZone}
          onEdit={handleEditZone}
          onDelete={handleDelete}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      )}
    </>
  )

  const masterList = (
    <BuildingMasterList
      buildings={masterBuildings}
      selectedBuildingId={filters.building}
      zoneId={filters.zone}
      hasCategory={!!filters.category}
      hasZone={!!filters.zone}
      selectionLabel={selectionLabel}
      categoryName={selectedCategoryNode?.name || ''}
      zones={zones}
      selectedZoneId={filters.zone}
      onSelectZone={handleSelectZone}
      onOpenNav={isMobile ? () => setNavDrawerOpen(true) : undefined}
      onRowClick={handleBuildingRowClick}
      onShowModal={handleShowModal}
      onDelete={handleDelete}
      onOpenDashboard={handleOpenDashboard}
      onAddBuilding={() => handleShowModal('building', selectedZoneNode || undefined)}
      canCreate={canCreate}
      canEdit={canEdit}
      canDelete={canDelete}
      isMobile={isMobile}
      healthById={healthById}
      healthFilter={healthFilter}
      healthFilterLabel={healthFilter ? HEALTH_FILTERS[healthFilter].label : ''}
      onClearHealthFilter={() => setHealthFilter(null)}
      onHealthFilterChange={setHealthFilter}
      zoneNameOf={zoneNameOf}
    />
  )

  const detailPanelProps = {
    open: detailOpen,
    building: selectedBuilding,
    onClose: handleCloseDetail,
    onEdit: (building) =>
      handleShowModal('building', building.parent ? { id: building.parent } : null, building),
    onDelete: (building) => handleDelete(building.id),
    onOpenDashboard: handleOpenDashboard,
    canEdit,
    canDelete,
    health: selectedBuilding ? healthById[selectedBuilding.id] || null : null,
    healthLoading,
    onOpenPlans: (building) =>
      navigate(`/maintenance/projects?tab=plan&all_dots=1&building=${building.id}`),
  }

  return (
    <BuildingsPageShell
      className={isMobile ? 'buildings-page--mobile' : ''}
      extra={
        <>
          <Drawer
            title="Chọn danh mục"
            placement="bottom"
            height="auto"
            open={isMobile && navDrawerOpen}
            onClose={() => setNavDrawerOpen(false)}
            className="buildings-nav-drawer mnt-m-filter-drawer"
            styles={{
              body: { paddingBottom: 16, maxHeight: '75vh', overflowY: 'auto' },
            }}
            destroyOnClose={false}
          >
            <div className="buildings-split__nav buildings-split__nav--drawer">{navColumns}</div>
          </Drawer>

          <Drawer
            className="buildings-detail-drawer mnt-form-drawer"
            title={selectedBuilding?.name || 'Chi tiết công trình'}
            placement="right"
            width={isMobile ? '100%' : Math.min(420, typeof window !== 'undefined' ? window.innerWidth - 24 : 420)}
            open={isMobile && detailOpen}
            onClose={handleCloseDetail}
            destroyOnClose={false}
          >
            <BuildingDetailPanel {...detailPanelProps} showHeader={false} />
          </Drawer>

          <UnplacedBuildingsDrawer
            open={unplacedOpen}
            rows={unplaced.rows}
            loading={unplaced.loading}
            isMobile={isMobile}
            canEdit={canEdit}
            canDelete={canDelete}
            allBuildings={buildings}
            onClose={() => setUnplacedOpen(false)}
            onPlace={async (row) => {
              try {
                const res = await api.get(`/buildings/${row.id}/`)
                setUnplacedOpen(false)
                handleShowModal('building', null, res.data)
              } catch (err) {
                message.error(getApiErrorMessage(err, 'Không mở được công trình'))
              }
            }}
            onChanged={() => { unplaced.reload(); fetchBuildings() }}
          />

          <BuildingFormModal
            open={modalVisible}
            formType={formType}
            editingBuilding={editingBuilding}
            parentForForm={parentForForm}
            buildingForm={buildingForm}
            organizations={organizations}
            buildings={buildings}
            buildingsTree={buildingsTree}
            selectedCategoryInModal={selectedCategoryInModal}
            onSelectedCategoryChange={setSelectedCategoryInModal}
            systemTypeOptions={getModalSystemTypeOptions()}
            onCancel={handleCancelModal}
            onOk={handleSaveBuilding}
            saving={savingBuilding}
            isMobile={isMobile}
          />
        </>
      }
    >
      {canEdit && (
        <UnplacedBuildingsBar count={unplaced.rows.length} onOpen={() => setUnplacedOpen(true)} />
      )}
      <StatCards
        className="buildings-health-stats"
        loading={healthLoading && !hs}
        items={healthCards}
        activeKey={healthFilter}
        onItemClick={(key) => (key === 'all' ? setHealthFilter(null) : toggleHealth(key))}
      />
      {/* Thanh công cụ: trái = nút chính Thêm (theo ngữ cảnh cây, ▾ = loại khác) · phải = thao tác phụ */}
      {!isMobile && (canCreate || hasSelection) && (
        <div className="buildings-page__toolbar">
          <QuickAddButtons
            canCreate={canCreate}
            onShowModal={handleShowModal}
            selectedCategory={selectedCategoryNode}
            selectedZone={selectedZoneNode}
          />
          {hasSelection && (
            <Space wrap size={8} className="buildings-tab-actions">
              <Tooltip title="Sao chép đường dẫn kèm danh mục / khu vực / công trình đang chọn">
                <Button icon={<LinkOutlined />} onClick={handleCopyLink}>
                  Sao chép link
                </Button>
              </Tooltip>
              <Button icon={<ClearOutlined />} onClick={handleClearSelection}>
                Bỏ chọn
              </Button>
            </Space>
          )}
        </div>
      )}

      <div className="buildings-page__tab-body">
        <Spin spinning={loading} className="buildings-split-spin">
          <div className={`buildings-split${isMobile ? ' is-mobile' : ''}`}>
            {!isMobile && <div className="buildings-split__nav">{navColumns}</div>}

            <div className="buildings-split__main">
              {isMobile ? (
                masterList
              ) : (
                <BuildingsSplitPane
                  showRight={detailOpen}
                  left={masterList}
                  right={<BuildingDetailPanel {...detailPanelProps} showHeader />}
                />
              )}
            </div>
          </div>
        </Spin>
      </div>
    </BuildingsPageShell>
  )
}

export default BuildingsPage
