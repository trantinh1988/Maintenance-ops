import { useEffect, useState, useMemo, useRef } from 'react'
import {
  Table,
  Tag,
  Space,
  Button,
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  DatePicker,
  message,
  Card,
  Descriptions,
  Popconfirm,
  Row,
  Col,
  Collapse,
  Switch,
  Tooltip,
  Image,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  FilterOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import api, { getResponseData, getAllPaginatedData } from '../utils/api'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../utils/incidentRepairQuery'
import { useAuthStore } from '../store/authStore'
import dayjs from 'dayjs'
import { loadLogoHTML, getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from './Maintenance/hooks'

const { TextArea } = Input
const { Panel } = Collapse

const Repairs = () => {
  const [repairs, setRepairs] = useState([])
  const [loading, setLoading] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [detailModalVisible, setDetailModalVisible] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [selectedRepair, setSelectedRepair] = useState(null)
  const [buildings, setBuildings] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [equipment, setEquipment] = useState([])
  const [users, setUsers] = useState([])
  const [filterOptions, setFilterOptions] = useState({
    buildingNames: [],
    systemTypeNames: [],
    equipmentNames: [],
    models: [],
    serialNumbers: []
  })
  const [form] = Form.useForm()
  const isChargeable = Form.useWatch('is_chargeable', form)
  const [detailForm] = Form.useForm()
  const [filters, setFilters] = useState({})
  const [titleInput, setTitleInput] = useState('') // Local state cho Tiêu đề, debounce trước khi áp dụng filter
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const repairsFetchingRef = useRef(false)

  // Năm vận hành (cùng key với Bảo trì / Sự cố)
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
  const [beforeImageFiles, setBeforeImageFiles] = useState([])
  const [afterImageFiles, setAfterImageFiles] = useState([])
  const [beforeImageDeleted, setBeforeImageDeleted] = useState(false)
  const [afterImageDeleted, setAfterImageDeleted] = useState(false)
  const [beforeImageRemovedSlots, setBeforeImageRemovedSlots] = useState([])
  const [afterImageRemovedSlots, setAfterImageRemovedSlots] = useState([])
  const beforeImageFilesRef = useRef([])
  const afterImageFilesRef = useRef([])
  const beforeImageInputRef = useRef(null)
  const afterImageInputRef = useRef(null)
  const user = useAuthStore((state) => state.user)

  useEffect(() => {
    fetchBuildings()
    fetchSystemTypes()
    fetchUsers()
  }, [])

  useEffect(() => {
    fetchAllRepairsForFilter()
  }, [activeOperatingYear])

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
    fetchRepairs(true, 1)
  }, [filters, activeOperatingYear])

  // Debounce title filter (500ms)
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((prev) => ({ ...prev, title: titleInput?.trim() || null }))
    }, 500)
    return () => clearTimeout(t)
  }, [titleInput])

  const buildRepairParams = (page, pageSize, bypassCache = false) => {
    const params = {
      page,
      page_size: pageSize,
      cache_ttl: bypassCache ? 0 : 60,
    }
    if (activeOperatingYear) params.operating_year = activeOperatingYear
    if (filters.building_name) params.building_name = filters.building_name
    if (filters.title) params.search = filters.title
    if (filters.model) params.model = filters.model
    if (filters.serial_number) params.serial_number = filters.serial_number
    if (filters.start_date) params.start_date = filters.start_date
    if (filters.end_date) params.end_date = filters.end_date
    if (filters.repair_location) params.repair_location = filters.repair_location
    return params
  }

  const fetchRepairs = async (showLoading = true, overridePage = null, overridePageSize = null, bypassCache = false) => {
    if (repairsFetchingRef.current) return
    repairsFetchingRef.current = true
    try {
      if (showLoading) setLoading(true)
      const page = overridePage ?? pagination.current
      const pageSize = overridePageSize ?? pagination.pageSize
      const response = await api.get('/repairs', {
        params: buildRepairParams(page, pageSize, bypassCache),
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
      console.error(error)
      setRepairs([])
      setTotalCount(0)
    } finally {
      repairsFetchingRef.current = false
      if (showLoading) setLoading(false)
    }
  }

  const handlePageChange = (nextPage, nextPageSize = pagination.pageSize) => {
    setPagination((p) => ({
      ...p,
      current: nextPage,
      pageSize: nextPageSize,
    }))
    fetchRepairs(true, nextPage, nextPageSize)
  }

  const fetchBuildings = async () => {
    try {
      const response = await api.get('/buildings', {
        params: { building_type: 'building', page: 1, page_size: 50 },
      })
      const list = parsePaginatedList(response).results
      const sorted = (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
      setBuildings(sorted)
      setFilterOptions((prev) => ({
        ...prev,
        buildingNames: sorted.map((b) => b.name).filter(Boolean).sort(),
      }))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
    }
  }

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types')
      const types = getResponseData(response) || []
      setSystemTypes(types)
      setFilterOptions((prev) => ({
        ...prev,
        systemTypeNames: types.map((s) => s.name).filter(Boolean).sort(),
      }))
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    }
  }

  const fetchEquipment = async (buildingId, systemTypeId) => {
    try {
      const params = {}
      if (buildingId) params.building = buildingId
      if (systemTypeId) params.system_type = systemTypeId
      const response = await api.get('/equipment/', { params })
      setEquipment(getResponseData(response))
    } catch (error) {
      console.error('Error fetching equipment:', error)
      setEquipment([])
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

  const extractFilterOptions = (repairsData) => {
    const equipmentNames = new Set()
    const models = new Set()
    const serialNumbers = new Set()

    repairsData.forEach((repair) => {
      const equipmentName = repair.equipment_name || repair.equipment_name_display || repair.equipment?.name
      if (equipmentName) equipmentNames.add(equipmentName)
      if (repair.model) models.add(repair.model)
      if (repair.serial_number) serialNumbers.add(repair.serial_number)
    })

    setFilterOptions((prev) => ({
      ...prev,
      equipmentNames: Array.from(equipmentNames).sort(),
      models: Array.from(models).sort(),
      serialNumbers: Array.from(serialNumbers).sort(),
    }))
  }

  const fetchAllRepairsForFilter = async (bypassCache = false) => {
    try {
      const params = { cache_ttl: bypassCache ? 0 : 60 }
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      const repairsData = await getAllPaginatedData('/repairs', params)
      extractFilterOptions(repairsData)
    } catch (error) {
      console.error('Error fetching all repairs for filter:', error)
    }
  }

  const handleAdd = () => {
    setSelectedRepair(null)
    form.resetFields()
    setModalVisible(true)
  }

  const handleEdit = (repair) => {
    setSelectedRepair(repair)
    // Tách description thành title và description
    const fullDescription = repair.description || ''
    const lines = fullDescription.split('\n')
    const title = lines[0] || ''
    const description = lines.slice(1).join('\n').trim() || ''
    
    // Xử lý repair_cost - ưu tiên actual_cost, sau đó estimated_cost, nếu không có thì null
    const repairCost = repair.actual_cost != null ? parseFloat(repair.actual_cost) 
                     : repair.estimated_cost != null ? parseFloat(repair.estimated_cost)
                     : null
    
    
    form.setFieldsValue({
      building_name: repair.building_name || repair.equipment?.building_name || '',
      address: repair.address || '',
      phone: repair.phone || '',
      system_type_name: repair.system_type_name || repair.equipment?.system_type_name || '',
      equipment_name: repair.equipment_name || repair.equipment?.name || '',
      model: repair.model || '',
      serial_number: repair.serial_number || '',
      warranty_status: repair.warranty_status || 'unknown',
      is_chargeable: repair.is_chargeable || false,
      repair_location: repair.repair_location || undefined,
      repair_cost: repairCost,
      receive_date: repair.receive_date ? dayjs(repair.receive_date) : null,
      expected_return_date: repair.expected_return_date ? dayjs(repair.expected_return_date) : null,
      title: title,
      description: description,
    })
    setModalVisible(true)
  }

  const handleDelete = async (repairId) => {
    try {
      await api.delete(`/repairs/${repairId}/`)
      message.success('Xóa sửa chữa thành công')
      await fetchAllRepairsForFilter(true) // Cập nhật filter options
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
    } catch (error) {
      console.error('Delete error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          'Lỗi khi xóa sửa chữa'
      message.error(errorMessage)
    }
  }

  const handleBeforeImageInputChange = (e) => {
    const files = e.target.files
    if (!files?.length) return
    const removed = beforeImageRemovedSlots || []
    const serverCount = [selectedRepair?.before_image, selectedRepair?.before_image_2, selectedRepair?.before_image_3].filter((img, i) => img && !removed[i]).length
    let added = 0
    for (let i = 0; i < files.length; i++) {
      if (serverCount + beforeImageFilesRef.current.length >= 3) break
      const file = files[i]
      if (!file?.type?.startsWith('image/')) continue
      const preview = URL.createObjectURL(file)
      beforeImageFilesRef.current = [...beforeImageFilesRef.current, { file, preview }].slice(0, 3)
      setBeforeImageFiles([...beforeImageFilesRef.current])
      setBeforeImageDeleted(false)
      added++
    }
    if (added > 0) message.success(`Đã thêm ${added} ảnh trước sửa chữa`)
    e.target.value = ''
  }

  const handleAfterImageInputChange = (e) => {
    const files = e.target.files
    if (!files?.length) return
    const removed = afterImageRemovedSlots || []
    const serverCount = [selectedRepair?.after_image, selectedRepair?.after_image_2, selectedRepair?.after_image_3].filter((img, i) => img && !removed[i]).length
    let added = 0
    for (let i = 0; i < files.length; i++) {
      if (serverCount + afterImageFilesRef.current.length >= 3) break
      const file = files[i]
      if (!file?.type?.startsWith('image/')) continue
      const preview = URL.createObjectURL(file)
      afterImageFilesRef.current = [...afterImageFilesRef.current, { file, preview }].slice(0, 3)
      setAfterImageFiles([...afterImageFilesRef.current])
      setAfterImageDeleted(false)
      added++
    }
    if (added > 0) message.success(`Đã thêm ${added} ảnh sau sửa chữa`)
    e.target.value = ''
  }

  const handleViewDetail = async (repair) => {
    // Mở modal ngay với data từ list (tránh delay), sau đó fetch đầy đủ (có ảnh)
    setSelectedRepair(repair)
    setBeforeImageFiles((prev) => {
      prev.forEach((f) => { if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview) })
      return []
    })
    setAfterImageFiles((prev) => {
      prev.forEach((f) => { if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview) })
      return []
    })
    beforeImageFilesRef.current = []
    afterImageFilesRef.current = []
    setBeforeImageDeleted(false)
    setAfterImageDeleted(false)
    setBeforeImageRemovedSlots([])
    setAfterImageRemovedSlots([])
    setDetailModalVisible(true)

    // Fetch full repair (RepairSerializer có đầy đủ trường ảnh, technical_report...)
    // List API dùng RepairListSerializer — không trả ảnh
    try {
      const resp = await api.get(`/repairs/${repair.id}/`)
      const fullRepair = resp.data
      setSelectedRepair(fullRepair)
      const assignedToIds = fullRepair.assigned_to_ids || []
      const actualCost = fullRepair.actual_cost != null ? parseFloat(fullRepair.actual_cost) : null
      detailForm.setFieldsValue({
        actual_return_date: fullRepair.actual_return_date ? dayjs(fullRepair.actual_return_date) : null,
        assigned_to_ids: Array.isArray(assignedToIds) ? assignedToIds : [],
        technical_report: fullRepair.technical_report || '',
        status: fullRepair.status || 'received',
        actual_cost: actualCost,
      })
    } catch (err) {
      // fallback: dùng data từ list, set form với data có sẵn
      console.error('Error fetching repair detail:', err)
      const assignedToIds = repair.assigned_to_ids || []
      const actualCost = repair.actual_cost != null ? parseFloat(repair.actual_cost) : null
      detailForm.setFieldsValue({
        actual_return_date: repair.actual_return_date ? dayjs(repair.actual_return_date) : null,
        assigned_to_ids: Array.isArray(assignedToIds) ? assignedToIds : [],
        technical_report: repair.technical_report || '',
        status: repair.status || 'received',
        actual_cost: actualCost,
      })
    }
  }

  const handleSaveDetail = async (values) => {
    try {
      const formData = new FormData()
      
      
      // Chỉ gửi actual_return_date nếu có giá trị (có giờ:phút)
      if (values.actual_return_date) {
        formData.append('actual_return_date', values.actual_return_date.format('YYYY-MM-DDTHH:mm:ss'))
      }
      
      // Gửi assigned_to_ids (danh sách ID người xử lý)
      const ids = values.assigned_to_ids || []
      formData.append('assigned_to_ids', JSON.stringify(Array.isArray(ids) ? ids : []))
      
      // Gửi actual_cost nếu có giá trị và is_chargeable = true
      if (selectedRepair.is_chargeable) {
        const actualCostRaw = values.actual_cost
        if (actualCostRaw != null && actualCostRaw !== '') {
          // actual_cost đã là số từ parser
          const actualCost = typeof actualCostRaw === 'number' ? actualCostRaw : parseFloat(String(actualCostRaw).replace(/,/g, ''))
          if (!isNaN(actualCost) && actualCost >= 0) {
            formData.append('actual_cost', String(actualCost))
          }
        }
      }
      
      // Luôn gửi technical_report (có thể là empty string)
      if (values.technical_report !== undefined) {
        formData.append('technical_report', values.technical_report || '')
      }
      
      // Luôn gửi status
      if (values.status) {
        formData.append('status', values.status)
      }
      
      // Xử lý ảnh: dùng ref để luôn có danh sách file mới nhất (tránh closure cũ)
      const beforeFilesToSend = beforeImageFilesRef.current || []
      const afterFilesToSend = afterImageFilesRef.current || []

      const beforeKeys = ['before_image', 'before_image_2', 'before_image_3']
      const beforeDeleteKeys = ['delete_before_image', 'delete_before_image_2', 'delete_before_image_3']
      const beforeServer = [selectedRepair.before_image, selectedRepair.before_image_2, selectedRepair.before_image_3]
      if (beforeImageDeleted) {
        beforeDeleteKeys.forEach((k) => formData.append(k, 'true'))
      } else {
        const beforeRemoved = Array.isArray(beforeImageRemovedSlots) ? beforeImageRemovedSlots : []
        [0, 1, 2].forEach((i) => { if (beforeRemoved[i]) formData.append(beforeDeleteKeys[i], 'true') })
        const beforeAvailSlots = [0, 1, 2].filter((i) => !beforeServer[i] || beforeRemoved[i])
        beforeFilesToSend.forEach((f, i) => {
          const slot = beforeAvailSlots[i]
          if (slot !== undefined && f?.file instanceof File) {
            formData.append(beforeKeys[slot], f.file)
          }
        })
      }

      const afterKeys = ['after_image', 'after_image_2', 'after_image_3']
      const afterDeleteKeys = ['delete_after_image', 'delete_after_image_2', 'delete_after_image_3']
      const afterServer = [selectedRepair.after_image, selectedRepair.after_image_2, selectedRepair.after_image_3]
      if (afterImageDeleted) {
        afterDeleteKeys.forEach((k) => formData.append(k, 'true'))
      } else {
        const afterRemoved = Array.isArray(afterImageRemovedSlots) ? afterImageRemovedSlots : []
        [0, 1, 2].forEach((i) => { if (afterRemoved[i]) formData.append(afterDeleteKeys[i], 'true') })
        const afterAvailSlots = [0, 1, 2].filter((i) => !afterServer[i] || afterRemoved[i])
        afterFilesToSend.forEach((f, i) => {
          const slot = afterAvailSlots[i]
          if (slot !== undefined && f?.file instanceof File) {
            formData.append(afterKeys[slot], f.file)
          }
        })
      }

      const patchResp = await api.patch(`/repairs/${selectedRepair.id}/`, formData)
      // Cập nhật selectedRepair với data đầy đủ từ server (có URL ảnh mới)
      if (patchResp?.data) setSelectedRepair(patchResp.data)

      message.success('Lưu thông tin thành công')

      beforeFilesToSend.forEach((f) => { if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview) })
      afterFilesToSend.forEach((f) => { if (f?.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview) })
      beforeImageFilesRef.current = []
      afterImageFilesRef.current = []
      setDetailModalVisible(false)
      setSelectedRepair(null)
      detailForm.resetFields()
      setBeforeImageFiles([])
      setAfterImageFiles([])
      setBeforeImageDeleted(false)
      setAfterImageDeleted(false)
      setBeforeImageRemovedSlots([])
      setAfterImageRemovedSlots([])

      // Fetch lại dữ liệu (bypass cache để lấy ảnh mới nhất)
      await fetchAllRepairsForFilter(true)
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
    } catch (error) {
      console.error('Save detail error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Có lỗi xảy ra'
      message.error(errorMessage)
    }
  }

  const fetchImageAsDataUrl = (url) => {
    if (!url) return Promise.resolve(null)
    return fetch(url, { mode: 'cors' })
      .then((r) => r.blob())
      .then((blob) => new Promise((res, rej) => {
        const reader = new FileReader()
        reader.onloadend = () => res(reader.result)
        reader.onerror = rej
        reader.readAsDataURL(blob)
      }))
      .catch(() => null)
  }

  const handlePrintDetail = async () => {
    if (!selectedRepair) return
    
    const getApiBaseURL = () => {
      const viteApiUrl = import.meta.env.VITE_API_URL
      if (viteApiUrl) return viteApiUrl.replace('/api', '')
      const hostname = window.location.hostname
      if (hostname === 'localhost' || hostname === '127.0.0.1') return 'http://localhost:8000'
      return `http://${hostname}:8000`
    }
    const baseURL = getApiBaseURL()
    const getImageUrl = (img, urlF) => urlF || (img?.startsWith('http') ? img : (img ? baseURL + img : null))
    
    const beforeRawUrls = [
      getImageUrl(selectedRepair.before_image, selectedRepair.before_image_url),
      getImageUrl(selectedRepair.before_image_2, selectedRepair.before_image_2_url),
      getImageUrl(selectedRepair.before_image_3, selectedRepair.before_image_3_url),
    ].filter(Boolean)
    const afterRawUrls = [
      getImageUrl(selectedRepair.after_image, selectedRepair.after_image_url),
      getImageUrl(selectedRepair.after_image_2, selectedRepair.after_image_2_url),
      getImageUrl(selectedRepair.after_image_3, selectedRepair.after_image_3_url),
    ].filter(Boolean)
    
    message.loading({ content: 'Đang tải ảnh...', key: 'printDetail' })
    const [beforeUrls, afterUrls] = await Promise.all([
      Promise.all(beforeRawUrls.map(fetchImageAsDataUrl)),
      Promise.all(afterRawUrls.map(fetchImageAsDataUrl)),
    ])
    const beforeLoaded = beforeUrls.filter(Boolean)
    const afterLoaded = afterUrls.filter(Boolean)
    message.destroy('printDetail')
    
    const printWindow = window.open('', '_blank')
    
    // Lấy tên hiển thị từ serializer hoặc từ model
    const buildingName = selectedRepair.equipment_building_name_display || selectedRepair.building_name || '-'
    const systemTypeName = selectedRepair.equipment_system_type_name_display || selectedRepair.system_type_name || '-'
    const equipmentName = selectedRepair.equipment_name_display || selectedRepair.equipment_name || '-'
    
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    
    // Load logo và generate header
    const logoHtml = await loadLogoHTML()
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BÁO CÁO CHI TIẾT SỬA CHỮA',
      subtitle: `Mã sửa chữa: #${selectedRepair.id}`,
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Chi tiết Sửa chữa #${selectedRepair.id}</title>
          <meta charset="UTF-8">
          <style>
            @page { margin: 20mm; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 0; color: #000; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            .header h1 { font-size: 20px; color: #000 !important; }
            .header-info { text-align: center; margin-bottom: 20px; color: #000; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; color: #000; table-layout: auto; }
            th, td { border: 1px solid #ddd; padding: 10px; text-align: left; vertical-align: top; color: #000; white-space: nowrap; }
            th { background-color: #f0f0f0; font-weight: bold; min-width: 200px; color: #000; }
            td { max-width: 400px; overflow: hidden; text-overflow: ellipsis; }
            .section-title { background-color: #f0f0f0; color: #000 !important; font-weight: bold; padding: 8px; }
            .section-title th { color: #000 !important; }
            .images { margin-top: 20px; page-break-inside: avoid; }
            .images h3 { color: #000; margin-bottom: 15px; }
            .image-container { margin: 15px 0; page-break-inside: avoid; color: #000; }
            .image-container strong { color: #000; }
            .image-container img { max-width: 100%; max-height: 400px; border: 2px solid #ddd; border-radius: 4px; display: block; margin-top: 10px; }
            .text-content { white-space: pre-wrap; word-wrap: break-word; color: #000; }
            .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #000; font-size: 12px; padding: 10px 20px; }
            .footer p { color: #000; }
            * { color: #000; }
            @media print { 
              @page { size: A4; margin: 1cm; }
              .no-print { display: none; }
            }
          </style>
        </head>
        <body>
          ${headerHtml}
          <div class="header-info">
            <p><strong>Mã sửa chữa:</strong> #${selectedRepair.id}</p>
          </div>
          
          <table>
            <tr class="section-title"><th colspan="2">THÔNG TIN CƠ BẢN</th></tr>
            <tr><th>Mã sửa chữa</th><td>#${selectedRepair.id}</td></tr>
            <tr><th>Tiêu đề/Mô tả</th><td class="text-content">${selectedRepair.description || '-'}</td></tr>
            <tr><th>Ngày bắt đầu</th><td>${selectedRepair.receive_date ? dayjs(selectedRepair.receive_date).format('DD/MM/YYYY HH:mm') : '-'}</td></tr>
            <tr><th>Ngày kết thúc</th><td>${selectedRepair.expected_return_date ? dayjs(selectedRepair.expected_return_date).format('DD/MM/YYYY HH:mm') : '-'}</td></tr>
            <tr><th>Ngày hoàn thành</th><td>${selectedRepair.actual_return_date ? dayjs(selectedRepair.actual_return_date).format('DD/MM/YYYY HH:mm') : '-'}</td></tr>
            <tr><th>Trạng thái</th><td><strong>${getStatusLabel(selectedRepair.status)}</strong></td></tr>
            
            <tr class="section-title"><th colspan="2">THÔNG TIN THIẾT BỊ</th></tr>
            <tr><th>Công trình</th><td>${buildingName}</td></tr>
            <tr><th>Hệ thống</th><td>${systemTypeName}</td></tr>
            <tr><th>Địa chỉ</th><td>${selectedRepair.address || '-'}</td></tr>
            <tr><th>Số điện thoại</th><td>${selectedRepair.phone || '-'}</td></tr>
            <tr><th>Nơi sửa chữa</th><td>${selectedRepair.repair_location === 'at_company' ? 'Sửa tại công ty' : selectedRepair.repair_location === 'at_site' ? 'Sửa tại công trình' : '-'}</td></tr>
            <tr><th>Thiết bị</th><td>${equipmentName}</td></tr>
            <tr><th>Model</th><td>${selectedRepair.model || '-'}</td></tr>
            <tr><th>Serial Number</th><td>${selectedRepair.serial_number || '-'}</td></tr>
            <tr><th>Trạng thái bảo hành</th><td><strong>${getWarrantyStatusLabel(selectedRepair.warranty_status)}</strong></td></tr>
            ${selectedRepair.warranty_start_date ? `<tr><th>Ngày bắt đầu bảo hành</th><td>${dayjs(selectedRepair.warranty_start_date).format('DD/MM/YYYY')}</td></tr>` : ''}
            
            <tr class="section-title"><th colspan="2">THÔNG TIN CHI PHÍ</th></tr>
            ${selectedRepair.estimated_cost ? `<tr><th>Chi phí dự kiến</th><td>${new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedRepair.estimated_cost)}</td></tr>` : ''}
            ${selectedRepair.actual_cost ? `<tr><th>Chi phí thực tế</th><td>${new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedRepair.actual_cost)}</td></tr>` : ''}
            
            <tr class="section-title"><th colspan="2">THÔNG TIN XỬ LÝ</th></tr>
            <tr><th>Người xử lý</th><td>${(selectedRepair.assigned_to_names || []).length ? selectedRepair.assigned_to_names.join(', ') : '-'}</td></tr>
            <tr><th>Ngày tạo</th><td>${selectedRepair.created_at ? dayjs(selectedRepair.created_at).format('DD/MM/YYYY HH:mm') : '-'}</td></tr>
            <tr><th>Ngày cập nhật</th><td>${selectedRepair.updated_at ? dayjs(selectedRepair.updated_at).format('DD/MM/YYYY HH:mm') : '-'}</td></tr>
            
            ${selectedRepair.linked_incident_title || selectedRepair.linked_incident ? `
            <tr class="section-title"><th colspan="2">LIÊN KẾT</th></tr>
            <tr><th>Sự cố liên quan</th><td>${selectedRepair.linked_incident_title || selectedRepair.linked_incident?.title || '-'}</td></tr>
            ` : ''}
            ${selectedRepair.linked_maintenance_id || selectedRepair.linked_maintenance ? `
            <tr><th>Lịch sử bảo trì liên quan</th><td>${selectedRepair.linked_maintenance_id ? `ID: ${selectedRepair.linked_maintenance_id}` : '-'}</td></tr>
            ` : ''}
            
            <tr class="section-title"><th colspan="2">BÁO CÁO KỸ THUẬT</th></tr>
            <tr><th>Báo cáo kỹ thuật</th><td class="text-content">${selectedRepair.technical_report || '-'}</td></tr>
            ${selectedRepair.evaluation ? `<tr><th>Đánh giá kỹ thuật</th><td class="text-content">${selectedRepair.evaluation}</td></tr>` : ''}
          </table>
          
          ${(beforeLoaded.length > 0 || afterLoaded.length > 0) ? `
          <div class="images">
            <h3>HÌNH ẢNH</h3>
            <div style="display: flex; flex-wrap: wrap; gap: 24px; margin-bottom: 20px;">
            ${beforeLoaded.length > 0 ? `
            <div class="image-container" style="flex: 1; min-width: 200px;">
              <strong>Ảnh trước sửa chữa:</strong>
              <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; flex-direction: row;">
                ${beforeLoaded.map((url, i) => `<img src="${url}" alt="Ảnh trước ${i + 1}" style="max-width: 180px; max-height: 135px; object-fit: contain; border: 1px solid #ddd; border-radius: 8px;">`).join('')}
              </div>
            </div>
            ` : ''}
            ${afterLoaded.length > 0 ? `
            <div class="image-container" style="flex: 1; min-width: 200px;">
              <strong>Ảnh sau sửa chữa:</strong>
              <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; flex-direction: row;">
                ${afterLoaded.map((url, i) => `<img src="${url}" alt="Ảnh sau ${i + 1}" style="max-width: 180px; max-height: 135px; object-fit: contain; border: 1px solid #ddd; border-radius: 8px;">`).join('')}
              </div>
            </div>
            ` : ''}
            </div>
          </div>
          ` : ''}
          <div class="footer">
          </div>
        </body>
      </html>
    `
    printWindow.document.write(htmlContent)
    printWindow.document.close()
    printWindow.print()
    message.success('Đang mở cửa sổ in')
  }

  const handleExportExcelDetail = async () => {
    if (!selectedRepair) return
    
    try {
      const getApiBaseURL = () => {
        const viteApiUrl = import.meta.env.VITE_API_URL
        if (viteApiUrl) {
          return viteApiUrl.replace('/api', '')
        }
        const hostname = window.location.hostname
        if (hostname === 'localhost' || hostname === '127.0.0.1') {
          return 'http://localhost:8000'
        }
        return `http://${hostname}:8000`
      }
      const baseURL = getApiBaseURL()
      
      // Lấy tên hiển thị từ serializer hoặc từ model
      const buildingName = selectedRepair.equipment_building_name_display || selectedRepair.building_name || ''
      const systemTypeName = selectedRepair.equipment_system_type_name_display || selectedRepair.system_type_name || ''
      const equipmentName = selectedRepair.equipment_name_display || selectedRepair.equipment_name || ''
      
      // Lấy URL ảnh (tối đa 3)
      const getImgUrl = (img, urlF) => urlF || (img ? (img.startsWith('http') ? img : baseURL + img) : '')
      const beforeImageUrl = [getImgUrl(selectedRepair.before_image, selectedRepair.before_image_url), getImgUrl(selectedRepair.before_image_2, selectedRepair.before_image_2_url), getImgUrl(selectedRepair.before_image_3, selectedRepair.before_image_3_url)].filter(Boolean).join('; ') || ''
      const afterImageUrl = [getImgUrl(selectedRepair.after_image, selectedRepair.after_image_url), getImgUrl(selectedRepair.after_image_2, selectedRepair.after_image_2_url), getImgUrl(selectedRepair.after_image_3, selectedRepair.after_image_3_url)].filter(Boolean).join('; ') || ''
      
      const repairLocationLabel = selectedRepair.repair_location === 'at_company' ? 'Sửa tại công ty' : selectedRepair.repair_location === 'at_site' ? 'Sửa tại công trình' : ''
      const headers = [
        'Mã sửa chữa', 'Tiêu đề/Mô tả', 'Công trình', 'Hệ thống', 'Địa chỉ', 'Số điện thoại', 'Nơi sửa chữa', 'Thiết bị', 'Model', 'Serial Number',
        'Trạng thái bảo hành', 'Ngày bắt đầu bảo hành',
        'Chi phí dự kiến', 'Chi phí thực tế',
        'Ngày bắt đầu', 'Ngày kết thúc', 'Ngày hoàn thành', 'Trạng thái',
        'Người xử lý', 'Ngày tạo', 'Ngày cập nhật',
        'Sự cố liên quan', 'Lịch sử bảo trì liên quan',
        'Báo cáo kỹ thuật', 'Đánh giá kỹ thuật',
        'Ảnh trước sửa chữa (URL)', 'Ảnh sau sửa chữa (URL)'
      ]
      
      const row = [
        selectedRepair.id || '',
        selectedRepair.description || '',
        buildingName,
        systemTypeName,
        selectedRepair.address || '',
        selectedRepair.phone || '',
        repairLocationLabel,
        equipmentName,
        selectedRepair.model || '',
        selectedRepair.serial_number || '',
        getWarrantyStatusLabel(selectedRepair.warranty_status),
        selectedRepair.warranty_start_date ? dayjs(selectedRepair.warranty_start_date).format('DD/MM/YYYY') : '',
        selectedRepair.estimated_cost ? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedRepair.estimated_cost) : '',
        selectedRepair.actual_cost ? new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedRepair.actual_cost) : '',
        selectedRepair.receive_date ? dayjs(selectedRepair.receive_date).format('DD/MM/YYYY HH:mm') : '',
        selectedRepair.expected_return_date ? dayjs(selectedRepair.expected_return_date).format('DD/MM/YYYY HH:mm') : '',
        selectedRepair.actual_return_date ? dayjs(selectedRepair.actual_return_date).format('DD/MM/YYYY HH:mm') : '',
        getStatusLabel(selectedRepair.status),
        (selectedRepair.assigned_to_names || []).join(', ') || '',
        selectedRepair.created_at ? dayjs(selectedRepair.created_at).format('DD/MM/YYYY HH:mm') : '',
        selectedRepair.updated_at ? dayjs(selectedRepair.updated_at).format('DD/MM/YYYY HH:mm') : '',
        selectedRepair.linked_incident_title || selectedRepair.linked_incident?.title || '',
        selectedRepair.linked_maintenance_id ? `ID: ${selectedRepair.linked_maintenance_id}` : '',
        selectedRepair.technical_report || '',
        selectedRepair.evaluation || '',
        beforeImageUrl,
        afterImageUrl,
      ]
      
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        `"CHI TIẾT SỬA CHỮA #${selectedRepair.id}"`,
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        row.map(cell => `"${String(cell).replace(/"/g, '""').replace(/\n/g, ' ').replace(/\r/g, '')}"`).join(',')
      ].join('\n')
      
      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `Chi_tiet_sua_chua_${selectedRepair.id}_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      console.error('Export error:', error)
      message.error('Lỗi khi xuất file Excel')
    }
  }

  const handleExportPDFDetail = () => {
    handlePrintDetail()
  }

  const handleSubmit = async (values) => {
    try {
      // Gộp title và description lại thành description
      let fullDescription = ''
      if (values.title && values.description) {
        fullDescription = `${values.title}\n\n${values.description}`
      } else if (values.title) {
        fullDescription = values.title
      } else if (values.description) {
        fullDescription = values.description
      }
      
      // Xử lý chi phí sửa chữa
      let estimatedCost = null
      let actualCost = null
      
      // Lấy giá trị từ form - repair_cost đã được parser trả về số
      const repairCostRaw = values.repair_cost
      if (values.is_chargeable && repairCostRaw != null && repairCostRaw !== '') {
        // repairCostRaw đã là số từ parser
        const cost = typeof repairCostRaw === 'number' ? repairCostRaw : parseFloat(String(repairCostRaw).replace(/,/g, ''))
        if (!isNaN(cost) && cost >= 0) {
          estimatedCost = cost
          actualCost = cost
        }
      }

      const repairData = {
        equipment: null,
        building_name: values.building_name || '',
        address: values.address || '',
        phone: values.phone || '',
        system_type_name: values.system_type_name || '',
        equipment_name: values.equipment_name || '',
        model: values.model || '',
        serial_number: values.serial_number || '',
        warranty_status: values.warranty_status || 'unknown',
        is_chargeable: values.is_chargeable || false,
        repair_location: values.repair_location || null,
        estimated_cost: estimatedCost,
        actual_cost: actualCost,
        receive_date: values.receive_date ? values.receive_date.format('YYYY-MM-DDTHH:mm:ss') : null,
        expected_return_date: values.expected_return_date ? values.expected_return_date.format('YYYY-MM-DDTHH:mm:ss') : null,
        description: fullDescription || '',
      }

      if (selectedRepair) {
        await api.patch(`/repairs/${selectedRepair.id}/`, repairData)
        message.success('Cập nhật thành công')
      } else {
        await api.post('/repairs/', repairData)
        message.success('Tạo sửa chữa thành công')
      }
      
      setModalVisible(false)
      form.resetFields()
      setSelectedRepair(null)
      await fetchAllRepairsForFilter(true) // Cập nhật filter options
      fetchRepairs(true, pagination.current, pagination.pageSize, true)
    } catch (error) {
      console.error('Submit error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Có lỗi xảy ra'
      message.error(errorMessage)
    }
  }


  const handleFilterChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }))
  }

  const handleResetFilters = () => {
    setFilters({})
    setTitleInput('')
  }

  const handleExportExcel = async () => {
    try {
      const params = { ...filters }
      const response = await api.get('/repairs/export', { 
        params,
        responseType: 'blob'
      })
      
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      link.setAttribute('href', url)
      link.setAttribute('download', `Danh_sach_sua_chua_${dayjs().format('YYYYMMDD_HHmmss')}.csv`)
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      console.error('Export error:', error)
      message.error('Lỗi khi xuất file Excel')
    }
  }

  const handleExportPDF = async () => {
    if (repairs.length === 0) {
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
      title: 'DANH SÁCH SỬA CHỮA',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm')
    })
    
    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Danh sách Sửa chữa</title>
          <meta charset="UTF-8">
          <style>
            @page { margin: 20mm; }
            body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
            ${getHeaderCSS(!!logoHtml)}
            .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            table { width: 100%; border-collapse: collapse; margin-top: 0; table-layout: auto; }
            th, td { border: 1px solid #ddd; padding: 8px; text-align: left; white-space: nowrap; }
            th { background-color: #f0f0f0; font-weight: bold; }
            td { max-width: 300px; overflow: hidden; text-overflow: ellipsis; }
            tr:nth-child(even) { background-color: #f9f9f9; }
            .footer { position: fixed; bottom: 0; left: 0; width: 100%; text-align: left; color: #666; font-size: 12px; padding: 10px 20px; }
            @media print { 
              @page { size: A4 landscape; margin: 1cm; }
              body { padding: 0; }
              .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
            }
          </style>
        </head>
        <body>
          ${headerHtml}
          <table>
            <thead>
              <tr>
                <th>STT</th>
                <th>Ngày bắt đầu</th>
                <th>Tiêu đề</th>
                <th>Công trình</th>
                <th>Hệ thống</th>
                <th>Thiết bị</th>
                <th>Model</th>
                <th>Serial</th>
                <th>Trạng thái BH</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              ${repairs.map((repair, index) => {
                const fullDesc = repair.description || ''
                let title = ''
                if (fullDesc) {
                  const parts = fullDesc.split('\n\n')
                  title = (parts[0] || fullDesc.split('\n')[0] || fullDesc).trim()
                } else {
                  title = `${repair.equipment?.name || repair.equipment_name || 'Sửa chữa'} - ${repair.model || repair.serial_number || ''}`
                }
                const displayTitle = title.length > 50 ? title.substring(0, 50) + '...' : title
                return `
                <tr>
                  <td>${index + 1}</td>
                  <td>${repair.receive_date ? dayjs(repair.receive_date).format('DD/MM/YYYY HH:mm') : '-'}</td>
                  <td>${title}</td>
                  <td>${repair.building_name || repair.equipment?.building_name || '-'}</td>
                  <td>${repair.system_type_name || repair.equipment?.system_type_name || '-'}</td>
                  <td>${repair.equipment_name || repair.equipment?.name || '-'}</td>
                  <td>${repair.model || '-'}</td>
                  <td>${repair.serial_number || '-'}</td>
                  <td>${repair.warranty_status === 'in_warranty' ? 'Còn bảo hành' : repair.warranty_status === 'out_of_warranty' ? 'Hết bảo hành' : 'Không xác định'}</td>
                  <td>${repair.status === 'received' ? 'Đã tiếp nhận' : repair.status === 'in_progress' ? 'Đang sửa chữa' : repair.status === 'completed' ? 'Hoàn thành' : repair.status === 'returned' ? 'Đã trả' : repair.status === 'cancelled' ? 'Đã hủy' : repair.status}</td>
                </tr>
              `
              }).join('')}
            </tbody>
          </table>
          <div class="footer">
            <p>Trang 1 | Tổng số bản ghi: ${repairs.length}</p>
          </div>
        </body>
      </html>
    `
    printWindow.document.write(htmlContent)
    printWindow.document.close()
    printWindow.print()
    message.success('Đang mở cửa sổ in PDF')
  }

  const handlePrint = () => {
    handleExportPDF()
  }

  const getStatusColor = (status) => {
    const colors = {
      received: 'blue',
      in_progress: 'processing',
      completed: 'success',
      returned: 'default',
      cancelled: 'error',
    }
    return colors[status] || 'default'
  }

  const getStatusLabel = (status) => {
    const labels = {
      received: 'Đã tiếp nhận',
      in_progress: 'Đang sửa chữa',
      completed: 'Hoàn thành',
      returned: 'Đã trả',
      cancelled: 'Đã hủy',
    }
    return labels[status] || status
  }

  const getWarrantyStatusLabel = (status) => {
    const labels = {
      in_warranty: 'Còn bảo hành',
      out_of_warranty: 'Hết bảo hành',
      unknown: 'Không xác định',
    }
    return labels[status] || status
  }

  const columns = [
    {
      title: 'STT',
      key: 'index',
      width: 60,
      render: (_, __, index) => index + 1,
    },
    {
      title: 'Ngày bắt đầu',
      dataIndex: 'receive_date',
      key: 'receive_date',
      width: 120,
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-',
      sorter: (a, b) => dayjs(a.receive_date).unix() - dayjs(b.receive_date).unix(),
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'expected_return_date',
      key: 'expected_return_date',
      width: 120,
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY HH:mm') : '-',
      sorter: (a, b) => (dayjs(a.expected_return_date).unix() || 0) - (dayjs(b.expected_return_date).unix() || 0),
    },
    {
      title: 'Tiêu đề',
      key: 'title',
      width: 200,
      ellipsis: true,
      render: (_, record) => {
        const fullDesc = record.description || ''
        let title = ''
        if (fullDesc) {
          // Chỉ lấy phần tiêu đề (trước \n\n), không lấy mô tả phía sau
          const parts = fullDesc.split('\n\n')
          title = (parts[0] || fullDesc.split('\n')[0] || fullDesc).trim()
        } else {
          title = `${record.equipment?.name || record.equipment_name || 'Sửa chữa'} - ${record.model || record.serial_number || ''}`
        }
        return title.length > 50 ? title.substring(0, 50) + '...' : title
      },
    },
    {
      title: 'Công trình',
      key: 'building_name',
      width: 150,
      ellipsis: true,
      render: (_, record) => record.building_name || record.equipment?.building_name || '-',
    },
    {
      title: 'Hệ thống',
      key: 'system_type_name',
      width: 150,
      ellipsis: true,
      render: (_, record) => record.system_type_name || record.equipment?.system_type_name || '-',
    },
    {
      title: 'Nơi sửa chữa',
      dataIndex: 'repair_location',
      key: 'repair_location',
      width: 140,
      ellipsis: true,
      render: (loc) => loc === 'at_company' ? 'Sửa tại công ty' : loc === 'at_site' ? 'Sửa tại công trình' : '-',
    },
    {
      title: 'Thiết bị',
      key: 'equipment_name',
      width: 150,
      ellipsis: true,
      render: (_, record) => record.equipment_name || record.equipment?.name || '-',
    },
    {
      title: 'Model',
      dataIndex: 'model',
      key: 'model',
      width: 120,
      ellipsis: true,
    },
    {
      title: 'Serial',
      dataIndex: 'serial_number',
      key: 'serial_number',
      width: 120,
      ellipsis: true,
    },
    {
      title: 'Trạng thái BH',
      dataIndex: 'warranty_status',
      key: 'warranty_status',
      width: 130,
      render: (status) => {
        const color = status === 'in_warranty' ? 'green' : status === 'out_of_warranty' ? 'red' : 'default'
        return <Tag color={color}>{getWarrantyStatusLabel(status)}</Tag>
      },
      filters: [
        { text: 'Còn bảo hành', value: 'in_warranty' },
        { text: 'Hết bảo hành', value: 'out_of_warranty' },
        { text: 'Không xác định', value: 'unknown' },
      ],
      onFilter: (value, record) => record.warranty_status === value,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status) => (
        <Tag color={getStatusColor(status)}>
          {getStatusLabel(status)}
        </Tag>
      ),
      filters: [
        { text: 'Đã tiếp nhận', value: 'received' },
        { text: 'Đang sửa chữa', value: 'in_progress' },
        { text: 'Hoàn thành', value: 'completed' },
        { text: 'Đã trả', value: 'returned' },
        { text: 'Đã hủy', value: 'cancelled' },
      ],
      onFilter: (value, record) => record.status === value,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 120,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Chi tiết">
            <Button
              type="link"
              icon={<EyeOutlined />}
              onClick={() => handleViewDetail(record)}
              size="small"
            />
          </Tooltip>
          <Tooltip title="Sửa">
            <Button
              type="link"
              icon={<EditOutlined />}
              onClick={() => handleEdit(record)}
              size="small"
            />
          </Tooltip>
          <Popconfirm
            title="Xác nhận xóa"
            description="Bạn có chắc chắn muốn xóa sửa chữa này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Tooltip title="Xóa">
              <Button
                type="link"
                danger
                icon={<DeleteOutlined />}
                size="small"
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <div className="page-action-bar page-action-bar-with-year">
          <div className="page-pill-toolbar page-pill-toolbar-left">
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={handleAdd}
              className="page-pill-btn page-pill-btn-add btn-ripple"
            >
              Thêm sửa chữa
            </Button>
            <Button
              icon={<FilterOutlined />}
              onClick={() => setFilterVisible(!filterVisible)}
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
          </div>
          <div className="page-pill-toolbar page-pill-toolbar-center">
            <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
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
          </div>
          <div className="page-pill-toolbar page-pill-toolbar-right">
            <Button
              className="page-pill-btn page-pill-btn-export btn-ripple"
              icon={<PrinterOutlined />}
              onClick={handlePrint}
            >
              In
            </Button>
            <Button
              className="page-pill-btn page-pill-btn-export btn-ripple"
              icon={<FileExcelOutlined />}
              onClick={handleExportExcel}
            >
              Xuất Excel
            </Button>
            <Button
              className="page-pill-btn page-pill-btn-export btn-ripple"
              icon={<FilePdfOutlined />}
              onClick={handleExportPDF}
            >
              Xuất PDF
            </Button>
          </div>
        </div>

        {filterVisible && (
          <Card size="small" style={{ marginBottom: 16, backgroundColor: '#f5f5f5' }}>
            <Row gutter={[12, 12]} align="middle">
              <Col span={5}>
                <DatePicker.RangePicker
                  placeholder={['Ngày bắt đầu từ', 'Ngày bắt đầu đến']}
                  style={{ width: '100%' }}
                  value={
                    filters.start_date && filters.end_date
                      ? [dayjs(filters.start_date), dayjs(filters.end_date)]
                      : null
                  }
                  onChange={(dates) => {
                    if (dates && dates[0] && dates[1]) {
                      setFilters((prev) => ({
                        ...prev,
                        start_date: dates[0].format('YYYY-MM-DD'),
                        end_date: dates[1].format('YYYY-MM-DD'),
                      }))
                    } else {
                      setFilters((prev) => ({ ...prev, start_date: null, end_date: null }))
                    }
                  }}
                />
              </Col>
              <Col span={4}>
                <Select
                  placeholder="Công trình"
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  filterOption={(input, option) =>
                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                  value={filters.building_name}
                  onChange={(value) => handleFilterChange('building_name', value)}
                  options={filterOptions.buildingNames.map(name => ({ label: name, value: name }))}
                />
              </Col>
              <Col span={4}>
                <Input
                  placeholder="Tiêu đề"
                  allowClear
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                />
              </Col>
              <Col span={3}>
                <Select
                  placeholder="Model"
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  filterOption={(input, option) =>
                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                  value={filters.model}
                  onChange={(value) => handleFilterChange('model', value)}
                  options={filterOptions.models.map(name => ({ label: name, value: name }))}
                />
              </Col>
              <Col span={3}>
                <Select
                  placeholder="Serial Number"
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  filterOption={(input, option) =>
                    (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                  }
                  value={filters.serial_number}
                  onChange={(value) => handleFilterChange('serial_number', value)}
                  options={filterOptions.serialNumbers.map(name => ({ label: name, value: name }))}
                />
              </Col>
              <Col span={3}>
                <Select
                  placeholder="Nơi sửa chữa"
                  style={{ width: '100%' }}
                  allowClear
                  value={filters.repair_location}
                  onChange={(value) => handleFilterChange('repair_location', value)}
                  options={[
                    { label: 'Sửa tại công ty', value: 'at_company' },
                    { label: 'Sửa tại công trình', value: 'at_site' },
                  ]}
                />
              </Col>
              <Col span={2} style={{ flexShrink: 0 }}>
                <Button onClick={handleResetFilters}>Xóa bộ lọc</Button>
              </Col>
            </Row>
          </Card>
        )}

        <Table
          columns={columns}
          dataSource={repairs}
          loading={loading}
          sticky={{ offsetHeader: 64 }}
          rowKey="id"
          scroll={{ 
            x: 1500,
          }}
          pagination={false}
        />
        {/* Thanh phân trang tùy chỉnh (Select + Prev/Next) */}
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
            {totalCount === 0
              ? 'Không có sửa chữa nào'
              : `${(pagination.current - 1) * pagination.pageSize + 1}-${Math.min(
                  pagination.current * pagination.pageSize,
                  totalCount
                )} của ${totalCount} bản ghi`}
          </span>
          <Space>
            <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
            <Select
              value={pagination.pageSize}
              onChange={(size) => handlePageChange(1, Number(size))}
              getPopupContainer={(node) => node?.parentElement || document.body}
              options={[
                { value: 10, label: '10 / trang' },
                { value: 20, label: '20 / trang' },
                { value: 50, label: '50 / trang' },
              ]}
              style={{ width: 120 }}
            />
          </Space>
          <Space>
            <Button
              size="small"
              disabled={pagination.current <= 1 || totalCount === 0}
              onClick={() => handlePageChange(pagination.current - 1)}
            >
              Trước
            </Button>
            <span style={{ fontSize: 14 }}>
              Trang {pagination.current} / {totalPages}
            </span>
            <Button
              size="small"
              disabled={pagination.current >= totalPages || totalCount === 0}
              onClick={() => handlePageChange(pagination.current + 1)}
            >
              Sau
            </Button>
          </Space>
        </div>
      </Card>

      {/* Modal Thêm/Sửa */}
      <Modal
        title={selectedRepair ? 'Sửa sửa chữa' : 'Thêm sửa chữa'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          form.resetFields()
          setSelectedRepair(null)
        }}
        onOk={() => form.submit()}
        width={800}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
        >
          <Form.Item
            label="Tiêu đề"
            name="title"
            rules={[{ required: true, message: 'Vui lòng nhập tiêu đề' }]}
          >
            <Input placeholder="Nhập tiêu đề sửa chữa" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                label="Công trình"
                name="building_name"
                rules={[{ required: true, message: 'Vui lòng nhập công trình' }]}
              >
                <Input placeholder="Nhập tên công trình" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Hệ thống"
                name="system_type_name"
                rules={[{ required: true, message: 'Vui lòng nhập hệ thống' }]}
              >
                <Input placeholder="Nhập tên hệ thống" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Địa chỉ" name="address">
                <Input placeholder="Nhập địa chỉ" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Số điện thoại" name="phone">
                <Input placeholder="Nhập số điện thoại" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            label="Thiết bị"
            name="equipment_name"
            rules={[{ required: true, message: 'Vui lòng nhập thiết bị' }]}
          >
            <Input placeholder="Nhập tên thiết bị" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                label="Model"
                name="model"
              >
                <Input placeholder="Nhập model thiết bị" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Serial Number"
                name="serial_number"
              >
                <Input placeholder="Nhập số serial" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                label="Ngày bắt đầu"
                name="receive_date"
                rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY HH:mm"
                  showTime={{ format: 'HH:mm', minuteStep: 5 }}
                  placeholder="Chọn ngày và giờ"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Ngày kết thúc"
                name="expected_return_date"
              >
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY HH:mm"
                  showTime={{ format: 'HH:mm', minuteStep: 5 }}
                  placeholder="Chọn ngày và giờ"
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                label="Trạng thái bảo hành"
                name="warranty_status"
              >
                <Select placeholder="Chọn trạng thái bảo hành">
                  <Select.Option value="in_warranty">Còn bảo hành</Select.Option>
                  <Select.Option value="out_of_warranty">Hết bảo hành</Select.Option>
                  <Select.Option value="unknown">Không xác định</Select.Option>
                </Select>
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="Tính phí"
                name="is_chargeable"
                valuePropName="checked"
              >
                <Switch checkedChildren="Có" unCheckedChildren="Không" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Nơi sửa chữa" name="repair_location">
                <Select placeholder="Chọn nơi sửa chữa">
                  <Select.Option value="at_company">Sửa tại công ty</Select.Option>
                  <Select.Option value="at_site">Sửa tại công trình</Select.Option>
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            label="Chi phí sửa chữa"
            name="repair_cost"
            rules={[
              {
                validator: (_, value) => {
                  const isChargeable = form.getFieldValue('is_chargeable')
                  if (isChargeable && (value === undefined || value === null || value === '')) {
                    return Promise.reject(new Error('Vui lòng nhập chi phí sửa chữa'))
                  }
                  return Promise.resolve()
                },
              },
            ]}
            style={(isChargeable ? {} : { display: 'none' })}
          >
            <InputNumber
              style={{ width: '100%' }}
              placeholder="Nhập chi phí sửa chữa"
              min={0}
              formatter={(value) => value ? `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''}
              parser={(value) => {
                if (!value) return null
                const cleaned = String(value).replace(/[^\d.]/g, '')
                const num = parseFloat(cleaned)
                return isNaN(num) ? null : num
              }}
              addonAfter="VNĐ"
            />
          </Form.Item>

          <Form.Item
            label="Mô tả"
            name="description"
          >
            <TextArea rows={4} placeholder="Nhập mô tả vấn đề/hư hỏng" />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal Chi tiết - Có thể chỉnh sửa */}
      <Modal
        title="Chi tiết sửa chữa"
        open={detailModalVisible}
        onCancel={() => {
          setDetailModalVisible(false)
          setSelectedRepair(null)
          detailForm.resetFields()
          setBeforeImageFiles([])
          setAfterImageFiles([])
          beforeImageFilesRef.current = []
          afterImageFilesRef.current = []
          setBeforeImageDeleted(false)
          setAfterImageDeleted(false)
          setBeforeImageRemovedSlots([])
          setAfterImageRemovedSlots([])
        }}
        footer={[
          <Button key="print" className="export-button-hover" icon={<PrinterOutlined />} onClick={handlePrintDetail}>
            In
          </Button>,
          <Button key="excel" className="export-button-hover" icon={<FileExcelOutlined />} onClick={handleExportExcelDetail}>
            Xuất Excel
          </Button>,
          <Button key="pdf" className="export-button-hover" icon={<FilePdfOutlined />} onClick={handleExportPDFDetail}>
            Xuất PDF
          </Button>,
          <Button key="cancel" onClick={() => {
            setDetailModalVisible(false)
            setSelectedRepair(null)
            detailForm.resetFields()
            setBeforeImageFiles([])
            setAfterImageFiles([])
            beforeImageFilesRef.current = []
            afterImageFilesRef.current = []
            setBeforeImageDeleted(false)
            setAfterImageDeleted(false)
            setBeforeImageRemovedSlots([])
            setAfterImageRemovedSlots([])
          }}>
            Đóng
          </Button>,
          <Button key="save" type="primary" onClick={() => detailForm.submit()}>
            Lưu thông tin
          </Button>,
        ]}
        width={900}
      >
        {selectedRepair && (
          <Form
            form={detailForm}
            layout="vertical"
            onFinish={handleSaveDetail}
          >
            <Descriptions bordered column={2} style={{ marginBottom: 24 }}>
              <Descriptions.Item label="Tiêu đề/Mô tả" span={2}>
                {selectedRepair.description || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Công trình">
                {selectedRepair.building_name || selectedRepair.equipment?.building_name || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Hệ thống">
                {selectedRepair.system_type_name || selectedRepair.equipment?.system_type_name || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Địa chỉ">
                {selectedRepair.address || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Số điện thoại">
                {selectedRepair.phone || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Nơi sửa chữa">
                {selectedRepair.repair_location === 'at_company' ? 'Sửa tại công ty' : selectedRepair.repair_location === 'at_site' ? 'Sửa tại công trình' : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Thiết bị">
                {selectedRepair.equipment_name || selectedRepair.equipment?.name || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Model">
                {selectedRepair.model || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Serial Number">
                {selectedRepair.serial_number || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày bắt đầu">
                {selectedRepair.receive_date ? dayjs(selectedRepair.receive_date).format('DD/MM/YYYY HH:mm') : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày kết thúc">
                {selectedRepair.expected_return_date ? dayjs(selectedRepair.expected_return_date).format('DD/MM/YYYY HH:mm') : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái bảo hành">
                <Tag color={selectedRepair.warranty_status === 'in_warranty' ? 'green' : selectedRepair.warranty_status === 'out_of_warranty' ? 'red' : 'default'}>
                  {getWarrantyStatusLabel(selectedRepair.warranty_status)}
                </Tag>
              </Descriptions.Item>
              {selectedRepair.is_chargeable && selectedRepair.estimated_cost && (
                <Descriptions.Item label="Chi phí dự kiến">
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(selectedRepair.estimated_cost)}
                </Descriptions.Item>
              )}
              <Descriptions.Item label="Ngày tạo">
                {selectedRepair.created_at ? dayjs(selectedRepair.created_at).format('DD/MM/YYYY HH:mm') : '-'}
              </Descriptions.Item>
            </Descriptions>

            <Row gutter={16}>
              <Col span={12}>
                <Form.Item
                  label="Ngày hoàn thành"
                  name="actual_return_date"
                >
                  <DatePicker
                    style={{ width: '100%' }}
                    format="DD/MM/YYYY HH:mm"
                    showTime={{ format: 'HH:mm', minuteStep: 5 }}
                    placeholder="Chọn ngày và giờ"
                  />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item
                  label="Trạng thái"
                  name="status"
                >
                  <Select>
                    <Select.Option value="received">Đã tiếp nhận</Select.Option>
                    <Select.Option value="in_progress">Đang sửa chữa</Select.Option>
                    <Select.Option value="completed">Hoàn thành</Select.Option>
                    <Select.Option value="returned">Đã trả</Select.Option>
                    <Select.Option value="cancelled">Đã hủy</Select.Option>
                  </Select>
                </Form.Item>
              </Col>
            </Row>

            <Form.Item
              label="Người xử lý"
              name="assigned_to_ids"
            >
              <Select 
                mode="multiple" 
                placeholder="Chọn nhân viên xử lý (1 hoặc nhiều người)"
                showSearch
                filterOption={(input, option) => {
                  if (!input || !input.trim()) return true
                  
                  const searchText = input.toLowerCase().trim()
                  const userId = option?.value
                  
                  // Tìm user từ users array
                  const user = users.find(u => u && u.id === userId)
                  if (!user) return false
                  
                  // Tạo search text từ full_name và department
                  const fullName = (user.full_name || '').toLowerCase()
                  const department = (user.department || '').toLowerCase()
                  const searchableText = `${fullName} ${department}`.trim()
                  
                  return searchableText.includes(searchText)
                }}
              >
                {users.filter(u => u && u.id).map(u => {
                  const displayText = `${u.full_name || ''} ${u.department ? `(${u.department})` : ''}`.trim()
                  return (
                    <Select.Option key={u.id} value={u.id}>
                      {displayText}
                    </Select.Option>
                  )
                })}
              </Select>
            </Form.Item>

            {selectedRepair.is_chargeable && (
              <Form.Item
                label="Chi phí thực tế"
                name="actual_cost"
                rules={[
                  {
                    validator: (_, value) => {
                      if (value && value < 0) {
                        return Promise.reject('Chi phí không được âm')
                      }
                      return Promise.resolve()
                    }
                  }
                ]}
              >
                <InputNumber
                  style={{ width: '100%' }}
                  placeholder="Nhập chi phí thực tế"
                  formatter={(value) => value ? `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''}
                  parser={(value) => {
                    if (!value) return null
                    const cleaned = String(value).replace(/[^\d.]/g, '')
                    const num = parseFloat(cleaned)
                    return isNaN(num) ? null : num
                  }}
                  min={0}
                  addonAfter="VNĐ"
                />
              </Form.Item>
            )}

            <Form.Item
              label="Báo cáo kỹ thuật"
              name="technical_report"
            >
              <TextArea rows={4} placeholder="Nhập báo cáo kỹ thuật - Nguyên nhân và cách xử lý" />
            </Form.Item>

            <Row gutter={16}>
              <Col span={12}>
                <Form.Item label="Ảnh trước sửa chữa (tối đa 3)">
                  <div>
                    <input
                      id="detail-before-image-input"
                      ref={beforeImageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: 'none' }}
                      onChange={handleBeforeImageInputChange}
                    />
                    {/* Hiển thị ảnh đã chọn (server + mới) */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                      {(() => {
                        const base = api.defaults.baseURL?.replace('/api', '') || 'http://localhost:8000'
                        const getUrl = (img, urlF) => urlF || (img ? (img.startsWith('http') ? img : base + img) : null)
                        const removed = beforeImageRemovedSlots || []
                        const serverList = [
                          [selectedRepair.before_image, selectedRepair.before_image_url, 0],
                          [selectedRepair.before_image_2, selectedRepair.before_image_2_url, 1],
                          [selectedRepair.before_image_3, selectedRepair.before_image_3_url, 2],
                        ].filter(([img]) => img).filter(([, , i]) => !removed[i])
                        return (
                          <>
                            {serverList.map(([img, urlF, i]) => (
                              <div key={`s-${i}`} style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                                <Image
                                  src={getUrl(img, urlF)}
                                  alt={`Ảnh trước ${i + 1}`}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                  preview={{ mask: 'Xem ảnh' }}
                                />
                                <Button type="text" danger size="small" style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }} onClick={(e) => { e.stopPropagation(); setBeforeImageRemovedSlots((prev) => { const arr = [...(prev || [])]; arr[i] = true; return arr }) }}>×</Button>
                              </div>
                            ))}
                            {beforeImageFiles.map((f, i) => (
                              <div key={`n-${i}`} style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                                <Image
                                  src={f.preview}
                                  alt={`Ảnh trước mới ${i + 1}`}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                  preview={{ mask: 'Xem ảnh' }}
                                />
                                <Button type="text" danger size="small" style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }} onClick={(e) => { e.stopPropagation(); if (f.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview); beforeImageFilesRef.current = beforeImageFilesRef.current.filter((_, idx) => idx !== i); setBeforeImageFiles([...beforeImageFilesRef.current]) }}>×</Button>
                              </div>
                            ))}
                          </>
                        )
                      })()}
                    </div>
                    {(() => {
                      const removed = beforeImageRemovedSlots || []
                      const serverCount = [selectedRepair.before_image, selectedRepair.before_image_2, selectedRepair.before_image_3].filter((img, i) => img && !removed[i]).length
                      const total = serverCount + beforeImageFiles.length
                      return total < 3 ? (
                        <label
                          htmlFor="detail-before-image-input"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 104,
                            height: 104,
                            border: '1px dashed #d9d9d9',
                            borderRadius: 8,
                            cursor: 'pointer',
                            background: '#fafafa',
                            marginTop: 8,
                          }}
                        >
                          <PlusOutlined style={{ fontSize: 24, color: '#999', marginBottom: 4 }} />
                          <span style={{ fontSize: 12, color: '#999' }}>Upload</span>
                          <span style={{ fontSize: 11, color: '#bbb' }}>(tối đa {3 - total})</span>
                        </label>
                      ) : null
                    })()}
                  </div>
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item label="Ảnh sau sửa chữa (tối đa 3)">
                  <div>
                    <input
                      id="detail-after-image-input"
                      ref={afterImageInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: 'none' }}
                      onChange={handleAfterImageInputChange}
                    />
                    {/* Hiển thị ảnh đã chọn (server + mới) */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                      {(() => {
                        const base = api.defaults.baseURL?.replace('/api', '') || 'http://localhost:8000'
                        const getUrl = (img, urlF) => urlF || (img ? (img.startsWith('http') ? img : base + img) : null)
                        const removed = afterImageRemovedSlots || []
                        const serverList = [
                          [selectedRepair.after_image, selectedRepair.after_image_url, 0],
                          [selectedRepair.after_image_2, selectedRepair.after_image_2_url, 1],
                          [selectedRepair.after_image_3, selectedRepair.after_image_3_url, 2],
                        ].filter(([img]) => img).filter(([, , i]) => !removed[i])
                        return (
                          <>
                            {serverList.map(([img, urlF, i]) => (
                              <div key={`s-${i}`} style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                                <Image
                                  src={getUrl(img, urlF)}
                                  alt={`Ảnh sau ${i + 1}`}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                  preview={{ mask: 'Xem ảnh' }}
                                />
                                <Button type="text" danger size="small" style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }} onClick={(e) => { e.stopPropagation(); setAfterImageRemovedSlots((prev) => { const arr = [...(prev || [])]; arr[i] = true; return arr }) }}>×</Button>
                              </div>
                            ))}
                            {afterImageFiles.map((f, i) => (
                              <div key={`n-${i}`} style={{ position: 'relative', width: 80, height: 80, border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                                <Image
                                  src={f.preview}
                                  alt={`Ảnh sau mới ${i + 1}`}
                                  style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                                  preview={{ mask: 'Xem ảnh' }}
                                />
                                <Button type="text" danger size="small" style={{ position: 'absolute', top: 0, right: 0, minWidth: 24, height: 24, padding: 0, zIndex: 1 }} onClick={(e) => { e.stopPropagation(); if (f.preview?.startsWith?.('blob:')) URL.revokeObjectURL(f.preview); afterImageFilesRef.current = afterImageFilesRef.current.filter((_, idx) => idx !== i); setAfterImageFiles([...afterImageFilesRef.current]) }}>×</Button>
                              </div>
                            ))}
                          </>
                        )
                      })()}
                    </div>
                    {(() => {
                      const removed = afterImageRemovedSlots || []
                      const serverCount = [selectedRepair.after_image, selectedRepair.after_image_2, selectedRepair.after_image_3].filter((img, i) => img && !removed[i]).length
                      const total = serverCount + afterImageFiles.length
                      return total < 3 ? (
                        <label
                          htmlFor="detail-after-image-input"
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 104,
                            height: 104,
                            border: '1px dashed #d9d9d9',
                            borderRadius: 8,
                            cursor: 'pointer',
                            background: '#fafafa',
                            marginTop: 8,
                          }}
                        >
                          <PlusOutlined style={{ fontSize: 24, color: '#999', marginBottom: 4 }} />
                          <span style={{ fontSize: 12, color: '#999' }}>Upload</span>
                          <span style={{ fontSize: 11, color: '#bbb' }}>(tối đa {3 - total})</span>
                        </label>
                      ) : null
                    })()}
                  </div>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        )}
      </Modal>
    </div>
  )
}

export default Repairs
