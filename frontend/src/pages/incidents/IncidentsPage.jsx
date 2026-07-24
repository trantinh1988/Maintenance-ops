import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Table,
  Tag,
  Space,
  Button,
  Card,
  Select,
  Form,
  Popconfirm,
  Tooltip,
  Empty,
  message,
  Badge,
  DatePicker,
  Spin,
} from 'antd'
import {
  PlusOutlined,
  DeleteOutlined,
  EyeOutlined,
  EditOutlined,
  FilterOutlined,
  ReloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData } from '../../utils/api'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../../utils/incidentRepairQuery'
import ModuleActionBar from '../../components/incidentsRepairs/ModuleActionBar'
import ListPaginationBar from '../../components/incidentsRepairs/ListPaginationBar'
import {
  colorIncidentPriority,
  colorIncidentStatus,
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../constants/incidentRepairLabels'
import {
  getCategories,
  getZonesByCategory,
  getBuildingsByCategory,
  getBuildingsByZone,
  findCategoryForBuilding,
  findZoneForBuilding,
} from '../Maintenance/utils'
import { useBuildingsTree, useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../Maintenance/hooks'
import ExportMenuButton from '../Maintenance/components/ExportMenuButton'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import useIsMobile from '../../hooks/useIsMobile'
import { useModulePermission } from '../../hooks/useModulePermission'
import IncidentStatusStrip from './components/IncidentStatusStrip'
import IncidentFilters from './components/IncidentFilters'
import IncidentFormDrawer from './components/IncidentFormDrawer'
import IncidentDetailDrawer from './components/IncidentDetailDrawer'
import IncidentTransferModal from './components/IncidentTransferModal'
import IncidentsMobileList from './components/mobile/IncidentsMobileList'
import { useIncidentLookups } from './hooks/useIncidentLookups'
import { useIncidentKpi } from './hooks/useIncidentKpi'
import {
  exportIncidentsListExcel,
  exportIncidentsListPdf,
  printIncidentsList,
  resolveIncidentFilterLabels,
} from './exportHelpers'
import { generateIncidentCode } from './incidentCode'
import {
  EMPTY_FILTERS,
  PRIORITY_OPTIONS,
  STATUS_OPTIONS,
  buildIncidentPayload,
  buildYearOptions,
  collectZonesFromTree,
  formatDateTime,
  getApiErrorMessage,
  getEquipmentIds,
  mergeIncidentFiltersFromSearchParams,
  parseIncidentFiltersFromSearchParams,
  parseOperatingYearFromSearchParams,
} from './utils'
import './incidents.css'
import '../Maintenance/maintenance.css'

const { RangePicker } = DatePicker

const getStoredOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

const IncidentsPage = () => {
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const { canCreate, canEdit, canDelete } = useModulePermission('incidents')
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [incidents, setIncidents] = useState([])
  const [loading, setLoading] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [transferNotice, setTransferNotice] = useState(null)
  const [selectedIncident, setSelectedIncident] = useState(null)
  const [form] = Form.useForm()
  const [transferForm] = Form.useForm()
  const selectedBuildingInForm = Form.useWatch('building_id', form)
  const selectedSystemTypeInForm = Form.useWatch('system_type_id', form)

  const { buildingsTree } = useBuildingsTree()
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedZone, setSelectedZone] = useState(null)
  const [pendingEditIncident, setPendingEditIncident] = useState(null)

  // Hydrate from URL on first render so the first fetch already applies month/status from Tổng quan
  const [filters, setFilters] = useState(() => parseIncidentFiltersFromSearchParams(searchParams))
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const incidentsFetchingRef = useRef(false)
  const pendingFetchRef = useRef(null)
  const bypassCacheOnceRef = useRef(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)

  const [activeOperatingYear, setActiveOperatingYear] = useState(() =>
    parseOperatingYearFromSearchParams(searchParams, getStoredOperatingYear()),
  )
  const { years: operatingYearsList } = useOperatingYears()

  const {
    buildings,
    users,
    systemTypes,
    equipment,
    setEquipment,
    fetchEquipment,
    clearFormLookups,
  } = useIncidentLookups()

  const kpiMonth = useMemo(() => {
    if (!filters.dateRange || filters.dateRange.length !== 2) return null
    const [start, end] = filters.dateRange
    if (start.isSame(end, 'month')) return start.month() + 1
    return null
  }, [filters.dateRange])

  const { kpi, loading: kpiLoading, refresh: refreshKpi } = useIncidentKpi({
    operatingYear: activeOperatingYear,
    month: kpiMonth,
  })

  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  // Keep latest filter/year/tree in refs so a queued refetch after in-flight request
  // still applies the month/status from Tổng quan (avoids stale closure).
  const filtersRef = useRef(filters)
  const yearRef = useRef(activeOperatingYear)
  const buildingsTreeRef = useRef(buildingsTree)
  const paginationRef = useRef(pagination)
  filtersRef.current = filters
  yearRef.current = activeOperatingYear
  buildingsTreeRef.current = buildingsTree
  paginationRef.current = pagination

  const resolveBuildingIdsForFilters = (f = filtersRef.current, tree = buildingsTreeRef.current) => {
    if (f.building && f.building !== 'all') {
      return [f.building]
    }
    if (f.zone && f.zone !== 'all') {
      return getBuildingsByZone(tree, f.zone).map((b) => b.id)
    }
    if (f.category && f.category !== 'all') {
      return getBuildingsByCategory(tree, f.category).map((b) => b.id)
    }
    return []
  }

  const buildIncidentParams = (page, pageSize, bypassCache = false) => {
    const f = filtersRef.current
    const params = {
      page,
      page_size: pageSize,
      cache_ttl: bypassCache ? 0 : 60,
    }
    if (yearRef.current) params.operating_year = yearRef.current
    if (f.status && f.status !== 'all') params.status = f.status
    if (f.priority && f.priority !== 'all') params.priority = f.priority
    const buildingIds = resolveBuildingIdsForFilters()
    if (buildingIds.length > 0) params.building_ids = buildingIds.join(',')
    if (f.dateRange && f.dateRange.length === 2) {
      params.start_date = f.dateRange[0].format('YYYY-MM-DD')
      params.end_date = f.dateRange[1].format('YYYY-MM-DD')
    }
    if (f.search?.trim()) params.search = f.search.trim()
    return params
  }

  const fetchIncidents = async (
    showLoading = true,
    overridePage = null,
    overridePageSize = null,
    bypassCache = false,
  ) => {
    const shouldBypass = bypassCache || bypassCacheOnceRef.current
    if (bypassCacheOnceRef.current) bypassCacheOnceRef.current = false
    // Mutation refresh (bypass) không bị chặn bởi request đang chạy
    if (incidentsFetchingRef.current && !shouldBypass) {
      // Queue latest filter-driven request so month/status from URL is not dropped
      pendingFetchRef.current = {
        showLoading,
        overridePage,
        overridePageSize,
        bypassCache: false,
      }
      return
    }
    incidentsFetchingRef.current = true
    try {
      if (showLoading) setLoading(true)
      const page = overridePage ?? paginationRef.current.current
      const pageSize = overridePageSize ?? paginationRef.current.pageSize
      const response = await api.get('/incidents', {
        params: buildIncidentParams(page, pageSize, shouldBypass),
        timeout: 30000,
      })
      const { results, count } = parsePaginatedList(response)
      setIncidents(results)
      setTotalCount(count)
    } catch (error) {
      const status = error?.response?.status
      if (status !== 504 && status !== 502 && error?.code !== 'ECONNABORTED') {
        message.error('Lỗi khi tải danh sách sự cố')
      }
      console.error(error)
      setIncidents([])
      setTotalCount(0)
    } finally {
      incidentsFetchingRef.current = false
      if (showLoading) setLoading(false)
      const pending = pendingFetchRef.current
      if (pending) {
        pendingFetchRef.current = null
        fetchIncidents(
          pending.showLoading,
          pending.overridePage,
          pending.overridePageSize,
          pending.bypassCache,
        )
      }
    }
  }

  /** Làm mới danh sách ngay sau tạo/sửa/xóa/chuyển — bỏ cache server */
  const refreshIncidentsList = (page = 1) => {
    bypassCacheOnceRef.current = true
    setPagination((p) => ({ ...p, current: page }))
    return fetchIncidents(true, page, pagination.pageSize, true)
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
    setPagination((p) => ({ ...p, current: 1 }))
    fetchIncidents(true, 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, activeOperatingYear])

  useEffect(() => {
    setFilters((prev) => mergeIncidentFiltersFromSearchParams(prev, searchParams))
    const yearFromUrl = parseOperatingYearFromSearchParams(searchParams, null)
    if (yearFromUrl != null) setActiveOperatingYear(yearFromUrl)
  }, [searchParams])

  // Deep-link: /incidents?id=123 → mở drawer chi tiết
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
    handleViewDetail({ id })
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const filteredZones = useMemo(() => {
    if (!buildingsTree) return []
    if (!filters.category || filters.category === 'all') {
      return collectZonesFromTree(buildingsTree)
    }
    return getZonesByCategory(buildingsTree, filters.category)
  }, [buildingsTree, filters.category])

  const filteredBuildings = useMemo(() => {
    if (!buildingsTree) return buildings
    if (filters.zone && filters.zone !== 'all') {
      return getBuildingsByZone(buildingsTree, filters.zone)
    }
    if (filters.category && filters.category !== 'all') {
      return getBuildingsByCategory(buildingsTree, filters.category)
    }
    return buildings
  }, [buildingsTree, filters.category, filters.zone, buildings])

  const categories = useMemo(() => {
    if (!buildingsTree) return []
    return getCategories(buildingsTree)
  }, [buildingsTree])

  const formFilteredZones = useMemo(() => {
    if (!buildingsTree || !selectedCategory) return []
    return getZonesByCategory(buildingsTree, selectedCategory)
  }, [buildingsTree, selectedCategory])

  const formFilteredBuildings = useMemo(() => {
    if (!buildingsTree || !selectedZone) return []
    return getBuildingsByZone(buildingsTree, selectedZone)
  }, [buildingsTree, selectedZone])

  useEffect(() => {
    if (!formOpen) return
    if (selectedBuildingInForm && selectedSystemTypeInForm) {
      fetchEquipment(selectedBuildingInForm, selectedSystemTypeInForm)
    } else {
      setEquipment([])
    }
  }, [
    formOpen,
    selectedBuildingInForm,
    selectedSystemTypeInForm,
    fetchEquipment,
    setEquipment,
  ])

  const formSystemTypeOptions = useMemo(() => {
    const options = [...systemTypes]
    if (formOpen && selectedIncident) {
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
  }, [systemTypes, selectedIncident, formOpen])

  const equipmentOptions = useMemo(() => {
    const map = new Map()
    ;(equipment || []).forEach((eq) => {
      if (eq?.id != null) map.set(eq.id, eq)
    })
    if (formOpen && selectedIncident?.equipment_list) {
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
  }, [equipment, selectedIncident, formOpen])

  const resetFormState = () => {
    setSelectedIncident(null)
    setSelectedCategory(null)
    setSelectedZone(null)
    setPendingEditIncident(null)
    clearFormLookups()
    form.resetFields()
  }

  const closeForm = () => {
    setFormOpen(false)
    resetFormState()
  }

  const handleCreate = () => {
    resetFormState()
    setFormOpen(true)
  }

  const handleViewDetail = async (incident) => {
    setSelectedIncident(incident)
    setDetailOpen(true)
    setDetailLoading(true)
    try {
      const incidentId = incident?.id || incident
      if (!incidentId) {
        message.error('Không tìm thấy ID sự cố')
        return
      }
      const response = await api.get(`/incidents/${incidentId}/`)
      setSelectedIncident(response.data)
    } catch (error) {
      console.error('Error fetching incident details:', error)
      message.error(getApiErrorMessage(error, 'Lỗi khi tải chi tiết sự cố'))
    } finally {
      setDetailLoading(false)
    }
  }

  const handleTransfer = async (values) => {
    const incidentId = selectedIncident?.id
    if (!incidentId) {
      message.error('Không tìm thấy sự cố để chuyển giao')
      return
    }
    const toUser = users.find((u) => u.id === values.to_user_id)
    const fallbackName = toUser?.full_name || toUser?.username || `User #${values.to_user_id}`
    try {
      // DRF action: POST /incidents/:id/transfer/
      const res = await api.post(`/incidents/${incidentId}/transfer/`, {
        to_user_id: values.to_user_id,
        reason: values.reason || '',
        work_progress: values.work_progress || '',
        execution_date: values.execution_date
          ? dayjs(values.execution_date).format('YYYY-MM-DDTHH:mm:ss')
          : dayjs().format('YYYY-MM-DDTHH:mm:ss'),
      })
      const toUserName = res?.data?.to_user_name || fallbackName
      setTransferOpen(false)
      transferForm.resetFields()
      setTransferNotice({ toUserName, incidentId })
      message.success({
        content: `Đã chuyển cho ${toUserName}. Xem tại Công việc sự cố (có Thời gian) và trang Sự cố.`,
        duration: 6,
      })
      // Giữ danh sách hiện mọi sự cố chưa hoàn thành (không khóa chip "Đang XL")
      bypassCacheOnceRef.current = true
      setFilters((prev) => (
        prev.status && ['resolved', 'closed'].includes(prev.status)
          ? { ...prev, status: null }
          : prev
      ))
      await refreshIncidentsList(1)
      refreshKpi()
      await handleViewDetail({ id: incidentId })
    } catch (error) {
      console.error('Error transferring incident:', error)
      message.error(getApiErrorMessage(error, 'Lỗi khi chuyển giao'))
      throw error
    }
  }

  const openTransfer = (incident) => {
    if (!incident?.id) {
      message.error('Không tìm thấy sự cố để chuyển giao')
      return
    }
    if (
      ['resolved', 'closed'].includes(incident.status)
      || incident.urgent_work_status === 'completed'
    ) {
      message.warning('Sự cố đã hoàn thành — không thể chuyển giao')
      return
    }
    setSelectedIncident(incident)
    // Đóng drawer trước để Modal không bị che bởi mask Drawer
    setDetailOpen(false)
    transferForm.resetFields()
    transferForm.setFieldsValue({
      execution_date: dayjs().hour(8).minute(0).second(0).millisecond(0),
    })
    setTransferOpen(true)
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

    setDetailOpen(false)
    setSelectedIncident(fullIncident)
    setPendingEditIncident(fullIncident)
    const buildingId = fullIncident.building || fullIncident.building_id
    const systemTypeId = fullIncident.system_type || fullIncident.system_type_id
    const equipmentIds = getEquipmentIds(fullIncident)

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
    setFormOpen(true)
  }

  useEffect(() => {
    if (!formOpen) return
    const incident = pendingEditIncident || selectedIncident
    if (!incident || !buildingsTree) return

    const buildingId = incident.building || incident.building_id
    if (!buildingId) return

    const category = findCategoryForBuilding(buildingsTree, buildingId)
    const zoneId = findZoneForBuilding(buildingsTree, buildingId)
    const categoryId = category?.id || null

    const currentCategory = form.getFieldValue('category_id')
    const currentZone = form.getFieldValue('zone_id')
    const currentBuilding = form.getFieldValue('building_id')

    const shouldUpdateCascade =
      (currentCategory == null && categoryId != null)
      || (currentZone == null && zoneId != null)
      || (currentBuilding == null && buildingId != null)

    if (!shouldUpdateCascade) return

    setSelectedCategory(categoryId)
    setSelectedZone(zoneId)
    form.setFieldsValue({
      category_id: categoryId,
      zone_id: zoneId,
      building_id: buildingId,
    })
  }, [formOpen, pendingEditIncident, selectedIncident, buildingsTree, form])

  const handleDelete = async (incidentId) => {
    try {
      await api.delete(`/incidents/${incidentId}/`)
      message.success('Xóa sự cố thành công')
      await refreshIncidentsList(pagination.current)
      refreshKpi()
    } catch (error) {
      console.error('Delete error:', error)
      message.error(getApiErrorMessage(error, 'Lỗi khi xóa sự cố'))
    }
  }

  const handleSubmit = async (values) => {
    try {
      const incidentData = buildIncidentPayload(values)
      const isEdit = !!selectedIncident?.id

      if (isEdit) {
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

      closeForm()
      // Tạo mới: về trang 1 + bỏ cache để thấy ngay; sửa: refresh trang hiện tại
      if (!isEdit) {
        // Bỏ lọc trạng thái khác "open" để bản ghi mới không bị ẩn
        bypassCacheOnceRef.current = true
        setFilters((prev) => (
          prev.status && prev.status !== 'all' && prev.status !== 'open'
            ? { ...prev, status: null }
            : prev
        ))
        await refreshIncidentsList(1)
      } else {
        await refreshIncidentsList(pagination.current)
      }
      refreshKpi()
    } catch (error) {
      console.error('Submit error:', error)
      message.error(getApiErrorMessage(error, 'Có lỗi xảy ra'))
    }
  }

  const handleCategoryChange = (categoryId) => {
    setSelectedCategory(categoryId)
    setSelectedZone(null)
    form.setFieldsValue({
      zone_id: null,
      building_id: null,
      equipment_ids: [],
      title: selectedIncident?.id ? form.getFieldValue('title') : undefined,
    })
    setEquipment([])
  }

  const handleZoneChange = (zoneId) => {
    setSelectedZone(zoneId)
    form.setFieldsValue({
      building_id: null,
      equipment_ids: [],
      title: selectedIncident?.id ? form.getFieldValue('title') : undefined,
    })
    setEquipment([])
  }

  const handleBuildingChange = async (buildingId) => {
    form.setFieldsValue({ equipment_ids: [] })
    setEquipment([])

    // Chỉ tự tạo mã khi ghi nhận mới — giữ nguyên mã khi sửa
    if (selectedIncident?.id) return

    if (!buildingId) {
      form.setFieldsValue({ title: undefined })
      return
    }

    const building = formFilteredBuildings.find((b) => b.id === buildingId)
    const buildingName = building?.name
    if (!buildingName) {
      form.setFieldsValue({ title: undefined })
      return
    }

    try {
      const code = await generateIncidentCode(buildingName, dayjs().year())
      form.setFieldsValue({ title: code })
    } catch (err) {
      console.warn('[handleBuildingChange] generateIncidentCode', err)
      message.warning('Không tạo được mã sự cố tự động. Vui lòng thử chọn lại công trình.')
    }
  }

  const handleSystemChange = () => {
    form.setFieldsValue({ equipment_ids: [] })
  }

  const handleFilterChange = (key, value) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value }
      if (key === 'category' && value !== 'all' && value !== null) {
        next.zone = null
        next.building = null
      }
      if (key === 'zone' && value !== 'all' && value !== null) {
        next.building = null
      }
      return next
    })
  }

  const handleResetFilters = () => {
    setFilters({ ...EMPTY_FILTERS })
  }

  const handleSelectStatus = (status) => {
    setFilters((prev) => ({
      ...prev,
      status: status || null,
    }))
  }

  const buildIncidentFilterLabels = () => {
    const categoryName =
      filters.category && filters.category !== 'all'
        ? categories.find((c) => String(c.id) === String(filters.category))?.name
        : null
    const zoneName =
      filters.zone && filters.zone !== 'all'
        ? filteredZones.find((z) => String(z.id) === String(filters.zone))?.name
        : null
    const buildingNames =
      filters.building && filters.building !== 'all'
        ? [filteredBuildings.find((b) => String(b.id) === String(filters.building))?.name].filter(Boolean)
        : []
    return resolveIncidentFilterLabels({
      filters,
      operatingYear: activeOperatingYear,
      categoryName,
      zoneName,
      buildingNames,
    })
  }

  const fetchAllIncidentsForExport = async () => {
    const base = buildIncidentParams(1, 100, true)
    delete base.page
    delete base.page_size
    return getAllPaginatedData('/incidents', base)
  }

  const handleExportIncidents = async (type) => {
    try {
      setExportLoading(true)
      const rows = await fetchAllIncidentsForExport()
      if (!rows.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const filterLabels = buildIncidentFilterLabels()
      if (type === 'excel') await exportIncidentsListExcel(rows, { filterLabels })
      else if (type === 'pdf') await exportIncidentsListPdf(rows, { filterLabels })
      else await printIncidentsList(rows, { filterLabels, mode: 'print' })
    } catch (error) {
      console.error(error)
      message.error('Lỗi khi xuất dữ liệu')
    } finally {
      setExportLoading(false)
    }
  }

  const yearOptions = useMemo(
    () => buildYearOptions(operatingYearsList, activeOperatingYear),
    [operatingYearsList, activeOperatingYear],
  )

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 56,
      align: 'center',
      render: (_value, _record, index) =>
        (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Thời gian báo',
      dataIndex: 'reported_at',
      key: 'reported_at',
      width: 140,
      render: (date) => formatDateTime(date),
    },
    {
      title: 'Mã Sự Cố',
      key: 'title',
      ellipsis: true,
      render: (_, record) => (
        <div className="incidents-title-cell">
          <span className="incidents-title-main">{record.title || '-'}</span>
          {record.error_description ? (
            <span className="incidents-title-sub" title={record.error_description}>
              {record.error_description}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 150,
      ellipsis: true,
      render: (v) => v || '-',
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 120,
      ellipsis: true,
      render: (v) => v || '-',
    },
    {
      title: 'Người xử lý',
      dataIndex: 'current_handler_name',
      key: 'current_handler_name',
      width: 140,
      ellipsis: true,
      render: (name) => name || <span style={{ color: '#8c8c8c' }}>—</span>,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <Tag color={colorIncidentStatus(status)}>{labelIncidentStatus(status)}</Tag>
      ),
    },
    {
      title: 'Mức độ',
      dataIndex: 'priority',
      key: 'priority',
      width: 100,
      render: (priority) => (
        <Tag color={colorIncidentPriority(priority)}>{labelIncidentPriority(priority)}</Tag>
      ),
    },
    {
      title: '',
      key: 'action',
      width: 110,
      align: 'center',
      render: (_, record) => (
        <Space size={0} onClick={(e) => e.stopPropagation()}>
          <Tooltip title="Chi tiết">
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined />}
              onClick={() => handleViewDetail(record)}
            />
          </Tooltip>
          {canEdit && (
            <Tooltip title="Sửa">
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={() => handleEdit(record)}
              />
            </Tooltip>
          )}
          {canDelete && (
            <Popconfirm
              title="Xóa sự cố"
              description="Bạn có chắc chắn muốn xóa sự cố này?"
              onConfirm={() => handleDelete(record.id)}
              okText="Xóa"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
            >
              <Tooltip title="Xóa">
                <Button type="link" size="small" danger icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))
  const activeStatus =
    filters.status && filters.status !== 'all' ? filters.status : null

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (filters.dateRange?.length === 2) n += 1
    if (filters.category && filters.category !== 'all') n += 1
    if (filters.zone && filters.zone !== 'all') n += 1
    if (filters.building && filters.building !== 'all') n += 1
    if (filters.priority && filters.priority !== 'all') n += 1
    if (filters.status && filters.status !== 'all') n += 1
    if (filters.search?.trim()) n += 1
    return n
  }, [filters])

  const reloadList = () => {
    fetchIncidents(true, pagination.current, pagination.pageSize, true)
    refreshKpi()
  }

  const paginationBar = (
    <ListPaginationBar
      totalCount={totalCount}
      current={pagination.current}
      pageSize={pagination.pageSize}
      totalPages={totalPages}
      noun="sự cố"
      emptyLabel="Không có sự cố nào"
      onPageSizeChange={(size) => handlePageChange(1, size)}
      onPrev={() => handlePageChange(pagination.current - 1)}
      onNext={() => handlePageChange(pagination.current + 1)}
    />
  )

  return (
    <div className="incidents-page">
      <Card className="fade-in glass incidents-page-card">
        <IncidentStatusStrip
          kpi={kpi}
          loading={kpiLoading}
          activeStatus={activeStatus}
          onSelectStatus={handleSelectStatus}
        />

        {isMobile ? (
          <>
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
                <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                  <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                    Lọc
                  </Button>
                </Badge>
                <Select
                  value={activeOperatingYear}
                  onChange={setActiveOperatingYear}
                  style={{ minWidth: 96, flex: '0 0 auto' }}
                  options={yearOptions}
                />
                <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                  <Tooltip title="Làm mới">
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={reloadList}
                      className="mnt-m-btn-icon mnt-m-btn-reload"
                      aria-label="Làm mới"
                    />
                  </Tooltip>
                  <ExportMenuButton
                    iconOnly
                    onPrint={() => handleExportIncidents('print')}
                    onExcel={() => handleExportIncidents('excel')}
                    onPdf={() => handleExportIncidents('pdf')}
                    loading={exportLoading}
                  />
                </div>
              </div>
            </div>

            <MaintenanceFilterDrawer
              open={filterOpen}
              onClose={() => setFilterOpen(false)}
              activeCount={activeFilterCount}
              onClear={handleResetFilters}
            >
              <div className="mnt-m-filter-field">
                <label>Khoảng thời gian</label>
                <RangePicker
                  value={filters.dateRange}
                  onChange={(dates) => {
                    if (dates?.length === 2) {
                      const [startDate, endDate] = dates
                      if (startDate && endDate && startDate.isAfter(endDate)) {
                        message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                        return
                      }
                    }
                    handleFilterChange('dateRange', dates)
                  }}
                  format="DD/MM/YYYY"
                  style={{ width: '100%' }}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Danh mục</label>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Chọn danh mục"
                  allowClear
                  value={filters.category}
                  onChange={(value) => handleFilterChange('category', value)}
                  showSearch
                  optionFilterProp="label"
                  options={[
                    { value: 'all', label: 'Tất cả' },
                    ...categories.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Khu vực</label>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Chọn khu vực"
                  allowClear
                  value={filters.zone}
                  onChange={(value) => handleFilterChange('zone', value)}
                  showSearch
                  optionFilterProp="label"
                  options={[
                    { value: 'all', label: 'Tất cả' },
                    ...filteredZones.map((z) => ({ value: z.id, label: z.name })),
                  ]}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Công trình</label>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Chọn công trình"
                  allowClear
                  value={filters.building}
                  onChange={(value) => handleFilterChange('building', value)}
                  showSearch
                  optionFilterProp="label"
                  options={[
                    { value: 'all', label: 'Tất cả' },
                    ...filteredBuildings.map((b) => ({ value: b.id, label: b.name })),
                  ]}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Mức độ</label>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Chọn mức độ"
                  allowClear
                  value={filters.priority}
                  onChange={(value) => handleFilterChange('priority', value)}
                  options={[{ value: 'all', label: 'Tất cả' }, ...PRIORITY_OPTIONS]}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Trạng thái</label>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Chọn trạng thái"
                  allowClear
                  value={filters.status}
                  onChange={(value) => handleFilterChange('status', value)}
                  options={[{ value: 'all', label: 'Tất cả' }, ...STATUS_OPTIONS]}
                />
              </div>
            </MaintenanceFilterDrawer>

            <Spin spinning={loading}>
              <IncidentsMobileList
                items={incidents}
                canEdit={canEdit}
                canDelete={canDelete}
                onView={handleViewDetail}
                onEdit={handleEdit}
                onDelete={handleDelete}
              />
            </Spin>
            {paginationBar}
          </>
        ) : (
          <>
            <ModuleActionBar
              left={(
                <>
                  {canCreate && (
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleCreate}
                      className="page-pill-btn page-pill-btn-add btn-ripple"
                    >
                      Ghi nhận sự cố
                    </Button>
                  )}
                  <Button
                    icon={<FilterOutlined />}
                    onClick={() => setFilterVisible((v) => !v)}
                    className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                  >
                    Bộ lọc
                  </Button>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={reloadList}
                    className="page-pill-btn page-pill-btn-reload btn-ripple"
                  >
                    Làm mới
                  </Button>
                </>
              )}
              center={(
                <>
                  <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
                  <Select
                    value={activeOperatingYear}
                    onChange={setActiveOperatingYear}
                    style={{ minWidth: 130 }}
                    options={yearOptions}
                  />
                </>
              )}
              right={(
                <>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<PrinterOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExportIncidents('print')}
                  >
                    In
                  </Button>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<FileExcelOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExportIncidents('excel')}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<FilePdfOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExportIncidents('pdf')}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
            />

            <IncidentFilters
              visible={filterVisible}
              filters={filters}
              categories={categories}
              zones={filteredZones}
              buildings={filteredBuildings}
              onFilterChange={handleFilterChange}
              onReset={handleResetFilters}
            />

            <Table
              className="incidents-page-table"
              columns={columns}
              dataSource={incidents}
              rowKey="id"
              loading={loading}
              sticky={{ offsetHeader: 64 }}
              pagination={false}
              tableLayout="fixed"
              scroll={{ x: 960 }}
              onRow={(record) => ({
                onClick: () => handleViewDetail(record),
              })}
              locale={{ emptyText: <Empty description="Không có dữ liệu sự cố" /> }}
            />
            {paginationBar}
          </>
        )}
      </Card>

      <IncidentFormDrawer
        open={formOpen}
        form={form}
        selectedIncident={selectedIncident}
        categories={categories}
        formFilteredZones={formFilteredZones}
        formFilteredBuildings={formFilteredBuildings}
        formSystemTypeOptions={formSystemTypeOptions}
        equipmentOptions={equipmentOptions}
        selectedCategory={selectedCategory}
        selectedZone={selectedZone}
        selectedBuildingInForm={selectedBuildingInForm}
        selectedSystemTypeInForm={selectedSystemTypeInForm}
        onClose={closeForm}
        onSubmit={handleSubmit}
        onCategoryChange={handleCategoryChange}
        onZoneChange={handleZoneChange}
        onBuildingChange={handleBuildingChange}
        onSystemChange={handleSystemChange}
      />

      <IncidentDetailDrawer
        open={detailOpen}
        incident={selectedIncident}
        loading={detailLoading}
        canEdit={canEdit}
        transferNotice={
          transferNotice && selectedIncident?.id === transferNotice.incidentId
            ? transferNotice
            : null
        }
        onClearTransferNotice={() => setTransferNotice(null)}
        onClose={() => {
          setDetailOpen(false)
          setTransferNotice(null)
          if (!transferOpen) setSelectedIncident(null)
        }}
        onEdit={handleEdit}
        onTransfer={openTransfer}
      />

      <IncidentTransferModal
        open={transferOpen}
        users={users}
        form={transferForm}
        onCancel={() => {
          const id = selectedIncident?.id
          setTransferOpen(false)
          transferForm.resetFields()
          if (id) handleViewDetail({ id })
          else setSelectedIncident(null)
        }}
        onSubmit={handleTransfer}
      />
    </div>
  )
}

export default IncidentsPage
