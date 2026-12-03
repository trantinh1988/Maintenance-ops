import { customerFilterFromUrl, customerFilterParams } from '../../../components/customers/useCustomerFilters'
import { customerFieldValue } from '../../../components/customers/customerOptions'
import { siteFieldValue } from '../../../components/customers/useWorkSite'
import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { Form, message } from 'antd'
import { useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import useCompleteWork from '../../../components/workCompletion/useCompleteWork'
import { confirmStaffingRemoval } from '../../../components/staffingReason/askStaffingRemovalReason'
import { nameLookup } from '../../../components/staffingReason/staffingRemovalModel'
import api, {
  getApiErrorMessage,
  getResponseData,
  getResponseObject,
  getAllPaginatedData,
} from '../../../utils/api'
import { filterLeaderUsers, filterTechDepartmentUsers } from '../../../utils/rolePermissions'
import { isProjectManagerRole, isTechnicianRole, hasPermission } from '../../../utils/permissions'
import { useAuthStore } from '../../../store/authStore'
import {
  useOperatingYears,
  useAllBuildings,
  useSystemTypes,
  OPERATING_YEAR_STORAGE_KEY,
} from '../../Maintenance/hooks'
import {
  CONSTRUCTION_DUE_LABELS,
  countByStatus,
  getConstructionStatusAdvanceMeta,
  sortConstructionWorks,
} from '../../../utils/constructionWorkDisplayUtils'
import {
  exportConstructionWorkExcel,
  exportConstructionWorkPDF,
  exportConstructionWorkDetailExcel,
  exportConstructionWorkDetailPDF,
} from '../utils/exportUtils'
import {
  enumerateTaskDates,
  gridToDaysPayload,
  unionUserIdsFromChecked,
  daysToCheckedMap,
  seedCheckedForRange,
  pruneCheckedToDates,
  inferShiftForWorkDate,
} from '../../assignments/staffingUtils'
import { resolveDateFilterBounds } from '../../../components/incidentsRepairs/dateFilterUtils'

/** Đếm theo trạng thái + nhóm cần chú ý (quá hạn, trễ bắt đầu) — khớp backend ?due= */
function countWorks(items) {
  const counts = countByStatus(items)
  const today = dayjs().startOf('day')
  let overdue = 0
  let lateStart = 0
  ;(items || []).forEach((w) => {
    const open = w.status === 'pending' || w.status === 'in_progress'
    if (open && w.end_date && dayjs(w.end_date).startOf('day').isBefore(today)) overdue += 1
    if (w.status === 'pending' && w.start_date && dayjs(w.start_date).startOf('day').isBefore(today)) lateStart += 1
  })
  counts.overdue = overdue
  counts.late_start = lateStart
  return counts
}

const getInitialOperatingYear = () => {
  try {
    const fromUrl = parseInt(new URLSearchParams(window.location.search).get('operating_year'), 10)
    if (Number.isFinite(fromUrl)) return fromUrl
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

const getInitialFilters = () => {
  try {
    const params = new URLSearchParams(window.location.search)
    const status = params.get('status')
    const monthRaw = parseInt(params.get('month'), 10)
    const overviewMonth =
      Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12 ? monthRaw : null
    const search = params.get('search')
    const dueRaw = params.get('due')
    const convertedRaw = params.get('converted_to_warranty')
    const convertedToWarranty =
      convertedRaw != null && ['1', 'true', 'yes'].includes(String(convertedRaw).toLowerCase())
    return {
      ...INITIAL_FILTERS,
      status: convertedToWarranty ? null : (status || null),
      converted_to_warranty: convertedToWarranty || null,
      due: dueRaw && CONSTRUCTION_DUE_LABELS[dueRaw] ? dueRaw : null,
      overviewMonth,
      keyword: search || null,
      ...customerFilterFromUrl(window.location.search),
    }
  } catch (_) {
    return { ...INITIAL_FILTERS, overviewMonth: null }
  }
}

const INITIAL_FILTERS = {
  dateMode: 'day', // 'day' | 'month' | 'range'
  filterDate: null,
  filterMonth: null,
  filterRange: null,
  keyword: null,
  status: null,
  converted_to_warranty: null,
  due: null,
  leader: null,
  building: null,
  system: null,
  customer: null,
  customer_group: null,
  overviewMonth: null,
}

function buildConstructionWorkQueryParams(filters, activeOperatingYear) {
  const params = {}

  // FAB: pin đúng 1 hạng mục
  if (filters.focus_id != null && filters.focus_id !== '') {
    params.id = filters.focus_id
    return params
  }

  if (filters.keyword) params.search = filters.keyword
  if (filters.status) params.status = filters.status
  if (filters.converted_to_warranty) params.converted_to_warranty = 'true'
  if (filters.due) params.due = filters.due
  if (filters.leader) params.leader = filters.leader
  if (filters.building) params.building = filters.building
  if (filters.system) params.system = filters.system
  Object.assign(params, customerFilterParams(filters)) // ?customer= / ?customer_group=

  const bounds = resolveDateFilterBounds(filters)
  if (bounds) {
    params['date_range[]'] = [bounds.start, bounds.end]
  } else if (activeOperatingYear) {
    // Chỉ dùng năm toolbar khi không có lọc ngày/tháng
    params.operating_year = activeOperatingYear
    if (filters.overviewMonth) params.month = filters.overviewMonth
  }

  return params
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
  const { openComplete, completeModal } = useCompleteWork()
  const user = useAuthStore((s) => s.user)
  const isProjectManager = isProjectManagerRole(user)
  const lockOwnLeader = isProjectManager || isTechnicianRole(user)
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const [loading, setLoading] = useState(false)
  const [constructionWorks, setConstructionWorks] = useState([])
  const [users, setUsers] = useState([])
  const [leaderUsers, setLeaderUsers] = useState([])
  const [modalVisible, setModalVisible] = useState(false)
  const [viewModalVisible, setViewModalVisible] = useState(false)
  const [editingWork, setEditingWork] = useState(null)
  const [viewingWork, setViewingWork] = useState(null)
  const [exportLoading] = useState(false)
  const [form] = Form.useForm()
  const [dailyStaffingChecked, setDailyStaffingChecked] = useState(() => new Map())
  const watchedStartDate = Form.useWatch('start_date', form)
  const watchedEndDate = Form.useWatch('end_date', form)
  const [warrantyForm] = Form.useForm()
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [warrantyModalOpen, setWarrantyModalOpen] = useState(false)
  const [warrantyTargetWork, setWarrantyTargetWork] = useState(null)
  const [warrantySubmitting, setWarrantySubmitting] = useState(false)
  const [pendingFiles, setPendingFiles] = useState([])
  const [existingFiles, setExistingFiles] = useState([])
  const [filesToDelete, setFilesToDelete] = useState([])
  const [documentsModalWork, setDocumentsModalWork] = useState(null)
  const [workDocuments, setWorkDocuments] = useState([])
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [viewFiles, setViewFiles] = useState([])
  const [viewFilesLoading, setViewFilesLoading] = useState(false)
  const [exportOptions, setExportOptions] = useState({ open: false, mode: 'pdf', scope: 'list', record: null })
  const [exportOptionsLoading, setExportOptionsLoading] = useState(false)
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()
  const { allBuildings } = useAllBuildings()
  const { systemTypes } = useSystemTypes()
  const [filters, setFilters] = useState(getInitialFilters)

  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  const [nameOptionsFromWorks, setNameOptionsFromWorks] = useState([])
  const [buildingOptionsFromWorks, setBuildingOptionsFromWorks] = useState([])
  const [systemOptionsFromWorks, setSystemOptionsFromWorks] = useState([])

  // Giữ gợi ý ổn định (không mất khi đang lọc)
  useEffect(() => {
    if (!constructionWorks?.length) return
    setNameOptionsFromWorks((prev) => {
      const names = new Set(prev)
      constructionWorks.forEach((w) => {
        if (w.name && String(w.name).trim()) names.add(String(w.name).trim())
      })
      return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
    })
    setBuildingOptionsFromWorks((prev) => {
      const names = new Set(prev)
      constructionWorks.forEach((w) => {
        if (w.building_name && String(w.building_name).trim()) {
          names.add(String(w.building_name).trim())
        }
      })
      return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
    })
    setSystemOptionsFromWorks((prev) => {
      const names = new Set(prev)
      constructionWorks.forEach((w) => {
        if (w.system && String(w.system).trim()) names.add(String(w.system).trim())
      })
      return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
    })
  }, [constructionWorks])

  /** Gợi ý form Công trình */
  const buildingSuggestOptions = useMemo(() => {
    const names = new Set(buildingOptionsFromWorks)
    ;(allBuildings || []).forEach((b) => {
      const name = b?.name && String(b.name).trim()
      if (name) names.add(name)
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [allBuildings, buildingOptionsFromWorks])

  /** Map tên công trình (lowercase) → địa chỉ từ danh mục công trình có sẵn */
  const buildingAddressByName = useMemo(() => {
    const map = {}
    ;(allBuildings || []).forEach((b) => {
      const name = b?.name && String(b.name).trim()
      const address = b?.address && String(b.address).trim()
      if (name && address) {
        map[name.toLowerCase()] = address
      }
    })
    return map
  }, [allBuildings])

  /** Gợi ý form Hệ thống */
  const systemSuggestOptions = useMemo(() => {
    const names = new Set(systemOptionsFromWorks)
    ;(systemTypes || []).forEach((st) => {
      const name = st?.name && String(st.name).trim()
      if (name) names.add(name)
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [systemTypes, systemOptionsFromWorks])

  /** Gợi ý bộ lọc gom: Mã CT + Tên công trình + Hệ thống */
  const keywordSuggestOptions = useMemo(() => {
    const names = new Set([
      ...nameOptionsFromWorks,
      ...buildingSuggestOptions,
      ...systemSuggestOptions,
    ])
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'vi'))
  }, [nameOptionsFromWorks, buildingSuggestOptions, systemSuggestOptions])

  const [statusCounts, setStatusCounts] = useState({})

  const sortedConstructionWorks = useMemo(
    () => sortConstructionWorks(constructionWorks),
    [constructionWorks]
  )

  /** keepPage: tải lại sau thao tác (giữ trang đang xem); mặc định về trang 1 khi đổi bộ lọc */
  const fetchConstructionWorks = useCallback(async ({ keepPage = false } = {}) => {
    try {
      setLoading(true)
      const params = buildConstructionWorkQueryParams(filters, activeOperatingYear)
      // 300 dòng / trang, trang sau gửi song song (trước: 50 dòng nối tiếp → 230 hạng mục = 5 vòng request)
      const loadAll = (p) => getAllPaginatedData('/construction-works/', p, { pageSize: 300, concurrency: 4 })

      // Đếm trên cùng bộ lọc nhưng bỏ trạng thái / chuyển BH / cần xử lý, để thẻ thống kê không về 0 khi đang lọc.
      // Tải cùng lúc với danh sách (trước đây chờ danh sách xong mới tải phần đếm).
      const needsCount = Boolean(filters.status || filters.converted_to_warranty || filters.due)
      const [listData, countData] = await Promise.all([
        loadAll(params),
        needsCount
          ? loadAll(buildConstructionWorkQueryParams(
            { ...filters, status: null, converted_to_warranty: null, due: null },
            activeOperatingYear,
          ))
          : null,
      ])
      const data = sortConstructionWorks(listData)

      setConstructionWorks(data)
      if (!keepPage) setPagination((prev) => ({ ...prev, current: 1 }))
      setStatusCounts(countWorks(countData || data))
    } catch (error) {
      console.error('[ConstructionWork] Error fetching construction works:', error)
      message.error('Lỗi khi tải danh sách công việc thi công')
      setConstructionWorks([])
      setStatusCounts({})
    } finally {
      setLoading(false)
    }
  }, [filters, activeOperatingYear])

  const fetchUsers = useCallback(async () => {
    try {
      const response = await api.get('/users/', { params: { status: 'active' } })
      const allUsers = getResponseData(response) || []
      setUsers(filterTechDepartmentUsers(allUsers))
      setLeaderUsers(filterLeaderUsers(allUsers))
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
      setLeaderUsers([])
    }
  }, [])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  useEffect(() => {
    fetchConstructionWorks()
  }, [fetchConstructionWorks])

  // Sau thao tác: tải lại cả danh sách lẫn số đếm, giữ trang đang xem
  const refreshAfterMutation = useCallback(
    () => fetchConstructionWorks({ keepPage: true }),
    [fetchConstructionWorks],
  )

  const resetFileState = () => {
    setPendingFiles([])
    setExistingFiles([])
    setFilesToDelete([])
  }

  const uploadConstructionWorkFiles = async (workId, files = []) => {
    if (!files.length) return { uploaded: 0, failed: 0, errors: [] }
    let uploaded = 0
    let failed = 0
    const errors = []
    for (const item of files) {
      const file = item.originFileObj || item
      if (!file) continue
      try {
        const fd = new FormData()
        fd.append('construction_work', workId)
        fd.append('name', file.name)
        fd.append('file', file)
        await api.post('/construction-work-files/', fd, {
          timeout: 300000,
          headers: { 'Content-Type': 'multipart/form-data' },
        })
        uploaded += 1
      } catch (error) {
        failed += 1
        const status = error?.response?.status
        if (status === 413) {
          errors.push(`${file.name}: file quá lớn (giới hạn upload server)`)
        } else {
          errors.push(`${file.name}: ${error?.response?.data?.detail || 'upload thất bại'}`)
        }
      }
    }
    return { uploaded, failed, errors }
  }

  const deleteConstructionWorkFiles = async (ids = []) => {
    for (const fileId of ids) {
      await api.delete(`/construction-work-files/${fileId}/`)
    }
  }

  const loadConstructionWorkFiles = async (workId) => {
    const files = await getAllPaginatedData(
      '/construction-work-files/',
      { construction_work: workId },
      { maxPages: 20 }
    )
    setExistingFiles(files)
    setFilesToDelete([])
    return files
  }

  const openWorkDocuments = async (work) => {
    setDocumentsModalWork(work)
    setWorkDocuments([])
    setDocumentsLoading(true)
    try {
      const docs = await getAllPaginatedData(
        '/construction-work-files/',
        { construction_work: work.id },
        { maxPages: 20 }
      )
      setWorkDocuments(
        docs.map((doc) => ({
          ...doc,
          doc_type: 'file',
          _downloadEndpoint: 'construction-work-files',
        }))
      )
    } catch {
      message.error('Không tải được tài liệu hạng mục nhỏ')
    } finally {
      setDocumentsLoading(false)
    }
  }

  const closeWorkDocuments = () => {
    setDocumentsModalWork(null)
    setWorkDocuments([])
  }

  const handleAdd = () => {
    setEditingWork(null)
    setDailyStaffingChecked(new Map())
    form.resetFields()
    resetFileState()
    if (lockOwnLeader && user?.id) {
      form.setFieldsValue({ leader: user.id })
    }
    setModalVisible(true)
  }

  const hydrateDailyStaffing = (record) => {
    const start = normalizeDateForForm(record.start_date, 8)
    const end = normalizeDateForForm(record.end_date, 17)
    const dateCols = enumerateTaskDates(start, end || start)
    const dailyDays = record.daily_staffing?.days
    const hasDaily = Array.isArray(dailyDays) && dailyDays.some(
      (d) => (d.assignments || []).length > 0 || (d.user_ids || []).length > 0,
    )
    if (hasDaily) {
      setDailyStaffingChecked(
        daysToCheckedMap(dailyDays, { rangeStart: start, rangeEnd: end || start }),
      )
    } else {
      // Phiếu cũ đã có pool NV: seed lại ca theo khung giờ (không để trống — tránh lưu days=[] xóa lịch)
      setDailyStaffingChecked(
        seedCheckedForRange(resolveEmployeeIds(record), dateCols, (d) =>
          inferShiftForWorkDate(d, start, end || start),
        ),
      )
    }
  }

  const fillConstructionWorkForm = (record) => {
    form.setFieldsValue({
      ...record,
      building_name: record.building_name || '',
      customer_id: customerFieldValue(record),
      site_id: siteFieldValue(record),
      address: record.address || '',
      contact_person: record.contact_person || '',
      contact_phone: record.contact_phone || '',
      description: record.description || '',
      leader: lockOwnLeader && user?.id ? user.id : record.leader || record.leader_id || null,
      start_date: normalizeDateForForm(record.start_date, 8),
      end_date: normalizeDateForForm(record.end_date, 17),
    })
    hydrateDailyStaffing(record)
  }

  const handleEdit = async (record) => {
    const lockCompleted =
      isProjectManager ||
      (hasPermission(user, 'assignments_construction', 'edit') &&
        !hasPermission(user, 'assignments_construction', 'delete'))
    if (lockCompleted && record?.status === 'completed') {
      message.warning('Hạng mục đã hoàn thành — không thể chỉnh sửa')
      return
    }
    setEditingWork(record)
    resetFileState()
    fillConstructionWorkForm(record)
    setModalVisible(true)
    try {
      // List API không trả description — lấy bản đầy đủ khi mở form sửa
      const res = await api.get(`/construction-works/${record.id}/`)
      const full = getResponseObject(res) || record
      setEditingWork(full)
      fillConstructionWorkForm(full)
      await loadConstructionWorkFiles(record.id)
    } catch {
      message.error('Không tải được chi tiết / tài liệu đính kèm')
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/construction-works/${id}/`)
      message.success('Xóa công việc thi công thành công')
      refreshAfterMutation()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi xóa công việc thi công'))
    }
  }

  const handleAdvanceStatus = async (record) => {
    if (!record?.id) return
    const meta = getConstructionStatusAdvanceMeta(record.status)
    if (!meta?.nextStatus) return
    if (meta.nextStatus === 'completed') {
      // Cùng hộp «Xác nhận hoàn thành» với Sự cố / Sửa chữa / Bảo trì: giờ hoàn thành thực tế, lý do trễ
      openComplete({
        kind: 'construction',
        id: record.id,
        title: [record.name, record.building_name].filter(Boolean).join(' · '),
        submit: (completedAt) => api.patch(`/construction-works/${record.id}/`, {
          status: 'completed',
          ...(completedAt ? { end_date: completedAt } : {}),
        }),
        onDone: () => refreshAfterMutation(),
      })
      return
    }
    try {
      await api.patch(`/construction-works/${record.id}/`, { status: meta.nextStatus })
      message.success(meta.successMessage)
      await refreshAfterMutation()
    } catch (error) {
      message.error(`Lỗi khi chuyển trạng thái: ${getApiErrorMessage(error, 'Lỗi không xác định')}`)
    }
  }

  /** Alias: hoàn thành / chuyển bước trạng thái từ cột thao tác */
  const handleComplete = handleAdvanceStatus

  const openWarrantyModal = async (record) => {
    if (!record || record.status !== 'completed' || record.converted_to_warranty) return
    const lockCompleted =
      isProjectManager ||
      (hasPermission(user, 'assignments_construction', 'edit') &&
        !hasPermission(user, 'assignments_construction', 'delete'))
    if (lockCompleted) {
      message.warning('Không có quyền chuyển bảo hành sau khi hoàn thành')
      return
    }
    let source = record
    try {
      const res = await api.get(`/construction-works/${record.id}/`)
      source = getResponseObject(res) || record
    } catch {
      // Dùng bản list nếu không tải được chi tiết
    }
    setWarrantyTargetWork(source)
    const knownAddress =
      (source.address && String(source.address).trim()) ||
      buildingAddressByName[(source.building_name || '').trim().toLowerCase()] ||
      ''
    warrantyForm.setFieldsValue({
      address: knownAddress || source.building_name || '',
      contact_person: source.contact_person || '',
      contact_phone: source.contact_phone || '',
      content: source.description || '',
      system: source.system || '',
      warranty_months: 12,
      start_date: source.end_date ? dayjs(source.end_date) : dayjs(),
    })
    setWarrantyModalOpen(true)
  }

  const handleConvertToWarranty = async (values) => {
    if (!warrantyTargetWork?.id) return
    try {
      setWarrantySubmitting(true)
      const res = await api.post(`/construction-works/${warrantyTargetWork.id}/convert_to_warranty/`, {
        warranty_months: values.warranty_months,
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : undefined,
        address: values.address || '',
        contact_person: values.contact_person || '',
        contact_phone: values.contact_phone || '',
        content: values.content || '',
        system: values.system || '',
      })
      message.success('Đã chuyển sang công trình bảo hành')
      const warrantyProjectId = getResponseObject(res)?.warranty_project_id
      if (warrantyProjectId) {
        message.info(`ID công trình bảo hành: ${warrantyProjectId}`)
      }
      setWarrantyModalOpen(false)
      setWarrantyTargetWork(null)
      warrantyForm.resetFields()
      await refreshAfterMutation()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể chuyển sang bảo hành'))
    } finally {
      setWarrantySubmitting(false)
    }
  }

  const closeWarrantyModal = () => {
    setWarrantyModalOpen(false)
    setWarrantyTargetWork(null)
    warrantyForm.resetFields()
  }

  const handleView = async (record) => {
    setViewingWork(record)
    setViewModalVisible(true)
    setViewFiles([])
    setViewFilesLoading(true)
    try {
      const [detailRes, docs] = await Promise.all([
        api.get(`/construction-works/${record.id}/`),
        getAllPaginatedData(
          '/construction-work-files/',
          { construction_work: record.id },
          { maxPages: 20 }
        ),
      ])
      setViewingWork(getResponseObject(detailRes) || record)
      setViewFiles(
        docs.map((doc) => ({
          ...doc,
          doc_type: 'file',
          _downloadEndpoint: 'construction-work-files',
        }))
      )
    } catch {
      message.error('Không tải được chi tiết / tài liệu đính kèm')
    } finally {
      setViewFilesLoading(false)
    }
  }

  // Deep-link từ Tổng quan / chuông: status, converted_to_warranty, id, search
  useEffect(() => {
    const searchQ = searchParams.get('search')
    const statusQ = searchParams.get('status')
    const dueQ = searchParams.get('due')
    const convertedRaw = searchParams.get('converted_to_warranty')
    const convertedToWarranty =
      convertedRaw != null && ['1', 'true', 'yes'].includes(String(convertedRaw).toLowerCase())
    const monthRaw = parseInt(searchParams.get('month'), 10)
    const overviewMonth =
      Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12 ? monthRaw : undefined

    const hasListFilters =
      searchQ != null ||
      statusQ != null ||
      dueQ != null ||
      convertedRaw != null ||
      overviewMonth !== undefined

    if (hasListFilters) {
      setFilters((prev) => {
        const next = { ...prev }
        let changed = false
        if (searchQ != null && prev.keyword !== searchQ) {
          next.keyword = searchQ
          changed = true
        }
        if (convertedToWarranty && !prev.converted_to_warranty) {
          next.converted_to_warranty = true
          next.status = null
          changed = true
        } else if (!convertedToWarranty && statusQ != null && prev.status !== statusQ) {
          next.status = statusQ
          next.converted_to_warranty = null
          changed = true
        }
        if (dueQ != null && CONSTRUCTION_DUE_LABELS[dueQ] && prev.due !== dueQ) {
          next.due = dueQ
          changed = true
        }
        if (overviewMonth !== undefined && prev.overviewMonth !== overviewMonth) {
          next.overviewMonth = overviewMonth
          changed = true
        }
        if (changed && prev.focus_id != null) next.focus_id = null
        return changed ? next : prev
      })
    }

    const raw = searchParams.get('id')
    if (!raw) {
      deepLinkHandledRef.current = null
      return
    }
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) return
    if (deepLinkHandledRef.current === id) return
    deepLinkHandledRef.current = id
    setFilters((prev) => ({
      ...prev,
      focus_id: id,
      keyword: searchQ || prev.keyword,
      filterDate: null,
      filterMonth: null,
      filterRange: null,
      status: null,
      converted_to_warranty: null,
      due: null,
    }))
    // &assign=1 (Dashboard «Phân công»): mở form Sửa để xếp người vào lưới
    if (searchParams.get('assign') === '1' && hasPermission(user, 'assignments_construction', 'edit')) handleEdit({ id })
    else handleView({ id })
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    next.delete('assign')
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const closeViewModal = () => {
    setViewModalVisible(false)
    setViewingWork(null)
    setViewFiles([])
  }

  const closeFormModal = () => {
    setModalVisible(false)
    setEditingWork(null)
    setDailyStaffingChecked(new Map())
    form.resetFields()
    resetFileState()
  }

  // Khi đổi khoảng ngày: giữ tick trong giao khoảng mới
  useEffect(() => {
    if (!modalVisible) return
    const cols = enumerateTaskDates(watchedStartDate, watchedEndDate || watchedStartDate)
    if (!cols.length) return
    setDailyStaffingChecked((prev) => pruneCheckedToDates(prev, cols))
  }, [modalVisible, watchedStartDate, watchedEndDate])

  const handleSubmit = async (values) => {
    try {
      // Cho phép tạo/cập nhật chỉ với Mã công trình + Công trình;
      // phân công NV theo ngày có thể bổ sung sau.
      const dateCols = enumerateTaskDates(values.start_date, values.end_date || values.start_date)
      const staffingUserIds = unionUserIdsFromChecked(dailyStaffingChecked)
      const staffingDays = gridToDaysPayload(dateCols, staffingUserIds, dailyStaffingChecked)
        .filter((day) => (day.user_ids || []).length > 0)

      const { employee, excluded_dates: _excludedDates, ...restValues } = values

      const baseData = {
        ...restValues,
        building_name: values.building_name || '',
        address: values.address || '',
        contact_person: values.contact_person || '',
        contact_phone: values.contact_phone || '',
        description: values.description ?? '',
        leader: lockOwnLeader && user?.id ? user.id : values.leader || null,
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DDTHH:mm:ss') : null,
        end_date: values.end_date ? values.end_date.format('YYYY-MM-DDTHH:mm:ss') : null,
        // Không tạo tạm ngưng mới — lưới daily staffing đã thay thế.
        excluded_dates: [],
        employee: staffingUserIds[0] || null,
        employee_ids: staffingUserIds,
        days: staffingDays,
      }

      if (editingWork) {
        const updateData = { ...baseData }
        // Người bị rút khỏi lưới (từ hôm nay) → hỏi nguyên nhân, gửi kèm tin Telegram
        const reasonHeaders = await confirmStaffingRemoval({
          loadBefore: async () => (await api.get(`/construction-works/${editingWork.id}/daily-staffing/`))?.data?.days,
          afterDays: staffingDays,
          nameOf: nameLookup(users, leaderUsers),
        })
        if (reasonHeaders === null) return

        try {
          await api.put(`/construction-works/${editingWork.id}/`, updateData, { headers: reasonHeaders })
          if (filesToDelete.length) {
            await deleteConstructionWorkFiles(filesToDelete)
          }
          if (pendingFiles.length) {
            const { failed, errors } = await uploadConstructionWorkFiles(editingWork.id, pendingFiles)
            if (failed > 0) {
              message.warning(
                `Đã cập nhật hạng mục, nhưng ${failed} file upload thất bại${
                  errors?.[0] ? `: ${errors[0]}` : ''
                }`
              )
            } else {
              message.success('Đã cập nhật công việc thi công thành công')
            }
          } else {
            message.success('Đã cập nhật công việc thi công thành công')
          }
        } catch (error) {
          message.error(
            `Lỗi khi cập nhật công việc thi công: ${getApiErrorMessage(error, 'Lỗi không xác định')}`
          )
          return
        }

        closeFormModal()
        await refreshAfterMutation()
        return
      }

      if (!editingWork) {
        const data = { ...baseData }

        try {
          const res = await api.post('/construction-works/', data)
          const created = getResponseObject(res)
          const workId = created?.id
          if (workId && pendingFiles.length) {
            const { failed, errors } = await uploadConstructionWorkFiles(workId, pendingFiles)
            if (failed > 0) {
              message.warning(
                `Đã tạo hạng mục, nhưng ${failed} file upload thất bại${
                  errors?.[0] ? `: ${errors[0]}` : ''
                }`
              )
            } else {
              message.success('Đã tạo công việc thi công thành công')
            }
          } else {
            message.success('Đã tạo công việc thi công thành công')
          }
        } catch (error) {
          message.error(
            `Lỗi khi tạo công việc thi công: ${getApiErrorMessage(error, 'Lỗi không xác định')}`
          )
          return
        }

        closeFormModal()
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

  /** Đổi nhiều điều kiện một lần (thanh lọc mới), cùng luật với handleFilterChange */
  const patchFilters = (patch) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch }
      if ('status' in patch) next.converted_to_warranty = null
      // Bỏ lọc tháng từ Tổng quan khi người dùng tự chọn thời gian
      if ('dateMode' in patch) next.overviewMonth = null
      if (!('focus_id' in patch) && prev.focus_id != null) next.focus_id = null
      return next
    })
  }

  const handleFilterChange = (key, value) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value }
      if (key === 'dateMode') {
        if (value !== 'day') next.filterDate = null
        if (value !== 'month') next.filterMonth = null
        if (value !== 'range') next.filterRange = null
      }
      if (key === 'status') {
        next.converted_to_warranty = null
      }
      // Bỏ lọc tháng từ Tổng quan khi người dùng tự chọn ngày / tháng
      if (key === 'filterDate' || key === 'filterMonth' || key === 'filterRange') {
        next.overviewMonth = null
      }
      // Đổi bộ lọc thủ công → bỏ pin FAB
      if (key !== 'focus_id' && prev.focus_id != null) {
        next.focus_id = null
      }
      return next
    })
  }

  /** Click card thống kê → lọc theo status hoặc nhóm cần xử lý (bấm lại để bỏ lọc) */
  const handleStatusCardClick = (statusKey) => {
    setFilters((prev) => {
      const isDue = Boolean(CONSTRUCTION_DUE_LABELS[statusKey])
      const next = isDue
        ? { ...prev, due: prev.due === statusKey ? null : statusKey, status: null, converted_to_warranty: null }
        : {
            ...prev,
            status: prev.status === statusKey ? null : statusKey,
            converted_to_warranty: null,
            due: null,
          }
      if (prev.focus_id != null) next.focus_id = null
      return next
    })
    setPagination((prev) => ({ ...prev, current: 1 }))
  }

  const handleReset = () => {
    setFilters(INITIAL_FILTERS)
  }

  const openExportOptions = (mode, scope = 'list', record = null) => {
    setExportOptions({ open: true, mode, scope, record })
  }

  const closeExportOptions = () => {
    setExportOptions((prev) => ({ ...prev, open: false }))
    setExportOptionsLoading(false)
  }

  const handleConfirmExportOptions = async ({ includeDailyDetail }) => {
    setExportOptionsLoading(true)
    try {
      if (exportOptions.scope === 'single' && exportOptions.record) {
        if (exportOptions.mode === 'excel') {
          await exportConstructionWorkDetailExcel(exportOptions.record, users, { includeDailyDetail })
        } else {
          await exportConstructionWorkDetailPDF(exportOptions.record, users, { includeDailyDetail })
        }
      } else if (exportOptions.mode === 'excel') {
        exportConstructionWorkExcel(constructionWorks, users, { includeDailyDetail })
      } else {
        await exportConstructionWorkPDF(constructionWorks, users, { includeDailyDetail })
      }
      closeExportOptions()
    } catch (error) {
      console.error(error)
      setExportOptionsLoading(false)
    }
  }

  const handlePrint = () => openExportOptions('print', 'list')
  const handleExportExcel = () => openExportOptions('excel', 'list')
  const handleExportPDF = () => openExportOptions('pdf', 'list')
  const openSingleExport = (mode) => openExportOptions(mode, 'single', viewingWork)

  return {
    loading,
    constructionWorks,
    sortedConstructionWorks,
    users,
    leaderUsers,
    isProjectManager,
    lockOwnLeader,
    modalVisible,
    viewModalVisible,
    editingWork,
    viewingWork,
    exportLoading,
    form,
    warrantyForm,
    pagination,
    warrantyModalOpen,
    warrantyTargetWork,
    warrantySubmitting,
    pendingFiles,
    existingFiles,
    filesToDelete,
    documentsModalWork,
    workDocuments,
    documentsLoading,
    viewFiles,
    viewFilesLoading,
    exportOptions,
    exportOptionsLoading,
    closeExportOptions,
    handleConfirmExportOptions,
    activeOperatingYear,
    operatingYearsList,
    filters,
    keywordSuggestOptions,
    buildingSuggestOptions,
    buildingAddressByName,
    systemSuggestOptions,
    statusCounts,
    setModalVisible,
    setViewModalVisible,
    setActiveOperatingYear,
    setPagination,
    setPendingFiles,
    setFilesToDelete,
    fetchConstructionWorks,
    handleAdd,
    handleEdit,
    handleDelete,
    handleComplete,
    handleAdvanceStatus,
    completeModal,
    openWarrantyModal,
    handleConvertToWarranty,
    closeWarrantyModal,
    handleView,
    closeViewModal,
    closeFormModal,
    openWorkDocuments,
    closeWorkDocuments,
    handleSubmit,
    dailyStaffingChecked,
    setDailyStaffingChecked,
    handleFilterChange,
    patchFilters,
    handleStatusCardClick,
    handleReset,
    handlePrint,
    handleExportExcel,
    handleExportPDF,
    openSingleExport,
  }
}
