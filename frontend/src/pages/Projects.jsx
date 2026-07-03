import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Card,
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
  Tooltip,
  Row,
  Col,
  Progress,
  Spin,
  Typography,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  ReloadOutlined,
  ProjectOutlined,
  FilePdfOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
  SearchOutlined,
  WarningOutlined,
  CheckCircleOutlined,
  FundProjectionScreenOutlined,
  SyncOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
import {
  PROJECT_STATUS_OPTIONS,
  SCHEDULE_STATUS_OPTIONS,
  getOptionLabel,
  getOptionColor,
} from './projects/constants'
import {
  sortTreeByIdAsc,
  collectCategories,
  collectZonesForCategory,
  collectBuildingsForZone,
  findBuildingPath,
} from './projects/buildingHelpers'
import { ProjectReportExportModal } from './projects/ProjectReportExport'
import { useAuthStore } from '../store/authStore'
import { hasPermission } from '../utils/permissions'
import { resolveProjectAccess } from './projects/permissions'

const { TextArea } = Input
const { Text } = Typography

const PROJECT_LEADER_ROLES = ['admin', 'manager', 'project_manager']

const ROLE_LABELS = {
  admin: 'Quản trị viên',
  manager: 'Quản lý',
  project_manager: 'QL dự án',
}

const Projects = () => {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const canCreateProject = user?.role === 'admin' || user?.role === 'manager' || hasPermission(user, 'projects', 'create')
  const projectAccessFor = (record) => resolveProjectAccess(user, [], record)
  const [loading, setLoading] = useState(false)
  const [projects, setProjects] = useState([])
  const [total, setTotal] = useState(0)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [modalVisible, setModalVisible] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [form] = Form.useForm()
  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])
  const [selectedCategoryId, setSelectedCategoryId] = useState(null)
  const [selectedZoneId, setSelectedZoneId] = useState(null)
  const [viewMode, setViewMode] = useState('table') // 'table' | 'card'
  const [reportProject, setReportProject] = useState(null)

  const [filters, setFilters] = useState({ search: '', status: null, behindSchedule: false })
  const [kpi, setKpi] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)

  const fetchSummary = useCallback(async () => {
    try {
      setSummaryLoading(true)
      const res = await api.get('/projects/kpi-summary/')
      setKpi(getResponseObject(res))
    } catch (error) {
      console.error('[Projects] summary error:', error)
    } finally {
      setSummaryLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true)
      const params = { page: pagination.current, page_size: pagination.pageSize }
      if (filters.search?.trim()) params.search = filters.search.trim()
      if (filters.status) params.status = filters.status
      if (filters.behindSchedule) params.behind_schedule = 'true'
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

  const categories = useMemo(() => collectCategories(buildingsTree), [buildingsTree])
  const zones = useMemo(
    () => (selectedCategoryId ? collectZonesForCategory(buildingsTree, selectedCategoryId) : []),
    [buildingsTree, selectedCategoryId]
  )
  const buildings = useMemo(
    () => (selectedZoneId ? collectBuildingsForZone(buildingsTree, selectedZoneId) : []),
    [buildingsTree, selectedZoneId]
  )

  const projectManagerOptions = useMemo(
    () =>
      users
        .filter((u) => PROJECT_LEADER_ROLES.includes(u.role))
        .map((u) => ({
          value: u.id,
          label: `${u.full_name || u.username}${ROLE_LABELS[u.role] ? ` — ${ROLE_LABELS[u.role]}` : ''}`,
        })),
    [users]
  )

  const resetBuildingPicker = () => {
    setSelectedCategoryId(null)
    setSelectedZoneId(null)
    form.setFieldsValue({ category_id: undefined, zone_id: undefined, building: undefined })
  }

  const handleAdd = () => {
    setEditingProject(null)
    form.resetFields()
    resetBuildingPicker()
    const defaults = { status: 'planning' }
    if (user?.role === 'project_manager') {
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
      const path = project.building ? findBuildingPath(buildingsTree, project.building) : {}
      setSelectedCategoryId(path.categoryId || null)
      setSelectedZoneId(path.zoneId || null)
      form.setFieldsValue({
        code: project.code,
        name: project.name,
        description: project.description,
        work_scope: project.work_scope,
        status: project.status,
        project_manager: project.project_manager,
        category_id: path.categoryId,
        zone_id: path.zoneId,
        building: project.building,
        start_date: project.start_date ? dayjs(project.start_date) : null,
        planned_end_date: project.planned_end_date ? dayjs(project.planned_end_date) : null,
      })
      setModalVisible(true)
    } catch (error) {
      message.error('Không tải được thông tin dự án')
    }
  }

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

  const handleSubmit = async (values) => {
    try {
      const payload = {
        code: values.code?.trim(),
        name: values.name?.trim(),
        description: values.description || '',
        work_scope: values.work_scope || '',
        status: values.status || 'planning',
        building: values.building || null,
        project_manager: values.project_manager || null,
        start_date: values.start_date ? values.start_date.format('YYYY-MM-DD') : null,
        planned_end_date: values.planned_end_date ? values.planned_end_date.format('YYYY-MM-DD') : null,
      }
      if (payload.start_date && payload.planned_end_date) {
        if (dayjs(payload.planned_end_date).isBefore(dayjs(payload.start_date), 'day')) {
          message.error('Ngày kết thúc dự kiến không được nhỏ hơn ngày bắt đầu')
          return
        }
      }
      if (editingProject) {
        await api.patch(`/projects/${editingProject.id}/`, payload)
        message.success('Cập nhật dự án thành công')
      } else {
        await api.post('/projects/', payload)
        message.success('Tạo dự án thành công')
      }
      setModalVisible(false)
      setEditingProject(null)
      form.resetFields()
      resetBuildingPicker()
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
      setFilters((f) => ({ ...f, status: null, behindSchedule: false }))
      return
    }
    if (type === 'behind') {
      setFilters((f) => ({
        ...f,
        status: null,
        behindSchedule: !f.behindSchedule,
      }))
      return
    }
    setFilters((f) => ({
      ...f,
      behindSchedule: false,
      status: f.status === type ? null : type,
    }))
  }

  const StatCard = ({ title, value, icon: Icon, color, suffix, loading: cardLoading, onClick, active }) => (
    <Card
      className="card-hover fade-in"
      hoverable={!!onClick}
      onClick={onClick}
      style={{
        background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
        borderTop: `4px solid ${color}`,
        borderRadius: 16,
        boxShadow: active ? `0 0 0 2px ${color}, 0 4px 12px rgba(0,0,0,0.12)` : '0 4px 12px rgba(0,0,0,0.08)',
        height: '100%',
        cursor: onClick ? 'pointer' : undefined,
      }}
      bodyStyle={{ padding: '16px 18px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 12,
              color: '#666',
              marginBottom: 10,
              fontWeight: 500,
              textTransform: 'uppercase',
              letterSpacing: '0.4px',
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: 28, fontWeight: 'bold', color, lineHeight: 1.1 }}>
            {cardLoading ? <Spin size="small" /> : (
              <>
                {value}
                {suffix && (
                  <span style={{ fontSize: 14, fontWeight: 600, marginLeft: 2 }}>{suffix}</span>
                )}
              </>
            )}
          </div>
        </div>
        {Icon && (
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background: `linear-gradient(135deg, ${color} 0%, ${color}dd 100%)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 22,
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
        style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
        bodyStyle={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}
        actions={[
          <Tooltip title="Xem chi tiết" key="view">
            <Button
              type="link"
              icon={<EyeOutlined />}
              onClick={() => navigate(`/projects/${project.id}`)}
            >
              Chi tiết
            </Button>
          </Tooltip>,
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
            <Text type="secondary" style={{ fontSize: 11 }}>{project.code}</Text>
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
          onClick={() => navigate(`/projects/${project.id}`)}
        >
          {project.name}
        </div>

        {/* Progress */}
        <div>
          <Row justify="space-between" style={{ marginBottom: 4 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>Tiến độ TT</Text>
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

  // ---------- Table columns (table view) ----------
  const columns = [
    { title: 'Mã', dataIndex: 'code', key: 'code', width: 110, fixed: 'left' },
    {
      title: 'Tên dự án',
      dataIndex: 'name',
      key: 'name',
      width: 180,
      ellipsis: true,
      render: (text, record) => (
        <Button type="link" style={{ padding: 0 }} onClick={() => navigate(`/projects/${record.id}`)}>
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
      title: 'TT %',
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
      width: 150,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Chi tiết">
            <Button type="text" icon={<EyeOutlined />} onClick={() => navigate(`/projects/${record.id}`)} />
          </Tooltip>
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

  return (
    <div style={{ padding: '0 4px' }}>
      <Card
        title={
          <Space>
            <ProjectOutlined />
            <span>Quản lý dự án</span>
          </Space>
        }
        extra={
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
        }
      >
        {/* KPI — 6 card trên một hàng */}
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
              active={!filters.status && !filters.behindSchedule}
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
              title="Dự Án Chậm"
              value={kpi?.behind_schedule_count ?? 0}
              icon={WarningOutlined}
              color="#fa541c"
              loading={summaryLoading}
              active={filters.behindSchedule}
              onClick={() => handleStatCardClick('behind')}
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

        {/* Filter inline */}
        <Row gutter={[12, 8]} style={{ marginBottom: 16 }} align="middle">
          <Col xs={24} sm={12} md={8}>
            <Input
              prefix={<SearchOutlined />}
              placeholder="Tìm mã, tên dự án..."
              allowClear
              value={filters.search}
              onChange={(e) => {
                setFilters((f) => ({ ...f, search: e.target.value }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Select
              placeholder="Lọc trạng thái"
              allowClear
              style={{ width: '100%' }}
              value={filters.behindSchedule ? undefined : filters.status}
              onChange={(v) => {
                setFilters((f) => ({ ...f, status: v, behindSchedule: false }))
                setPagination((p) => ({ ...p, current: 1 }))
              }}
              options={PROJECT_STATUS_OPTIONS}
            />
          </Col>
          <Col>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {total} dự án
            </Text>
          </Col>
        </Row>

        {/* Card Grid View */}
        {viewMode === 'card' ? (
          loading ? (
            <Row gutter={[16, 16]}>
              {[1, 2, 3].map((i) => (
                <Col key={i} xs={24} sm={12} lg={8}>
                  <Card loading style={{ height: 200 }} />
                </Col>
              ))}
            </Row>
          ) : projects.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: '#999' }}>
              Không có dự án nào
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
          )
        ) : (
          /* Table View */
          <Table
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={projects}
            scroll={{ x: 1320 }}
            pagination={{
              current: pagination.current,
              pageSize: pagination.pageSize,
              total,
              showSizeChanger: true,
              showTotal: (t) => `Tổng ${t} dự án`,
              onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
            }}
          />
        )}
      </Card>

      {/* Form Modal */}
      <Modal
        title={editingProject ? 'Cập nhật dự án' : 'Thêm dự án mới'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setEditingProject(null)
          form.resetFields()
          resetBuildingPicker()
        }}
        onOk={() => form.submit()}
        width={720}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="code" label="Mã dự án" rules={[{ required: true, message: 'Nhập mã dự án' }]}>
                <Input placeholder="VD: DA-2026-001" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="name" label="Tên dự án" rules={[{ required: true, message: 'Nhập tên dự án' }]}>
                <Input placeholder="Tên công trình dự án" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="category_id" label="Danh mục">
                <Select
                  placeholder="Chọn danh mục"
                  allowClear
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(v) => {
                    setSelectedCategoryId(v || null)
                    setSelectedZoneId(null)
                    form.setFieldsValue({ zone_id: undefined, building: undefined })
                  }}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="zone_id" label="Khu vực">
                <Select
                  placeholder="Chọn khu vực"
                  allowClear
                  disabled={!selectedCategoryId}
                  options={zones.map((z) => ({ value: z.id, label: z.name }))}
                  onChange={(v) => {
                    setSelectedZoneId(v || null)
                    form.setFieldsValue({ building: undefined })
                  }}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="building" label="Công trình">
                <Select
                  placeholder="Chọn công trình"
                  allowClear
                  disabled={!selectedZoneId}
                  showSearch
                  optionFilterProp="label"
                  filterOption={(input, option) =>
                    (option?.label ?? '').toString().toLowerCase().includes((input || '').toLowerCase())
                  }
                  options={buildings.map((b) => ({ value: b.id, label: b.name }))}
                />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="start_date" label="Ngày bắt đầu">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="planned_end_date" label="Ngày kết thúc dự kiến">
                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="status" label="Trạng thái">
                <Select options={PROJECT_STATUS_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="project_manager" label="Quản lý dự án">
                <Select
                  placeholder="Chọn người quản lý"
                  allowClear={user?.role !== 'project_manager'}
                  disabled={user?.role === 'project_manager'}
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
        </Form>
      </Modal>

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
