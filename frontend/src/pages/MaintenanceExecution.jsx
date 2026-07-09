import { useEffect, useState, useMemo, useRef } from 'react'
import {
  Card,
  Row,
  Col,
  Button,
  Space,
  Table,
  Tag,
  Modal,
  Form,
  DatePicker,
  Select,
  InputNumber,
  message,
  Tooltip,
  Alert,
} from 'antd'
import {
  CalendarOutlined,
  FilterOutlined,
  ReloadOutlined,
  PlusOutlined,
  EditOutlined,
  AppstoreOutlined,
  EnvironmentOutlined,
  PrinterOutlined,
  FilePdfOutlined,
  FileExcelOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { filterTechnicianUsers } from '../utils/rolePermissions'
import { fetchFromSchedules } from '../utils/apiCache'
import dayjs from 'dayjs'
import { getHeaderCSS, generateHeaderHTML } from '../utils/reportLogo'
import {
  getZones,
  getBuildingsByZone,
  getBuildingsByCategory,
  getZonesByCategory,
  findCategoryForBuilding,
  getCategories,
} from './Maintenance/utils'
import { useBuildingsTree, useSystemTypes, useOperatingYears, useSchedules, useAllBuildings } from './Maintenance/hooks'

// Key riêng cho trang Kế hoạch thực hiện - không đồng bộ với các trang khác
const EXECUTION_PLAN_OPERATING_YEAR_KEY = 'execution_plan_operating_year'

const getInitialOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(EXECUTION_PLAN_OPERATING_YEAR_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

const EXECUTION_PLAN_STATUS_OPTIONS = [
  { value: 'planning', text: 'Lập kế hoạch', color: 'blue' },
  { value: 'approved', text: 'Đồng ý', color: 'green' },
  { value: 'rejected', text: 'Không đồng ý', color: 'red' },
]

const getExecutionPlanStatusMeta = (value) => {
  return EXECUTION_PLAN_STATUS_OPTIONS.find((o) => o.value === value) || EXECUTION_PLAN_STATUS_OPTIONS[0]
}

const MaintenanceExecution = () => {
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const [executionPlans, setExecutionPlans] = useState([])
  const [executionLoading, setExecutionLoading] = useState(false)
  const [updatingExecutionStatusGroupKeys, setUpdatingExecutionStatusGroupKeys] = useState([])
  const [selectedExecutionGroupKeys, setSelectedExecutionGroupKeys] = useState([])
  const [executionFilterVisible, setExecutionFilterVisible] = useState(false)
  const [executionModalVisible, setExecutionModalVisible] = useState(false)
  const [editingExecutionBatch, setEditingExecutionBatch] = useState(null)
  const [executionForm] = Form.useForm()
  const [executionUsers, setExecutionUsers] = useState([])
  const [executionPagination, setExecutionPagination] = useState({ current: 1, pageSize: 20 })
  const [executionBuildingSystemTypes, setExecutionBuildingSystemTypes] = useState([])
  const [executionBuildingSystemTypesLoading, setExecutionBuildingSystemTypesLoading] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [batches, setBatches] = useState([])
  const batchesCacheRef = useRef({ operatingYear: null, fetchedAt: 0, data: [] })
  const executionPlansCacheRef = useRef({ operatingYear: null, fetchedAt: 0, data: [] })
  const executionUsersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const executionUsersInflightRef = useRef(null)

  const [executionFilters, setExecutionFilters] = useState({
    category: null,
    zone: null,
    building: null,
    system_type: [],
    execution_plan_status: null,
    dot: null,
    start_date: null,
    end_date: null,
  })

  const { buildingsTree } = useBuildingsTree()
  const { systemTypes } = useSystemTypes()
  const { years: operatingYearsList } = useOperatingYears()
  const { schedules } = useSchedules({ building: null, system_type: null, operating_year: activeOperatingYear })
  const { allBuildings } = useAllBuildings()

  useEffect(() => {
    try {
      // Lưu vào key riêng - không đồng bộ với các trang khác
      localStorage.setItem(EXECUTION_PLAN_OPERATING_YEAR_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  const getBuildingsByZoneId = (zoneId) => {
    if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []
    return getBuildingsByZone(buildingsTree, zoneId)
  }

  const executionCategory = Form.useWatch('category', executionForm)
  const executionZone = Form.useWatch('zone', executionForm)
  const executionZoneOptions = useMemo(() => {
    if (!executionCategory || !buildingsTree) return []
    return getZonesByCategory(buildingsTree, executionCategory)
  }, [executionCategory, buildingsTree])
  const executionBuildingOptions = useMemo(() => {
    if (executionZone) return getBuildingsByZoneId(executionZone)
    if (executionCategory && buildingsTree) return getBuildingsByCategory(buildingsTree, executionCategory)
    return []
  }, [executionZone, executionCategory, buildingsTree])

  const getCategoriesList = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    return getCategories(buildingsTree)
  }

  const getZonesListForFilter = () => {
    if (!buildingsTree || !Array.isArray(buildingsTree)) return []
    if (executionFilters.category) return getZonesByCategory(buildingsTree, executionFilters.category)
    return getZones(buildingsTree)
  }

  const batchDots = useMemo(() => {
    if (!batches || !Array.isArray(batches)) return []
    const dots = [...new Set(batches.map((b) => b.so_thu_tu_dot).filter((d) => d != null))]
    return dots.sort((a, b) => Number(a) - Number(b))
  }, [batches])

  const fetchBatches = async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 2 * 60 * 1000 // fallback local khi lỗi
      const cached = batchesCacheRef.current
      const canUseCache =
        !force &&
        cached &&
        cached.operatingYear === activeOperatingYear &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setBatches(cached.data)
        if (silent) return
      }

      const response = await fetchFromSchedules(api, {
        operating_year: activeOperatingYear,
        timeout: 90000,
        force,
      })
      const data = getResponseData(response)
      const arr = Array.isArray(data) ? data : []
      setBatches(arr)
      batchesCacheRef.current = { operatingYear: activeOperatingYear, fetchedAt: nowMs, data: arr }
    } catch (error) {
      console.error('Error fetching batches:', error)
      if (!silent) setBatches([])
    }
  }

  const fetchExecutionPlans = async (opts = {}) => {
    const { silent = false, force = false } = opts || {}
    try {
      const nowMs = Date.now()
      const ttlMs = 30 * 1000 // 30s - dữ liệu thay đổi không quá thường xuyên
      const cached = executionPlansCacheRef.current
      const canUseCache =
        !force &&
        cached &&
        cached.operatingYear === activeOperatingYear &&
        Array.isArray(cached.data) &&
        cached.data.length > 0 &&
        nowMs - (cached.fetchedAt || 0) < ttlMs

      if (canUseCache) {
        setExecutionPlans(cached.data)
        if (silent) return
      }

      if (!silent) setExecutionLoading(true)
      const response = await api.get('/personnel/tasks/', {
        params: {
          work_type: 'maintenance',
          operating_year: activeOperatingYear,
          from_execution_plan: 1,
          cache_ttl: 30,
        },
      })
      const data = getResponseData(response)
      const list = Array.isArray(data) ? data : []
      // Sắp xếp giảm dần theo execution_date (mới nhất trước) ngay khi nhận từ API
      list.sort((a, b) => {
        const tA = a.execution_date ? dayjs(a.execution_date).valueOf() : 0
        const tB = b.execution_date ? dayjs(b.execution_date).valueOf() : 0
        return tB - tA
      })
      setExecutionPlans(list)
      executionPlansCacheRef.current = { operatingYear: activeOperatingYear, fetchedAt: nowMs, data: list }
    } catch (error) {
      console.error('Error fetching execution plans:', error)
    } finally {
      setExecutionLoading(false)
    }
  }

  useEffect(() => {
    // silent để UI lên nhanh hơn khi có cache
    fetchExecutionPlans({ silent: true })
  }, [activeOperatingYear])

  useEffect(() => {
    fetchBatches({ silent: true })
  }, [activeOperatingYear])

  useEffect(() => {
    const fetchExecutionUsers = async () => {
      const nowMs = Date.now()
      const ttlMs = 5 * 60 * 1000
      const cached = executionUsersCacheRef.current
      if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
        setExecutionUsers(cached.data)
        return cached.data
      }
      if (executionUsersInflightRef.current) return executionUsersInflightRef.current

      try {
        const promise = api.get('/users/', { params: { role: 'technician', status: 'active', cache_ttl: 300 } }).then((response) => {
          const normalized = filterTechnicianUsers(getResponseData(response) || [])
          executionUsersCacheRef.current = { fetchedAt: Date.now(), data: normalized }
          setExecutionUsers(normalized)
          return normalized
        })
        executionUsersInflightRef.current = promise
        return await promise
      } catch (error) {
        console.error('Error fetching users for execution plan:', error)
        return []
      } finally {
        executionUsersInflightRef.current = null
      }
    }
    fetchExecutionUsers()
  }, [])

  const executionBatches = useMemo(() => {
    let filtered = executionPlans
    if (executionFilters.category) {
      const categoryBuildings = getBuildingsByCategory(buildingsTree, executionFilters.category).map((b) => b.id)
      filtered = filtered.filter((item) => categoryBuildings.includes(item.building))
    }
    if (executionFilters.zone) {
      const zoneBuildings = getBuildingsByZoneId(executionFilters.zone).map((b) => b.id)
      filtered = filtered.filter((item) => zoneBuildings.includes(item.building))
    }
    if (executionFilters.building) filtered = filtered.filter((item) => item.building === executionFilters.building)
    if (Array.isArray(executionFilters.system_type) && executionFilters.system_type.length > 0) {
      filtered = filtered.filter((item) => executionFilters.system_type.includes(item.system_type))
    }
    if (executionFilters.execution_plan_status) {
      filtered = filtered.filter(
        (item) => (item.execution_plan_status || 'planning') === executionFilters.execution_plan_status
      )
    }
    if (executionFilters.dot) filtered = filtered.filter((item) => item.so_thu_tu_dot === executionFilters.dot)
    if (executionFilters.start_date || executionFilters.end_date) {
      const startDay = executionFilters.start_date ? dayjs(executionFilters.start_date).startOf('day') : null
      const endDay = executionFilters.end_date ? dayjs(executionFilters.end_date).endOf('day') : null
      filtered = filtered.filter((item) => {
        if (!item.execution_date) return false
        const itemDay = dayjs(item.execution_date)
        if (startDay && itemDay.isBefore(startDay, 'day')) return false
        if (endDay && itemDay.isAfter(endDay, 'day')) return false
        return true
      })
    }
    const groups = {}
    filtered.forEach((task) => {
      const buildingId = task.building
      const buildingName = task.building_name
      const zoneName = task.zone_name
      const execDateKey = task.execution_date ? dayjs(task.execution_date).format('YYYY-MM-DD') : 'no-date'
      const dot = task.so_thu_tu_dot || 1
      const groupKey = `${buildingId || 'no-building'}-${dot}-${execDateKey}`
      if (!groups[groupKey]) {
        groups[groupKey] = {
          group_key: groupKey,
          building: buildingId,
          building_id: buildingId,
          building_name: buildingName,
          zone_name: zoneName,
          execution_date: task.execution_date,
          end_date: task.end_date || null,
          so_thu_tu_dot: dot,
          status: task.status,
          execution_plan_status: task.execution_plan_status || 'planning',
          assignments: [],
          system_type_names: [],
          system_type_id: task.system_type ?? task.system_type_id ?? null,
          system_type: task.system_type ?? task.system_type_id ?? null,
          system_type_name: task.system_type_name || null,
          task_ids: [],
          leader_id: task.leader || task.leader_id || null,
          leader_name: task.leader_name || null,
        }
      }
      const group = groups[groupKey]
      if (task.end_date) {
        const curEnd = group.end_date ? dayjs(group.end_date) : null
        const newEnd = dayjs(task.end_date)
        if (!curEnd || newEnd.isAfter(curEnd)) group.end_date = task.end_date
      }
      const priority = { done: 3, completed: 3, in_progress: 2, planned: 1 }
      const curPri = priority[group.status || 'planned'] || 0
      const newPri = priority[task.status || 'planned'] || 0
      if (newPri > curPri) group.status = task.status

      // Ưu tiên hiển thị trạng thái phê duyệt: rejected > approved > planning
      const approvalPriority = { rejected: 3, approved: 2, planning: 1 }
      const curAp = approvalPriority[group.execution_plan_status || 'planning'] || 0
      const newAp = approvalPriority[task.execution_plan_status || 'planning'] || 0
      if (newAp > curAp) group.execution_plan_status = task.execution_plan_status || 'planning'

      const taskLeaderId = task.leader || task.leader_id || null
      const taskLeaderName = task.leader_name || null
      if (taskLeaderId) {
        if (!group.leader_id) {
          group.leader_id = taskLeaderId
          group.leader_name = taskLeaderName
        } else if (group.leader_id !== taskLeaderId) {
          group.leader_id = null
          group.leader_name = null
        }
      }
      if (Array.isArray(task.assignments)) {
        task.assignments.forEach((a) => {
          if (!a || a.user_id == null) return
          if (!group.assignments.some((x) => x.user_id === a.user_id)) group.assignments.push(a)
        })
      }
      if (task.system_type_name && !group.system_type_names.includes(task.system_type_name)) {
        group.system_type_names.push(task.system_type_name)
      }
      if (task.id != null && !group.task_ids.includes(task.id)) group.task_ids.push(task.id)
    })
    const groupedArray = Object.values(groups)
    // Giảm dần theo Ngày bắt đầu: dòng 1 (STT 1) luôn là ngày mới nhất
    return groupedArray.sort((a, b) => {
      const dateA = a.execution_date ? dayjs(a.execution_date).startOf('day').valueOf() : 0
      const dateB = b.execution_date ? dayjs(b.execution_date).startOf('day').valueOf() : 0
      if (dateB !== dateA) return dateB - dateA // mới nhất trước (giảm dần)
      const nameA = (a.building_name || '').toLowerCase()
      const nameB = (b.building_name || '').toLowerCase()
      return nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
    })
  }, [executionPlans, executionFilters, buildingsTree])

  const handleOpenExecutionModal = (batch) => {
    setEditingExecutionBatch(batch || null)
    executionForm.resetFields()
    setExecutionBuildingSystemTypes([])
    if (batch) {
      executionForm.setFieldsValue({
        execution_date: batch.execution_date ? dayjs(batch.execution_date) : null,
        end_date: batch.end_date ? dayjs(batch.end_date) : null,
        user_ids: Array.isArray(batch.assignments)
          ? batch.assignments.map((a) => a.user_id).filter((id) => id != null)
          : [],
      })
    }
    setExecutionModalVisible(true)
  }

  const handleSaveExecutionPlan = async () => {
    try {
      const values = await executionForm.validateFields()
      const executionDate = values.execution_date?.format('YYYY-MM-DD')
      if (!executionDate) {
        message.error('Vui lòng chọn ngày bắt đầu thực hiện')
        return
      }
      if (editingExecutionBatch) {
        const buildingId = editingExecutionBatch.building_id ?? editingExecutionBatch.building
        const systemTypeId = editingExecutionBatch.system_type_id ?? editingExecutionBatch.system_type
        const dotNumber = editingExecutionBatch.so_thu_tu_dot ?? values.so_thu_tu_dot
        const taskIds = Array.isArray(editingExecutionBatch.task_ids) ? editingExecutionBatch.task_ids : []
        if (!buildingId || !systemTypeId || !dotNumber) {
          message.error('Thiếu thông tin Công trình / Hệ thống / Đợt')
          return
        }
        if (taskIds.length > 0) {
          await Promise.all(
            taskIds.map((taskId) =>
              api.patch(`/personnel/tasks/${taskId}/`, {
                execution_date: executionDate,
                end_date: values.end_date?.format('YYYY-MM-DD') || null,
                user_ids: values.user_ids || [],
              })
            )
          )
          message.success('Cập nhật kế hoạch thực hiện bảo trì thành công')
        } else {
          await api.post('/personnel/tasks/', {
            building: buildingId,
            system_type: systemTypeId,
            work_type: 'maintenance',
            so_thu_tu_dot: dotNumber,
            execution_date: executionDate,
            end_date: values.end_date?.format('YYYY-MM-DD') || null,
            user_ids: values.user_ids || [],
            role: 'Nhân viên kỹ thuật',
            status: 'active',
            from_execution_plan: true,
            execution_plan_status: 'planning',
          })
          message.success('Đã tạo kế hoạch thực hiện bảo trì')
        }
      } else {
        const buildingId = values.building
        const systemTypeIds = Array.isArray(values.system_type_ids) ? values.system_type_ids : []
        const dotNumber = values.so_thu_tu_dot
        if (!buildingId || !dotNumber || systemTypeIds.length === 0) {
          message.error('Vui lòng chọn đầy đủ Danh mục, Khu vực, Công trình, Hệ thống và Đợt')
          return
        }
        await Promise.all(
          systemTypeIds.map((systemTypeId) =>
            api.post('/personnel/tasks/', {
              building: buildingId,
              system_type: systemTypeId,
              work_type: 'maintenance',
              so_thu_tu_dot: dotNumber,
              execution_date: executionDate,
              end_date: values.end_date?.format('YYYY-MM-DD') || null,
              user_ids: values.user_ids || [],
              role: 'Nhân viên kỹ thuật',
              status: 'active',
              from_execution_plan: true,
              execution_plan_status: 'planning',
            })
          )
        )
        message.success('Đã tạo kế hoạch thực hiện bảo trì cho các hệ thống đã chọn')
      }
      setExecutionModalVisible(false)
      setEditingExecutionBatch(null)
      executionForm.resetFields()
      fetchExecutionPlans()
      fetchBatches()
    } catch (error) {
      console.error('Error saving execution plan:', error)
      const errorMsg =
        error.response?.data?.error || error.response?.data?.detail || error.message || 'Không thể lưu kế hoạch thực hiện'
      message.error(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg))
    }
  }

  const handleDeleteSelectedExecutionPlans = () => {
    if (!selectedExecutionGroupKeys?.length) {
      message.warning('Vui lòng chọn ít nhất một kế hoạch để xoá')
      return
    }
    Modal.confirm({
      title: 'Xác nhận xoá kế hoạch',
      content: `Bạn có chắc chắn muốn xoá ${selectedExecutionGroupKeys.length} kế hoạch thực hiện đã chọn?`,
      okText: 'Xoá',
      okType: 'danger',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          const taskIdsToDelete = executionBatches
            .filter((group) => selectedExecutionGroupKeys.includes(group.group_key))
            .flatMap((group) => group.task_ids || [])
          if (!taskIdsToDelete.length) {
            message.warning('Không tìm thấy task nào để xoá')
            return
          }
          await Promise.all(taskIdsToDelete.map((id) => api.delete(`/personnel/tasks/${id}/`)))
          message.success('Đã xoá kế hoạch thực hiện đã chọn')
          setSelectedExecutionGroupKeys([])
          fetchExecutionPlans()
          fetchBatches()
        } catch (error) {
          console.error('Error deleting execution plans:', error)
          message.error(error.response?.data?.detail || error.message || 'Không thể xoá kế hoạch')
        }
      },
    })
  }

  const handleChangeExecutionPlanStatus = async (groupRecord, nextStatus) => {
    const groupKey = groupRecord?.group_key
    const taskIds = Array.isArray(groupRecord?.task_ids) ? groupRecord.task_ids : []
    if (!groupKey || taskIds.length === 0) {
      message.error('Không tìm thấy task để cập nhật trạng thái')
      return
    }
    setUpdatingExecutionStatusGroupKeys((prev) => (prev.includes(groupKey) ? prev : [...prev, groupKey]))
    try {
      await Promise.all(taskIds.map((id) => api.patch(`/personnel/tasks/${id}/`, { execution_plan_status: nextStatus })))
      setExecutionPlans((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) => (taskIds.includes(t.id) ? { ...t, execution_plan_status: nextStatus } : t))
      )
      const meta = getExecutionPlanStatusMeta(nextStatus)
      message.success(`Đã cập nhật trạng thái: "${meta.text}"`)
    } catch (error) {
      console.error('Error updating execution plan status:', error)
      message.error(error.response?.data?.detail || error.message || 'Không thể cập nhật trạng thái')
    } finally {
      setUpdatingExecutionStatusGroupKeys((prev) => prev.filter((k) => k !== groupKey))
    }
  }

  const handleExportExecutionExcel = () => {
    if (!executionBatches?.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    try {
      setExportLoading(true)
      const headers = ['STT', 'Ngày bắt đầu', 'Ngày kết thúc', 'Nhân viên', 'Công trình', 'Hệ thống', 'Đợt', 'Trạng thái']
      const rows = executionBatches.map((item, index) => {
        const nhanVien =
          Array.isArray(item.assignments) && item.assignments.length > 0
            ? item.assignments.map((a) => a.user_name).filter(Boolean).join('; ')
            : ''
        const heThong =
          Array.isArray(item.system_type_names) && item.system_type_names.length > 0
            ? item.system_type_names.join('; ')
            : ''
        const statusText = getExecutionPlanStatusMeta(item.execution_plan_status || 'planning').text
        return [
          index + 1,
          item.execution_date ? dayjs(item.execution_date).format('DD/MM/YYYY') : '-',
          item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY') : '-',
          nhanVien || '-',
          item.building_name || '',
          heThong || '',
          item.so_thu_tu_dot != null ? `Đợt ${item.so_thu_tu_dot}` : '',
          statusText,
        ]
      })
      const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
      const hotline = '028 6264 8569'
      const csvContent = [
        `"${companyName}"`,
        `"Hotline: ${hotline}"`,
        '"BẢNG KẾ HOẠCH THỰC HIỆN BẢO TRÌ"',
        `"Ngày xuất: ${dayjs().format('DD/MM/YYYY HH:mm')}"`,
        '',
        headers.join(','),
        ...rows.map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')),
      ].join('\n')
      const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `BaoCao_KeHoach_ThucHien_${dayjs().format('YYYYMMDD_HHmmss')}.csv`
      link.style.visibility = 'hidden'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      message.success('Xuất file Excel thành công!')
    } catch (error) {
      message.error('Lỗi khi xuất file Excel')
    } finally {
      setExportLoading(false)
    }
  }

  const handleExportExecutionPDF = async () => {
    if (!executionBatches?.length) {
      message.warning('Không có dữ liệu để xuất')
      return
    }
    const printWindow = window.open('', '_blank')
    const companyName = 'Công Ty TNHH TV TM DV Gia Bảo'
    const hotline = '028 6264 8569'
    const headerHtml = await generateHeaderHTML({
      companyName,
      hotline,
      title: 'BẢNG KẾ HOẠCH THỰC HIỆN BẢO TRÌ',
      subtitle: '',
      exportDate: dayjs().format('DD/MM/YYYY HH:mm'),
    })
    const rowsHtml = executionBatches
      .map((item, index) => {
        const nhanVien =
          Array.isArray(item.assignments) && item.assignments.length > 0
            ? item.assignments.map((a) => a.user_name).filter(Boolean).join(', ')
            : '-'
        const heThong =
          Array.isArray(item.system_type_names) && item.system_type_names.length > 0
            ? item.system_type_names.join(', ')
            : '-'
        const statusText = getExecutionPlanStatusMeta(item.execution_plan_status || 'planning').text
        return `
          <tr>
            <td>${index + 1}</td>
            <td>${item.execution_date ? dayjs(item.execution_date).format('DD/MM/YYYY') : '-'}</td>
            <td>${item.end_date ? dayjs(item.end_date).format('DD/MM/YYYY') : '-'}</td>
            <td>${nhanVien}</td>
            <td>${item.building_name || '-'}</td>
            <td>${heThong}</td>
            <td>${item.so_thu_tu_dot != null ? `Đợt ${item.so_thu_tu_dot}` : '-'}</td>
            <td>${statusText}</td>
          </tr>
        `
      })
      .join('')
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Bảng Kế hoạch Thực hiện Bảo trì</title>
        <style>
          @page { margin: 20mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; }
          ${getHeaderCSS(false)}
          .header { margin-bottom: 5px !important; padding-bottom: 10px !important; }
          .header h1 { color: #52c41a; }
          .filter-info { margin-bottom: 20px; padding: 15px; background: #f5f5f5; border-radius: 8px; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; }
          th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
          th { background-color: #52c41a; color: white; }
          tr:nth-child(even) { background-color: #f9f9f9; }
        </style>
      </head>
      <body>
        ${headerHtml}
        <div class="filter-info"><p><strong>Tổng số kế hoạch thực hiện:</strong> ${executionBatches.length}</p></div>
        <table>
          <thead>
            <tr>
              <th>STT</th><th>Ngày bắt đầu</th><th>Ngày kết thúc</th><th>Nhân viên</th><th>Công trình</th><th>Hệ thống</th><th>Đợt</th><th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
      </html>
    `)
    printWindow.document.close()
    setTimeout(() => printWindow.print(), 250)
    message.success('Đang mở cửa sổ in PDF...')
  }

  const handlePrintExecution = async () => {
    if (!executionBatches?.length) {
      message.warning('Không có dữ liệu để in')
      return
    }
    await handleExportExecutionPDF()
    message.success('Đang mở cửa sổ in...')
  }

  const executionColumns = [
    { title: 'STT', key: 'stt', width: 60, fixed: 'left', render: (_, __, index) => index + 1 },
    {
      title: 'Danh mục',
      dataIndex: 'category_name',
      key: 'category_name',
      width: 150,
      render: (text, record) => {
        let categoryName = text
        const buildingId = record.building || record.building_id
        if (!categoryName && buildingId && buildingsTree) {
          const category = findCategoryForBuilding(buildingsTree, buildingId)
          categoryName = category?.name || null
        }
        return (
          <Space>
            <AppstoreOutlined style={{ color: '#722ed1' }} />
            <span>{categoryName || '-'}</span>
          </Space>
        )
      },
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
    { title: 'Công trình', dataIndex: 'building_name', key: 'building_name', width: 200 },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_names',
      key: 'system_type_names',
      width: 220,
      render: (_, record) => {
        const names = Array.isArray(record.system_type_names) ? record.system_type_names : record.system_type_name ? [record.system_type_name] : []
        if (!names.length) return '-'
        return (
          <Space wrap>
            {names.map((name) => (
              <Tag key={name}>{name}</Tag>
            ))}
          </Space>
        )
      },
    },
    {
      title: 'Ngày bắt đầu',
      dataIndex: 'execution_date',
      key: 'execution_date',
      width: 150,
      sorter: (a, b) => {
        const dA = a.execution_date ? dayjs(a.execution_date).startOf('day').valueOf() : 0
        const dB = b.execution_date ? dayjs(b.execution_date).startOf('day').valueOf() : 0
        return dB - dA // giảm dần: mới nhất trước
      },
      render: (date) =>
        date ? (
          <Space>
            <CalendarOutlined style={{ color: '#1890ff' }} />
            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
          </Space>
        ) : '-',
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'end_date',
      key: 'end_date',
      width: 150,
      render: (date) =>
        date ? (
          <Space>
            <CalendarOutlined style={{ color: '#52c41a' }} />
            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
          </Space>
        ) : '-',
    },
    {
      title: 'Nhân viên',
      dataIndex: 'assignments',
      key: 'assignments',
      width: 220,
      render: (assignments) =>
        assignments?.length ? (
          <Space wrap>
            {assignments.map((a) => (
              <Tag key={a.user_id}>{a.user_name}</Tag>
            ))}
          </Space>
        ) : '-',
    },
    {
      title: 'Trạng Thái',
      dataIndex: 'execution_plan_status',
      key: 'execution_plan_status',
      width: 160,
      render: (_, record) => {
        const value = record?.execution_plan_status || 'planning'
        const isUpdating = updatingExecutionStatusGroupKeys.includes(record?.group_key)
        return (
          <Select
            size="small"
            value={value}
            style={{ width: 150 }}
            disabled={isUpdating}
            loading={isUpdating}
            onChange={(v) => handleChangeExecutionPlanStatus(record, v)}
            options={EXECUTION_PLAN_STATUS_OPTIONS.map((o) => ({
              value: o.value,
              label: <Tag color={o.color} style={{ marginInlineEnd: 0 }}>{o.text}</Tag>,
            }))}
          />
        )
      },
    },
    {
      title: 'Đợt',
      dataIndex: 'so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 80,
      align: 'center',
      render: (value) => `Đợt ${value}`,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 80,
      fixed: 'right',
      render: (_, record) => (
        <Tooltip title="Chỉnh sửa">
          <Button type="link" size="small" icon={<EditOutlined />} onClick={() => handleOpenExecutionModal(record)} />
        </Tooltip>
      ),
    },
  ]

  return (
    <div style={{ padding: 24 }}>
      <Card
        title={
          <Space>
            <CalendarOutlined style={{ color: '#52c41a' }} />
            <span>Kế hoạch thực hiện</span>
          </Space>
        }
        extra={
          <Space wrap>
            <Button icon={<PrinterOutlined />} onClick={handlePrintExecution} loading={exportLoading}>
              In
            </Button>
            <Button icon={<FileExcelOutlined />} onClick={handleExportExecutionExcel} loading={exportLoading}>
              Xuất Excel
            </Button>
            <Button icon={<FilePdfOutlined />} onClick={handleExportExecutionPDF} loading={exportLoading}>
              Xuất PDF
            </Button>
          </Space>
        }
      >
        <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'flex-start', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Space wrap>
            <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm vận hành:</span>
            <Select
              value={activeOperatingYear}
              onChange={setActiveOperatingYear}
              style={{ minWidth: 130 }}
              placeholder="Chọn năm"
              options={(() => {
                const currentYear = dayjs().year()
                const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
                const merged = [...new Set([currentYear, activeOperatingYear, ...fromApi, ...Array.from({ length: 8 }, (_, i) => currentYear - 5 + i)])].filter(
                  (y) => Number.isInteger(y) && y >= 2000 && y <= 2100
                )
                return merged.sort((a, b) => b - a).map((y) => ({ value: y, label: `Năm ${y}` }))
              })()}
            />
          </Space>
          <Space wrap>
            <Button icon={<FilterOutlined />} onClick={() => setExecutionFilterVisible(!executionFilterVisible)}>
              Bộ lọc
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => { fetchExecutionPlans({ force: true }); fetchBatches({ force: true }); }}>
              Làm mới
            </Button>
            <Button danger disabled={selectedExecutionGroupKeys.length === 0} onClick={handleDeleteSelectedExecutionPlans}>
              Xoá đã chọn ({selectedExecutionGroupKeys.length || 0})
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => handleOpenExecutionModal(null)}>
              Thêm kế hoạch
            </Button>
          </Space>
        </div>

        {executionFilterVisible && (
          <Card size="small" style={{ marginBottom: 16, borderRadius: 16, backgroundColor: '#f5f5f5', padding: 12 }}>
            <Row gutter={[8, 8]} align="middle" wrap>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Từ ngày</div>
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY"
                  value={executionFilters.start_date}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, start_date: value || null }))}
                  placeholder="Chọn ngày bắt đầu"
                />
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Đến ngày</div>
                <DatePicker
                  style={{ width: '100%' }}
                  format="DD/MM/YYYY"
                  value={executionFilters.end_date}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, end_date: value || null }))}
                  placeholder="Chọn ngày kết thúc"
                />
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Danh mục</div>
                <Select
                  placeholder="Chọn danh mục"
                  value={executionFilters.category}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, category: value || null, zone: null, building: null }))}
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                >
                  {getCategoriesList().map((cat) => (
                    <Select.Option key={cat.id} value={cat.id} label={cat.name}>{cat.name}</Select.Option>
                  ))}
                </Select>
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Khu vực</div>
                <Select
                  placeholder="Chọn khu vực"
                  value={executionFilters.zone}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, zone: value || null, building: null }))}
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                >
                  {getZonesListForFilter().map((z) => (
                    <Select.Option key={z.id} value={z.id} label={z.name}>{z.name}</Select.Option>
                  ))}
                </Select>
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Công trình</div>
                <Select
                  placeholder="Chọn công trình"
                  value={executionFilters.building}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, building: value || null }))}
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                >
                  {executionFilters.zone
                    ? getBuildingsByZoneId(executionFilters.zone).map((b) => (
                        <Select.Option key={b.id} value={b.id} label={b.name}>{b.name}</Select.Option>
                      ))
                    : executionFilters.category
                    ? getBuildingsByCategory(buildingsTree, executionFilters.category).map((b) => (
                        <Select.Option key={b.id} value={b.id} label={b.name}>{b.name}</Select.Option>
                      ))
                    : (allBuildings || []).map((b) => (
                        <Select.Option key={b.id} value={b.id} label={b.name}>{b.name}</Select.Option>
                      ))}
                </Select>
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Hệ thống</div>
                <Select
                  mode="multiple"
                  placeholder="Chọn hệ thống"
                  value={executionFilters.system_type}
                  onChange={(values) => setExecutionFilters((prev) => ({ ...prev, system_type: Array.isArray(values) ? values : [] }))}
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                >
                  {(systemTypes || []).map((st) => (
                    <Select.Option key={st.id} value={st.id} label={st.name}>{st.name}</Select.Option>
                  ))}
                </Select>
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Đợt</div>
                <Select
                  placeholder="Chọn đợt"
                  value={executionFilters.dot}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, dot: value || null }))}
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                >
                  {batchDots.map((dot) => (
                    <Select.Option key={dot} value={dot} label={`Đợt ${dot}`}>Đợt {dot}</Select.Option>
                  ))}
                </Select>
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: '#666' }}>Trạng thái</div>
                <Select
                  placeholder="Chọn trạng thái"
                  value={executionFilters.execution_plan_status}
                  onChange={(value) => setExecutionFilters((prev) => ({ ...prev, execution_plan_status: value || null }))}
                  style={{ width: '100%' }}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                >
                  {EXECUTION_PLAN_STATUS_OPTIONS.map((s) => (
                    <Select.Option key={s.value} value={s.value} label={s.text}>
                      <Tag color={s.color} style={{ marginInlineEnd: 0 }}>{s.text}</Tag>
                    </Select.Option>
                  ))}
                </Select>
              </Col>
              <Col flex="1 1 0" style={{ minWidth: 150 }}>
                <div style={{ marginBottom: 2, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                <Button
                  icon={<ReloadOutlined />}
                  style={{ width: '100%' }}
                  onClick={() =>
                    setExecutionFilters({
                      category: null,
                      zone: null,
                      building: null,
                      system_type: [],
                      execution_plan_status: null,
                      dot: null,
                      start_date: null,
                      end_date: null,
                    })
                  }
                >
                  Đặt lại bộ lọc
                </Button>
              </Col>
            </Row>
          </Card>
        )}

        <Table
          columns={executionColumns}
          dataSource={executionBatches}
          rowKey={(record) => record.group_key}
          loading={executionLoading}
          rowSelection={{
            selectedRowKeys: selectedExecutionGroupKeys,
            onChange: (keys) => setSelectedExecutionGroupKeys(keys),
          }}
          pagination={{
            current: Math.min(
              executionPagination.current,
              Math.max(1, Math.ceil(executionBatches.length / executionPagination.pageSize) || 1)
            ),
            pageSize: executionPagination.pageSize,
            total: executionBatches.length,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} kế hoạch thực hiện`,
            pageSizeOptions: ['10', '20', '50', '100'],
            onChange: (page, pageSize) => setExecutionPagination((prev) => ({ current: page, pageSize: pageSize || prev.pageSize })),
          }}
          scroll={{ x: 1200 }}
        />
      </Card>

      <Modal
        title={
          <Space>
            <CalendarOutlined style={{ color: '#52c41a' }} />
            <span>{editingExecutionBatch ? 'Sửa kế hoạch thực hiện' : 'Thêm kế hoạch thực hiện'}</span>
          </Space>
        }
        open={executionModalVisible}
        onCancel={() => {
          setExecutionModalVisible(false)
          setEditingExecutionBatch(null)
          executionForm.resetFields()
          setExecutionBuildingSystemTypes([])
        }}
        onOk={handleSaveExecutionPlan}
        width={650}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form form={executionForm} layout="vertical">
          {editingExecutionBatch ? (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              message={
                <div>
                  <div><strong>Công trình:</strong> {editingExecutionBatch.building_name}</div>
                  <div><strong>Hệ thống:</strong> {editingExecutionBatch.system_type_name}</div>
                  <div><strong>Đợt:</strong> Đợt {editingExecutionBatch.so_thu_tu_dot}</div>
                </div>
              }
            />
          ) : (
            <>
              <Form.Item name="category" label="Danh mục">
                <Select placeholder="Chọn danh mục" allowClear showSearch optionFilterProp="label" onChange={() => executionForm.setFieldsValue({ zone: undefined, building: undefined, system_type_ids: undefined })}>
                  {getCategoriesList().map((c) => (<Select.Option key={c.id} value={c.id} label={c.name}>{c.name}</Select.Option>))}
                </Select>
              </Form.Item>
              <Form.Item name="zone" label="Khu vực">
                <Select placeholder={executionCategory ? 'Chọn khu vực' : 'Chọn danh mục trước'} allowClear showSearch optionFilterProp="label" disabled={!executionCategory} options={executionZoneOptions.map((z) => ({ value: z.id, label: z.name }))} onChange={() => executionForm.setFieldsValue({ building: undefined, system_type_ids: undefined })} />
              </Form.Item>
              <Form.Item name="building" label="Công trình" rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}>
                <Select
                  placeholder={executionZone ? 'Chọn công trình' : executionCategory ? 'Chọn khu vực trước' : 'Chọn danh mục trước'}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  disabled={!executionZone && !executionCategory}
                  options={executionBuildingOptions.map((b) => ({ value: b.id, label: b.name }))}
                  onChange={async (buildingId) => {
                    executionForm.setFieldsValue({ system_type_ids: undefined })
                    if (!buildingId) { setExecutionBuildingSystemTypes([]); return }
                    setExecutionBuildingSystemTypesLoading(true)
                    try {
                      const response = await api.get(`/buildings/${buildingId}/`)
                      const building = response?.data
                      let list = Array.isArray(building?.system_types) ? building.system_types : []
                      if (list.length === 0 && Array.isArray(schedules)) {
                        const ids = new Set(schedules.filter((s) => (s.building || s.building_id) === buildingId).map((s) => s.system_type || s.system_type_id).filter(Boolean))
                        const map = (systemTypes || []).reduce((acc, st) => { acc[st.id] = st; return acc }, {})
                        list = Array.from(ids).map((id) => (map[id] ? { id: map[id].id, name: map[id].name || map[id].code || 'Unknown' } : { id, name: String(id) }))
                      }
                      setExecutionBuildingSystemTypes(list.map((st) => ({ id: st.id, name: st.name || st.code || 'Unknown' })))
                    } catch (err) {
                      console.error('Error fetching building system types:', err)
                      setExecutionBuildingSystemTypes([])
                    } finally {
                      setExecutionBuildingSystemTypesLoading(false)
                    }
                  }}
                />
              </Form.Item>
              <Form.Item name="system_type_ids" label="Hệ thống" rules={[{ required: true, message: 'Vui lòng chọn ít nhất một hệ thống' }]} extra="Chỉ hiển thị hệ thống thuộc công trình đã chọn.">
                <Select
                  mode="multiple"
                  placeholder={executionForm.getFieldValue('building') ? (executionBuildingSystemTypes.length === 0 ? 'Đang tải...' : 'Chọn 1 hoặc nhiều hệ thống') : 'Chọn công trình trước'}
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  disabled={!executionForm.getFieldValue('building')}
                  loading={executionBuildingSystemTypesLoading}
                  options={executionBuildingSystemTypes.map((st) => ({ value: st.id, label: st.name }))}
                />
              </Form.Item>
              <Form.Item name="so_thu_tu_dot" label="Đợt" rules={[{ required: true, message: 'Vui lòng nhập số thứ tự đợt' }]}>
                <InputNumber min={1} style={{ width: '100%' }} placeholder="Nhập số thứ tự đợt" />
              </Form.Item>
            </>
          )}
          <Form.Item name="execution_date" label="Ngày bắt đầu thực hiện" rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu thực hiện' }]}>
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder="Chọn ngày bắt đầu" />
          </Form.Item>
          <Form.Item
            name="end_date"
            label="Ngày kết thúc"
            dependencies={['execution_date']}
            rules={[
              {
                validator: (_, value) => {
                  if (!value) return Promise.resolve()
                  const start = executionForm.getFieldValue('execution_date')
                  if (!start) return Promise.resolve()
                  const endDay = dayjs(value).startOf('day')
                  const startDay = dayjs(start).startOf('day')
                  if (endDay.isBefore(startDay)) {
                    return Promise.reject(new Error('Ngày kết thúc không được nhỏ hơn Ngày bắt đầu thực hiện'))
                  }
                  return Promise.resolve()
                },
              },
            ]}
          >
            <DatePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              placeholder="Chọn ngày kết thúc"
              disabledDate={(current) => {
                const start = executionForm.getFieldValue('execution_date')
                if (!start) return false
                return current && current < dayjs(start).startOf('day')
              }}
            />
          </Form.Item>
          <Form.Item name="user_ids" label="Nhân viên thực hiện" rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}>
            <Select
              mode="multiple"
              placeholder="Chọn nhân viên (có thể gõ để tìm kiếm)"
              showSearch
              optionFilterProp="label"
              filterOption={(input, option) => (option?.label ?? '').toString().toLowerCase().includes((input || '').toLowerCase())}
              options={(executionUsers || []).map((u) => ({ value: u.id, label: u.full_name || u.username || String(u.id) }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default MaintenanceExecution
