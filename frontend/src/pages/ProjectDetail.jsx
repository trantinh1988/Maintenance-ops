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
  DatePicker,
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
} from '@ant-design/icons'
import { ProjectReportExportModal } from './projects/ProjectReportExport'
import dayjs from 'dayjs'
import api, { getResponseData, getResponseObject, getAllPaginatedData } from '../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../utils/documentUrl'
import { useAuthStore } from '../store/authStore'
import {
  PROJECT_STATUS_OPTIONS,
  TASK_STATUS_OPTIONS,
  TASK_PRIORITY_OPTIONS,
  PROJECT_ROLE_OPTIONS,
  ITEM_STATUS_OPTIONS,
  DOC_TYPE_OPTIONS,
  getOptionLabel,
  getOptionColor,
} from './projects/constants'
import { resolveProjectAccess, canEditTask } from './projects/permissions'
import { filterTechDepartmentUsers } from '../utils/rolePermissions'
import { mergeAssigneeSelectOptions } from '../utils/assigneeSelectOptions'
import WarrantyMonthsField from './warranty/components/WarrantyMonthsField'
import { WARRANTY_MONTHS_MAX, WARRANTY_MONTHS_MIN } from './warranty/constants'
import TaskDocumentsPanel from './projects/TaskDocumentsPanel'
import ProjectWorkspace from './projects/workspace/ProjectWorkspace'
import { mapScheduleDependencies, mapWbsTreeResponse } from './projects/workspace/mapWbsTreeResponse'
import { fetchWbsTree, fetchProjectStaffingPlan, recalculateProject, previewScheduleChange, applyScheduleChange, updateProjectScheduleMode, syncTaskPersonnelPool } from './projects/api/projectApi'
import { computeWorkloadByUserFromStaffingPlan } from './projects/staffing/staffingUtils'
import { showProjectVersionConflict } from './projects/utils/projectConflict'
import { assertEndDateNotBeforeStart } from './projects/utils/dateRangeValidation'
import SchedulePreviewModal from './projects/workspace/SchedulePreviewModal'
import { NODE_TYPES } from './projects/workspace/buildWbsTree'
import ProjectOverviewTab from './projects/ProjectOverviewTab'
import ProjectTeamTab from './projects/ProjectTeamTab'
import ProjectStaffingTab from './projects/staffing/ProjectStaffingTab'
import { applyTaskStatusProgressSync } from './projects/workspace/taskStatusProgress'
import './projects/projectWorkspace.css'
import './projects/staffing/projectStaffing.css'

const { TextArea } = Input

const WORKSPACE_REFRESH_DEBOUNCE_MS = 500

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
  const [activeTab, setActiveTab] = useState('workspace')
  const [staffingFocusTaskId, setStaffingFocusTaskId] = useState(null)

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (tab === 'staffing' || tab === 'workspace') setActiveTab(tab)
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
  const [allDocuments, setAllDocuments] = useState([])
  const [wbsTree, setWbsTree] = useState([])
  const [scheduleDependencies, setScheduleDependencies] = useState([])
  const [staffingPlan, setStaffingPlan] = useState(null)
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
      const response = await api.get(`/projects/${id}/dashboard/`)
      const data = getResponseObject(response)
      if (data) {
        setProject(data.project)
        setStats(data.stats)
      }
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
        const [phRes, taskList, dashRes, wbsData, staffingPlanData] = await Promise.all([
          api.get('/project-phases/', { params: { project: id } }),
          getAllPaginatedData('/project-tasks/', { project: id }, { pageSize: 500, maxPages: 20 }),
          api.get(`/projects/${id}/dashboard/`),
          fetchWbsTree(id, { includeCritical: true }),
          fetchProjectStaffingPlan(id).catch(() => null),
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
        setStaffingPlan(staffingPlanData)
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

  const loadPhases = useCallback(async () => {
    try {
      const response = await api.get('/project-phases/', { params: { project: id } })
      setPhases(getResponseData(response) || [])
    } catch (error) {
      console.error(error)
    }
  }, [id])

  const loadTasks = useCallback(async () => {
    try {
      const taskList = await getAllPaginatedData(
        '/project-tasks/',
        { project: id },
        { pageSize: 500, maxPages: 20 }
      )
      setTasks(await enrichTasksWithAssignments(taskList, id))
    } catch (error) {
      console.error(error)
    }
  }, [id])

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
        const response = await api.get('/users', { params: { status: 'active' } })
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

  const workloadByUser = useMemo(() => {
    const staffingCounts = computeWorkloadByUserFromStaffingPlan(staffingPlan, tasks)
    const usePersonDays = Object.keys(staffingCounts).length > 0
    const counts = usePersonDays ? staffingCounts : {}

    if (!usePersonDays) {
      tasks.forEach((task) => {
        if (task.status === 'completed') return
        ;(task.assignments || []).forEach((a) => {
          const uid = a.user
          counts[uid] = (counts[uid] || 0) + 1
        })
      })
    }

    return users
      .map((u) => ({
        user: u,
        count: counts[u.id] || 0,
        unit: usePersonDays ? 'person_days' : 'tasks',
      }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count)
  }, [staffingPlan, tasks, users])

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

  const loadProjectDocuments = useCallback(async () => {
    if (!id) return
    const taskIds = new Set(tasks.map((t) => t.id))
    try {
      const [taskDocs, projectFiles] = await Promise.all([
        taskIds.size
          ? getAllPaginatedData(
              '/project-task-documents/',
              { task__project: id },
              { maxPages: 20 }
            )
          : Promise.resolve([]),
        getAllPaginatedData('/project-files/', { project: id }, { maxPages: 20 }),
      ])
      const filteredTaskDocs = taskDocs.filter((d) => taskIds.has(d.task))
      const mappedProjectFiles = projectFiles.map((file) => ({
        ...file,
        doc_type: 'file',
        task_name: project?.name,
        _downloadEndpoint: 'project-files',
      }))
      setAllDocuments([...mappedProjectFiles, ...filteredTaskDocs])
    } catch (e) {
      console.error(e)
    }
  }, [id, tasks, project?.name])

  useEffect(() => {
    if (project) loadProjectDocuments()
  }, [project, loadProjectDocuments])

  // Reset sang workspace nếu vai trò bị hạn chế đang ở tab không được phép (phải ở trước early return)
  useEffect(() => {
    if (isProjectManager && ['overview', 'team'].includes(activeTab)) {
      setActiveTab('workspace')
    }
  }, [isProjectManager, activeTab])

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
      message.error('Lỗi khi lưu giai đoạn')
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
      message.error('Không thể xóa giai đoạn')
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
      message.error('Lỗi khi lưu hạng mục')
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
      message.error('Không thể xóa hạng mục')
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
    try {
      let taskId
      if (editingTask) {
        await api.patch(`/project-tasks/${editingTask.id}/`, payload)
        taskId = editingTask.id
        message.success('Cập nhật công việc thành công')
      } else {
        const res = await api.post('/project-tasks/', payload)
        taskId = getResponseObject(res)?.id
        message.success('Thêm công việc thành công')
      }
      if (taskId) {
        await syncTaskAssignees(taskId, values.assignee_ids || [])
      }
      setTaskModalOpen(false)
      setTaskModalParent(null)
      await refreshWorkspaceData()
    } catch (error) {
      message.error('Lỗi khi lưu công việc')
    }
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
      message.error('Không thể xóa công việc')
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
      message.error(error.response?.data?.detail || 'Lỗi khi lưu thành viên')
    }
  }

  const deleteMember = async (memberId) => {
    try {
      await api.delete(`/project-assignments/${memberId}/`)
      message.success('Đã xóa thành viên')
      loadAssignments()
      setTeamRefreshToken((t) => t + 1)
    } catch (error) {
      message.error('Không thể xóa thành viên')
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

  const updateMemberParticipationDates = async (assignmentId, fields) => {
    try {
      await api.patch(`/project-assignments/${assignmentId}/`, fields)
      message.success('Đã cập nhật ngày tham gia')
      loadAssignments()
      setTeamRefreshToken((t) => t + 1)
    } catch (error) {
      message.error(error.response?.data?.participation_to?.[0]
        || error.response?.data?.detail
        || 'Không thể cập nhật ngày tham gia')
    }
  }

  const addMemberFromWorkspace = (record) => {
    setEditingMember(null)
    memberForm.resetFields()
    memberForm.setFieldsValue({
      project: Number(id),
      user: record.user_id,
      status: 'active',
      role: record.project_role || 'technician',
    })
    setMemberModalOpen(true)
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

  const phaseItemsOptions = useMemo(() => {
    const opts = []
    phases.forEach((ph) => {
      ;(ph.items || itemsByPhase[ph.id] || []).forEach((it) => {
        opts.push({ value: it.id, label: `${ph.name} → ${it.name}` })
      })
    })
    return opts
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

  const tabItems = [
    {
      key: 'workspace',
      label: 'Bảng tiến độ',
      children: (
        <ProjectWorkspace
          project={{ ...project, overall_progress: stats?.overall_progress }}
          phases={phases}
          treeData={wbsTree}
          scheduleDependencies={scheduleDependencies}
          access={access}
          userId={user?.id}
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
      key: 'overview',
      label: 'Tổng quan',
      children: (
        <ProjectOverviewTab
          project={project}
          stats={stats}
          phases={phases}
          loading={loading}
          access={access}
          workloadByUser={workloadByUser}
          wbsTree={wbsTree}
          onGoWorkspace={() => setActiveTab('workspace')}
          onGoStaffing={() => setActiveTab('staffing')}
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
          assignments={assignments}
          tasks={tasks}
          users={users}
          refreshToken={teamRefreshToken}
          onOpenMemberModal={() => openMemberModal()}
          onEditMember={editMemberFromContribution}
          onDeleteMember={deleteMember}
          onAddMemberFromWorkspace={addMemberFromWorkspace}
          onUpdateParticipationDates={updateMemberParticipationDates}
          staffingPlan={staffingPlan}
          wbsTree={wbsTree}
        />
      ),
    },
    {
      key: 'documents',
      label: 'Tài liệu',
      children: isMobile ? (
        <div className="project-mobile-docs">
          {!allDocuments?.length ? (
            <Empty description="Chưa có tài liệu">
              <div style={{ color: '#64748b', fontSize: 12 }}>
                Thêm tài liệu khi sửa công việc trên Bảng tiến độ
              </div>
              <Button type="primary" style={{ marginTop: 8 }} onClick={() => setActiveTab('workspace')}>
                Mở Bảng tiến độ
              </Button>
            </Empty>
          ) : (
            allDocuments.map((row) => (
              <div key={row.id} className="project-mobile-doc-card">
                <div className="project-mobile-doc-card__title">{row.name || '—'}</div>
                <div className="project-mobile-doc-card__meta">
                  <Tag>{getOptionLabel(DOC_TYPE_OPTIONS, row.doc_type)}</Tag>
                  <span>{row.task_name || 'Không gắn công việc'}</span>
                </div>
                <div className="project-mobile-doc-card__actions">
                  {canOpenProjectDocument(row) ? (
                    <Button
                      type="primary"
                      size="small"
                      onClick={() => openProjectDocument(row, api, message)}
                    >
                      Mở tài liệu
                    </Button>
                  ) : (
                    <span style={{ color: '#94a3b8', fontSize: 12 }}>Không có liên kết</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <Table
          className="project-data-table"
          size="small"
          rowKey="id"
          bordered
          dataSource={allDocuments}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: 'Loại',
              dataIndex: 'doc_type',
              render: (t) => getOptionLabel(DOC_TYPE_OPTIONS, t),
            },
            { title: 'Tên', dataIndex: 'name' },
            { title: 'Công việc', dataIndex: 'task_name' },
            {
              title: 'Liên kết',
              render: (_, row) =>
                canOpenProjectDocument(row) ? (
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, color: '#000000' }}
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
      ),
    },
  ].filter((tab) => {
    if (!isProjectManager) return true
    return !['overview', 'team'].includes(tab.key)
  })

  return (
    <div className={`project-detail-page${isMobile ? ' is-mobile-compact' : ''}`} style={{ padding: isMobile ? 0 : '0 4px' }}>
      {access.isObserver && (
        <div
          style={{
            marginBottom: isMobile ? 6 : 12,
            padding: '6px 10px',
            background: '#fff7e6',
            border: '1px solid #ffd591',
            borderRadius: 8,
            color: '#ad6800',
            fontSize: 12,
          }}
        >
          {['accepted', 'closed'].includes(project.status) && isProjectManager
            ? project.status === 'closed'
              ? 'Dự án đã đóng, bạn không thể chỉnh sửa.'
              : 'Dự án đã nghiệm thu, bạn không thể chỉnh sửa.'
            : 'Chế độ xem — bạn không phải quản lý dự án này nên không thể chỉnh sửa.'}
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
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={tabItems}
        className={isMobile ? 'project-detail-tabs-mobile' : undefined}
        tabBarGutter={isMobile ? 8 : undefined}
        style={{ color: '#000000' }}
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
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" inputReadOnly={isMobile} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" inputReadOnly={isMobile} />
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
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" inputReadOnly={isMobile} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" inputReadOnly={isMobile} />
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
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="item" label="Hạng mục">
                <Select allowClear options={phaseItemsOptions} />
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
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" inputReadOnly={isMobile} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="due_date" label="Hạn hoàn thành">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" inputReadOnly={isMobile} />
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
            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} inputReadOnly={isMobile} />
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
              options={mergeAssigneeSelectOptions(
                users,
                editingMember?.user != null ? [editingMember.user] : [],
                editingMember?.user != null
                  ? { [editingMember.user]: editingMember.user_name }
                  : {},
              )}
            />
          </Form.Item>
          <Form.Item name="role" label="Vai trò" rules={[{ required: true }]}>
            <Select options={PROJECT_ROLE_OPTIONS} />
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
                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" inputReadOnly={isMobile} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="participation_to" label="Đến">
                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" inputReadOnly={isMobile} />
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
