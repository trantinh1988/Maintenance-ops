import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Drawer,
  Form,
  Input,
  Select,
  DatePicker,
  AutoComplete,
  message,
  Popconfirm,
  Tooltip,
  Row,
  Col,
  Progress,
  Spin,
  Typography,
  Upload,
  Dropdown,
  Modal,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  ProjectOutlined,
  FilePdfOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  SearchOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  FundProjectionScreenOutlined,
  SyncOutlined,
  ClockCircleOutlined,
  PaperClipOutlined,
  LinkOutlined,
  EyeOutlined,
  PushpinOutlined,
  PushpinFilled,
  SwapOutlined,
  MoreOutlined,
  CloseOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject, getAllPaginatedData } from '../utils/api'
import './projects/projectsList.css'
import { canOpenProjectDocument, openProjectDocument } from '../utils/documentUrl'
import {
  DOC_TYPE_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  SCHEDULE_STATUS_OPTIONS,
  getOptionLabel,
  getOptionColor,
} from './projects/constants'
import {
  sortTreeByIdAsc,
  collectAllBuildings,
  resolveBuildingAddressByName,
  findBuildingByName,
} from './projects/buildingHelpers'
import { ProjectReportExportModal } from './projects/ProjectReportExport'
import ProjectDetailModal from './projects/ProjectDetailModal'
import { useAuthStore } from '../store/authStore'
import { hasPermission } from '../utils/permissions'
import { resolveProjectAccess } from './projects/permissions'
import { assertEndDateNotBeforeStart } from './projects/utils/dateRangeValidation'

const { TextArea } = Input
const { Text } = Typography

const PROJECT_LEADER_ROLES = ['admin', 'manager', 'project_manager']

const ROLE_LABELS = {
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  project_manager: 'QL dự án',
}

const STATUS_BORDER_COLORS = {
  planning: '#722ed1',
  in_progress: '#1677ff',
  pending_acceptance: '#faad14',
  accepted: '#52c41a',
  closed: '#8c8c8c',
  cancelled: '#ff4d4f',
}

const Projects = () => {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkHandledRef = useRef(null)
  const user = useAuthStore((state) => state.user)
  const canCreateProject = hasPermission(user, 'projects', 'create')
  const projectAccessFor = (record) => resolveProjectAccess(user, [], record)
  const [loading, setLoading] = useState(false)
  const [projects, setProjects] = useState([])
  const [total, setTotal] = useState(0)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [modalVisible, setModalVisible] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [form] = Form.useForm()
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailProject, setDetailProject] = useState(null)
  const [detailFiles, setDetailFiles] = useState([])
  const [detailFilesLoading, setDetailFilesLoading] = useState(false)
  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])
  const addressAutoFilledRef = useRef(false)
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia('(max-width: 768px)').matches
  })
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window === 'undefined') return 'table'
    return window.matchMedia('(max-width: 768px)').matches ? 'card' : 'table'
  }) // 'table' | 'card'
  const [mobileListView, setMobileListView] = useState(true) // true = danh sách (mặc định mobile)
  const [showMobileSearch, setShowMobileSearch] = useState(false)
  const [reportProject, setReportProject] = useState(null)
  const [pendingFiles, setPendingFiles] = useState([])
  const [existingFiles, setExistingFiles] = useState([])
  const [filesToDelete, setFilesToDelete] = useState([])
  const [documentsModalProject, setDocumentsModalProject] = useState(null)
  const [projectDocuments, setProjectDocuments] = useState([])
  const [documentsLoading, setDocumentsLoading] = useState(false)

  const currentYear = new Date().getFullYear()
  const [filters, setFilters] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      const status = params.get('status')
      const behind = params.get('behind_schedule')
      const yearRaw = parseInt(params.get('year'), 10)
      const monthRaw = parseInt(params.get('month'), 10)
      const search = params.get('search') || ''
      return {
        search,
        status: status || null,
        behind_schedule: behind === 'true' || behind === '1',
        year: Number.isFinite(yearRaw) ? yearRaw : null,
        month: Number.isFinite(monthRaw) && monthRaw >= 1 && monthRaw <= 12 ? monthRaw : null,
      }
    } catch {
      return { search: '', status: null, behind_schedule: false, year: null, month: null }
    }
  })
  const [kpi, setKpi] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)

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

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const media = window.matchMedia('(max-width: 768px)')
    const onChange = (event) => {
      setIsMobile(event.matches)
      if (event.matches) {
        setViewMode('card')
      }
    }
    setIsMobile(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true)
      const params = { page: pagination.current, page_size: pagination.pageSize }
      if (filters.focus_id != null && filters.focus_id !== '') {
        params.id = filters.focus_id
      } else {
        if (filters.search?.trim()) params.search = filters.search.trim()
        if (filters.behind_schedule) {
          params.behind_schedule = 'true'
        } else if (filters.status) {
          params.status = filters.status
        }
        if (filters.year) params.year = filters.year
        if (filters.month) params.month = filters.month
      }
      const response = await api.get('/projects/', { params })
      const data = response.data
      const list = Array.isArray(data) ? data : data?.results || []
      setProjects(list)
      setTotal(typeof data?.count === 'number' ? data.count : list.length)
    } catch (error) {
      message.error(error.response?.data?.detail || 'Lỗi khi tải danh sách dự án')
      setProjects([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [pagination.current, pagination.pageSize, filters])

  useEffect(() => {
    fetchProjects()
  }, [fetchProjects])

  const handleTogglePin = async (project) => {
    const nextPinned = !project.is_pinned
    setProjects((list) =>
      list.map((p) => (p.id === project.id ? { ...p, is_pinned: nextPinned } : p)),
    )
    try {
      if (nextPinned) {
        await api.post(`/projects/${project.id}/pin/`)
        message.success('Đã ghim dự án lên đầu danh sách')
        if (pagination.current !== 1) {
          setPagination((p) => ({ ...p, current: 1 }))
        } else {
          await fetchProjects()
        }
      } else {
        await api.delete(`/projects/${project.id}/pin/`)
        message.success('Đã bỏ ghim dự án')
        await fetchProjects()
      }
    } catch (error) {
      message.error(error.response?.data?.detail || 'Không thể cập nhật ghim dự án')
      await fetchProjects()
    }
  }

  useEffect(() => {
    const loadMeta = async () => {
      try {
        const [treeRes, usersRes] = await Promise.all([
          api.get('/buildings?tree=true'),
          api.get('/users'),
        ])
        const treeData = treeRes.data
        const tree = Array.isArray(treeData) ? treeData : treeData?.results || []
        setBuildingsTree(sortTreeByIdAsc(tree))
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

  const lockOwnManager = user?.role === 'project_manager' || user?.role === 'technician'
  const projectManagerOptions = useMemo(() => {
    const source = lockOwnManager && user?.id
      ? [{ id: user.id, full_name: user.full_name || user.username, role: user.role }]
      : users.filter((u) => PROJECT_LEADER_ROLES.includes(u.role))
    return source.map((u) => ({
      value: u.id,
      label: `${u.full_name || u.username}${ROLE_LABELS[u.role] ? ` — ${ROLE_LABELS[u.role]}` : ''}`,
    }))
  }, [users, lockOwnManager, user])

  const resetBuildingPicker = () => {
    addressAutoFilledRef.current = false
    form.setFieldsValue({
      building_name: undefined,
      building: undefined,
      address: undefined,
      contact_person: undefined,
      contact_phone: undefined,
    })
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
    if (!value) {
      if (addressAutoFilledRef.current) {
        form.setFieldsValue({ address: '' })
        addressAutoFilledRef.current = false
      }
      return
    }
    applyAddressFromBuildingName(value)
  }

  const resetModalState = () => {
    setPendingFiles([])
    setExistingFiles([])
    setFilesToDelete([])
  }

  const uploadProjectFiles = async (projectId, files = []) => {
    if (!files.length) return { uploaded: 0, failed: 0 }

    let uploaded = 0
    let failed = 0
    for (const item of files) {
      const file = item.originFileObj || item
      if (!file) continue
      try {
        const fd = new FormData()
        fd.append('project', projectId)
        fd.append('name', file.name)
        fd.append('file', file)
        await api.post('/project-files/', fd)
        uploaded += 1
      } catch {
        failed += 1
      }
    }
    return { uploaded, failed }
  }

  const deleteProjectFiles = async (ids = []) => {
    for (const fileId of ids) {
      await api.delete(`/project-files/${fileId}/`)
    }
  }

  const loadProjectFiles = async (projectId) => {
    const files = await getAllPaginatedData(
      '/project-files/',
      { project: projectId },
      { maxPages: 20 }
    )
    setExistingFiles(files)
    setFilesToDelete([])
  }

  const openProjectDocuments = async (project) => {
    setDocumentsModalProject(project)
    setProjectDocuments([])
    setDocumentsLoading(true)
    try {
      const docs = await getAllPaginatedData(
        '/project-files/',
        { project: project.id },
        { maxPages: 20 }
      )
      setProjectDocuments(
        docs.map((doc) => ({
          ...doc,
          doc_type: 'file',
          _downloadEndpoint: 'project-files',
        }))
      )
    } catch {
      message.error('Không tải được tài liệu dự án')
    } finally {
      setDocumentsLoading(false)
    }
  }

  const handleAdd = () => {
    setEditingProject(null)
    form.resetFields()
    resetBuildingPicker()
    resetModalState()
    const defaults = { status: 'planning' }
    if (user?.role === 'project_manager' || user?.role === 'technician') {
      defaults.project_manager = user.id
    }
    form.setFieldsValue(defaults)
    setModalVisible(true)
  }

  const handleEdit = async (record) => {
    try {
      const response = await api.get(`/projects/${record.id}/`)
      const project = getResponseObject(response) || record
      setEditingProject(project)
      const buildingName =
        project.building_name
        || allBuildings.find((b) => Number(b.id) === Number(project.building))?.name
        || ''
      const knownAddress = resolveBuildingAddressByName(allBuildings, buildingName)
      const currentAddress = (project.address || knownAddress || '').trim()
      addressAutoFilledRef.current = Boolean(knownAddress && currentAddress === knownAddress)
      form.setFieldsValue({
        code: project.code,
        name: project.name,
        description: project.description,
        work_scope: project.work_scope,
        status: project.status,
        project_manager: (user?.role === 'project_manager' || user?.role === 'technician') && user?.id
          ? user.id
          : project.project_manager,
        building_name: buildingName,
        building: project.building || null,
        address: currentAddress,
        contact_person: project.contact_person || '',
        contact_phone: project.contact_phone || '',
        start_date: project.start_date ? dayjs(project.start_date) : null,
        planned_end_date: project.planned_end_date ? dayjs(project.planned_end_date) : null,
      })
      setPendingFiles([])
      try {
        await loadProjectFiles(project.id)
      } catch {
        setExistingFiles([])
        message.warning('Không tải được danh sách tài liệu đính kèm')
      }
      setDetailOpen(false)
      setModalVisible(true)
    } catch (error) {
      message.error('Không tải được thông tin dự án')
    }
  }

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
        getAllPaginatedData(
          '/project-files/',
          { project: id },
          { maxPages: 20 }
        ).catch(() => {
          message.warning('Không tải được danh sách tài liệu đính kèm')
          return []
        }),
      ])
      setDetailProject(getResponseObject(response) || (typeof recordOrId === 'object' ? recordOrId : null))
      setDetailFiles(
        docs.map((doc) => ({
          ...doc,
          doc_type: 'file',
          _downloadEndpoint: 'project-files',
        }))
      )
    } catch {
      message.error('Không tải được chi tiết dự án')
      setDetailProject(typeof recordOrId === 'object' ? recordOrId : null)
      setDetailFiles([])
    } finally {
      setDetailLoading(false)
      setDetailFilesLoading(false)
    }
  }, [])

  // FAB / deep-link: /projects?search=DH26/0890&id=18 → lọc đúng dự án + mở modal chi tiết
  useEffect(() => {
    const searchQ = searchParams.get('search')
    if (searchQ != null && searchQ !== '') {
      setFilters((prev) => (prev.search === searchQ ? prev : { ...prev, search: searchQ }))
      setPagination((p) => (p.current === 1 ? p : { ...p, current: 1 }))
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
      search: searchQ != null && searchQ !== '' ? searchQ : prev.search,
      status: null,
      behind_schedule: false,
    }))
    setPagination((p) => ({ ...p, current: 1 }))
    openProjectDetail(id)
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next, { replace: true })
  }, [searchParams, openProjectDetail, setSearchParams])

  const handleDelete = async (id) => {
    try {
      await api.delete(`/projects/${id}/`)
      message.success('Xóa dự án thành công')
      fetchProjects()
      fetchSummary()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Lỗi khi xóa dự án')
    }
  }

  const handleQuickStatusChange = async (project, status) => {
    if (!project?.id || !status || project.status === status) return
    const prevStatus = project.status
    setProjects((list) =>
      list.map((p) => (p.id === project.id ? { ...p, status } : p)),
    )
    try {
      await api.patch(`/projects/${project.id}/`, { status })
      message.success('Đã cập nhật trạng thái')
      fetchProjects()
      fetchSummary()
    } catch (error) {
      setProjects((list) =>
        list.map((p) => (p.id === project.id ? { ...p, status: prevStatus } : p)),
      )
      message.error(error.response?.data?.detail || error.response?.data?.status?.[0] || 'Không thể cập nhật trạng thái')
    }
  }

  const handleSubmit = async (values) => {
    try {
      const buildingName = (values.building_name || '').trim()
      const matchedBuilding = findBuildingByName(allBuildings, buildingName)
      const payload = {
        code: values.code?.trim(),
        name: values.name?.trim(),
        description: values.description || '',
        work_scope: values.work_scope || '',
        status: values.status || 'planning',
        building: matchedBuilding?.id || null,
        building_name: buildingName || '',
        address: values.address || '',
        contact_person: values.contact_person || '',
        contact_phone: values.contact_phone || '',
        project_manager: values.project_manager || null,
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
        planned_end_date: values.planned_end_date ? values.planned_end_date.format('YYYY-MM-DD') : null,
      }
      if (
        !assertEndDateNotBeforeStart(
          payload.start_date,
          payload.planned_end_date,
          'Ngày kết thúc dự kiến không được nhỏ hơn ngày bắt đầu'
        )
      ) {
        return
      }
      if (editingProject) {
        await api.patch(`/projects/${editingProject.id}/`, payload)
        const newFiles = pendingFiles.filter((f) => f.originFileObj || f instanceof File)
        const deleteIds = [...filesToDelete]
        if (deleteIds.length || newFiles.length) {
          try {
            if (deleteIds.length) {
              await deleteProjectFiles(deleteIds)
            }
            const { uploaded, failed } = await uploadProjectFiles(editingProject.id, newFiles)
            if (failed > 0) {
              message.warning(`Cập nhật dự án thành công. Đã tải ${uploaded} file, ${failed} file thất bại.`)
            } else if (newFiles.length) {
              message.success(`Cập nhật dự án thành công và đã tải ${uploaded} tài liệu`)
            } else {
              message.success('Cập nhật dự án thành công')
            }
          } catch {
            message.warning('Cập nhật dự án thành công nhưng không lưu được thay đổi tài liệu')
          }
        } else {
          message.success('Cập nhật dự án thành công')
        }
      } else {
        const createRes = await api.post('/projects/', payload)
        const createdProject = getResponseObject(createRes)
        const filesToUpload = pendingFiles.filter((f) => f.originFileObj || f instanceof File)
        if (createdProject?.id && filesToUpload.length) {
          try {
            const { uploaded, failed } = await uploadProjectFiles(createdProject.id, filesToUpload)
            if (failed > 0) {
              message.warning(`Tạo dự án thành công. Đã tải ${uploaded} file, ${failed} file thất bại.`)
            } else {
              message.success(`Tạo dự án thành công và đã tải ${uploaded} tài liệu`)
            }
          } catch {
            message.warning('Tạo dự án thành công nhưng không lưu được tài liệu đính kèm')
          }
        } else {
          message.success('Tạo dự án thành công')
        }
      }
      setModalVisible(false)
      setEditingProject(null)
      form.resetFields()
      resetBuildingPicker()
      resetModalState()
      fetchProjects()
      fetchSummary()
    } catch (error) {
      const detail =
        error.response?.data?.detail ||
        error.response?.data?.code?.[0] ||
        'Lỗi khi lưu dự án'
      message.error(typeof detail === 'string' ? detail : JSON.stringify(detail))
    }
  }

  const handleExportReport = (project) => {
    setReportProject(project)
  }

  // ---------- Helpers ----------
  /**
   * Returns a color for the remaining_days value from the API.
   * remaining_days=0 with a past planned_end_date means overdue → red.
   * remaining_days=0 on the last day → orange (same as 0–7 range).
   */
  const getRemainingDaysColor = (remainingDays, plannedEndDate) => {
    if (remainingDays == null) return undefined
    if (
      remainingDays === 0 &&
      plannedEndDate &&
      dayjs(plannedEndDate).isBefore(dayjs(), 'day')
    ) {
      return '#ff4d4f' // overdue
    }
    if (remainingDays <= 7) return '#fa8c16'
    return undefined
  }

  const formatDurationDays = (value) => (value != null && value > 0 ? `${value}` : '—')

  const formatRemainingDays = (project) => {
    const progress = project.overall_progress ?? 0
    if (progress >= 100) return 'Xong'
    const remaining = project.remaining_days
    if (remaining == null) return '—'
    if (
      remaining === 0 &&
      project.planned_end_date &&
      project.status !== 'closed' &&
      project.status !== 'accepted' &&
      dayjs(project.planned_end_date).isBefore(dayjs(), 'day')
    ) {
      return 'Quá hạn'
    }
    return `${remaining} ngày`
  }

  const handleStatCardClick = (type) => {
    setPagination((p) => ({ ...p, current: 1 }))
    if (type === 'all') {
      setFilters((f) => ({ ...f, status: null, behind_schedule: false }))
      return
    }
    if (type === 'behind_schedule') {
      setFilters((f) => ({
        ...f,
        status: null,
        behind_schedule: !f.behind_schedule,
      }))
      return
    }
    setFilters((f) => ({
      ...f,
      behind_schedule: false,
      status: f.status === type ? null : type,
    }))
  }

  const StatCard = ({ title, value, icon: Icon, color, suffix, loading: cardLoading, onClick, active, compact }) => (
    <Card
      className="card-hover fade-in"
      hoverable={!!onClick}
      onClick={onClick}
      style={{
        background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
        borderTop: compact ? `3px solid ${color}` : `4px solid ${color}`,
        borderRadius: compact ? 10 : 16,
        boxShadow: active ? `0 0 0 2px ${color}, 0 4px 12px rgba(0,0,0,0.12)` : '0 4px 12px rgba(0,0,0,0.08)',
        height: '100%',
        cursor: onClick ? 'pointer' : undefined,
      }}
      bodyStyle={{ padding: compact ? '9px 8px' : '16px 18px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: compact ? 'center' : 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: compact ? 9 : 12,
              color: '#666',
              marginBottom: compact ? 3 : 10,
              fontWeight: 500,
              textTransform: 'uppercase',
              letterSpacing: '0.4px',
              lineHeight: 1.2,
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: compact ? 18 : 28, fontWeight: 'bold', color, lineHeight: 1.1 }}>
            {cardLoading ? <Spin size="small" /> : (
              <>
                {value}
                {suffix && (
                  <span style={{ fontSize: compact ? 11 : 14, fontWeight: 600, marginLeft: 2 }}>{suffix}</span>
                )}
              </>
            )}
          </div>
        </div>
        {Icon && (
          <div
            style={{
              width: compact ? 28 : 48,
              height: compact ? 28 : 48,
              borderRadius: compact ? 8 : 12,
              background: `linear-gradient(135deg, ${color} 0%, ${color}dd 100%)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: compact ? 13 : 22,
              color: '#fff',
              boxShadow: `0 4px 12px ${color}40`,
              flexShrink: 0,
            }}
          >
            <Icon />
          </div>
        )}
      </div>
    </Card>
  )

  // ---------- Project Card ----------
  const ProjectCard = ({ project }) => {
    const remainingDays = project.remaining_days ?? null
    const daysColor = getRemainingDaysColor(remainingDays, project.planned_end_date)
    const progress = project.overall_progress || 0
    const progressColor = progress >= 70 ? '#52c41a' : progress >= 40 ? '#1890ff' : '#fa8c16'

    return (
      <Card
        size="small"
        hoverable
        style={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          border: `1.5px solid ${STATUS_BORDER_COLORS[project.status] || '#d9d9d9'}4D`,
        }}
        bodyStyle={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}
        actions={[
          <Tooltip title="Mở bảng tiến độ" key="workspace">
            <Button
              type="link"
              icon={<ProjectOutlined />}
              onClick={() => navigate(`/projects/${project.id}`)}
            >
              Bảng tiến độ
            </Button>
          </Tooltip>,
          <Tooltip title={project.is_pinned ? 'Bỏ ghim' : 'Ghim lên đầu'} key="pin">
            <Button
              type="link"
              icon={project.is_pinned ? <PushpinFilled style={{ color: '#fa8c16' }} /> : <PushpinOutlined />}
              onClick={() => handleTogglePin(project)}
            >
              {project.is_pinned ? 'Đã ghim' : 'Ghim'}
            </Button>
          </Tooltip>,
          ...(project.file_count > 0 ? [
            <Tooltip title="Tài liệu dự án" key="files">
              <Button
                type="link"
                icon={<PaperClipOutlined />}
                onClick={() => openProjectDocuments(project)}
              >
                Tài liệu
              </Button>
            </Tooltip>,
          ] : []),
          <Tooltip title="Xuất báo cáo PDF" key="report">
            <Button
              type="link"
              icon={<FilePdfOutlined />}
              loading={false}
              onClick={() => handleExportReport(project)}
            >
              Báo cáo
            </Button>
          </Tooltip>,
          ...(projectAccessFor(project).canEditProject ? [
            <Tooltip title="Sửa" key="edit">
              <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(project)} />
            </Tooltip>,
          ] : []),
          ...(projectAccessFor(project).canDeleteProject ? [
            <Popconfirm key="del" title="Xóa dự án này?" onConfirm={() => handleDelete(project.id)}>
              <Button type="link" danger icon={<DeleteOutlined />} />
            </Popconfirm>,
          ] : []),
        ]}
      >
        {/* Header: code + status */}
        <Row justify="space-between" align="top">
          <Col>
            <Space size={4}>
              {project.is_pinned && <PushpinFilled style={{ color: '#fa8c16', fontSize: 12 }} />}
              <Text type="secondary" style={{ fontSize: 11 }}>{project.code}</Text>
            </Space>
          </Col>
          <Col>
            <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)} style={{ margin: 0 }}>
              {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
            </Tag>
          </Col>
        </Row>

        {/* Name */}
        <div
          style={{ fontWeight: 600, fontSize: 14, lineHeight: '1.4', cursor: 'pointer', color: '#1677ff' }}
          onClick={() => openProjectDetail(project)}
        >
          {project.name}
        </div>

        {/* Progress */}
        <div>
          <Row justify="space-between" style={{ marginBottom: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>Đã xong</Text>
            <Text strong style={{ fontSize: 12, color: progressColor }}>{progress}%</Text>
          </Row>
          <Progress percent={progress} size="small" showInfo={false} strokeColor={progressColor} />
        </div>

        {/* Meta info */}
        <Row gutter={[8, 4]}>
          {project.start_date && (
            <Col span={24}>
              <Text type="secondary" style={{ fontSize: 11 }}>
                Bắt đầu:{' '}
                <Text style={{ fontSize: 11 }}>{dayjs(project.start_date).format('DD/MM/YYYY')}</Text>
              </Text>
            </Col>
          )}
          {project.project_manager_name && (
            <Col span={24}>
              <Text type="secondary" style={{ fontSize: 11 }}>
                QL: <Text style={{ fontSize: 11 }}>{project.project_manager_name}</Text>
              </Text>
            </Col>
          )}
          {project.planned_end_date && (
            <Col span={24}>
              <Text type="secondary" style={{ fontSize: 11 }}>
                Kết thúc: <Text style={{ fontSize: 11 }}>{dayjs(project.planned_end_date).format('DD/MM/YYYY')}</Text>
                {project.duration_days > 0 && (
                  <Text style={{ fontSize: 11, marginLeft: 6 }}>({project.duration_days} ngày)</Text>
                )}
                {remainingDays !== null && (
                  <Text style={{ fontSize: 11, color: daysColor, marginLeft: 6 }}>
                    ({formatRemainingDays(project)})
                  </Text>
                )}
              </Text>
            </Col>
          )}
        </Row>
      </Card>
    )
  }

  const buildMobileProjectMenuItems = (proj, access) => [
    {
      key: 'detail',
      icon: <EyeOutlined />,
      label: 'Chi tiết',
      onClick: () => openProjectDetail(proj),
    },
    {
      key: 'pin',
      icon: proj.is_pinned ? <PushpinFilled style={{ color: '#fa8c16' }} /> : <PushpinOutlined />,
      label: proj.is_pinned ? 'Bỏ ghim' : 'Ghim lên đầu',
      onClick: () => handleTogglePin(proj),
    },
    {
      key: 'report',
      icon: <FilePdfOutlined />,
      label: 'Xuất báo cáo',
      onClick: () => handleExportReport(proj),
    },
    ...(proj.file_count > 0
      ? [{
          key: 'docs',
          icon: <PaperClipOutlined />,
          label: 'Tài liệu',
          onClick: () => openProjectDocuments(proj),
        }]
      : []),
    ...(access.canEditProject
      ? [{
          key: 'edit',
          icon: <EditOutlined />,
          label: 'Sửa',
          onClick: () => handleEdit(proj),
        }]
      : []),
    ...(access.canDeleteProject
      ? [{
          key: 'delete',
          icon: <DeleteOutlined />,
          label: 'Xóa',
          danger: true,
          onClick: () => {
            Modal.confirm({
              title: 'Xóa dự án này?',
              okText: 'Xóa',
              okType: 'danger',
              cancelText: 'Hủy',
              onOk: () => handleDelete(proj.id),
            })
          },
        }]
      : []),
  ]

  // ---------- Mobile Project Card (full-width, colored left border) ----------
  const MobileProjectCard = ({ project: proj }) => {
    const statusColor = STATUS_BORDER_COLORS[proj.status] || '#d9d9d9'
    const progress = proj.overall_progress || 0
    const progressColor = progress >= 70 ? '#52c41a' : progress >= 40 ? '#1677ff' : '#fa8c16'
    const remainingDays = proj.remaining_days ?? null
    const daysColor = getRemainingDaysColor(remainingDays, proj.planned_end_date)
    const access = projectAccessFor(proj)
    return (
      <div className="pl-mobile-card" style={{ borderLeftColor: statusColor }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Space size={4}>
            {proj.is_pinned && <PushpinFilled style={{ color: '#fa8c16', fontSize: 12 }} />}
            <Text type="secondary" style={{ fontSize: 11, fontWeight: 600 }}>
              {proj.code}
            </Text>
          </Space>
          <Tag
            color={getOptionColor(PROJECT_STATUS_OPTIONS, proj.status)}
            style={{ margin: 0, fontSize: 10, fontWeight: 600, borderRadius: 999, padding: '0 7px' }}
          >
            {getOptionLabel(PROJECT_STATUS_OPTIONS, proj.status)}
          </Tag>
        </div>

        <div className="pl-mobile-card__title" onClick={() => openProjectDetail(proj)}>
          {proj.name}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <Progress percent={progress} size="small" showInfo={false} strokeColor={progressColor} />
          </div>
          <Text style={{ fontSize: 11, fontWeight: 700, color: progressColor }}>{progress}%</Text>
        </div>

        <div className="pl-mobile-card__meta">
          <span>
            {proj.start_date ? dayjs(proj.start_date).format('DD/MM') : '—'}
            {' → '}
            {proj.planned_end_date ? dayjs(proj.planned_end_date).format('DD/MM/YYYY') : '—'}
            {proj.duration_days > 0 ? ` · ${proj.duration_days} ngày` : ''}
          </span>
          {remainingDays !== null && (
            <span style={{ color: daysColor, fontWeight: 600 }}>{formatRemainingDays(proj)}</span>
          )}
          {proj.project_manager_name && <span>QL: {proj.project_manager_name}</span>}
        </div>

        <div className="pl-mobile-card__actions">
          <Button
            type="text"
            size="small"
            icon={<ProjectOutlined />}
            onClick={() => navigate(`/projects/${proj.id}`)}
          >
            Tiến độ
          </Button>
          <Dropdown menu={{ items: buildMobileProjectMenuItems(proj, access) }} trigger={['click']} placement="bottomRight">
            <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
          </Dropdown>
        </div>
      </div>
    )
  }

  // ---------- Mobile Project List Row (danh sách dọc cô đặc) ----------
  const MobileProjectListRow = ({ project: proj }) => {
    const statusColor = STATUS_BORDER_COLORS[proj.status] || '#d9d9d9'
    const progress = proj.overall_progress || 0
    const progressColor = progress >= 70 ? '#52c41a' : progress >= 40 ? '#1677ff' : '#fa8c16'
    const access = projectAccessFor(proj)
    const remainingDays = proj.remaining_days ?? null
    const daysColor = getRemainingDaysColor(remainingDays, proj.planned_end_date)
    return (
      <div className="pl-mobile-row" style={{ borderLeftColor: statusColor }}>
        <div className="pl-mobile-row__body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
            {proj.is_pinned && <PushpinFilled style={{ color: '#fa8c16', fontSize: 11, flexShrink: 0 }} />}
            <Text type="secondary" style={{ fontSize: 10, flexShrink: 0 }}>{proj.code}</Text>
            <Tag
              color={getOptionColor(PROJECT_STATUS_OPTIONS, proj.status)}
              style={{ margin: 0, fontSize: 10, borderRadius: 999, padding: '0 5px', flexShrink: 0 }}
            >
              {getOptionLabel(PROJECT_STATUS_OPTIONS, proj.status)}
            </Tag>
          </div>
          <div className="pl-mobile-row__title" onClick={() => openProjectDetail(proj)}>
            {proj.name}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <Progress percent={progress} size="small" showInfo={false} strokeColor={progressColor} />
            </div>
            <Text style={{ fontSize: 11, fontWeight: 700, color: progressColor, flexShrink: 0 }}>{progress}%</Text>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 2, fontSize: 10, color: '#8c8c8c' }}>
            <span>
              {proj.start_date ? dayjs(proj.start_date).format('DD/MM') : '—'}
              {' → '}
              {proj.planned_end_date ? dayjs(proj.planned_end_date).format('DD/MM/YYYY') : '—'}
            </span>
            {remainingDays !== null && (
              <span style={{ color: daysColor, fontWeight: 600 }}>{formatRemainingDays(proj)}</span>
            )}
          </div>
        </div>
        <div className="pl-mobile-row__actions">
          <Tooltip title="Mở bảng tiến độ">
            <Button
              type="text"
              size="small"
              icon={<ProjectOutlined />}
              onClick={() => navigate(`/projects/${proj.id}`)}
            />
          </Tooltip>
          <Dropdown menu={{ items: buildMobileProjectMenuItems(proj, access) }} trigger={['click']} placement="bottomRight">
            <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
          </Dropdown>
        </div>
      </div>
    )
  }

  // ---------- Table columns (table view) ----------
  const columns = [
    {
      title: '',
      key: 'pin',
      width: 44,
      fixed: 'left',
      align: 'center',
      render: (_, record) => (
        <Tooltip title={record.is_pinned ? 'Bỏ ghim' : 'Ghim lên đầu'}>
          <Button
            type="text"
            size="small"
            icon={record.is_pinned ? <PushpinFilled style={{ color: '#fa8c16' }} /> : <PushpinOutlined />}
            onClick={() => handleTogglePin(record)}
          />
        </Tooltip>
      ),
    },
    { title: 'Mã', dataIndex: 'code', key: 'code', width: 110, fixed: 'left' },
    {
      title: 'Tên dự án',
      dataIndex: 'name',
      key: 'name',
      width: 180,
      ellipsis: true,
      render: (text, record) => (
        <Button type="link" style={{ padding: 0 }} onClick={() => openProjectDetail(record)}>
          {text}
        </Button>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 130,
      render: (status) => (
        <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, status)}>
          {getOptionLabel(PROJECT_STATUS_OPTIONS, status)}
        </Tag>
      ),
    },
    {
      title: 'Đã xong',
      dataIndex: 'overall_progress',
      key: 'overall_progress',
      width: 120,
      render: (val) => <Progress percent={val || 0} size="small" />,
    },
    {
      title: 'Ngày bắt đầu',
      dataIndex: 'start_date',
      key: 'start_date',
      width: 108,
      render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—'),
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'planned_end_date',
      key: 'planned_end_date',
      width: 108,
      render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—'),
    },
    {
      title: 'Số ngày',
      dataIndex: 'duration_days',
      key: 'duration_days',
      width: 72,
      align: 'center',
      render: (v) => formatDurationDays(v),
    },
    {
      title: 'Còn lại',
      dataIndex: 'remaining_days',
      key: 'remaining_days',
      width: 88,
      align: 'center',
      render: (_, record) => {
        const label = formatRemainingDays(record)
        const overdue = label === 'Quá hạn'
        return (
          <Text style={{ color: overdue ? '#cf1322' : undefined, fontWeight: overdue ? 600 : undefined }}>
            {label}
          </Text>
        )
      },
    },
    {
      title: 'Lịch',
      dataIndex: 'schedule_status',
      key: 'schedule_status',
      width: 110,
      render: (status, record) => {
        const displayStatus = record.status === 'planning' ? 'upcoming' : status
        return displayStatus ? (
          <Tag color={getOptionColor(SCHEDULE_STATUS_OPTIONS, displayStatus)}>
            {getOptionLabel(SCHEDULE_STATUS_OPTIONS, displayStatus)}
          </Tag>
        ) : (
          '—'
        )
      },
    },
    {
      title: 'QL dự án',
      dataIndex: 'project_manager_name',
      key: 'project_manager_name',
      width: 130,
      ellipsis: true,
      render: (text) => text || '—',
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 180,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Mở bảng tiến độ">
            <Button
              type="text"
              icon={<ProjectOutlined />}
              onClick={() => navigate(`/projects/${record.id}`)}
            />
          </Tooltip>
          {projectAccessFor(record).canEditProject && (
            <Tooltip title="Đổi trạng thái">
              <Dropdown
                trigger={['click']}
                menu={{
                  selectable: true,
                  selectedKeys: [record.status],
                  items: PROJECT_STATUS_OPTIONS.map((opt) => ({
                    key: opt.value,
                    label: <Tag color={opt.color} style={{ margin: 0 }}>{opt.label}</Tag>,
                  })),
                  onClick: ({ key }) => handleQuickStatusChange(record, key),
                }}
              >
                <Button type="text" icon={<SwapOutlined />} />
              </Dropdown>
            </Tooltip>
          )}
          <Tooltip title="Xuất báo cáo PDF">
            <Button
              type="text"
              icon={<FilePdfOutlined />}
              loading={false}
              onClick={() => handleExportReport(record)}
            />
          </Tooltip>
          {projectAccessFor(record).canEditProject && (
            <Tooltip title="Sửa">
              <Button type="text" icon={<EditOutlined />} onClick={() => handleEdit(record)} />
            </Tooltip>
          )}
          {projectAccessFor(record).canDeleteProject && (
            <Popconfirm title="Xóa dự án này?" onConfirm={() => handleDelete(record.id)}>
              <Button type="text" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  const mobileFiltersActive = Boolean(
    filters.search ||
    filters.status ||
    filters.behind_schedule ||
    filters.year != null ||
    filters.month != null,
  )

  const mobileKpiChips = [
    { key: 'planning', label: 'Kế hoạch', value: kpi?.by_status?.planning ?? 0, color: '#722ed1', bg: '#f9f0ff' },
    { key: 'in_progress', label: 'Đang làm', value: kpi?.in_progress ?? 0, color: '#1890ff', bg: '#e6f4ff' },
    { key: 'pending_acceptance', label: 'Chờ NT', value: kpi?.by_status?.pending_acceptance ?? 0, color: '#faad14', bg: '#fffbe6' },
    { key: 'accepted', label: 'Đã NT', value: kpi?.by_status?.accepted ?? 0, color: '#52c41a', bg: '#f6ffed' },
    { key: 'closed', label: 'Đã đóng', value: kpi?.by_status?.closed ?? 0, color: '#8c8c8c', bg: '#f5f5f5' },
  ]

  const mobileOverflowItems = [
    {
      key: 'refresh',
      icon: <ReloadOutlined />,
      label: 'Làm mới',
      onClick: () => { fetchProjects(); fetchSummary() },
    },
    {
      key: 'view',
      icon: mobileListView ? <AppstoreOutlined /> : <UnorderedListOutlined />,
      label: mobileListView ? 'Dạng thẻ' : 'Dạng danh sách',
      onClick: () => setMobileListView((v) => !v),
    },
    ...(canCreateProject
      ? [{
          key: 'add',
          icon: <PlusOutlined />,
          label: 'Thêm dự án',
          onClick: handleAdd,
        }]
      : []),
  ]

  const yearFilterOptions = Array.from({ length: 5 }, (_, i) => {
    const y = currentYear - 1 + i
    return { value: y, label: String(y) }
  })

  return (
    <div className={isMobile ? 'projects-page-mobile projects-page-mobile--compact' : undefined} style={isMobile ? undefined : { padding: '0 4px' }}>
      {isMobile && (
        <>
          <div className="pl-compact-stats">
            <button
              type="button"
              className={`pl-compact-stats__total${!filters.status && !filters.behind_schedule ? ' is-active' : ''}`}
              style={{
                border: 0,
                background: 'transparent',
                cursor: 'pointer',
                padding: 0,
              }}
              onClick={() => handleStatCardClick('all')}
            >
              {summaryLoading ? '…' : (kpi?.total_projects ?? '—')} DA
            </button>
            {mobileKpiChips.map((item) => {
              const active = filters.status === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`pl-compact-stats__chip${active ? ' is-active' : ''}`}
                  style={{
                    color: item.color,
                    borderColor: active ? item.color : '#e2e8f0',
                    background: active ? item.bg : '#fff',
                  }}
                  onClick={() => handleStatCardClick(item.key)}
                >
                  <strong>{summaryLoading ? '…' : item.value}</strong>
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>

          <div className="pl-mobile-controls">
            <div className="pl-compact-bar">
              <div className="pl-compact-bar__left">
                <Select
                  value={filters.year}
                  onChange={(v) => {
                    setFilters((f) => ({ ...f, year: v ?? null }))
                    setPagination((p) => ({ ...p, current: 1 }))
                  }}
                  style={{ width: 88 }}
                  size="small"
                  allowClear
                  placeholder="Năm"
                  options={yearFilterOptions}
                  popupMatchSelectWidth={false}
                />
              </div>
              <div className="pl-compact-bar__actions">
                <Button
                  type="text"
                  size="small"
                  className={showMobileSearch || mobileFiltersActive ? 'is-active' : undefined}
                  icon={showMobileSearch ? <CloseOutlined /> : <SearchOutlined />}
                  onClick={() => setShowMobileSearch((prev) => !prev)}
                  aria-label="Tìm kiếm / bộ lọc"
                />
                <Dropdown menu={{ items: mobileOverflowItems }} trigger={['click']} placement="bottomRight">
                  <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
                </Dropdown>
              </div>
            </div>

            {showMobileSearch && (
              <div className="pl-mobile-filters">
                <Input
                  prefix={<SearchOutlined />}
                  placeholder="Tìm mã, tên dự án..."
                  allowClear
                  value={filters.search}
                  onChange={(e) => {
                    setFilters((f) => ({ ...f, search: e.target.value, focus_id: null }))
                    setPagination((p) => ({ ...p, current: 1 }))
                  }}
                />
                <Select
                  placeholder="Lọc trạng thái"
                  allowClear
                  style={{ width: '100%' }}
                  value={filters.status}
                  onChange={(v) => {
                    setFilters((f) => ({ ...f, status: v ?? null, behind_schedule: false }))
                    setPagination((p) => ({ ...p, current: 1 }))
                  }}
                  options={PROJECT_STATUS_OPTIONS}
                />
                <Select
                  style={{ width: '100%' }}
                  value={filters.month}
                  allowClear
                  placeholder="Tất cả các tháng"
                  onChange={(v) => {
                    setFilters((f) => ({ ...f, month: v ?? null }))
                    setPagination((p) => ({ ...p, current: 1 }))
                  }}
                  options={Array.from({ length: 12 }, (_, i) => ({
                    value: i + 1,
                    label: `Tháng ${i + 1}`,
                  }))}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {total} dự án
                </Text>
              </div>
            )}
          </div>
        </>
      )}

      <Card
        className={isMobile ? 'projects-mobile-list-card' : undefined}
        bordered={!isMobile}
        styles={isMobile ? { body: { padding: 0, background: 'transparent' } } : undefined}
        title={
          isMobile ? null : (
          <Space wrap size={8}>
            <Space size={6}>
              <ProjectOutlined />
              <span>Dự án</span>
            </Space>
          </Space>
          )
        }
        extra={
          isMobile ? null : (
          <Space wrap>
            <Button
              type={viewMode === 'table' ? 'primary' : 'default'}
              icon={viewMode === 'table' ? <AppstoreOutlined /> : <UnorderedListOutlined />}
              onClick={() => setViewMode(viewMode === 'table' ? 'card' : 'table')}
            >
              {viewMode === 'table' ? 'Dạng thẻ' : 'Dạng bảng'}
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => { fetchProjects(); fetchSummary() }}>
              Tải lại
            </Button>
            {canCreateProject && (
              <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
                Thêm dự án
              </Button>
            )}
          </Space>
          )
        }
      >
        {/* KPI — desktop */}
        {!isMobile && (
        <Row
          gutter={[12, 12]}
          style={{ marginBottom: 20, flexWrap: 'nowrap', overflowX: 'auto' }}
          className="stats-row project-kpi-row"
        >
          <Col flex="1 0 150px" style={{ minWidth: 150 }}>
            <StatCard
              title="Tổng Dự Án"
              value={kpi?.total_projects ?? '—'}
              icon={ProjectOutlined}
              color="#1677ff"
              loading={summaryLoading}
              active={!filters.status && !filters.behind_schedule}
              onClick={() => handleStatCardClick('all')}
            />
          </Col>
          <Col flex="1 0 150px" style={{ minWidth: 150 }}>
            <StatCard
              title="Lên Kế Hoạch"
              value={kpi?.by_status?.planning ?? 0}
              icon={FundProjectionScreenOutlined}
              color="#722ed1"
              loading={summaryLoading}
              active={filters.status === 'planning'}
              onClick={() => handleStatCardClick('planning')}
            />
          </Col>
          <Col flex="1 0 150px" style={{ minWidth: 150 }}>
            <StatCard
              title="Đang Thực Hiện"
              value={kpi?.in_progress ?? '—'}
              icon={SyncOutlined}
              color="#1890ff"
              loading={summaryLoading}
              active={filters.status === 'in_progress'}
              onClick={() => handleStatCardClick('in_progress')}
            />
          </Col>
          <Col flex="1 0 150px" style={{ minWidth: 150 }}>
            <StatCard
              title="Đã Đóng"
              value={kpi?.by_status?.closed ?? 0}
              icon={CloseCircleOutlined}
              color="#8c8c8c"
              loading={summaryLoading}
              active={filters.status === 'closed'}
              onClick={() => handleStatCardClick('closed')}
            />
          </Col>
          <Col flex="1 0 150px" style={{ minWidth: 150 }}>
            <StatCard
              title="Chờ Nghiệm Thu"
              value={kpi?.by_status?.pending_acceptance ?? 0}
              icon={ClockCircleOutlined}
              color="#faad14"
              loading={summaryLoading}
              active={filters.status === 'pending_acceptance'}
              onClick={() => handleStatCardClick('pending_acceptance')}
            />
          </Col>
          <Col flex="1 0 150px" style={{ minWidth: 150 }}>
            <StatCard
              title="Đã Nghiệm Thu"
              value={kpi?.by_status?.accepted ?? 0}
              icon={CheckCircleOutlined}
              color="#52c41a"
              loading={summaryLoading}
              active={filters.status === 'accepted'}
              onClick={() => handleStatCardClick('accepted')}
            />
          </Col>
        </Row>
        )}

        {/* Filter inline — desktop */}
        {!isMobile && (
        <Row gutter={[12, 8]} style={{ marginBottom: 16 }} align="middle">
          <Col xs={24} sm={12} md={8}>
            <Input
              prefix={<SearchOutlined />}
              placeholder="Tìm mã, tên dự án..."
              allowClear
              value={filters.search}
              onChange={(e) => {
                setFilters((f) => ({ ...f, search: e.target.value, focus_id: null }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              placeholder="Lọc trạng thái"
              allowClear
              style={{ width: '100%' }}
              value={filters.status}
              onChange={(v) => {
                setFilters((f) => ({ ...f, status: v ?? null, behind_schedule: false }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
              options={PROJECT_STATUS_OPTIONS}
            />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Select
              style={{ width: '100%' }}
              value={filters.year}
              placeholder="Tất cả"
              allowClear
              onChange={(v) => {
                setFilters((f) => ({ ...f, year: v ?? null }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
              options={yearFilterOptions}
            />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Select
              style={{ width: '100%' }}
              value={filters.month}
              allowClear
              placeholder="Tất cả các tháng"
              onChange={(v) => {
                setFilters((f) => ({ ...f, month: v ?? null }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
              options={Array.from({ length: 12 }, (_, i) => ({
                value: i + 1,
                label: `Tháng ${i + 1}`,
              }))}
            />
          </Col>
          <Col>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {total} dự án
            </Text>
          </Col>
        </Row>
        )}

        {/* Card Grid View */}
        {viewMode === 'card' ? (
          loading ? (
            isMobile ? (
              <div className="pl-mobile-list-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {[1, 2, 3].map((i) => (
                  <Card
                    key={i}
                    loading
                    style={{ borderRadius: 12, borderLeft: '4px solid #d9d9d9' }}
                  />
                ))}
              </div>
            ) : (
              <Row gutter={[16, 16]}>
                {[1, 2, 3].map((i) => (
                  <Col key={i} xs={24} sm={12} lg={8}>
                    <Card loading style={{ height: 200 }} />
                  </Col>
                ))}
              </Row>
            )
          ) : projects.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: '#999' }}>
              Không có dự án nào
            </div>
          ) : (
            <>
              {isMobile ? (
                <div className="pl-mobile-list-wrap">
                  {mobileListView ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {projects.map((project) => (
                        <MobileProjectListRow key={project.id} project={project} />
                      ))}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {projects.map((project) => (
                        <MobileProjectCard key={project.id} project={project} />
                      ))}
                    </div>
                  )}
                  {total > pagination.pageSize && (
                    <div style={{ textAlign: 'center', marginTop: 12 }}>
                      <Space>
                        <Button
                          size="small"
                          disabled={pagination.current === 1}
                          onClick={() => setPagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {pagination.current}/{Math.ceil(total / pagination.pageSize)}
                        </Text>
                        <Button
                          size="small"
                          disabled={pagination.current >= Math.ceil(total / pagination.pageSize)}
                          onClick={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Row gutter={[16, 16]}>
                    {projects.map((project) => (
                      <Col key={project.id} xs={24} sm={12} lg={8}>
                        <ProjectCard project={project} />
                      </Col>
                    ))}
                  </Row>
                  {total > pagination.pageSize && (
                    <div style={{ textAlign: 'right', marginTop: 16 }}>
                      <Space>
                        <Button
                          disabled={pagination.current === 1}
                          onClick={() => setPagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <Text type="secondary">
                          Trang {pagination.current} / {Math.ceil(total / pagination.pageSize)}
                        </Text>
                        <Button
                          disabled={pagination.current >= Math.ceil(total / pagination.pageSize)}
                          onClick={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                  )}
                </>
              )}
            </>
          )
        ) : (
          /* Table View */
          <Table
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={projects}
            scroll={{ x: 1364 }}
            pagination={{
              current: pagination.current,
              pageSize: pagination.pageSize,
              total,
              showSizeChanger: true,
              showTotal: (t) => `Tổng ${t} dự án`,
              onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
            }}
            rowClassName={(record) =>
              `project-row-${record.status}${record.is_pinned ? ' project-row-pinned' : ''}`
            }
          />
        )}
      </Card>

      {isMobile && canCreateProject && (
        <button type="button" className="mpm-fab" onClick={handleAdd}>
          <PlusOutlined />
          <span>Thêm dự án</span>
        </button>
      )}

      {/* Form Drawer — đồng bộ kiểu thao tác với trang Sửa chữa */}
      <Drawer
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        title={editingProject ? 'Cập nhật dự án' : 'Thêm dự án mới'}
        open={modalVisible}
        onClose={() => {
          setModalVisible(false)
          setEditingProject(null)
          form.resetFields()
          resetBuildingPicker()
          resetModalState()
        }}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '94%' : undefined}
        width={isMobile ? '100%' : 'min(720px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setModalVisible(false)
                setEditingProject(null)
                form.resetFields()
                resetBuildingPicker()
                resetModalState()
              }}
            >
              Đóng
            </Button>
            <Button type="primary" onClick={() => form.submit()}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Row gutter={16}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="code" label="Mã dự án" rules={[{ required: true, message: 'Nhập mã dự án' }]}>
                <Input placeholder="VD: DA-2026-001" />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="name" label="Tên dự án" rules={[{ required: true, message: 'Nhập tên dự án' }]}>
                <Input placeholder="Tên công trình dự án" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="building_name" label="Tên công trình">
            <AutoComplete
              options={buildingSuggestOptions}
              placeholder="Tìm hoặc nhập tên công trình"
              allowClear
              filterOption={(inputValue, option) =>
                String(option?.value ?? '')
                  .toLowerCase()
                  .includes(String(inputValue || '').toLowerCase().trim())
              }
              onSelect={applyAddressFromBuildingName}
              onChange={handleBuildingNameChange}
            />
          </Form.Item>

          <Form.Item
            name="address"
            label="Địa chỉ"
            extra="Công trình có sẵn: tự lấy địa chỉ. Công trình mới: nhập tay."
          >
            <Input placeholder="Địa chỉ công trình" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="contact_person" label="Người liên hệ">
                <Input placeholder="Nhập tên người liên hệ" />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="contact_phone" label="Số điện thoại">
                <Input placeholder="Nhập số điện thoại" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc dự kiến">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="status" label="Trạng thái">
                <Select options={PROJECT_STATUS_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={isMobile ? 24 : 12}>
              <Form.Item name="project_manager" label="Quản lý dự án">
                <Select
                  placeholder="Chọn người quản lý"
                  allowClear={user?.role !== 'project_manager' && user?.role !== 'technician'}
                  disabled={user?.role === 'project_manager' || user?.role === 'technician'}
                  showSearch
                  optionFilterProp="label"
                  options={projectManagerOptions}
                />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="work_scope" label="Phạm vi công việc">
            <TextArea rows={2} placeholder="Mô tả phạm vi thi công / triển khai" />
          </Form.Item>

          <Form.Item name="description" label="Mô tả">
            <TextArea rows={2} />
          </Form.Item>

          <Form.Item
            label="Tài liệu đính kèm"
            extra="File lưu riêng theo dự án, hiển thị trong tab Tài liệu (Công việc = tên dự án)"
          >
            {editingProject && existingFiles.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                {existingFiles
                  .filter((file) => !filesToDelete.includes(file.id))
                  .map((file) => (
                    <div
                      key={file.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 4,
                        padding: '4px 8px',
                        background: '#fafafa',
                        borderRadius: 6,
                      }}
                    >
                      <Text ellipsis style={{ flex: 1, marginRight: 8 }}>
                        {file.name}
                      </Text>
                      <Button
                        type="link"
                        danger
                        size="small"
                        onClick={() => setFilesToDelete((prev) => [...prev, file.id])}
                      >
                        Xóa
                      </Button>
                    </div>
                  ))}
              </div>
            )}
            <Upload
              multiple
              beforeUpload={() => false}
              fileList={pendingFiles}
              onChange={({ fileList }) => setPendingFiles(fileList)}
            >
              <Button icon={<PaperClipOutlined />}>
                {editingProject ? 'Thêm / thay file' : 'Chọn file'}
              </Button>
            </Upload>
          </Form.Item>
        </Form>
      </Drawer>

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
        canEdit={detailProject ? !!projectAccessFor(detailProject).canEditProject : false}
        onEdit={(p) => handleEdit(p)}
        onOpenWorkspace={(p) => {
          if (p?.id) navigate(`/projects/${p.id}`)
        }}
      />

      <Drawer
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        title={
          documentsModalProject
            ? `Tài liệu — ${documentsModalProject.name}`
            : 'Tài liệu dự án'
        }
        open={!!documentsModalProject}
        onClose={() => {
          setDocumentsModalProject(null)
          setProjectDocuments([])
        }}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '88%' : undefined}
        width={isMobile ? '100%' : 'min(720px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => {
                setDocumentsModalProject(null)
                setProjectDocuments([])
              }}
            >
              Đóng
            </Button>
            <Button
              type="primary"
              onClick={() => {
                if (documentsModalProject?.id) {
                  navigate(`/projects/${documentsModalProject.id}`)
                }
              }}
            >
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
            {
              title: 'Loại',
              dataIndex: 'doc_type',
              width: 110,
              render: () => getOptionLabel(DOC_TYPE_OPTIONS, 'file'),
            },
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
