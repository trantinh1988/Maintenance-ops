import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Card,
  Tabs,
  Tag,
  Input,
  Select,
  DatePicker,
  Button,
  Space,
  message,
  Spin,
  Empty,
  Descriptions,
  Avatar,
  Row,
  Col,
  Badge,
  Drawer,
  Form,
  Checkbox,
  Upload,
  Divider,
  Statistic,
  Table,
} from 'antd'
import {
  SearchOutlined,
  FilterOutlined,
  ReloadOutlined,
  UserOutlined,
  CalendarOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  HomeOutlined,
  ToolOutlined,
  EnvironmentOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  UploadOutlined,
  DownloadOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { filterTechnicianUsers } from '../utils/rolePermissions'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { useAuthStore } from '../store/authStore'
import { useModulePermission } from '../hooks/useModulePermission'
import { formatNameWithShift, formatPersonDaysNumber } from './assignments/staffingUtils'
import useIsMobile from '../hooks/useIsMobile'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import HistoryBuildingTimeline, {
  groupHistoryBySystem,
  HistorySystemPager,
} from './MaintenanceHistory/components/HistoryBuildingTimeline'
import './Maintenance/maintenance.css'
import { flattenBuildingsFromTree, useBuildingsTree, useSystemTypes } from './Maintenance/hooks'
import * as MaintenanceUtils from './Maintenance/utils'

const { RangePicker } = DatePicker

const HistoryWorkdayList = ({ detail, formatDate }) => {
  const days = Array.isArray(detail?.daily_staffing?.days) ? detail.daily_staffing.days : []
  const total = detail?.daily_staffing?.staffing_summary?.total_person_days
  const roundLabel = detail?.so_thu_tu_dot ? `Đợt ${detail.so_thu_tu_dot}` : 'Đợt này'
  const place = [detail?.building_name, detail?.system_type_name, roundLabel].filter(Boolean).join(' · ')

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Ngày công</h3>
        {place ? <span style={{ color: 'rgba(0,0,0,0.45)' }}>{place}</span> : null}
        {days.length > 0 ? (
          <Tag color="blue">{formatPersonDaysNumber(total)} ngày công</Tag>
        ) : null}
      </div>
      {days.length > 0 ? (
        <Table
          size="small"
          pagination={false}
          rowKey="work_date"
          dataSource={days}
          columns={[
            {
              title: 'Ngày',
              dataIndex: 'work_date',
              width: 130,
              render: (value) => formatDate(value),
            },
            {
              title: 'Nhân sự',
              dataIndex: 'assignments',
              render: (assignments) => {
                const people = Array.isArray(assignments) ? assignments : []
                if (!people.length) return '-'
                return (
                  <Space wrap size={[4, 4]}>
                    {people.map((person) => (
                      <Tag key={`${person.user_id}-${person.shift || 'full'}`}>
                        {formatNameWithShift(person.name, person.shift)}
                      </Tag>
                    ))}
                  </Space>
                )
              },
            },
            {
              title: 'Ngày công',
              dataIndex: 'person_days',
              width: 110,
              align: 'right',
              render: (value) => formatPersonDaysNumber(value),
            },
          ]}
        />
      ) : (
        <Card>
          <span style={{ color: '#999' }}>Chưa có lịch ngày công cho đợt này</span>
        </Card>
      )}
    </div>
  )
}

const recordMatchesContract = (record, period) => {
  if (!period) return true
  const date = record?.ngay_thuc_hien ? dayjs(record.ngay_thuc_hien).startOf('day') : null
  if (!date?.isValid()) return false
  if (period.start && date.isBefore(period.start, 'day')) return false
  if (period.end && date.isAfter(period.end, 'day')) return false
  return true
}

const MaintenanceHistory = () => {
  const navigate = useNavigate()
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const user = useAuthStore((state) => state.user)
  const { canDelete } = useModulePermission('maintenance_history')
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  
  const [loading, setLoading] = useState(false)
  const [historyList, setHistoryList] = useState([])
  const [contractSchedules, setContractSchedules] = useState([])
  const [selectedContractKey, setSelectedContractKey] = useState(null)
  const [historyDetail, setHistoryDetail] = useState(null)
  const [statistics, setStatistics] = useState({
    total: 0,
    on_time: 0,
    late: 0,
    early: 0,
    avg_delay: 0,
  })
  const [buildings, setBuildings] = useState([])
  const [zones, setZones] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [users, setUsers] = useState([])
  const [detailModalVisible, setDetailModalVisible] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const statisticsCacheRef = useRef({ key: null, fetchedAt: 0, data: null })
  const statisticsInflightRef = useRef(null)
  const detailCacheRef = useRef({})
  const detailInflightRef = useRef({})
  const historyRequestRef = useRef(0)
  const [initialDataLoaded, setInitialDataLoaded] = useState(false)
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 10,
  })
  const [totalCount, setTotalCount] = useState(0)
  const [filterVisible, setFilterVisible] = useState(false)
  const zonesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const systemTypesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const usersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const zonesInflightRef = useRef(null)
  const buildingsInflightRef = useRef(null)
  const systemTypesInflightRef = useRef(null)
  const usersInflightRef = useRef(null)
  const [filters, setFilters] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const buildingRaw = parseInt(params.get('building_id'), 10)
    const dotRaw = parseInt(params.get('so_thu_tu_dot'), 10)
    return {
      category_id: null,
      zone_id: null,
      building_id: Number.isFinite(buildingRaw) ? buildingRaw : null,
      system_type_id: null,
      trang_thai: null,
      so_thu_tu_dot: Number.isFinite(dotRaw) ? dotRaw : null,
      leader_id: null,
      start_date: null,
      end_date: null,
      search: params.get('search') || '',
    }
  })
  
  // Fetch buildings tree for category/zone/building filtering
  const { buildingsTree } = useBuildingsTree()
  const { systemTypes: hookSystemTypes } = useSystemTypes()

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchStatistics()
      setInitialDataLoaded(true)
      window.setTimeout(() => {
        fetchZones()
        fetchBuildings()
        fetchSystemTypes()
        fetchUsers()
      }, 50)
    }, 0)

    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!initialDataLoaded) return
    setPagination(prev => ({ ...prev, current: 1 }))
    fetchHistory()
  }, [filters, initialDataLoaded])

  useEffect(() => {
    if (Array.isArray(hookSystemTypes) && hookSystemTypes.length && !systemTypes.length) {
      setSystemTypes(hookSystemTypes)
    }
  }, [hookSystemTypes, systemTypes.length])

  useEffect(() => {
    if (id) {
      fetchHistoryDetail(id).then(() => {
        setDetailModalVisible(true)
      })
    } else {
      // Nếu không có id trong URL, đóng modal nếu đang mở
      if (detailModalVisible && !historyDetail) {
        setDetailModalVisible(false)
      }
    }
  }, [id])

  // Deep-link FAB: ?building_id=&so_thu_tu_dot= → lọc danh sách
  useEffect(() => {
    const buildingRaw = parseInt(searchParams.get('building_id'), 10)
    const dotRaw = parseInt(searchParams.get('so_thu_tu_dot'), 10)
    const searchQ = searchParams.get('search') || ''
    setFilters((prev) => {
      const next = { ...prev }
      let changed = false
      if (searchParams.has('building_id')) {
        const v = Number.isFinite(buildingRaw) ? buildingRaw : null
        if (next.building_id !== v) {
          next.building_id = v
          changed = true
        }
      }
      if (searchParams.has('so_thu_tu_dot')) {
        const v = Number.isFinite(dotRaw) ? dotRaw : null
        if (next.so_thu_tu_dot !== v) {
          next.so_thu_tu_dot = v
          changed = true
        }
      }
      if (searchParams.has('search') && next.search !== searchQ) {
        next.search = searchQ
        changed = true
      }
      return changed ? next : prev
    })
  }, [searchParams])

  // Build filter params shared between fetchHistory and fetchAllForExport
  const buildHistoryParams = () => {
    const params = { cache_ttl: 60 }
    if (filters.category_id && filters.category_id !== 'all') params.category_id = filters.category_id
    if (filters.zone_id && filters.zone_id !== 'all') params.zone_id = filters.zone_id
    if (filters.building_id && filters.building_id !== 'all') params.building_id = filters.building_id
    if (filters.system_type_id && filters.system_type_id !== 'all') params.system_type_id = filters.system_type_id
    if (filters.trang_thai) params.trang_thai = filters.trang_thai
    if (filters.so_thu_tu_dot && filters.so_thu_tu_dot !== 'all') params.so_thu_tu_dot = filters.so_thu_tu_dot
    if (filters.leader_id) params.leader_id = filters.leader_id
    if (filters.start_date) params.start_date = filters.start_date.format('YYYY-MM-DD')
    if (filters.end_date) params.end_date = filters.end_date.format('YYYY-MM-DD')
    if (filters.search) params.search = filters.search
    return params
  }

  // Load every page for the selected building so the timeline can show all rounds.
  const fetchHistory = async () => {
    const params = buildHistoryParams()
    const requestId = ++historyRequestRef.current
    if (!params.building_id) {
      setHistoryList([])
      setTotalCount(0)
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      setHistoryList([])
      setTotalCount(0)
      let allData = []
      let page = 1
      let hasMore = true
      while (hasMore) {
        const response = await api.get('/maintenance/history/', {
          params: { ...params, page, page_size: 100 },
        })
        if (requestId !== historyRequestRef.current) return
        const responseData = response.data
        let results = []
        if (Array.isArray(responseData)) {
          results = responseData
          hasMore = false
        } else if (responseData?.results) {
          results = responseData.results
          hasMore = !!responseData.next
          page += 1
        } else {
          hasMore = false
        }
        allData = [...allData, ...results]
        if (page > 200 || results.length === 0) break
      }
      if (requestId !== historyRequestRef.current) return
      setHistoryList(allData)
      setTotalCount(allData.length)
    } catch (error) {
      if (requestId !== historyRequestRef.current) return
      message.error('Lỗi khi tải lịch sử bảo trì')
      console.error(error)
      setHistoryList([])
      setTotalCount(0)
    } finally {
      if (requestId === historyRequestRef.current) setLoading(false)
    }
  }

  // Fetch ALL pages — only used for export (explicit user action)
  const fetchAllForExport = async () => {
    const params = buildHistoryParams()
    let allData = []
    let page = 1
    let hasMore = true
    while (hasMore) {
      const response = await api.get('/maintenance/history/', { params: { ...params, page, page_size: 100 } })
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

  const fetchStatistics = async () => {
    const cacheKey = 'maintenance-history-statistics'
    const nowMs = Date.now()
    const ttlMs = 30 * 1000
    const cached = statisticsCacheRef.current
    if (cached?.key === cacheKey && nowMs - (cached.fetchedAt || 0) < ttlMs && cached.data) {
      setStatistics(cached.data)
      return cached.data
    }

    if (statisticsInflightRef.current?.key === cacheKey) {
      return statisticsInflightRef.current.promise
    }

    try {
      const promise = api.get('/maintenance/history/statistics/', {
        params: { cache_ttl: 30 } // Cache 30s ở backend
      }).then((response) => {
        const data = getResponseData(response) || {}
        const normalized = { ...data, fetchedAt: Date.now(), data }
        statisticsCacheRef.current = { key: cacheKey, fetchedAt: Date.now(), data: normalized }
        setStatistics(normalized)
        return normalized
      })

      statisticsInflightRef.current = { key: cacheKey, promise }
      return await promise
    } catch (error) {
      console.error('Error fetching statistics:', error)
      return statistics
    } finally {
      if (statisticsInflightRef.current?.key === cacheKey) {
        statisticsInflightRef.current = null
      }
    }
  }

  const fetchHistoryDetail = async (historyId) => {
    const cacheKey = String(historyId)
    const cached = detailCacheRef.current[cacheKey]
    if (cached?.daily_staffing) {
      setHistoryDetail(cached)
      return cached
    }

    if (detailInflightRef.current[cacheKey]) {
      return detailInflightRef.current[cacheKey]
    }

    try {
      setLoading(true)
      const promise = api.get(`/maintenance/history/${historyId}/`).then((response) => {
        const data = response.data
        detailCacheRef.current[cacheKey] = data
        setHistoryDetail(data)
        return data
      })
      detailInflightRef.current[cacheKey] = promise
      return await promise
    } catch (error) {
      message.error('Lỗi khi tải chi tiết lịch sử')
      console.error('Error fetching history detail:', error)
      setHistoryDetail(null)
    } finally {
      setLoading(false)
      delete detailInflightRef.current[cacheKey]
    }
  }

  const fetchZones = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = zonesCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setZones(cached.data)
      return cached.data
    }
    if (zonesInflightRef.current) return zonesInflightRef.current

    if (Array.isArray(buildingsTree) && buildingsTree.length) {
      const normalized = (MaintenanceUtils.getZones(buildingsTree) || []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
      zonesCacheRef.current = { fetchedAt: Date.now(), data: normalized }
      setZones(normalized)
      return normalized
    }

    try {
      const promise = api.get('/buildings?building_type=zone', { params: { cache_ttl: 300 } }).then((response) => {
        const list = getResponseData(response) || []
        const normalized = (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
        zonesCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setZones(normalized)
        return normalized
      })
      zonesInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching zones:', error)
      setZones([])
      return []
    } finally {
      zonesInflightRef.current = null
    }
  }

  const fetchBuildings = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = buildingsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setBuildings(cached.data)
      return cached.data
    }
    if (buildingsInflightRef.current) return buildingsInflightRef.current

    if (Array.isArray(buildingsTree) && buildingsTree.length) {
      const categories = MaintenanceUtils.getCategories(buildingsTree) || []
      const normalized = categories
        .flatMap((category) => MaintenanceUtils.getBuildingsByCategory(buildingsTree, category.id))
        .slice()
        .sort((a, b) => (a.id || 0) - (b.id || 0))
      buildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
      setBuildings(normalized)
      return normalized
    }

    try {
      const promise = api.get('/buildings?building_type=building', { params: { cache_ttl: 300 } }).then((response) => {
        const list = getResponseData(response) || []
        const normalized = (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
        buildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setBuildings(normalized)
        return normalized
      })
      buildingsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
      return []
    } finally {
      buildingsInflightRef.current = null
    }
  }

  const fetchSystemTypes = async () => {
    const nowMs = Date.now()
    const ttlMs = 15 * 60 * 1000
    const cached = systemTypesCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setSystemTypes(cached.data)
      return cached.data
    }
    if (systemTypesInflightRef.current) return systemTypesInflightRef.current

    try {
      const promise = api.get('/system-types', { params: { cache_ttl: 300 } }).then((response) => {
        const normalized = getResponseData(response) || []
        systemTypesCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setSystemTypes(normalized)
        return normalized
      })
      systemTypesInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
      return []
    } finally {
      systemTypesInflightRef.current = null
    }
  }

  const fetchUsers = async () => {
    const nowMs = Date.now()
    const ttlMs = 5 * 60 * 1000
    const cached = usersCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setUsers(cached.data)
      return cached.data
    }
    if (usersInflightRef.current) return usersInflightRef.current

    try {
      const promise = api.get('/users', { params: { role: 'technician', status: 'active', cache_ttl: 300 } }).then((response) => {
        const normalized = filterTechnicianUsers(getResponseData(response) || [])
        usersCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setUsers(normalized)
        return normalized
      })
      usersInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
      return []
    } finally {
      usersInflightRef.current = null
    }
  }

  const handleFilterChange = (key, value) => {
    setFilters((prev) => {
      const newFilters = { ...prev, [key]: value }
      
      // Cascading filter logic: Category -> Zone -> Building
      if (key === 'category_id') {
        // When category changes, reset zone and building
        newFilters.zone_id = null
        newFilters.building_id = null
      } else if (key === 'zone_id') {
        // When zone changes, reset building
        newFilters.building_id = null
      }
      
      return newFilters
    })
    // Reset pagination về trang 1 khi filter thay đổi
    setPagination(prev => ({ ...prev, current: 1 }))
  }

  const handleReset = () => {
    setFilters({
      category_id: null,
      zone_id: null,
      building_id: null,
      system_type_id: null,
      trang_thai: null,
      so_thu_tu_dot: null,
      leader_id: null,
      start_date: null,
      end_date: null,
      search: '',
    })
    // Reset pagination về trang 1 khi reset filters
    setPagination({ current: 1, pageSize: 10 })
  }

  const handleViewDetail = async (record) => {
    // Fetch detail trực tiếp từ record.id
    await fetchHistoryDetail(record.id)
    setDetailModalVisible(true)
    // Navigate để cập nhật URL
    navigate(`/maintenance/history/${record.id}`)
  }

  const handleCloseDetail = () => {
    setDetailModalVisible(false)
    navigate('/maintenance/history')
    setHistoryDetail(null)
  }

  const handleDelete = async (historyId) => {
    try {
      await api.delete(`/maintenance/history/${historyId}/`)
      message.success('Xóa lịch sử bảo trì thành công')
      fetchHistory()
      fetchStatistics()
    } catch (error) {
      console.error('Delete error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Lỗi khi xóa lịch sử bảo trì'
      message.error(errorMessage)
    }
  }

  const getStatusColor = (status) => {
    const colors = {
      on_time: 'success',
      late: 'error',
      early: 'warning',
    }
    return colors[status] || 'default'
  }

  const getStatusLabel = (status) => {
    const labels = {
      on_time: 'Đúng hạn',
      late: 'Trễ',
      early: 'Sớm',
    }
    return labels[status] || status
  }

  /** Trạng thái công việc định kỳ (PersonnelTask.status) -> tiếng Việt */
  const getWorkStatusLabel = (status) => {
    const labels = {
      active: 'Đang thực hiện',
      in_progress: 'Đang thực hiện',
      pending: 'Chờ thực hiện',
      completed: 'Hoàn thành',
      cancelled: 'Đã hủy',
    }
    return labels[status] || status || '-'
  }

  const getWorkStatusColor = (status) => {
    const colors = {
      active: 'processing',
      in_progress: 'processing',
      pending: 'default',
      completed: 'success',
      cancelled: 'error',
    }
    return colors[status] || 'default'
  }

  const formatDate = (dateStr) => {
    if (!dateStr) return '-'
    return dayjs(dateStr).format('DD/MM/YYYY')
  }

  const formatDateTime = (dateStr) => {
    if (!dateStr) return '-'
    return dayjs(dateStr).format('DD/MM/YYYY HH:mm')
  }

  // Get filtered zones based on selected category
  const filteredZones = useMemo(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) {
      // Fallback to fetched zones if buildingsTree is not available
      return zones
    }
    if (filters.category_id) {
      // If category is selected, show only zones from that category
      return MaintenanceUtils.getZonesByCategory(buildingsTree, filters.category_id)
    }
    // If no category selected, show all zones from buildingsTree
    const allZonesFromTree = MaintenanceUtils.getZones(buildingsTree)
    return allZonesFromTree.length > 0 ? allZonesFromTree : zones
  }, [buildingsTree, filters.category_id, zones])

  // Get filtered buildings based on selected category and zone
  const filteredBuildings = useMemo(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) {
      // Fallback to fetched buildings if buildingsTree is not available
      return buildings
    }
    if (filters.zone_id) {
      // If zone is selected, get buildings from that zone
      return MaintenanceUtils.getBuildingsByZone(buildingsTree, filters.zone_id)
    } else if (filters.category_id) {
      // If only category is selected, get all buildings from that category
      return MaintenanceUtils.getBuildingsByCategory(buildingsTree, filters.category_id)
    }
    // If no filter selected, show all buildings from buildingsTree
    // We can get all buildings by flattening the tree, but for now use buildings state as fallback
    return buildings
  }, [buildingsTree, filters.category_id, filters.zone_id, buildings])

  // Get categories list
  const categoriesList = useMemo(() => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) {
      return []
    }
    return MaintenanceUtils.getCategories(buildingsTree)
  }, [buildingsTree])

  const buildingSelected = Boolean(filters.building_id && filters.building_id !== 'all')

  const buildingSource = useMemo(() => {
    const categoryFiltered = filters.category_id && filters.category_id !== 'all'
    const zoneFiltered = filters.zone_id && filters.zone_id !== 'all'
    if (categoryFiltered || zoneFiltered) return filteredBuildings
    const fromTree = flattenBuildingsFromTree(buildingsTree)
    return fromTree.length ? fromTree : filteredBuildings
  }, [filters.category_id, filters.zone_id, filteredBuildings, buildingsTree])

  const buildingOptions = useMemo(() => {
    const options = buildingSource.map((building) => ({ value: building.id, label: building.name }))
    if (buildingSelected && !options.some((option) => option.value === filters.building_id)) {
      options.unshift({
        value: filters.building_id,
        label: historyList[0]?.building_name || `Công trình #${filters.building_id}`,
      })
    }
    return options
  }, [buildingSource, buildingSelected, filters.building_id, historyList])

  useEffect(() => {
    if (!buildingSelected) {
      setContractSchedules([])
      return
    }
    let cancelled = false
    api.get('/maintenance/schedules/', {
      params: { building: filters.building_id, page_size: 200, cache_ttl: 60 },
    }).then((response) => {
      if (cancelled) return
      const items = getResponseData(response)
      setContractSchedules(Array.isArray(items) ? items : [])
    }).catch(() => {
      if (!cancelled) setContractSchedules([])
    })
    return () => {
      cancelled = true
    }
  }, [buildingSelected, filters.building_id])

  const contractPeriods = useMemo(() => {
    const today = dayjs().startOf('day')
    const map = new Map()
    contractSchedules.forEach((schedule) => {
      const start = MaintenanceUtils.getMaintenanceContractStartDate(schedule)
      const end = MaintenanceUtils.getMaintenanceContractEndDate(schedule)
      const label = MaintenanceUtils.formatMaintenanceContractPeriod(schedule)
      if (!label || label === '—') return
      const key = `${start ? start.format('YYYY-MM-DD') : ''}|${end ? end.format('YYYY-MM-DD') : ''}`
      const isCurrent = Boolean(start && end)
        ? !today.isBefore(start, 'day') && !today.isAfter(end, 'day')
        : !MaintenanceUtils.isMaintenanceContractExpired(schedule, today)
      const existing = map.get(key)
      if (!existing) {
        map.set(key, { key, label, start, end, isCurrent, startValue: start?.valueOf() || 0 })
      } else if (isCurrent) {
        existing.isCurrent = true
      }
    })
    return [...map.values()].sort((a, b) => b.startValue - a.startValue)
  }, [contractSchedules])

  useEffect(() => {
    if (!contractPeriods.length) {
      setSelectedContractKey(null)
      return
    }
    setSelectedContractKey((prev) => {
      if (prev && contractPeriods.some((period) => period.key === prev)) return prev
      const current = contractPeriods.find((period) => period.isCurrent) || contractPeriods[0]
      return current.key
    })
  }, [contractPeriods])

  const selectedContract = contractPeriods.find((period) => period.key === selectedContractKey) || null

  const visibleHistory = useMemo(() => {
    if (contractPeriods.length > 0 && !selectedContract) return []
    return historyList.filter((record) => recordMatchesContract(record, selectedContract))
  }, [historyList, selectedContract, contractPeriods.length])

  const groupedSystems = useMemo(() => groupHistoryBySystem(visibleHistory), [visibleHistory])

  const pagedSystems = useMemo(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    return groupedSystems.slice(start, start + pagination.pageSize)
  }, [groupedSystems, pagination.current, pagination.pageSize])

  useEffect(() => {
    setPagination((prev) => (prev.current === 1 ? prev : { ...prev, current: 1 }))
  }, [selectedContractKey])

  const selectedBuildingLabel = useMemo(() => {
    if (!buildingSelected) return { name: '', zone: '' }
    const match = buildingOptions.find((option) => option.value === filters.building_id)
    return {
      name: match?.label || historyList[0]?.building_name || 'Công trình',
      zone: historyList.find((item) => item.zone_name)?.zone_name || '',
    }
  }, [buildingSelected, buildingOptions, filters.building_id, historyList])

  useEffect(() => {
    if (!buildingSelected) return
    const pageCount = Math.max(1, Math.ceil(groupedSystems.length / pagination.pageSize) || 1)
    if (pagination.current > pageCount) {
      setPagination((prev) => ({ ...prev, current: pageCount }))
    }
  }, [buildingSelected, groupedSystems.length, pagination.pageSize, pagination.current])

  // Export functions
  const handleExportExcel = async () => {
    try {
      setExportLoading(true)
      const exportData = (await fetchAllForExport()).filter((record) => recordMatchesContract(record, selectedContract))
      if (!exportData.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      
      const headers = [
        'Ngày thực hiện',
        'Ngày kết thúc',
        'Khu vực',
        'Công trình',
        'Hệ thống',
        'Đợt',
        'Người phụ trách',
        'Nhân viên',
        'Ngày dự kiến',
      ]

      const rows = exportData.map(item => [
        formatDate(item.ngay_thuc_hien),
        formatDate(item.ngay_ket_thuc) || '',
        item.zone_name || '',
        item.building_name || '',
        item.system_type_name || '',
        item.so_thu_tu_dot ? `Đợt ${item.so_thu_tu_dot}` : '',
        item.leader_name || '',
        item.personnel_list && item.personnel_list.length > 0
          ? item.personnel_list.map(p => p.user_name).join(', ')
          : '',
        formatDate(item.ngay_du_kien) || '',
      ])

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BÁO CÁO LỊCH SỬ BẢO TRÌ"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `LichSu_BaoTri_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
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
    setExportLoading(true)
    let exportData = []
    try {
      exportData = (await fetchAllForExport()).filter((record) => recordMatchesContract(record, selectedContract))
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
      setExportLoading(false)
      return
    }
    if (!exportData.length) {
      message.warning('Không có dữ liệu để xuất')
      setExportLoading(false)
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
      title: 'BÁO CÁO LỊCH SỬ BẢO TRÌ',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Báo cáo Lịch Sử Bảo Trì</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(!!logoHtml)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          table { width: 100%; border-collapse: collapse; margin-top: 0; font-size: 11px; table-layout: auto; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; white-space: nowrap; }
          th { background-color: #667eea; color: white; }
          td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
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
              <th>Ngày thực hiện</th>
              <th>Ngày kết thúc</th>
              <th>Khu vực</th>
              <th>Công trình</th>
              <th>Hệ thống</th>
              <th>Đợt</th>
              <th>Người phụ trách</th>
              <th>Nhân viên</th>
            </tr>
          </thead>
          <tbody>
            ${exportData.map((item, index) => `
              <tr>
                <td>${index + 1}</td>
                <td>${formatDate(item.ngay_thuc_hien)}</td>
                <td>${formatDate(item.ngay_ket_thuc) || '-'}</td>
                <td>${item.zone_name || '-'}</td>
                <td>${item.building_name || '-'}</td>
                <td>${item.system_type_name || '-'}</td>
                <td>${item.so_thu_tu_dot ? `Đợt ${item.so_thu_tu_dot}` : '-'}</td>
                <td>${item.leader_name || '-'}</td>
                <td>${item.personnel_list && item.personnel_list.length > 0
                  ? item.personnel_list.map(p => p.user_name).join(', ')
                  : '-'}</td>
              </tr>
            `).join('')}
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
    message.success('Đang mở cửa sổ in PDF...')
    setExportLoading(false)
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const tabBarExtraContent = (
    <Space size="small">
      <Button
        icon={<PrinterOutlined />}
        onClick={handlePrint}
        loading={exportLoading}
        className="page-pill-btn page-pill-btn-export btn-ripple"
      >
        In
      </Button>
      <Button
        icon={<FileExcelOutlined />}
        onClick={handleExportExcel}
        loading={exportLoading}
        className="page-pill-btn page-pill-btn-export btn-ripple"
      >
        Xuất Excel
      </Button>
      <Button
        icon={<FilePdfOutlined />}
        onClick={handleExportPDF}
        loading={exportLoading}
        className="page-pill-btn page-pill-btn-export btn-ripple"
      >
        Xuất PDF
      </Button>
    </Space>
  )

  const activeHistoryFilterCount = [
    filters.start_date,
    filters.end_date,
    filters.category_id && filters.category_id !== 'all' ? filters.category_id : null,
    filters.zone_id && filters.zone_id !== 'all' ? filters.zone_id : null,
    filters.building_id && filters.building_id !== 'all' ? filters.building_id : null,
    filters.system_type_id && filters.system_type_id !== 'all' ? filters.system_type_id : null,
    filters.so_thu_tu_dot && filters.so_thu_tu_dot !== 'all' ? filters.so_thu_tu_dot : null,
    filters.trang_thai,
  ].filter(Boolean).length

  const renderHistoryTimeline = () => (
    <div className="history-tl-wrap">
      <div className="history-tl-picker-row">
        <div className="history-tl-picker history-tl-picker--building">
          <span className="history-tl-picker-label">Công trình</span>
          <Select
            className="history-tl-building-select"
            style={{ width: '100%' }}
            placeholder="Chọn công trình để xem lịch sử"
            allowClear
            showSearch
            optionFilterProp="label"
            value={buildingSelected ? filters.building_id : undefined}
            onChange={(value) => handleFilterChange('building_id', value ?? null)}
            options={buildingOptions}
          />
        </div>
        {buildingSelected && contractPeriods.length > 0 ? (
          <div className="history-tl-picker">
            <span className="history-tl-picker-label">Kỳ hợp đồng</span>
            <Select
              className="history-tl-contract-select"
              value={selectedContractKey || undefined}
              onChange={setSelectedContractKey}
              options={contractPeriods.map((period) => ({
                value: period.key,
                label: period.isCurrent ? `${period.label} (Hiện tại)` : period.label,
              }))}
            />
          </div>
        ) : null}
      </div>
      {!buildingSelected ? (
        <Empty
          description="Chọn công trình để xem lịch sử theo từng hệ"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (loading && historyList.length === 0) || (contractPeriods.length > 0 && !selectedContract) ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin />
        </div>
      ) : groupedSystems.length === 0 ? (
        <Empty
          description={
            historyList.length > 0
              ? 'Kỳ hợp đồng này chưa có lịch sử bảo trì'
              : 'Công trình này chưa có lịch sử bảo trì'
          }
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <Spin spinning={loading}>
          <HistoryBuildingTimeline
            systems={pagedSystems}
            buildingName={selectedBuildingLabel.name}
            zoneName={selectedBuildingLabel.zone}
            taskCount={visibleHistory.length}
            systemCount={groupedSystems.length}
            layout={isMobile ? 'vertical' : 'horizontal'}
            canDelete={canDelete}
            onView={handleViewDetail}
            onDelete={handleDelete}
          />
          <HistorySystemPager
            current={pagination.current}
            pageSize={pagination.pageSize}
            total={groupedSystems.length}
            compact={isMobile}
            onPageChange={(page) => setPagination((prev) => ({ ...prev, current: page }))}
            onPageSizeChange={(size) => setPagination({ current: 1, pageSize: size })}
          />
        </Spin>
      )}
    </div>
  )

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs
          className="equipment-tabs maintenance-history-tabs maintenance-history-page-tabs"
          defaultActiveKey="history"
          tabBarExtraContent={tabBarExtraContent}
          items={[
            {
              key: 'history',
              label: (
                <div className="maintenance-history-tab-bar-left">
                  <div className="equipment-tab-btn maintenance-history-tab-btn-main btn-ripple">
                    <CalendarOutlined />
                    <span>Lịch sử bảo trì</span>
                    <Badge count={buildingSelected ? visibleHistory.length : totalCount} overflowCount={999999} style={{ backgroundColor: '#1890ff' }} />
                  </div>
                  <Button
                    icon={<FilterOutlined />}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setFilterVisible(!filterVisible)
                    }}
                    className={`equipment-tab-btn equipment-tab-btn-filter btn-ripple page-pill-btn${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                  >
                    Bộ lọc
                  </Button>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      fetchHistory(true)
                    }}
                    className="equipment-tab-btn page-pill-btn page-pill-btn-reload btn-ripple"
                  >
                    Làm mới
                  </Button>
                </div>
              ),
              children: (
                isMobile ? (
                  <>
                    <div className="mnt-m-toolbar">
                      <div className="mnt-m-toolbar-row">
                        <Badge count={activeHistoryFilterCount} size="small" offset={[-4, 4]}>
                          <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                            Lọc
                          </Button>
                        </Badge>
                        <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                          <Button icon={<ReloadOutlined />} onClick={() => fetchHistory(true)} />
                        </div>
                      </div>
                    </div>

                    <MaintenanceFilterDrawer
                      open={filterOpen}
                      onClose={() => setFilterOpen(false)}
                      activeCount={activeHistoryFilterCount}
                      onClear={handleReset}
                    >
                      <div className="mnt-m-filter-field">
                        <label>Khoảng ngày</label>
                        <RangePicker
                          style={{ width: '100%' }}
                          placeholder={['Từ ngày', 'Đến ngày']}
                          value={filters.start_date && filters.end_date ? [filters.start_date, filters.end_date] : null}
                          onChange={(dates) => {
                            setFilters((prev) => ({
                              ...prev,
                              start_date: dates?.[0] ?? null,
                              end_date: dates?.[1] ?? null,
                            }))
                            setPagination((p) => ({ ...p, current: 1 }))
                          }}
                          format="DD/MM/YYYY"
                        />
                      </div>
                      <div className="mnt-m-filter-field">
                        <label>Danh mục</label>
                        <Select
                          style={{ width: '100%' }}
                          placeholder="Danh mục"
                          allowClear
                          value={filters.category_id || undefined}
                          onChange={(value) => handleFilterChange('category_id', value)}
                          options={[
                            { value: 'all', label: 'Tất cả' },
                            ...(categoriesList || []).map((c) => ({ value: c.id, label: c.name })),
                          ]}
                        />
                      </div>
                      <div className="mnt-m-filter-field">
                        <label>Khu vực</label>
                        <Select
                          style={{ width: '100%' }}
                          placeholder="Khu vực"
                          allowClear
                          value={filters.zone_id || undefined}
                          onChange={(value) => handleFilterChange('zone_id', value)}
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
                          placeholder="Công trình"
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          value={filters.building_id || undefined}
                          onChange={(value) => handleFilterChange('building_id', value)}
                          options={[
                            { value: 'all', label: 'Tất cả' },
                            ...filteredBuildings.map((b) => ({ value: b.id, label: b.name })),
                          ]}
                        />
                      </div>
                      <div className="mnt-m-filter-field">
                        <label>Hệ thống</label>
                        <Select
                          style={{ width: '100%' }}
                          placeholder="Hệ thống"
                          allowClear
                          value={filters.system_type_id || undefined}
                          onChange={(value) => handleFilterChange('system_type_id', value)}
                          options={[
                            { value: 'all', label: 'Tất cả' },
                            ...systemTypes.map((s) => ({ value: s.id, label: s.name })),
                          ]}
                        />
                      </div>
                      <div className="mnt-m-filter-field">
                        <label>Đợt</label>
                        <Select
                          style={{ width: '100%' }}
                          placeholder="Đợt"
                          allowClear
                          value={filters.so_thu_tu_dot || undefined}
                          onChange={(value) => handleFilterChange('so_thu_tu_dot', value)}
                          options={[
                            { value: 'all', label: 'Tất cả' },
                            ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((dot) => ({
                              value: dot,
                              label: `Đợt ${dot}`,
                            })),
                          ]}
                        />
                      </div>
                      <div className="mnt-m-filter-field">
                        <label>Trạng thái</label>
                        <Select
                          style={{ width: '100%' }}
                          placeholder="Trạng thái"
                          allowClear
                          value={filters.trang_thai || undefined}
                          onChange={(value) => handleFilterChange('trang_thai', value)}
                          options={[
                            { value: 'on_time', label: 'Đúng hạn' },
                            { value: 'late', label: 'Trễ' },
                            { value: 'early', label: 'Sớm' },
                          ]}
                        />
                      </div>
                    </MaintenanceFilterDrawer>

                    {renderHistoryTimeline()}
                  </>
                ) : (

                <>
      <div>
        {filterVisible && (
        <Card 
          size="small"
          className="fade-in glass"
          style={{ 
            marginBottom: 16,
            borderRadius: 12,
            boxShadow: 'none',
            backgroundColor: '#f5f5f5',
          }}
        >
        <Row gutter={[12, 12]} align="middle" wrap={false}>
          {/* Từ ngày - Đến ngày */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <RangePicker
              style={{ width: '100%' }}
              placeholder={['Từ ngày', 'Đến ngày']}
              value={filters.start_date && filters.end_date ? [filters.start_date, filters.end_date] : null}
              onChange={(dates) => {
                if (dates && dates.length === 2) {
                  const [startDate, endDate] = dates
                  if (startDate && endDate && startDate.isAfter(endDate)) {
                    message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                    return
                  }
                }
                setFilters((prev) => ({
                  ...prev,
                  start_date: dates?.[0] ?? null,
                  end_date: dates?.[1] ?? null,
                }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
              disabledDate={(current) => {
                if (!filters.start_date && !filters.end_date) return false
                if (filters.start_date && !filters.end_date) {
                  return current && current.isBefore(filters.start_date, 'day')
                }
                if (filters.end_date && !filters.start_date) {
                  return current && current.isAfter(filters.end_date, 'day')
                }
                return false
              }}
              format="DD/MM/YYYY"
              size="small"
            />
          </Col>
          {/* Danh mục */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Danh mục"
              allowClear
              value={filters.category_id || undefined}
              onChange={(value) => handleFilterChange('category_id', value)}
              size="small"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
              {categoriesList.map((category) => (
                <Select.Option key={category.id} value={category.id} label={category.name}>
                  {category.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          {/* Khu vực */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Khu vực"
              allowClear
              value={filters.zone_id || undefined}
              onChange={(value) => handleFilterChange('zone_id', value)}
              size="small"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
              {filteredZones.map((zone) => (
                <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                  {zone.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          {/* Công trình */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Công trình"
              allowClear
              value={filters.building_id || undefined}
              onChange={(value) => handleFilterChange('building_id', value)}
              size="small"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
              {filteredBuildings.map((building) => (
                <Select.Option key={building.id} value={building.id} label={building.name}>
                  {building.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          {/* Hệ thống */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Hệ thống"
              allowClear
              value={filters.system_type_id || undefined}
              onChange={(value) => handleFilterChange('system_type_id', value)}
              size="small"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
              {systemTypes.map((system) => (
                <Select.Option key={system.id} value={system.id} label={system.name}>
                  {system.name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          {/* Đợt */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Đợt"
              allowClear
              value={filters.so_thu_tu_dot || undefined}
              onChange={(value) => handleFilterChange('so_thu_tu_dot', value)}
              size="small"
            >
              <Select.Option value="all">Tất cả</Select.Option>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((dot) => (
                <Select.Option key={dot} value={dot}>Đợt {dot}</Select.Option>
              ))}
            </Select>
          </Col>
          {/* Trạng thái */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Trạng thái"
              allowClear
              value={filters.trang_thai || undefined}
              onChange={(value) => handleFilterChange('trang_thai', value)}
              size="small"
            >
              <Select.Option value="on_time">Đúng hạn</Select.Option>
              <Select.Option value="late">Trễ</Select.Option>
              <Select.Option value="early">Sớm</Select.Option>
            </Select>
          </Col>
          <Col flex="0 0 auto">
            <Button icon={<ReloadOutlined />} onClick={handleReset} size="small">
              Đặt lại
            </Button>
          </Col>
        </Row>
        </Card>
        )}
      </div>

      {renderHistoryTimeline()}
                </>
                )
              ),
            },
          ]}
        />
      </Card>

      {/* Detail Drawer — đồng bộ kiểu thao tác với trang Sửa chữa */}
      <Drawer
        className="mnt-form-drawer"
        title="Chi tiết Lịch Sử Bảo Trì"
        open={detailModalVisible}
        onClose={handleCloseDetail}
        width={isMobile ? '100%' : 'min(1000px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={handleCloseDetail} block={isMobile}>
              Đóng
            </Button>
          </Space>
        }
      >
        {loading && !historyDetail ? (
          <div style={{ textAlign: 'center', padding: '40px' }}>
            <Spin size="large" />
            <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
          </div>
        ) : historyDetail ? (
          <div>
            <Descriptions bordered column={isMobile ? 1 : 2} size={isMobile ? 'small' : 'default'} style={{ marginBottom: 24 }}>
              <Descriptions.Item label="Ngày phân công">
                {historyDetail.created_at ? formatDateTime(historyDetail.created_at) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Khu vực">
                <Space>
                  <EnvironmentOutlined />
                  {historyDetail.zone_name || '-'}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="Công trình">
                <Space>
                  <HomeOutlined />
                  {historyDetail.building_name}
                  {historyDetail.building_responsible_user && (
                    <Tag color="default">({historyDetail.building_responsible_user})</Tag>
                  )}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="Loại thực hiện">
                <Tag color="processing">{historyDetail.work_type_display || 'Bảo trì'}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Hệ thống">
                <Space>
                  <ToolOutlined />
                  {historyDetail.system_type_name || '-'}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="Đợt">
                {historyDetail.so_thu_tu_dot ? (
                  <Tag color="blue">Đợt {historyDetail.so_thu_tu_dot}</Tag>
                ) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày thực hiện">
                {formatDate(historyDetail.ngay_thuc_hien) || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày kết thúc">
                {formatDate(historyDetail.ngay_ket_thuc) || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Người phụ trách">
                {historyDetail.leader_name ? (
                  <Space>
                    <Avatar icon={<UserOutlined />} />
                    <span>{historyDetail.leader_name}</span>
                  </Space>
                ) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                <Tag color={getWorkStatusColor(historyDetail.status)}>
                  {getWorkStatusLabel(historyDetail.status)}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Nhân viên" span={2}>
                {historyDetail.personnel_list && historyDetail.personnel_list.length > 0 ? (
                  <Space wrap>
                    {historyDetail.personnel_list.map((person, index) => (
                      <Tag key={index} color="default">
                        {person.user_name}
                      </Tag>
                    ))}
                  </Space>
                ) : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Mô tả" span={2}>
                {historyDetail.work_description ? (
                  <div style={{ 
                    whiteSpace: 'pre-wrap', 
                    wordBreak: 'break-word',
                    padding: '12px',
                    background: '#f5f5f5',
                    borderRadius: '4px',
                    lineHeight: '1.6',
                    minHeight: '60px',
                    maxHeight: '200px',
                    overflowY: 'auto'
                  }}>
                    {historyDetail.work_description}
                  </div>
                ) : (
                  <span style={{ color: '#999' }}>Chưa có mô tả</span>
                )}
              </Descriptions.Item>
            </Descriptions>

            <HistoryWorkdayList detail={historyDetail} formatDate={formatDate} />

            {/* Đề xuất Section */}
            <div style={{ marginBottom: 24 }}>
              <h3 style={{ marginBottom: 12, fontSize: 16, fontWeight: 600 }}>Đề xuất</h3>
              <Card>
                {historyDetail.phuong_an_khac_phuc ? (
                  <div style={{ 
                    whiteSpace: 'pre-wrap', 
                    wordBreak: 'break-word',
                    lineHeight: '1.6',
                    minHeight: '60px'
                  }}>
                    {historyDetail.phuong_an_khac_phuc}
                  </div>
                ) : (
                  <span style={{ color: '#999' }}>Chưa có đề xuất</span>
                )}
              </Card>
            </div>

            {historyDetail.checklist && historyDetail.checklist.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3>Checklist</h3>
                <Card>
                  {historyDetail.checklist.map((item, index) => (
                    <div key={index} style={{ marginBottom: 8 }}>
                      <Checkbox checked={item.checked} disabled>
                        {item.item}
                      </Checkbox>
                    </div>
                  ))}
                </Card>
              </div>
            )}

            {historyDetail.files && historyDetail.files.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3>File đính kèm</h3>
                <Card>
                  <Space direction="vertical" style={{ width: '100%' }}>
                    {historyDetail.files.map((file, index) => (
                      <Space key={index}>
                        <DownloadOutlined />
                        <a href={file.url} target="_blank" rel="noopener noreferrer">
                          {file.name}
                        </a>
                        <span style={{ color: '#999', fontSize: 12 }}>
                          {file.uploaded_at ? formatDateTime(file.uploaded_at) : ''}
                        </span>
                      </Space>
                    ))}
                  </Space>
                </Card>
              </div>
            )}

            {historyDetail.ghi_chu && (
              <div style={{ marginBottom: 24 }}>
                <h3>Ghi chú</h3>
                <Card>
                  <div style={{ 
                    whiteSpace: 'pre-wrap', 
                    wordBreak: 'break-word',
                    lineHeight: '1.6'
                  }}>
                    {historyDetail.ghi_chu}
                  </div>
                </Card>
              </div>
            )}

            {/* Các thông tin bổ sung */}
            {historyDetail.checklist && historyDetail.checklist.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ marginBottom: 12, fontSize: 16, fontWeight: 600 }}>Checklist</h3>
                <Card>
                  {historyDetail.checklist.map((item, index) => (
                    <div key={index} style={{ marginBottom: 8 }}>
                      <Checkbox checked={item.checked} disabled>
                        {item.item}
                      </Checkbox>
                    </div>
                  ))}
                </Card>
              </div>
            )}

            {historyDetail.files && historyDetail.files.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ marginBottom: 12, fontSize: 16, fontWeight: 600 }}>File đính kèm</h3>
                <Card>
                  <Space direction="vertical" style={{ width: '100%' }}>
                    {historyDetail.files.map((file, index) => (
                      <Space key={index}>
                        <DownloadOutlined />
                        <a href={file.url} target="_blank" rel="noopener noreferrer">
                          {file.name}
                        </a>
                        <span style={{ color: '#999', fontSize: 12 }}>
                          {file.uploaded_at ? formatDateTime(file.uploaded_at) : ''}
                        </span>
                      </Space>
                    ))}
                  </Space>
                </Card>
              </div>
            )}

            {historyDetail.ghi_chu && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ marginBottom: 12, fontSize: 16, fontWeight: 600 }}>Ghi chú</h3>
                <Card>
                  <div style={{ 
                    whiteSpace: 'pre-wrap', 
                    wordBreak: 'break-word',
                    lineHeight: '1.6'
                  }}>
                    {historyDetail.ghi_chu}
                  </div>
                </Card>
              </div>
            )}

            {historyDetail.work_logs && historyDetail.work_logs.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <h3 style={{ marginBottom: 12, fontSize: 16, fontWeight: 600 }}>Nhật ký công việc</h3>
                <Card>
                  <Space direction="vertical" style={{ width: '100%' }} size="middle">
                    {historyDetail.work_logs.map((log, index) => (
                      <Card key={index} size="small" style={{ background: '#fafafa' }}>
                        <Space direction="vertical" style={{ width: '100%' }} size="small">
                          <Space>
                            <Avatar size="small" icon={<UserOutlined />} />
                            <span style={{ fontWeight: 500 }}>{log.user_name || 'Không xác định'}</span>
                            <span style={{ color: '#999', fontSize: '12px' }}>
                              {formatDateTime(log.created_at)}
                            </span>
                          </Space>
                          <div style={{ 
                            marginLeft: 32,
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            lineHeight: '1.6'
                          }}>
                            {log.content}
                          </div>
                        </Space>
                      </Card>
                    ))}
                  </Space>
                </Card>
              </div>
            )}
          </div>
        ) : (
          <Spin />
        )}
      </Drawer>
    </div>
  )
}

export default MaintenanceHistory
