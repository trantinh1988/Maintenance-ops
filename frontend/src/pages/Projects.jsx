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
  Statistic,
  Alert,
  Badge,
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
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
import {
  PROJECT_STATUS_OPTIONS,
  WORKLOAD_THRESHOLDS,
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

const { TextArea } = Input
const { Text } = Typography

const Projects = () => {
  const navigate = useNavigate()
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
  const [viewMode, setViewMode] = useState('card') // 'card' | 'table'
  const [reportProject, setReportProject] = useState(null)

  const [filters, setFilters] = useState({ search: '', status: null })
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

  const resetBuildingPicker = () => {
    setSelectedCategoryId(null)
    setSelectedZoneId(null)
    form.setFieldsValue({ category_id: undefined, zone_id: undefined, building: undefined })
  }

  const handleAdd = () => {
    setEditingProject(null)
    form.resetFields()
    resetBuildingPicker()
    form.setFieldsValue({ status: 'planning' })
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
  const getDaysRemaining = (plannedEndDate) => {
    if (!plannedEndDate) return null
    const days = dayjs(plannedEndDate).diff(dayjs(), 'day')
    return days
  }

  const getDaysRemainingColor = (days) => {
    if (days === null) return undefined
    if (days < 0) return '#ff4d4f'
    if (days <= 7) return '#fa8c16'
    return undefined
  }

  // ---------- Project Card ----------
  const ProjectCard = ({ project }) => {
    const daysLeft = getDaysRemaining(project.planned_end_date)
    const daysColor = getDaysRemainingColor(daysLeft)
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
          <Tooltip title="Sửa" key="edit">
            <Button type="link" icon={<EditOutlined />} onClick={() => handleEdit(project)} />
          </Tooltip>,
          <Popconfirm key="del" title="Xóa dự án này?" onConfirm={() => handleDelete(project.id)}>
            <Button type="link" danger icon={<DeleteOutlined />} />
          </Popconfirm>,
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
            <Text type="secondary" style={{ fontSize: 12 }}>Tiến độ</Text>
            <Text strong style={{ fontSize: 12, color: progressColor }}>{progress}%</Text>
          </Row>
          <Progress percent={progress} size="small" showInfo={false} strokeColor={progressColor} />
        </div>

        {/* Meta info */}
        <Row gutter={[8, 4]}>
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
                Hạn: <Text style={{ fontSize: 11 }}>{dayjs(project.planned_end_date).format('DD/MM/YYYY')}</Text>
                {daysLeft !== null && (
                  <Text style={{ fontSize: 11, color: daysColor, marginLeft: 6 }}>
                    {daysLeft < 0
                      ? `(quá ${Math.abs(daysLeft)} ngày)`
                      : `(còn ${daysLeft} ngày)`}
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
    { title: 'Mã', dataIndex: 'code', key: 'code', width: 120 },
    {
      title: 'Tên dự án', dataIndex: 'name', key: 'name', ellipsis: true,
      render: (text, record) => (
        <Button type="link" style={{ padding: 0 }} onClick={() => navigate(`/projects/${record.id}`)}>
          {text}
        </Button>
      ),
    },
    {
      title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 150,
      render: (status) => (
        <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, status)}>
          {getOptionLabel(PROJECT_STATUS_OPTIONS, status)}
        </Tag>
      ),
    },
    {
      title: 'Tiến độ', dataIndex: 'overall_progress', key: 'overall_progress', width: 140,
      render: (val) => <Progress percent={val || 0} size="small" />,
    },
    {
      title: 'Kết thúc DK', dataIndex: 'planned_end_date', key: 'planned_end_date', width: 110,
      render: (d) => d ? dayjs(d).format('DD/MM/YYYY') : '-',
    },
    {
      title: 'QL dự án', dataIndex: 'project_manager_name', key: 'project_manager_name', width: 140, ellipsis: true,
      render: (text) => text || '-',
    },
    {
      title: 'Thao tác', key: 'actions', width: 160, fixed: 'right',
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
          <Tooltip title="Sửa">
            <Button type="text" icon={<EditOutlined />} onClick={() => handleEdit(record)} />
          </Tooltip>
          <Popconfirm title="Xóa dự án này?" onConfirm={() => handleDelete(record.id)}>
            <Button type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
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
            <span>Công trình dự án</span>
          </Space>
        }
        extra={
          <Space wrap>
            <Button
              icon={viewMode === 'card' ? <UnorderedListOutlined /> : <AppstoreOutlined />}
              onClick={() => setViewMode(viewMode === 'card' ? 'table' : 'card')}
            >
              {viewMode === 'card' ? 'Dạng bảng' : 'Dạng thẻ'}
            </Button>
            <Button icon={<ReloadOutlined />} onClick={() => { fetchProjects(); fetchSummary() }}>
              Tải lại
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
              Thêm dự án
            </Button>
          </Space>
        }
      >
        {/* KPI tóm tắt */}
        <Row gutter={[16, 8]} style={{ marginBottom: 16 }}>
          <Col xs={12} sm={8} md={4}>
            <Statistic loading={summaryLoading} title="Tổng dự án" value={kpi?.total_projects ?? '-'} />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic loading={summaryLoading} title="Đang thực hiện" value={kpi?.in_progress ?? '-'} />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic loading={summaryLoading} title="Tỷ lệ HT task" value={kpi?.completion_rate ?? 0} suffix="%" />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic
              loading={summaryLoading}
              title="Task trễ hạn"
              value={kpi?.overdue_tasks ?? 0}
              valueStyle={{ color: '#cf1322' }}
              prefix={kpi?.overdue_tasks > 0 ? <WarningOutlined /> : null}
            />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic loading={summaryLoading} title="Tiến độ TB" value={kpi?.avg_progress ?? 0} suffix="%" />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic loading={summaryLoading} title="KH TB" value={kpi?.avg_planned_progress ?? 0} suffix="%" />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic
              loading={summaryLoading}
              title="SPI TB"
              value={kpi?.avg_spi ?? '—'}
              valueStyle={{ color: kpi?.avg_spi != null && kpi.avg_spi < 1 ? '#cf1322' : undefined }}
            />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic
              loading={summaryLoading}
              title="Dự án chậm"
              value={kpi?.behind_schedule_count ?? 0}
              valueStyle={{ color: kpi?.behind_schedule_count > 0 ? '#cf1322' : undefined }}
            />
          </Col>
          <Col xs={12} sm={8} md={4}>
            <Statistic loading={summaryLoading} title="Tổng task" value={kpi?.total_tasks ?? '-'} />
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
              value={filters.status}
              onChange={(v) => {
                setFilters((f) => ({ ...f, status: v }))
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
            scroll={{ x: 1000 }}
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
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  options={users.map((u) => ({ value: u.id, label: u.full_name || u.username }))}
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
        onClose={() => setReportProject(null)}
      />
    </div>
  )
}

export default Projects
