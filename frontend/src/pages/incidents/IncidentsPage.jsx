import useCustomerFilters, { customerFilterParams } from '../../components/customers/useCustomerFilters'
import SiteCustomerCell from '../../components/customers/SiteCustomerCell'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Table,
  Tag,
  Button,
  Grid,
  Input,
  Form,
  Tooltip,
  Empty,
  message,
  Spin,
} from 'antd'
import {
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  CheckOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData } from '../../utils/api'
import { reportsCacheManager } from '../../utils/reportsCacheManager'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../../utils/incidentRepairQuery'
import { ExportMenu, ReloadButton, RowActions } from '../../components/ui'
import ListPaginationBar from '../../components/incidentsRepairs/ListPaginationBar'
import FilterBar, { peopleOptions } from '../../components/filters/FilterBar'
import { buildPlaceTreeData, placePatch, placeValue } from '../../components/filters/filterBarModel'
import {
  dateFiltersFromPeriod,
  periodFromDateFilters,
  resolveDateFilterBounds,
  resolveDateFilterMonthNumber,
} from '../../components/incidentsRepairs/dateFilterUtils'
import {
  colorIncidentPriority,
  colorIncidentStatus,
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../constants/incidentRepairLabels'
import {
  getBuildingsByCategory,
  getBuildingsByZone,
} from '../Maintenance/utils'
import { useBuildingsTree, useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../Maintenance/hooks'
import ExportMenuButton from '../Maintenance/components/ExportMenuButton'
import useIsMobile from '../../hooks/useIsMobile'
import { useModulePermission } from '../../hooks/useModulePermission'
import { incidentKpiKey } from './components/IncidentKpiCards'
import IncidentFormDrawer from './components/IncidentFormDrawer'
import IncidentDetailDrawer from './components/IncidentDetailDrawer'
import IncidentTransferModal from './components/IncidentTransferModal'
import IncidentsMobileList from './components/mobile/IncidentsMobileList'
import RepeatGroupsPanel from './components/RepeatGroupsPanel'
import IncidentSiteBoard from './components/IncidentSiteBoard'
import useCompleteWork from '../../components/workCompletion/useCompleteWork'
import { useIncidentLookups } from './hooks/useIncidentLookups'
import { useIncidentKpi } from './hooks/useIncidentKpi'
import { describeIncidentDeadline } from './incidentBoardModel'
import {
  INCIDENT_QUEUE_HINTS,
  INCIDENT_QUEUE_LABELS,
  fetchIncidentQueue,
  toIncidentQueueItem,
  toIncidentStepItem,
} from './incidentQueueModel'
import { useWorkQueue } from '../../components/workQueue/useWorkQueue'
import PageHeader from '../../components/workQueue/PageHeader'
import KpiFilterCards from '../../components/workQueue/KpiFilterCards'
import SummaryList from '../../components/workQueue/SummaryList'
import LeadSuggestionBar from '../../components/workQueue/LeadSuggestionBar'
import ViewSwitch from '../../components/workQueue/ViewSwitch'
import StepQueue from '../../components/workQueue/StepQueue'
import {
  exportIncidentsListExcel,
  exportIncidentsListPdf,
  printIncidentsList,
  resolveIncidentFilterLabels,
} from './exportHelpers'
import { generateIncidentCode } from './incidentCode'
import {
  EMPTY_FILTERS,
  INCIDENT_ATTENTION_LABELS,
  PRIORITY_OPTIONS,
  STATUS_OPTIONS,
  buildYearOptions,
  collectZonesFromTree,
  formatDateTime,
  getApiErrorMessage,
  mergeIncidentFiltersFromSearchParams,
  parseIncidentFiltersFromSearchParams,
  parseOperatingYearFromSearchParams,
} from './utils'
import PeopleCell from '../../components/people/PeopleCell'
import './incidents.css'
import '../Maintenance/maintenance.css'

const mergeIncidentRows = (first = [], extra = []) => {
  const byId = new Map()
  ;[...first, ...extra].forEach((item) => {
    if (item?.id != null) byId.set(item.id, item)
  })
  return Array.from(byId.values())
}

const mapWithLimit = async (items, limit, worker) => {
  const out = new Array(items.length)
  let cursor = 0
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      out[index] = await worker(items[index], index)
    }
  }
  const workers = Math.min(limit, items.length)
  await Promise.all(Array.from({ length: workers }, () => run()))
  return out
}

const getStoredOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

const IncidentsPage = () => {
  const isMobile = useIsMobile()
  const { canCreate, canEdit, canDelete } = useModulePermission('incidents')
  const { openComplete, completeModal } = useCompleteWork()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [incidents, setIncidents] = useState([])
  const [loading, setLoading] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [selectedIncident, setSelectedIncident] = useState(null)
  const [form] = Form.useForm()
  const [transferForm] = Form.useForm()
  const selectedBuildingInForm = Form.useWatch('building_id', form)
  const selectedSystemTypeInForm = Form.useWatch('system_type_id', form)

  const { buildingsTree } = useBuildingsTree()

  // Hydrate from URL on first render so the first fetch already applies month/status from Tổng quan
  const [filters, setFilters] = useState(() => parseIncidentFiltersFromSearchParams(searchParams))
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  // Mặc định Hàng đợi; link có bộ lọc (Tổng quan, ?attention=, ?view=list) mở Danh sách
  const [incidentView, setIncidentView] = useState(() => (
    ['view', 'attention', 'status', 'start_date', 'building_ids'].some((k) => searchParams.has(k)) ? 'table' : 'queue'
  ))
  const { records: queueRecords, loading: queueLoading, reload: reloadQueue } = useWorkQueue(
    fetchIncidentQueue,
    incidentView === 'queue',
  )
  const [boardItems, setBoardItems] = useState([])
  const [boardRounds, setBoardRounds] = useState([])
  const [boardLoading, setBoardLoading] = useState(false)
  const [boardTick, setBoardTick] = useState(0)
  const incidentsFetchingRef = useRef(false)
  const pendingFetchRef = useRef(null)
  const bypassCacheOnceRef = useRef(false)
  const [exportLoading, setExportLoading] = useState(false)
  // State giao diện của layout hàng đợi (không ảnh hưởng dữ liệu)
  const screens = Grid.useBreakpoint()
  const [queueKeyword, setQueueKeyword] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set(['done']))

  const [activeOperatingYear, setActiveOperatingYear] = useState(() =>
    parseOperatingYearFromSearchParams(searchParams, getStoredOperatingYear()),
  )
  const { years: operatingYearsList } = useOperatingYears()

  const {
    buildings,
    constructionWorks,
    projects,
    users,
    leaderUsers,
    systemTypes,
    equipment,
    setEquipment,
    fetchEquipment,
    clearFormLookups,
  } = useIncidentLookups()

  const kpiMonth = useMemo(
    () => resolveDateFilterMonthNumber(filters),
    [filters.dateMode, filters.filterDate, filters.filterMonth, filters.filterRange],
  )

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

  const fetchIncidentBoardPage = async (params, page) => {
    const response = await api.get('/incidents/', {
      params: { ...params, page, page_size: 50 },
      timeout: 30000,
      skipConcurrencyQueue: true,
    })
    return parsePaginatedList(response)
  }

  /** Trang đầu hiện ngay; các trang sau chạy song song, tối đa 4 request một lúc. */
  const fetchIncidentBoardPages = async (params, { isCancelled, onFirstPage } = {}) => {
    const { page, page_size, ...rest } = params || {}
    const first = await fetchIncidentBoardPage(rest, 1)
    if (isCancelled?.()) return first.results
    onFirstPage?.(first.results)
    const pageSize = 50
    if (!first.count || first.results.length >= first.count) return first.results
    const pageCount = Math.min(80, Math.ceil(first.count / pageSize))
    const pages = []
    for (let nextPage = 2; nextPage <= pageCount; nextPage += 1) pages.push(nextPage)
    const restPages = await mapWithLimit(pages, 4, async (nextPage) => {
      if (isCancelled?.()) return []
      try {
        const data = await fetchIncidentBoardPage(rest, nextPage)
        return data.results
      } catch (error) {
        console.error(error)
        return []
      }
    })
    return mergeIncidentRows(first.results, restPages.flat())
  }

  const fetchIncidentsForBuildings = async (params, buildingIds, isCancelled) => {
    const ids = [...new Set(
      (buildingIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id)),
    )]
    if (!ids.length) return []
    const chunks = []
    for (let index = 0; index < ids.length; index += 40) {
      chunks.push(ids.slice(index, index + 40))
    }
    const pages = await mapWithLimit(chunks, 2, (chunk) => (
      fetchIncidentBoardPages(
        { ...params, building_ids: chunk.join(',') },
        { isCancelled },
      )
    ))
    return mergeIncidentRows([], pages.flat())
  }

  const buildIncidentParams = (page, pageSize, bypassCache = false) => {
    const f = filtersRef.current
    const params = {
      page,
      page_size: pageSize,
      cache_ttl: bypassCache ? 0 : 60,
    }
    // Thẻ tồn đọng tính mọi thời điểm (khớp số trên thẻ) → bỏ năm / ngày / trạng thái
    if (f.attention) params.attention = f.attention
    else {
      if (yearRef.current) params.operating_year = yearRef.current
      if (f.status && f.status !== 'all') params.status = f.status
      const dateBounds = resolveDateFilterBounds(f)
      if (dateBounds) {
        params.start_date = dateBounds.start
        params.end_date = dateBounds.end
      }
    }
    if (f.priority && f.priority !== 'all') params.priority = f.priority
    if (f.system_type) params.system_type = f.system_type
    if (f.leader) params.leader = f.leader
    Object.assign(params, customerFilterParams(f))
    const buildingIds = resolveBuildingIdsForFilters()
    if (buildingIds.length > 0) params.building_ids = buildingIds.join(',')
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
      const response = await api.get('/incidents/', {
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
    reloadQueue()
    bypassCacheOnceRef.current = true
    setBoardTick((n) => n + 1)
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
    if (incidentView !== 'board') return undefined
    let cancelled = false
    const loadBoard = async () => {
      setBoardLoading(true)
      try {
        const params = buildIncidentParams(1, 50, true)
        const visible = await fetchIncidentBoardPages(params, {
          isCancelled: () => cancelled,
          onFirstPage: (rows) => {
            if (cancelled) return
            setBoardItems(rows)
            setBoardRounds(rows)
            setBoardLoading(false)
          },
        })
        if (cancelled) return
        setBoardItems(visible)
        setBoardRounds(visible)
        setBoardLoading(false)
        const narrowed = Boolean(
          params.status || params.start_date || params.end_date || params.search || params.priority || params.leader
        )
        const buildingIds = [...new Set(
          visible.map((item) => item?.building).filter((id) => id != null),
        )]
        if (narrowed && buildingIds.length) {
          const roundParams = { ...params }
          delete roundParams.status
          delete roundParams.start_date
          delete roundParams.end_date
          delete roundParams.search
          delete roundParams.priority
          delete roundParams.leader
          delete roundParams.page
          delete roundParams.page_size
          delete roundParams.building_ids
          try {
            const rounds = await fetchIncidentsForBuildings(roundParams, buildingIds, () => cancelled)
            if (cancelled) return
            if (rounds.length) setBoardRounds(rounds)
          } catch (roundError) {
            if (!cancelled) console.error(roundError)
          }
        }
      } catch (error) {
        if (cancelled) return
        console.error(error)
        message.error('Lỗi khi tải danh sách sự cố')
        setBoardItems([])
        setBoardRounds([])
      } finally {
        if (!cancelled) setBoardLoading(false)
      }
    }
    loadBoard()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, activeOperatingYear, incidentView, boardTick])

  useEffect(() => {
    setFilters((prev) => mergeIncidentFiltersFromSearchParams(prev, searchParams))
    const yearFromUrl = parseOperatingYearFromSearchParams(searchParams, null)
    if (yearFromUrl != null) setActiveOperatingYear(yearFromUrl)
  }, [searchParams])

  // Deep-link: /incidents?create=1 → mở form ghi nhận sự cố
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
    handleCreate()
    const next = new URLSearchParams(searchParams)
    next.delete('create')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canCreate])

  // Deep-link: /incidents?id=123 → lọc đúng 1 phiếu + mở drawer chi tiết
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

    const searchQ = (searchParams.get('search') || '').trim()
    // &assign=1 (Dashboard «Phân công»): mở thẳng form Phân công thay vì chi tiết
    const wantAssign = searchParams.get('assign') === '1'
    let cancelled = false

    ;(async () => {
      try {
        // Pin list: bỏ lọc ngày/năm/status để không loại nhầm phiếu
        setActiveOperatingYear(null)
        setFilters({
          ...EMPTY_FILTERS,
          search: searchQ,
        })
        setPagination((p) => ({ ...p, current: 1 }))

        const response = await api.get(`/incidents/${id}/`)
        if (cancelled) return
        const data = response?.data
        const hint = searchQ || data?.title || ''
        if (hint && hint !== searchQ) {
          setFilters({
            ...EMPTY_FILTERS,
            search: hint,
          })
        }
        if (wantAssign && data && canEdit) {
          openTransfer(data)
          return
        }
        setSelectedIncident(data || { id })
        setDetailOpen(true)
        setDetailLoading(false)
      } catch (err) {
        if (cancelled) return
        console.warn('[Incidents] deep-link failed:', err)
        message.error('Không tải được chi tiết sự cố')
        // Vẫn mở drawer với id — handleViewDetail sẽ báo lỗi chi tiết nếu cần
        handleViewDetail({ id })
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams)
          next.delete('id')
          next.delete('assign')
          // search đã gắn vào filters — bỏ khỏi URL
          next.delete('search')
          setSearchParams(next, { replace: true })
        }
      }
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const [titleOptionsFromList, setTitleOptionsFromList] = useState([])
  const [buildingOptionsFromList, setBuildingOptionsFromList] = useState([])
  const [peopleOptionsFromList, setPeopleOptionsFromList] = useState([])

  useEffect(() => {
    if (!incidents?.length) return
    setTitleOptionsFromList((prev) => {
      const names = new Set(prev)
      incidents.forEach((row) => {
        if (row.title && String(row.title).trim()) names.add(String(row.title).trim())
      })
      return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
    })
    setBuildingOptionsFromList((prev) => {
      const names = new Set(prev)
      incidents.forEach((row) => {
        if (row.building_name && String(row.building_name).trim()) {
          names.add(String(row.building_name).trim())
        }
      })
      return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
    })
    setPeopleOptionsFromList((prev) => {
      const names = new Set(prev)
      incidents.forEach((row) => {
        const leader = row.leader_name || row.current_handler_name
        if (leader && String(leader).trim()) names.add(String(leader).trim())
        const assignees = Array.isArray(row.assignee_names) ? row.assignee_names : []
        assignees.forEach((name) => {
          if (name && String(name).trim()) names.add(String(name).trim())
        })
      })
      return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
    })
  }, [incidents])

  const keywordSuggestOptions = useMemo(() => {
    const names = new Set([
      ...titleOptionsFromList,
      ...buildingOptionsFromList,
      ...peopleOptionsFromList,
    ])
    ;(buildings || []).forEach((b) => {
      const name = b?.name && String(b.name).trim()
      if (name) names.add(name)
    })
    ;(users || []).forEach((u) => {
      const name = (u.full_name || u.username || '').trim()
      if (name) names.add(name)
    })
    ;(leaderUsers || []).forEach((u) => {
      const name = (u.full_name || u.username || '').trim()
      if (name) names.add(name)
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [
    titleOptionsFromList,
    buildingOptionsFromList,
    peopleOptionsFromList,
    buildings,
    users,
    leaderUsers,
  ])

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
    clearFormLookups()
    form.resetFields()
  }

  // Thanh gợi ý giao việc: người phụ trách điền sẵn khi mở form từ gợi ý; đổi suggestKey = tải lại gợi ý
  const [presetLeaderId, setPresetLeaderId] = useState(null)
  const [suggestKey, setSuggestKey] = useState(0)

  const closeForm = () => {
    setFormOpen(false)
    setPresetLeaderId(null)
    setCreatePrefill(null)
    setSuggestKey((k) => k + 1)
    resetFormState()
  }

  const handleCreate = () => {
    resetFormState()
    setCreatePrefill(null)
    setFormOpen(true)
  }

  // Lộ trình E11: «Tạo việc xử lý gốc» — form Sự cố điền sẵn công trình + hệ thống + mô tả liệt kê mã lặp lại
  const [createPrefill, setCreatePrefill] = useState(null)
  const handleCreateRoot = (group, prefix = 'Xử lý gốc:', windowDays = 90) => {
    resetFormState()
    const codes = (group.incidents || []).map((i) => i.title).filter(Boolean)
    setCreatePrefill({
      building_id: group.building_id,
      building_name: group.building_name,
      system_type_id: group.system_type_id,
      priority: 'high',
      error_description: `${prefix} ${group.system_type_name || 'hệ thống'} lặp ${group.count} lần / ${windowDays} ngày\n`
        + `Các sự cố: ${codes.join(', ')}`,
    })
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

  const handleTransfer = async (payload, config) => {
    const incidentId = selectedIncident?.id
    if (!incidentId) {
      message.error('Không tìm thấy sự cố để phân công')
      return
    }
    const toUser = users.find((u) => u.id === payload.leader_id)
    const fallbackName = toUser?.full_name || toUser?.username || `User #${payload.leader_id}`
    try {
      const res = await api.post(`/incidents/${incidentId}/assign-work/`, payload, config)
      const toUserName = res?.data?.leader_name || fallbackName
      const updated = res?.data?.incident
      setTransferOpen(false)
      transferForm.resetFields()
      try { reportsCacheManager.clear() } catch (_) {}
      message.success({
        content: `Đã phân công cho ${toUserName}. Đã đồng bộ Lịch công tác.`,
        duration: 6,
      })
      bypassCacheOnceRef.current = true
      setFilters((prev) => (
        prev.status && ['resolved', 'closed'].includes(prev.status)
          ? { ...prev, status: null }
          : prev
      ))
      await refreshIncidentsList(1)
      refreshKpi()
      if (updated?.id) {
        setSelectedIncident(updated)
        setDetailOpen(true)
      } else {
        await handleViewDetail({ id: incidentId })
      }
    } catch (error) {
      console.error('Error assigning incident:', error)
      message.error(getApiErrorMessage(error, 'Lỗi khi phân công'))
      throw error
    }
  }

  const openTransfer = async (incident) => {
    if (!incident?.id) {
      message.error('Không tìm thấy sự cố để phân công')
      return
    }
    if (
      ['resolved', 'closed'].includes(incident.status)
      || incident.urgent_work_status === 'completed'
    ) {
      message.warning('Sự cố đã hoàn thành — không thể phân công')
      return
    }

    let fullIncident = incident
    try {
      const response = await api.get(`/incidents/${incident.id}/`)
      fullIncident = response.data
    } catch (error) {
      console.warn('Could not refresh incident before assign:', error)
    }

    setSelectedIncident(fullIncident)
    setDetailOpen(false)
    transferForm.resetFields()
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
    setFormOpen(true)
  }

  const handleQuickResolveMany = async (records) => {
    const list = (records || []).filter((item) => item?.id && item.status === 'in_progress')
    if (!list.length) {
      message.warning('Chỉ xác nhận được sự cố đang xử lý')
      return
    }
    if (list.length === 1) {
      handleQuickResolve(list[0])
      return
    }
    // Nhiều sự cố: mỗi phiếu theo luật mặc định (giờ sớm hơn giữa bây giờ và giờ kết thúc kế hoạch)
    const results = await Promise.allSettled(list.map((incident) => api.post(`/incidents/${incident.id}/complete/`, {
      status: 'resolved',
      solution: incident.solution || 'Đã xử lý',
    })))
    const failed = results.filter((item) => item.status === 'rejected')
    const done = results.length - failed.length
    if (done > 0 && failed.length === 0) {
      message.success(done > 1 ? `Đã xác nhận xử lý xong ${done} sự cố` : 'Đã xác nhận xử lý xong')
    } else if (done > 0) {
      message.warning(`Đã xử lý ${done}/${results.length} sự cố. ${failed.length} sự cố chưa cập nhật được.`)
    } else {
      message.error(getApiErrorMessage(failed[0]?.reason, 'Lỗi khi xác nhận đã xử lý'))
    }
    if (done > 0) {
      try { reportsCacheManager.clear() } catch (_) {}
      bypassCacheOnceRef.current = true
      await refreshIncidentsList(pagination.current)
      refreshKpi()
    }
  }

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

  /**
   * Xác nhận Đã xử lý (bước 3) qua hộp «Xác nhận hoàn thành» (components/workCompletion): giờ hoàn thành thực tế
   * tách khỏi lúc bấm — không nhập giờ = giờ sớm hơn giữa bây giờ và giờ kết thúc kế hoạch.
   */
  const handleQuickResolve = async (incident, afterDone) => {
    const incidentId = incident?.id
    if (!incidentId) {
      message.error('Không tìm thấy sự cố')
      return
    }
    const hasLead = Boolean(incident.leader || incident.leader_id || incident.leader_name)
    if (!(incident.status === 'in_progress' || (hasLead && !['resolved', 'closed'].includes(incident.status)))) {
      message.warning('Chỉ xác nhận được sự cố đã có người phụ trách và chưa hoàn thành')
      return
    }
    openComplete({
      kind: 'incident',
      id: incidentId,
      title: [incident.title, incident.building_name].filter(Boolean).join(' · '),
      submit: (completedAt) => api.post(`/incidents/${incidentId}/complete/`, {
        status: 'resolved',
        solution: incident.solution || 'Đã xử lý',
        ...(completedAt ? { execution_end: completedAt } : {}),
      }),
      onDone: async () => {
        try { reportsCacheManager.clear() } catch (_) {}
        bypassCacheOnceRef.current = true
        await refreshIncidentsList(pagination.current)
        refreshKpi()
        afterDone?.()
      },
    })
  }

  // Bước 1 (Ghi nhận): tạo mới hoặc cập nhật thông tin cơ bản của sự cố
  const saveIncidentIntake = async (incidentId, payload) => {
    if (incidentId) {
      const response = await api.put(`/incidents/${incidentId}/`, payload)
      return response.data
    }
    const response = await api.post('/incidents/', {
      ...payload,
      status: 'open',
      is_chargeable: false,
    })
    return response.data
  }

  // Bước 2 (Phân công): giao người phụ trách + nhân viên + lịch theo ngày
  const saveIncidentAssign = async (incidentId, payload, config) => {
    const response = await api.post(`/incidents/${incidentId}/assign-work/`, payload, config)
    return response.data?.incident || response.data
  }

  // Bước 3 (Kết quả): ghi nhận giải pháp, có thể kèm biên bản PDF
  const saveIncidentComplete = async (incidentId, payload) => {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData
    const response = await api.post(
      `/incidents/${incidentId}/complete/`,
      payload,
      isFormData ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined,
    )
    return response.data
  }

  const handleIncidentSaved = async (savedIncident) => {
    if (!savedIncident) return
    try { reportsCacheManager.clear() } catch (_) {}
    const isNew = !selectedIncident?.id
    setSelectedIncident(savedIncident)
    bypassCacheOnceRef.current = true
    if (isNew) {
      // Bỏ lọc trạng thái khác "open" để bản ghi mới không bị ẩn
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
  }

  const handleSiteChange = async (site) => {
    form.setFieldsValue({ equipment_ids: [] })
    setEquipment([])

    if (!site) {
      form.setFieldsValue({
        address: undefined,
        contact_person: undefined,
        contact_phone: undefined,
      })
      if (!selectedIncident?.id) form.setFieldsValue({ title: undefined })
      return
    }

    form.setFieldsValue({
      address: site.address || undefined,
      contact_person: site.contact_person || undefined,
      contact_phone: site.contact_phone || undefined,
    })

    // Chỉ tự tạo mã khi ghi nhận mới — giữ nguyên mã khi sửa
    if (selectedIncident?.id) return

    const buildingName = site.name
    if (!buildingName) {
      form.setFieldsValue({ title: undefined })
      return
    }

    try {
      const code = await generateIncidentCode(buildingName, dayjs().year())
      form.setFieldsValue({ title: code })
    } catch (err) {
      console.warn('[handleSiteChange] generateIncidentCode', err)
      message.warning('Không tạo được mã sự cố tự động. Vui lòng thử chọn lại công trình.')
    }
  }

  const handleSystemChange = () => {
    form.setFieldsValue({ equipment_ids: [] })
  }

  const patchFilters = (patch) => setFilters((prev) => ({ ...prev, ...patch }))
  const customerFilters = useCustomerFilters({ value: filters, onChange: patchFilters })

  const handleResetFilters = () => {
    setFilters({ ...EMPTY_FILTERS })
  }

  /** Bấm thẻ KPI: attention:* lọc việc tồn đọng, status:resolved lọc trong kỳ, period:all bỏ hai lọc này */
  const handleSelectKpi = (key) => {
    const current = incidentKpiKey(filters)
    if (key !== current && key !== 'period:all') setIncidentView((v) => (v === 'queue' ? 'table' : v))
    setFilters((prev) => {
      const next = { ...prev, attention: null, status: null }
      if (key === current || key === 'period:all') return next
      const [kind, value] = key.split(':')
      if (kind === 'attention') next.attention = value
      if (kind === 'status') next.status = value
      return next
    })
  }

  const clearAttention = () => setFilters((prev) => ({ ...prev, attention: null }))

  const buildIncidentFilterLabels = () => {
    const buildingNames =
      filters.building && filters.building !== 'all'
        ? [(buildings || []).find((b) => String(b.id) === String(filters.building))?.name].filter(Boolean)
        : []
    return resolveIncidentFilterLabels({
      filters,
      operatingYear: activeOperatingYear,
      buildingNames,
    })
  }

  const fetchAllIncidentsForExport = async () => {
    const base = buildIncidentParams(1, 100, true)
    delete base.page
    delete base.page_size
    return getAllPaginatedData('/incidents', base)
  }

  const handleExportBuilding = async (type, records, buildingName) => {
    const rows = (records || []).filter((item) => item?.id != null)
    if (!rows.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    const filterLabels = resolveIncidentFilterLabels({
      filters,
      operatingYear: activeOperatingYear,
      buildingNames: buildingName ? [buildingName] : [],
    })
    if (type === 'excel') await exportIncidentsListExcel(rows, { filterLabels })
    else await exportIncidentsListPdf(rows, { filterLabels })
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
      // Khách hàng (theo công trình) ở dòng phụ, chỉ khi khác tên công trình — bỏ cột riêng 2026-12-03
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 220,
      ellipsis: true,
      render: (v, record) => <SiteCustomerCell name={v} customer={record.customer} />,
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
      title: 'Phụ trách · nhân viên',
      key: 'leader_name',
      width: 220,
      render: (_, record) => (
        <PeopleCell
          leaderId={record.leader_name ? record.leader : null}
          leaderName={record.leader_name || record.current_handler_name}
          staff={Array.isArray(record.assignee_names) ? record.assignee_names : []}
        />
      ),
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
      title: 'Hạn xử lý',
      key: 'deadline',
      width: 112,
      render: (_, record) => {
        const info = describeIncidentDeadline(record)
        return info ? <span className={`incidents-deadline is-${info.tone}`} title={info.title}>{info.text}</span> : '—'
      },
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
      width: 100,
      align: 'center',
      render: (_, record) => (
        <RowActions
          actions={[
            {
              key: 'resolve',
              label: 'Xác nhận hoàn thành',
              icon: <CheckOutlined />,
              tone: 'success',
              hidden: !(canEdit && (record.status === 'in_progress'
                || (Boolean(record.leader || record.leader_name) && !['resolved', 'closed'].includes(record.status)))),
              onClick: () => handleQuickResolve(record),
            },
            { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => handleEdit(record) },
            {
              key: 'delete',
              label: 'Xóa',
              icon: <DeleteOutlined />,
              danger: true,
              hidden: !canDelete,
              confirm: 'Xóa sự cố này?',
              onClick: () => handleDelete(record.id),
            },
          ]}
        />
      ),
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))
  const kpiPeriodLabel = kpiMonth ? `T${kpiMonth}/${activeOperatingYear}` : `năm ${activeOperatingYear || ''}`.trim()

  const reloadList = () => {
    reloadQueue()
    setBoardTick((n) => n + 1)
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

  const toggleQueueGroup = (key) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // ≥ 1200px: chi tiết nằm cạnh hàng đợi; nhỏ hơn hoặc chế độ khác: Drawer
  const inlineDetail = Boolean(screens.xl) && incidentView === 'queue'

  const attention = kpi?.attention || {}
  const headline = kpi
    ? (attention.open
      ? `${attention.open} sự cố đang mở · ${attention.overdue ?? 0} quá hạn · ${attention.unassigned ?? 0} chưa phân công`
      : 'Không có sự cố đang mở')
    : null

  const kpiTiles = [
    {
      key: 'attention:open',
      label: 'Đang mở',
      value: attention.open,
      tone: 'neutral',
      hint: `${attention.pending ?? 0} chờ · ${attention.in_progress ?? 0} đang làm`,
    },
    {
      key: 'attention:unassigned',
      label: 'Chưa phân công',
      value: attention.unassigned,
      tone: attention.unassigned ? 'warning' : 'neutral',
      hint: 'Chưa có người phụ trách',
    },
    {
      key: 'attention:overdue',
      label: 'Quá hạn',
      value: attention.overdue,
      tone: attention.overdue ? 'danger' : 'neutral',
      hint: 'Quá giờ hẹn / thời hạn theo mức độ',
    },
    {
      key: 'attention:urgent',
      label: 'Mức cao / khẩn',
      value: attention.urgent,
      tone: attention.urgent ? 'warning' : 'neutral',
      hint: 'Đang mở, mức Cao hoặc Khẩn cấp',
    },
  ]

  const periodTitle = kpiPeriodLabel.charAt(0).toUpperCase() + kpiPeriodLabel.slice(1)
  const summaryItems = [
    {
      key: 'period:all',
      label: <>{periodTitle}: <b>{kpi?.total ?? 0}</b> phát sinh</>,
    },
    {
      key: 'status:resolved',
      tone: 'success',
      label: <><b>{(kpi?.by_status?.resolved || 0) + (kpi?.by_status?.closed || 0)}</b> hoàn thành</>,
    },
    {
      key: 'attention:repeat',
      chip: true,
      tone: 'warning',
      label: `Lặp lại 90 ngày: ${attention.repeat_pairs ?? 0} hệ thống · ${attention.repeat ?? 0} sự cố →`,
    },
  ]

  // Hạn xử lý của phiếu đang xem: API chi tiết không trả `deadline` → lấy từ dòng hàng đợi / danh sách
  const detailRow = selectedIncident?.id
    ? queueRecords.find((r) => r.id === selectedIncident.id) || incidents.find((r) => r.id === selectedIncident.id)
    : null
  const detailDue = selectedIncident
    ? describeIncidentDeadline(detailRow ? { ...selectedIncident, deadline: detailRow.deadline } : selectedIncident)
    : null

  const resolveFromDetail = (incident) => handleQuickResolve(
    incident,
    () => { if (incident?.id) handleViewDetail({ id: incident.id }) },
  )

  const detailPanel = (
    <IncidentDetailDrawer
      open={detailOpen}
      inline={inlineDetail}
      incident={selectedIncident}
      due={detailDue}
      loading={detailLoading}
      canEdit={canEdit}
      onClose={() => {
        setDetailOpen(false)
        if (!transferOpen) setSelectedIncident(null)
      }}
      onEdit={handleEdit}
      onTransfer={openTransfer}
      onResolve={resolveFromDetail}
    />
  )

  const queueView = (
    <div className="incidents-queue-layout">
      <StepQueue
        items={queueRecords.map((r) => toIncidentStepItem(toIncidentQueueItem(r, {
          canEdit,
          onAssign: openTransfer,
          onResolve: handleQuickResolve,
        })))}
        loading={queueLoading}
        labels={INCIDENT_QUEUE_LABELS}
        hints={INCIDENT_QUEUE_HINTS}
        keyword={queueKeyword}
        collapsed={collapsedGroups}
        onToggleGroup={toggleQueueGroup}
        selectedKey={detailOpen ? selectedIncident?.id : null}
        columns={['Sự cố', 'Tiến độ', 'Phụ trách · nhân viên', 'Hạn xử lý']}
        emptyText="Không có sự cố đang mở"
        onOpen={handleViewDetail}
      />
      {inlineDetail && detailPanel}
    </div>
  )

  const boardView = (
    <section className="incidents-view-card">
      <p className="incidents-view-hint">
        Chọn công trình bên trái để xem ma trận Hệ thống × Tháng — công trình còn sự cố đang mở nằm trên.
      </p>
      <Spin spinning={boardLoading}>
        <IncidentSiteBoard
          showSearch={false}
          items={boardItems}
          rounds={boardRounds}
          loading={boardLoading}
          canEdit={canEdit}
          canDelete={canDelete}
          onView={handleViewDetail}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onResolve={handleQuickResolve}
          onResolveAll={handleQuickResolveMany}
          onExportBuilding={handleExportBuilding}
        />
      </Spin>
    </section>
  )

  const repeatPanel = filters.attention === 'repeat' ? (
    <RepeatGroupsPanel
      canCreate={canCreate}
      onCreateRoot={handleCreateRoot}
      onOpenIncident={(id) => handleViewDetail(id)}
      reloadKey={suggestKey}
    />
  ) : null

  const listView = isMobile ? (
    <>
    {repeatPanel}
    <section className="incidents-view-card">
      <Spin spinning={loading}>
        <IncidentsMobileList
          items={incidents}
          canEdit={canEdit}
          canDelete={canDelete}
          onView={handleViewDetail}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onQuickResolve={handleQuickResolve}
        />
      </Spin>
      {paginationBar}
    </section>
    </>
  ) : (
    <>
    {repeatPanel}
    <section className="incidents-view-card">
      <Table
        className="incidents-page-table"
        columns={columns}
        dataSource={incidents}
        rowKey="id"
        loading={loading}
        sticky={{ offsetHeader: 64 }}
        pagination={false}
        tableLayout="fixed"
        scroll={{ x: 1230 }}
        rowClassName={(record) => (describeIncidentDeadline(record)?.tone === 'danger' ? 'incidents-row-overdue' : '')}
        onRow={(record) => ({
          onClick: () => handleViewDetail(record),
        })}
        locale={{ emptyText: <Empty description="Không có dữ liệu sự cố" /> }}
      />
      {paginationBar}
    </section>
    </>
  )

  // Thanh lọc mới (Theo công trình + Danh sách; Hàng đợi có ô tìm riêng, không theo bộ lọc)
  const attentionReason = filters.attention
    ? `Đang xem thẻ «${INCIDENT_ATTENTION_LABELS[filters.attention] || filters.attention}» — tính mọi thời điểm. Bỏ thẻ để lọc theo thời gian / trạng thái.`
    : null
  const placeTree = useMemo(() => buildPlaceTreeData(buildingsTree), [buildingsTree])
  const filterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.search,
        options: keywordSuggestOptions,
        placeholder: 'Mã sự cố / công trình / hệ thống / người phụ trách',
        onChange: (v) => patchFilters({ search: v || '' }),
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
          key: 'place',
          label: 'Nơi',
          type: 'tree',
          width: 170,
          treeData: placeTree,
          value: placeValue(filters),
          onChange: (v) => patchFilters(placePatch(v)),
        },
        {
          key: 'status',
          label: 'Trạng thái',
          value: filters.status,
          options: STATUS_OPTIONS,
          onChange: (v) => patchFilters({ status: v }),
          disabled: Boolean(filters.attention),
          disabledReason: attentionReason,
        },
        {
          key: 'priority',
          label: 'Mức độ',
          value: filters.priority,
          options: PRIORITY_OPTIONS,
          onChange: (v) => patchFilters({ priority: v }),
        },
        ...customerFilters.fields,
        {
          key: 'system_type',
          label: 'Hệ thống',
          more: true,
          value: filters.system_type,
          options: (systemTypes || []).map((st) => ({ value: st.id, label: st.name })),
          onChange: (v) => patchFilters({ system_type: v }),
        },
        {
          key: 'leader',
          label: 'Phụ trách',
          more: true,
          value: filters.leader,
          options: peopleOptions(leaderUsers),
          onChange: (v) => patchFilters({ leader: v }),
        },
      ]}
      tags={[
        filters.attention && {
          key: 'attention',
          label: `Thẻ: ${INCIDENT_ATTENTION_LABELS[filters.attention] || filters.attention} (mọi thời điểm)`,
          onClear: clearAttention,
        },
      ]}
      onReset={handleResetFilters}
      summary={incidentView === 'table' && !loading ? `${totalCount.toLocaleString('vi-VN')} sự cố` : null}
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
              onClick={handleCreate}
              className="mnt-m-btn-icon mnt-m-btn-add"
              aria-label="Thêm"
            />
          </Tooltip>
        )}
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
  )

  const desktopActions = (
    <>
      <ReloadButton onClick={reloadList} />
      <ExportMenu
        loading={exportLoading}
        items={[
          { key: 'excel', label: 'Xuất Excel', onClick: () => handleExportIncidents('excel') },
          { key: 'pdf', label: 'Xuất PDF', onClick: () => handleExportIncidents('pdf') },
          { key: 'print', label: 'In', onClick: () => handleExportIncidents('print') },
        ]}
      />
      {canCreate && (
        <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate}>
          Ghi nhận sự cố
        </Button>
      )}
    </>
  )

  return (
    <div className="incidents-page fade-in">
      {completeModal}
      <PageHeader headline={headline} actions={isMobile ? null : desktopActions}>
        {isMobile && mobileToolbar}
      </PageHeader>


      <KpiFilterCards
        items={kpiTiles}
        loading={kpiLoading && !kpi}
        activeKey={incidentKpiKey(filters)}
        onSelect={handleSelectKpi}
      />

      <SummaryList items={summaryItems} activeKey={incidentKpiKey(filters)} onSelect={handleSelectKpi} />


      {/* Gợi ý giao việc: sự cố chưa có người + người nên giao (services/lead_suggest) */}
      <LeadSuggestionBar
        kind="incident"
        enabled={canEdit}
        refreshKey={suggestKey}
        onOpen={(id) => handleViewDetail({ id })}
        onAssign={(id, leaderId) => {
          setPresetLeaderId(leaderId)
          handleEdit({ id })
        }}
      />

      <ViewSwitch
        value={incidentView}
        onChange={setIncidentView}
        options={[
          { label: 'Hàng đợi', value: 'queue' },
          { label: 'Theo công trình', value: 'board' },
          { label: 'Danh sách', value: 'table' },
        ]}
        extra={incidentView === 'queue' ? (
          <Input.Search
            allowClear
            placeholder="Tìm mã / công trình / người phụ trách…"
            value={queueKeyword}
            onChange={(e) => setQueueKeyword(e.target.value)}
            aria-label="Tìm sự cố trong hàng đợi"
          />
        ) : null}
      />

      {incidentView !== 'queue' && filterBar}

      {incidentView === 'queue' ? queueView : incidentView === 'board' ? boardView : listView}

      <IncidentFormDrawer
        open={formOpen}
        form={form}
        selectedIncident={selectedIncident}
        buildings={buildings}
        constructionWorks={constructionWorks}
        projects={projects}
        formSystemTypeOptions={formSystemTypeOptions}
        equipmentOptions={equipmentOptions}
        users={users}
        leaderUsers={leaderUsers}
        canEdit={canEdit}
        selectedBuildingInForm={selectedBuildingInForm}
        selectedSystemTypeInForm={selectedSystemTypeInForm}
        onClose={closeForm}
        onSiteChange={handleSiteChange}
        onSystemChange={handleSystemChange}
        saveIntake={saveIncidentIntake}
        saveAssign={saveIncidentAssign}
        saveComplete={saveIncidentComplete}
        onSaved={handleIncidentSaved}
        presetLeaderId={presetLeaderId}
        prefill={createPrefill}
      />

      {!inlineDetail && detailPanel}

      <IncidentTransferModal
        open={transferOpen}
        users={users}
        leaderUsers={leaderUsers}
        form={transferForm}
        incident={selectedIncident}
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
