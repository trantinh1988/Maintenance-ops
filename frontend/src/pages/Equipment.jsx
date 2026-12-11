import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Card,
  Button,
  Tag,
  Drawer,
  Form,
  Input,
  message,
  Tooltip,
  Popconfirm,
  Empty,
  Tabs,
  Table,
  Pagination,
  Space,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ToolOutlined,
  WarningOutlined,
  AppstoreOutlined,
  ApartmentOutlined,
  HomeOutlined,
  ExclamationCircleOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { getCategories, getZones, getZonesByCategory, getBuildingsByZone, getBuildingsByCategory } from './Maintenance/utils'
import { BulkBar, ExportMenu, ReloadButton, RowActions, StatCards, StatusTag, TabLabel } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import { useAuthStore } from '../store/authStore'
import { hasPermission } from '../utils/permissions'
import {
  EQUIPMENT_STATUS_OPTIONS,
  buildBuildingIndex,
  buildCoverageTable,
  equipmentSpecText,
  getEquipmentStatusLabel,
  getEquipmentStatusTone,
} from './equipment/equipmentReportData'
import { openEquipmentReportPrint } from './equipment/equipmentReportHtml'
import { exportEquipmentExcel } from './equipment/equipmentReportExcel'
import { buildStatsStripItems } from './equipment/equipmentFilterHelpers'
import {
  EquipmentStatsStrip,
  EquipmentDetailModal,
} from './equipment/components'
import EquipmentFormDrawer from './equipment/components/EquipmentFormDrawer'
import { EquipmentThumb, EquipmentThumbEmpty } from './equipment/components/EquipmentPhotoParts'
import useIsMobile from '../hooks/useIsMobile'
import FilterBar from '../components/filters/FilterBar'
import { buildZoneTreeData, placeValue } from '../components/filters/filterBarModel'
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
  const [formDefaults, setFormDefaults] = useState(null)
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
  const [systemTypeForm] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [allEquipment, setAllEquipment] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [statsData, setStatsData] = useState([])
  const [selectedRowKeys, setSelectedRowKeys] = useState([])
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
      const response = await api.get('/buildings/?tree=true')
      setBuildingsTree(sortTreeByIdAsc(getResponseData(response) || []))
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
    }
  }

  const fetchAllBuildings = async () => {
    try {
      const response = await api.get('/buildings/?building_type=building')
      setAllBuildings(getResponseData(response))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setAllBuildings([])
    }
  }

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types/')
      setSystemTypes(getResponseData(response))
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    }
  }

  // Công trình → khu vực / danh mục: tính một lần, dùng cho bảng, mobile, chi tiết, xuất báo cáo
  const buildingIndex = useMemo(() => buildBuildingIndex(buildingsTree), [buildingsTree])
  const placeOf = (record) => {
    const id = typeof record?.building === 'object' && record.building ? record.building.id : (record?.building ?? record?.building_id)
    return (id != null && buildingIndex.get(String(id))) || null
  }

  const singleOf = (value) => (Array.isArray(value) ? (value.length === 1 ? value[0] : null) : value || null)

  const handleCreate = () => {
    setEditingEquipment(null)
    // Đang lọc đúng một công trình / hệ thống → điền sẵn vào form
    setFormDefaults({
      building: singleOf(filters.building),
      system_type: singleOf(filters.system_type),
    })
    setModalVisible(true)
  }

  const handleEdit = (record) => {
    if (!record) return
    setEditingEquipment(record)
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
        handleEdit(data)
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
  // Thêm / xóa ảnh thiết bị: chỉ tải lại danh sách (ảnh đại diện), không cần số liệu
  const refreshPhotos = () => fetchEquipment(false)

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
  }

  const openEquipmentDetail = (record) => {
    if (!record) return
    const place = placeOf(record)
    setDetailEquipment({
      ...record,
      zone_name: place?.zoneName || record.zone_name || null,
      category_name: place?.categoryName || record.category_name || null,
    })
    setDetailOpen(true)
  }

  const closeEquipmentDetail = () => {
    setDetailOpen(false)
    setDetailEquipment(null)
  }

  const handleEditFromDetail = (record) => {
    closeEquipmentDetail()
    handleEdit(record)
  }

  const handleDeleteFromDetail = async (record) => {
    closeEquipmentDetail()
    await handleDelete(record.id)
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
    const id = typeof buildingValue === 'object' && buildingValue !== null ? buildingValue.id : buildingValue
    const place = id != null ? buildingIndex.get(String(id)) : null
    return { zoneName: place?.zoneName || '-', categoryName: place?.categoryName || '-' }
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

  // Cột bảng — cùng kiểu danh sách đã làm lại (Công trình bảo trì, Điều phối…):
  // ô chính 2 dòng (tên + dòng phụ), trạng thái bằng StatusTag, thao tác luôn hiện ở cột cuối.
  const muted = (text) => <span className="eq-cell__muted">{text}</span>
  const equipmentColumns = [
    {
      title: 'Thiết bị',
      key: 'name',
      width: 320,
      render: (_, record) => {
        const sub = [record.model, record.serial_number ? `SN ${record.serial_number}` : null].filter(Boolean).join(' · ')
        return (
          <div className="eq-cell-with-thumb">
            {record.cover_photo_id ? (
              <EquipmentThumb
                equipmentId={record.id}
                photoId={record.cover_photo_id}
                title={`${record.photo_count} ảnh — bấm để xem`}
                onClick={() => openEquipmentDetail(record)}
              />
            ) : (
              <EquipmentThumbEmpty />
            )}
            <div className="eq-cell">
              <span className="eq-cell__main">{record.name || '—'}</span>
              <span className="eq-cell__sub" title={sub}>{sub || 'Chưa có model'}</span>
            </div>
          </div>
        )
      },
    },
    {
      title: 'Công trình',
      key: 'building',
      width: 240,
      render: (_, record) => {
        const zone = placeOf(record)?.zoneName
        return (
          <div className="eq-cell">
            <span className="eq-cell__main" style={{ fontWeight: 400 }}>{record.building_name || '—'}</span>
            {zone ? <span className="eq-cell__sub">{zone}</span> : null}
          </div>
        )
      },
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 150,
      render: (text) => text || muted('—'),
    },
    {
      title: 'SL',
      dataIndex: 'quantity',
      key: 'quantity',
      width: 64,
      align: 'right',
      render: (qty) => <span className="eq-qty">{Number(qty || 1).toLocaleString('vi-VN')}</span>,
    },
    {
      title: 'Thông số',
      key: 'spec',
      width: 150,
      responsive: ['xl'],
      render: (_, record) => equipmentSpecText(record) || muted('—'),
    },
    {
      title: 'Tình trạng',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <StatusTag tone={getEquipmentStatusTone(status)}>{getEquipmentStatusLabel(status)}</StatusTag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      fixed: 'right',
      width: 72,
      align: 'center',
      render: (_, record) => (
        // Bấm dòng = Xem chi tiết; Sửa / Xóa gom trong "⋯" (max={1} → không nút nào nằm ngoài menu)
        <RowActions
          max={1}
          actions={[
            { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => handleEdit(record) },
            {
              key: 'delete',
              label: 'Xóa',
              icon: <DeleteOutlined />,
              danger: true,
              hidden: !canDelete,
              confirm: 'Xóa thiết bị này?',
              onClick: () => handleDelete(record.id),
            },
          ]}
        />
      ),
    },
  ]

  const exportScope = selectedRowKeys.length > 0 ? `${selectedRowKeys.length} thiết bị đã chọn` : 'theo bộ lọc'
  const toolbarRight = (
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
  )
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
    right: toolbarRight,
  }
  // Mobile: Làm mới / Xuất nằm trong thanh công cụ của tab — đặt ở thanh tab thì nhãn tab đầu bị cắt.
  const tabBarExtra = isMobile ? undefined : tabBarExtraContent


  const filterBuildings = getBuildingsForFilter()
  const statsStripItems = buildStatsStripItems(statsByCategory)

  // Thanh lọc chung (thay ô tìm + nút Bộ lọc + khung lọc / drawer Lọc cũ)
  // Nơi = Danh mục / Khu vực (cây không có công trình — Công trình chọn nhiều ở chip riêng)
  const placeTreeZones = buildZoneTreeData(buildingsTree)
  const equipmentFilterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.search,
        options: [],
        placeholder: 'Tên, model, serial number',
        onChange: (v) => handleFilterChange('search', v || ''),
      }}
      fields={[
        {
          key: 'place',
          label: 'Nơi',
          type: 'tree',
          width: 160,
          treeData: placeTreeZones,
          value: placeValue({ category: filters.category, zone: filters.zone }),
          onChange: (v) => {
            const [prefix, raw] = String(v || '').split(':')
            const id = Number(raw)
            setFilters((prev) => ({
              ...prev,
              category: prefix === 'c' && Number.isFinite(id) ? id : null,
              zone: prefix === 'z' && Number.isFinite(id) ? id : null,
              building: [],
            }))
          },
        },
        {
          key: 'building',
          label: 'Công trình',
          multiple: true,
          width: 200,
          value: Array.isArray(filters.building) ? filters.building : [],
          options: filterBuildings.map((b) => ({ value: b.id, label: b.name })),
          onChange: (v) => handleFilterChange('building', v || []),
        },
        {
          key: 'system_type',
          label: 'Hệ thống',
          multiple: true,
          width: 180,
          value: Array.isArray(filters.system_type) ? filters.system_type : [],
          options: systemTypes.map((st) => ({ value: st.id, label: st.name })),
          onChange: (v) => handleFilterChange('system_type', v || []),
        },
        {
          key: 'status',
          label: 'Trạng thái',
          value: filters.status,
          options: EQUIPMENT_STATUS_OPTIONS,
          onChange: (v) => handleFilterChange('status', v),
        },
      ]}
      onReset={handleResetFilters}
      summary={!loading ? `${totalCount.toLocaleString('vi-VN')} dòng` : null}
    />
  )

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
          tabBarExtraContent={tabBarExtra}
          items={[
            {
              key: 'category',
              label: <TabLabel icon={<AppstoreOutlined />} label={isMobile ? 'Danh sách' : 'Danh sách thiết bị'} count={totalCount} />,
              children: isMobile ? (
                <div className="equipment-list-layout">
                  <div className="mnt-m-toolbar">
                    <div className="mnt-m-toolbar-row">
                      {canCreate && (
                        <Button
                          type="primary"
                          icon={<PlusOutlined />}
                          onClick={handleCreate}
                          className="mnt-m-btn-add mnt-m-btn-add-text"
                        >
                          Thêm thiết bị
                        </Button>
                      )}
                      <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>{toolbarRight}</div>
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

                  {equipmentFilterBar}


                  <EquipmentMobileList
                    items={equipment}
                    loading={loading}
                    placeOf={placeOf}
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
                  {equipmentFilterBar}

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
                    scroll={{ x: 960 }}
                    size="middle"
                  />
                </div>
              ),
            },
            {
              key: 'coverage',
              label: (
                <TabLabel
                  icon={<ApartmentOutlined />}
                  label={isMobile ? 'Theo CT' : 'Theo công trình'}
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
                        <Button
                          type="primary"
                          icon={<PlusOutlined />}
                          onClick={handleCreateSystemType}
                          className="mnt-m-btn-add mnt-m-btn-add-text"
                        >
                          Thêm hệ thống
                        </Button>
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
        canDelete={canDelete}
        onPhotosChanged={refreshPhotos}
        onEdit={handleEditFromDetail}
        onDelete={handleDeleteFromDetail}
      />

      <EquipmentFormDrawer
        open={modalVisible}
        editing={editingEquipment}
        defaults={formDefaults}
        buildingsTree={buildingsTree}
        buildingIndex={buildingIndex}
        systemTypes={systemTypes}
        isMobile={isMobile}
        canUploadPhotos={canEdit}
        onPhotosChanged={refreshPhotos}
        onClose={closeEquipmentDrawer}
        onSaved={refreshAfterChange}
      />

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
