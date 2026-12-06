import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Tabs,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Drawer,
  Dropdown,
  Form,
  Input,
  Select,
  message,
  Popconfirm,
  Row,
  Col,
  InputNumber,
  Empty,
  Spin,
} from 'antd'
import {
  ArrowLeftOutlined,
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  SafetyCertificateOutlined,
  FilePdfOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  SendOutlined,
} from '@ant-design/icons'
import { ProjectReportExportModal } from './projects/ProjectReportExport'
import dayjs from 'dayjs'
import api, { getApiErrorMessage, getResponseData, getResponseObject, getAllPaginatedData } from '../utils/api'
import { useAuthStore } from '../store/authStore'
import {
  PROJECT_STATUS_OPTIONS,
  TASK_STATUS_OPTIONS,
  TASK_PRIORITY_OPTIONS,
  PROJECT_ROLE_OPTIONS,
  ITEM_STATUS_OPTIONS,
  getOptionLabel,
  getOptionColor,
} from './projects/constants'
import { resolveProjectAccess, canEditTask } from './projects/permissions'
import { filterTechDepartmentUsers } from '../utils/rolePermissions'
import WarrantyMonthsField from './warranty/components/WarrantyMonthsField'
import { WARRANTY_MONTHS_MAX, WARRANTY_MONTHS_MIN } from './warranty/constants'
import TaskDocumentsPanel from './projects/TaskDocumentsPanel'
import ProjectWorkspace from './projects/workspace/ProjectWorkspace'
import { mapScheduleDependencies, mapWbsTreeResponse } from './projects/workspace/mapWbsTreeResponse'
import { fetchWbsTree, fetchProjectOverview, recalculateProject, previewScheduleChange, applyScheduleChange, updateProjectScheduleMode, syncTaskPersonnelPool } from './projects/api/projectApi'
import { showProjectVersionConflict } from './projects/utils/projectConflict'
import { assertEndDateNotBeforeStart } from './projects/utils/dateRangeValidation'
import SchedulePreviewModal from './projects/workspace/SchedulePreviewModal'
import { NODE_TYPES } from './projects/workspace/buildWbsTree'
import ProjectOverviewTab from './projects/ProjectOverviewTab'
import ProjectTeamTab from './projects/ProjectTeamTab'
import ProjectStaffingTab from './projects/staffing/ProjectStaffingTab'
import ProjectDailyLogTab from './projects/dailyLog/ProjectDailyLogTab'
import ProjectDocumentsTab from './projects/ProjectDocumentsTab'
import ProjectAttentionPanel from './projects/ProjectAttentionPanel'
import ProjectSummaryStrip from './projects/workspace/ProjectSummaryStrip'
import { insightsFromOverview } from './projects/projectInsights'
import { freshSince, freshTaskIds, readSeenAt, writeSeenAt } from './projects/workspace/taskUpdates'
import { applyTaskStatusProgressSync } from './projects/workspace/taskStatusProgress'
import DateTimeField from '../components/ui/DateTimeField'
import './projects/projectWorkspace.css'
import './projects/staffing/projectStaffing.css'

const { TextArea } = Input

const WORKSPACE_REFRESH_DEBOUNCE_MS = 500
const PROJECT_TABS = ['overview', 'workspace', 'log', 'staffing', 'team', 'documents']

/** Gắn assignments vào tasks — chỉ lấy assignment của dự án hiện tại */
const enrichTasksWithAssignments = async (taskList, projectId) => {
  if (!taskList?.length) return []
  const taskIds = new Set(taskList.map((t) => t.id))
  try {
    const assignments = await getAllPaginatedData(
      '/project-task-assignments/',
      { task__project: projectId },
      { pageSize: 500, maxPages: 50 }
    )
    const byTask = {}
    assignments.forEach((a) => {
      if (!taskIds.has(a.task)) return
      if (!byTask[a.task]) byTask[a.task] = []
      byTask[a.task].push(a)
    })
    return taskList.map((t) => ({ ...t, assignments: byTask[t.id] || [] }))
  } catch {
    return taskList.map((t) => ({ ...t, assignments: t.assignments || [] }))
  }
}

const ProjectDetail = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const isProjectManager = user?.role === 'project_manager'
  const [loading, setLoading] = useState(true)
  const [project, setProject] = useState(null)
  const [stats, setStats] = useState(null)
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches
  )
  const [phases, setPhases] = useState([])
  const [tasks, setTasks] = useState([])
  const [assignments, setAssignments] = useState([])
  const [users, setUsers] = useState([])
  const [activeTab, setActiveTab] = useState('overview')
  const [staffingFocusTaskId, setStaffingFocusTaskId] = useState(null)
  const [overview, setOverview] = useState(null)
  /** Lọc nhanh Bảng tiến độ (Tất cả / Quá hạn / …) — tab Tổng quan bấm số để mở bảng đã lọc */
  const [workspaceFilter, setWorkspaceFilter] = useState('all')
  const [memberNameHint, setMemberNameHint] = useState(null)
  /** Mốc «đã xem» dự án của người dùng (localStorage) — đánh dấu công việc mới cập nhật */
  const [seenAt, setSeenAt] = useState(null)

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (PROJECT_TABS.includes(tab)) setActiveTab(tab)
    const raw = searchParams.get('task')
    if (!raw) return
    const taskId = Number(raw)
    if (Number.isFinite(taskId)) setStaffingFocusTaskId(taskId)
  }, [searchParams])

  const [phaseModalOpen, setPhaseModalOpen] = useState(false)
  const [itemModalOpen, setItemModalOpen] = useState(false)
  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [memberModalOpen, setMemberModalOpen] = useState(false)
  const [editingPhase, setEditingPhase] = useState(null)
  const [editingItem, setEditingItem] = useState(null)
  const [editingTask, setEditingTask] = useState(null)
  const [editingMember, setEditingMember] = useState(null)
  const [selectedPhaseForItem, setSelectedPhaseForItem] = useState(null)

  const [phaseForm] = Form.useForm()
  const [itemForm] = Form.useForm()
  const [taskForm] = Form.useForm()
  const [memberForm] = Form.useForm()
  const [warrantyForm] = Form.useForm()

  const [warrantyModalOpen, setWarrantyModalOpen] = useState(false)
  const [taskModalParent, setTaskModalParent] = useState(null)
  const [wbsTree, setWbsTree] = useState([])
  const [scheduleDependencies, setScheduleDependencies] = useState([])
  const [reportModalOpen, setReportModalOpen] = useState(false)
  const [teamRefreshToken, setTeamRefreshToken] = useState(0)
  const [schedulePreviewOpen, setSchedulePreviewOpen] = useState(false)
  const [schedulePreview, setSchedulePreview] = useState(null)
  const [pendingScheduleTrigger, setPendingScheduleTrigger] = useState(null)
  const [scheduleApplyLoading, setScheduleApplyLoading] = useState(false)
  const workspaceRefreshTimer = useRef(null)
  const workspaceRefreshInFlight = useRef(null)

  const access = useMemo(
    () => resolveProjectAccess(user, assignments, project),
    [user, assignments, project]
  )

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true)
      const [response, overviewData] = await Promise.all([
        api.get(`/projects/${id}/dashboard/`),
        fetchProjectOverview(id).catch(() => null),
      ])
      const data = getResponseObject(response)
      if (data) {
        setProject((prev) => ({ ...prev, ...data.project }))
        setStats(data.stats)
      }
      if (overviewData) setOverview(overviewData)
    } catch (error) {
      message.error('Không tải được thông tin dự án')
      console.error(error)
    } finally {
      setLoading(false)
    }
  }, [id])

  /** Tải phases + tasks + wbs + dashboard trong một lần (tránh vòng lặp useEffect) */
  const refreshWorkspaceData = useCallback(async () => {
    if (!id) return

    if (workspaceRefreshInFlight.current) {
      return workspaceRefreshInFlight.current
    }

    const promise = (async () => {
      try {
        const [phRes, taskList, dashRes, wbsData, overviewData] = await Promise.all([
          api.get('/project-phases/', { params: { project: id } }),
          getAllPaginatedData('/project-tasks/', { project: id }, { pageSize: 500, maxPages: 20 }),
          api.get(`/projects/${id}/dashboard/`),
          fetchWbsTree(id, { includeCritical: true }),
          fetchProjectOverview(id).catch(() => null),
        ])

        const freshPhases = getResponseData(phRes) || []
        const freshTasks = await enrichTasksWithAssignments(taskList, id)
        const dash = getResponseObject(dashRes)

        setPhases(freshPhases)
        setTasks(freshTasks)
        if (dash) {
          setProject({
            ...dash.project,
            version: wbsData?.version ?? dash.project?.version,
            active_baseline_id:
              wbsData?.active_baseline_id ?? dash.project?.active_baseline_id ?? null,
          })
          setStats(dash.stats)
        }
        setWbsTree(
          mapWbsTreeResponse(wbsData, {
            project: dash?.project,
            phases: freshPhases,
            tasks: freshTasks,
          })
        )
        setScheduleDependencies(mapScheduleDependencies(wbsData))
        if (overviewData) setOverview(overviewData)
        setTeamRefreshToken((t) => t + 1)
      } catch (error) {
        console.error('[refreshWorkspaceData]', error)
      }
    })()

    workspaceRefreshInFlight.current = promise
    try {
      await promise
    } finally {
      workspaceRefreshInFlight.current = null
    }
  }, [id])

  /** Sau khi xóa phase/item/task — rollup lại rồi refresh UI */
  const refreshAfterDelete = useCallback(async () => {
    if (!id) return
    try {
      await recalculateProject(id)
    } catch (error) {
      console.error('[refreshAfterDelete] recalculate failed', error)
    }
    await refreshWorkspaceData()
  }, [id, refreshWorkspaceData])

  const scheduleWorkspaceRefresh = useCallback(() => {
    if (workspaceRefreshTimer.current) {
      clearTimeout(workspaceRefreshTimer.current)
    }
    workspaceRefreshTimer.current = setTimeout(() => {
      workspaceRefreshTimer.current = null
      refreshWorkspaceData()
    }, WORKSPACE_REFRESH_DEBOUNCE_MS)
  }, [refreshWorkspaceData])

  const loadAssignments = useCallback(async () => {
    try {
      const response = await api.get('/project-assignments/', { params: { project: id } })
      setAssignments(getResponseData(response) || [])
    } catch (error) {
      console.error(error)
    }
  }, [id])

  const loadAll = useCallback(async () => {
    try {
      setLoading(true)
      const assignRes = await api.get('/project-assignments/', { params: { project: id } })
      setAssignments(getResponseData(assignRes) || [])
      await refreshWorkspaceData()
    } finally {
      setLoading(false)
    }
  }, [id, refreshWorkspaceData])

  useEffect(() => {
    const loadUsers = async () => {
      try {
        const response = await api.get('/users/', { params: { status: 'active' } })
        const data = response.data
        const all = Array.isArray(data) ? data : data?.results || []
        setUsers(filterTechDepartmentUsers(all))
      } catch (error) {
        console.error(error)
      }
    }
    loadUsers()
    loadAll()
    return () => {
      if (workspaceRefreshTimer.current) {
        clearTimeout(workspaceRefreshTimer.current)
      }
    }
  }, [id])

  const itemsByPhase = useMemo(() => {
    const map = {}
    phases.forEach((phase) => {
      map[phase.id] = phase.items || []
    })
    return map
  }, [phases])

  const taskAssigneeUserOptions = useMemo(() => {
    const toOption = (u) => {
      const codePart = u.employee_code ? ` [${u.employee_code}]` : ''
      const deptPart = u.department ? ` (${u.department})` : ''
      const label = `${u.full_name || u.username || ''}${codePart}${deptPart}`.trim()
      return { value: u.id, label, searchText: `${u.full_name || ''} ${u.employee_code || ''}`.toLowerCase() }
    }
    if (!editingTask) {
      return users.map(toOption)
    }
    const userIds = new Set(users.map((u) => u.id))
    const extras = (editingTask.assignments || [])
      .filter((a) => !userIds.has(a.user))
      .map((a) => ({ value: a.user, label: a.user_name || `Người dùng ${a.user}`, searchText: (a.user_name || '').toLowerCase() }))
    return [...users.map(toOption), ...extras]
  }, [users, editingTask])

  /** Ô Nhân sự của form thành viên: NV kỹ thuật đang làm + người đang sửa / đang thêm từ tab Nhân sự */
  const memberUserOptions = useMemo(() => {
    const options = users.map((u) => ({ value: Number(u.id), label: u.full_name || u.username }))
    Object.entries(memberNameHint || {}).forEach(([uid, name]) => {
      if (!options.some((o) => o.value === Number(uid))) {
        options.unshift({ value: Number(uid), label: name || `NV #${uid}` })
      }
    })
    return options
  }, [users, memberNameHint])

  /** Pool hiển thị Phân công: gồm NV đã nghỉ vẫn còn trên lịch sử task/team */
  const staffingDisplayUsers = useMemo(() => {
    const byId = new Map((users || []).map((u) => [Number(u.id), u]))
    const addGhost = (id, name) => {
      const uid = Number(id)
      if (!Number.isFinite(uid) || byId.has(uid)) return
      byId.set(uid, {
        id: uid,
        full_name: name || `NV #${uid}`,
        role: 'technician',
        status: 'inactive',
        is_terminated: true,
      })
    }
    ;(assignments || []).forEach((a) => {
      if (a?.user != null) addGhost(a.user, a.user_name)
    })
    ;(tasks || []).forEach((t) => {
      ;(t.assignments || []).forEach((a) => {
        if (a?.user != null) addGhost(a.user, a.user_name)
      })
    })
    return Array.from(byId.values())
  }, [users, assignments, tasks])

  const rootTasks = useMemo(() => tasks.filter((t) => !t.parent_task), [tasks])
  /** Tài khoản + hồ sơ nhân viên liên kết — lọc "Việc của tôi" trên Bảng tiến độ */
  const myUserIds = useMemo(
    () => [user?.id, user?.staff_profile].filter(Boolean).map(Number),
    [user?.id, user?.staff_profile],
  )

  /** Việc cần xử lý (quá hạn, đến hạn, trễ bắt đầu, chưa có người…) — từ API overview (một nguồn
   *  cho dải tóm tắt, tab Tổng quan và ngăn Cần xử lý) */
  const insights = useMemo(() => insightsFromOverview(overview, tasks), [overview, tasks])
  const [attentionGroup, setAttentionGroup] = useState(null)

  // Lần mở dự án trước làm mốc «mới cập nhật»; rời trang thì ghi mốc mới
  useEffect(() => {
    if (!user?.id || !id) return undefined
    setSeenAt(readSeenAt(user.id, id))
    return () => writeSeenAt(user.id, id)
  }, [user?.id, id])

  const markUpdatesSeen = useCallback(() => {
    const now = Date.now()
    writeSeenAt(user?.id, id, now)
    setSeenAt(now)
  }, [user?.id, id])

  /** Công việc lá có cập nhật mới của người khác kể từ lần xem trước (việc cha chỉ là nhóm) */
  const freshIds = useMemo(() => {
    const parentIds = new Set(tasks.map((t) => t.parent_task).filter(Boolean).map(Number))
    const ids = freshTaskIds(overview?.task_updates, freshSince(seenAt), myUserIds)
    return new Set([...ids].filter((tid) => !parentIds.has(tid)))
  }, [overview?.task_updates, seenAt, myUserIds, tasks])

  const openWorkspaceFiltered = useCallback((filterKey = 'all') => {
    setWorkspaceFilter(filterKey)
    setActiveTab('workspace')
  }, [])

  // --- Phase CRUD ---
  const openPhaseModal = (phase = null) => {
    setEditingPhase(phase)
    phaseForm.resetFields()
    if (phase) {
      phaseForm.setFieldsValue({
        ...phase,
        start_date: phase.start_date ? dayjs(phase.start_date) : null,
        planned_end_date: phase.planned_end_date ? dayjs(phase.planned_end_date) : null,
      })
    } else {
      phaseForm.setFieldsValue({ project: Number(id), order: phases.length + 1, weight: 0 })
    }
    setPhaseModalOpen(true)
  }

  const savePhase = async (values) => {
    const payload = {
      project: Number(id),
      name: values.name?.trim(),
      description: values.description || '',
      order: values.order ?? 0,
      weight: values.weight ?? 0,
      status: values.status || 'pending',
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      planned_end_date: values.planned_end_date
        ? values.planned_end_date.format('YYYY-MM-DD')
        : null,
    }
    if (!assertEndDateNotBeforeStart(payload.start_date, payload.planned_end_date)) {
      return
    }
    try {
      if (editingPhase) {
        await api.patch(`/project-phases/${editingPhase.id}/`, payload)
        message.success('Cập nhật giai đoạn thành công')
      } else {
        await api.post('/project-phases/', payload)
        message.success('Thêm giai đoạn thành công')
      }
      setPhaseModalOpen(false)
      await refreshWorkspaceData()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi lưu giai đoạn'))
    }
  }

  const deletePhase = async (phaseId) => {
    try {
      await api.delete(`/project-phases/${phaseId}/`)
      message.success('Đã xóa giai đoạn và nội dung bên trong')
      if (editingPhase?.id === phaseId) {
        setPhaseModalOpen(false)
        setEditingPhase(null)
      }
      await refreshAfterDelete()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể xóa giai đoạn'))
      throw error
    }
  }

  // --- Item CRUD ---
  const openItemModal = (phaseId, item = null) => {
    setSelectedPhaseForItem(phaseId)
    setEditingItem(item)
    itemForm.resetFields()
    if (item) {
      itemForm.setFieldsValue({
        ...item,
        start_date: item.start_date ? dayjs(item.start_date) : null,
        planned_end_date: item.planned_end_date ? dayjs(item.planned_end_date) : null,
      })
    } else {
      const phaseItems = itemsByPhase[phaseId] || []
      itemForm.setFieldsValue({
        phase: phaseId,
        order: phaseItems.length + 1,
        weight: 0,
        status: 'pending',
      })
    }
    setItemModalOpen(true)
  }

  const saveItem = async (values) => {
    const payload = {
      phase: selectedPhaseForItem,
      name: values.name?.trim(),
      description: values.description || '',
      order: values.order ?? 0,
      weight: values.weight ?? 0,
      status: values.status || 'pending',
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      planned_end_date: values.planned_end_date
        ? values.planned_end_date.format('YYYY-MM-DD')
        : null,
      notes: values.notes || '',
    }
    if (!assertEndDateNotBeforeStart(payload.start_date, payload.planned_end_date)) {
      return
    }
    try {
      if (editingItem) {
        await api.patch(`/project-items/${editingItem.id}/`, payload)
        message.success('Cập nhật hạng mục thành công')
      } else {
        await api.post('/project-items/', payload)
        message.success('Thêm hạng mục thành công')
      }
      setItemModalOpen(false)
      await refreshWorkspaceData()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi lưu hạng mục'))
    }
  }

  const deleteItem = async (itemId) => {
    try {
      await api.delete(`/project-items/${itemId}/`)
      message.success('Đã xóa hạng mục và các công việc liên quan')
      if (editingItem?.id === itemId) {
        setItemModalOpen(false)
        setEditingItem(null)
      }
      await refreshAfterDelete()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể xóa hạng mục'))
      throw error
    }
  }

  // --- Task CRUD ---
  const openTaskModal = (task = null, parentTask = null, preset = null) => {
    setEditingTask(task)
    setTaskModalParent(parentTask)
    taskForm.resetFields()
    if (task) {
      taskForm.setFieldsValue({
        ...task,
        start_date: task.start_date ? dayjs(task.start_date) : null,
        due_date: task.due_date ? dayjs(task.due_date) : null,
        assignee_ids: (task.assignments || []).map((a) => a.user),
        parent_task: task.parent_task || undefined,
      })
    } else {
      taskForm.setFieldsValue({
        project: Number(id),
        priority: 'medium',
        status: 'pending',
        parent_task: parentTask?.id || undefined,
        phase: preset?.phase || undefined,
        item: preset?.item || undefined,
      })
    }
    setTaskModalOpen(true)
  }

  const syncTaskAssignees = async (taskId, assigneeIds = []) => {
    await syncTaskPersonnelPool(taskId, assigneeIds)
  }

  const saveTask = async (values) => {
    const synced = applyTaskStatusProgressSync({
      status: values.status || 'pending',
      progress_percent: values.progress_percent ?? 0,
    })
    const payload = {
      project: Number(id),
      phase: values.phase || null,
      item: values.item || null,
      parent_task: values.parent_task || null,
      name: values.name?.trim(),
      description: values.description || '',
      priority: values.priority || 'medium',
      status: synced.status,
      progress_percent: synced.progress_percent,
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      due_date: values.due_date ? values.due_date.format('YYYY-MM-DD') : null,
      notes: values.notes || '',
      weight: values.weight ?? 0,
    }
    if (
      !assertEndDateNotBeforeStart(
        payload.start_date,
        payload.due_date,
        'Hạn hoàn thành không được nhỏ hơn ngày bắt đầu'
      )
    ) {
      return
    }
    let taskId
    try {
      if (editingTask) {
        await api.patch(`/project-tasks/${editingTask.id}/`, payload)
        taskId = editingTask.id
      } else {
        const res = await api.post('/project-tasks/', payload)
        taskId = getResponseObject(res)?.id
      }
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi lưu công việc'))
      return
    }
    // Công việc đã lưu; lỗi đồng bộ người thực hiện báo riêng để không hiểu nhầm là chưa lưu
    try {
      if (taskId) await syncTaskAssignees(taskId, values.assignee_ids || [])
      message.success(editingTask ? 'Cập nhật công việc thành công' : 'Thêm công việc thành công')
    } catch (error) {
      message.warning(
        `Đã lưu công việc nhưng chưa cập nhật được người thực hiện: ${getApiErrorMessage(error, 'lỗi không xác định')}`
      )
    }
    setTaskModalOpen(false)
    setTaskModalParent(null)
    await refreshWorkspaceData()
  }

  const deleteTask = async (taskId) => {
    try {
      await api.delete(`/project-tasks/${taskId}/`)
      message.success('Đã xóa công việc')
      if (editingTask?.id === taskId) {
        setTaskModalOpen(false)
        setTaskModalParent(null)
        setEditingTask(null)
      }
      await refreshAfterDelete()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể xóa công việc'))
      throw error
    }
  }

  const patchPhase = useCallback(async (phaseId, fields) => {
    await api.patch(`/project-phases/${phaseId}/`, fields)
    scheduleWorkspaceRefresh()
  }, [scheduleWorkspaceRefresh])

  const patchItem = useCallback(async (itemId, fields) => {
    await api.patch(`/project-items/${itemId}/`, fields)
    scheduleWorkspaceRefresh()
  }, [scheduleWorkspaceRefresh])

  const patchTask = useCallback(
    async (taskId, fields) => {
      let payload = { ...fields }
      if ('status' in fields || 'progress_percent' in fields) {
        payload = {
          ...fields,
          ...applyTaskStatusProgressSync({
            status: fields.status,
            progress_percent: fields.progress_percent ?? 0,
          }),
        }
      }
      await api.patch(`/project-tasks/${taskId}/`, payload)
      scheduleWorkspaceRefresh()
    },
    [scheduleWorkspaceRefresh]
  )

  const entityTypeForNode = (node) => {
    if (node.nodeType === NODE_TYPES.PHASE) return 'phase'
    if (node.nodeType === NODE_TYPES.ITEM) return 'item'
    return 'task'
  }

  const handleScheduleDateChange = useCallback(
    async (node, field, value) => {
      if (project?.schedule_mode !== 'auto') return false
      const oldVal = field === 'start_date' ? node.startDate : node.finishDate
      const trigger = {
        entity_type: entityTypeForNode(node),
        entity_id: node.entityId,
        field,
        new_value: value,
        old_value: oldVal || null,
      }
      try {
        const preview = await previewScheduleChange(id, trigger, project?.version)
        if (preview?.error) {
          message.warning(preview.message || 'Không thể xem trước lịch')
          return false
        }
        setPendingScheduleTrigger(trigger)
        setSchedulePreview(preview)
        setSchedulePreviewOpen(true)
        return true
      } catch (error) {
        if (showProjectVersionConflict(error, refreshWorkspaceData)) return false
        message.error('Không thể xem trước thay đổi lịch')
        return false
      }
    },
    [id, project?.schedule_mode, project?.version, refreshWorkspaceData]
  )

  const confirmScheduleApply = useCallback(async () => {
    if (!pendingScheduleTrigger) return
    setScheduleApplyLoading(true)
    try {
      const result = await applyScheduleChange(id, pendingScheduleTrigger, project?.version)
      if (result?.project_version != null) {
        setProject((p) => (p ? { ...p, version: result.project_version } : p))
      }
      message.success('Đã áp dụng thay đổi lịch')
      setSchedulePreviewOpen(false)
      setPendingScheduleTrigger(null)
      await refreshWorkspaceData()
    } catch (error) {
      if (showProjectVersionConflict(error, refreshWorkspaceData)) return
      message.error('Không thể áp dụng thay đổi lịch')
    } finally {
      setScheduleApplyLoading(false)
    }
  }, [id, pendingScheduleTrigger, project?.version, refreshWorkspaceData])

  const handleScheduleModeChange = useCallback(
    async (mode) => {
      try {
        await updateProjectScheduleMode(id, mode)
        setProject((p) => (p ? { ...p, schedule_mode: mode } : p))
        message.success(mode === 'auto' ? 'Đã bật Lịch tự động' : 'Đã chuyển Lịch thủ công')
      } catch {
        message.error('Không đổi được chế độ lịch')
      }
    },
    [id]
  )

  const refreshWorkspace = useCallback(async () => {
    await refreshWorkspaceData()
  }, [refreshWorkspaceData])

  const openTaskFromAttention = (task) => {
    setAttentionGroup(null)
    if (task && canEditTask(access, task, user?.id)) {
      openTaskModal(task)
    } else {
      setActiveTab('workspace')
    }
  }

  const handleOpenStaffing = useCallback((nodeOrTaskId) => {
    const taskId =
      typeof nodeOrTaskId === 'object' && nodeOrTaskId != null
        ? nodeOrTaskId.entityId
        : nodeOrTaskId
    if (taskId) setStaffingFocusTaskId(taskId)
    setActiveTab('staffing')
  }, [])

  const onTaskFormValuesChange = (changedValues, allValues) => {
    if (!('status' in changedValues) && !('progress_percent' in changedValues)) return
    const fromStatus = 'status' in changedValues
    const fromProgress = 'progress_percent' in changedValues
    const synced = applyTaskStatusProgressSync(
      {
        status: allValues.status,
        progress_percent: allValues.progress_percent ?? 0,
      },
      { fromStatus, fromProgress }
    )
    const updates = {}
    if (synced.status !== allValues.status) updates.status = synced.status
    if (synced.progress_percent !== allValues.progress_percent) {
      updates.progress_percent = synced.progress_percent
    }
    if (Object.keys(updates).length) {
      taskForm.setFieldsValue(updates)
    }
  }

  // --- Member CRUD ---
  const openMemberModal = (member = null) => {
    setEditingMember(member)
    setMemberNameHint(member?.user != null ? { [member.user]: member.user_name } : null)
    memberForm.resetFields()
    if (member) {
      memberForm.setFieldsValue({
        user: member.user,
        role: member.role,
        status: member.status || 'active',
        participation_from: member.participation_from ? dayjs(member.participation_from) : null,
        participation_to: member.participation_to ? dayjs(member.participation_to) : null,
      })
    } else {
      memberForm.setFieldsValue({ project: Number(id), status: 'active', role: 'technician' })
    }
    setMemberModalOpen(true)
  }

  const saveMember = async (values) => {
    const payload = {
      project: Number(id),
      user: values.user,
      role: values.role,
      status: values.status || 'active',
      participation_from: values.participation_from
        ? values.participation_from.format('YYYY-MM-DD')
        : null,
      participation_to: values.participation_to
        ? values.participation_to.format('YYYY-MM-DD')
        : null,
    }
    try {
      if (editingMember) {
        await api.patch(`/project-assignments/${editingMember.id}/`, payload)
        message.success('Cập nhật thành viên thành công')
      } else {
        await api.post('/project-assignments/', payload)
        message.success('Thêm thành viên thành công')
      }
      setMemberModalOpen(false)
      loadAssignments()
      setTeamRefreshToken((t) => t + 1)
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi lưu thành viên'))
    }
  }

  /**
   * Xóa thành viên. Còn lịch phân công từ hôm nay → backend trả 409; hỏi lại rồi gửi
   * cut_schedule=1 để rút người đó khỏi lưới (có báo Telegram) trước khi xóa.
   */
  const deleteMember = async (memberId, { cutSchedule = false } = {}) => {
    try {
      await api.delete(`/project-assignments/${memberId}/`, {
        params: cutSchedule ? { cut_schedule: 1 } : undefined,
      })
      message.success(cutSchedule ? 'Đã rút khỏi lưới phân công và xóa thành viên' : 'Đã xóa thành viên')
      loadAssignments()
      if (cutSchedule) await refreshWorkspaceData()
      else setTeamRefreshToken((t) => t + 1)
    } catch (error) {
      const data = error?.response?.data
      if (error?.response?.status === 409 && data?.code === 'has_future_schedule') {
        Modal.confirm({
          title: 'Thành viên còn lịch phân công',
          content: (
            <div>
              <p>{data.detail}</p>
              {data.tasks?.length > 0 && (
                <p style={{ marginBottom: 0 }}>Công việc: {data.tasks.slice(0, 5).join(', ')}{data.tasks.length > 5 ? '…' : ''}</p>
              )}
              <p style={{ marginTop: 8 }}>Rút người này khỏi các ngày từ hôm nay rồi xóa khỏi nhóm?</p>
            </div>
          ),
          okText: 'Rút lịch và xóa',
          okButtonProps: { danger: true },
          cancelText: 'Giữ lại',
          onOk: () => deleteMember(memberId, { cutSchedule: true }),
        })
        return
      }
      message.error(getApiErrorMessage(error, 'Không thể xóa thành viên'))
    }
  }

  const editMemberFromContribution = (record) => {
    const member = assignments.find((a) => a.id === record.assignment_id)
    if (member) {
      openMemberModal({
        ...member,
        participation_from: record.participation_from ?? member.participation_from,
        participation_to: record.participation_to ?? member.participation_to,
      })
    }
  }

  const addMemberFromWorkspace = (record) => {
    setEditingMember(null)
    setMemberNameHint(record.user_name ? { [record.user_id]: record.user_name } : null)
    memberForm.resetFields()
    memberForm.setFieldsValue({
      project: Number(id),
      user: record.user_id,
      status: 'active',
      role: record.project_role || 'technician',
    })
    setMemberModalOpen(true)
  }

  /** Bắt đầu thực hiện / Gửi nghiệm thu — backend kiểm tra bước chuyển (services/project_lifecycle.py) */
  const handleProjectStatusStep = async (status, successText) => {
    try {
      await api.patch(`/projects/${id}/`, { status })
      message.success(successText)
      loadDashboard()
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể cập nhật trạng thái'))
    }
  }

  const handleAcceptProject = async () => {
    try {
      await api.post(`/projects/${id}/accept/`, { notes: '' })
      message.success('Nghiệm thu dự án thành công')
      loadDashboard()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Không thể nghiệm thu')
    }
  }

  const handleCloseProject = async () => {
    try {
      await api.post(`/projects/${id}/close/`, { notes: '' })
      message.success('Đóng dự án thành công')
      loadDashboard()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Không thể đóng dự án')
    }
  }

  const handleConvertToWarranty = async (values) => {
    try {
      const res = await api.post(`/projects/${id}/convert_to_warranty/`, {
        warranty_months: values.warranty_months,
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : undefined,
        address: values.address || '',
        contact_person: values.contact_person || '',
        contact_phone: values.contact_phone || '',
        content: values.content || '',
      })
      message.success('Đã chuyển sang công trình bảo hành')
      setWarrantyModalOpen(false)
      warrantyForm.resetFields()
      loadDashboard()
      refreshWorkspaceData()
      const warrantyProjectId = getResponseObject(res)?.warranty_project_id
      if (warrantyProjectId) {
        message.info(`Mã công trình bảo hành: ${warrantyProjectId}`)
      }
    } catch (error) {
      message.error(error.response?.data?.detail || 'Không thể chuyển sang bảo hành')
    }
  }

  const openWarrantyModal = () => {
    warrantyForm.resetFields()
    warrantyForm.setFieldsValue({
      address: project?.address || project?.building_address || '',
      contact_person: project?.contact_person || '',
      contact_phone: project?.contact_phone || '',
      content: project?.work_scope || project?.description || '',
      warranty_months: 12,
      start_date: project?.acceptance_date ? dayjs(project.acceptance_date) : dayjs(),
    })
    setWarrantyModalOpen(true)
  }

  const taskFormPhase = Form.useWatch('phase', taskForm)
  /** Hạng mục chỉ trong giai đoạn đã chọn (chưa chọn giai đoạn thì hiện tất cả kèm tên giai đoạn) */
  const phaseItemsOptions = useMemo(() => {
    const opts = []
    phases.forEach((ph) => {
      if (taskFormPhase && ph.id !== taskFormPhase) return
      ;(ph.items || itemsByPhase[ph.id] || []).forEach((it) => {
        opts.push({ value: it.id, label: taskFormPhase ? it.name : `${ph.name} → ${it.name}`, phaseId: ph.id })
      })
    })
    return opts
  }, [phases, itemsByPhase, taskFormPhase])

  const itemPhaseId = useMemo(() => {
    const map = {}
    phases.forEach((ph) => (ph.items || itemsByPhase[ph.id] || []).forEach((it) => { map[it.id] = ph.id }))
    return map
  }, [phases, itemsByPhase])

  if (loading && !project) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    )
  }

  if (!project) {
    return (
      <Empty description="Không tìm thấy dự án">
        <Button onClick={() => navigate('/projects')}>Quay lại danh sách</Button>
      </Empty>
    )
  }

  const workspaceTab = {
    key: 'workspace',
    label: freshIds.size ? (
      <span className="pd-tab-label">
        Bảng tiến độ
        <span className="pd-tab-fresh" title={`${freshIds.size} công việc mới cập nhật`}>{freshIds.size}</span>
      </span>
    ) : 'Bảng tiến độ',
    children: (
      <ProjectWorkspace
        project={{ ...project, overall_progress: stats?.overall_progress }}
        phases={phases}
        treeData={wbsTree}
        scheduleDependencies={scheduleDependencies}
        access={access}
        userId={user?.id}
        userIds={myUserIds}
        overview={overview}
        freshIds={freshIds}
        onMarkUpdatesSeen={markUpdatesSeen}
        taskFilter={workspaceFilter}
        onTaskFilterChange={setWorkspaceFilter}
        onRefresh={refreshWorkspace}
        onOpenPhaseModal={openPhaseModal}
        onOpenItemModal={openItemModal}
        onOpenTaskModal={openTaskModal}
        onDeletePhase={deletePhase}
        onDeleteTask={deleteTask}
        onDeleteItem={deleteItem}
        onSavePhase={patchPhase}
        onSaveItem={patchItem}
        onSaveTask={patchTask}
        onScheduleDateChange={handleScheduleDateChange}
        onScheduleModeChange={handleScheduleModeChange}
        onOpenStaffing={handleOpenStaffing}
      />
    ),
  }

  const tabItems = [
    {
      key: 'overview',
      label: 'Tổng quan',
      children: (
        <ProjectOverviewTab
          project={project}
          overview={overview}
          insights={insights}
          stats={stats}
          onGoWorkspace={openWorkspaceFiltered}
          onFilterWorkspace={openWorkspaceFiltered}
          onGoStaffing={() => setActiveTab('staffing')}
          onGoTeam={() => setActiveTab('team')}
          onGoLog={() => setActiveTab('log')}
          onOpenTask={openTaskFromAttention}
        />
      ),
    },
    workspaceTab,
    {
      key: 'log',
      label: 'Nhật ký',
      children: <ProjectDailyLogTab projectId={id} project={project} refreshToken={teamRefreshToken} />,
    },
    {
      key: 'staffing',
      label: 'Phân công',
      children: (
        <ProjectStaffingTab
          projectId={id}
          project={project}
          phases={phases}
          wbsTree={wbsTree}
          tasks={tasks}
          users={staffingDisplayUsers}
          access={access}
          userId={user?.id}
          focusTaskId={staffingFocusTaskId}
          onFocusTaskHandled={() => setStaffingFocusTaskId(null)}
          onRefresh={refreshWorkspace}
        />
      ),
    },
    {
      key: 'team',
      label: 'Nhân sự',
      children: (
        <ProjectTeamTab
          projectId={id}
          project={project}
          access={access}
          refreshToken={teamRefreshToken}
          onOpenMemberModal={() => openMemberModal()}
          onEditMember={editMemberFromContribution}
          onDeleteMember={deleteMember}
          onAddMemberFromWorkspace={addMemberFromWorkspace}
          onGoStaffing={() => setActiveTab('staffing')}
        />
      ),
    },
    {
      key: 'documents',
      label: 'Tài liệu',
      children: (
        <ProjectDocumentsTab
          projectId={id}
          tasks={tasks}
          phases={phases}
          canEdit={access.canEditProject}
          isMobile={isMobile}
          refreshToken={teamRefreshToken}
        />
      ),
    },
  ]

  return (
    <div className={`project-detail-page${isMobile ? ' is-mobile-compact' : ''}`} style={{ padding: isMobile ? 0 : '0 4px' }}>
      {access.isObserver && (
        <div
          style={{
            marginBottom: isMobile ? 6 : 12,
            padding: '6px 10px',
            background: 'var(--app-tone-warning-bg)',
            border: '1px solid var(--c-bd-ffd591)',
            borderRadius: 8,
            color: 'var(--c-tx-ad6800)',
            fontSize: 12,
          }}
        >
          {['accepted', 'closed'].includes(project.status) && isProjectManager
            ? project.status === 'closed'
              ? 'Dự án đã đóng, bạn không thể chỉnh sửa.'
              : 'Dự án đã nghiệm thu, bạn không thể chỉnh sửa.'
            : 'Chế độ xem — bạn không phải người phụ trách dự án này nên không thể chỉnh sửa.'}
        </div>
      )}
      <div className={`project-detail-header${isMobile ? ' project-detail-header--compact' : ''}`}>
        {isMobile ? (
          <>
            <Button
              type="text"
              size="small"
              icon={<ArrowLeftOutlined />}
              onClick={() => navigate('/projects')}
              aria-label="Danh sách"
            />
            <div className="project-detail-header-compact-main">
              <div className="project-detail-header-title">
                {project.code} — {project.name}
              </div>
              <Tag
                color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)}
                className="project-detail-header-status"
              >
                {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
              </Tag>
            </div>
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'reload',
                    icon: <ReloadOutlined />,
                    label: 'Tải lại',
                    onClick: loadAll,
                  },
                  {
                    key: 'report',
                    icon: <FilePdfOutlined />,
                    label: 'Xuất báo cáo',
                    onClick: () => setReportModalOpen(true),
                  },
                  ...(project.status === 'planning' && access.canEditProject
                    ? [{
                        key: 'start',
                        icon: <PlayCircleOutlined />,
                        label: 'Bắt đầu thực hiện',
                        onClick: () => handleProjectStatusStep('in_progress', 'Dự án đã chuyển sang Đang thực hiện'),
                      }]
                    : []),
                  ...(project.status === 'in_progress' && access.canEditProject
                    ? [{
                        key: 'submit',
                        icon: <SendOutlined />,
                        label: 'Gửi nghiệm thu',
                        onClick: () => handleProjectStatusStep('pending_acceptance', 'Đã chuyển sang Chờ nghiệm thu'),
                      }]
                    : []),
                  ...(project.status === 'accepted' && !project.converted_to_warranty && access.canEditProject
                    ? [{
                        key: 'warranty',
                        icon: <SafetyCertificateOutlined />,
                        label: 'Chuyển bảo hành',
                        onClick: openWarrantyModal,
                      }]
                    : []),
                  ...(['in_progress', 'pending_acceptance'].includes(project.status) && access.canEditProject
                    ? [{
                        key: 'accept',
                        icon: <CheckCircleOutlined />,
                        label: 'Nghiệm thu',
                        onClick: () => {
                          Modal.confirm({
                            title: 'Bạn có chắc chắn muốn nghiệm thu dự án này?',
                            okText: 'Nghiệm thu',
                            cancelText: 'Hủy',
                            onOk: handleAcceptProject,
                          })
                        },
                      }]
                    : []),
                  ...(project.status === 'accepted' && access.canEditProject
                    ? [{
                        key: 'close',
                        icon: <CloseCircleOutlined />,
                        label: 'Đóng dự án',
                        danger: true,
                        onClick: () => {
                          Modal.confirm({
                            title: 'Bạn có chắc chắn muốn đóng dự án này?',
                            okText: 'Đóng dự án',
                            cancelText: 'Hủy',
                            okButtonProps: { danger: true },
                            onOk: handleCloseProject,
                          })
                        },
                      }]
                    : []),
                ],
              }}
              trigger={['click']}
            >
              <Button type="text" size="small" icon={<MoreOutlined />} title="Thêm thao tác" />
            </Dropdown>
          </>
        ) : (
        <Space wrap>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/projects')}>
            Danh sách
          </Button>
          <span className="project-detail-header-title">
            {project.code} — {project.name}
          </span>
          <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)}>
            {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
          </Tag>
        </Space>
        )}
        {!isMobile ? (
          <Space wrap>
            <Button icon={<ReloadOutlined />} onClick={loadAll}>
              Tải lại
            </Button>
            <Button type="primary" icon={<FilePdfOutlined />} onClick={() => setReportModalOpen(true)}>
              Xuất báo cáo
            </Button>
            {project.status === 'planning' && access.canEditProject && (
              <Popconfirm
                title="Bắt đầu thực hiện dự án?"
                description="Ngày bắt đầu để trống sẽ được ghi là hôm nay."
                okText="Bắt đầu"
                cancelText="Hủy"
                onConfirm={() => handleProjectStatusStep('in_progress', 'Dự án đã chuyển sang Đang thực hiện')}
              >
                <Button icon={<PlayCircleOutlined />}>Bắt đầu thực hiện</Button>
              </Popconfirm>
            )}
            {project.status === 'in_progress' && access.canEditProject && (
              <Popconfirm
                title="Gửi nghiệm thu dự án?"
                okText="Gửi nghiệm thu"
                cancelText="Hủy"
                onConfirm={() => handleProjectStatusStep('pending_acceptance', 'Đã chuyển sang Chờ nghiệm thu')}
              >
                <Button icon={<SendOutlined />}>Gửi nghiệm thu</Button>
              </Popconfirm>
            )}
            {project.status === 'accepted' && !project.converted_to_warranty && access.canEditProject && (
              <Button type="primary" icon={<SafetyCertificateOutlined />} onClick={openWarrantyModal}>
                Chuyển bảo hành
              </Button>
            )}
            {['in_progress', 'pending_acceptance'].includes(project.status) && access.canEditProject && (
              <Popconfirm
                title="Bạn có chắc chắn muốn nghiệm thu dự án này?"
                okText="Nghiệm thu"
                cancelText="Hủy"
                onConfirm={handleAcceptProject}
              >
                <Button icon={<CheckCircleOutlined />}>Nghiệm thu</Button>
              </Popconfirm>
            )}
            {project.status === 'accepted' && access.canEditProject && (
              <Popconfirm
                title="Bạn có chắc chắn muốn đóng dự án này?"
                okText="Đóng dự án"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={handleCloseProject}
              >
                <Button icon={<CloseCircleOutlined />}>Đóng dự án</Button>
              </Popconfirm>
            )}
          </Space>
        ) : null}
      </div>
      <ProjectSummaryStrip
        project={project}
        stats={stats}
        insights={insights}
        overview={overview}
        onOpenAttention={setAttentionGroup}
        onOpenStaffing={() => setActiveTab('staffing')}
        onOpenOverview={() => setActiveTab('overview')}
      />
      <Drawer
        title="Công việc cần xử lý"
        open={!!attentionGroup}
        onClose={() => setAttentionGroup(null)}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '80%' : undefined}
        width={isMobile ? '100%' : 'min(640px, 96vw)'}
      >
        <ProjectAttentionPanel
          insights={insights}
          group={attentionGroup || 'overdue'}
          onGroupChange={setAttentionGroup}
          onOpenTask={openTaskFromAttention}
          onOpenLog={() => { setAttentionGroup(null); setActiveTab('log') }}
          maxHeight="none"
        />
      </Drawer>
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={tabItems}
        className={isMobile ? 'project-detail-tabs-mobile' : undefined}
        tabBarGutter={isMobile ? 8 : undefined}
        style={{ color: 'var(--c-tx-000000)' }}
      />

      {/* Phase drawer */}
      <Drawer
        title={editingPhase ? 'Sửa giai đoạn' : 'Thêm giai đoạn'}
        open={phaseModalOpen}
        onClose={() => setPhaseModalOpen(false)}
        destroyOnClose
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '92%' : undefined}
        width={isMobile ? '100%' : 480}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <div>
              {editingPhase && access.canEditProject && (
                <Popconfirm
                  title={`Xóa giai đoạn "${editingPhase.name}"? Toàn bộ hạng mục và công việc bên trong cũng sẽ bị xóa.`}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => deletePhase(editingPhase.id)}
                >
                  <Button danger icon={<DeleteOutlined />}>
                    Xóa
                  </Button>
                </Popconfirm>
              )}
            </div>
            <Space>
              <Button onClick={() => setPhaseModalOpen(false)}>Hủy</Button>
              <Button type="primary" onClick={() => phaseForm.submit()}>
                Lưu
              </Button>
            </Space>
          </div>
        }
      >
        <Form form={phaseForm} layout="vertical" onFinish={savePhase}>
          <Form.Item name="name" label="Tên giai đoạn" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="order" label="Thứ tự">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="weight" label="Trọng số (%)">
                <InputNumber min={0} max={100} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="description" label="Mô tả">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Drawer>

      {/* Item drawer */}
      <Drawer
        title={editingItem ? 'Sửa hạng mục' : 'Thêm hạng mục'}
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        destroyOnClose
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '92%' : undefined}
        width={isMobile ? '100%' : 480}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <div>
              {editingItem && access.canEditProject && (
                <Popconfirm
                  title={`Xóa hạng mục "${editingItem.name}"? Toàn bộ công việc bên trong cũng sẽ bị xóa.`}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => deleteItem(editingItem.id)}
                >
                  <Button danger icon={<DeleteOutlined />}>
                    Xóa
                  </Button>
                </Popconfirm>
              )}
            </div>
            <Space>
              <Button onClick={() => setItemModalOpen(false)}>Hủy</Button>
              <Button type="primary" onClick={() => itemForm.submit()}>
                Lưu
              </Button>
            </Space>
          </div>
        }
      >
        <Form form={itemForm} layout="vertical" onFinish={saveItem}>
          <Form.Item name="name" label="Tên hạng mục" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="order" label="Thứ tự">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="weight" label="Trọng số (%)">
                <InputNumber min={0} max={100} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="status" label="Trạng thái">
            <Select options={ITEM_STATUS_OPTIONS} />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="notes" label="Ghi chú">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Drawer>

      {/* Task drawer */}
      <Drawer
        title={
          editingTask
            ? 'Sửa công việc'
            : taskModalParent
              ? `Thêm công việc con — ${taskModalParent.name}`
              : 'Thêm công việc'
        }
        open={taskModalOpen}
        onClose={() => {
          setTaskModalOpen(false)
          setTaskModalParent(null)
        }}
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '94%' : undefined}
        width={isMobile ? '100%' : 640}
        destroyOnClose
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <div>
              {editingTask && canEditTask(access, editingTask, user?.id) && (
                <Popconfirm
                  title={`Xóa công việc "${editingTask.name}"?`}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => deleteTask(editingTask.id)}
                >
                  <Button danger icon={<DeleteOutlined />}>
                    Xóa
                  </Button>
                </Popconfirm>
              )}
            </div>
            <Space>
              <Button
                onClick={() => {
                  setTaskModalOpen(false)
                  setTaskModalParent(null)
                }}
              >
                Hủy
              </Button>
              <Button type="primary" onClick={() => taskForm.submit()}>
                Lưu
              </Button>
            </Space>
          </div>
        }
      >
        <Form
          form={taskForm}
          layout="vertical"
          onFinish={saveTask}
          onValuesChange={onTaskFormValuesChange}
        >
          <Form.Item name="name" label="Tên công việc" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="parent_task" label="Công việc cha (công việc con)">
            <Select
              allowClear
              disabled={!!taskModalParent}
              placeholder="Để trống = công việc chính"
              options={rootTasks
                .filter((t) => !editingTask || t.id !== editingTask.id)
                .map((t) => ({ value: t.id, label: t.name }))}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="phase" label="Giai đoạn">
                <Select
                  allowClear
                  options={phases.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(phaseId) => {
                    const item = taskForm.getFieldValue('item')
                    if (item && itemPhaseId[item] !== phaseId) taskForm.setFieldsValue({ item: undefined })
                  }}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="item" label="Hạng mục">
                <Select
                  allowClear
                  options={phaseItemsOptions}
                  onChange={(itemId) => {
                    if (itemId && itemPhaseId[itemId]) taskForm.setFieldsValue({ phase: itemPhaseId[itemId] })
                  }}
                />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="priority" label="Mức ưu tiên">
                <Select options={TASK_PRIORITY_OPTIONS} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="status" label="Trạng thái">
                <Select options={TASK_STATUS_OPTIONS} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="due_date" label="Hạn hoàn thành">
                <DateTimeField style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="assignee_ids" label="Người thực hiện">
            <Select
              mode="multiple"
              allowClear
              showSearch
              placeholder="Chọn nhân viên (tìm theo tên hoặc mã NV)"
              filterOption={(input, option) =>
                (option?.searchText ?? option?.label ?? '').toLowerCase().includes(input.toLowerCase().trim())
              }
              options={taskAssigneeUserOptions}
            />
          </Form.Item>
          <Form.Item name="progress_percent" label="Tiến độ (%)">
            <InputNumber min={0} max={100} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="weight" label="Trọng số (%)">
            <InputNumber min={0} max={100} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="description" label="Mô tả">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
        {editingTask?.id && (
          <TaskDocumentsPanel
            taskId={editingTask.id}
            canEdit={canEditTask(access, editingTask, user?.id)}
          />
        )}
      </Drawer>

      {/* Convert to warranty */}
      <Drawer
        title="Chuyển sang công trình bảo hành"
        open={warrantyModalOpen}
        onClose={() => setWarrantyModalOpen(false)}
        destroyOnClose
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '92%' : undefined}
        width={isMobile ? '100%' : 520}
        footer={
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setWarrantyModalOpen(false)}>Hủy</Button>
            <Button type="primary" onClick={() => warrantyForm.submit()}>
              Chuyển bảo hành
            </Button>
          </Space>
        }
      >
        <Form form={warrantyForm} layout="vertical" onFinish={handleConvertToWarranty}>
          <Form.Item label="Mã dự án">
            <Input value={project?.code} disabled />
          </Form.Item>
          <Form.Item label="Tên công trình">
            <Input value={project?.building_name || project?.name || ''} disabled />
          </Form.Item>
          <Form.Item name="address" label="Địa chỉ">
            <Input placeholder="Địa chỉ công trình bảo hành" />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="contact_person" label="Người liên hệ">
                <Input placeholder="Người liên hệ" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="contact_phone" label="Số điện thoại">
                <Input placeholder="Số điện thoại" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="content" label="Nội dung bảo hành">
            <Input.TextArea rows={3} placeholder="Phạm vi / nội dung bảo hành" />
          </Form.Item>
          <Form.Item
            name="warranty_months"
            label="Thời gian bảo hành"
            rules={[
              { required: true, message: 'Vui lòng chọn thời gian bảo hành' },
              {
                type: 'number',
                min: WARRANTY_MONTHS_MIN,
                max: WARRANTY_MONTHS_MAX,
                message: `Thời gian bảo hành từ ${WARRANTY_MONTHS_MIN} đến ${WARRANTY_MONTHS_MAX} tháng`,
              },
            ]}
          >
            <WarrantyMonthsField />
          </Form.Item>
          <Form.Item
            name="start_date"
            label="Ngày bắt đầu bảo hành"
            rules={[{ required: true, message: 'Vui lòng chọn ngày bắt đầu' }]}
          >
            <DateTimeField format="DD/MM/YYYY" style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Drawer>

      {/* Member drawer */}
      <Drawer
        title={editingMember ? 'Sửa thành viên' : 'Thêm thành viên'}
        open={memberModalOpen}
        onClose={() => setMemberModalOpen(false)}
        destroyOnClose
        className={isMobile ? 'project-mobile-form-drawer' : undefined}
        placement={isMobile ? 'bottom' : 'right'}
        height={isMobile ? '85%' : undefined}
        width={isMobile ? '100%' : 480}
        footer={
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={() => setMemberModalOpen(false)}>Hủy</Button>
            <Button type="primary" onClick={() => memberForm.submit()}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Form form={memberForm} layout="vertical" onFinish={saveMember}>
          <Form.Item name="user" label="Nhân sự" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              disabled={!!editingMember}
              options={memberUserOptions}
            />
          </Form.Item>
          <Form.Item
            name="role"
            label="Vai trò trong nhóm"
            rules={[{ required: true }]}
            tooltip="Người phụ trách chính của dự án chọn ở form Sửa dự án (ô Phụ trách dự án)."
          >
            <Select
              options={PROJECT_ROLE_OPTIONS.filter(
                (o) => o.value !== 'manager' || editingMember?.role === 'manager',
              )}
            />
          </Form.Item>
          <Form.Item name="status" label="Trạng thái">
            <Select
              options={[
                { value: 'active', label: 'Đang tham gia' },
                { value: 'inactive', label: 'Ngừng' },
              ]}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="participation_from" label="Tham gia từ">
                <DateTimeField format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="participation_to" label="Đến">
                <DateTimeField format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Drawer>

      <SchedulePreviewModal
        open={schedulePreviewOpen}
        preview={schedulePreview}
        loading={scheduleApplyLoading}
        onConfirm={confirmScheduleApply}
        onCancel={() => {
          setSchedulePreviewOpen(false)
          setPendingScheduleTrigger(null)
        }}
      />

      <ProjectReportExportModal
        open={reportModalOpen}
        projectId={id}
        projectName={project?.name}
        projectStartDate={project?.start_date}
        projectPlannedEndDate={project?.planned_end_date}
        onClose={() => setReportModalOpen(false)}
      />
    </div>
  )
}

export default ProjectDetail
