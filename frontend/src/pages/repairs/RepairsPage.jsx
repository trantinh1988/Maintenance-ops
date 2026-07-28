import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Table,
  Tag,
  Space,
  Button,
  Card,
  Select,
  Input,
  DatePicker,
  Row,
  Col,
  Popconfirm,
  Tooltip,
  Empty,
  message,
  Badge,
  Spin,
} from 'antd'
import {
  PlusOutlined,
  DeleteOutlined,
  FilterOutlined,
  ReloadOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  CheckOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseData, getAllPaginatedData } from '../../utils/api'
import { filterTechDepartmentUsers } from '../../utils/rolePermissions'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../../utils/incidentRepairQuery'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../Maintenance/hooks'
import ExportMenuButton from '../Maintenance/components/ExportMenuButton'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import useIsMobile from '../../hooks/useIsMobile'
import ModuleActionBar from '../../components/incidentsRepairs/ModuleActionBar'
import AdvancedFilterPanel from '../../components/incidentsRepairs/AdvancedFilterPanel'
import ListPaginationBar from '../../components/incidentsRepairs/ListPaginationBar'
import {
  colorRepairStatus,
  labelRepairStatus,
  REPAIR_STATUS_LABELS,
} from '../../constants/incidentRepairLabels'
import { useModulePermission } from '../../hooks/useModulePermission'
import RepairDrawer from './components/RepairDrawer'
import RepairsMobileList from './components/mobile/RepairsMobileList'
import {
  exportRepairsListExcel,
  exportRepairsListPdf,
  printRepairsList,
  resolveRepairFilterLabels,
} from './exportHelpers'
import {
  REPAIR_LOCATION_OPTIONS,
  getRepairTitle,
} from './utils'
import './repairs.css'
import '../Maintenance/maintenance.css'

const VALID_REPAIR_STATUSES = Object.keys(REPAIR_STATUS_LABELS)

const getStoredOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

function parseRepairFiltersFromSearchParams(searchParams) {
  const next = {}
  const statusParam = searchParams.get('status')
  if (statusParam && VALID_REPAIR_STATUSES.includes(statusParam)) {
    next.status = statusParam
  }
  const startDateParam = searchParams.get('start_date')
  const endDateParam = searchParams.get('end_date')
  if (startDateParam && endDateParam) {
    const start = dayjs(startDateParam)
    const end = dayjs(endDateParam)
    if (start.isValid() && end.isValid()) {
      next.start_date = start.format('YYYY-MM-DD')
      next.end_date = end.format('YYYY-MM-DD')
    }
  }
  const searchParam = searchParams.get('search')
  if (searchParam) next.title = searchParam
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

const RepairsPage = () => {
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const { canCreate, canEdit, canDelete } = useModulePermission('repairs')
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [repairs, setRepairs] = useState([])
  const [loading, setLoading] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState('create')
  const [selectedRepair, setSelectedRepair] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [buildingNames, setBuildingNames] = useState([])
  const [systemNames, setSystemNames] = useState([])
  const [users, setUsers] = useState([])
  const [filters, setFilters] = useState(() => parseRepairFiltersFromSearchParams(searchParams))
  const [titleInput, setTitleInput] = useState('')
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const fetchingRef = useRef(false)
  const pendingFetchRef = useRef(null)

  const [activeOperatingYear, setActiveOperatingYear] = useState(() =>
    parseOperatingYearFromSearchParams(searchParams, getStoredOperatingYear()),
  )
  const { years: operatingYearsList } = useOperatingYears()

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
          api.get('/system-types', { params: { cache_ttl: 300 } }),
          api.get('/users', { params: { status: 'active', cache_ttl: 300 } }),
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
        setUsers(filterTechDepartmentUsers(getResponseData(usersRes) || []))
      } catch (err) {
        console.error('[RepairsPage] lookups:', err)
      }
    }
    loadLookups()
  }, [])

  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((prev) => {
        const nextTitle = titleInput?.trim() || null
        if (nextTitle === prev.title) return prev
        // Đổi ô tìm → bỏ pin FAB
        return { ...prev, title: nextTitle, focus_id: null }
      })
    }, 400)
    return () => clearTimeout(t)
  }, [titleInput])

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
    if (yearRef.current) params.operating_year = yearRef.current
    if (f.building_name) params.building_name = f.building_name
    if (f.title) params.search = f.title
    if (f.status) params.status = f.status
    if (f.start_date) params.start_date = f.start_date
    if (f.end_date) params.end_date = f.end_date
    if (f.repair_location) params.repair_location = f.repair_location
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
        const response = await api.get('/repairs', {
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
      let changed = false
      const next = { ...prev }
      if (hasStatus && next.status !== parsed.status) {
        next.status = parsed.status
        changed = true
      }
      if (hasDates && (next.start_date !== parsed.start_date || next.end_date !== parsed.end_date)) {
        next.start_date = parsed.start_date
        next.end_date = parsed.end_date
        changed = true
      }
      if (hasSearch && next.title !== parsed.title) {
        next.title = parsed.title
        changed = true
      }
      return changed ? next : prev
    })
    if (searchParams.has('search')) {
      setTitleInput(searchParams.get('search') || '')
    }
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
      start_date: null,
      end_date: null,
      status: null,
    }))
    if (searchQ) setTitleInput(searchQ)
    openRepair({ id })
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleDelete = async (id) => {
    try {
      await api.delete(`/repairs/${id}/`)
      message.success('Xóa sửa chữa thành công')
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
    } catch (error) {
      message.error(error.response?.data?.detail || 'Lỗi khi xóa sửa chữa')
    }
  }

  const handleComplete = async (record) => {
    const id = record?.id
    if (!id || record.status !== 'in_progress') return
    try {
      await api.patch(`/repairs/${id}/`, { status: 'completed' })
      message.success('Đã xác nhận hoàn thành sửa chữa')
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
    } catch (error) {
      message.error(
        error.response?.data?.detail ||
          error.response?.data?.message ||
          'Lỗi khi xác nhận hoàn thành',
      )
    }
  }

  const saveIntake = async (id, payload) => {
    if (id) {
      const res = await api.patch(`/repairs/${id}/`, payload)
      return res.data
    }
    const res = await api.post('/repairs/', payload)
    return res.data
  }

  const saveExecution = async (id, formData) => {
    const res = await api.patch(`/repairs/${id}/`, formData)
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
      title: 'Ngày nhận',
      dataIndex: 'receive_date',
      key: 'receive_date',
      width: 112,
      className: 'col-date',
      render: (d) => (d ? dayjs(d).format('DD/MM/YY HH:mm') : '-'),
    },
    {
      title: 'Phiếu sửa chữa',
      key: 'title',
      width: '28%',
      ellipsis: true,
      className: 'col-title',
      render: (_, record) => (
        <div className="repairs-title-cell">
          <span className="repairs-title-main" title={getRepairTitle(record)}>
            {getRepairTitle(record)}
          </span>
          <span className="repairs-title-sub">
            {[record.building_name || record.equipment?.building_name, record.system_type_name]
              .filter(Boolean)
              .join(' · ') || '—'}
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
      title: 'Người xử lý',
      key: 'handlers',
      width: '18%',
      ellipsis: true,
      className: 'col-handlers',
      render: (_, record) => {
        const names = Array.isArray(record.assigned_to_names)
          ? record.assigned_to_names.filter(Boolean)
          : []
        if (!names.length) return <span className="repairs-muted">—</span>
        const text = names.join(', ')
        return (
          <span title={text} className="repairs-handlers-cell">
            {text}
          </span>
        )
      },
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
      title: '',
      key: 'actions',
      width: 72,
      align: 'center',
      className: 'col-actions',
      render: (_, record) => (
        <Space size={0} onClick={(e) => e.stopPropagation()}>
          {canEdit && record.status === 'in_progress' && (
            <Popconfirm
              title="Xác nhận hoàn thành"
              description="Đánh dấu phiếu sửa chữa này là hoàn thành?"
              onConfirm={(e) => {
                e?.stopPropagation?.()
                handleComplete(record)
              }}
              onCancel={(e) => e?.stopPropagation?.()}
              okText="Hoàn thành"
              cancelText="Hủy"
            >
              <Tooltip title="Hoàn thành">
                <Button
                  type="link"
                  size="small"
                  icon={<CheckOutlined />}
                  style={{ color: '#52c41a' }}
                  onClick={(e) => e.stopPropagation()}
                />
              </Tooltip>
            </Popconfirm>
          )}
          {canDelete ? (
            <Popconfirm
              title="Xóa phiếu sửa chữa này?"
              onConfirm={(e) => {
                e?.stopPropagation?.()
                handleDelete(record.id)
              }}
              onCancel={(e) => e?.stopPropagation?.()}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Tooltip title="Xóa">
                <Button
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  size="small"
                  onClick={(e) => e.stopPropagation()}
                />
              </Tooltip>
            </Popconfirm>
          ) : null}
        </Space>
      ),
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (filters.start_date && filters.end_date) n += 1
    if (filters.status) n += 1
    if (filters.building_name) n += 1
    if (filters.title || titleInput?.trim()) n += 1
    if (filters.repair_location) n += 1
    if (filters.focus_id != null && filters.focus_id !== '') n += 1
    return n
  }, [filters, titleInput])

  const clearRepairFilters = () => {
    setFilters({})
    setTitleInput('')
  }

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

  const filterFields = (
    <>
      <div className="mnt-m-filter-field">
        <label>Khoảng ngày</label>
        <DatePicker.RangePicker
          placeholder={['Từ ngày', 'Đến ngày']}
          style={{ width: '100%' }}
          value={
            filters.start_date && filters.end_date
              ? [dayjs(filters.start_date), dayjs(filters.end_date)]
              : null
          }
          onChange={(dates) => {
            if (dates?.[0] && dates?.[1]) {
              setFilters((prev) => ({
                ...prev,
                start_date: dates[0].format('YYYY-MM-DD'),
                end_date: dates[1].format('YYYY-MM-DD'),
                focus_id: null,
              }))
            } else {
              setFilters((prev) => ({ ...prev, start_date: null, end_date: null, focus_id: null }))
            }
          }}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Trạng thái</label>
        <Select
          placeholder="Trạng thái"
          allowClear
          style={{ width: '100%' }}
          value={filters.status}
          onChange={(v) => setFilters((prev) => ({ ...prev, status: v || null, focus_id: null }))}
          options={statusFilterOptions}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Công trình</label>
        <Select
          placeholder="Công trình"
          allowClear
          showSearch
          style={{ width: '100%' }}
          value={filters.building_name}
          onChange={(v) => setFilters((prev) => ({ ...prev, building_name: v || null, focus_id: null }))}
          options={buildingNames.map((name) => ({ label: name, value: name }))}
          filterOption={(input, option) =>
            (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Tiêu đề</label>
        <Input
          placeholder="Tiêu đề"
          allowClear
          value={titleInput}
          onChange={(e) => setTitleInput(e.target.value)}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Nơi SC</label>
        <Select
          placeholder="Nơi SC"
          allowClear
          style={{ width: '100%' }}
          value={filters.repair_location}
          onChange={(v) => setFilters((prev) => ({ ...prev, repair_location: v || null, focus_id: null }))}
          options={REPAIR_LOCATION_OPTIONS}
        />
      </div>
    </>
  )

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{ borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
      >
        {isMobile ? (
          <>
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

            <MaintenanceFilterDrawer
              open={filterOpen}
              onClose={() => setFilterOpen(false)}
              activeCount={activeFilterCount}
              onClear={clearRepairFilters}
            >
              {filterFields}
            </MaintenanceFilterDrawer>

            <Spin spinning={loading}>
              <RepairsMobileList
                items={repairs}
                canEdit={canEdit}
                canDelete={canDelete}
                getTitle={getRepairTitle}
                onOpen={openRepair}
                onComplete={handleComplete}
                onDelete={(record) => handleDelete(record?.id ?? record)}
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
                      onClick={openCreate}
                      className="page-pill-btn page-pill-btn-add btn-ripple"
                    >
                      Thêm sửa chữa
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
                    onClick={() => fetchRepairs(true, pagination.current, pagination.pageSize)}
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
                    onClick={() => handleExportRepairs('print')}
                  >
                    In
                  </Button>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<FileExcelOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExportRepairs('excel')}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<FilePdfOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExportRepairs('pdf')}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
            />

            <AdvancedFilterPanel visible={filterVisible}>
              <Row gutter={[12, 12]} align="middle">
                <Col xs={24} sm={12} md={6}>
                  <DatePicker.RangePicker
                    placeholder={['Từ ngày', 'Đến ngày']}
                    style={{ width: '100%' }}
                    value={
                      filters.start_date && filters.end_date
                        ? [dayjs(filters.start_date), dayjs(filters.end_date)]
                        : null
                    }
                    onChange={(dates) => {
                      if (dates?.[0] && dates?.[1]) {
                        setFilters((prev) => ({
                          ...prev,
                          start_date: dates[0].format('YYYY-MM-DD'),
                          end_date: dates[1].format('YYYY-MM-DD'),
                          focus_id: null,
                        }))
                      } else {
                        setFilters((prev) => ({ ...prev, start_date: null, end_date: null, focus_id: null }))
                      }
                    }}
                  />
                </Col>
                <Col xs={12} sm={8} md={4}>
                  <Select
                    placeholder="Trạng thái"
                    allowClear
                    style={{ width: '100%' }}
                    value={filters.status}
                    onChange={(v) => setFilters((prev) => ({ ...prev, status: v || null, focus_id: null }))}
                    options={statusFilterOptions}
                  />
                </Col>
                <Col xs={12} sm={8} md={4}>
                  <Select
                    placeholder="Công trình"
                    allowClear
                    showSearch
                    style={{ width: '100%' }}
                    value={filters.building_name}
                    onChange={(v) => setFilters((prev) => ({ ...prev, building_name: v || null, focus_id: null }))}
                    options={buildingNames.map((name) => ({ label: name, value: name }))}
                    filterOption={(input, option) =>
                      (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                  />
                </Col>
                <Col xs={12} sm={8} md={4}>
                  <Input
                    placeholder="Tiêu đề"
                    allowClear
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                  />
                </Col>
                <Col xs={12} sm={8} md={3}>
                  <Select
                    placeholder="Nơi SC"
                    allowClear
                    style={{ width: '100%' }}
                    value={filters.repair_location}
                    onChange={(v) => setFilters((prev) => ({ ...prev, repair_location: v || null, focus_id: null }))}
                    options={REPAIR_LOCATION_OPTIONS}
                  />
                </Col>
                <Col xs={12} sm={8} md={3}>
                  <Button onClick={clearRepairFilters}>
                    Xóa bộ lọc
                  </Button>
                </Col>
              </Row>
            </AdvancedFilterPanel>

            <Table
              className="repairs-page-table"
              columns={columns}
              dataSource={repairs}
              loading={loading}
              sticky={{ offsetHeader: 64 }}
              rowKey="id"
              tableLayout="fixed"
              pagination={false}
              onRow={(record) => ({
                onClick: () => openRepair(record),
              })}
              locale={{ emptyText: <Empty description="Không có dữ liệu sửa chữa" /> }}
            />
            {paginationBar}
          </>
        )}
      </Card>

      <RepairDrawer
        open={drawerOpen}
        mode={drawerMode}
        repair={selectedRepair}
        loadingDetail={detailLoading}
        buildingOptions={buildingSuggestOptions}
        systemOptions={systemSuggestOptions}
        users={users}
        canEdit={canEdit || (drawerMode === 'create' && canCreate)}
        onClose={() => {
          setDrawerOpen(false)
          setSelectedRepair(null)
        }}
        onSaved={(updated) => {
          fetchRepairs(true, pagination.current, pagination.pageSize, true)
          // Sau tạo phiếu: chuyển drawer sang edit để đi tiếp quy trình (Đã tiếp nhận → …)
          if (updated?.id) {
            setDrawerMode('edit')
            setSelectedRepair(updated)
          }
        }}
        saveIntake={saveIntake}
        saveExecution={saveExecution}
      />
    </div>
  )
}

export default RepairsPage
