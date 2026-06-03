import { useEffect, useState, useMemo } from 'react'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Select,
  Input,
  InputNumber,
  message,
  Spin,
  Row,
  Col,
  Popconfirm,
  DatePicker,
  Badge,
  Tooltip,
  Descriptions,
  Divider,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  TeamOutlined,
  HomeOutlined,
  EnvironmentOutlined,
  UserOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PrinterOutlined,
  SearchOutlined,
  EyeOutlined,
  FilterOutlined,
  ReloadOutlined,
  BuildOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'

const { TextArea } = Input

const ConstructionWork = () => {
  const [loading, setLoading] = useState(false)
  const [constructionWorks, setConstructionWorks] = useState([])
  const [buildings, setBuildings] = useState([])
  const [users, setUsers] = useState([])
  const [modalVisible, setModalVisible] = useState(false)
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [editingWork, setEditingWork] = useState(null)
  const [viewingWork, setViewingWork] = useState(null)
  const [exportLoading, setExportLoading] = useState(false)
  const [form] = Form.useForm()
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
  })
  const [filterVisible, setFilterVisible] = useState(false)
  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()
  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])
  const [filters, setFilters] = useState({
    building: null,
    system: null,
    status: null,
    search: '',
    date_range: null,
    leader: null,
  })

  // Filter users to only include employees (manager, technician)
  const employeeUsers = users.filter(user =>
    user.role !== 'admin' && user.role !== 'manager'
  )

  // Danh sách công trình từ các công việc thi công đã tạo trên trang (unique building_name)
  const buildingOptionsFromWorks = useMemo(() => {
    const names = new Set()
    ;(constructionWorks || []).forEach((w) => {
      if (w.building_name && String(w.building_name).trim()) names.add(String(w.building_name).trim())
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [constructionWorks])

  // Danh sách hệ thống từ các công việc thi công (unique system)
  const systemOptionsFromWorks = useMemo(() => {
    const systems = new Set()
    ;(constructionWorks || []).forEach((w) => {
      if (w.system && String(w.system).trim()) systems.add(String(w.system).trim())
    })
    return Array.from(systems).sort((a, b) => a.localeCompare(b))
  }, [constructionWorks])

  useEffect(() => {
    fetchConstructionWorks()
    fetchBuildings()
    fetchUsers()
  }, [])

  useEffect(() => {
    fetchConstructionWorks()
  }, [filters, activeOperatingYear])

  const fetchConstructionWorks = async () => {
    try {
      setLoading(true)
      const params = { page_size: 1000, ...filters }
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      if (params.date_range && Array.isArray(params.date_range) && params.date_range.length === 2) {
        params['date_range[]'] = [params.date_range[0].format('YYYY-MM-DD'), params.date_range[1].format('YYYY-MM-DD')]
        delete params.date_range
      }
      const response = await api.get('/construction-works/', { params })
      let data = getResponseData(response) || []
      console.log('[ConstructionWork] Fetched construction works:', data.length, 'records')
      console.log('[ConstructionWork] Fetched data:', data)
      
      // Sắp xếp mặc định: Ngày thực hiện (start_date) giảm dần (mới nhất trước), fallback created_at
      data.sort((a, b) => {
        const aStart = a.start_date ? dayjs(a.start_date).valueOf() : null
        const bStart = b.start_date ? dayjs(b.start_date).valueOf() : null
        if (aStart != null || bStart != null) {
          if (aStart == null) return 1
          if (bStart == null) return -1
          if (bStart !== aStart) return bStart - aStart
        }
        const aCreated = a.created_at ? dayjs(a.created_at).valueOf() : null
        const bCreated = b.created_at ? dayjs(b.created_at).valueOf() : null
        if (aCreated == null && bCreated == null) return 0
        if (aCreated == null) return 1
        if (bCreated == null) return -1
        return bCreated - aCreated
      })
      
      setConstructionWorks(data)
      // Reset về trang 1 khi filter thay đổi
      setPagination(prev => ({ ...prev, current: 1 }))
    } catch (error) {
      console.error('[ConstructionWork] Error fetching construction works:', error)
      message.error('Lỗi khi tải danh sách công việc thi công')
      setConstructionWorks([])
    } finally {
      setLoading(false)
    }
  }

  const fetchBuildings = async () => {
    try {
      const response = await api.get('/buildings', {
        params: { building_type: 'building' }
      })
      const allBuildings = getResponseData(response) || []
      // Đảm bảo chỉ lấy các công trình (building_type === 'building')
      const buildingsList = Array.isArray(allBuildings) 
        ? allBuildings.filter(b => b && b.building_type === 'building')
        : []
      setBuildings(buildingsList)
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
    }
  }

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users')
      const allUsers = getResponseData(response) || []
      // Filter to only include employee users (nhân viên từ tab "Nhân viên")
      // Không bao gồm admin và manager
      const employeeUsers = allUsers.filter(user => 
        user.role !== 'admin' && user.role !== 'manager'
      )
      setUsers(employeeUsers)
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }

  const handleAdd = () => {
    setEditingWork(null)
    form.resetFields()
    form.setFieldsValue({
      start_date: dayjs().hour(8).minute(0).second(0).millisecond(0),
      end_date: dayjs().hour(17).minute(0).second(0).millisecond(0),
    })
    setModalVisible(true)
  }

  const handleEdit = (record) => {
    setEditingWork(record)
    console.log('[ConstructionWork] Editing record:', record)
    console.log('[ConstructionWork] building_name:', record.building_name)
    console.log('[ConstructionWork] employee:', record.employee)
    console.log('[ConstructionWork] employee_id:', record.employee_id)
    console.log('[ConstructionWork] employee_ids:', record.employee_ids)
    console.log('[ConstructionWork] assignments:', record.assignments)
    
    // Lấy employee_ids từ nhiều nguồn (ưu tiên theo thứ tự)
    let employeeValue = []
    
    // 1. Ưu tiên: từ assignments (nếu có)
    if (record.assignments && Array.isArray(record.assignments) && record.assignments.length > 0) {
      employeeValue = record.assignments.map(a => a.user_id || a.user).filter(id => id)
    }
    // 2. Nếu không có assignments, dùng employee_ids (JSONField)
    else if (record.employee_ids && Array.isArray(record.employee_ids) && record.employee_ids.length > 0) {
      employeeValue = record.employee_ids.filter(id => id)
    }
    // 3. Fallback: dùng employee/employee_id (backward compatibility)
    else {
      const employeeId = record.employee_id || record.employee
      employeeValue = employeeId ? [employeeId] : []
    }
    
    console.log('[ConstructionWork] employeeValue (for form):', employeeValue)
    
    form.setFieldsValue({
      ...record,
      building_name: record.building_name || '', // Đảm bảo building_name được set
      employee: employeeValue, // Set employee value as array for multiple mode
      start_date: record.start_date
        ? (() => {
            const d = dayjs(record.start_date)
            if (d.format('HH:mm') === '00:00') return d.hour(8).minute(0).second(0).millisecond(0)
            return d
          })()
        : null,
      end_date: record.end_date
        ? (() => {
            const d = dayjs(record.end_date)
            if (d.format('HH:mm') === '00:00') return d.hour(17).minute(0).second(0).millisecond(0)
            return d
          })()
        : null,
    })
    setModalVisible(true)
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/construction-works/${id}/`)
      message.success('Xóa công việc thi công thành công')
      fetchConstructionWorks()
    } catch (error) {
      message.error('Lỗi khi xóa công việc thi công')
      console.error(error)
    }
  }

  const handleView = (record) => {
    setViewingWork(record)
    setViewModalVisible(true)
  }

  const handleSubmit = async (values) => {
    console.log('[ConstructionWork] ===== handleSubmit CALLED =====')
    console.log('[ConstructionWork] values:', values)
    console.log('[ConstructionWork] values.employee:', values.employee)
    console.log('[ConstructionWork] values.employee type:', typeof values.employee)
    console.log('[ConstructionWork] values.employee isArray:', Array.isArray(values.employee))
    
    try {
      // Xử lý employee: nếu là array (multiple selection), tạo nhiều records
      const employeeIds = Array.isArray(values.employee) 
        ? values.employee 
        : (values.employee ? [values.employee] : [])
      
      console.log('[ConstructionWork] employeeIds after processing:', employeeIds)
      
      // Đảm bảo building_name được gửi đi
      // Loại bỏ employee khỏi baseData vì sẽ xử lý riêng
      const { employee, ...restValues } = values
      const baseData = {
        ...restValues,
        building_name: values.building_name || '',
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DDTHH:mm:ss') : null,
        end_date: values.end_date ? values.end_date.format('YYYY-MM-DDTHH:mm:ss') : null,
      }

      console.log('[ConstructionWork] ===== SUBMIT START =====')
      console.log('[ConstructionWork] Submitting data:', baseData)
      console.log('[ConstructionWork] building_name:', baseData.building_name)
      console.log('[ConstructionWork] employeeIds:', employeeIds)
      console.log('[ConstructionWork] employeeIds.length:', employeeIds.length)
      console.log('[ConstructionWork] editingWork:', editingWork)
      console.log('[ConstructionWork] Is editing?', !!editingWork)

      // Nếu đang edit, cập nhật record với tất cả nhân viên được chọn
      if (editingWork) {
        console.log('[ConstructionWork] → EDIT MODE: Updating record with all employees')
        console.log('[ConstructionWork] employeeIds for update:', employeeIds)
        
        // Cập nhật record với tất cả nhân viên được chọn
        // Gửi employee_ids như PersonnelTask (tương tự user_ids)
        const updateData = {
          ...baseData,
          employee: employeeIds[0] || null, // Giữ employee đầu tiên để backward compatibility
          employee_ids: employeeIds, // Gửi tất cả nhân viên (tương tự user_ids trong PersonnelTask)
        }
        
        console.log('[ConstructionWork] Update payload:', updateData)
        
        try {
          await api.put(`/construction-works/${editingWork.id}/`, updateData)
          console.log('[ConstructionWork] ✓ Updated record with all employees:', editingWork.id)
          message.success('Đã cập nhật công việc thi công thành công')
        } catch (error) {
          console.error('[ConstructionWork] ✗ Error updating record:', error)
          console.error('[ConstructionWork] Error response:', error.response?.data)
          const errorDetail = error.response?.data?.detail || 
                            (typeof error.response?.data === 'string' ? error.response.data : JSON.stringify(error.response?.data)) ||
                            'Lỗi không xác định'
          message.error(`Lỗi khi cập nhật công việc thi công: ${errorDetail}`)
          return
        }
        
        // Đóng modal và reset form
        setModalVisible(false)
        setEditingWork(null)
        form.resetFields()
        
        // Đợi một chút để đảm bảo backend đã lưu xong
        await new Promise(resolve => setTimeout(resolve, 500))
        
        // Chỉ fetch lại dữ liệu với filters hiện tại, không reset filters để tránh duplicate fetch
        // useEffect sẽ không trigger vì filters không thay đổi
        try {
          setLoading(true)
          const response = await api.get('/construction-works/', { params: filters })
          const data = getResponseData(response) || []
          console.log('[ConstructionWork] After edit, fetched:', data.length, 'records')
          setConstructionWorks(data)
        } catch (error) {
          console.error('[ConstructionWork] Error fetching after edit:', error)
        } finally {
          setLoading(false)
        }
        
        return
      }

      // Nếu đang tạo mới (không phải edit), tạo một record với tất cả nhân viên được chọn
      if (!editingWork) {
        console.log('[ConstructionWork] → CREATE MODE: Creating single record with all employees')
        console.log('[ConstructionWork] ✓ Creating record for employees:', employeeIds)
        console.log('[ConstructionWork] Number of employees:', employeeIds.length)
        
        if (employeeIds.length === 0) {
          message.error('Vui lòng chọn ít nhất một nhân viên')
          return
        }
        
        // Tạo một record với tất cả nhân viên được chọn
        // Gửi employee_ids như PersonnelTask (tương tự user_ids)
        const data = {
          ...baseData,
          employee: employeeIds[0] || null, // Giữ employee đầu tiên để backward compatibility
          employee_ids: employeeIds, // Gửi tất cả nhân viên (tương tự user_ids trong PersonnelTask)
        }
        
        console.log('[ConstructionWork] Create payload:', data)
        
        try {
          const response = await api.post('/construction-works/', data)
          console.log('[ConstructionWork] ✓ Successfully created record with all employees')
          console.log('[ConstructionWork] Response data:', response.data)
          message.success('Đã tạo công việc thi công thành công')
        } catch (error) {
          console.error('[ConstructionWork] ✗ Error creating record:', error)
          console.error('[ConstructionWork] Error response:', error.response?.data)
          const errorDetail = error.response?.data?.detail || 
                            (typeof error.response?.data === 'string' ? error.response.data : JSON.stringify(error.response?.data)) ||
                            'Lỗi không xác định'
          message.error(`Lỗi khi tạo công việc thi công: ${errorDetail}`)
          return
        }
        
        // Đóng modal và reset form
        setModalVisible(false)
        setEditingWork(null)
        form.resetFields()
        
        // Đợi một chút để đảm bảo backend đã lưu xong
        await new Promise(resolve => setTimeout(resolve, 500))
        
        // Chỉ fetch lại dữ liệu, không reset filters để tránh duplicate fetch
        // useEffect sẽ không trigger vì filters không thay đổi
        try {
          setLoading(true)
          const response = await api.get('/construction-works/', { params: filters })
          const data = getResponseData(response) || []
          console.log('[ConstructionWork] After creating records, fetched:', data.length, 'records')
          console.log('[ConstructionWork] Fetched data after create:', data)
          setConstructionWorks(data)
        } catch (error) {
          console.error('[ConstructionWork] Error fetching after create:', error)
        } finally {
          setLoading(false)
        }
        
        return
      }
    } catch (error) {
      console.error('[ConstructionWork] Error submitting:', error)
      console.error('[ConstructionWork] Error response:', error.response?.data)
      const errorMessage = error.response?.data?.detail || 
                          (error.response?.data?.building_name ? error.response.data.building_name.join(', ') : null) ||
                          (editingWork ? 'Lỗi khi cập nhật công việc thi công' : 'Lỗi khi tạo công việc thi công')
      message.error(errorMessage)
    }
  }

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const handleReset = () => {
    setFilters({
      building: null,
      system: null,
      status: null,
      search: '',
      date_range: null,
      leader: null,
    })
  }

  const getEmployeeNames = (record) => {
    const employeeNames = []

    if (record.assignments && Array.isArray(record.assignments) && record.assignments.length > 0) {
      record.assignments.forEach((a) => {
        const name = a.user_name || a.user?.full_name || a.name
        if (name) employeeNames.push(name)
      })
    }

    if (employeeNames.length === 0 && record.employee_ids && Array.isArray(record.employee_ids)) {
      record.employee_ids.filter(Boolean).forEach((userId) => {
        const user = users.find((u) => u.id === userId)
        if (user) employeeNames.push(user.full_name || user.username || `User ${userId}`)
      })
    }

    if (employeeNames.length === 0 && record.employee_name) {
      employeeNames.push(record.employee_name)
    }

    return employeeNames.length > 0 ? employeeNames.join(', ') : '-'
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const handleExportExcel = () => {
    if (constructionWorks.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const headers = [
        'Ngày phân công',
        'Tên công việc',
        'Công trình',
        'Hệ thống',
        'Người phụ trách',
        'Nhân viên',
        'Ngày bắt đầu',
        'Ngày kết thúc',
        'Trạng thái',
        'Mô tả',
      ]

      const rows = constructionWorks.map((item) => [
        item.created_at ? dayjs(item.created_at).format('DD/MM/YYYY') : '-',
        item.name || '-',
        item.building_name || '-',
        item.system || '-',
        item.leader_name || '-',
        getEmployeeNames(item),
        item.start_date ? dayjs(item.start_date).format('DD/MM/YYYY HH:mm') : '-',
        item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY HH:mm') : '-',
        getStatusLabel(item.status),
        item.description || '-',
      ])

      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'

      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"DANH SÁCH CÔNG VIỆC THI CÔNG"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')),
      ].join('\n')

      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `DanhSachCongViecThiCong_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
      console.error(error)
    }
  }

  const handleExportPDF = async () => {
    if (constructionWorks.length === 0) {
      message.warning('Không có dữ liệu để xuất')
      return
    }

    try {
      const printWindow = window.open('', '_blank')
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'

      const logoHtml = await loadLogoHTML()
      const headerHtml = await generateHeaderHTML({
        companyName,
        hotline,
        title: 'DANH SÁCH CÔNG VIỆC THI CÔNG',
        exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
      })

      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
          <title>Danh sách công việc thi công</title>
          <style>
            @page { margin: 20mm; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 0; font-size: 11px; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
            th, td { border: 1px solid #ddd; padding: 6px; text-align: left; font-size: 10px; white-space: nowrap; }
            th { background-color: #667eea; color: white; font-weight: bold; }
            td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 10px; padding: 10px 20px; }
          </style>
        </head>
        <body>
          ${headerHtml}

          <table>
            <thead>
              <tr>
                <th style="width: 8%;">Ngày phân công</th>
                <th style="width: 14%;">Tên công việc</th>
                <th style="width: 12%;">Công trình</th>
                <th style="width: 10%;">Hệ thống</th>
                <th style="width: 10%;">Người phụ trách</th>
                <th style="width: 14%;">Nhân viên</th>
                <th style="width: 10%;">Ngày bắt đầu</th>
                <th style="width: 10%;">Ngày kết thúc</th>
                <th style="width: 8%;">Trạng thái</th>
                <th style="width: 14%;">Mô tả</th>
              </tr>
            </thead>
            <tbody>
              ${constructionWorks
                .map(
                  (item) => `
                  <tr>
                    <td>${item.created_at ? dayjs(item.created_at).format('DD/MM/YYYY') : '-'}</td>
                    <td>${item.name || '-'}</td>
                    <td>${item.building_name || '-'}</td>
                    <td>${item.system || '-'}</td>
                    <td>${item.leader_name || '-'}</td>
                    <td>${getEmployeeNames(item)}</td>
                    <td>${item.start_date ? dayjs(item.start_date).format('DD/MM/YYYY HH:mm') : '-'}</td>
                    <td>${item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY HH:mm') : '-'}</td>
                    <td>${getStatusLabel(item.status)}</td>
                    <td>${item.description || '-'}</td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>

          <div class="footer">
            <p>Trang 1 | Tổng số bản ghi: ${constructionWorks.length}</p>
          </div>
        </body>
        </html>
      `)

      printWindow.document.close()
      setTimeout(() => {
        printWindow.print()
      }, 250)
      message.success('Đang mở cửa sổ in PDF...')
    } catch (error) {
      message.error('Lỗi khi xuất file PDF')
      console.error(error)
    }
  }

  const getStatusColor = (status) => {
    const colors = {
      pending: 'default',
      in_progress: 'processing',
      completed: 'success',
      cancelled: 'error',
    }
    return colors[status] || 'default'
  }

  const getStatusLabel = (status) => {
    const labels = {
      pending: 'Chưa bắt đầu',
      in_progress: 'Đang thực hiện',
      completed: 'Hoàn thành',
      cancelled: 'Đã hủy',
    }
    return labels[status] || status
  }

  const columns = [
    {
      title: 'STT',
      key: 'index',
      width: 60,
      fixed: 'left',
      render: (_, __, index) => {
        const start = (pagination.current - 1) * pagination.pageSize
        return start + index + 1
      },
    },
    {
      title: 'Ngày phân công',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 120,
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
      sorter: (a, b) => {
        if (!a.created_at && !b.created_at) return 0
        if (!a.created_at) return 1
        if (!b.created_at) return -1
        return dayjs(b.created_at).valueOf() - dayjs(a.created_at).valueOf()
      },
    },
    {
      title: 'Tên công việc',
      dataIndex: 'name',
      key: 'name',
      width: 200,
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      width: 150,
      render: (text) => text || '-',
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system',
      key: 'system',
      width: 150,
      render: (text) => text || '-',
    },
    {
      title: 'Người phụ trách',
      dataIndex: 'leader_name',
      key: 'leader',
      width: 150,
      render: (text) => text || '-',
    },
      {
        title: 'Nhân viên',
        dataIndex: 'assignments',
        key: 'employees',
        width: 300,
        render: (assignments, record) => {
          const employeeNames = []
          
          // Debug log
          if (record.id === constructionWorks[0]?.id) {
            console.log('[ConstructionWork] Rendering employees for record:', record.id)
            console.log('[ConstructionWork] assignments:', assignments)
            console.log('[ConstructionWork] assignments detail:', JSON.stringify(assignments, null, 2))
            console.log('[ConstructionWork] employee_ids:', record.employee_ids)
            console.log('[ConstructionWork] employee_name:', record.employee_name)
            console.log('[ConstructionWork] Full record:', record)
          }
          
          // Ưu tiên 1: Lấy từ assignments (từ employee_ids JSONField) - cách mới
          if (assignments && Array.isArray(assignments) && assignments.length > 0) {
            assignments.forEach(a => {
              const name = a.user_name || a.user?.full_name || a.name
              if (name) {
                employeeNames.push(name)
              }
            })
          }
          
          // Ưu tiên 2: Lấy từ employee_ids nếu có (fallback)
          if (employeeNames.length === 0 && record.employee_ids && Array.isArray(record.employee_ids) && record.employee_ids.length > 0) {
            // Nếu có employee_ids nhưng chưa có assignments, cần map với users list
            const userIds = record.employee_ids.filter(id => id)
            userIds.forEach(userId => {
              const user = users.find(u => u.id === userId)
              if (user) {
                employeeNames.push(user.full_name || user.username || `User ${userId}`)
              }
            })
          }
          
          // Fallback: dùng employee_name (backward compatibility)
          if (employeeNames.length === 0 && record.employee_name) {
            employeeNames.push(record.employee_name)
          }
          
          // Hiển thị tất cả nhân viên trong cùng 1 ô dưới dạng Tag
          if (employeeNames.length > 0) {
            return (
              <Space size={[4, 4]} wrap>
                {employeeNames.map((name, index) => (
                  <Tag key={`${record.id}-${index}`} color="blue" icon={<UserOutlined />}>
                    {name}
                  </Tag>
                ))}
              </Space>
            )
          }
          
          return <span style={{ color: '#999' }}>-</span>
        },
      },
    {
      title: 'Ngày bắt đầu',
      dataIndex: 'start_date',
      key: 'start_date',
      width: 140,
      render: (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-'),
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'end_date',
      key: 'end_date',
      width: 140,
      render: (date) => (date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-'),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <Tag color={getStatusColor(status)}>{getStatusLabel(status)}</Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 150,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Xem chi tiết">
            <Button
              type="link"
              icon={<EyeOutlined />}
              onClick={() => handleView(record)}
            />
          </Tooltip>
          <Tooltip title="Chỉnh sửa">
            <Button
              type="link"
              icon={<EditOutlined />}
              onClick={() => handleEdit(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Xóa công việc thi công"
            description="Bạn có chắc chắn muốn xóa công việc thi công này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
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
    <div>
      {/* Header */}
      <Row
        gutter={[16, 16]}
        style={{
          marginBottom: 24,
          padding: '24px',
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          borderRadius: 16,
          color: '#fff',
        }}
      >
        <Col flex="auto">
          <h1
            style={{
              color: '#fff',
              margin: 0,
              fontSize: 24,
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <BuildOutlined className="pulse" />
            Công việc Thi công
          </h1>
          <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
            Quản lý công việc thi công
          </p>
        </Col>
        <Col>
          <Space>
            <Button
              icon={<PrinterOutlined />}
              onClick={handlePrint}
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: '#fff',
              }}
            >
              In
            </Button>
            <Button
              icon={<FileExcelOutlined />}
              onClick={handleExportExcel}
              loading={exportLoading}
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: '#fff',
              }}
            >
              Xuất Excel
            </Button>
            <Button
              icon={<FilePdfOutlined />}
              onClick={handleExportPDF}
              loading={exportLoading}
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: '#fff',
              }}
            >
              Xuất PDF
            </Button>
          </Space>
        </Col>
      </Row>

      {/* Bộ lọc + Actions */}
      <Card
        className="fade-in glass"
        style={{
          marginBottom: 16,
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <Space wrap>
            <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm vận hành:</span>
            <Select
              value={activeOperatingYear}
              onChange={(year) => setActiveOperatingYear(year)}
              style={{ minWidth: 130 }}
              options={(() => {
                const currentYear = dayjs().year()
                const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                const fallbackRange = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
                const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallbackRange])].filter(
                  (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                ).sort((a, b) => b - a)
                return merged.map((y) => ({ label: String(y), value: y }))
              })()}
            />
            <Button
              icon={<FilterOutlined />}
              onClick={() => setFilterVisible(!filterVisible)}
            >
              Bộ lọc
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={fetchConstructionWorks}
            >
              Làm mới
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={handleAdd}
            >
              Thêm công việc thi công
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
            <DatePicker.RangePicker
              style={{ width: '100%' }}
              placeholder={['Từ ngày', 'Đến ngày']}
              value={filters.date_range}
              onChange={(dates) => {
                if (dates && dates.length === 2) {
                  const [startDate, endDate] = dates
                  if (startDate && endDate && startDate.isAfter(endDate)) {
                    message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                    return
                  }
                }
                handleFilterChange('date_range', dates)
              }}
              disabledDate={(current) => {
                if (!filters.date_range || !filters.date_range[0]) return false
                if (filters.date_range[0] && !filters.date_range[1]) {
                  return current && current.isBefore(filters.date_range[0], 'day')
                }
                return false
              }}
              format="DD/MM/YYYY"
              size="small"
            />
          </Col>
          {/* Công trình */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Công trình"
              allowClear
              value={filters.building || undefined}
              onChange={(value) => handleFilterChange('building', value)}
              size="small"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              {buildingOptionsFromWorks.map((name) => (
                <Select.Option key={name} value={name} label={name}>
                  {name}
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
              value={filters.system || undefined}
              onChange={(value) => handleFilterChange('system', value)}
              size="small"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) =>
                (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              {systemOptionsFromWorks.map((name) => (
                <Select.Option key={name} value={name} label={name}>
                  {name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          {/* Người phụ trách */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Người phụ trách"
              allowClear
              value={filters.leader}
              onChange={(value) => handleFilterChange('leader', value)}
              size="small"
              showSearch
              filterOption={(input, option) =>
                (option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
              }
            >
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </Col>
          {/* Trạng thái */}
          <Col flex="1 1 0" style={{ minWidth: 0 }}>
            <Select
              style={{ width: '100%' }}
              placeholder="Trạng thái"
              allowClear
              value={filters.status}
              onChange={(value) => handleFilterChange('status', value)}
              size="small"
            >
              <Select.Option value="pending">Chưa bắt đầu</Select.Option>
              <Select.Option value="in_progress">Đang thực hiện</Select.Option>
              <Select.Option value="completed">Hoàn thành</Select.Option>
              <Select.Option value="cancelled">Đã hủy</Select.Option>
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
          dataSource={constructionWorks}
          rowKey="id"
          loading={loading}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: constructionWorks.length,
            showSizeChanger: true,
            showQuickJumper: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} công việc thi công`,
            onChange: (page, pageSize) => {
              setPagination({ current: page, pageSize: pageSize || pagination.pageSize })
            },
            onShowSizeChange: (_current, size) => {
              setPagination({ current: 1, pageSize: size })
            },
          }}
          scroll={{ 
            x: 1200,
            y: 'calc(100vh - 400px)',
            scrollToFirstRowOnChange: true
          }}
          sticky={{ 
            offsetHeader: 64 
          }}
        />
      </Card>

      {/* Add/Edit Modal */}
      <Modal
        title={editingWork ? 'Chỉnh sửa Công việc Thi công' : 'Thêm Công việc Thi công Mới'}
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        onOk={() => form.submit()}
        width={800}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
        >
          <Form.Item
            name="name"
            label="Tên công việc"
            rules={[{ required: true, message: 'Vui lòng nhập tên công việc' }]}
          >
            <Input placeholder="Nhập tên công việc" />
          </Form.Item>

          <Form.Item
            name="building_name"
            label="Công trình"
            rules={[{ required: true, message: 'Vui lòng nhập tên công trình' }]}
          >
            <Input placeholder="Nhập tên công trình" allowClear />
          </Form.Item>

          <Form.Item
            name="system"
            label="Hệ thống"
          >
            <Input placeholder="Nhập tên hệ thống" />
          </Form.Item>

          <Form.Item
            name="leader"
            label="Người phụ trách"
            rules={[{ required: true, message: 'Vui lòng chọn người phụ trách' }]}
          >
            <Select 
              placeholder="Chọn người phụ trách"
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) => {
                const searchText = input.toLowerCase()
                const optionText = option?.children?.toLowerCase() || ''
                return optionText.includes(searchText)
              }}
            >
              {employeeUsers.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name || user.username || `User ${user.id}`}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            name="employee"
            label="Nhân viên"
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}
          >
            <Select 
              mode="multiple"
              placeholder="Chọn nhân viên (có thể chọn nhiều)"
              showSearch
              optionFilterProp="children"
              filterOption={(input, option) => {
                const searchText = input.toLowerCase()
                const optionText = option?.children?.toLowerCase() || ''
                const optionValue = option?.value?.toString().toLowerCase() || ''
                return optionText.includes(searchText) || optionValue.includes(searchText)
              }}
            >
              {employeeUsers.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name || user.username || `User ${user.id}`}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="start_date"
                label="Ngày bắt đầu"
                rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY HH:mm"
                  showTime={{ format: 'HH:mm', minuteStep: 15 }}
                  needConfirm={false}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="end_date"
                label="Ngày kết thúc"
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY HH:mm"
                  showTime={{ format: 'HH:mm', minuteStep: 15 }}
                  needConfirm={false}
                />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="status"
            label="Trạng thái"
            initialValue="pending"
          >
            <Select>
              <Select.Option value="pending">Chưa bắt đầu</Select.Option>
              <Select.Option value="in_progress">Đang thực hiện</Select.Option>
              <Select.Option value="completed">Hoàn thành</Select.Option>
              <Select.Option value="cancelled">Đã hủy</Select.Option>
            </Select>
          </Form.Item>

          <Form.Item
            name="description"
            label="Mô tả"
          >
            <TextArea rows={4} placeholder="Nhập mô tả công việc" />
          </Form.Item>
        </Form>
      </Modal>

      {/* View Modal */}
      <Modal
        title="Chi tiết Công việc Thi công"
        open={viewModalVisible}
        onCancel={() => setViewModalVisible(false)}
        footer={[
          <Button key="close" onClick={() => setViewModalVisible(false)}>
            Đóng
          </Button>,
        ]}
        width={800}
      >
        {viewingWork && (
          <Descriptions bordered column={1}>
            <Descriptions.Item label="Tên công việc">{viewingWork.name}</Descriptions.Item>
            <Descriptions.Item label="Công trình">{viewingWork.building_name}</Descriptions.Item>
            <Descriptions.Item label="Hệ thống">{viewingWork.system}</Descriptions.Item>
            <Descriptions.Item label="Người phụ trách">{viewingWork.leader_name}</Descriptions.Item>
            <Descriptions.Item label="Nhân viên">{viewingWork.employee_name}</Descriptions.Item>
            <Descriptions.Item label="Ngày bắt đầu">
              {viewingWork.start_date ? dayjs(viewingWork.start_date).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Ngày kết thúc">
              {viewingWork.end_date ? dayjs(viewingWork.end_date).format('DD/MM/YYYY HH:mm') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={getStatusColor(viewingWork.status)}>
                {getStatusLabel(viewingWork.status)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Mô tả">{viewingWork.description || '-'}</Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </div>
  )
}

export default ConstructionWork
