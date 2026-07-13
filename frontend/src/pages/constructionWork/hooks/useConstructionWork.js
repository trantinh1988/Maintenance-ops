import { useEffect, useState, useMemo, useCallback } from 'react'
import { Form, message } from 'antd'
import dayjs from 'dayjs'
import api, { getResponseData, getAllPaginatedData } from '../../../utils/api'
import { filterTechnicianUsers, filterTechDepartmentUsers } from '../../../utils/rolePermissions'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../../Maintenance/hooks'
import { countByStatus, sortConstructionWorks } from '../../../utils/constructionWorkDisplayUtils'
import {
  exportConstructionWorkExcel,
  exportConstructionWorkPDF,
} from '../utils/exportUtils'

const getInitialOperatingYear = () => {
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

const INITIAL_FILTERS = {
  building: null,
  system: null,
  status: null,
  search: '',
  date_range: null,
  leader: null,
}

function resolveEmployeeIds(record) {
  if (record.assignments && Array.isArray(record.assignments) && record.assignments.length > 0) {
    return record.assignments.map((a) => a.user_id || a.user).filter(Boolean)
  }
  if (record.employee_ids && Array.isArray(record.employee_ids) && record.employee_ids.length > 0) {
    return record.employee_ids.filter(Boolean)
  }
  const employeeId = record.employee_id || record.employee
  return employeeId ? [employeeId] : []
}

function normalizeDateForForm(dateValue, defaultHour) {
  if (!dateValue) return null
  const d = dayjs(dateValue)
  if (d.format('HH:mm') === '00:00') {
    return d.hour(defaultHour).minute(0).second(0).millisecond(0)
  }
  return d
}

export function useConstructionWork() {
  const [loading, setLoading] = useState(false)
  const [constructionWorks, setConstructionWorks] = useState([])
  const [users, setUsers] = useState([])
  const [modalVisible, setModalVisible] = useState(false)
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [editingWork, setEditingWork] = useState(null)
  const [viewingWork, setViewingWork] = useState(null)
  const [exportLoading] = useState(false)
  const [form] = Form.useForm()
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [filterVisible, setFilterVisible] = useState(false)
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()
  const [filters, setFilters] = useState(INITIAL_FILTERS)

  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  const buildingOptionsFromWorks = useMemo(() => {
    const names = new Set()
    ;(constructionWorks || []).forEach((w) => {
      if (w.building_name && String(w.building_name).trim()) names.add(String(w.building_name).trim())
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [constructionWorks])

  const systemOptionsFromWorks = useMemo(() => {
    const systems = new Set()
    ;(constructionWorks || []).forEach((w) => {
      if (w.system && String(w.system).trim()) systems.add(String(w.system).trim())
    })
    return Array.from(systems).sort((a, b) => a.localeCompare(b))
  }, [constructionWorks])

  const statusCounts = useMemo(() => countByStatus(constructionWorks), [constructionWorks])

  const sortedConstructionWorks = useMemo(
    () => sortConstructionWorks(constructionWorks),
    [constructionWorks]
  )

  const fetchConstructionWorks = useCallback(async () => {
    try {
      setLoading(true)
      const params = { ...filters }
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      if (params.date_range && Array.isArray(params.date_range) && params.date_range.length === 2) {
        params['date_range[]'] = [
          params.date_range[0].format('YYYY-MM-DD'),
          params.date_range[1].format('YYYY-MM-DD'),
        ]
        delete params.date_range
      }

      let data = await getAllPaginatedData('/construction-works/', params)
      data = sortConstructionWorks(data)

      setConstructionWorks(data)
      setPagination((prev) => ({ ...prev, current: 1 }))
    } catch (error) {
      console.error('[ConstructionWork] Error fetching construction works:', error)
      message.error('Lỗi khi tải danh sách công việc thi công')
      setConstructionWorks([])
    } finally {
      setLoading(false)
    }
  }, [filters, activeOperatingYear])

  const fetchUsers = useCallback(async () => {
    try {
      const response = await api.get('/users', { params: { status: 'active' } })
      setUsers(filterTechDepartmentUsers(getResponseData(response) || []))
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }, [])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  useEffect(() => {
    fetchConstructionWorks()
  }, [fetchConstructionWorks])

  const refreshAfterMutation = useCallback(async () => {
    try {
      setLoading(true)
      const response = await api.get('/construction-works/', { params: filters })
      const data = sortConstructionWorks(getResponseData(response) || [])
      setConstructionWorks(data)
    } catch (error) {
      console.error('[ConstructionWork] Error fetching after mutation:', error)
    } finally {
      setLoading(false)
    }
  }, [filters])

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
    const employeeValue = resolveEmployeeIds(record)

    form.setFieldsValue({
      ...record,
      building_name: record.building_name || '',
      employee: employeeValue,
      start_date: normalizeDateForForm(record.start_date, 8),
      end_date: normalizeDateForForm(record.end_date, 17),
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
    try {
      const employeeIds = Array.isArray(values.employee)
        ? values.employee
        : values.employee
          ? [values.employee]
          : []

      const { employee, ...restValues } = values
      const baseData = {
        ...restValues,
        building_name: values.building_name || '',
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DDTHH:mm:ss') : null,
        end_date: values.end_date ? values.end_date.format('YYYY-MM-DDTHH:mm:ss') : null,
      }

      if (editingWork) {
        const updateData = {
          ...baseData,
          employee: employeeIds[0] || null,
          employee_ids: employeeIds,
        }

        try {
          await api.put(`/construction-works/${editingWork.id}/`, updateData)
          message.success('Đã cập nhật công việc thi công thành công')
        } catch (error) {
          console.error('[ConstructionWork] Error updating record:', error)
          const errorDetail =
            error.response?.data?.detail ||
            (typeof error.response?.data === 'string'
              ? error.response.data
              : JSON.stringify(error.response?.data)) ||
            'Lỗi không xác định'
          message.error(`Lỗi khi cập nhật công việc thi công: ${errorDetail}`)
          return
        }

        setModalVisible(false)
        setEditingWork(null)
        form.resetFields()
        await new Promise((resolve) => setTimeout(resolve, 500))
        await refreshAfterMutation()
        return
      }

      if (!editingWork) {
        if (employeeIds.length === 0) {
          message.error('Vui lòng chọn ít nhất một nhân viên')
          return
        }

        const data = {
          ...baseData,
          employee: employeeIds[0] || null,
          employee_ids: employeeIds,
        }

        try {
          await api.post('/construction-works/', data)
          message.success('Đã tạo công việc thi công thành công')
        } catch (error) {
          console.error('[ConstructionWork] Error creating record:', error)
          const errorDetail =
            error.response?.data?.detail ||
            (typeof error.response?.data === 'string'
              ? error.response.data
              : JSON.stringify(error.response?.data)) ||
            'Lỗi không xác định'
          message.error(`Lỗi khi tạo công việc thi công: ${errorDetail}`)
          return
        }

        setModalVisible(false)
        setEditingWork(null)
        form.resetFields()
        await new Promise((resolve) => setTimeout(resolve, 500))
        await refreshAfterMutation()
      }
    } catch (error) {
      console.error('[ConstructionWork] Error submitting:', error)
      const errorMessage =
        error.response?.data?.detail ||
        (error.response?.data?.building_name ? error.response.data.building_name.join(', ') : null) ||
        (editingWork ? 'Lỗi khi cập nhật công việc thi công' : 'Lỗi khi tạo công việc thi công')
      message.error(errorMessage)
    }
  }

  const handleFilterChange = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }

  const handleReset = () => {
    setFilters(INITIAL_FILTERS)
  }

  const handlePrint = () => exportConstructionWorkPDF(constructionWorks, users)
  const handleExportExcel = () => exportConstructionWorkExcel(constructionWorks, users)
  const handleExportPDF = () => exportConstructionWorkPDF(constructionWorks, users)

  return {
    loading,
    constructionWorks,
    sortedConstructionWorks,
    users,
    modalVisible,
    viewModalVisible,
    editingWork,
    viewingWork,
    exportLoading,
    form,
    pagination,
    filterVisible,
    activeOperatingYear,
    operatingYearsList,
    filters,
    buildingOptionsFromWorks,
    systemOptionsFromWorks,
    statusCounts,
    setModalVisible,
    setViewModalVisible,
    setFilterVisible,
    setActiveOperatingYear,
    setPagination,
    fetchConstructionWorks,
    handleAdd,
    handleEdit,
    handleDelete,
    handleView,
    handleSubmit,
    handleFilterChange,
    handleReset,
    handlePrint,
    handleExportExcel,
    handleExportPDF,
  }
}
