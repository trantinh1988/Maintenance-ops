import { useEffect, useState, useMemo, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Card,
  Table,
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
  Tooltip,
  Row,
  Col,
  Badge,
  Modal,
  Form,
  Checkbox,
  Upload,
  Divider,
  Statistic,
  Popconfirm,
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
  EyeOutlined,
  HomeOutlined,
  ToolOutlined,
  EnvironmentOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  UploadOutlined,
  DownloadOutlined,
  DeleteOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { useAuthStore } from '../store/authStore'
import { useBuildingsTree } from './Maintenance/hooks'
import * as MaintenanceUtils from './Maintenance/utils'

const { RangePicker } = DatePicker

const MaintenanceHistory = () => {
  const navigate = useNavigate()
  const { id } = useParams()
  const user = useAuthStore((state) => state.user)
  
  const [loading, setLoading] = useState(false)
  const [historyList, setHistoryList] = useState([])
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
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [filterVisible, setFilterVisible] = useState(false)
  const [filters, setFilters] = useState({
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
  
  // Fetch buildings tree for category/zone/building filtering
  const { buildingsTree } = useBuildingsTree()

  useEffect(() => {
    fetchZones()
    fetchBuildings()
    fetchSystemTypes()
    fetchUsers()
    fetchStatistics()
  }, [])

  useEffect(() => {
    fetchHistory()
  }, [filters])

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

  // Client-side cache cho history list
  const historyCacheRef = useRef({ data: null, timestamp: 0, ttl: 120000 }) // 2 minutes TTL

  const fetchHistory = async (force = false) => {
    try {
      const baseParams = {
        page_size: 1000, // Sử dụng LargeResultsPagination để fetch nhiều records một lần
        cache_ttl: 60, // Cache 60s ở backend
      }
      if (filters.category_id && filters.category_id !== 'all') baseParams.category_id = filters.category_id
      if (filters.zone_id && filters.zone_id !== 'all') baseParams.zone_id = filters.zone_id
      if (filters.building_id && filters.building_id !== 'all') baseParams.building_id = filters.building_id
      if (filters.system_type_id && filters.system_type_id !== 'all') baseParams.system_type_id = filters.system_type_id
      if (filters.trang_thai) baseParams.trang_thai = filters.trang_thai
      if (filters.so_thu_tu_dot && filters.so_thu_tu_dot !== 'all') baseParams.so_thu_tu_dot = filters.so_thu_tu_dot
      if (filters.leader_id) baseParams.leader_id = filters.leader_id
      if (filters.start_date) baseParams.start_date = filters.start_date.format('YYYY-MM-DD')
      if (filters.end_date) baseParams.end_date = filters.end_date.format('YYYY-MM-DD')
      if (filters.search) baseParams.search = filters.search

      // Check cache
      const cacheKey = JSON.stringify(baseParams)
      const now = Date.now()
      if (!force && historyCacheRef.current.data && historyCacheRef.current.cacheKey === cacheKey) {
        const age = now - historyCacheRef.current.timestamp
        if (age < historyCacheRef.current.ttl) {
          // Return cached data immediately
          setHistoryList(historyCacheRef.current.data)
          setLoading(false)
          
          // Silent refresh in background if cache is getting old (>50% TTL)
          if (age > historyCacheRef.current.ttl * 0.5) {
            // Fetch fresh data in background
            api.get('/maintenance/history/', { params: baseParams })
              .then(response => {
                const responseData = response.data
                const historyData = Array.isArray(responseData) ? responseData : (responseData?.results || [])
                historyCacheRef.current = {
                  data: historyData,
                  timestamp: Date.now(),
                  cacheKey,
                  ttl: 120000
                }
                setHistoryList(historyData)
              })
              .catch(err => {
                console.warn('[fetchHistory] Silent refresh failed:', err)
              })
          }
          return
        }
      }

      setLoading(true)
      
      // Fetch tất cả các trang để lấy đầy đủ danh sách lịch sử bảo trì
      let allHistory = []
      let page = 1
      let hasMore = true

      while (hasMore) {
        const params = { ...baseParams, page }
        const response = await api.get('/maintenance/history/', { params })
        const responseData = response.data

        let pageHistory = []
        if (Array.isArray(responseData)) {
          // Non-paginated: trả về array trực tiếp
          pageHistory = responseData
          hasMore = false
        } else if (responseData?.results && Array.isArray(responseData.results)) {
          // Paginated: lấy từ results
          pageHistory = responseData.results
          // Kiểm tra xem còn page tiếp theo không
          hasMore = !!responseData.next
          if (hasMore) {
            page++
          }
        } else {
          // Fallback: thử getResponseData
          const data = getResponseData(response)
          if (Array.isArray(data)) {
            pageHistory = data
          } else if (data?.results && Array.isArray(data.results)) {
            pageHistory = data.results
            hasMore = !!data.next
            if (hasMore) {
              page++
            }
          }
          if (!Array.isArray(data) && !data?.results) {
            hasMore = false
          }
        }

        if (pageHistory.length > 0) {
          allHistory = [...allHistory, ...pageHistory]
        }

        // Safety check: dừng nếu đã fetch quá nhiều pages hoặc không có thêm dữ liệu
        if (page > 100 || pageHistory.length === 0) {
          if (page > 100) {
            console.warn('[fetchHistory] Stopped fetching after 100 pages')
          }
          hasMore = false
        }
      }

      console.log('[fetchHistory] Fetched history:', allHistory.length, 'total records')
      
      // Update cache
      historyCacheRef.current = {
        data: allHistory,
        timestamp: Date.now(),
        cacheKey,
        ttl: 120000
      }
      
      setHistoryList(allHistory)
    } catch (error) {
      message.error('Lỗi khi tải lịch sử bảo trì')
      console.error(error)
      setHistoryList([])
    } finally {
      setLoading(false)
    }
  }

  const fetchStatistics = async () => {
    try {
      const response = await api.get('/maintenance/history/statistics/', {
        params: { cache_ttl: 30 } // Cache 30s ở backend
      })
      setStatistics(getResponseData(response) || statistics)
    } catch (error) {
      console.error('Error fetching statistics:', error)
    }
  }

  const fetchHistoryDetail = async (historyId) => {
    try {
      setLoading(true)
      const response = await api.get(`/maintenance/history/${historyId}/`)
      // API trả về object trực tiếp, không phải array hoặc {results: []}
      const data = response.data
      console.log('History detail response:', data)
      setHistoryDetail(data)
    } catch (error) {
      message.error('Lỗi khi tải chi tiết lịch sử')
      console.error('Error fetching history detail:', error)
      setHistoryDetail(null)
    } finally {
      setLoading(false)
    }
  }

  const fetchZones = async () => {
    try {
      const response = await api.get('/buildings?building_type=zone')
      const list = getResponseData(response) || []
      setZones((Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0)))
    } catch (error) {
      console.error('Error fetching zones:', error)
      setZones([])
    }
  }

  const fetchBuildings = async () => {
    try {
      const response = await api.get('/buildings?building_type=building')
      const list = getResponseData(response) || []
      setBuildings((Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0)))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
    }
  }

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types')
      setSystemTypes(getResponseData(response) || [])
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    }
  }

  // Helper function to check if a role code is an employee role
  // Helper function to check if a role code is an employee role (nhân viên)
  // Nhân viên: role !== 'admin' && role !== 'manager' (chỉ lấy từ tab "Nhân viên")
  const isEmployeeRole = (roleCode) => {
    if (!roleCode) return false
    // Chỉ lấy nhân viên, không bao gồm admin và manager
    return roleCode !== 'admin' && roleCode !== 'manager'
  }

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users')
      const allUsers = getResponseData(response) || []
      // Filter to only include employee users (nhân viên từ tab "Nhân viên")
      // Không bao gồm admin và manager
      const employeeUsers = allUsers.filter(user => isEmployeeRole(user.role))
      setUsers(employeeUsers)
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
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
    setPagination({ current: 1, pageSize: 20 })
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

  // Filter data based on all filters (client-side filtering for export)
  // Note: API already filters by category_id, zone_id, building_id, etc., but we also apply client-side
  // filtering to ensure export uses the exact filtered data shown in the table
  const filteredHistory = useMemo(() => {
    let filtered = [...historyList]
    
    // Filter by category (if buildingsTree is available)
    if (filters.category_id && buildingsTree && Array.isArray(buildingsTree)) {
      const categoryBuildings = MaintenanceUtils.getBuildingsByCategory(buildingsTree, filters.category_id).map(b => b.id)
      filtered = filtered.filter(item => {
        const buildingId = item.building_id || item.building
        return categoryBuildings.includes(buildingId)
      })
    }
    
    // Filter by zone
    if (filters.zone_id && filters.zone_id !== 'all') {
      if (buildingsTree && Array.isArray(buildingsTree)) {
        const zoneBuildings = MaintenanceUtils.getBuildingsByZone(buildingsTree, filters.zone_id).map(b => b.id)
        filtered = filtered.filter(item => {
          const buildingId = item.building_id || item.building
          return zoneBuildings.includes(buildingId)
        })
      } else {
        filtered = filtered.filter(item => {
          const zoneId = item.zone_id || item.zone
          return zoneId === filters.zone_id
        })
      }
    }
    
    // Filter by building
    if (filters.building_id && filters.building_id !== 'all') {
      filtered = filtered.filter(item => {
        const buildingId = item.building_id || item.building
        return buildingId === filters.building_id
      })
    }
    
    // Filter by system type
    if (filters.system_type_id && filters.system_type_id !== 'all') {
      filtered = filtered.filter(item => {
        const systemTypeId = item.system_type_id || item.system_type
        return systemTypeId === filters.system_type_id
      })
    }
    
    // Filter by status
    if (filters.trang_thai) {
      filtered = filtered.filter(item => item.trang_thai === filters.trang_thai)
    }
    
    // Filter by dot (đợt)
    if (filters.so_thu_tu_dot && filters.so_thu_tu_dot !== 'all') {
      filtered = filtered.filter(item => item.so_thu_tu_dot === filters.so_thu_tu_dot)
    }
    
    // Filter by leader
    if (filters.leader_id) {
      filtered = filtered.filter(item => {
        const leaderId = item.leader_id || item.leader
        return leaderId === filters.leader_id
      })
    }
    
    // Filter by date range
    if (filters.start_date || filters.end_date) {
      filtered = filtered.filter(item => {
        if (!item.ngay_thuc_hien) return false
        const itemDate = dayjs(item.ngay_thuc_hien)
        if (filters.start_date && itemDate.isBefore(filters.start_date, 'day')) return false
        if (filters.end_date && itemDate.isAfter(filters.end_date, 'day')) return false
        return true
      })
    }
    
    // Filter by search (text search)
    if (filters.search) {
      const searchLower = filters.search.toLowerCase()
      filtered = filtered.filter(item =>
        (item.building_name && item.building_name.toLowerCase().includes(searchLower)) ||
        (item.system_type_name && item.system_type_name.toLowerCase().includes(searchLower)) ||
        (item.leader_name && item.leader_name.toLowerCase().includes(searchLower)) ||
        (item.zone_name && item.zone_name.toLowerCase().includes(searchLower))
      )
    }
    
    return filtered
  }, [historyList, filters, buildingsTree])

  // Phân trang thủ công
  const paginatedHistory = useMemo(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    return filteredHistory.slice(start, start + pagination.pageSize)
  }, [filteredHistory, pagination.current, pagination.pageSize])

  // Export functions
  const handleExportExcel = () => {
    if (filteredHistory.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      setExportLoading(true)
      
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

      const rows = filteredHistory.map(item => [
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
    if (filteredHistory.length === 0) {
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
            ${filteredHistory.map((item, index) => `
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
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      fixed: 'left',
      render: (_value, _record, index) => index + 1,
    },
    {
      title: 'Ngày thực hiện',
      dataIndex: 'ngay_thuc_hien',
      key: 'ngay_thuc_hien',
      width: 130,
      sorter: (a, b) => {
        if (!a.ngay_thuc_hien || !b.ngay_thuc_hien) return 0
        return dayjs(a.ngay_thuc_hien).valueOf() - dayjs(b.ngay_thuc_hien).valueOf()
      },
      render: (date) => (
        <Space>
          <CalendarOutlined style={{ color: '#52c41a' }} />
          <span>{formatDate(date)}</span>
        </Space>
      ),
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'ngay_ket_thuc',
      key: 'ngay_ket_thuc',
      width: 130,
      sorter: (a, b) => {
        if (!a.ngay_ket_thuc || !b.ngay_ket_thuc) return 0
        return dayjs(a.ngay_ket_thuc).valueOf() - dayjs(b.ngay_ket_thuc).valueOf()
      },
      render: (date) => (
        <Space>
          <CalendarOutlined style={{ color: '#1890ff' }} />
          <span>{formatDate(date) || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Khu vực',
      dataIndex: 'zone_name',
      key: 'zone_name',
      width: 150,
      render: (text) => (
        <Space>
          <EnvironmentOutlined style={{ color: '#1890ff' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 200,
      render: (text) => (
        <Space>
          <HomeOutlined style={{ color: '#1890ff' }} />
          <span style={{ fontWeight: 500 }}>{text}</span>
        </Space>
      ),
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 150,
      render: (text) => (
        <Space>
          <ToolOutlined style={{ color: '#722ed1' }} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Đợt',
      dataIndex: 'so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 100,
      render: (dot) => dot ? <Tag color="blue">Đợt {dot}</Tag> : '-',
    },
    {
      title: 'Người phụ trách',
      dataIndex: 'leader_name',
      key: 'leader_name',
      width: 150,
      render: (text) =>
        text ? (
          <Space>
            <Avatar size="small" icon={<UserOutlined />} />
            <span>{text}</span>
          </Space>
        ) : (
          '-'
        ),
    },
    {
      title: 'Nhân viên',
      dataIndex: 'personnel_list',
      key: 'personnel_list',
      width: 200,
      render: (list) => {
        if (!list || list.length === 0) return '-'
        return (
          <div>
            {list.slice(0, 2).map((person, index) => (
              <Tag key={index} style={{ marginBottom: 4 }}>
                <UserOutlined style={{ marginRight: 4 }} />
                {person.user_name}
              </Tag>
            ))}
            {list.length > 2 && (
              <Tag>
                +{list.length - 2} khác
              </Tag>
            )}
          </div>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 120,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Chi tiết">
            <Button
              type="link"
              icon={<EyeOutlined />}
              onClick={() => handleViewDetail(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Xác nhận xóa"
            description="Bạn có chắc chắn muốn xóa lịch sử bảo trì này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
            okType="danger"
            cancelText="Hủy"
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
              <CalendarOutlined className="pulse" />
              Lịch Sử Bảo Trì
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Xem lịch sử bảo trì đã hoàn thành với thông tin chi tiết
            </p>
          </Col>
          <Col>
            <Space>
              <Button
                className="export-button-hover"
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
                className="export-button-hover"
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
                className="export-button-hover"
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
          </Col>
        </Row>
      </div>

      {/* Bộ lọc + Actions */}
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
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
              onClick={() => fetchHistory(true)}
            >
              Làm mới
            </Button>
          </Space>
        </div>

        {filterVisible && (
        <Card 
          size="small"
          className="fade-in glass"
          style={{ 
            marginBottom: 0,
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
      </Card>

      {/* Table */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Table
          columns={columns}
          dataSource={paginatedHistory}
          rowKey="id"
          loading={loading}
          sticky={{ offsetHeader: 64 }}
          pagination={false}
          scroll={{
            x: 1400,
          }}
        />
        {/* Thanh phân trang tùy chỉnh */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 16,
            marginTop: 16,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ color: 'rgba(0,0,0,0.65)' }}>
            {filteredHistory.length === 0
              ? 'Không có bản ghi nào'
              : `${(pagination.current - 1) * pagination.pageSize + 1}-${Math.min(
                  pagination.current * pagination.pageSize,
                  filteredHistory.length
                )} của ${filteredHistory.length} bản ghi`}
          </span>
          <Space>
            <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
            <Select
              value={pagination.pageSize}
              onChange={(size) => setPagination({ current: 1, pageSize: Number(size) })}
              getPopupContainer={(node) => node?.parentElement || document.body}
              options={[
                { value: 10, label: '10 / trang' },
                { value: 20, label: '20 / trang' },
                { value: 50, label: '50 / trang' },
                { value: 100, label: '100 / trang' },
              ]}
              style={{ width: 120 }}
            />
          </Space>
          <Space>
            <Button
              size="small"
              disabled={pagination.current <= 1 || filteredHistory.length === 0}
              onClick={() => setPagination((p) => ({ ...p, current: p.current - 1 }))}
            >
              Trước
            </Button>
            <span style={{ fontSize: 14 }}>
              Trang {pagination.current} / {Math.max(1, Math.ceil(filteredHistory.length / pagination.pageSize))}
            </span>
            <Button
              size="small"
              disabled={pagination.current >= Math.ceil(filteredHistory.length / pagination.pageSize) || filteredHistory.length === 0}
              onClick={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
            >
              Sau
            </Button>
          </Space>
        </div>
      </Card>

      {/* Detail Modal */}
      <Modal
        title="Chi tiết Lịch Sử Bảo Trì"
        open={detailModalVisible}
        onCancel={handleCloseDetail}
        footer={null}
        width={1000}
        destroyOnHidden
      >
        {loading && !historyDetail ? (
          <div style={{ textAlign: 'center', padding: '40px' }}>
            <Spin size="large" />
            <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
          </div>
        ) : historyDetail ? (
          <div>
            <Descriptions bordered column={2} style={{ marginBottom: 24 }}>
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
      </Modal>
    </div>
  )
}

export default MaintenanceHistory
