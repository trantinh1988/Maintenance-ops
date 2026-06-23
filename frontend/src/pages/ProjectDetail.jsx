import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Card,
  Tabs,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  message,
  Popconfirm,
  Row,
  Col,
  Progress,
  Statistic,
  Descriptions,
  InputNumber,
  Empty,
  Spin,
  Alert,
} from 'antd'
import {
  ArrowLeftOutlined,
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  SwapOutlined,
  FilePdfOutlined,
} from '@ant-design/icons'
import { exportProjectReport } from './projects/ProjectReportExport'
import dayjs from 'dayjs'
import api, { getResponseData, getResponseObject, getAllPaginatedData } from '../utils/api'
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
import { resolveProjectAccess, canEditTask, canCreateTask } from './projects/permissions'
import ProjectCalendar from './projects/ProjectCalendar'
import ProjectGantt from './projects/ProjectGantt'
import TaskDocumentsPanel from './projects/TaskDocumentsPanel'

const { TextArea } = Input

const KANBAN_COLUMNS = TASK_STATUS_OPTIONS.filter((s) =>
  ['pending', 'in_progress', 'on_hold', 'completed', 'overdue'].includes(s.value)
)

const ProjectDetail = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const [loading, setLoading] = useState(true)
  const [project, setProject] = useState(null)
  const [stats, setStats] = useState(null)
  const [phases, setPhases] = useState([])
  const [tasks, setTasks] = useState([])
  const [assignments, setAssignments] = useState([])
  const [users, setUsers] = useState([])
  const [activeTab, setActiveTab] = useState('overview')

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
  const [convertForm] = Form.useForm()

  const [convertModalOpen, setConvertModalOpen] = useState(false)
  const [systemTypes, setSystemTypes] = useState([])
  const [buildingsList, setBuildingsList] = useState([])
  const [taskModalParent, setTaskModalParent] = useState(null)
  const [allDocuments, setAllDocuments] = useState([])

  const access = useMemo(
    () => resolveProjectAccess(user, assignments),
    [user, assignments]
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
      const response = await api.get('/project-tasks/', {
        params: { project: id, page: 1, page_size: 200 },
      })
      const taskList = getResponseData(response) || []
      if (taskList.length === 0) {
        setTasks([])
        return
      }
      const taskIds = new Set(taskList.map((t) => t.id))
      let allAssignments = []
      try {
        allAssignments = await getAllPaginatedData('/project-task-assignments/', {}, { maxPages: 20 })
      } catch {
        allAssignments = []
      }
      const byTask = {}
      allAssignments.forEach((a) => {
        if (!taskIds.has(a.task)) return
        if (!byTask[a.task]) byTask[a.task] = []
        byTask[a.task].push(a)
      })
      setTasks(taskList.map((t) => ({ ...t, assignments: byTask[t.id] || [] })))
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
    await Promise.all([loadDashboard(), loadPhases(), loadTasks(), loadAssignments()])
  }, [loadDashboard, loadPhases, loadTasks, loadAssignments])

  useEffect(() => {
    const loadUsers = async () => {
      try {
        const response = await api.get('/users')
        const data = response.data
        setUsers(Array.isArray(data) ? data : data?.results || [])
      } catch (error) {
        console.error(error)
      }
    }
    const loadMeta = async () => {
      try {
        const [stRes, bRes] = await Promise.all([
          api.get('/system-types/'),
          api.get('/buildings?building_type=building'),
        ])
        setSystemTypes(getResponseData(stRes) || [])
        setBuildingsList(getResponseData(bRes) || [])
      } catch (e) {
        console.error(e)
      }
    }
    loadUsers()
    loadMeta()
    loadAll()
  }, [loadAll])

  const itemsByPhase = useMemo(() => {
    const map = {}
    phases.forEach((phase) => {
      map[phase.id] = phase.items || []
    })
    return map
  }, [phases])

  const workloadByUser = useMemo(() => {
    const counts = {}
    tasks.forEach((task) => {
      if (task.status === 'completed') return
      ;(task.assignments || []).forEach((a) => {
        const uid = a.user
        counts[uid] = (counts[uid] || 0) + 1
      })
    })
    return users
      .map((u) => ({ user: u, count: counts[u.id] || 0 }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count)
  }, [tasks, users])

  const rootTasks = useMemo(() => tasks.filter((t) => !t.parent_task), [tasks])

  const loadProjectDocuments = useCallback(async () => {
    const taskIds = new Set(tasks.map((t) => t.id))
    if (taskIds.size === 0) {
      setAllDocuments([])
      return
    }
    try {
      const all = await getAllPaginatedData('/project-task-documents/', {}, { maxPages: 20 })
      setAllDocuments(all.filter((d) => taskIds.has(d.task)))
    } catch (e) {
      console.error(e)
    }
  }, [tasks])

  useEffect(() => {
    if (tasks.length) loadProjectDocuments()
  }, [tasks, loadProjectDocuments])

  const tasksByStatus = useMemo(() => {
    const grouped = {}
    KANBAN_COLUMNS.forEach((col) => {
      grouped[col.value] = []
    })
    tasks.forEach((task) => {
      const key = grouped[task.status] ? task.status : 'pending'
      if (!grouped[key]) grouped[key] = []
      grouped[key].push(task)
    })
    return grouped
  }, [tasks])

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
    try {
      if (editingPhase) {
        await api.patch(`/project-phases/${editingPhase.id}/`, payload)
        message.success('Cập nhật giai đoạn thành công')
      } else {
        await api.post('/project-phases/', payload)
        message.success('Thêm giai đoạn thành công')
      }
      setPhaseModalOpen(false)
      await loadPhases()
      await loadDashboard()
    } catch (error) {
      message.error('Lỗi khi lưu giai đoạn')
    }
  }

  const deletePhase = async (phaseId) => {
    try {
      await api.delete(`/project-phases/${phaseId}/`)
      message.success('Đã xóa giai đoạn')
      loadPhases()
      loadDashboard()
    } catch (error) {
      message.error('Không thể xóa giai đoạn')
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
      progress_percent: values.progress_percent ?? 0,
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      planned_end_date: values.planned_end_date
        ? values.planned_end_date.format('YYYY-MM-DD')
        : null,
      notes: values.notes || '',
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
      loadPhases()
      loadDashboard()
    } catch (error) {
      message.error('Lỗi khi lưu hạng mục')
    }
  }

  const deleteItem = async (itemId) => {
    try {
      await api.delete(`/project-items/${itemId}/`)
      message.success('Đã xóa hạng mục')
      loadPhases()
      loadDashboard()
    } catch (error) {
      message.error('Không thể xóa hạng mục')
    }
  }

  // --- Task CRUD ---
  const openTaskModal = (task = null, parentTask = null) => {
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
      })
    }
    setTaskModalOpen(true)
  }

  const syncTaskAssignees = async (taskId, assigneeIds = []) => {
    const response = await api.get('/project-task-assignments/', { params: { task: taskId } })
    const existing = getResponseData(response) || []
    const existingUserIds = existing.map((a) => a.user)
    const toAdd = assigneeIds.filter((uid) => !existingUserIds.includes(uid))
    const toRemove = existing.filter((a) => !assigneeIds.includes(a.user))

    await Promise.all([
      ...toAdd.map((userId) =>
        api.post('/project-task-assignments/', { task: taskId, user: userId, status: 'assigned' })
      ),
      ...toRemove.map((a) => api.delete(`/project-task-assignments/${a.id}/`)),
    ])
  }

  const saveTask = async (values) => {
    const payload = {
      project: Number(id),
      phase: values.phase || null,
      item: values.item || null,
      parent_task: values.parent_task || null,
      name: values.name?.trim(),
      description: values.description || '',
      priority: values.priority || 'medium',
      status: values.status || 'pending',
      progress_percent: values.progress_percent ?? 0,
      start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
      due_date: values.due_date ? values.due_date.format('YYYY-MM-DD') : null,
      notes: values.notes || '',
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
      if (taskId && values.assignee_ids) {
        await syncTaskAssignees(taskId, values.assignee_ids)
      }
      setTaskModalOpen(false)
      setTaskModalParent(null)
      loadTasks()
      loadDashboard()
    } catch (error) {
      message.error('Lỗi khi lưu công việc')
    }
  }

  const deleteTask = async (taskId) => {
    try {
      await api.delete(`/project-tasks/${taskId}/`)
      message.success('Đã xóa công việc')
      loadTasks()
      loadDashboard()
    } catch (error) {
      message.error('Không thể xóa công việc')
    }
  }

  const updateTaskStatus = async (taskId, status) => {
    try {
      await api.patch(`/project-tasks/${taskId}/`, { status })
      loadTasks()
      loadDashboard()
    } catch (error) {
      message.error('Không cập nhật được trạng thái')
    }
  }

  // --- Member CRUD ---
  const openMemberModal = (member = null) => {
    setEditingMember(member)
    memberForm.resetFields()
    if (member) {
      memberForm.setFieldsValue(member)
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
    } catch (error) {
      message.error(error.response?.data?.detail || 'Lỗi khi lưu thành viên')
    }
  }

  const deleteMember = async (memberId) => {
    try {
      await api.delete(`/project-assignments/${memberId}/`)
      message.success('Đã xóa thành viên')
      loadAssignments()
    } catch (error) {
      message.error('Không thể xóa thành viên')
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

  const handleConvertToMaintenance = async (values) => {
    try {
      const res = await api.post(`/projects/${id}/convert_to_maintenance/`, {
        building_id: values.building_id,
        system_type_id: values.system_type_id,
        cycle_months: values.cycle_months || 3,
      })
      message.success('Đã chuyển sang hợp đồng bảo trì')
      setConvertModalOpen(false)
      convertForm.resetFields()
      loadDashboard()
      const scheduleId = getResponseObject(res)?.maintenance_schedule_id
      if (scheduleId) {
        message.info(`Mã lịch bảo trì: ${scheduleId}`)
      }
    } catch (error) {
      message.error(error.response?.data?.detail || 'Không thể chuyển đổi')
    }
  }

  const openConvertModal = () => {
    convertForm.resetFields()
    convertForm.setFieldsValue({
      building_id: project?.building || undefined,
      cycle_months: 3,
    })
    setConvertModalOpen(true)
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

  const taskColumns = [
    { title: 'Tên công việc', dataIndex: 'name', key: 'name', ellipsis: true },
    {
      title: 'Sub',
      key: 'sub',
      width: 56,
      render: (_, record) => {
        const n = tasks.filter((t) => t.parent_task === record.id).length
        return n ? <Tag color="purple">{n}</Tag> : '-'
      },
    },
    {
      title: 'Ưu tiên',
      dataIndex: 'priority',
      width: 100,
      render: (p) => (
        <Tag color={getOptionColor(TASK_PRIORITY_OPTIONS, p)}>
          {getOptionLabel(TASK_PRIORITY_OPTIONS, p)}
        </Tag>
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 120,
      render: (s) => (
        <Tag color={getOptionColor(TASK_STATUS_OPTIONS, s)}>
          {getOptionLabel(TASK_STATUS_OPTIONS, s)}
        </Tag>
      ),
    },
    {
      title: 'Hạn',
      dataIndex: 'due_date',
      width: 110,
      render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '-'),
    },
    {
      title: 'Tiến độ',
      dataIndex: 'progress_percent',
      width: 100,
      render: (v) => `${v || 0}%`,
    },
    {
      title: '',
      key: 'actions',
      width: 90,
      render: (_, record) => (
        <Space>
          {canEditTask(access, record, user?.id) && (
            <>
              <Button type="text" icon={<EditOutlined />} onClick={() => openTaskModal(record)} />
              <Popconfirm title="Xóa?" onConfirm={() => deleteTask(record.id)}>
                <Button type="text" danger icon={<DeleteOutlined />} />
              </Popconfirm>
            </>
          )}
          {access.canEditProject && (
            <Button type="link" size="small" onClick={() => openTaskModal(null, record)}>
              + Sub
            </Button>
          )}
        </Space>
      ),
    },
  ]

  const memberColumns = [
    { title: 'Họ tên', dataIndex: 'user_name', key: 'user_name' },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      render: (r) => getOptionLabel(PROJECT_ROLE_OPTIONS, r),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      render: (s) => <Tag>{s === 'active' ? 'Đang tham gia' : 'Ngừng'}</Tag>,
    },
    {
      title: '',
      key: 'actions',
      width: 90,
      render: (_, record) =>
        access.canManageTeam ? (
          <Space>
            <Button type="text" icon={<EditOutlined />} onClick={() => openMemberModal(record)} />
            <Popconfirm title="Xóa?" onConfirm={() => deleteMember(record.id)}>
              <Button type="text" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          </Space>
        ) : null,
    },
  ]

  const tabItems = [
    {
      key: 'overview',
      label: 'Tổng quan',
      children: (
        <div>
          {access.isObserver && (
            <Alert type="info" showIcon message="Chế độ xem (Người quan sát)" style={{ marginBottom: 16 }} />
          )}
          <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
            <Col xs={12} sm={8} md={4}>
              <Statistic title="Tiến độ" value={stats?.overall_progress || 0} suffix="%" />
            </Col>
            <Col xs={12} sm={8} md={4}>
              <Statistic title="Tổng CV" value={stats?.tasks_total || 0} />
            </Col>
            <Col xs={12} sm={8} md={4}>
              <Statistic title="Hoàn thành" value={stats?.tasks_completed || 0} />
            </Col>
            <Col xs={12} sm={8} md={4}>
              <Statistic title="Đang làm" value={stats?.tasks_in_progress || 0} />
            </Col>
            <Col xs={12} sm={8} md={4}>
              <Statistic title="Quá hạn" value={stats?.tasks_overdue || 0} valueStyle={{ color: '#cf1322' }} />
            </Col>
            <Col xs={12} sm={8} md={4}>
              <Statistic title="Còn lại (ngày)" value={stats?.days_remaining ?? '-'} />
            </Col>
          </Row>
          <Progress percent={stats?.overall_progress || 0} strokeWidth={12} />
          <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 24 }}>
            <Descriptions.Item label="Mã">{project.code}</Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)}>
                {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Bắt đầu">
              {project.start_date ? dayjs(project.start_date).format('DD/MM/YYYY') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Kết thúc DK">
              {project.planned_end_date ? dayjs(project.planned_end_date).format('DD/MM/YYYY') : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="QL dự án">{project.project_manager_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Thành viên">{stats?.assignments_count || 0}</Descriptions.Item>
            <Descriptions.Item label="Phạm vi" span={2}>
              {project.work_scope || '-'}
            </Descriptions.Item>
            <Descriptions.Item label="Mô tả" span={2}>
              {project.description || '-'}
            </Descriptions.Item>
          </Descriptions>
          {workloadByUser.length > 0 && (
            <Card size="small" title="Khối lượng công việc (task chưa hoàn thành)" style={{ marginTop: 16 }}>
              <Space wrap>
                {workloadByUser.map(({ user, count }) => (
                  <Tag key={user.id} color={count > 8 ? 'red' : count > 5 ? 'orange' : 'blue'}>
                    {user.full_name || user.username}: {count} task
                  </Tag>
                ))}
              </Space>
            </Card>
          )}
        </div>
      ),
    },
    {
      key: 'phases',
      label: 'Giai đoạn & Hạng mục',
      children: (
        <div>
          {access.canEditProject && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openPhaseModal()} style={{ marginBottom: 16 }}>
              Thêm giai đoạn
            </Button>
          )}
          {phases.length === 0 ? (
            <Empty description="Chưa có giai đoạn" />
          ) : (
            phases.map((phase) => (
              <Card
                key={phase.id}
                size="small"
                style={{ marginBottom: 12 }}
                title={
                  <Space>
                    <span>{phase.name}</span>
                    <Tag>{phase.progress_percent || 0}%</Tag>
                  </Space>
                }
                extra={
                  access.canEditProject ? (
                    <Space>
                      <Button size="small" onClick={() => openItemModal(phase.id)}>
                        + Hạng mục
                      </Button>
                      <Button size="small" icon={<EditOutlined />} onClick={() => openPhaseModal(phase)} />
                      <Popconfirm title="Xóa giai đoạn?" onConfirm={() => deletePhase(phase.id)}>
                        <Button size="small" danger icon={<DeleteOutlined />} />
                      </Popconfirm>
                    </Space>
                  ) : null
                }
              >
                {(phase.items || itemsByPhase[phase.id] || []).length === 0 ? (
                  <span style={{ color: '#999' }}>Chưa có hạng mục</span>
                ) : (
                  <Table
                    size="small"
                    rowKey="id"
                    pagination={false}
                    dataSource={phase.items || itemsByPhase[phase.id] || []}
                    columns={[
                      { title: 'Hạng mục', dataIndex: 'name' },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'status',
                        render: (s) => (
                          <Tag color={getOptionColor(ITEM_STATUS_OPTIONS, s)}>
                            {getOptionLabel(ITEM_STATUS_OPTIONS, s)}
                          </Tag>
                        ),
                      },
                      { title: 'Tiến độ', dataIndex: 'progress_percent', render: (v) => `${v || 0}%` },
                      {
                        title: '',
                        width: 80,
                        render: (_, item) => (
                          <Space>
                            <Button
                              type="text"
                              size="small"
                              icon={<EditOutlined />}
                              onClick={() => openItemModal(phase.id, item)}
                            />
                            <Popconfirm title="Xóa?" onConfirm={() => deleteItem(item.id)}>
                              <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                          </Space>
                        ),
                      },
                    ]}
                  />
                )}
              </Card>
            ))
          )}
        </div>
      ),
    },
    {
      key: 'tasks',
      label: 'Công việc',
      children: (
        <div>
          {canCreateTask(access) && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openTaskModal()} style={{ marginBottom: 16 }}>
              Thêm công việc
            </Button>
          )}
          <Table
            rowKey="id"
            columns={taskColumns}
            dataSource={rootTasks}
            pagination={{ pageSize: 20 }}
            expandable={{
              rowExpandable: (record) => tasks.some((t) => t.parent_task === record.id),
              expandedRowRender: (record) => (
                <Table
                  size="small"
                  rowKey="id"
                  pagination={false}
                  dataSource={tasks.filter((t) => t.parent_task === record.id)}
                  columns={[
                    { title: 'Subtask', dataIndex: 'name' },
                    {
                      title: 'Trạng thái',
                      dataIndex: 'status',
                      render: (s) => (
                        <Tag color={getOptionColor(TASK_STATUS_OPTIONS, s)}>
                          {getOptionLabel(TASK_STATUS_OPTIONS, s)}
                        </Tag>
                      ),
                    },
                    { title: 'Hạn', dataIndex: 'due_date', render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '-') },
                    {
                      title: '',
                      render: (_, row) =>
                        canEditTask(access, row, user?.id) ? (
                          <Button type="link" size="small" onClick={() => openTaskModal(row)}>
                            Sửa
                          </Button>
                        ) : null,
                    },
                  ]}
                />
              ),
            }}
          />
        </div>
      ),
    },
    {
      key: 'team',
      label: 'Nhân sự',
      children: (
        <div>
          {access.canManageTeam && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openMemberModal()} style={{ marginBottom: 16 }}>
              Thêm thành viên
            </Button>
          )}
          <Table rowKey="id" columns={memberColumns} dataSource={assignments} pagination={false} />
        </div>
      ),
    },
    {
      key: 'kanban',
      label: 'Kanban',
      children: (
        <Row gutter={12} style={{ overflowX: 'auto', flexWrap: 'nowrap' }}>
          {KANBAN_COLUMNS.map((col) => (
            <Col key={col.value} flex="0 0 220px">
              <Card
                size="small"
                title={
                  <Space>
                    <Tag color={col.color}>{col.label}</Tag>
                    <span>({(tasksByStatus[col.value] || []).length})</span>
                  </Space>
                }
                bodyStyle={{ maxHeight: 480, overflowY: 'auto', padding: 8 }}
              >
                {(tasksByStatus[col.value] || []).map((task) => (
                  <Card
                    key={task.id}
                    size="small"
                    style={{ marginBottom: 8, cursor: 'pointer' }}
                    onClick={() => openTaskModal(task)}
                  >
                    <div style={{ fontWeight: 500, marginBottom: 4 }}>{task.name}</div>
                    <Space size={4} wrap>
                      <Tag color={getOptionColor(TASK_PRIORITY_OPTIONS, task.priority)}>
                        {getOptionLabel(TASK_PRIORITY_OPTIONS, task.priority)}
                      </Tag>
                      {task.due_date && (
                        <Tag>{dayjs(task.due_date).format('DD/MM')}</Tag>
                      )}
                    </Space>
                    <Select
                      size="small"
                      style={{ width: '100%', marginTop: 8 }}
                      value={task.status}
                      options={TASK_STATUS_OPTIONS}
                      disabled={!canEditTask(access, task, user?.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(v) => updateTaskStatus(task.id, v)}
                    />
                  </Card>
                ))}
              </Card>
            </Col>
          ))}
        </Row>
      ),
    },
    {
      key: 'calendar',
      label: 'Lịch',
      children: <ProjectCalendar tasks={tasks} onSelectTask={(t) => openTaskModal(t)} />,
    },
    {
      key: 'gantt',
      label: 'Gantt',
      children: (
        <ProjectGantt
          tasks={tasks}
          projectStart={project.start_date}
          projectEnd={project.planned_end_date}
          onSelectTask={(t) => openTaskModal(t)}
        />
      ),
    },
    {
      key: 'documents',
      label: 'Tài liệu',
      children: (
        <Table
          size="small"
          rowKey="id"
          dataSource={allDocuments}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: 'Loại',
              dataIndex: 'doc_type',
              render: (t) => getOptionLabel(DOC_TYPE_OPTIONS, t),
            },
            { title: 'Tên', dataIndex: 'name' },
            { title: 'Task', dataIndex: 'task_name' },
            {
              title: 'Link',
              render: (_, row) => {
                const href = row.file_url || row.url
                return href ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    Mở
                  </a>
                ) : (
                  '-'
                )
              },
            },
          ]}
        />
      ),
    },
  ]

  return (
    <div style={{ padding: '0 4px' }}>
      <Card
        title={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/projects')}>
              Danh sách
            </Button>
            <span>
              {project.code} — {project.name}
            </span>
            <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)}>
              {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
            </Tag>
          </Space>
        }
        extra={
          <Space wrap>
            <Button icon={<ReloadOutlined />} onClick={loadAll}>
              Tải lại
            </Button>
            <Button
              type="primary"
              icon={<FilePdfOutlined />}
              onClick={() => exportProjectReport(project.id, project.name)}
            >
              Xuất báo cáo
            </Button>
            {project.status === 'accepted' && !project.converted_to_maintenance && access.canEditProject && (
              <Button icon={<SwapOutlined />} onClick={openConvertModal}>
                Chuyển bảo trì
              </Button>
            )}
            {['in_progress', 'pending_acceptance'].includes(project.status) && access.canEditProject && (
              <Button icon={<CheckCircleOutlined />} onClick={handleAcceptProject}>
                Nghiệm thu
              </Button>
            )}
            {project.status === 'accepted' && access.canEditProject && (
              <Button icon={<CloseCircleOutlined />} onClick={handleCloseProject}>
                Đóng dự án
              </Button>
            )}
          </Space>
        }
      >
        <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />
      </Card>

      {/* Phase modal */}
      <Modal
        title={editingPhase ? 'Sửa giai đoạn' : 'Thêm giai đoạn'}
        open={phaseModalOpen}
        onCancel={() => setPhaseModalOpen(false)}
        onOk={() => phaseForm.submit()}
        destroyOnClose
      >
        <Form form={phaseForm} layout="vertical" onFinish={savePhase}>
          <Form.Item name="name" label="Tên giai đoạn" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="order" label="Thứ tự">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="weight" label="Trọng số (%)">
                <InputNumber min={0} max={100} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="description" label="Mô tả">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Item modal */}
      <Modal
        title={editingItem ? 'Sửa hạng mục' : 'Thêm hạng mục'}
        open={itemModalOpen}
        onCancel={() => setItemModalOpen(false)}
        onOk={() => itemForm.submit()}
        destroyOnClose
      >
        <Form form={itemForm} layout="vertical" onFinish={saveItem}>
          <Form.Item name="name" label="Tên hạng mục" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Row gutter={12}>
            <Col span={8}>
              <Form.Item name="order" label="Thứ tự">
                <InputNumber min={0} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="weight" label="Trọng số (%)">
                <InputNumber min={0} max={100} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="progress_percent" label="Tiến độ (%)">
                <InputNumber min={0} max={100} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="status" label="Trạng thái">
            <Select options={ITEM_STATUS_OPTIONS} />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="notes" label="Ghi chú">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Task modal */}
      <Modal
        title={
          editingTask
            ? 'Sửa công việc'
            : taskModalParent
              ? `Thêm subtask — ${taskModalParent.name}`
              : 'Thêm công việc'
        }
        open={taskModalOpen}
        onCancel={() => {
          setTaskModalOpen(false)
          setTaskModalParent(null)
        }}
        onOk={() => taskForm.submit()}
        width={640}
        destroyOnClose
      >
        <Form form={taskForm} layout="vertical" onFinish={saveTask}>
          <Form.Item name="name" label="Tên công việc" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="parent_task" label="Task cha (subtask)">
            <Select
              allowClear
              disabled={!!taskModalParent}
              placeholder="Để trống = task chính"
              options={rootTasks
                .filter((t) => !editingTask || t.id !== editingTask.id)
                .map((t) => ({ value: t.id, label: t.name }))}
            />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="phase" label="Giai đoạn">
                <Select
                  allowClear
                  options={phases.map((p) => ({ value: p.id, label: p.name }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="item" label="Hạng mục">
                <Select allowClear options={phaseItemsOptions} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="priority" label="Mức ưu tiên">
                <Select options={TASK_PRIORITY_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="status" label="Trạng thái">
                <Select options={TASK_STATUS_OPTIONS} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="due_date" label="Hạn hoàn thành">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="assignee_ids" label="Người thực hiện">
            <Select
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="label"
              options={users.map((u) => ({ value: u.id, label: u.full_name || u.username }))}
            />
          </Form.Item>
          <Form.Item name="progress_percent" label="Tiến độ (%)">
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
      </Modal>

      {/* Convert to maintenance */}
      <Modal
        title="Chuyển sang hợp đồng bảo trì"
        open={convertModalOpen}
        onCancel={() => setConvertModalOpen(false)}
        onOk={() => convertForm.submit()}
        destroyOnClose
      >
        <Form form={convertForm} layout="vertical" onFinish={handleConvertToMaintenance}>
          <Form.Item name="building_id" label="Công trình" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={buildingsList.map((b) => ({ value: b.id, label: b.name }))}
            />
          </Form.Item>
          <Form.Item name="system_type_id" label="Hệ thống" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={systemTypes.map((s) => ({ value: s.id, label: s.name }))}
            />
          </Form.Item>
          <Form.Item name="cycle_months" label="Chu kỳ bảo trì (tháng)" rules={[{ required: true }]}>
            <InputNumber min={1} max={24} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Member modal */}
      <Modal
        title={editingMember ? 'Sửa thành viên' : 'Thêm thành viên'}
        open={memberModalOpen}
        onCancel={() => setMemberModalOpen(false)}
        onOk={() => memberForm.submit()}
        destroyOnClose
      >
        <Form form={memberForm} layout="vertical" onFinish={saveMember}>
          <Form.Item name="user" label="Nhân sự" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              disabled={!!editingMember}
              options={users.map((u) => ({ value: u.id, label: u.full_name || u.username }))}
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
        </Form>
      </Modal>
    </div>
  )
}

export default ProjectDetail
