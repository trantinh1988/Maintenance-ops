import useCustomerFilters, { customerFilterFromUrl, customerFilterParams } from '../components/customers/useCustomerFilters'
import { customerFieldValue, customerPayload } from '../components/customers/customerOptions'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Button,
  Card,
  Col,
  Drawer,
  Empty,
  Form,
  Input,
  Pagination,
  Row,
  Select,
  Segmented,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd'
import {
  AppstoreOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FilePdfOutlined,
  FundProjectionScreenOutlined,
  LinkOutlined,
  PaperClipOutlined,
  PlusOutlined,
  ProjectOutlined,
  PushpinFilled,
  PushpinOutlined,
  SearchOutlined,
  SyncOutlined,
  UnorderedListOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage, getAllPaginatedData, getResponseObject } from '../utils/api'
import { FilterButton, PageToolbar, ReloadButton, RowActions, StatCards } from '../components/ui'
import { useIsMobile } from '../hooks/useIsMobile'
import { canOpenProjectDocument, openProjectDocument } from '../utils/documentUrl'
import {
  DOC_TYPE_OPTIONS,
  PROJECT_DUE_LABELS,
  PROJECT_STATUS_OPTIONS,
  SCHEDULE_STATUS_OPTIONS,
  getOptionColor,
  getOptionLabel,
} from './projects/constants'
import {
  collectAllBuildings,
  findBuildingByName,
  resolveBuildingAddressByName,
  sortTreeByIdAsc,
} from './projects/buildingHelpers'
import { ProjectReportExportModal } from './projects/ProjectReportExport'
import ProjectDetailModal from './projects/ProjectDetailModal'
import ProjectFormDrawer from './projects/list/ProjectFormDrawer'
import ProjectProgress from './projects/list/ProjectProgress'
import ProjectStatusControl from './projects/list/ProjectStatusControl'
import { ProjectGridCard, ProjectMobileItem, ProjectSignals, ScheduleText } from './projects/list/ProjectCards'
import { buildingSubtitle, remainingLabel, toneColor } from './projects/list/projectListModel'
import { useAuthStore } from '../store/authStore'
import { hasPermission } from '../utils/permissions'
import { filterLeaderUsers } from '../utils/rolePermissions'
import { resolveProjectAccess } from './projects/permissions'
import './projects/projectsList.css'

const { Text } = Typography

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` }))
const VIEW_STORAGE_KEY = 'projects:viewMode'

const readFiltersFromUrl = () => {
  try {
    const params = new URLSearchParams(window.location.search)
    const yearRaw = parseInt(params.get('year'), 10)
    const monthRaw = parseInt(params.get('month'), 10)
    const due = params.get('due')
    const behind = params.get('behind_schedule')
    return {
      search: params.get('search') || '',
      status: params.get('status') || null,
      behind_schedule: behind === 'true' || behind === '1',
      due: due && PROJECT_DUE_LABELS[due] ? due : null,
      year: Number.isFinite(yearRaw) ? yearRaw : null,
      month: Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12 ? monthRaw : null,
      focus_id: null,
      ...customerFilterFromUrl(),
    }
  } catch {
    return { search: '', status: null, behind_schedule: false, due: null, year: null, month: null, focus_id: null }
  }
}

const readViewMode = (isMobile) => {
  if (isMobile) return 'card'
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'card' ? 'card' : 'table'
  } catch {
    return 'table'
  }
}

const Projects = () => {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const user = useAuthStore((state) => state.user)
  const canCreateProject = hasPermission(user, 'projects', 'create')
  const lockOwnManager = user?.role === 'project_manager' || user?.role === 'technician'
  const accessFor = useCallback((record) => resolveProjectAccess(user, [], record), [user])

  const [loading, setLoading] = useState(false)
  const [projects, setProjects] = useState([])
  const [total, setTotal] = useState(0)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [filters, setFilters] = useState(readFiltersFromUrl)
  const [searchText, setSearchText] = useState(filters.search)
  const [showFilters, setShowFilters] = useState(false)
  const [viewMode, setViewMode] = useState(() => readViewMode(isMobile))
  const [mobileDense, setMobileDense] = useState(true)
  const [kpi, setKpi] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [form] = Form.useForm()
  const [pendingFiles, setPendingFiles] = useState([])
  const [existingFiles, setExistingFiles] = useState([])
  const [filesToDelete, setFilesToDelete] = useState([])
  const addressAutoFilledRef = useRef(false)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailProject, setDetailProject] = useState(null)
  const [detailFiles, setDetailFiles] = useState([])
  const [detailFilesLoading, setDetailFilesLoading] = useState(false)
  const [documentsProject, setDocumentsProject] = useState(null)
  const [projectDocuments, setProjectDocuments] = useState([])
  const [documentsLoading, setDocumentsLoading] = useState(false)
  const [reportProject, setReportProject] = useState(null)

  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])

  useEffect(() => {
    if (isMobile) setViewMode('card')
  }, [isMobile])

  const changeViewMode = (mode) => {
    setViewMode(mode)
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, mode)
    } catch {
      /* bỏ qua */
    }
  }

  // Ô tìm kiếm: chờ người dùng gõ xong 350ms mới gọi API
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.search === searchText ? f : { ...f, search: searchText, focus_id: null }))
      setPagination((p) => (p.current === 1 ? p : { ...p, current: 1 }))
    }, 350)
    return () => clearTimeout(t)
  }, [searchText])

  const updateFilters = (patch) => {
    setFilters((f) => ({ ...f, ...patch, focus_id: null }))
    setPagination((p) => ({ ...p, current: 1 }))
  }
  const customerFilters = useCustomerFilters({ value: filters, onChange: updateFilters })

  // ---------- Tải dữ liệu ----------
  const fetchSummary = useCallback(async () => {
    try {
      setSummaryLoading(true)
      const params = {}
      if (filters.year) params.year = filters.year
      if (filters.month) params.month = filters.month
      const res = await api.get('/projects/kpi-summary/', { params })
      setKpi(getResponseObject(res))
    } catch (error) {
      console.error('[Projects] summary error:', error)
    } finally {
      setSummaryLoading(false)
    }
  }, [filters.year, filters.month])

  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true)
      const params = { page: pagination.current, page_size: pagination.pageSize }
      if (filters.focus_id) {
        params.id = filters.focus_id
      } else {
        if (filters.search?.trim()) params.search = filters.search.trim()
        if (filters.behind_schedule) params.behind_schedule = 'true'
        if (filters.status === 'done') params.status_group = 'done'
        else if (filters.status) params.status = filters.status
        if (filters.due) params.due = filters.due
        if (filters.year) params.year = filters.year
        if (filters.month) params.month = filters.month
        Object.assign(params, customerFilterParams(filters)) // ?customer= / ?customer_group=
      }
      const response = await api.get('/projects/', { params })
      const data = response.data
      const list = Array.isArray(data) ? data : data?.results || []
      setProjects(list)
      setTotal(typeof data?.count === 'number' ? data.count : list.length)
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi tải danh sách dự án'))
      setProjects([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [pagination.current, pagination.pageSize, filters])

  const refreshAll = useCallback(() => {
    fetchProjects()
    fetchSummary()
  }, [fetchProjects, fetchSummary])

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  useEffect(() => {
    fetchProjects()
  }, [fetchProjects])

  useEffect(() => {
    const loadMeta = async () => {
      try {
        const [treeRes, usersRes] = await Promise.all([api.get('/buildings/?tree=true'), api.get('/users/')])
        const treeData = treeRes.data
        setBuildingsTree(sortTreeByIdAsc(Array.isArray(treeData) ? treeData : treeData?.results || []))
        const userData = usersRes.data
        setUsers(Array.isArray(userData) ? userData : userData?.results || [])
      } catch (error) {
        console.error('[Projects] meta load error:', error)
      }
    }
    loadMeta()
  }, [])

  const allBuildings = useMemo(() => collectAllBuildings(buildingsTree), [buildingsTree])
  const buildingSuggestOptions = useMemo(
    () => allBuildings.map((b) => ({ value: b.name })).filter((o) => o.value),
    [allBuildings],
  )
  /** Phụ trách dự án = hồ sơ nhân viên (như người phụ trách các loại việc khác).
   *  Tài khoản đăng nhập có liên kết hồ sơ → backend tự quy về hồ sơ (signals.py). */
  const ownLeadId = user?.staff_profile || user?.id || null
  const leadUsersById = useMemo(() => new Map(users.map((u) => [Number(u.id), u])), [users])
  const projectManagerOptions = useMemo(() => {
    if (lockOwnManager && ownLeadId) {
      return [{ value: Number(ownLeadId), label: user.full_name || user.username }]
    }
    const options = filterLeaderUsers(users).map((u) => ({
      value: Number(u.id),
      label: `${u.full_name}${u.employee_code ? ` · ${u.employee_code}` : ''}${u.department ? ` — ${u.department}` : ''}`,
    }))
    const current = editingProject?.project_manager
    if (current && !options.some((o) => o.value === Number(current))) {
      options.unshift({ value: Number(current), label: editingProject.project_manager_name || `#${current}` })
    }
    return options
  }, [users, lockOwnManager, ownLeadId, user, editingProject])

  // ---------- Chi tiết / tài liệu ----------
  const toDocRows = (docs) => docs.map((doc) => ({ ...doc, doc_type: 'file', _downloadEndpoint: 'project-files' }))

  const openProjectDetail = useCallback(async (recordOrId) => {
    const id = typeof recordOrId === 'object' ? recordOrId?.id : recordOrId
    if (!id) return
    setDetailOpen(true)
    setDetailLoading(true)
    setDetailFiles([])
    setDetailFilesLoading(true)
    try {
      const [response, docs] = await Promise.all([
        api.get(`/projects/${id}/`),
        getAllPaginatedData('/project-files/', { project: id }, { maxPages: 20 }).catch(() => {
          message.warning('Không tải được danh sách tài liệu đính kèm')
          return []
        }),
      ])
      setDetailProject(getResponseObject(response) || (typeof recordOrId === 'object' ? recordOrId : null))
      setDetailFiles(toDocRows(docs))
    } catch {
      message.error('Không tải được chi tiết dự án')
      setDetailProject(typeof recordOrId === 'object' ? recordOrId : null)
    } finally {
      setDetailLoading(false)
      setDetailFilesLoading(false)
    }
  }, [])

  const openProjectDocuments = async (project) => {
    setDocumentsProject(project)
    setProjectDocuments([])
    setDocumentsLoading(true)
    try {
      const docs = await getAllPaginatedData('/project-files/', { project: project.id }, { maxPages: 20 })
      setProjectDocuments(toDocRows(docs))
    } catch {
      message.error('Không tải được tài liệu dự án')
    } finally {
      setDocumentsLoading(false)
    }
  }

  // Deep-link: /projects?search=DH26/0890&id=18 → lọc đúng dự án + mở chi tiết
  useEffect(() => {
    const raw = searchParams.get('id')
    if (!raw) {
      deepLinkHandledRef.current = null
      return
    }
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0 || deepLinkHandledRef.current === id) return
    deepLinkHandledRef.current = id
    setFilters((prev) => ({ ...prev, focus_id: id, status: null, behind_schedule: false, due: null }))
    setPagination((p) => ({ ...p, current: 1 }))
    openProjectDetail(id)
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
  }, [searchParams, openProjectDetail, setSearchParams])

  // ---------- Form ----------
  const resetFormState = () => {
    addressAutoFilledRef.current = false
    setPendingFiles([])
    setExistingFiles([])
    setFilesToDelete([])
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditingProject(null)
    form.resetFields()
    resetFormState()
  }

  const applyAddressFromBuildingName = (buildingName) => {
    const knownAddress = resolveBuildingAddressByName(allBuildings, buildingName)
    if (knownAddress) {
      form.setFieldsValue({ address: knownAddress })
      addressAutoFilledRef.current = true
      return
    }
    if (addressAutoFilledRef.current) {
      form.setFieldsValue({ address: '' })
      addressAutoFilledRef.current = false
    }
  }

  const handleBuildingNameChange = (value) => {
    if (value) {
      applyAddressFromBuildingName(value)
    } else if (addressAutoFilledRef.current) {
      form.setFieldsValue({ address: '' })
      addressAutoFilledRef.current = false
    }
  }

  const handleAdd = () => {
    setEditingProject(null)
    form.resetFields()
    resetFormState()
    form.setFieldsValue({
      status: 'planning',
      ...(lockOwnManager && ownLeadId ? { project_manager: Number(ownLeadId) } : {}),
    })
    setFormOpen(true)
  }

  // ?create=1 mở form tạo (FAB / lối tắt)
  useEffect(() => {
    if (searchParams.get('create') === '1' && canCreateProject) {
      handleAdd()
      const next = new URLSearchParams(searchParams)
      next.delete('create')
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const handleEdit = async (record) => {
    try {
      const response = await api.get(`/projects/${record.id}/`)
      const project = getResponseObject(response) || record
      setEditingProject(project)
      const buildingName =
        project.building_name || allBuildings.find((b) => Number(b.id) === Number(project.building))?.name || ''
      const knownAddress = resolveBuildingAddressByName(allBuildings, buildingName)
      const currentAddress = (project.address || knownAddress || '').trim()
      addressAutoFilledRef.current = Boolean(knownAddress && currentAddress === knownAddress)
      form.setFieldsValue({
        code: project.code,
        name: project.name,
        description: project.description,
        work_scope: project.work_scope,
        status: project.status,
        project_manager: lockOwnManager && ownLeadId ? Number(ownLeadId) : project.project_manager,
        building_name: buildingName,
        customer_id: customerFieldValue(project),
        site_id: project.site?.id ?? null,
        address: currentAddress,
        contact_person: project.contact_person || '',
        contact_phone: project.contact_phone || '',
        start_date: project.start_date ? dayjs(project.start_date) : null,
        planned_end_date: project.planned_end_date ? dayjs(project.planned_end_date) : null,
      })
      setPendingFiles([])
      setFilesToDelete([])
      try {
        setExistingFiles(await getAllPaginatedData('/project-files/', { project: project.id }, { maxPages: 20 }))
      } catch {
        setExistingFiles([])
        message.warning('Không tải được danh sách tài liệu đính kèm')
      }
      setDetailOpen(false)
      setFormOpen(true)
    } catch {
      message.error('Không tải được thông tin dự án')
    }
  }

  const syncFiles = async (projectId) => {
    const newFiles = pendingFiles.filter((f) => f.originFileObj || f instanceof File)
    let failed = 0
    for (const fileId of filesToDelete) {
      try {
        await api.delete(`/project-files/${fileId}/`)
      } catch {
        failed += 1
      }
    }
    for (const item of newFiles) {
      const file = item.originFileObj || item
      try {
        const fd = new FormData()
        fd.append('project', projectId)
        fd.append('name', file.name)
        fd.append('file', file)
        await api.post('/project-files/', fd)
      } catch {
        failed += 1
      }
    }
    return { uploaded: newFiles.length, failed }
  }

  const handleSubmit = async (values) => {
    const buildingName = (values.building_name || '').trim()
    const matchedBuilding = findBuildingByName(allBuildings, buildingName)
    const payload = {
      code: values.code?.trim(),
      name: values.name?.trim(),
      description: values.description || '',
      work_scope: values.work_scope || '',
      // Sửa dự án không gửi trạng thái — đổi trạng thái qua thẻ trạng thái / nút có xác nhận
      ...(editingProject ? {} : { status: values.status || 'planning' }),
      // Công trình trong danh mục (customer_sites) → khóa building; không thì khớp tên công trình bảo trì như cũ
      building: values.site_id || matchedBuilding?.id || null,
      ...(values.site_id ? { site_id: values.site_id } : {}),
      building_name: buildingName,
      address: values.address || '',
      contact_person: values.contact_person || '',
      contact_phone: values.contact_phone || '',
      project_manager: values.project_manager || null,
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      planned_end_date: values.planned_end_date ? values.planned_end_date.format('YYYY-MM-DD') : null,
      // Khách hàng: không chọn = không gửi → máy chủ gắn theo công trình / tên
      ...customerPayload(values.customer_id),
    }
    setSubmitting(true)
    try {
      let projectId = editingProject?.id
      if (editingProject) {
        await api.patch(`/projects/${editingProject.id}/`, payload)
      } else {
        projectId = getResponseObject(await api.post('/projects/', payload))?.id
      }
      const { uploaded, failed } = projectId ? await syncFiles(projectId) : { uploaded: 0, failed: 0 }
      const verb = editingProject ? 'Cập nhật' : 'Tạo'
      if (failed > 0) message.warning(`${verb} dự án thành công, ${failed} thao tác tài liệu thất bại`)
      else if (uploaded) message.success(`${verb} dự án thành công và đã tải ${uploaded} tài liệu`)
      else message.success(`${verb} dự án thành công`)
      closeForm()
      refreshAll()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi lưu dự án'))
    } finally {
      setSubmitting(false)
    }
  }

  // ---------- Thao tác dòng ----------
  const handleDelete = async (id) => {
    try {
      await api.delete(`/projects/${id}/`)
      message.success('Xóa dự án thành công')
      refreshAll()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi xóa dự án'))
    }
  }

  /**
   * Đổi trạng thái: Nghiệm thu / Đóng đi qua action riêng (ghi biên bản nghiệm thu, người đóng);
   * các bước khác PATCH status — backend kiểm tra bước có hợp lệ không.
   */
  const handleStatusChange = async (project, status) => {
    if (!project?.id || !status || project.status === status) return
    try {
      if (status === 'accepted' && ['in_progress', 'pending_acceptance'].includes(project.status)) {
        await api.post(`/projects/${project.id}/accept/`, { notes: '' })
      } else if (status === 'closed') {
        await api.post(`/projects/${project.id}/close/`, { notes: '' })
      } else {
        await api.patch(`/projects/${project.id}/`, { status })
      }
      message.success('Đã cập nhật trạng thái')
      refreshAll()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể cập nhật trạng thái'))
    }
  }

  const handleTogglePin = async (project) => {
    const nextPinned = !project.is_pinned
    setProjects((list) => list.map((p) => (p.id === project.id ? { ...p, is_pinned: nextPinned } : p)))
    try {
      if (nextPinned) await api.post(`/projects/${project.id}/pin/`)
      else await api.delete(`/projects/${project.id}/pin/`)
      message.success(nextPinned ? 'Đã ghim dự án lên đầu danh sách' : 'Đã bỏ ghim dự án')
      if (nextPinned && pagination.current !== 1) setPagination((p) => ({ ...p, current: 1 }))
      else fetchProjects()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể cập nhật ghim dự án'))
      fetchProjects()
    }
  }

  const openWorkspace = (project) => navigate(`/projects/${project.id}`)

  const buildActions = (project) => {
    const access = accessFor(project)
    return [
      { key: 'workspace', label: 'Mở bảng tiến độ', icon: <ProjectOutlined />, onClick: () => openWorkspace(project) },
      { key: 'edit', label: 'Sửa', icon: <EditOutlined />, onClick: () => handleEdit(project), hidden: !access.canEditProject },
      { key: 'detail', label: 'Xem chi tiết', icon: <EyeOutlined />, onClick: () => openProjectDetail(project) },
      {
        key: 'pin',
        label: project.is_pinned ? 'Bỏ ghim' : 'Ghim lên đầu',
        icon: project.is_pinned ? <PushpinFilled /> : <PushpinOutlined />,
        onClick: () => handleTogglePin(project),
      },
      { key: 'report', label: 'Xuất báo cáo', icon: <FilePdfOutlined />, onClick: () => setReportProject(project) },
      {
        key: 'docs',
        label: `Tài liệu (${project.file_count || 0})`,
        icon: <PaperClipOutlined />,
        onClick: () => openProjectDocuments(project),
        hidden: !project.file_count,
      },
      {
        key: 'delete',
        label: 'Xóa',
        icon: <DeleteOutlined />,
        danger: true,
        confirm: `Xóa dự án ${project.code}? Toàn bộ giai đoạn, công việc, phân công sẽ bị xóa.`,
        onClick: () => handleDelete(project.id),
        hidden: !accessFor(project).canDeleteProject,
      },
    ]
  }

  // ---------- KPI ----------
  const handleStatClick = (key) => {
    updateFilters({ status: filters.status === key ? null : key, behind_schedule: false, due: null })
  }

  const statActiveKey = filters.behind_schedule ? 'behind' : filters.due ? null : filters.status

  /** Thẻ theo vòng đời dự án — bấm để lọc, bấm lại để bỏ lọc */
  const statItems = [
    { key: 'planning', label: 'Lập kế hoạch', value: kpi?.by_status?.planning ?? 0, tone: 'accent', icon: <FundProjectionScreenOutlined /> },
    { key: 'in_progress', label: 'Đang thực hiện', value: kpi?.by_status?.in_progress ?? 0, tone: 'info', icon: <SyncOutlined /> },
    { key: 'pending_acceptance', label: 'Chờ nghiệm thu', value: kpi?.by_status?.pending_acceptance ?? 0, tone: 'warning', icon: <ClockCircleOutlined /> },
    {
      key: 'done',
      label: 'Đã xong',
      value: (kpi?.by_status?.accepted ?? 0) + (kpi?.by_status?.closed ?? 0),
      tone: 'success',
      icon: <CheckCircleOutlined />,
      hint: `Đã nghiệm thu ${kpi?.by_status?.accepted ?? 0} · Đã đóng ${kpi?.by_status?.closed ?? 0}`,
    },
  ]

  /** «Cần chú ý» — chỉ tô màu khi > 0; số = đúng số dòng khi bấm (cùng bộ lọc ?due= / behind) */
  const attentionItems = [
    { key: 'behind', label: 'Chậm tiến độ', value: kpi?.behind_schedule_count ?? 0, tone: 'danger', active: filters.behind_schedule },
    { key: 'overdue', label: 'Quá hạn kết thúc', value: kpi?.overdue_projects_count ?? 0, tone: 'danger', active: filters.due === 'overdue' },
    { key: 'overdue_tasks', label: 'Có việc quá hạn', value: kpi?.overdue_tasks_projects_count ?? 0, tone: 'danger', active: filters.due === 'overdue_tasks' },
    { key: 'ending_soon', label: 'Sắp hết hạn (14 ngày)', value: kpi?.ending_soon_count ?? 0, tone: 'warning', active: filters.due === 'ending_soon' },
  ]
  const handleAttentionClick = (key) => {
    if (key === 'behind') {
      updateFilters({ behind_schedule: !filters.behind_schedule, status: null, due: null })
    } else {
      updateFilters({ due: filters.due === key ? null : key, status: null, behind_schedule: false })
    }
  }

  // ---------- Bảng ----------
  const columns = [
    {
      title: 'Mã',
      dataIndex: 'code',
      key: 'code',
      width: 120,
      fixed: 'left',
      render: (code, record) => (
        <span className="pl-code-cell">
          {record.is_pinned && <PushpinFilled className="pl-pin" />}
          {code}
        </span>
      ),
    },
    {
      title: 'Dự án',
      dataIndex: 'name',
      key: 'name',
      width: 240,
      render: (text, record) => (
        <div className="pl-name-cell">
          <Button type="link" className="pl-name-link" onClick={() => openProjectDetail(record)}>
            {text}
          </Button>
          {buildingSubtitle(record) && <span className="pl-name-sub">{buildingSubtitle(record)}</span>}
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (_, record) => (
        <ProjectStatusControl
          project={record}
          canEdit={accessFor(record).canEditProject}
          onChange={handleStatusChange}
        />
      ),
    },
    {
      title: <Tooltip title="Phần tô = đã xong, vạch đứng = kế hoạch tới hôm nay; dòng dưới = so với kế hoạch">Tiến độ</Tooltip>,
      key: 'progress',
      width: 190,
      render: (_, record) => (
        <div className="pl-progress-cell">
          <ProjectProgress project={record} />
          <ScheduleText project={record} />
        </div>
      ),
    },
    {
      title: 'Thời gian',
      key: 'dates',
      width: 190,
      render: (_, r) => {
        const rem = remainingLabel(r)
        return (
          <div className="pl-dates">
            <div>
              {r.start_date ? dayjs(r.start_date).format('DD/MM') : '—'}
              {' → '}
              {r.planned_end_date ? dayjs(r.planned_end_date).format('DD/MM/YYYY') : '—'}
            </div>
            <div className="pl-dates-sub">
              {rem.text !== '—' && (
                <span style={{ color: rem.tone === 'neutral' ? undefined : toneColor(rem.tone), fontWeight: rem.tone === 'danger' ? 600 : undefined }}>
                  {rem.text === 'Hôm nay' || rem.text.startsWith('Quá') || rem.text.startsWith('Đủ') ? rem.text : `Còn ${rem.text}`}
                </span>
              )}
              {r.duration_days > 0 && <span className="pl-muted">{rem.text !== '—' ? ' · ' : ''}{r.duration_days} ngày</span>}
            </div>
          </div>
        )
      },
    },
    {
      title: <Tooltip title="Việc quá hạn, cập nhật trong 24 giờ và lần cập nhật gần nhất của người làm (ảnh, ghi chú, tiến độ)">Cần chú ý</Tooltip>,
      key: 'signals',
      width: 200,
      render: (_, record) => <ProjectSignals project={record} />,
    },
    {
      title: 'Phụ trách dự án',
      dataIndex: 'project_manager_name',
      key: 'project_manager_name',
      width: 150,
      ellipsis: true,
      render: (text) => text || <span className="pl-muted">Chưa có</span>,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 130,
      fixed: 'right',
      render: (_, record) => <RowActions actions={buildActions(record)} max={3} />,
    },
  ]

  // ---------- Bộ lọc ----------
  const filterCount =
    (filters.status ? 1 : 0) + (filters.month ? 1 : 0) + (filters.behind_schedule ? 1 : 0) + (filters.due ? 1 : 0)
    + (filters.customer != null ? 1 : 0) + (filters.customer_group != null ? 1 : 0)
  const yearOptions = useMemo(() => {
    const now = new Date().getFullYear()
    const years = new Set([now - 2, now - 1, now, now + 1])
    if (filters.year) years.add(filters.year)
    return [...years].sort((a, b) => b - a).map((y) => ({ value: y, label: String(y) }))
  }, [filters.year])

  const activeFilterTags = [
    filters.due && { key: 'due', label: PROJECT_DUE_LABELS[filters.due], clear: { due: null } },
    filters.behind_schedule && { key: 'behind', label: 'Chậm tiến độ', clear: { behind_schedule: false } },
    filters.focus_id && { key: 'focus', label: 'Đang xem 1 dự án', clear: { focus_id: null } },
  ].filter(Boolean)

  const toolbar = (
    <PageToolbar
      left={
        <>
          {canCreateProject && (
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
              {isMobile ? null : 'Thêm dự án'}
            </Button>
          )}
          <Input
            prefix={<SearchOutlined />}
            placeholder="Tìm mã, tên, công trình…"
            allowClear
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: isMobile ? 160 : 260 }}
          />
          {activeFilterTags.map((t) => (
            <Tag key={t.key} color="processing" closable onClose={() => updateFilters(t.clear)}>
              {t.label}
            </Tag>
          ))}
        </>
      }
      right={
        <>
          <Select
            value={filters.year ?? undefined}
            placeholder="Mọi năm"
            allowClear
            onChange={(v) => updateFilters({ year: v ?? null })}
            options={yearOptions}
            style={{ width: 104 }}
            aria-label="Năm"
          />
          <FilterButton
            active={showFilters}
            count={filterCount}
            onClick={() => setShowFilters((v) => !v)}
            iconOnly={isMobile}
          />
          {isMobile ? (
            <Button
              icon={mobileDense ? <AppstoreOutlined /> : <UnorderedListOutlined />}
              onClick={() => setMobileDense((v) => !v)}
              aria-label={mobileDense ? 'Dạng thẻ' : 'Dạng danh sách'}
            />
          ) : (
            <Segmented
              value={viewMode}
              onChange={changeViewMode}
              options={[
                { value: 'table', icon: <UnorderedListOutlined />, title: 'Dạng bảng' },
                { value: 'card', icon: <AppstoreOutlined />, title: 'Dạng thẻ' },
              ]}
            />
          )}
          <ReloadButton onClick={refreshAll} loading={loading} />
        </>
      }
    />
  )

  const filterPanel = showFilters && (
    <Row gutter={[12, 8]} className="pl-filter-panel">
      <Col xs={24} sm={8} md={6}>
        <Select
          placeholder="Trạng thái"
          allowClear
          style={{ width: '100%' }}
          value={filters.status ?? undefined}
          onChange={(v) => updateFilters({ status: v ?? null })}
          options={[...PROJECT_STATUS_OPTIONS, { value: 'done', label: 'Đã xong (nghiệm thu + đóng)' }]}
        />
      </Col>
      <Col xs={24} sm={8} md={6}>
        <Select
          placeholder="Cần xử lý"
          allowClear
          style={{ width: '100%' }}
          value={filters.due ?? undefined}
          onChange={(v) => updateFilters({ due: v ?? null })}
          options={Object.entries(PROJECT_DUE_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </Col>
      <Col xs={24} sm={8} md={6}>
        <Select
          placeholder={filters.year ? 'Cả năm' : 'Tháng bắt đầu'}
          allowClear
          style={{ width: '100%' }}
          value={filters.month ?? undefined}
          onChange={(v) => updateFilters({ month: v ?? null })}
          options={MONTH_OPTIONS}
        />
      </Col>
      {customerFilters.fields.map((field) => (
        <Col key={field.key} xs={24} sm={12} md={6}>
          <Select
            placeholder={field.label}
            allowClear
            showSearch
            optionFilterProp="label"
            style={{ width: '100%' }}
            value={field.value ?? undefined}
            onChange={(v) => field.onChange(v ?? null)}
            options={field.options}
          />
        </Col>
      ))}
      <Col xs={24} sm={24} md={6} className="pl-filter-note">
        <Text type="secondary">
          {filters.year ? 'Năm/tháng: dự án có thời gian thực hiện giao với kỳ, kể cả đang thi công từ trước.' : null}
        </Text>
      </Col>
    </Row>
  )

  const pager = total > pagination.pageSize && (
    <div className="pl-pager">
      <Pagination
        size={isMobile ? 'small' : 'default'}
        current={pagination.current}
        pageSize={pagination.pageSize}
        total={total}
        showSizeChanger={false}
        onChange={(page) => setPagination((p) => ({ ...p, current: page }))}
      />
    </div>
  )

  const renderCards = () => {
    if (loading && projects.length === 0) {
      return <Card loading className="pl-card-loading" />
    }
    if (projects.length === 0) {
      return <Empty description="Không có dự án nào khớp bộ lọc" />
    }
    if (isMobile) {
      return (
        <div className="pl-mobile-list">
          {projects.map((p) => (
            <ProjectMobileItem
              key={p.id}
              project={p}
              dense={mobileDense}
              canEdit={accessFor(p).canEditProject}
              actions={buildActions(p)}
              onOpen={openProjectDetail}
              onOpenWorkspace={openWorkspace}
              onStatusChange={handleStatusChange}
            />
          ))}
          {pager}
        </div>
      )
    }
    return (
      <>
        <Row gutter={[16, 16]}>
          {projects.map((p) => (
            <Col key={p.id} xs={24} sm={12} lg={8} xxl={6}>
              <ProjectGridCard
                project={p}
                canEdit={accessFor(p).canEditProject}
                actions={buildActions(p)}
                onOpen={openProjectDetail}
                onStatusChange={handleStatusChange}
              />
            </Col>
          ))}
        </Row>
        {pager}
      </>
    )
  }

  return (
    <div className={`projects-page${isMobile ? ' is-mobile' : ''}`}>
      <StatCards
        loading={summaryLoading && !kpi}
        items={statItems}
        activeKey={statActiveKey}
        onItemClick={handleStatClick}
      />
      <div className="pl-attention" role="group" aria-label="Dự án cần chú ý">
        <span className="pl-attention-title">Cần chú ý</span>
        {attentionItems.map((a) => (
          <button
            key={a.key}
            type="button"
            className={`pl-attention-chip${a.value ? ` is-${a.tone}` : ''}${a.active ? ' is-active' : ''}`}
            aria-pressed={a.active}
            disabled={!a.value && !a.active}
            onClick={() => handleAttentionClick(a.key)}
          >
            <span>{a.label}</span>
            <strong>{a.value}</strong>
          </button>
        ))}
      </div>

      <Card className="pl-main-card" styles={isMobile ? { body: { padding: 10 } } : undefined}>
        {toolbar}
        {filterPanel}
        <div className="pl-count">
          <Text type="secondary">{total} dự án</Text>
        </div>
        {viewMode === 'table' && !isMobile ? (
          <Table
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={projects}
            scroll={{ x: 1360 }}
            onRow={(record) => ({ onDoubleClick: () => openWorkspace(record) })}
            pagination={{
              current: pagination.current,
              pageSize: pagination.pageSize,
              total,
              showSizeChanger: true,
              showTotal: (t) => `Tổng ${t} dự án`,
              onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
            }}
          />
        ) : (
          renderCards()
        )}
      </Card>

      {isMobile && canCreateProject && (
        <button type="button" className="mpm-fab" onClick={handleAdd}>
          <PlusOutlined />
          <span>Thêm dự án</span>
        </button>
      )}

      <ProjectFormDrawer
        open={formOpen}
        form={form}
        editingProject={editingProject}
        isMobile={isMobile}
        lockOwnManager={lockOwnManager}
        projectManagerOptions={projectManagerOptions}
        leadUsersById={leadUsersById}
        buildingSuggestOptions={buildingSuggestOptions}
        existingFiles={existingFiles}
        filesToDelete={filesToDelete}
        pendingFiles={pendingFiles}
        onPendingFilesChange={setPendingFiles}
        onMarkFileDelete={(id) => setFilesToDelete((prev) => [...prev, id])}
        onBuildingSelect={applyAddressFromBuildingName}
        onBuildingChange={handleBuildingNameChange}
        onSubmit={handleSubmit}
        onClose={closeForm}
        submitting={submitting}
      />

      <ProjectDetailModal
        open={detailOpen}
        project={detailProject}
        loading={detailLoading}
        files={detailFiles}
        filesLoading={detailFilesLoading}
        onClose={() => {
          setDetailOpen(false)
          setDetailProject(null)
          setDetailFiles([])
        }}
        canEdit={detailProject ? !!accessFor(detailProject).canEditProject : false}
        onEdit={(p) => handleEdit(p)}
        onOpenWorkspace={(p) => p?.id && openWorkspace(p)}
      />

      <Drawer
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        title={documentsProject ? `Tài liệu — ${documentsProject.name}` : 'Tài liệu dự án'}
        open={!!documentsProject}
        onClose={() => {
          setDocumentsProject(null)
          setProjectDocuments([])
        }}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '88%' : undefined}
        width={isMobile ? '100%' : 'min(720px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setDocumentsProject(null)}>Đóng</Button>
            <Button type="primary" onClick={() => documentsProject?.id && openWorkspace(documentsProject)}>
              Mở dự án
            </Button>
          </Space>
        }
      >
        <Table
          size="small"
          rowKey="id"
          loading={documentsLoading}
          dataSource={projectDocuments}
          pagination={projectDocuments.length > 10 ? { pageSize: 10 } : false}
          locale={{ emptyText: 'Chưa có tài liệu' }}
          columns={[
            { title: 'Loại', dataIndex: 'doc_type', width: 110, render: () => getOptionLabel(DOC_TYPE_OPTIONS, 'file') },
            { title: 'Tên', dataIndex: 'name', ellipsis: true },
            {
              title: 'Mở',
              width: 80,
              render: (_, row) =>
                canOpenProjectDocument(row) ? (
                  <Button
                    type="link"
                    size="small"
                    icon={<LinkOutlined />}
                    style={{ padding: 0 }}
                    onClick={() => openProjectDocument(row, api, message)}
                  >
                    Mở
                  </Button>
                ) : (
                  '—'
                ),
            },
          ]}
        />
      </Drawer>

      <ProjectReportExportModal
        open={!!reportProject}
        projectId={reportProject?.id}
        projectName={reportProject?.name}
        projectStartDate={reportProject?.start_date}
        projectPlannedEndDate={reportProject?.planned_end_date}
        onClose={() => setReportProject(null)}
      />
    </div>
  )
}

export default Projects
