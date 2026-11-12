import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Card,
  Row,
  Col,
  Select,
  Input,
  Button,
  Table,
  message,
  Upload,
  Drawer,
  Form,
  Space,
  Tag,
  Popconfirm,
  Empty,
  Typography,
  Tooltip,
  Badge,
  Pagination,
  Segmented,
} from 'antd'
import {
  FilePdfOutlined,
  PictureOutlined,
  UploadOutlined,
  DeleteOutlined,
  ReloadOutlined,
  EditOutlined,
  FilterOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { fetchFromSchedules, getStoredOperatingYear } from '../utils/apiCache'
import dayjs from 'dayjs'
import {
  getCategories,
  getZones,
  getZonesByCategory,
  getBuildingsByZone,
  getBuildingsByCategory,
  findCategoryForBuilding,
} from './Maintenance/utils'
import { useBuildingsTree, useSystemTypes } from './Maintenance/hooks'
import { BulkBar, FilterButton, PageToolbar, ReloadButton, RowActions, StatCards } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import useIsMobile from '../hooks/useIsMobile'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import ReportsMobileList from './MaintenanceReports/components/mobile/ReportsMobileList'
import MissingReportsPanel from './MaintenanceReports/components/MissingReportsPanel'
import useReportsCoverage from './MaintenanceReports/useReportsCoverage'
import { TONE } from '../theme'
import './Maintenance/maintenance.css'

const { Text } = Typography

const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp']
const MAX_FILE_SIZE_MB = 20

const MaintenanceReports = () => {
  const { canCreate, canEdit, canDelete } = useModulePermission('maintenance_reports')
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const { buildingsTree, loading: treeLoading, refetch: refetchTree } = useBuildingsTree()
  const { systemTypes, loading: systemTypesLoading, refetch: refetchSystemTypes } = useSystemTypes()
  const [batches, setBatches] = useState([])
  const [batchesLoading, setBatchesLoading] = useState(false)
  const [reports, setReports] = useState([])
  const [reportsLoading, setReportsLoading] = useState(false)
  const [isRefreshingAfterUpload, setIsRefreshingAfterUpload] = useState(false)
  // ?building_id=&system_type_id= (từ Dashboard công trình / Chi tiết hệ thống) → lọc sẵn danh sách biên bản
  const [filters, setFilters] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const b = Number(params.get('building_id'))
    const st = Number(params.get('system_type_id'))
    return {
      category_id: null,
      zone_id: null,
      building_id: params.get('missing') !== '1' && Number.isFinite(b) && b > 0 ? b : null,
      system_type_id: Number.isFinite(st) && st > 0 ? st : null,
      so_thu_tu_dot: null,
    }
  })
  const [uploadModalVisible, setUploadModalVisible] = useState(false)
  const [uploadForm] = Form.useForm()
  const [uploading, setUploading] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState([])
  const initialLoadTriggeredRef = useRef(false)
  const reportsCacheRef = useRef(new Map())
  const buildingSystemTypesCacheRef = useRef(new Map())
  const buildingSystemTypesInflightRef = useRef(new Map())
  const reportsInflightRef = useRef(null)
  const batchesCacheRef = useRef({ key: null, fetchedAt: 0, data: [] })
  const batchesInflightRef = useRef(null)
  // Import modal: chọn theo thứ tự Danh mục -> Khu vực -> Công trình -> Hệ thống (dropdown) -> Đợt
  const [importStep, setImportStep] = useState({
    category_id: null,
    zone_id: null,
    building_id: null,
    system_type_ids: [], // Dropdown Select - có thể chọn nhiều hệ thống
    so_thu_tu_dot: null,
  })
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [reportsTotalCount, setReportsTotalCount] = useState(0)
  const [editModalVisible, setEditModalVisible] = useState(false)
  const [editingReport, setEditingReport] = useState(null)
  const [editStep, setEditStep] = useState({
    category_id: null,
    zone_id: null,
    building_id: null,
    system_type_ids: [],
    so_thu_tu_dot: null,
  })
  const [editForm] = Form.useForm()
  const [editReplaceFiles, setEditReplaceFiles] = useState([])
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [selectedRowKeys, setSelectedRowKeys] = useState([])
  // Chế độ xem: biên bản đã tải | đợt đã xong thiếu biên bản (?missing=1 từ Tổng quan)
  const [view, setView] = useState(() => (searchParams.get('missing') === '1' ? 'missing' : 'reports'))
  const [coverageYear, setCoverageYear] = useState(
    () => Number(searchParams.get('year')) || getStoredOperatingYear() || dayjs().year()
  )
  const coverageMonth = Number(searchParams.get('month')) || null
  const coverage = useReportsCoverage(coverageYear, view === 'missing' ? coverageMonth : null)
  const initialMissingBuildingRef = useRef(Number(searchParams.get('building_id')) || null)
  const uploadPrefillRef = useRef(null)

  // Deep-link: /maintenance/reports?id=123 → mở drawer sửa biên bản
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
        const { data } = await api.get(`/maintenance/reports/${id}/`)
        if (cancelled || !data) return
        setEditingReport(data)
        setEditReplaceFiles([])
        setEditModalVisible(true)
      } catch (err) {
        console.warn('[MaintenanceReports] deep-link failed:', err)
        message.error('Không tải được biên bản')
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
          setSearchParams(next, { replace: true })
        }
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  // Hệ thống cho filter section (theo logic Maintenance.jsx)
  const [filterBuildingSystemTypes, setFilterBuildingSystemTypes] = useState([])
  const [filterBuildingSystemsLoading, setFilterBuildingSystemsLoading] = useState(false)
  // Hệ thống cho modal Import (theo logic Maintenance.jsx)
  const [importBuildingSystemTypes, setImportBuildingSystemTypes] = useState([])
  const [importBuildingSystemsLoading, setImportBuildingSystemsLoading] = useState(false)
  // Hệ thống cho modal Edit (theo logic Maintenance.jsx)
  const [editBuildingSystemTypes, setEditBuildingSystemTypes] = useState([])
  const [editBuildingSystemsLoading, setEditBuildingSystemsLoading] = useState(false)

  const categories = useMemo(() => getCategories(buildingsTree || []), [buildingsTree])
  const zones = useMemo(
    () =>
      filters.category_id
        ? getZonesByCategory(buildingsTree || [], filters.category_id)
        : getZones(buildingsTree || []),
    [buildingsTree, filters.category_id]
  )
  const buildings = useMemo(() => {
    const tree = buildingsTree || []
    if (filters.zone_id) return getBuildingsByZone(tree, filters.zone_id)
    if (filters.category_id) return getBuildingsByCategory(tree, filters.category_id)
    const all = []
    getCategories(tree).forEach((c) => {
      all.push(...getBuildingsByCategory(tree, c.id))
    })
    return all
  }, [buildingsTree, filters.zone_id, filters.category_id])

  // Batches với category_name (từ building -> category) — khai báo trước để dùng cho editSystemOptions, importSystemOptions, importDotOptions
  const batchesWithCategory = useMemo(() => {
    if (!batches.length || !buildingsTree) return batches
    return batches.map((b) => {
      const categoryId = findCategoryForBuilding(buildingsTree, b.building_id)
      const cat = categories.find((c) => c.id === categoryId)
      return { ...b, category_id: categoryId, category_name: cat?.name || '-' }
    })
  }, [batches, buildingsTree, categories])

  const fetchBuildingSystemTypesByBuilding = useCallback(async (buildingId, { setState, setLoading, preserveSystemIds = [], preserveSystemNames = [] } = {}) => {
    if (!buildingId) {
      setState?.([])
      return []
    }

    const cacheKey = String(buildingId)
    const cached = buildingSystemTypesCacheRef.current.get(cacheKey)
    if (cached) {
      setState?.(cached)
      return cached
    }

    const inflight = buildingSystemTypesInflightRef.current.get(cacheKey)
    if (inflight) {
      const data = await inflight
      setState?.(data)
      return data
    }

    setLoading?.(true)
    const promise = api.get(`/buildings/${buildingId}/`, { params: { cache_ttl: 300 } })
      .then((response) => {
        const building = response.data || {}
        const systemTypesFromBuilding = Array.isArray(building?.system_types) ? building.system_types : []
        const formatted = systemTypesFromBuilding.map((st) => ({
          id: st.id,
          name: st.name || st.code || 'Unknown',
          code: st.code || '',
        }))

        if (Array.isArray(preserveSystemIds) && preserveSystemIds.length) {
          preserveSystemIds.forEach((id, index) => {
            const exists = formatted.some((st) => st.id === id)
            if (!exists) {
              const fallbackName = preserveSystemNames?.[index] || `ID ${id}`
              formatted.push({ id, name: fallbackName, code: '' })
            }
          })
        }

        buildingSystemTypesCacheRef.current.set(cacheKey, formatted)
        return formatted
      })
      .catch((error) => {
        console.error('Error fetching building system types:', error)
        return []
      })
      .finally(() => {
        setLoading?.(false)
        buildingSystemTypesInflightRef.current.delete(cacheKey)
      })

    buildingSystemTypesInflightRef.current.set(cacheKey, promise)
    const data = await promise
    setState?.(data)
    return data
  }, [])

  // Cho form Sửa: zones/buildings/systems theo bước
  const editZones = useMemo(
    () => (editStep.category_id ? getZonesByCategory(buildingsTree || [], editStep.category_id) : []),
    [buildingsTree, editStep.category_id]
  )
  const editBuildings = useMemo(
    () => (editStep.zone_id ? getBuildingsByZone(buildingsTree || [], editStep.zone_id) : []),
    [buildingsTree, editStep.zone_id]
  )
  // Fetch building system types cho modal Edit (theo logic Maintenance.jsx)
  useEffect(() => {
    const fetchBuildingSystemTypes = async () => {
      if (!editStep.building_id) {
        setEditBuildingSystemTypes([])
        return
      }

      const reportIds = editingReport?.system_type_ids && Array.isArray(editingReport.system_type_ids)
        ? editingReport.system_type_ids
        : (editingReport?.system_type_id != null ? [editingReport.system_type_id] : [])
      const reportNames = editingReport?.system_type_names && Array.isArray(editingReport.system_type_names)
        ? editingReport.system_type_names
        : (editingReport?.system_type_name ? [editingReport.system_type_name] : [])

      await fetchBuildingSystemTypesByBuilding(editStep.building_id, {
        setState: setEditBuildingSystemTypes,
        setLoading: setEditBuildingSystemsLoading,
        preserveSystemIds: editModalVisible ? reportIds : [],
        preserveSystemNames: editModalVisible ? reportNames : [],
      })
    }
    fetchBuildingSystemTypes()
  }, [editStep.building_id, editingReport, editModalVisible, fetchBuildingSystemTypesByBuilding])

  const editSystemOptions = useMemo(() => {
    return editBuildingSystemTypes.map(st => ({ id: st.id, name: st.name }))
  }, [editBuildingSystemTypes])

  // Fetch building system types cho filter section (theo logic Maintenance.jsx)
  useEffect(() => {
    const fetchBuildingSystemTypes = async () => {
      if (!filters.building_id) {
        setFilterBuildingSystemTypes([])
        return
      }
      await fetchBuildingSystemTypesByBuilding(filters.building_id, {
        setState: setFilterBuildingSystemTypes,
        setLoading: setFilterBuildingSystemsLoading,
      })
    }
    fetchBuildingSystemTypes()
  }, [filters.building_id, fetchBuildingSystemTypesByBuilding])

  // Hệ thống kỹ thuật đang bảo trì cho công trình đã chọn (filter)
  const filterSystemOptions = useMemo(() => {
    return filterBuildingSystemTypes.map(st => ({ id: st.id, name: st.name }))
  }, [filterBuildingSystemTypes])

  // Cho form Import: zones/buildings theo bước
  const importZones = useMemo(
    () => (importStep.category_id ? getZonesByCategory(buildingsTree || [], importStep.category_id) : []),
    [buildingsTree, importStep.category_id]
  )
  const importBuildings = useMemo(
    () => (importStep.zone_id ? getBuildingsByZone(buildingsTree || [], importStep.zone_id) : []),
    [buildingsTree, importStep.zone_id]
  )
  // Fetch building system types cho modal Import (theo logic Maintenance.jsx)
  useEffect(() => {
    const fetchBuildingSystemTypes = async () => {
      if (!importStep.building_id) {
        setImportBuildingSystemTypes([])
        return
      }

      await fetchBuildingSystemTypesByBuilding(importStep.building_id, {
        setState: setImportBuildingSystemTypes,
        setLoading: setImportBuildingSystemsLoading,
      })
    }

    fetchBuildingSystemTypes()
  }, [importStep.building_id, fetchBuildingSystemTypesByBuilding])

  // Hệ thống cho modal Import - danh sách để validate tên hệ thống nhập vào
  const importSystemOptions = useMemo(() => {
    return importBuildingSystemTypes.map(st => ({ id: st.id, name: st.name }))
  }, [importBuildingSystemTypes])

  const fetchBatches = async () => {
    const operatingYear = getStoredOperatingYear()
    const cacheKey = `batches:${operatingYear ?? 'all'}`
    const now = Date.now()
    const cached = batchesCacheRef.current

    if (cached?.key === cacheKey && now - cached.fetchedAt < 30 * 1000) {
      setBatches(cached.data)
      return cached.data
    }

    const inflight = batchesInflightRef.current
    if (inflight?.key === cacheKey) {
      return inflight.promise
    }

    try {
      setBatchesLoading(true)
      const promise = (async () => {
        const res = await fetchFromSchedules(api, {
          operating_year: operatingYear,
          timeout: 90000,
        })
        const data = getResponseData(res) || []
        const batchesArray = Array.isArray(data) ? data : []
        setBatches(batchesArray)
        batchesCacheRef.current = { key: cacheKey, fetchedAt: now, data: batchesArray }
        return batchesArray
      })()

      batchesInflightRef.current = { key: cacheKey, promise }
      return await promise
    } catch (e) {
      console.error(e)
      message.error('Không tải được danh sách đợt bảo trì')
      setBatches([])
      return []
    } finally {
      if (batchesInflightRef.current?.key === cacheKey) {
        batchesInflightRef.current = null
      }
      setBatchesLoading(false)
    }
  }

  const buildReportParams = () => {
    const params = {}
    if (filters.category_id) params.category_id = filters.category_id
    if (filters.zone_id) params.zone_id = filters.zone_id
    if (filters.building_id) params.building_id = filters.building_id
    if (filters.system_type_id) params.system_type_id = filters.system_type_id
    if (filters.so_thu_tu_dot != null && filters.so_thu_tu_dot !== '') params.so_thu_tu_dot = filters.so_thu_tu_dot
    return params
  }

  const fetchReports = async (overridePage = null, overridePageSize = null) => {
    const params = buildReportParams()
    const page = overridePage ?? pagination.current
    const pageSize = overridePageSize ?? pagination.pageSize
    const cacheKey = JSON.stringify({ params, page, pageSize })
    const cached = reportsCacheRef.current.get(cacheKey)

    if (cached) {
      setReports(cached.list)
      setReportsTotalCount(cached.count)
      return cached
    }

    const inflight = reportsInflightRef.current
    if (inflight?.key === cacheKey) {
      return inflight.promise
    }

    try {
      setReportsLoading(true)
      const promise = (async () => {
        const res = await api.get('/maintenance/reports/', { params: { ...params, page, page_size: pageSize } })
        const data = res.data
        let list = []
        let count = 0
        if (Array.isArray(data)) {
          list = data
          count = data.length
        } else if (data?.results) {
          list = data.results
          count = data.count ?? list.length
        }
        setReports(list)
        setReportsTotalCount(count)
        reportsCacheRef.current.set(cacheKey, { list, count })
        return { list, count }
      })()

      reportsInflightRef.current = { key: cacheKey, promise }
      return await promise
    } catch (e) {
      console.error('[MaintenanceReports] Error fetching reports:', e)
      message.error('Không tải được danh sách biên bảng')
      setReports([])
      setReportsTotalCount(0)
      return { list: [], count: 0 }
    } finally {
      if (reportsInflightRef.current?.key === cacheKey) {
        reportsInflightRef.current = null
      }
      setReportsLoading(false)
    }
  }

  // Fetch ALL pages — only for export/bulk operations
  const fetchAllReportsForExport = async () => {
    const params = buildReportParams()
    let all = []
    let page = 1
    let hasMore = true
    while (hasMore) {
      const res = await api.get('/maintenance/reports/', { params: { ...params, page, page_size: 100 } })
      const data = res.data
      let results = []
      if (Array.isArray(data)) { results = data; hasMore = false }
      else if (data?.results) { results = data.results; hasMore = !!data.next; page++ }
      else { hasMore = false }
      all = [...all, ...results]
      if (page > 200 || results.length === 0) break
    }
    return all
  }

  useEffect(() => {
    if (initialLoadTriggeredRef.current) return
    initialLoadTriggeredRef.current = true

    const timer = window.setTimeout(() => {
      fetchBatches()
      if (!isRefreshingAfterUpload) {
        setPagination(p => ({ ...p, current: 1 }))
        fetchReports(1)
      }
    }, 0)

    return () => window.clearTimeout(timer)
  }, [isRefreshingAfterUpload])

  useEffect(() => {
    if (!isRefreshingAfterUpload) {
      setPagination(p => ({ ...p, current: 1 }))
      fetchReports(1)
    }
  }, [filters, isRefreshingAfterUpload])

  useEffect(() => {
    if (uploadModalVisible) {
      // Mở từ "Tải biên bản" (đợt thiếu biên bản): giữ công trình / hệ thống / đợt đã chọn sẵn
      const prefill = uploadPrefillRef.current
      uploadPrefillRef.current = null
      setImportStep(prefill || { category_id: null, zone_id: null, building_id: null, system_type_ids: [], so_thu_tu_dot: null })
      if (!prefill) setImportBuildingSystemTypes([]) // Reset hệ thống khi modal mở
      uploadForm.resetFields()
      if (prefill?.so_thu_tu_dot != null) {
        setTimeout(() => uploadForm.setFieldsValue({ so_thu_tu_dot: String(prefill.so_thu_tu_dot) }), 0)
      }
    }
  }, [uploadModalVisible])

  useEffect(() => {
    if (editModalVisible && editingReport) {
      const ids = editingReport.system_type_ids && Array.isArray(editingReport.system_type_ids)
        ? editingReport.system_type_ids
        : (editingReport.system_type_id != null ? [editingReport.system_type_id] : [])
      setEditStep({
        category_id: editingReport.category_id ?? null,
        zone_id: editingReport.zone_id ?? null,
        building_id: editingReport.building_id ?? null,
        system_type_ids: ids,
        so_thu_tu_dot: editingReport.so_thu_tu_dot ?? null,
      })
      editForm.setFieldsValue({
        so_thu_tu_dot: editingReport.so_thu_tu_dot ?? undefined,
      })
      setEditReplaceFiles([])
    }
  }, [editModalVisible, editingReport])

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value || undefined }))
    setPagination((p) => ({ ...p, current: 1 }))
  }

  const handleResetFilters = () => {
    setFilters({
      category_id: null,
      zone_id: null,
      building_id: null,
      system_type_id: null,
      so_thu_tu_dot: null,
    })
    setPagination((p) => ({ ...p, current: 1 }))
  }

  const beforeUpload = (file) => {
    const ext = (file.name || '').split('.').pop()?.toLowerCase()
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      message.error(`Chỉ chấp nhận file PDF hoặc ảnh: ${file.name}`)
      return Upload.LIST_IGNORE
    }
    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      message.error(`File ${file.name} không được vượt quá ${MAX_FILE_SIZE_MB}MB`)
      return Upload.LIST_IGNORE
    }
    setSelectedFiles((prev) => [...prev, file])
    return false
  }

  const closeUploadDrawer = () => {
    setUploadModalVisible(false)
    setSelectedFiles([])
    setImportStep({ category_id: null, zone_id: null, building_id: null, system_type_ids: [], so_thu_tu_dot: null })
    uploadForm.resetFields()
  }

  const handleUploadSubmit = async ({ keepOpen = false } = {}) => {
    try {
      console.log('[MaintenanceReports] Import - Starting upload submit')
      console.log('[MaintenanceReports] Import - importStep:', importStep)
      
      const soThuTuDot = uploadForm.getFieldValue('so_thu_tu_dot')
      console.log('[MaintenanceReports] Import - so_thu_tu_dot from form:', soThuTuDot)
      
      if (soThuTuDot == null || soThuTuDot === '') {
        message.warning('Vui lòng nhập số thứ tự Đợt bảo trì')
        return
      }
      
      const buildingId = importStep.building_id
      const systemTypeIds = Array.isArray(importStep.system_type_ids) ? importStep.system_type_ids : []
      
      console.log('[MaintenanceReports] Import - Validation check:', {
        buildingId,
        systemTypeIds,
        systemTypeIdsLength: systemTypeIds.length,
        selectedFilesLength: selectedFiles.length
      })
      
      if (!buildingId) {
        message.warning('Vui lòng chọn Công trình')
        return
      }
      
      if (!systemTypeIds.length) {
        message.warning('Vui lòng chọn ít nhất một Hệ thống')
        return
      }
      
      if (!selectedFiles.length) {
        message.warning('Vui lòng chọn ít nhất một file PDF hoặc ảnh')
        return
      }
      
      // Lấy hệ thống đầu tiên để tìm schedule và plan
      const firstSystemId = systemTypeIds[0]
      console.log('[MaintenanceReports] Import - Using first system ID:', firstSystemId)
      
      let planItemId = null
      
      // Logic đơn giản: Tìm schedule → Tìm/tạo plan → Tạo plan_item với số đợt người dùng nhập
      try {
        // Tìm schedule dựa trên building_id và system_type_id
        let schedule = null
        try {
          const scheduleResponse = await api.get('/maintenance/schedules/', {
            params: { building: buildingId, system_type: firstSystemId, status: 'active' }
          })
          const schedules = getResponseData(scheduleResponse)
          const allSchedules = Array.isArray(schedules) ? schedules : []
          
          // Lấy schedule đầu tiên
          if (allSchedules.length > 0) {
            schedule = allSchedules[0]
            console.log('[MaintenanceReports] Import - Found schedule:', schedule.id)
          }
        } catch (e) {
          console.error('[MaintenanceReports] Import - Error fetching schedules:', e)
        }
        
        // Nếu không tìm thấy schedule, tự động tạo schedule mới với giá trị mặc định
        if (!schedule || !schedule.id) {
          console.log('[MaintenanceReports] Import - No schedule found, creating new schedule')
          const today = new Date()
          const nextYear = new Date(today)
          nextYear.setFullYear(today.getFullYear() + 1)
          
          try {
            const newScheduleResponse = await api.post('/maintenance/schedules/', {
              building: buildingId,
              system_type: firstSystemId,
              cycle_months: 3, // Mặc định 3 tháng
              last_maintenance_date: today.toISOString().split('T')[0],
              next_maintenance_date: nextYear.toISOString().split('T')[0],
              status: 'active',
              warning_days: 15
            })
            // Response từ POST là object, không phải array - cần lấy trực tiếp từ response.data
            schedule = newScheduleResponse?.data
            console.log('[MaintenanceReports] Import - Created new schedule response:', newScheduleResponse?.data)
            console.log('[MaintenanceReports] Import - Created new schedule id:', schedule?.id)
            message.success('Đã tự động tạo lịch bảo trì mới cho Công trình và Hệ thống này')
          } catch (scheduleError) {
            console.error('[MaintenanceReports] Import - Error creating schedule:', scheduleError)
            const errorMsg = scheduleError?.response?.data?.error || scheduleError?.response?.data?.detail || scheduleError.message
            // Nếu schedule đã tồn tại (có thể do race condition), thử lấy lại
            if (scheduleError?.response?.status === 400) {
              try {
                const existingScheduleResponse = await api.get('/maintenance/schedules/', {
                  params: { building: buildingId, system_type: firstSystemId }
                })
                const existingSchedules = getResponseData(existingScheduleResponse)
                if (existingSchedules && existingSchedules.length > 0) {
                  schedule = existingSchedules[0]
                  console.log('[MaintenanceReports] Import - Found existing schedule after error:', schedule.id)
                } else {
                  message.error(`Không thể tạo lịch bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
                  return
                }
              } catch (e) {
                message.error(`Không thể tạo lịch bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
                return
              }
            } else {
              message.error(`Không thể tạo lịch bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
              return
            }
          }
        }
        
        // Tìm hoặc tạo plan từ schedule
        let planId = null
        
        // Kiểm tra plan đã tồn tại
        try {
          const existingPlansResponse = await api.get('/maintenance/plans/', {
            params: { schedule: schedule.id }
          })
          const existingPlans = getResponseData(existingPlansResponse)
          if (existingPlans && existingPlans.length > 0) {
            planId = existingPlans[0].id
            console.log('[MaintenanceReports] Import - Found existing plan:', planId)
          }
        } catch (e) {
          console.log('[MaintenanceReports] Import - No existing plan found, will create new')
        }
        
        // Nếu chưa có plan, tạo mới
        if (!planId) {
          const today = new Date()
          let startDate = schedule.last_maintenance_date
          let endDate = schedule.next_maintenance_date
          
          // Format dates nếu là string hoặc Date object
          if (startDate) {
            if (typeof startDate === 'string') {
              startDate = startDate.split('T')[0]
            } else if (startDate instanceof Date) {
              startDate = startDate.toISOString().split('T')[0]
            }
          }
          if (endDate) {
            if (typeof endDate === 'string') {
              endDate = endDate.split('T')[0]
            } else if (endDate instanceof Date) {
              endDate = endDate.toISOString().split('T')[0]
            }
          }
          
          // Nếu không có dates từ schedule, dùng ngày hiện tại
          if (!startDate) {
            startDate = today.toISOString().split('T')[0]
          }
          if (!endDate) {
            const nextYear = new Date(today)
            nextYear.setFullYear(today.getFullYear() + 1)
            endDate = nextYear.toISOString().split('T')[0]
          }
          
          console.log('[MaintenanceReports] Import - Creating plan with:', {
            schedule: schedule.id,
            start_date: startDate,
            end_date: endDate
          })
          
          try {
            const planResponse = await api.post('/maintenance/plans/', {
              schedule: schedule.id,
              start_date: startDate,
              end_date: endDate,
              status: 'active'
            })
            // Response từ POST là object, không phải array - cần lấy trực tiếp từ response.data
            const planData = planResponse?.data
            planId = planData?.id
            console.log('[MaintenanceReports] Import - Created plan response:', planResponse?.data)
            console.log('[MaintenanceReports] Import - Created plan id:', planId)
          } catch (planError) {
            console.error('[MaintenanceReports] Import - Error creating plan:', planError)
            const errorMsg = planError?.response?.data?.error || planError?.response?.data?.detail || planError.message
            
            // Nếu plan đã tồn tại (400 Bad Request), thử lấy lại
            if (planError?.response?.status === 400) {
              try {
                const existingPlansResponse = await api.get('/maintenance/plans/', {
                  params: { schedule: schedule.id }
                })
                const existingPlans = getResponseData(existingPlansResponse)
                if (existingPlans && existingPlans.length > 0) {
                  planId = existingPlans[0].id
                  console.log('[MaintenanceReports] Import - Found existing plan after error:', planId)
                } else {
                  message.error(`Không thể tạo kế hoạch bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
                  return
                }
              } catch (e) {
                console.error('[MaintenanceReports] Import - Error fetching existing plans:', e)
                message.error(`Không thể tạo kế hoạch bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
                return
              }
            } else {
              message.error(`Không thể tạo kế hoạch bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
              return
            }
          }
        }
        
        // Tạo plan_item với số đợt người dùng nhập (không so sánh với logic khác)
        if (planId) {
          const soThuTuDotNum = Number(soThuTuDot)
          const chuKyThang = schedule.cycle_months || 3
          const ngayDuKien = new Date().toISOString().split('T')[0]
          
          console.log('[MaintenanceReports] Import - Creating plan item with user input:', {
            plan: planId,
            so_thu_tu_dot: soThuTuDotNum,
            chu_ky_thang: chuKyThang,
            ngay_du_kien: ngayDuKien
          })
          
          try {
            console.log('[MaintenanceReports] Import - Attempting to create plan item with:', {
              plan: planId,
              so_thu_tu_dot: soThuTuDotNum,
              chu_ky_thang: chuKyThang,
              ngay_du_kien: ngayDuKien,
              trang_thai: 'planned'
            })
            const planItemResponse = await api.post('/maintenance/plan-items/', {
              plan: planId,
              so_thu_tu_dot: soThuTuDotNum,
              chu_ky_thang: chuKyThang,
              ngay_du_kien: ngayDuKien,
              trang_thai: 'planned'
            })
            // Response từ POST là object, không phải array - cần lấy trực tiếp từ response.data
            console.log('[MaintenanceReports] Import - POST success! Full planItemResponse:', planItemResponse)
            console.log('[MaintenanceReports] Import - planItemResponse.data:', planItemResponse?.data)
            const planItemData = planItemResponse?.data
            planItemId = planItemData?.id
            console.log('[MaintenanceReports] Import - Extracted planItemId from response:', planItemId)
            
            // Nếu không lấy được id từ response, log để debug và thử lấy lại
            if (!planItemId) {
              console.warn('[MaintenanceReports] Import - planItemId is undefined after POST. Will retrieve existing item.')
              console.warn('[MaintenanceReports] Import - Full response object:', JSON.stringify(planItemResponse, null, 2))
              console.warn('[MaintenanceReports] Import - planItemData:', planItemData)
              // Thử lấy lại plan item đã có
              try {
                const existingItemsResponse = await api.get('/maintenance/plan-items/', {
                  params: { plan: planId }
                })
                const allItems = getResponseData(existingItemsResponse)
                const existingItems = Array.isArray(allItems) ? allItems.filter(item => 
                  Number(item.so_thu_tu_dot) === soThuTuDotNum || item.so_thu_tu_dot === soThuTuDotNum
                ) : []
                if (existingItems && existingItems.length > 0) {
                  planItemId = existingItems[0].id
                  console.log('[MaintenanceReports] Import - Retrieved plan item id after undefined:', planItemId)
                } else {
                  console.warn('[MaintenanceReports] Import - No existing plan item found with so_thu_tu_dot:', soThuTuDotNum)
                }
              } catch (e) {
                console.error('[MaintenanceReports] Import - Error retrieving plan item:', e)
              }
            }
          } catch (itemError) {
            console.error('[MaintenanceReports] Import - Error creating plan item:', itemError)
            console.error('[MaintenanceReports] Import - Error response:', itemError?.response)
            console.error('[MaintenanceReports] Import - Error response data:', itemError?.response?.data)
            const errorMsg = itemError?.response?.data?.error || itemError?.response?.data?.detail || itemError.message
            
            // Nếu plan_item đã tồn tại (400 Bad Request), lấy plan_item đã có để upload report
            if (itemError?.response?.status === 400) {
              console.log('[MaintenanceReports] Import - Got 400 error, will retrieve existing plan item')
              try {
                // Lấy tất cả plan_items của plan này, sau đó filter theo so_thu_tu_dot ở frontend
                const existingItemsResponse = await api.get('/maintenance/plan-items/', {
                  params: { plan: planId }
                })
                const allItems = getResponseData(existingItemsResponse)
                console.log('[MaintenanceReports] Import - All plan items for plan:', planId, 'count:', allItems.length)
                // Filter theo so_thu_tu_dot ở frontend
                const existingItems = Array.isArray(allItems) ? allItems.filter(item => 
                  Number(item.so_thu_tu_dot) === soThuTuDotNum || item.so_thu_tu_dot === soThuTuDotNum
                ) : []
                console.log('[MaintenanceReports] Import - Filtered items with so_thu_tu_dot:', soThuTuDotNum, 'count:', existingItems.length)
                
                if (existingItems && existingItems.length > 0) {
                  planItemId = existingItems[0].id
                  console.log('[MaintenanceReports] Import - Using existing plan item:', planItemId)
                  console.log('[MaintenanceReports] Import - planItemId after catch block:', planItemId)
                  console.log('[MaintenanceReports] Import - Will continue to upload section')
                  console.log('[MaintenanceReports] Import - About to exit inner catch block, planItemId =', planItemId)
                } else {
                  console.error('[MaintenanceReports] Import - No existing plan item found with so_thu_tu_dot:', soThuTuDotNum)
                  message.error(`Không thể tạo hoặc tìm đợt bảo trì số ${soThuTuDot}. Vui lòng kiểm tra lại.`)
                  return
                }
              } catch (e) {
                console.error('[MaintenanceReports] Import - Error fetching existing plan items:', e)
                message.error(`Không thể tạo đợt bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
                return
              }
              console.log('[MaintenanceReports] Import - After inner try-catch for fetching existing items, planItemId =', planItemId)
            } else {
              console.error('[MaintenanceReports] Import - Non-400 error, cannot proceed')
              message.error(`Không thể tạo đợt bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
              return
            }
            console.log('[MaintenanceReports] Import - After itemError catch block, planItemId =', planItemId)
          }
          console.log('[MaintenanceReports] Import - After plan item creation try-catch, planItemId =', planItemId)
          console.log('[MaintenanceReports] Import - After plan item creation block, planItemId =', planItemId)
        } else {
          console.error('[MaintenanceReports] Import - planId is null, cannot create plan item')
          message.error('Không thể tạo kế hoạch bảo trì. Vui lòng kiểm tra lại.')
          return
        }
        console.log('[MaintenanceReports] Import - After planId check, planItemId =', planItemId)
      } catch (error) {
        console.error('[MaintenanceReports] Import - Error in schedule/plan creation:', error)
        console.error('[MaintenanceReports] Import - Error will cause return, planItemId =', planItemId)
        const errorMsg = error?.response?.data?.error || error?.response?.data?.detail || error.message
        message.error(`Không thể tạo đợt bảo trì: ${errorMsg || 'Lỗi không xác định'}`)
        return
      }
      
      // Kiểm tra lại planItemId một lần nữa trước khi tiếp tục
      console.log('[MaintenanceReports] Import - Exited try-catch block, planItemId =', planItemId)
      console.log('[MaintenanceReports] Import - Final check: planItemId =', planItemId, 'selectedFiles.length =', selectedFiles.length)
      if (!planItemId) {
        console.error('[MaintenanceReports] Import - planItemId is null after all attempts')
        console.error('[MaintenanceReports] Import - Full context:', { planId, schedule, soThuTuDot })
        message.error('Không thể xác định đợt bảo trì. Vui lòng kiểm tra lại thông tin.')
        return
      }
      if (!selectedFiles.length) {
        message.warning('Vui lòng chọn ít nhất một file PDF hoặc ảnh')
        return
      }
      setUploading(true)
      let successCount = 0
      let failCount = 0
      console.log('[MaintenanceReports] Import - Starting upload with planItemId:', planItemId, 'files:', selectedFiles.length)
      console.log('[MaintenanceReports] Import - System type IDs:', systemTypeIds)
      
      for (const file of selectedFiles) {
        try {
          const formData = new FormData()
          formData.append('plan_item', planItemId)
          formData.append('file', file)
          formData.append('original_name', file.name)
          if (systemTypeIds.length) formData.append('system_type_ids', JSON.stringify(systemTypeIds))
          
          console.log('[MaintenanceReports] Import - Uploading file:', file.name, 'to plan_item:', planItemId)
          const reportResponse = await api.post('/maintenance/reports/', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
          })
          console.log('[MaintenanceReports] Import - Upload success for file:', file.name)
          console.log('[MaintenanceReports] Import - Report response data:', reportResponse?.data)
          console.log('[MaintenanceReports] Import - Report ID:', reportResponse?.data?.id)
          successCount += 1
        } catch (e) {
          failCount += 1
          console.error('[MaintenanceReports] Import - Upload error for file:', file.name)
          console.error('[MaintenanceReports] Import - Error details:', e?.response?.data || e.message)
          console.error('[MaintenanceReports] Import - Error status:', e?.response?.status)
          message.error(`${file.name}: ${e?.response?.data?.error || e?.response?.data?.detail || 'Lỗi'}`)
        }
      }
      console.log('[MaintenanceReports] Import - Upload completed. Success:', successCount, 'Failed:', failCount)
      if (successCount > 0) {
        message.success(`Đã import ${successCount} file${failCount > 0 ? `, ${failCount} lỗi` : ''}`)
        coverage.reload()
        if (keepOpen) {
          setSelectedFiles([])
          uploadForm.setFieldsValue({ so_thu_tu_dot: undefined })
        } else {
          closeUploadDrawer()
        }
        
        // Set flag trước khi reset filters để tránh useEffect trigger
        setIsRefreshingAfterUpload(true)
        
        // Reset filters để hiển thị tất cả reports (bao gồm các task mới tạo)
        const resetFilters = {
          category_id: null,
          zone_id: null,
          building_id: null,
          system_type_id: null,
          so_thu_tu_dot: null,
        }
        setFilters(resetFilters)
        // Reset pagination về trang 1 để hiển thị các item mới
        setPagination((p) => ({ ...p, current: 1 }))
        // Refresh batches và reports sau khi backend đã lưu xong
        // Tăng delay để đảm bảo backend đã commit transaction và state đã cập nhật
        setTimeout(async () => {
          try {
            // Gọi fetchReports KHÔNG filter theo operating_year để đảm bảo hiển thị tất cả reports mới tạo
            setReportsLoading(true)
            const params = {}
            // Không thêm operating_year filter để tránh lỗi khi report có operating_year khác
            // Không thêm filter nào khác để hiển thị tất cả reports
            
            console.log('[MaintenanceReports] Refreshing reports after upload with params (no operating_year filter):', params)
            
            // Fetch trang 1 reports không filter
            const res = await api.get('/maintenance/reports/', { params: { ...params, page: 1, page_size: pagination.pageSize } })
            const data = res.data
            const list = Array.isArray(data) ? data : (data?.results || [])
            const count = data?.count ?? list.length
            setReports(list)
            setReportsTotalCount(count)
            
            // Refresh batches
            await fetchBatches()
          } catch (e) {
            console.error('[MaintenanceReports] Error refreshing reports after upload:', e)
            console.error('[MaintenanceReports] Error details:', e?.response?.data || e.message)
            // Fallback: gọi fetchReports() thông thường
            await fetchReports()
            await fetchBatches()
          } finally {
            setReportsLoading(false)
            setIsRefreshingAfterUpload(false)
          }
        }, 1500)
      } else if (failCount > 0) {
        message.error('Import thất bại. Vui lòng kiểm tra lại.')
      }
    } catch (e) {
      const errMsg = e?.response?.data?.error || e?.message || 'Import thất bại'
      message.error(errMsg)
    } finally {
      setUploading(false)
    }
  }

  const handleBatchDelete = async () => {
    if (!selectedRowKeys.length) return
    try {
      setDeletingSelected(true)
      const results = await Promise.allSettled(
        selectedRowKeys.map((id) => api.delete(`/maintenance/reports/${id}/`))
      )
      const failedIds = selectedRowKeys.filter((_, i) => results[i].status === 'rejected')
      const deleted = selectedRowKeys.length - failedIds.length
      if (failedIds.length === 0) {
        message.success(`Đã xóa ${deleted} biên bản`)
      } else {
        message.warning(`Đã xóa ${deleted} biên bản, ${failedIds.length} biên bản xóa không thành công`)
      }
      setSelectedRowKeys(failedIds)
      fetchReports()
    } finally {
      setDeletingSelected(false)
    }
  }

  const handleEditSubmit = async () => {
    if (!editingReport) return
    try {
      const values = await editForm.validateFields().catch(() => null)
      if (!values) return
      const { so_thu_tu_dot: soThuTuDot } = values
      const buildingId = editStep.building_id
      const systemTypeIds = Array.isArray(editStep.system_type_ids) ? editStep.system_type_ids : (editStep.system_type_id != null ? [editStep.system_type_id] : [])
      if (!buildingId || !systemTypeIds.length || soThuTuDot == null) {
        message.warning('Vui lòng chọn đủ: Công trình, ít nhất một Hệ thống và nhập Đợt')
        return
      }
      const firstSystemId = systemTypeIds[0]
      const matched = batchesWithCategory.find(
        (b) =>
          b.building_id === Number(buildingId) &&
          b.system_type_id === Number(firstSystemId) &&
          b.so_thu_tu_dot === Number(soThuTuDot)
      )
      const planItemId = matched?.id
      if (!planItemId) {
        message.warning(`Không tìm thấy đợt bảo trì số ${soThuTuDot} cho Công trình và Hệ thống đã chọn`)
        return
      }
      setEditSubmitting(true)
      const firstNewFile = editReplaceFiles[0]
      if (firstNewFile) {
        const formData = new FormData()
        formData.append('plan_item', planItemId)
        formData.append('file', firstNewFile)
        formData.append('original_name', firstNewFile.name || editingReport.original_name || '')
        if (systemTypeIds.length) formData.append('system_type_ids', JSON.stringify(systemTypeIds))
        await api.patch(`/maintenance/reports/${editingReport.id}/`, formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      } else {
        await api.patch(`/maintenance/reports/${editingReport.id}/`, {
          plan_item: planItemId,
          system_type_ids: systemTypeIds,
        })
      }
      message.success('Đã cập nhật biên bản')
      setEditModalVisible(false)
      setEditingReport(null)
      setEditReplaceFiles([])
      editForm.resetFields()
      fetchReports()
    } catch (e) {
      if (e?.errorFields) return
      message.error(e?.response?.data?.error || e?.message || 'Cập nhật thất bại')
    } finally {
      setEditSubmitting(false)
    }
  }

  const columns = [
    {
      // Gộp Danh mục + Khu vực vào dòng phụ của Công trình (trước là 3 cột riêng, tên bị cắt)
      title: 'Công trình',
      key: 'building_name',
      width: 240,
      render: (_, record) => {
        const sub = [record.zone_name, record.category_name].filter(Boolean).join(' · ')
        return (
          <div className="mnt-cell-stack">
            <Typography.Text strong ellipsis={{ tooltip: record.building_name }}>
              {record.building_name || '-'}
            </Typography.Text>
            {sub ? (
              <Typography.Text type="secondary" ellipsis={{ tooltip: sub }} className="mnt-cell-sub">
                {sub}
              </Typography.Text>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Hệ thống',
      key: 'system_type_names',
      width: 180,
      render: (_, record) => {
        const names = record.system_type_names && Array.isArray(record.system_type_names) ? record.system_type_names : (record.system_type_name ? [record.system_type_name] : [])
        if (!names.length) return '-'
        return (
          <Space size={[4, 4]} wrap>
            {names.map((name, i) => (
              <Tag key={i}>{name}</Tag>
            ))}
          </Space>
        )
      },
    },
    {
      title: 'Đợt',
      dataIndex: 'so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 72,
      align: 'center',
      render: (val) => (val != null ? `Đợt ${val}` : '-'),
    },
    {
      // Gộp Tên file + Loại: biểu tượng PDF / ảnh đứng trước tên, bấm tên = mở file
      title: 'Biên bản',
      dataIndex: 'original_name',
      key: 'original_name',
      render: (name, record) => {
        const isPdf = record.file_type === 'pdf'
        const icon = isPdf ? (
          <FilePdfOutlined style={{ color: TONE.danger.color }} />
        ) : (
          <PictureOutlined style={{ color: TONE.info.color }} />
        )
        const label = name || (isPdf ? 'Biên bản PDF' : 'Ảnh biên bản')
        return (
          <div className="mnt-report-file">
            {icon}
            {record.file_url ? (
              <Typography.Link
                href={record.file_url}
                target="_blank"
                rel="noopener noreferrer"
                ellipsis
                title={label}
                onClick={(e) => e.stopPropagation()}
              >
                {label}
              </Typography.Link>
            ) : (
              <Typography.Text ellipsis={{ tooltip: label }}>{label}</Typography.Text>
            )}
          </div>
        )
      },
    },
    {
      title: 'Ngày tải lên',
      dataIndex: 'uploaded_at',
      key: 'uploaded_at',
      width: 120,
      render: (v) =>
        v ? (
          <div className="mnt-cell-stack">
            <span>{dayjs(v).format('DD/MM/YYYY')}</span>
            <Typography.Text type="secondary" className="mnt-cell-sub">
              {dayjs(v).format('HH:mm')}
            </Typography.Text>
          </div>
        ) : (
          '-'
        ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 64,
      align: 'right',
      fixed: 'right',
      render: (_, record) => (
        <RowActions
          actions={[
            {
              key: 'edit',
              label: 'Sửa',
              icon: <EditOutlined />,
              hidden: !canEdit,
              onClick: () => openEditReport(record),
            },
          ]}
        />
      ),
    },
  ]

  const activeReportsFilterCount = [
    filters.category_id,
    filters.zone_id,
    filters.building_id,
    filters.system_type_id,
    filters.so_thu_tu_dot,
  ].filter((v) => v != null && v !== '').length

  // "Tải biên bản" cho một đợt thiếu: mở form tải lên đã chọn sẵn công trình / hệ thống / đợt
  const openUploadForMissing = (row) => {
    uploadPrefillRef.current = {
      category_id: row.category_id ?? null,
      zone_id: row.zone_id ?? null,
      building_id: row.building_id,
      system_type_ids: row.system_type_id ? [row.system_type_id] : [],
      so_thu_tu_dot: row.dot,
    }
    setSelectedFiles([])
    setUploadModalVisible(true)
  }

  const cs = coverage.data?.summary
  const coverageScope = coverageMonth && view === 'missing' ? `T${coverageMonth}/${coverageYear}` : `năm ${coverageYear}`
  const reportCards = [
    {
      key: 'reports',
      label: 'Biên bản đã tải',
      value: cs?.reports_total,
      tone: 'neutral',
      hint: cs ? `${cs.reports_period} trong ${coverageScope} · ${cs.buildings_period} công trình` : null,
    },
    {
      key: 'rate',
      label: `Đợt xong có biên bản · ${coverageScope}`,
      value: cs ? `${cs.rate}%` : null,
      tone: cs ? (cs.rate >= 90 ? 'success' : cs.rate >= 60 ? 'warning' : 'danger') : 'neutral',
      hint: cs ? `${cs.with_report}/${cs.done} đợt đã xong` : null,
    },
    {
      key: 'missing',
      label: 'Đợt xong thiếu biên bản',
      value: cs?.missing,
      tone: cs?.missing ? 'warning' : 'neutral',
      hint: cs ? `${cs.missing_buildings} công trình — bấm để xem` : null,
    },
  ]

  const openEditReport = (record) => {
    setEditingReport(record)
    setEditReplaceFiles([])
    setEditModalVisible(true)
  }

  return (
    <div style={{ padding: '0 8px' }}>
      <Card>
        <StatCards
          loading={coverage.loading && !coverage.data}
          items={reportCards}
          activeKey={view === 'missing' ? 'missing' : null}
          onItemClick={(key) => setView(key === 'missing' && view !== 'missing' ? 'missing' : 'reports')}
        />
        <div className="mnt-reports-views">
          <Segmented
            value={view}
            onChange={setView}
            options={[
              { value: 'reports', label: 'Biên bản đã tải' },
              { value: 'missing', label: `Đợt xong thiếu biên bản${cs ? ` (${cs.missing})` : ''}` },
            ]}
          />
          {view === 'missing' && (
            <>
              <Select
                value={coverageYear}
                onChange={setCoverageYear}
                style={{ width: 110 }}
                options={[0, 1, 2].map((i) => {
                  const y = dayjs().year() - i
                  return { value: y, label: `Năm ${y}` }
                })}
              />
              <ReloadButton onClick={coverage.reload} loading={coverage.loading} />
            </>
          )}
        </div>
        {view === 'missing' ? (
          <MissingReportsPanel
            rows={coverage.data?.missing || []}
            loading={coverage.loading}
            canCreate={canCreate}
            onUpload={openUploadForMissing}
            initialBuildingId={initialMissingBuildingRef.current}
            isMobile={isMobile}
          />
        ) : isMobile ? (
          <>
            <div className="mnt-m-toolbar">
              <div className="mnt-m-toolbar-row">
                {canCreate && (
                  <Tooltip title="Thêm biên bản">
                    <Button
                      type="primary"
                      icon={<UploadOutlined />}
                      onClick={() => setUploadModalVisible(true)}
                      className="mnt-m-btn-icon mnt-m-btn-add"
                      aria-label="Thêm biên bản"
                    />
                  </Tooltip>
                )}
                <Badge count={activeReportsFilterCount} size="small" offset={[-4, 4]}>
                  <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                    Lọc
                  </Button>
                </Badge>
                <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                  <Tooltip title="Làm mới">
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={() => fetchReports()}
                      loading={reportsLoading}
                      className="mnt-m-btn-icon mnt-m-btn-reload"
                      aria-label="Làm mới"
                    />
                  </Tooltip>
                </div>
              </div>
            </div>

            {canDelete && (
              <BulkBar count={selectedRowKeys.length} onClear={() => setSelectedRowKeys([])}>
                <Popconfirm
                  title={`Xóa ${selectedRowKeys.length} biên bản đã chọn?`}
                  okText="Xóa"
                  okButtonProps={{ danger: true }}
                  onConfirm={handleBatchDelete}
                >
                  <Button danger size="small" icon={<DeleteOutlined />} loading={deletingSelected}>
                    Xóa
                  </Button>
                </Popconfirm>
              </BulkBar>
            )}

            <MaintenanceFilterDrawer
              open={filterOpen}
              onClose={() => setFilterOpen(false)}
              activeCount={activeReportsFilterCount}
              onClear={handleResetFilters}
            >
              <div className="mnt-m-filter-field">
                <label>Danh mục</label>
                <Select
                  allowClear
                  placeholder="Danh mục"
                  style={{ width: '100%' }}
                  value={filters.category_id ?? undefined}
                  onChange={(v) => handleFilterChange('category_id', v)}
                  options={categories.map((c) => ({ label: c.name, value: c.id }))}
                  loading={treeLoading}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Khu vực</label>
                <Select
                  allowClear
                  placeholder="Khu vực"
                  style={{ width: '100%' }}
                  value={filters.zone_id ?? undefined}
                  onChange={(v) => handleFilterChange('zone_id', v)}
                  options={zones.map((z) => ({ label: z.name, value: z.id }))}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Công trình</label>
                <Select
                  allowClear
                  showSearch
                  placeholder="Công trình"
                  style={{ width: '100%' }}
                  value={filters.building_id ?? undefined}
                  onChange={(v) => handleFilterChange('building_id', v)}
                  options={buildings.map((b) => ({ label: b.name, value: b.id }))}
                  filterOption={(input, option) =>
                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Hệ thống</label>
                <Select
                  allowClear
                  placeholder="Hệ thống"
                  style={{ width: '100%' }}
                  value={filters.system_type_id ?? undefined}
                  onChange={(v) => handleFilterChange('system_type_id', v)}
                  options={(filters.building_id && filterBuildingSystemTypes?.length
                    ? filterBuildingSystemTypes
                    : systemTypes || []
                  ).map((s) => ({ label: s.name, value: s.id }))}
                  loading={filters.building_id ? filterBuildingSystemsLoading : false}
                />
              </div>
              <div className="mnt-m-filter-field">
                <label>Đợt</label>
                <Input
                  placeholder="Đợt (số)"
                  style={{ width: '100%' }}
                  value={filters.so_thu_tu_dot ?? undefined}
                  onChange={(e) => handleFilterChange('so_thu_tu_dot', e.target.value || undefined)}
                />
              </div>
            </MaintenanceFilterDrawer>

            <ReportsMobileList
              items={reports}
              loading={reportsLoading}
              selectedRowKeys={selectedRowKeys}
              setSelectedRowKeys={setSelectedRowKeys}
              canEdit={canEdit}
              canDelete={canDelete}
              onEdit={openEditReport}
            />

            {reportsTotalCount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <Pagination
                  size="small"
                  current={pagination.current}
                  pageSize={pagination.pageSize}
                  total={reportsTotalCount}
                  showSizeChanger
                  pageSizeOptions={[10, 20, 50, 100]}
                  onChange={(page, pageSize) => {
                    setPagination({ current: page, pageSize: pageSize || pagination.pageSize })
                    fetchReports(page, pageSize || pagination.pageSize)
                  }}
                />
              </div>
            )}
          </>
        ) : (
          <>
        <PageToolbar
          left={
            canCreate && (
              <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadModalVisible(true)}>
                Thêm biên bản
              </Button>
            )
          }
          right={
            <>
              <FilterButton
                active={filterVisible}
                count={activeReportsFilterCount}
                onClick={() => setFilterVisible(!filterVisible)}
              />
              <ReloadButton onClick={() => fetchReports()} loading={reportsLoading} />
            </>
          }
        />

        {canDelete && (
          <BulkBar count={selectedRowKeys.length} onClear={() => setSelectedRowKeys([])}>
            <Popconfirm
              title={`Xóa ${selectedRowKeys.length} biên bản đã chọn?`}
              okText="Xóa"
              okButtonProps={{ danger: true }}
              onConfirm={handleBatchDelete}
            >
              <Button danger size="small" icon={<DeleteOutlined />} loading={deletingSelected}>
                Xóa
              </Button>
            </Popconfirm>
          </BulkBar>
        )}

        {filterVisible && (
          <Card size="small" style={{ marginBottom: 12, backgroundColor: 'var(--app-bg-layout)' }}>
            <Row gutter={[12, 12]} align="middle" wrap={false}>
              <Col flex="1 1 0" style={{ minWidth: 0 }}>
                <Select
                  allowClear
                  placeholder="Danh mục"
                  style={{ width: '100%' }}
                  size="small"
                  value={filters.category_id ?? undefined}
                  onChange={(v) => handleFilterChange('category_id', v)}
                  options={categories.map((c) => ({ label: c.name, value: c.id }))}
                  loading={treeLoading}
                />
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 0 }}>
                <Select
                  allowClear
                  placeholder="Khu vực"
                  style={{ width: '100%' }}
                  size="small"
                  value={filters.zone_id ?? undefined}
                  onChange={(v) => handleFilterChange('zone_id', v)}
                  options={zones.map((z) => ({ label: z.name, value: z.id }))}
                />
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 0 }}>
                <Select
                  allowClear
                  showSearch
                  placeholder="Công trình"
                  style={{ width: '100%' }}
                  size="small"
                  value={filters.building_id ?? undefined}
                  onChange={(v) => handleFilterChange('building_id', v)}
                  options={buildings.map((b) => ({ label: b.name, value: b.id }))}
                  filterOption={(input, option) =>
                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                />
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 0 }}>
                <Select
                  allowClear
                  placeholder="Hệ thống"
                  style={{ width: '100%' }}
                  size="small"
                  value={filters.system_type_id ?? undefined}
                  onChange={(v) => handleFilterChange('system_type_id', v)}
                  options={(filters.building_id && filterBuildingSystemTypes?.length ? filterBuildingSystemTypes : systemTypes || []).map((s) => ({ label: s.name, value: s.id }))}
                  loading={filters.building_id ? filterBuildingSystemsLoading : false}
                  notFoundContent={filters.building_id && filterBuildingSystemsLoading ? 'Đang tải...' : 'Chưa có hệ thống'}
                />
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 0 }}>
                <Input
                  placeholder="Đợt (số)"
                  style={{ width: '100%' }}
                  size="small"
                  value={filters.so_thu_tu_dot ?? undefined}
                  onChange={(e) => handleFilterChange('so_thu_tu_dot', e.target.value || undefined)}
                />
              </Col>
              <Col flex="0 0 auto">
                <Button icon={<ReloadOutlined />} onClick={handleResetFilters} size="small">
                  Đặt lại
                </Button>
              </Col>
            </Row>
          </Card>
        )}

        <Table
          rowKey="id"
          rowSelection={{
            selectedRowKeys,
            onChange: (keys) => setSelectedRowKeys(keys),
          }}
          columns={canEdit ? columns : columns.filter((c) => c.key !== 'actions')}
          dataSource={reports}
          loading={reportsLoading}
          sticky={{ offsetHeader: 64 }}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: reportsTotalCount,
            pageSizeOptions: [10, 20, 50, 100],
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} dòng`,
            onChange: (page, pageSize) => {
              setPagination({ current: page, pageSize: pageSize || pagination.pageSize })
              fetchReports(page, pageSize || pagination.pageSize)
            },
          }}
          locale={{ emptyText: <Empty description="Chưa có biên bản nào" /> }}
          scroll={{ x: 900 }}
        />

          </>
        )}
      </Card>

      <Drawer
        className="mnt-form-drawer"
        title="Thêm biên bản"
        open={uploadModalVisible}
        onClose={closeUploadDrawer}
        width={isMobile ? '100%' : 'min(560px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={closeUploadDrawer}>Đóng</Button>
            <Button loading={uploading} onClick={() => handleUploadSubmit({ keepOpen: true })}>
              Thêm mới
            </Button>
            <Button type="primary" loading={uploading} onClick={() => handleUploadSubmit()}>
              Tải lên
            </Button>
          </Space>
        }
      >
        <Form form={uploadForm} layout="vertical">
          <Form.Item label="1. Danh mục" required>
            <Select
              placeholder="Chọn Danh mục"
              allowClear
              value={importStep.category_id ?? undefined}
              onChange={(v) => {
                setImportStep((s) => ({
                  ...s,
                  category_id: v ?? null,
                  zone_id: null,
                  building_id: null,
                  system_type_ids: [],
                }))
              }}
              options={categories.map((c) => ({ label: c.name, value: c.id }))}
              loading={treeLoading}
            />
          </Form.Item>
          <Form.Item label="2. Khu vực" required>
            <Select
              placeholder="Chọn Khu vực"
              allowClear
              value={importStep.zone_id ?? undefined}
              onChange={(v) => {
                setImportStep((s) => ({
                  ...s,
                  zone_id: v ?? null,
                  building_id: null,
                  system_type_ids: [],
                }))
              }}
              options={importZones.map((z) => ({ label: z.name, value: z.id }))}
              disabled={!importStep.category_id}
            />
          </Form.Item>
          <Form.Item label="3. Công trình" required>
            <Select
              placeholder="Chọn Công trình"
              allowClear
              showSearch
              value={importStep.building_id ?? undefined}
              onChange={(v) => {
                console.log('[MaintenanceReports] Import - Building onChange:', v)
                setImportStep((s) => {
                  const next = {
                  ...s,
                  building_id: v ?? null,
                  system_type_ids: [],
                  }
                  console.log('[MaintenanceReports] Import - New importStep:', next)
                  return next
                })
                // useEffect sẽ tự động fetch building systems
              }}
              options={importBuildings.map((b) => ({ label: b.name, value: b.id }))}
              disabled={!importStep.zone_id}
              filterOption={(input, option) =>
                (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
              }
            />
          </Form.Item>
          <Form.Item 
            label="4. Hệ thống (chọn 1 hoặc nhiều)" 
            required
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một hệ thống' }]}
          >
            <Select
              mode="multiple"
              placeholder={importStep.building_id ? "Chọn một hoặc nhiều Hệ thống" : "Vui lòng chọn công trình trước"}
              value={importStep.system_type_ids?.length ? importStep.system_type_ids : undefined}
              onChange={(v) => {
                setImportStep((s) => ({ 
                  ...s, 
                  system_type_ids: Array.isArray(v) ? v : []
                }))
              }}
              disabled={!importStep.building_id}
              loading={importBuildingSystemsLoading}
              showSearch
              filterOption={(input, option) =>
                (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
              notFoundContent={importBuildingSystemsLoading ? 'Đang tải...' : 'Chưa có hệ thống. Kiểm tra công trình đã gắn hệ thống chưa.'}
            >
              {importBuildingSystemTypes.map(st => (
                <Select.Option key={st.id} value={st.id} label={st.name}>
                  {st.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item name="so_thu_tu_dot" label="5. Đợt (số thứ tự)" rules={[{ required: true, message: 'Nhập số thứ tự đợt bảo trì' }]}>
            <Input
              placeholder="VD: 1, 2, 3..."
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label="File (PDF hoặc ảnh, có thể chọn nhiều)" required>
            <Upload
              multiple
              beforeUpload={beforeUpload}
              accept=".pdf,.jpg,.jpeg,.png,.gif,.webp"
              fileList={selectedFiles.map((f, i) => ({ uid: String(i), name: f.name, status: 'done' }))}
              onRemove={(file) => {
                const idx = parseInt(file.uid, 10)
                if (!isNaN(idx)) setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
              }}
            >
              <Button icon={<UploadOutlined />}>Chọn nhiều file PDF hoặc ảnh</Button>
            </Upload>
          </Form.Item>
        </Form>
      </Drawer>

      <Drawer
        className="mnt-form-drawer"
        title="Sửa biên bản"
        open={editModalVisible}
        onClose={() => {
          setEditModalVisible(false)
          setEditingReport(null)
          setEditReplaceFiles([])
          setEditStep({ category_id: null, zone_id: null, building_id: null, system_type_ids: [], so_thu_tu_dot: null })
          editForm.resetFields()
        }}
        width={isMobile ? '100%' : 'min(560px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setEditModalVisible(false)
                setEditingReport(null)
                setEditReplaceFiles([])
                setEditStep({ category_id: null, zone_id: null, building_id: null, system_type_ids: [], so_thu_tu_dot: null })
                editForm.resetFields()
              }}
            >
              Đóng
            </Button>
            <Button type="primary" loading={editSubmitting} onClick={handleEditSubmit}>
              Cập nhật
            </Button>
          </Space>
        }
      >
        {editingReport && (
          <Form form={editForm} layout="vertical">
            <Form.Item label="1. Danh mục" required>
              <Select
                placeholder="Chọn Danh mục"
                allowClear
                value={editStep.category_id ?? undefined}
                onChange={(v) =>
                  setEditStep((s) => ({
                    ...s,
                    category_id: v ?? null,
                    zone_id: null,
                    building_id: null,
                    system_type_ids: [],
                  }))
                }
                options={categories.map((c) => ({ label: c.name, value: c.id }))}
                loading={treeLoading}
              />
            </Form.Item>
            <Form.Item label="2. Khu vực" required>
              <Select
                placeholder="Chọn Khu vực"
                allowClear
                value={editStep.zone_id ?? undefined}
                onChange={(v) =>
                  setEditStep((s) => ({
                    ...s,
                    zone_id: v ?? null,
                    building_id: null,
                    system_type_ids: [],
                  }))
                }
                options={editZones.map((z) => ({ label: z.name, value: z.id }))}
                disabled={!editStep.category_id}
              />
            </Form.Item>
            <Form.Item label="3. Công trình" required>
              <Select
                placeholder="Chọn Công trình"
                allowClear
                showSearch
                value={editStep.building_id ?? undefined}
                onChange={(v) =>
                  setEditStep((s) => ({
                    ...s,
                    building_id: v ?? null,
                    system_type_ids: [],
                  }))
                }
                options={editBuildings.map((b) => ({ label: b.name, value: b.id }))}
                disabled={!editStep.zone_id}
                filterOption={(input, option) =>
                  (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                }
              />
            </Form.Item>
            <Form.Item label="4. Hệ thống (chọn 1 hoặc nhiều)" required>
              <Select
                mode="multiple"
                placeholder="Chọn một hoặc nhiều Hệ thống"
                allowClear
                value={editStep.system_type_ids?.length ? editStep.system_type_ids : undefined}
                onChange={(v) =>
                  setEditStep((s) => ({ ...s, system_type_ids: Array.isArray(v) ? v : [] }))
                }
                options={editSystemOptions.map((s) => ({ label: s.name, value: s.id }))}
                disabled={!editStep.building_id}
                loading={editBuildingSystemsLoading}
                notFoundContent={editBuildingSystemsLoading ? 'Đang tải...' : 'Chưa có hệ thống. Kiểm tra công trình đã gắn hệ thống chưa.'}
              />
            </Form.Item>
            <Form.Item name="so_thu_tu_dot" label="5. Đợt (số thứ tự)" rules={[{ required: true, message: 'Nhập số thứ tự đợt' }]}>
              <Input placeholder="VD: 1, 2, 3..." style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label="6. File hiện tại (danh sách file cũ)">
              {editingReport?.file_url || editingReport?.original_name ? (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  <li>
                    <a href={editingReport.file_url} target="_blank" rel="noopener noreferrer">
                      {editingReport.original_name || 'Xem file'}
                    </a>
                  </li>
                </ul>
              ) : (
                <Text type="secondary">Không có file</Text>
              )}
            </Form.Item>
            <Form.Item label="7. Thay file mới (tùy chọn, có thể chọn nhiều — dùng file đầu để thay thế)">
              <Upload
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.gif,.webp"
                fileList={editReplaceFiles.map((f, i) => ({ uid: `new-${i}`, name: f.name, status: 'done' }))}
                onRemove={(file) => {
                  const idx = parseInt(String(file.uid).replace('new-', ''), 10)
                  if (!isNaN(idx)) setEditReplaceFiles((prev) => prev.filter((_, i) => i !== idx))
                }}
                beforeUpload={(file) => {
                  const ext = (file.name || '').split('.').pop()?.toLowerCase()
                  if (!ALLOWED_EXTENSIONS.includes(ext)) {
                    message.error('Chỉ chấp nhận file PDF hoặc ảnh')
                    return Upload.LIST_IGNORE
                  }
                  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
                    message.error(`File không được vượt quá ${MAX_FILE_SIZE_MB}MB`)
                    return Upload.LIST_IGNORE
                  }
                  setEditReplaceFiles((prev) => [...prev, file])
                  return false
                }}
              >
                <Button icon={<UploadOutlined />}>Chọn nhiều file (file đầu dùng để thay thế)</Button>
              </Upload>
            </Form.Item>
          </Form>
        )}
      </Drawer>
    </div>
  )
}

export default MaintenanceReports
