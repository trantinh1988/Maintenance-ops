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
  Tabs,
  Alert,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  ReloadOutlined,
  FilterOutlined,
  ProjectOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
import {
  PROJECT_STATUS_OPTIONS,
  WORKLOAD_THRESHOLDS,
  getOptionLabel,
  getOptionColor,
} from './projects/constants'
import ProjectReportsPanel from './projects/ProjectReportsPanel'
import {
  sortTreeByIdAsc,
  collectCategories,
  collectZonesForCategory,
  collectBuildingsForZone,
  findBuildingPath,
} from './projects/buildingHelpers'

const { TextArea } = Input

const Projects = () => {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [projects, setProjects] = useState([])
  const [total, setTotal] = useState(0)
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [modalVisible, setModalVisible] = useState(false)
  const [editingProject, setEditingProject] = useState(null)
  const [filterVisible, setFilterVisible] = useState(false)
  const [form] = Form.useForm()
  const [buildingsTree, setBuildingsTree] = useState([])
  const [users, setUsers] = useState([])
  const [selectedCategoryId, setSelectedCategoryId] = useState(null)
  const [selectedZoneId, setSelectedZoneId] = useState(null)

  const [filters, setFilters] = useState({
    search: '',
    status: null,
  })
  const [kpi, setKpi] = useState(null)
  const [workload, setWorkload] = useState([])
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [pageTab, setPageTab] = useState('list')

  const fetchSummary = useCallback(async () => {
    try {
      setSummaryLoading(true)
      const [kpiRes, wlRes] = await Promise.all([
        api.get('/projects/kpi-summary/'),
        api.get('/projects/workload/'),
      ])
      setKpi(getResponseObject(kpiRes))
      const wlData = wlRes.data
      setWorkload(Array.isArray(wlData) ? wlData : wlData?.results || [])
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
      const params = {
        page: pagination.current,
        page_size: pagination.pageSize,
      }
      if (filters.search?.trim()) params.search = filters.search.trim()
      if (filters.status) params.status = filters.status

      const response = await api.get('/projects/', { params })
      const data = response.data
      const list = Array.isArray(data) ? data : data?.results || []
      setProjects(list)
      setTotal(typeof data?.count === 'number' ? data.count : list.length)
    } catch (error) {
      console.error('[Projects] fetch error:', error)
      const detail = error.response?.data?.detail || error.response?.data?.error
      message.error(detail || 'Lỗi khi tải danh sách dự án')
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
        const userList = Array.isArray(userData) ? userData : userData?.results || []
        setUsers(userList)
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
        planned_end_date: values.planned_end_date
          ? values.planned_end_date.format('YYYY-MM-DD')
          : null,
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

  const columns = [
    {
      title: 'Mã dự án',
      dataIndex: 'code',
      key: 'code',
      width: 120,
      fixed: 'left',
    },
    {
      title: 'Tên dự án',
      dataIndex: 'name',
      key: 'name',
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
      width: 140,
      render: (status) => (
        <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, status)}>
          {getOptionLabel(PROJECT_STATUS_OPTIONS, status)}
        </Tag>
      ),
    },
    {
      title: 'Tiến độ',
      dataIndex: 'overall_progress',
      key: 'overall_progress',
      width: 140,
      render: (val) => <Progress percent={val || 0} size="small" />,
    },
    {
      title: 'Bắt đầu',
      dataIndex: 'start_date',
      key: 'start_date',
      width: 110,
      render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '-'),
    },
    {
      title: 'Kết thúc DK',
      dataIndex: 'planned_end_date',
      key: 'planned_end_date',
      width: 110,
      render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '-'),
    },
    {
      title: 'QL dự án',
      dataIndex: 'project_manager_name',
      key: 'project_manager_name',
      width: 140,
      ellipsis: true,
      render: (text) => text || '-',
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 130,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Chi tiết">
            <Button
              type="text"
              icon={<EyeOutlined />}
              onClick={() => navigate(`/projects/${record.id}`)}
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
          pageTab === 'list' ? (
            <Space wrap>
              <Button icon={<FilterOutlined />} onClick={() => setFilterVisible(!filterVisible)}>
                Lọc
              </Button>
              <Button icon={<ReloadOutlined />} onClick={() => { fetchProjects(); fetchSummary() }}>
                Tải lại
              </Button>
              <Button type="primary" icon={<PlusOutlined />} onClick={handleAdd}>
                Thêm dự án
              </Button>
            </Space>
          ) : null
        }
      >
        <Tabs
          activeKey={pageTab}
          onChange={setPageTab}
          items={[
            {
              key: 'list',
              label: 'Danh sách',
              children: (
                <>
                  <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
                    <Col xs={12} sm={8} md={4}>
                      <Statistic loading={summaryLoading} title="Tổng dự án" value={kpi?.total_projects ?? '-'} />
                    </Col>
                    <Col xs={12} sm={8} md={4}>
                      <Statistic loading={summaryLoading} title="Đang thực hiện" value={kpi?.in_progress ?? '-'} />
                    </Col>
                    <Col xs={12} sm={8} md={4}>
                      <Statistic
                        loading={summaryLoading}
                        title="Tỷ lệ HT task"
                        value={kpi?.completion_rate ?? 0}
                        suffix="%"
                      />
                    </Col>
                    <Col xs={12} sm={8} md={4}>
                      <Statistic
                        loading={summaryLoading}
                        title="Task trễ hạn"
                        value={kpi?.overdue_tasks ?? 0}
                        valueStyle={{ color: '#cf1322' }}
                      />
                    </Col>
                    <Col xs={12} sm={8} md={4}>
                      <Statistic loading={summaryLoading} title="Tiến độ TB" value={kpi?.avg_progress ?? 0} suffix="%" />
                    </Col>
                    <Col xs={12} sm={8} md={4}>
                      <Statistic loading={summaryLoading} title="Tổng task" value={kpi?.total_tasks ?? '-'} />
                    </Col>
                  </Row>

                  {workload.some((w) => w.overload_level === 'high') && (
                    <Alert
                      type="warning"
                      showIcon
                      style={{ marginBottom: 16 }}
                      message="Cảnh báo quá tải"
                      description={`${workload.filter((w) => w.overload_level === 'high').length} nhân sự đang gánh > ${WORKLOAD_THRESHOLDS.high} task chưa hoàn thành.`}
                    />
                  )}

                  {workload.length > 0 && (
                    <Card size="small" title="Khối lượng công việc theo nhân sự" style={{ marginBottom: 16 }}>
                      <Table
                        size="small"
                        rowKey="user_id"
                        pagination={false}
                        dataSource={workload.slice(0, 10)}
                        columns={[
                          { title: 'Nhân sự', dataIndex: 'full_name' },
                          { title: 'Task đang làm', dataIndex: 'active_tasks' },
                          { title: 'Trễ hạn', dataIndex: 'overdue_tasks' },
                          {
                            title: 'Mức tải',
                            dataIndex: 'overload_level',
                            render: (lv, row) => (
                              <Tag color={lv === 'high' ? 'red' : lv === 'medium' ? 'orange' : 'blue'}>
                                {lv === 'high'
                                  ? 'Quá tải'
                                  : lv === 'medium'
                                    ? 'Cao'
                                    : 'Bình thường'}
                                {` (${row.active_tasks})`}
                              </Tag>
                            ),
                          },
                        ]}
                      />
                    </Card>
                  )}

                  {filterVisible && (
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} sm={12} md={8}>
              <Input
                placeholder="Tìm mã, tên dự án..."
                allowClear
                value={filters.search}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                onPressEnter={() => setPagination((p) => ({ ...p, current: 1 }))}
              />
            </Col>
            <Col xs={24} sm={12} md={8}>
              <Select
                placeholder="Trạng thái"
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
          </Row>
        )}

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

                </>
              ),
            },
            {
              key: 'reports',
              label: 'Báo cáo',
              children: <ProjectReportsPanel />,
            },
          ]}
        />
      </Card>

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
              <Form.Item
                name="code"
                label="Mã dự án"
                rules={[{ required: true, message: 'Nhập mã dự án' }]}
              >
                <Input placeholder="VD: DA-2026-001" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="name"
                label="Tên dự án"
                rules={[{ required: true, message: 'Nhập tên dự án' }]}
              >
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
                  options={users.map((u) => ({
                    value: u.id,
                    label: u.full_name || u.username,
                  }))}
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
    </div>
  )
}

export default Projects
