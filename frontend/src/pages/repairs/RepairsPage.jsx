import useCustomerFilters, { customerFilterFromUrl, customerFilterParams } from '../../components/customers/useCustomerFilters'
import { customerDiffers } from '../../components/customers/SiteCustomerCell'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Table,
  Tag,
  Button,
  Grid,
  Input,
  Tooltip,
  Empty,
  message,
  Spin,
} from 'antd'
import {
  PlusOutlined,
  DeleteOutlined,
  ReloadOutlined,
  CheckOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData, getAllPaginatedData } from '../../utils/api'
import { filterLeaderUsers, filterTechDepartmentUsers } from '../../utils/rolePermissions'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../../utils/incidentRepairQuery'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../Maintenance/hooks'
import ExportMenuButton from '../Maintenance/components/ExportMenuButton'
import useIsMobile from '../../hooks/useIsMobile'
import { ExportMenu, ReloadButton, RowActions } from '../../components/ui'
import FilterBar, { peopleOptions } from '../../components/filters/FilterBar'
import ListPaginationBar from '../../components/incidentsRepairs/ListPaginationBar'
import {
  dateFiltersFromPeriod,
  hydrateDateFiltersFromRange,
  periodFromDateFilters,
  resolveDateFilterBounds,
  sameDateFilterState,
} from '../../components/incidentsRepairs/dateFilterUtils'
import {
  colorRepairStatus,
  labelRepairStatus,
  REPAIR_STATUS_LABELS,
} from '../../constants/incidentRepairLabels'
import { useModulePermission } from '../../hooks/useModulePermission'
import useCompleteWork from '../../components/workCompletion/useCompleteWork'
import RepairDrawer from './components/RepairDrawer'
import RepairDetailPanel from './components/RepairDetailPanel'
import { repairKpiKey } from './components/RepairKpiCards'
import { useRepairKpi } from './hooks/useRepairKpi'
import {
  REPAIR_QUEUE_HINTS,
  REPAIR_QUEUE_LABELS,
  fetchRepairQueue,
  toRepairQueueItem,
  toRepairStepItem,
} from './repairQueueModel'
import { useWorkQueue } from '../../components/workQueue/useWorkQueue'
import PageHeader from '../../components/workQueue/PageHeader'
import KpiFilterCards from '../../components/workQueue/KpiFilterCards'
import SummaryList from '../../components/workQueue/SummaryList'
import LeadSuggestionBar from '../../components/workQueue/LeadSuggestionBar'
import ViewSwitch from '../../components/workQueue/ViewSwitch'
import StepQueue from '../../components/workQueue/StepQueue'
import RepairsMobileList from './components/mobile/RepairsMobileList'
import {
  exportRepairsListExcel,
  exportRepairsListPdf,
  printRepairsList,
  resolveRepairFilterLabels,
} from './exportHelpers'
import {
  REPAIR_ATTENTIONS,
  REPAIR_ATTENTION_LABELS,
  REPAIR_LOCATION_OPTIONS,
  describeRepairDue,
  getRepairCode,
  getRepairPlainTitle,
  getRepairTitle,
  isChargeableRepair,
} from './utils'
import { formatVndCompact } from '../repairRevenue/utils'
import { RepairPeopleCell } from './components/RepairPeopleCell'
import './repairs.css'
import '../Maintenance/maintenance.css'

const VALID_REPAIR_STATUSES = Object.keys(REPAIR_STATUS_LABELS)

const EMPTY_REPAIR_FILTERS = {
  dateMode: 'day',
  filterDate: null,
  filterMonth: null,
  filterRange: null,
  status: null,
  title: null,
  repair_location: null,
  leader: null,
  building_name: null,
  system_type_name: null,
  is_chargeable: null,
  customer: null, // Khách hàng / Nhóm KH — ?customer= / ?customer_group=
  customer_group: null,
  focus_id: null,
  // Thẻ tồn đọng (overdue, unassigned, …) — bỏ qua năm / ngày / trạng thái
  attention: null,
}

const getStoredOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

function parseRepairFiltersFromSearchParams(searchParams) {
  const next = { ...EMPTY_REPAIR_FILTERS }
  const statusParam = searchParams.get('status')
  if (statusParam && VALID_REPAIR_STATUSES.includes(statusParam)) {
    next.status = statusParam
  }
  const dateHydrated = hydrateDateFiltersFromRange(
    searchParams.get('start_date'),
    searchParams.get('end_date'),
  )
  if (dateHydrated) Object.assign(next, dateHydrated)
  const searchParam = searchParams.get('search')
  if (searchParam) next.title = searchParam
  const attentionParam = searchParams.get('attention')
  if (attentionParam && REPAIR_ATTENTIONS.includes(attentionParam)) next.attention = attentionParam
  Object.assign(next, customerFilterFromUrl(searchParams.toString()))
  return next
}

function parseOperatingYearFromSearchParams(searchParams, fallback) {
  const yearParam = searchParams.get('operating_year')
  if (yearParam) {
    const y = parseInt(yearParam, 10)
    if (Number.isFinite(y)) return y
  }
  return fallback
}

/** Dòng mã riêng trên ô «Phiếu sửa chữa» — chỉ khi tiêu đề không phải chính mã (phiếu cũ gõ mã làm tiêu đề). */
function codeLine(record) {
  const code = getRepairCode(record)
  return code && getRepairPlainTitle(record).toLowerCase() !== code.toLowerCase() ? code : ''
}

const RepairsPage = () => {
  const isMobile = useIsMobile()
  const { canCreate, canEdit, canDelete } = useModulePermission('repairs')
  const { openComplete, completeModal } = useCompleteWork()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [repairs, setRepairs] = useState([])
  const [loading, setLoading] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState('create')
  const [selectedRepair, setSelectedRepair] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [buildingNames, setBuildingNames] = useState([])
  const [systemNames, setSystemNames] = useState([])
  const [users, setUsers] = useState([])
  const [leaderUsers, setLeaderUsers] = useState([])
  const [filters, setFilters] = useState(() => parseRepairFiltersFromSearchParams(searchParams))
  // Mặc định Hàng đợi; link có bộ lọc (Tổng quan, ?attention=, ?id=) mở Danh sách
  const [repairView, setRepairView] = useState(() => (
    ['attention', 'status', 'start_date', 'search', 'id', 'customer', 'customer_group'].some((k) => searchParams.has(k)) ? 'list' : 'queue'
  ))
  const { records: queueRecords, loading: queueLoading, reload: reloadQueue } = useWorkQueue(
    fetchRepairQueue,
    repairView === 'queue',
  )
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const fetchingRef = useRef(false)
  const pendingFetchRef = useRef(null)
  // State giao diện của layout hàng đợi (không ảnh hưởng dữ liệu)
  const screens = Grid.useBreakpoint()
  const [queueKeyword, setQueueKeyword] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set(['done']))
  const [selectedQueueId, setSelectedQueueId] = useState(null)
  // Mobile: chạm phiếu = khung chi tiết kiểu Sự cố (giữ bản ghi lúc mở, đọc lại bản mới nhất theo id khi danh sách đổi)
  const [mobileDetail, setMobileDetail] = useState(null)

  const [activeOperatingYear, setActiveOperatingYear] = useState(() =>
    parseOperatingYearFromSearchParams(searchParams, getStoredOperatingYear()),
  )
  const { years: operatingYearsList } = useOperatingYears()
  const kpiMonth = useMemo(() => {
    const bounds = resolveDateFilterBounds(filters)
    if (!bounds || filters.dateMode !== 'month') return null
    return dayjs(bounds.start).month() + 1
  }, [filters])
  const { kpi, loading: kpiLoading, refresh: refreshKpi } = useRepairKpi({
    operatingYear: activeOperatingYear,
    month: kpiMonth,
  })

  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  useEffect(() => {
    const loadLookups = async () => {
      try {
        const [buildingsData, systemRes, usersRes] = await Promise.all([
          getAllPaginatedData('/buildings', {
            building_type: 'building',
            cache_ttl: 300,
          }),
          api.get('/system-types/', { params: { cache_ttl: 300 } }),
          api.get('/users/', { params: { status: 'active', cache_ttl: 300 } }),
        ])
        setBuildingNames(
          (buildingsData || [])
            .map((b) => b.name)
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b, 'vi')),
        )
        const systems = getResponseData(systemRes) || []
        setSystemNames(
          systems
            .map((s) => s.name)
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b, 'vi')),
        )
        const allUsers = getResponseData(usersRes) || []
        setUsers(filterTechDepartmentUsers(allUsers))
        setLeaderUsers(filterLeaderUsers(allUsers))
      } catch (err) {
        console.error('[RepairsPage] lookups:', err)
      }
    }
    loadLookups()
  }, [])

  const filtersRef = useRef(filters)
  const yearRef = useRef(activeOperatingYear)
  const paginationRef = useRef(pagination)
  const fetchRepairsRef = useRef(null)
  filtersRef.current = filters
  yearRef.current = activeOperatingYear
  paginationRef.current = pagination

  const buildParams = useCallback((page, pageSize, bypassCache = false) => {
    const f = filtersRef.current
    // FAB: pin đúng 1 phiếu
    if (f.focus_id != null && f.focus_id !== '') {
      return {
        page: 1,
        page_size: pageSize,
        id: f.focus_id,
        cache_ttl: bypassCache ? 0 : 60,
      }
    }
    const params = {
      page,
      page_size: pageSize,
      cache_ttl: bypassCache ? 0 : 60,
    }
    if (f.title) params.search = f.title
    // Thẻ tồn đọng tính mọi thời điểm (khớp số trên thẻ) → bỏ năm / ngày / trạng thái
    if (f.attention) params.attention = f.attention
    else {
      if (yearRef.current) params.operating_year = yearRef.current
      if (f.status === 'done') params.status_in = 'completed,returned'
      else if (f.status) params.status = f.status
      const dateBounds = resolveDateFilterBounds(f)
      if (dateBounds) {
        params.start_date = dateBounds.start
        params.end_date = dateBounds.end
      }
    }
    if (f.repair_location) params.repair_location = f.repair_location
    if (f.leader) params.leader = f.leader
    if (f.building_name) params.building_name = f.building_name
    if (f.system_type_name) params.system_type_name = f.system_type_name
    if (f.is_chargeable) params.is_chargeable = f.is_chargeable === 'yes' ? 'true' : 'false'
    Object.assign(params, customerFilterParams(f))
    return params
  }, [])

  const fetchAllRepairsForExport = async () => {
    const base = buildParams(1, 100, true)
    delete base.page
    delete base.page_size
    return getAllPaginatedData('/repairs', base)
  }

  const handleExportRepairs = async (type) => {
    try {
      setExportLoading(true)
      const rows = await fetchAllRepairsForExport()
      if (!rows.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const filterLabels = resolveRepairFilterLabels({
        filters,
        operatingYear: activeOperatingYear,
      })
      if (type === 'excel') await exportRepairsListExcel(rows, { filterLabels })
      else if (type === 'pdf') await exportRepairsListPdf(rows, { filterLabels })
      else await printRepairsList(rows, { filterLabels, mode: 'print' })
    } catch (error) {
      console.error(error)
      message.error('Lỗi khi xuất dữ liệu')
    } finally {
      setExportLoading(false)
    }
  }

  const fetchRepairs = useCallback(
    async (showLoading = true, overridePage = null, overridePageSize = null, bypassCache = false) => {
      if (fetchingRef.current) {
        pendingFetchRef.current = {
          showLoading,
          overridePage,
          overridePageSize,
          bypassCache,
        }
        return
      }
      fetchingRef.current = true
      try {
        if (showLoading) setLoading(true)
        const page = overridePage ?? paginationRef.current.current
        const pageSize = overridePageSize ?? paginationRef.current.pageSize
        const response = await api.get('/repairs/', {
          params: buildParams(page, pageSize, bypassCache),
          timeout: 30000,
        })
        const { results, count } = parsePaginatedList(response)
        setRepairs(results)
        setTotalCount(count)
      } catch (error) {
        const status = error?.response?.status
        if (status !== 504 && status !== 502 && error?.code !== 'ECONNABORTED') {
          message.error('Lỗi khi tải danh sách sửa chữa')
        }
        setRepairs([])
        setTotalCount(0)
      } finally {
        fetchingRef.current = false
        if (showLoading) setLoading(false)
        const pending = pendingFetchRef.current
        if (pending) {
          pendingFetchRef.current = null
          fetchRepairsRef.current?.(
            pending.showLoading,
            pending.overridePage,
            pending.overridePageSize,
            pending.bypassCache,
          )
        }
      }
    },
    [buildParams],
  )
  fetchRepairsRef.current = fetchRepairs

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
    fetchRepairs(true, 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, activeOperatingYear])

  useEffect(() => {
    const parsed = parseRepairFiltersFromSearchParams(searchParams)
    setFilters((prev) => {
      const hasStatus = searchParams.has('status')
      const hasDates = searchParams.has('start_date') && searchParams.has('end_date')
      const hasSearch = searchParams.has('search')
      const hasAttention = searchParams.has('attention')
      let changed = false
      const next = { ...prev }
      if (hasAttention && next.attention !== parsed.attention) {
        next.attention = parsed.attention
        changed = true
      }
      if (hasStatus && next.status !== parsed.status) {
        next.status = parsed.status
        changed = true
      }
      if (
        hasDates &&
        !sameDateFilterState(next, parsed)
      ) {
        next.dateMode = parsed.dateMode
        next.filterDate = parsed.filterDate
        next.filterMonth = parsed.filterMonth
        next.filterRange = parsed.filterRange
        changed = true
      }
      if (hasSearch && next.title !== parsed.title) {
        next.title = parsed.title
        changed = true
      }
      return changed ? next : prev
    })
    const yearFromUrl = parseOperatingYearFromSearchParams(searchParams, null)
    if (yearFromUrl != null) setActiveOperatingYear(yearFromUrl)
  }, [searchParams])

  const handlePageChange = (nextPage, nextPageSize = pagination.pageSize) => {
    setPagination((p) => ({ ...p, current: nextPage, pageSize: nextPageSize }))
    fetchRepairs(true, nextPage, nextPageSize)
  }

  const openCreate = () => {
    setDrawerMode('create')
    setSelectedRepair(null)
    setDrawerOpen(true)
  }

  // Thanh gợi ý giao việc: người phụ trách điền sẵn khi mở phiếu từ gợi ý; đổi suggestKey = tải lại gợi ý
  const [presetLeaderId, setPresetLeaderId] = useState(null)
  const [suggestKey, setSuggestKey] = useState(0)

  const openRepair = async (record) => {
    setDrawerMode('edit')
    setSelectedRepair(record)
    setDrawerOpen(true)
    setDetailLoading(true)
    try {
      const resp = await api.get(`/repairs/${record.id}/`)
      setSelectedRepair(resp.data)
    } catch (err) {
      console.error(err)
      message.warning('Không tải được chi tiết đầy đủ — đang dùng dữ liệu danh sách')
    } finally {
      setDetailLoading(false)
    }
  }

  // Deep-link: /repairs?create=1 → mở drawer thêm sửa chữa (Quick Action FAB)
  useEffect(() => {
    if (searchParams.get('create') !== '1') return
    if (searchParams.has('id')) return
    if (!canCreate) {
      const next = new URLSearchParams(searchParams)
      next.delete('create')
      setSearchParams(next, { replace: true })
      return
    }
    if (deepLinkHandledRef.current === 'create') return
    deepLinkHandledRef.current = 'create'
    openCreate()
    const next = new URLSearchParams(searchParams)
    next.delete('create')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canCreate])

  // Deep-link: /repairs?id=123 → mở drawer + lọc đúng 1 phiếu
  useEffect(() => {
    const raw = searchParams.get('id')
    if (!raw) {
      if (searchParams.get('create') !== '1') deepLinkHandledRef.current = null
      return
    }
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) return
    if (deepLinkHandledRef.current === id) return
    deepLinkHandledRef.current = id
    const searchQ = searchParams.get('search') || ''
    setFilters((prev) => ({
      ...prev,
      focus_id: id,
      title: searchQ || prev.title,
      dateMode: 'day',
      filterDate: null,
      filterMonth: null,
      filterRange: null,
      status: null,
    }))
    // Drawer sửa chữa có sẵn khối «Giao người & thực hiện» — &assign=1 (Dashboard) không cần xử lý riêng
    openRepair({ id })
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    next.delete('assign')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleDelete = async (id) => {
    try {
      await api.delete(`/repairs/${id}/`)
      message.success('Xóa sửa chữa thành công')
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
      refreshKpi()
      reloadQueue()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Lỗi khi xóa sửa chữa')
    }
  }

  /** Hoàn thành qua hộp «Xác nhận hoàn thành» (components/workCompletion): giờ thực tế = ngày trả thực tế. */
  const handleComplete = (record, afterDone) => {
    const id = record?.id
    if (!id || record.status !== 'in_progress') return
    openComplete({
      kind: 'repair',
      id,
      title: getRepairTitle(record),
      submit: (completedAt) => api.patch(`/repairs/${id}/`, {
        status: 'completed',
        ...(completedAt ? { actual_return_date: completedAt } : {}),
      }),
      onDone: () => {
        fetchRepairs(true, pagination.current, pagination.pageSize, true)
        refreshKpi()
        reloadQueue()
        afterDone?.()
      },
    })
  }

  const saveIntake = async (id, payload, config) => {
    if (id) {
      const res = await api.patch(`/repairs/${id}/`, payload, config)
      return res.data
    }
    const res = await api.post('/repairs/', payload)
    return res.data
  }

  const saveExecution = async (id, formData, config) => {
    const res = await api.patch(`/repairs/${id}/`, formData, config)
    return res.data
  }

  const yearOptions = useMemo(() => {
    const currentYear = dayjs().year()
    const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
    const fallback = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
    return [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallback])]
      .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
      .sort((a, b) => b - a)
      .map((y) => ({ label: String(y), value: y }))
  }, [operatingYearsList, activeOperatingYear])

  const statusFilterOptions = useMemo(
    () =>
      Object.entries(REPAIR_STATUS_LABELS).map(([value, label]) => ({
        value,
        label,
      })),
    [],
  )

  /** Danh sách gợi ý = catalog + tên đã dùng trên phiếu (kể cả nhập mới) */
  const buildingSuggestOptions = useMemo(() => {
    const set = new Set(buildingNames)
    repairs.forEach((r) => {
      if (r.building_name) set.add(r.building_name)
    })
    if (selectedRepair?.building_name) set.add(selectedRepair.building_name)
    return [...set].sort((a, b) => a.localeCompare(b, 'vi'))
  }, [buildingNames, repairs, selectedRepair])

  const systemSuggestOptions = useMemo(() => {
    const set = new Set(systemNames)
    repairs.forEach((r) => {
      if (r.system_type_name) set.add(r.system_type_name)
    })
    if (selectedRepair?.system_type_name) set.add(selectedRepair.system_type_name)
    return [...set].sort((a, b) => a.localeCompare(b, 'vi'))
  }, [systemNames, repairs, selectedRepair])

  const keywordSuggestOptions = useMemo(() => {
    const names = new Set([...buildingSuggestOptions, ...systemSuggestOptions])
    repairs.forEach((r) => {
      const title = getRepairTitle(r)
      if (title && String(title).trim()) names.add(String(title).trim())
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [buildingSuggestOptions, systemSuggestOptions, repairs])

  /** Đổi điều kiện lọc thủ công → bỏ ghim phiếu (focus_id) */
  const patchFilters = (patch) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch }
      if (!('focus_id' in patch) && prev.focus_id != null) next.focus_id = null
      return next
    })
  }
  const customerFilters = useCustomerFilters({ value: filters, onChange: patchFilters })

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 48,
      align: 'center',
      className: 'col-stt',
      render: (_, __, index) =>
        (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Bắt đầu',
      dataIndex: 'receive_date',
      key: 'receive_date',
      width: 112,
      className: 'col-date',
      // Bắt đầu = receive_date (lưới, KPI); Ngày nhận = giờ tạo phiếu, chỉ hiện khi khác ngày
      render: (d, record) => {
        if (!d) return '-'
        const created = record.created_at ? dayjs(record.created_at) : null
        return (
          <>
            {dayjs(d).format('DD/MM/YY HH:mm')}
            {created && !created.isSame(dayjs(d), 'day') ? (
              <div className="wqp-muted" style={{ fontSize: 12 }}>Nhận {created.format('DD/MM')}</div>
            ) : null}
          </>
        )
      },
    },
    {
      title: 'Phiếu sửa chữa',
      key: 'title',
      width: '28%',
      ellipsis: true,
      className: 'col-title',
      render: (_, record) => (
        <div className="repairs-title-cell">
          {codeLine(record) ? <span className="repairs-title-code">{codeLine(record)}</span> : null}
          <span className="repairs-title-main" title={getRepairTitle(record)}>
            {codeLine(record) ? getRepairPlainTitle(record) : getRepairTitle(record)}
          </span>
          <span className="repairs-title-sub">
            {[
              record.building_name || record.equipment?.building_name,
              record.system_type_name,
              // Khách hàng chỉ khi khác tên công trình (khách lẻ ghi tên người → trùng, không lặp)
              customerDiffers(record.customer, record.building_name) ? `KH: ${record.customer.name}` : null,
            ].filter(Boolean).join(' · ') || '—'}
          </span>
        </div>
      ),
    },
    {
      title: 'Thiết bị',
      key: 'equipment',
      width: '16%',
      ellipsis: true,
      className: 'col-equipment',
      render: (_, record) => {
        const name = record.equipment_name || record.equipment?.name || '-'
        const sub = [record.model, record.serial_number].filter(Boolean).join(' · ')
        return (
          <div className="repairs-title-cell">
            <span className="repairs-title-main" title={name}>{name}</span>
            {sub ? <span className="repairs-title-sub">{sub}</span> : null}
          </div>
        )
      },
    },
    {
      title: 'Nơi SC',
      dataIndex: 'repair_location',
      key: 'repair_location',
      width: 96,
      align: 'center',
      className: 'col-location',
      render: (loc) => {
        if (!loc) return <span className="repairs-muted">—</span>
        const short = loc === 'at_company' ? 'Công ty' : loc === 'at_site' ? 'Công trình' : '—'
        return (
          <Tag className="repairs-loc-tag" color={loc === 'at_site' ? 'orange' : 'blue'}>
            {short}
          </Tag>
        )
      },
    },
    {
      title: 'Phụ trách · nhân viên',
      key: 'handlers',
      width: '18%',
      className: 'col-handlers',
      render: (_, record) => <RepairPeopleCell record={record} />,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 118,
      align: 'center',
      className: 'col-status',
      render: (status) => (
        <Tag color={colorRepairStatus(status)}>{labelRepairStatus(status)}</Tag>
      ),
    },
    {
      title: 'Hẹn xong',
      key: 'due',
      width: 108,
      className: 'col-due',
      render: (_, record) => {
        const info = describeRepairDue(record)
        return info
          ? <span className={`repairs-due is-${info.tone}`} title={info.title}>{info.text}</span>
          : <span className="repairs-muted">—</span>
      },
    },
    {
      title: 'Thu phí',
      key: 'cost',
      width: 96,
      align: 'right',
      className: 'col-cost',
      render: (_, record) => {
        if (!isChargeableRepair(record)) return <span className="repairs-muted">—</span>
        const actual = Number(record.actual_cost) || 0
        const estimated = Number(record.estimated_cost) || 0
        if (actual > 0) return <span title="Chi phí thực tế">{formatVndCompact(actual)}</span>
        if (estimated > 0) return <span className="repairs-muted" title="Chi phí dự kiến">~{formatVndCompact(estimated)}</span>
        return <span className="repairs-due is-warning">Chưa nhập</span>
      },
    },
    {
      title: '',
      key: 'actions',
      width: 72,
      align: 'center',
      className: 'col-actions',
      render: (_, record) => (
        <RowActions
          actions={[
            {
              key: 'complete',
              label: 'Xác nhận hoàn thành',
              icon: <CheckOutlined />,
              tone: 'success',
              hidden: !(canEdit && record.status === 'in_progress'),
              onClick: () => handleComplete(record),
            },
            {
              key: 'delete',
              label: 'Xóa',
              icon: <DeleteOutlined />,
              danger: true,
              hidden: !canDelete,
              confirm: 'Xóa phiếu sửa chữa này?',
              onClick: () => handleDelete(record.id),
            },
          ]}
        />
      ),
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  const kpiPeriodLabel = kpiMonth ? `T${kpiMonth}/${activeOperatingYear}` : `năm ${activeOperatingYear || ''}`.trim()

  /** Bấm thẻ KPI: attention:* = tồn đọng mọi thời điểm, status:completed = Hoàn thành / Đã trả trong kỳ */
  const handleSelectKpi = (key) => {
    const current = filters.status === 'done' ? 'status:completed' : repairKpiKey(filters)
    if (key !== current) setRepairView('list')
    setFilters((prev) => {
      const next = { ...prev, attention: null, status: null, focus_id: null }
      if (key === current) return next
      const [kind, value] = key.split(':')
      if (kind === 'attention') next.attention = value
      if (kind === 'status') next.status = value === 'completed' ? 'done' : value
      return next
    })
  }

  /** Chuyển bước nhanh từ hàng đợi: Bắt đầu sửa / Đã trả khách */
  const patchRepairStatus = async (record, status, okText) => {
    try {
      await api.patch(`/repairs/${record.id}/`, { status })
      message.success(okText)
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
      refreshKpi()
      reloadQueue()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Không cập nhật được trạng thái')
    }
  }

  const toggleQueueGroup = (key) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const reloadAll = () => {
    fetchRepairs(true, pagination.current, pagination.pageSize, true)
    refreshKpi()
    reloadQueue()
  }

  const queueHandlers = {
    canEdit,
    onStart: (rec) => patchRepairStatus(rec, 'in_progress', 'Đã chuyển sang Đang sửa'),
    onComplete: handleComplete,
    onReturned: (rec) => patchRepairStatus(rec, 'returned', 'Đã ghi nhận trả thiết bị'),
    onAssign: openRepair,
  }
  const queueItems = queueRecords.map((r) => toRepairStepItem(toRepairQueueItem(r, queueHandlers)))

  const mobileDetailItem = (() => {
    if (!isMobile || !mobileDetail) return null
    const latest = queueRecords.find((r) => r.id === mobileDetail.id)
      || repairs.find((r) => r.id === mobileDetail.id)
      || mobileDetail
    const item = toRepairStepItem(toRepairQueueItem(latest, queueHandlers))
    // Nút chính đóng khung chi tiết rồi mới chạy (mở form / hộp xác nhận nằm trên cùng)
    return {
      ...item,
      actions: (item.actions || []).map((a) => ({ ...a, onClick: () => { setMobileDetail(null); a.onClick() } })),
    }
  })()

  // ≥ 1200px ở Hàng đợi: bấm phiếu mở khung chi tiết bên cạnh; còn lại mở thẳng phiếu (RepairDrawer) như cũ
  const inlineDetail = Boolean(screens.xl) && repairView === 'queue'
  const selectedQueueItem = inlineDetail && selectedQueueId != null
    ? queueItems.find((i) => i.key === selectedQueueId) || null
    : null
  const openFromQueue = (record) => {
    if (inlineDetail) setSelectedQueueId(record.id)
    else if (isMobile) setMobileDetail(record)
    else openRepair(record)
  }

  const attention = kpi?.attention || {}
  const headline = kpi
    ? (attention.open || attention.not_returned
      ? `${attention.overdue ?? 0} phiếu quá hạn · ${attention.unassigned ?? 0} phiếu chưa có người nhận · ${attention.not_returned ?? 0} phiếu chờ trả khách`
      : 'Không có phiếu sửa chữa đang mở')
    : null

  const kpiTiles = [
    {
      key: 'attention:overdue',
      label: 'Quá hạn',
      value: attention.overdue,
      tone: attention.overdue ? 'danger' : 'neutral',
      hint: 'Mở quá ngày dự kiến kết thúc',
    },
    {
      key: 'attention:unassigned',
      label: 'Chưa giao người',
      value: attention.unassigned,
      tone: attention.unassigned ? 'warning' : 'neutral',
      hint: 'Cần phân công ngay',
    },
    {
      key: 'attention:not_returned',
      label: 'Chờ trả khách',
      value: attention.not_returned,
      tone: attention.not_returned ? 'info' : 'neutral',
      hint: 'Đã sửa xong tại công ty',
    },
    {
      key: 'attention:in_progress',
      label: 'Đang sửa',
      value: attention.in_progress,
      tone: 'neutral',
      hint: 'Kỹ thuật viên đang xử lý',
    },
  ]

  const doneInPeriod = (kpi?.by_status?.completed || 0) + (kpi?.by_status?.returned || 0)
  const receivedInPeriod = kpi?.total ?? 0
  const donePct = receivedInPeriod
    ? ` (${(Math.round((doneInPeriod / receivedInPeriod) * 1000) / 10).toLocaleString('vi-VN')}%)`
    : ''
  const periodTitle = kpiPeriodLabel.charAt(0).toUpperCase() + kpiPeriodLabel.slice(1)
  const summaryItems = [
    { key: 'period:received', static: true, label: <>{periodTitle}: <b>{receivedInPeriod}</b> phiếu nhận</> },
    { key: 'status:completed', tone: 'success', label: <><b>{doneInPeriod}</b> hoàn thành{donePct}</> },
    { key: 'attention:received', label: <><b>{attention.received ?? 0}</b> chờ thực hiện</> },
    attention.no_due > 0 && { key: 'attention:no_due', label: <><b>{attention.no_due}</b> chưa hẹn ngày xong</> },
    attention.no_cost > 0 && {
      key: 'attention:no_cost',
      chip: true,
      tone: 'warning',
      label: `${attention.no_cost} phiếu thu phí chưa tính doanh thu →`,
    },
  ].filter(Boolean)

  const kpiActiveKey = filters.status === 'done' ? 'status:completed' : repairKpiKey(filters)

  const queueView = (
    <div className="repairs-queue-layout">
      <StepQueue
        items={queueItems}
        loading={queueLoading}
        labels={REPAIR_QUEUE_LABELS}
        hints={REPAIR_QUEUE_HINTS}
        keyword={queueKeyword}
        collapsed={collapsedGroups}
        onToggleGroup={toggleQueueGroup}
        selectedKey={selectedQueueItem?.key ?? null}
        columns={['Phiếu', 'Tiến độ', 'Kỹ thuật viên', 'Hạn']}
        unassignedLabel="Chưa giao"
        emptyText="Không có phiếu sửa chữa đang mở"
        onOpen={openFromQueue}
      />
      {selectedQueueItem && (
        <RepairDetailPanel
          item={selectedQueueItem}
          onClose={() => setSelectedQueueId(null)}
          onOpenFull={openRepair}
        />
      )}
    </div>
  )

  const clearRepairFilters = () => {
    setFilters({ ...EMPTY_REPAIR_FILTERS })
  }

  // Thanh lọc mới (Danh sách; Hàng đợi có ô tìm riêng, không theo bộ lọc)
  const attentionReason = filters.attention
    ? `Đang xem thẻ «${REPAIR_ATTENTION_LABELS[filters.attention] || filters.attention}» — tính mọi thời điểm. Bỏ thẻ để lọc theo thời gian / trạng thái.`
    : null
  const filterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.title,
        options: keywordSuggestOptions,
        placeholder: 'Tiêu đề / công trình / hệ thống / thiết bị',
        onChange: (v) => patchFilters({ title: v || null }),
      }}
      period={{
        value: periodFromDateFilters(filters),
        onChange: (p) => patchFilters(dateFiltersFromPeriod(p)),
        emptyLabel: `Cả năm ${activeOperatingYear || ''}`.trim(),
        // Năm vận hành chọn trong nút Thời gian (bỏ ô Năm rời trên thanh công cụ)
        years: { value: activeOperatingYear, options: yearOptions, onChange: setActiveOperatingYear },
        disabled: Boolean(filters.attention),
        disabledReason: attentionReason,
      }}
      fields={[
        {
          key: 'status',
          label: 'Trạng thái',
          value: filters.status,
          options: [...statusFilterOptions, { value: 'done', label: 'Đã xong (HT + đã trả)' }],
          onChange: (v) => patchFilters({ status: v }),
          disabled: Boolean(filters.attention),
          disabledReason: attentionReason,
        },
        {
          key: 'repair_location',
          label: 'Nơi SC',
          value: filters.repair_location,
          options: REPAIR_LOCATION_OPTIONS,
          onChange: (v) => patchFilters({ repair_location: v }),
        },
        ...customerFilters.fields,
        {
          key: 'building_name',
          label: 'Công trình',
          width: 170,
          value: filters.building_name,
          options: buildingSuggestOptions.map((name) => ({ value: name, label: name })),
          onChange: (v) => patchFilters({ building_name: v }),
        },
        {
          key: 'leader',
          label: 'Phụ trách',
          more: true,
          value: filters.leader,
          options: peopleOptions(leaderUsers),
          onChange: (v) => patchFilters({ leader: v }),
        },
        {
          key: 'system_type_name',
          label: 'Hệ thống',
          more: true,
          value: filters.system_type_name,
          options: systemSuggestOptions.map((name) => ({ value: name, label: name })),
          onChange: (v) => patchFilters({ system_type_name: v }),
        },
        {
          key: 'is_chargeable',
          label: 'Thu phí',
          more: true,
          value: filters.is_chargeable,
          options: [
            { value: 'yes', label: 'Có thu phí' },
            { value: 'no', label: 'Không thu phí' },
          ],
          onChange: (v) => patchFilters({ is_chargeable: v }),
        },
      ]}
      tags={[
        filters.attention && {
          key: 'attention',
          label: `Thẻ: ${REPAIR_ATTENTION_LABELS[filters.attention] || filters.attention} (mọi thời điểm)`,
          onClear: () => patchFilters({ attention: null }),
        },
        filters.focus_id != null && filters.focus_id !== '' && {
          key: 'focus',
          label: 'Chỉ phiếu mở từ liên kết',
          onClear: () => patchFilters({ focus_id: null }),
        },
      ]}
      onReset={clearRepairFilters}
      summary={!loading ? `${totalCount.toLocaleString('vi-VN')} phiếu` : null}
    />
  )

  const paginationBar = (
    <ListPaginationBar
      totalCount={totalCount}
      current={pagination.current}
      pageSize={pagination.pageSize}
      totalPages={totalPages}
      noun="bản ghi"
      emptyLabel="Không có sửa chữa nào"
      onPageSizeChange={(size) => handlePageChange(1, size)}
      onPrev={() => handlePageChange(pagination.current - 1)}
      onNext={() => handlePageChange(pagination.current + 1)}
    />
  )


  const mobileToolbar = (
    <div className="mnt-m-toolbar">
      <div className="mnt-m-toolbar-row">
        {canCreate && (
          <Tooltip title="Thêm">
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={openCreate}
              className="mnt-m-btn-icon mnt-m-btn-add"
              aria-label="Thêm"
            />
          </Tooltip>
        )}
        <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
          <Tooltip title="Làm mới">
            <Button
              icon={<ReloadOutlined />}
              onClick={() => fetchRepairs(true, pagination.current, pagination.pageSize, true)}
              className="mnt-m-btn-icon mnt-m-btn-reload"
              aria-label="Làm mới"
            />
          </Tooltip>
          <ExportMenuButton
            iconOnly
            onPrint={() => handleExportRepairs('print')}
            onExcel={() => handleExportRepairs('excel')}
            onPdf={() => handleExportRepairs('pdf')}
            loading={exportLoading}
          />
        </div>
      </div>
    </div>
  )

  const desktopActions = (
    <>
      <ReloadButton onClick={reloadAll} />
      <ExportMenu
        loading={exportLoading}
        items={[
          { key: 'excel', label: 'Xuất Excel', onClick: () => handleExportRepairs('excel') },
          { key: 'pdf', label: 'Xuất PDF', onClick: () => handleExportRepairs('pdf') },
          { key: 'print', label: 'In', onClick: () => handleExportRepairs('print') },
        ]}
      />
      {canCreate && (
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          Thêm sửa chữa
        </Button>
      )}
    </>
  )

  const listView = isMobile ? (
    <section className="repairs-view-card">
      <Spin spinning={loading}>
        <RepairsMobileList
          items={repairs}
          canEdit={canEdit}
          canDelete={canDelete}
          getTitle={getRepairTitle}
          onOpen={(record) => setMobileDetail(record)}
          onComplete={handleComplete}
          onDelete={(record) => handleDelete(record?.id ?? record)}
        />
      </Spin>
      {paginationBar}
    </section>
  ) : (
    <section className="repairs-view-card">
      <Table
        className="repairs-page-table"
        columns={columns}
        dataSource={repairs}
        loading={loading}
        sticky={{ offsetHeader: 64 }}
        rowKey="id"
        tableLayout="fixed"
        pagination={false}
        rowClassName={(record) => [
          isChargeableRepair(record) ? 'task-row-chargeable' : '',
          describeRepairDue(record)?.tone === 'danger' ? 'repairs-row-overdue' : '',
        ].filter(Boolean).join(' ')}
        onRow={(record) => ({
          onClick: () => openRepair(record),
          title: isChargeableRepair(record) ? 'Có thu phí' : undefined,
        })}
        locale={{ emptyText: <Empty description="Không có dữ liệu sửa chữa" /> }}
      />
      {paginationBar}
    </section>
  )

  return (
    <div className="repairs-page fade-in">
      {completeModal}
      <PageHeader headline={headline} actions={isMobile ? null : desktopActions}>
        {isMobile && mobileToolbar}
      </PageHeader>


      <KpiFilterCards
        items={kpiTiles}
        loading={kpiLoading && !kpi}
        activeKey={kpiActiveKey}
        onSelect={handleSelectKpi}
      />

      <SummaryList items={summaryItems} activeKey={kpiActiveKey} onSelect={handleSelectKpi} />

      {/* Gợi ý giao việc: phiếu chưa có người + người nên giao (services/lead_suggest) */}
      <LeadSuggestionBar
        kind="repair"
        enabled={canEdit}
        refreshKey={suggestKey}
        onOpen={(id) => { setPresetLeaderId(null); openRepair({ id }) }}
        onAssign={(id, leaderId) => {
          setPresetLeaderId(leaderId)
          openRepair({ id })
        }}
      />

      <ViewSwitch
        value={repairView}
        onChange={setRepairView}
        options={[{ label: 'Hàng đợi', value: 'queue' }, { label: 'Danh sách', value: 'list' }]}
        extra={repairView === 'queue' ? (
          <Input.Search
            allowClear
            placeholder="Tìm phiếu, công trình, thiết bị…"
            value={queueKeyword}
            onChange={(e) => setQueueKeyword(e.target.value)}
            aria-label="Tìm phiếu trong hàng đợi"
          />
        ) : null}
      />

      {repairView !== 'queue' && filterBar}

      {repairView === 'queue' ? queueView : listView}

      {mobileDetailItem && (
        <RepairDetailPanel
          inline={false}
          open
          item={mobileDetailItem}
          onClose={() => setMobileDetail(null)}
          onOpenFull={(record) => { setMobileDetail(null); openRepair(record) }}
        />
      )}
      <RepairDrawer
        open={drawerOpen}
        repair={selectedRepair}
        loadingDetail={detailLoading}
        buildingOptions={buildingSuggestOptions}
        systemOptions={systemSuggestOptions}
        users={users}
        leaderUsers={leaderUsers}
        canEdit={canEdit || (drawerMode === 'create' && canCreate)}
        onClose={() => {
          setDrawerOpen(false)
          setSelectedRepair(null)
          setPresetLeaderId(null)
          setSuggestKey((k) => k + 1)
        }}
        presetLeaderId={presetLeaderId}
        onSaved={(updated) => {
          fetchRepairs(true, pagination.current, pagination.pageSize, true)
          refreshKpi()
      reloadQueue()
          // Sau tạo phiếu: chuyển drawer sang edit để đi tiếp quy trình (Đã tiếp nhận → …)
          if (updated?.id) {
            setDrawerMode('edit')
            setSelectedRepair(updated)
          }
        }}
        saveIntake={saveIntake}
        saveExecution={saveExecution}
        onRequestComplete={handleComplete}
      />
    </div>
  )
}

export default RepairsPage
