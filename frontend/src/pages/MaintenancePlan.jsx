import { useEffect, useState, useRef } from 'react'
import {
  Table,
  Card,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Select,
  DatePicker,
  Input,
  message,
  Popconfirm,
  Row,
  Col,
  Empty,
  Alert,
  Badge,
  Tooltip,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  WarningOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { filterTechnicianUsers } from '../utils/rolePermissions'
import dayjs from 'dayjs'

const { TextArea } = Input

const MaintenancePlan = () => {
  const [plans, setPlans] = useState([])
  const [schedules, setSchedules] = useState([])
  const [buildings, setBuildings] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [taskModalVisible, setTaskModalVisible] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState(null)
  const [editingTask, setEditingTask] = useState(null)
  const [selectedWorkType, setSelectedWorkType] = useState(null)
  const [taskForm] = Form.useForm()
  const plansCacheRef = useRef({ operatingYear: null, fetchedAt: 0, data: [] })
  const schedulesCacheRef = useRef({ fetchedAt: 0, data: [] })
  const buildingsCacheRef = useRef({ fetchedAt: 0, data: [] })
  const usersCacheRef = useRef({ fetchedAt: 0, data: [] })
  const plansInflightRef = useRef(null)
  const schedulesInflightRef = useRef(null)
  const buildingsInflightRef = useRef(null)
  const usersInflightRef = useRef(null)

  useEffect(() => {
    fetchPlans()
    const deferTimer = setTimeout(() => {
      fetchSchedules()
      fetchBuildings()
      fetchUsers()
    }, 150)
    return () => clearTimeout(deferTimer)
  }, [])

  const fetchPlans = async () => {
    let operating_year = null
    try {
      const v = parseInt(localStorage.getItem('mo_operating_year'), 10)
      if (Number.isFinite(v)) operating_year = v
    } catch (_) {}

    const nowMs = Date.now()
    const ttlMs = 20 * 1000
    const cached = plansCacheRef.current
    if (cached?.operatingYear === operating_year && Array.isArray(cached.data) && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setPlans(cached.data)
      return cached.data
    }
    if (plansInflightRef.current) return plansInflightRef.current

    setLoading(true)
    try {
      const promise = api.get('/maintenance/plans/from_assignments/', {
        params: operating_year ? { operating_year } : undefined,
        timeout: 60000,
      }).then((response) => {
        const data = getResponseData(response)
        const normalized = Array.isArray(data) ? data : []
        plansCacheRef.current = { operatingYear: operating_year, fetchedAt: Date.now(), data: normalized }
        setPlans(normalized)
        return normalized
      })
      plansInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching plans:', error)
      message.error('Không thể tải danh sách kế hoạch')
      return []
    } finally {
      plansInflightRef.current = null
      setLoading(false)
    }
  }

  const fetchSchedules = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = schedulesCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setSchedules(cached.data)
      return cached.data
    }
    if (schedulesInflightRef.current) return schedulesInflightRef.current

    try {
      const promise = api.get('/maintenance/schedules/', { params: { cache_ttl: 300 } }).then((response) => {
        const data = getResponseData(response)
        const normalized = Array.isArray(data) ? data : []
        schedulesCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setSchedules(normalized)
        return normalized
      })
      schedulesInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching schedules:', error)
      return []
    } finally {
      schedulesInflightRef.current = null
    }
  }

  const fetchBuildings = async () => {
    const nowMs = Date.now()
    const ttlMs = 10 * 60 * 1000
    const cached = buildingsCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setBuildings(cached.data)
      return cached.data
    }
    if (buildingsInflightRef.current) return buildingsInflightRef.current

    try {
      const promise = api.get('/buildings/?building_type=building', { params: { cache_ttl: 300 } }).then((response) => {
        const data = getResponseData(response) || []
        const normalized = (Array.isArray(data) ? data : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0))
        buildingsCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setBuildings(normalized)
        return normalized
      })
      buildingsInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching buildings:', error)
      return []
    } finally {
      buildingsInflightRef.current = null
    }
  }

  const fetchUsers = async () => {
    const nowMs = Date.now()
    const ttlMs = 5 * 60 * 1000
    const cached = usersCacheRef.current
    if (cached?.data?.length && nowMs - (cached.fetchedAt || 0) < ttlMs) {
      setUsers(cached.data)
      return cached.data
    }
    if (usersInflightRef.current) return usersInflightRef.current

    try {
      const promise = api.get('/users/', { params: { role: 'technician', status: 'active', cache_ttl: 300 } }).then((response) => {
        const normalized = filterTechnicianUsers(getResponseData(response) || [])
        usersCacheRef.current = { fetchedAt: Date.now(), data: normalized }
        setUsers(normalized)
        return normalized
      })
      usersInflightRef.current = promise
      return await promise
    } catch (error) {
      console.error('Error fetching users:', error)
      return []
    } finally {
      usersInflightRef.current = null
    }
  }

  const handleAddTask = (plan) => {
    setSelectedPlan(plan)
    setEditingTask(null)
    taskForm.resetFields()
    
    // Tìm schedule tương ứng
    const schedule = schedules.find(s => 
      s.building === plan.building_id && 
      s.system_type === plan.system_type_id
    )
    
    taskForm.setFieldsValue({
      building: plan.building_id,
      work_type: 'maintenance',
      so_thu_tu_dot: null,
      execution_date: null,
      end_date: null,
      leader: null,
      user_ids: [],
      description: '',
      status: 'active',
    })
    setSelectedWorkType('maintenance')
    setTaskModalVisible(true)
  }

  const handleEditTask = (item, plan) => {
    if (!item.personnel_task_id) {
      message.warning('Chỉ có thể chỉnh sửa các đợt đã được phân công')
      return
    }
    
    setSelectedPlan(plan)
    setEditingTask(item)
    
    // Load task data
    api.get(`/personnel/tasks/${item.personnel_task_id}/`)
      .then(response => {
        const task = getResponseData(response)
        const assignmentIds = task.assignments?.map(a => a.user_id) || []
        
        taskForm.setFieldsValue({
          building: task.building,
          work_type: task.work_type,
          so_thu_tu_dot: task.so_thu_tu_dot,
          execution_date: task.execution_date ? dayjs(task.execution_date) : null,
          end_date: task.end_date ? dayjs(task.end_date) : null,
          leader: task.leader,
          user_ids: assignmentIds,
          description: task.description,
          status: task.status,
        })
        setSelectedWorkType(task.work_type)
        setTaskModalVisible(true)
      })
      .catch(error => {
        console.error('Error fetching task:', error)
        message.error('Không thể tải thông tin phân công')
      })
  }

  const handleSaveTask = async () => {
    try {
      const values = await taskForm.validateFields()
      const data = {
        building: values.building,
        work_type: 'maintenance',
        so_thu_tu_dot: values.so_thu_tu_dot || null,
        execution_date: values.execution_date?.format('YYYY-MM-DD'),
        end_date: values.end_date?.format('YYYY-MM-DD') || null,
        leader: values.leader,
        user_ids: values.user_ids || [],
        role: 'Nhân viên kỹ thuật',
        description: values.description || '',
        status: values.status || 'active',
      }

      let response
      if (editingTask && editingTask.personnel_task_id) {
        response = await api.patch(`/personnel/tasks/${editingTask.personnel_task_id}/`, data)
        message.success('Cập nhật phân công thành công')
      } else {
        response = await api.post('/personnel/tasks/', data)
        message.success('Tạo phân công thành công')
      }

      // Hiển thị cảnh báo nếu có từ backend
      // response.data là object, không phải array, nên không dùng getResponseData
      const responseData = response?.data || {}
      if (responseData.warning) {
        message.warning(responseData.warning, 5) // Hiển thị cảnh báo trong 5 giây
      }

      setTaskModalVisible(false)
      fetchPlans()
    } catch (error) {
      console.error('Error saving task:', error)
      const errorMsg = error.response?.data?.error || 'Không thể lưu phân công'
      message.error(errorMsg)
    }
  }

  const handleDeleteTask = async (taskId) => {
    if (!taskId) {
      message.warning('Không thể xóa đợt chưa được phân công')
      return
    }
    
    try {
      await api.delete(`/personnel/tasks/${taskId}/`)
      message.success('Xóa phân công thành công')
      fetchPlans()
    } catch (error) {
      console.error('Error deleting task:', error)
      message.error('Không thể xóa phân công')
    }
  }

  const getStatusTag = (status) => {
    const statusMap = {
      planned: { color: 'default', text: 'Chưa làm', icon: <ClockCircleOutlined /> },
      done: { color: 'success', text: 'Đã xong', icon: <CheckCircleOutlined /> },
    }
    const statusInfo = statusMap[status] || { color: 'default', text: status, icon: null }
    return <Tag color={statusInfo.color} icon={statusInfo.icon}>{statusInfo.text}</Tag>
  }

  const planColumns = [
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      width: 200,
    },
    {
      title: 'Hệ thống',
      dataIndex: 'system_type_name',
      key: 'system_type_name',
      width: 150,
    },
    {
      title: 'Chu kỳ',
      dataIndex: 'cycle_months',
      key: 'cycle_months',
      width: 100,
      render: (months) => `${months} tháng`,
    },
    {
      title: 'Ngày bắt đầu (HĐ)',
      dataIndex: 'start_date',
      key: 'start_date',
      width: 150,
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
    },
    {
      title: 'Ngày hết hạn (HĐ)',
      dataIndex: 'end_date',
      key: 'end_date',
      width: 150,
      render: (date) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
    },
    {
      title: 'Số đợt',
      dataIndex: 'total_dots',
      key: 'total_dots',
      width: 100,
      render: (total, record) => (
        <Space>
          <span>{record.completed_dots}/{total}</span>
          {record.completed_dots < total && (
            <Tag color="orange">Còn {total - record.completed_dots} đợt</Tag>
          )}
        </Space>
      ),
    },
    {
      title: 'Cảnh báo',
      key: 'warnings',
      width: 120,
      render: (_, record) => {
        const warningItems = record.items?.filter(item => item.is_warning && item.trang_thai !== 'done') || []
        if (warningItems.length > 0) {
          return (
            <Badge count={warningItems.length} size="small">
              <Tag color="orange" icon={<WarningOutlined />}>
                {warningItems.length} cảnh báo
              </Tag>
            </Badge>
          )
        }
        return '-'
      },
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <Tag color={status === 'active' ? 'green' : 'default'}>
          {status === 'active' ? 'Hoạt động' : 'Ngưng'}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 200,
      fixed: 'right',
      render: (_, record) => (
        <Space>
          <Button
            type="link"
            icon={<PlusOutlined />}
            onClick={() => handleAddTask(record)}
            size="small"
          >
            Thêm phân công
          </Button>
        </Space>
      ),
    },
  ]

  const expandedRowRender = (plan) => {
    if (!plan.items || plan.items.length === 0) {
      return (
        <Empty
          description="Chưa có đợt bảo trì"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          style={{ padding: '20px' }}
        >
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => handleAddTask(plan)}
          >
            Thêm phân công đầu tiên
          </Button>
        </Empty>
      )
    }

    const itemColumns = [
      {
        title: 'Đợt',
        dataIndex: 'so_thu_tu_dot',
        key: 'so_thu_tu_dot',
        width: 80,
        align: 'center',
      },
      {
        title: 'Chu kỳ',
        dataIndex: 'chu_ky_thang',
        key: 'chu_ky_thang',
        width: 100,
        align: 'center',
        render: (months) => `${months}T`,
      },
      {
        title: 'Ngày dự kiến',
        dataIndex: 'ngay_du_kien',
        key: 'ngay_du_kien',
        width: 150,
        render: (date, record) => {
          if (!date) return '--auto--'
          const dateObj = dayjs(date)
          const isWarning = record.is_warning && record.trang_thai !== 'done'
          return (
            <Space>
              <span>{dateObj.format('DD/MM/YYYY')}</span>
              {isWarning && (
                <Tag color="orange" icon={<ExclamationCircleOutlined />}>
                  Còn {record.days_until} ngày
                </Tag>
              )}
            </Space>
          )
        },
      },
      {
        title: 'Ngày thực hiện',
        dataIndex: 'ngay_thuc_hien',
        key: 'ngay_thuc_hien',
        width: 150,
        render: (date) => date ? dayjs(date).format('DD/MM/YYYY') : '-',
      },
      {
        title: 'Leader',
        dataIndex: 'leader_name',
        key: 'leader_name',
        width: 150,
        render: (name) => name || '-',
      },
      {
        title: 'Nhân viên',
        dataIndex: 'assignments',
        key: 'assignments',
        width: 200,
        render: (assignments) => {
          if (!assignments || assignments.length === 0) return '-'
          return (
            <Space wrap>
              {assignments.map(a => (
                <Tag key={a.user_id}>{a.user_name}</Tag>
              ))}
            </Space>
          )
        },
      },
      {
        title: 'Trạng thái',
        dataIndex: 'trang_thai',
        key: 'trang_thai',
        width: 120,
        render: (status) => getStatusTag(status),
      },
      {
        title: 'Thao tác',
        key: 'actions',
        width: 150,
        fixed: 'right',
        render: (_, item) => (
          <Space size="small">
            {item.personnel_task_id && (
              <>
                <Tooltip title="Sửa">
                  <Button
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => handleEditTask(item, plan)}
                    size="small"
                  />
                </Tooltip>
                {item.trang_thai !== 'done' && (
                  <Popconfirm
                    title="Xác nhận xóa"
                    description="Bạn có chắc chắn muốn xóa phân công này?"
                    onConfirm={() => handleDeleteTask(item.personnel_task_id)}
                    okText="Xóa"
                    cancelText="Hủy"
                  >
                    <Tooltip title="Xóa">
                      <Button
                        type="link"
                        danger
                        icon={<DeleteOutlined />}
                        size="small"
                      />
                    </Tooltip>
                  </Popconfirm>
                )}
              </>
            )}
          </Space>
        ),
      },
    ]

    return (
      <div>
        {plan.items?.some(item => item.is_warning && item.trang_thai !== 'done') && (
          <Alert
            message="Cảnh báo: Có đợt bảo trì sắp đến hạn (trong vòng 20 ngày)"
            type="warning"
            icon={<WarningOutlined />}
            showIcon
            style={{ marginBottom: 16 }}
          />
        )}
        <Table
          columns={itemColumns}
          dataSource={plan.items}
          rowKey={(record) => record.personnel_task_id || `planned-${record.so_thu_tu_dot}`}
          pagination={false}
          size="small"
        />
      </div>
    )
  }

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>
      {/* Header */}
      <div
        className="fade-in"
        style={{
          background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
          padding: '24px 32px',
          borderRadius: 16,
          marginBottom: 24,
          boxShadow: '0 8px 32px rgba(102, 126, 234, 0.3)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -50,
            right: -50,
            width: 200,
            height: 200,
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '50%',
            filter: 'blur(40px)',
            animation: 'float 6s ease-in-out infinite',
          }}
        />
        <Row justify="space-between" align="middle" style={{ position: 'relative', zIndex: 1 }}>
          <Col>
            <h1 style={{ 
              color: '#fff', 
              margin: 0, 
              fontSize: 24, 
              fontWeight: 'bold',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}>
              <CalendarOutlined />
              Kế Hoạch Bảo Trì
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Quản lý kế hoạch bảo trì theo chu kỳ
            </p>
          </Col>
        </Row>
      </div>

      {/* Content */}
      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Table
          columns={planColumns}
          dataSource={plans}
          rowKey="schedule_id"
          loading={loading}
          expandable={{
            expandedRowRender,
            rowExpandable: () => true,
          }}
          pagination={{
            pageSize: 20,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} kế hoạch`,
          }}
          scroll={{ x: 1200 }}
        />
      </Card>

      {/* Task Modal */}
      <Modal
        title={editingTask ? 'Chỉnh sửa Phân Công' : 'Thêm Phân Công Bảo Trì'}
        open={taskModalVisible}
        onOk={handleSaveTask}
        onCancel={() => {
          setTaskModalVisible(false)
          setEditingTask(null)
          setSelectedPlan(null)
          setSelectedWorkType(null)
          taskForm.resetFields()
        }}
        width={700}
        okText="Lưu"
        cancelText="Hủy"
      >
        <Form form={taskForm} layout="vertical">
          <Form.Item
            name="building"
            label="Công trình"
            rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
          >
            <Select
              placeholder="Chọn công trình"
              showSearch
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
              disabled={!!editingTask}
            >
              {buildings.map((building) => (
                <Select.Option key={building.id} value={building.id}>
                  {building.name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          
          {selectedWorkType === 'maintenance' && (
            <Form.Item
              name="so_thu_tu_dot"
              label="Đợt"
              rules={[{ required: true, message: 'Vui lòng nhập số thứ tự đợt' }]}
            >
              <InputNumber
                min={1}
                style={{ width: '100%' }}
                placeholder="Nhập số thứ tự đợt"
              />
            </Form.Item>
          )}
          
          <Form.Item
            name="execution_date"
            label="Ngày thực hiện"
            rules={[{ required: true, message: 'Vui lòng chọn ngày thực hiện' }]}
          >
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          
          <Form.Item
            name="end_date"
            label="Ngày kết thúc"
          >
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>
          
          <Form.Item
            name="leader"
            label="Leader"
            rules={[{ required: true, message: 'Vui lòng chọn leader' }]}
          >
            <Select placeholder="Chọn leader">
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          
          <Form.Item
            name="user_ids"
            label="Nhân viên"
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}
          >
            <Select
              mode="multiple"
              placeholder="Chọn một hoặc nhiều nhân viên"
            >
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          
          <Form.Item name="description" label="Mô tả">
            <TextArea rows={3} placeholder="Mô tả nhiệm vụ..." />
          </Form.Item>
          
          <Form.Item name="status" label="Trạng thái" initialValue="active">
            <Select>
              <Select.Option value="active">Hoạt động</Select.Option>
              <Select.Option value="inactive">Ngưng</Select.Option>
            </Select>
          </Form.Item>
          
          {!editingTask && (
            <Alert
              message="Lưu ý"
              description="Đối với phân công bảo trì thứ 2 trở đi, hệ thống sẽ kiểm tra khoảng cách thời gian so với lần phân công trước theo chu kỳ (3T: 60-120 ngày, 4T: 90-140 ngày, 6T: 150-200 ngày)."
              type="info"
              showIcon
              style={{ marginTop: 16 }}
            />
          )}
        </Form>
      </Modal>
    </div>
  )
}

export default MaintenancePlan
