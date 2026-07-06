import { useEffect, useState } from 'react'
import {
  Card,
  Table,
  Button,
  Space,
  Tag,
  Modal,
  Form,
  Select,
  Input,
  InputNumber,
  message,
  Spin,
  Tabs,
  Row,
  Col,
  Avatar,
  Popconfirm,
  DatePicker,
  Tooltip,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  UserOutlined,
  HomeOutlined,
  BookOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import { filterTechnicianUsers } from '../utils/rolePermissions'
import { useAuthStore } from '../store/authStore'
import { canManageOvertime, normalizeDateList } from '../utils/sundayOvertimeUtils'
import SundayOvertimeFields from '../components/SundayOvertimeFields'
import dayjs from 'dayjs'

const { TextArea } = Input
const { TabPane } = Tabs

const Personnel = () => {
  const user = useAuthStore((state) => state.user)
  const canEditOvertime = canManageOvertime(user)
  const [loading, setLoading] = useState(false)
  const [assignments, setAssignments] = useState([])
  const [tasks, setTasks] = useState([])
  const [workLogs, setWorkLogs] = useState([])
  const [buildings, setBuildings] = useState([])
  const [buildingsTree, setBuildingsTree] = useState([])
  const [allBuildings, setAllBuildings] = useState([])
  const [users, setUsers] = useState([])
  const [incidents, setIncidents] = useState([])
  const [maintenanceSchedules, setMaintenanceSchedules] = useState([])
  const [allIncidents, setAllIncidents] = useState([])
  const [systemTypes, setSystemTypes] = useState([])
  const [selectedWorkType, setSelectedWorkType] = useState(null)
  const [selectedZoneInModal, setSelectedZoneInModal] = useState(null)
  const [selectedBuildingInModal, setSelectedBuildingInModal] = useState(null)
  const [modalVisible, setModalVisible] = useState(false)
  const [workLogModalVisible, setWorkLogModalVisible] = useState(false)
  const [editingTask, setEditingTask] = useState(null)
  const [selectedTask, setSelectedTask] = useState(null)
  const [activeTab, setActiveTab] = useState('assignments')
  const [form] = Form.useForm()
  const [workLogForm] = Form.useForm()

  useEffect(() => {
    fetchAssignments()
    fetchTasks()
    fetchWorkLogs()
    fetchBuildings()
    fetchBuildingsTree()
    fetchAllBuildings()
    fetchUsers()
    fetchMaintenanceSchedules()
    fetchAllIncidents()
    fetchSystemTypes()
  }, [])

  const fetchAssignments = async () => {
    try {
      setLoading(true)
      const response = await api.get('/personnel/assignments')
      setAssignments(getResponseData(response))
    } catch (error) {
      message.error('Lỗi khi tải danh sách phân công')
      console.error(error)
      setAssignments([])
    } finally {
      setLoading(false)
    }
  }

  const fetchTasks = async () => {
    try {
      const response = await api.get('/personnel/tasks/')
      setTasks(getResponseData(response))
    } catch (error) {
      console.error('Error fetching tasks:', error)
      setTasks([])
    }
  }

  const fetchWorkLogs = async () => {
    try {
      const response = await api.get('/personnel/work-logs/')
      setWorkLogs(getResponseData(response))
    } catch (error) {
      console.error('Error fetching work logs:', error)
      setWorkLogs([])
    }
  }

  const sortTreeByIdAsc = (nodes) => {
    if (!Array.isArray(nodes)) return []
    return nodes.slice().sort((a, b) => (a.id || 0) - (b.id || 0)).map(node => ({
      ...node,
      children: node.children ? sortTreeByIdAsc(node.children) : node.children,
    }))
  }

  const fetchBuildings = async () => {
    try {
      const response = await api.get('/buildings')
      const list = getResponseData(response) || []
      setBuildings((Array.isArray(list) ? list : []).slice().sort((a, b) => (a.id || 0) - (b.id || 0)))
    } catch (error) {
      console.error('Error fetching buildings:', error)
      setBuildings([])
    }
  }

  const fetchBuildingsTree = async () => {
    try {
      const response = await api.get('/buildings?tree=true')
      const data = getResponseData(response)
      setBuildingsTree(sortTreeByIdAsc(Array.isArray(data) ? data : []))
    } catch (error) {
      console.error('Error fetching buildings tree:', error)
      setBuildingsTree([])
    }
  }

  const fetchAllBuildings = async () => {
    try {
      const response = await api.get('/buildings')
      const data = getResponseData(response)
      setAllBuildings(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Error fetching all buildings:', error)
      setAllBuildings([])
    }
  }

  // Helper functions for tree filtering
  const findInTree = (tree, id, type) => {
    for (const node of tree) {
      if (node.id === id && node.building_type === type) return node
      if (node.children) {
        const found = findInTree(node.children, id, type)
        if (found) return found
      }
    }
    return null
  }

  const getZones = () => {
    const zones = []
    const collectZones = (nodes) => {
      for (const node of nodes) {
        if (node.building_type === 'zone') zones.push(node)
        if (node.children) collectZones(node.children)
      }
    }
    collectZones(buildingsTree)
    return zones
  }

  const getBuildings = (zoneId = null) => {
    if (!zoneId) {
      return allBuildings.filter(b => b.building_type === 'building')
    }
    const zone = findInTree(buildingsTree, zoneId, 'zone')
    return zone?.children || []
  }

  const fetchUsers = async () => {
    try {
      const response = await api.get('/users', { params: { role: 'technician', status: 'active' } })
      setUsers(filterTechnicianUsers(getResponseData(response) || []))
    } catch (error) {
      console.error('Error fetching users:', error)
      setUsers([])
    }
  }

  const fetchIncidents = async () => {
    try {
      const response = await api.get('/incidents', {
        params: { page: 1, page_size: 20, cache_ttl: 60 },
      })
      setIncidents(getResponseData(response))
    } catch (error) {
      console.error('Error fetching incidents:', error)
      setIncidents([])
    }
  }

  const fetchMaintenanceSchedules = async () => {
    try {
      const response = await api.get('/maintenance/schedules')
      setMaintenanceSchedules(getResponseData(response))
    } catch (error) {
      console.error('Error fetching maintenance schedules:', error)
      setMaintenanceSchedules([])
    }
  }

  const fetchAllIncidents = async () => {
    try {
      const response = await api.get('/incidents', {
        params: { page: 1, page_size: 20, cache_ttl: 60 },
      })
      setAllIncidents(getResponseData(response))
    } catch (error) {
      console.error('Error fetching all incidents:', error)
      setAllIncidents([])
    }
  }

  const fetchSystemTypes = async () => {
    try {
      const response = await api.get('/system-types')
      const data = getResponseData(response)
      setSystemTypes(Array.isArray(data) ? data : (data.results || []))
    } catch (error) {
      console.error('Error fetching system types:', error)
      setSystemTypes([])
    }
  }

  const getStatusFromSource = (assignment) => {
    const workType = assignment.personnel_task_work_type
    const buildingId = assignment.building || assignment.building_id
    const taskId = assignment.personnel_task || assignment.personnel_task_id
    const executionDate = assignment.personnel_task_execution_date
    
    if (workType === 'maintenance' && buildingId) {
      // Find maintenance schedule for this building
      const schedule = maintenanceSchedules.find(
        s => (s.building === buildingId || s.building_id === buildingId)
      )
      if (schedule) {
        return schedule.status // completed, in_progress, not_started
      }
    } else if (workType === 'incident' && buildingId) {
      // Find incident for this building
      // Priority: 1. Find by building + execution date proximity, 2. Find most recent active incident
      let incident = null
      
      // Try to find incident by building and execution date proximity
      if (executionDate) {
        const execDate = new Date(executionDate)
        const buildingIncidents = allIncidents.filter(
          i => (i.building === buildingId || i.building_id === buildingId)
        )
        
        if (buildingIncidents.length > 0) {
          // Find incident closest to execution date
          incident = buildingIncidents.reduce((closest, current) => {
            const currentDate = new Date(current.reported_at || current.created_at)
            const closestDate = new Date(closest.reported_at || closest.created_at)
            const currentDiff = Math.abs(currentDate - execDate)
            const closestDiff = Math.abs(closestDate - execDate)
            return currentDiff < closestDiff ? current : closest
          })
        }
      }
      
      // Fallback: find most recent active incident for this building
      if (!incident) {
        const activeIncidents = allIncidents
          .filter(i => (i.building === buildingId || i.building_id === buildingId))
          .sort((a, b) => {
            const dateA = new Date(a.reported_at || a.created_at)
            const dateB = new Date(b.reported_at || b.created_at)
            return dateB - dateA
          })
        incident = activeIncidents[0] // Most recent
      }
      
      if (incident) {
        // Map incident status to report status
        if (incident.status === 'resolved' || incident.status === 'closed') {
          return 'completed'
        } else if (incident.status === 'in_progress') {
          return 'in_progress'
        } else {
          return 'pending'
        }
      }
    }
    
    // Default to assignment status, but map 'active' to 'pending' for display
    if (assignment.status === 'active') {
      return 'pending'
    }
    return assignment.status || 'pending'
  }

  const updateAssignmentStatus = async (assignmentId, newStatus, workType, buildingId, taskId, executionDate) => {
    try {
      if (workType === 'maintenance' && buildingId) {
        // Update maintenance schedule status
        const schedule = maintenanceSchedules.find(
          s => (s.building === buildingId || s.building_id === buildingId)
        )
        if (schedule) {
          await api.patch(`/maintenance/schedules/${schedule.id}/`, { status: newStatus })
          message.success('Cập nhật trạng thái thành công')
          fetchMaintenanceSchedules()
          fetchAssignments()
        } else {
          message.warning('Không tìm thấy lịch bảo trì tương ứng')
        }
      } else if (workType === 'incident' && buildingId) {
        // Find incident for this building
        let incident = null
        
        // Try to find by execution date proximity
        if (executionDate) {
          const execDate = new Date(executionDate)
          const buildingIncidents = allIncidents.filter(
            i => (i.building === buildingId || i.building_id === buildingId)
          )
          
          if (buildingIncidents.length > 0) {
            incident = buildingIncidents.reduce((closest, current) => {
              const currentDate = new Date(current.reported_at || current.created_at)
              const closestDate = new Date(closest.reported_at || closest.created_at)
              const currentDiff = Math.abs(currentDate - execDate)
              const closestDiff = Math.abs(closestDate - execDate)
              return currentDiff < closestDiff ? current : closest
            })
          }
        }
        
        // Fallback: find most recent active incident
        if (!incident) {
          const activeIncidents = allIncidents
            .filter(i => (i.building === buildingId || i.building_id === buildingId))
            .sort((a, b) => {
              const dateA = new Date(a.reported_at || a.created_at)
              const dateB = new Date(b.reported_at || b.created_at)
              return dateB - dateA
            })
          incident = activeIncidents[0]
        }
        
        if (incident) {
          // Map status back to incident status
          let incidentStatus = incident.status
          if (newStatus === 'completed') {
            incidentStatus = 'resolved'
          } else if (newStatus === 'in_progress') {
            incidentStatus = 'in_progress'
          } else if (newStatus === 'pending') {
            incidentStatus = 'open'
          }
          await api.put(`/incidents/${incident.id}/`, { status: incidentStatus })
          message.success('Cập nhật trạng thái thành công')
          fetchAllIncidents()
          fetchAssignments()
        } else {
          message.warning('Không tìm thấy sự cố tương ứng')
        }
      }
    } catch (error) {
      console.error('Error updating status:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          'Lỗi khi cập nhật trạng thái'
      message.error(errorMessage)
    }
  }

  const handleCreate = () => {
    setEditingTask(null)
    setSelectedWorkType(null)
    setSelectedZoneInModal(null)
    setSelectedBuildingInModal(null)
    form.resetFields()
    setModalVisible(true)
    fetchIncidents()
  }

  const handleEdit = async (record) => {
    try {
      // Fetch full task details with assignments
      const response = await api.get(`/personnel/tasks/${record.id}/`)
      const task = getResponseData(response)
      setEditingTask(task)
      setSelectedWorkType(task.work_type)
      
      const buildingId = task.building_id || task.building
      let zoneId = null
      let incidentId = null
      
      if (task.work_type === 'incident') {
        // Nếu là sự cố, tìm incident_id từ building
        const building = allBuildings.find(b => b.id === buildingId)
        if (building) {
          // Tìm incident gần nhất với execution_date hoặc incident mới nhất
          const buildingIncidents = allIncidents.filter(
            i => (i.building === buildingId || i.building_id === buildingId)
          )
          if (buildingIncidents.length > 0) {
            // Tìm incident gần nhất với execution_date
            if (task.execution_date) {
              const execDate = new Date(task.execution_date)
              incidentId = buildingIncidents.reduce((closest, current) => {
                const currentDate = new Date(current.reported_at)
                const closestDate = new Date(closest.reported_at)
                return Math.abs(currentDate - execDate) < Math.abs(closestDate - execDate) 
                  ? current : closest
              }).id
            } else {
              // Nếu không có execution_date, lấy incident mới nhất
              incidentId = buildingIncidents.sort((a, b) => 
                new Date(b.reported_at) - new Date(a.reported_at)
              )[0].id
            }
          }
        }
      } else {
        // Nếu không phải sự cố, tìm zone từ building
        const building = allBuildings.find(b => b.id === buildingId)
        if (building) {
          // Find parent zone in tree
          const findZoneForBuilding = (nodes) => {
            for (const node of nodes) {
              if (node.building_type === 'zone' && node.children) {
                if (node.children.some(child => child.id === building.id)) {
                  return node.id
                }
              }
              if (node.children) {
                const found = findZoneForBuilding(node.children)
                if (found) return found
              }
            }
            return null
          }
          zoneId = findZoneForBuilding(buildingsTree)
        }
      }
      
      // Get system_type_id from task (could be in system_type or system_type_id field)
      const systemTypeId = task.system_type_id || (task.system_type && typeof task.system_type === 'object' ? task.system_type.id : task.system_type) || null
      
      form.setFieldsValue({
        zone: zoneId,
        incident_id: incidentId,
        building_id: buildingId,
        work_type: task.work_type,
        so_thu_tu_dot: task.so_thu_tu_dot || null,
        system_type_id: systemTypeId,
        execution_date: task.execution_date ? dayjs(task.execution_date) : null,
        end_date: task.end_date ? dayjs(task.end_date) : null,
        overtime_dates: normalizeDateList(task.overtime_dates),
        leader: task.leader,
        description: task.description,
        status: task.status,
        user_ids: task.assignments?.map(a => a.user_id) || [],
      })
      setSelectedZoneInModal(zoneId)
      setSelectedBuildingInModal(buildingId)
      setModalVisible(true)
      fetchIncidents()
    } catch (error) {
      message.error('Lỗi khi tải thông tin nhiệm vụ')
    }
  }

  const handleDelete = async (id) => {
    try {
      await api.delete(`/personnel/tasks/${id}/`)
      message.success('Xóa nhiệm vụ thành công')
      fetchTasks()
      fetchAssignments()
    } catch (error) {
      message.error('Lỗi khi xóa nhiệm vụ')
    }
  }

  const handleEditAssignment = async (record) => {
    try {
      // Nếu assignment có personnel_task, mở modal chỉnh sửa task
      if (record.personnel_task_id) {
        const response = await api.get(`/personnel/tasks/${record.personnel_task_id}/`)
        const task = getResponseData(response)
        await handleEdit(task)
      } else {
        // Nếu không có task, có thể mở modal đơn giản để chỉnh sửa assignment
        // Hoặc thông báo không thể chỉnh sửa
        message.info('Phân công này không có nhiệm vụ liên quan. Vui lòng chỉnh sửa trực tiếp từ tab Nhiệm vụ.')
      }
    } catch (error) {
      message.error('Lỗi khi tải thông tin phân công')
      console.error(error)
    }
  }

  const handleDeleteAssignment = async (id) => {
    try {
      await api.delete(`/personnel/assignments/${id}/`)
      message.success('Xóa phân công thành công')
      fetchAssignments()
    } catch (error) {
      message.error('Lỗi khi xóa phân công')
      console.error(error)
    }
  }

  const handleSubmit = async (values) => {
    try {
      // If incident is selected, get building_id from incident
      let buildingId = values.building_id
      if (values.work_type === 'incident' && values.incident_id) {
        const selectedIncident = incidents.find(inc => inc.id === values.incident_id)
        if (selectedIncident) {
          buildingId = selectedIncident.building || selectedIncident.building_id
        }
      }
      
      // Validate required fields
      if (!buildingId) {
        if (values.work_type === 'incident') {
          message.error('Vui lòng chọn sự cố')
        } else {
          message.error('Vui lòng chọn công trình')
        }
        return
      }
      
      if (!values.execution_date) {
        message.error('Vui lòng chọn ngày thực hiện')
        return
      }
      
      // Prepare task data
      const taskData = {
        building: buildingId, // Use 'building' not 'building_id' for serializer
        work_type: values.work_type,
        execution_date: values.execution_date.format('YYYY-MM-DD'),
        end_date: values.end_date ? values.end_date.format('YYYY-MM-DD') : null,
        so_thu_tu_dot: values.so_thu_tu_dot || null, // Chỉ có giá trị khi là bảo trì
        system_type: values.system_type_id || null, // Chỉ có giá trị khi là bảo trì - backend expects 'system_type' field name
        leader: values.leader || null,
        description: values.description || null,
        status: values.status || 'active',
        user_ids: values.user_ids || [],
      }
      if (canEditOvertime && Array.isArray(values.overtime_dates)) {
        taskData.overtime_dates = normalizeDateList(values.overtime_dates)
      }
      
      // Remove incident_id from taskData as it's not in the model
      // We only use it to get building_id
      
      let response
      if (editingTask) {
        response = await api.put(`/personnel/tasks/${editingTask.id}/`, taskData)
        message.success('Cập nhật thành công')
      } else {
        response = await api.post('/personnel/tasks/', taskData)
        message.success('Tạo phân công thành công')
      }
      
      // Hiển thị cảnh báo nếu có từ backend
      // response.data là object, không phải array, nên không dùng getResponseData
      const responseData = response?.data || {}
      console.log('Response data:', responseData) // Debug log
      if (responseData.warning) {
        console.log('Warning found:', responseData.warning) // Debug log
        message.warning(responseData.warning, 5) // Hiển thị cảnh báo trong 5 giây
      }
      
      setModalVisible(false)
      setSelectedWorkType(null)
      setSelectedZoneInModal(null)
      setSelectedBuildingInModal(null)
      form.resetFields()
      fetchTasks()
      fetchAssignments()
    } catch (error) {
      console.error('Submit error:', error)
      const errorMessage = error.response?.data?.detail || 
                          error.response?.data?.message || 
                          (error.response?.data && Object.values(error.response.data).flat().join(', ')) ||
                          'Có lỗi xảy ra'
      message.error(errorMessage)
    }
  }

  const handleAddWorkLog = (task) => {
    setSelectedTask(task)
    workLogForm.resetFields()
    workLogForm.setFieldsValue({ personnel_task: task.id })
    setWorkLogModalVisible(true)
  }

  const handleWorkLogSubmit = async (values) => {
    try {
      await api.post('/personnel/work-logs/', values)
      message.success('Thêm nhật ký thành công')
      setWorkLogModalVisible(false)
      fetchWorkLogs()
    } catch (error) {
      message.error(error.response?.data?.detail || 'Có lỗi xảy ra')
    }
  }

  const assignmentColumns = [
    {
      title: 'Nhân viên',
      dataIndex: 'user_name',
      key: 'user_name',
      render: (text, record) => (
        <Space>
          <Avatar icon={<UserOutlined />} />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
      render: (text, record) => (
        <Space>
          <HomeOutlined />
          <span>{text || '-'}</span>
        </Space>
      ),
    },
    {
      title: 'Nhân viên phụ trách',
      dataIndex: 'building_responsible_user',
      key: 'building_responsible_user',
      render: (text) => text || '-',
    },
    {
      title: 'Loại thực hiện',
      dataIndex: 'personnel_task_work_type',
      key: 'work_type',
      render: (type) => {
        const typeMap = {
          maintenance: { label: 'Bảo trì', color: 'blue' },
          incident: { label: 'Sự cố', color: 'red' },
          construction: { label: 'Thi công', color: 'green' },
        }
        const typeInfo = typeMap[type] || { label: type, color: 'default' }
        return <Tag color={typeInfo.color}>{typeInfo.label}</Tag>
      },
    },
    {
      title: 'Đợt',
      dataIndex: 'personnel_task_so_thu_tu_dot',
      key: 'so_thu_tu_dot',
      width: 80,
      align: 'center',
      render: (dot, record) => {
        // Chỉ hiển thị đợt nếu loại thực hiện là bảo trì
        if (record.personnel_task_work_type === 'maintenance' && dot) {
          return <Tag color="blue">Đợt {dot}</Tag>
        }
        return '-'
      },
    },
    {
      title: 'Ngày thực hiện',
      dataIndex: 'personnel_task_execution_date',
      key: 'execution_date',
      render: (date) => date ? new Date(date).toLocaleDateString('vi-VN') : '-',
    },
    {
      title: 'Ngày kết thúc',
      dataIndex: 'personnel_task_end_date',
      key: 'end_date',
      render: (date) => date ? new Date(date).toLocaleDateString('vi-VN') : '-',
    },
    {
      title: 'Leader',
      dataIndex: 'personnel_task_leader_name',
      key: 'leader',
      render: (text) => text || '-',
    },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      key: 'role',
      render: (text) => text || '-',
    },
    {
      title: 'Ngày phân công',
      dataIndex: 'assigned_at',
      key: 'assigned_at',
      render: (date) => new Date(date).toLocaleDateString('vi-VN'),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 180,
      render: (status, record) => {
        const currentStatus = status || 'active'
        const statusOptions = [
          { value: 'active', label: 'Còn hoạt động', color: 'success' },
          { value: 'inactive', label: 'Không hoạt động', color: 'default' },
        ]
        
        const currentOption = statusOptions.find(opt => opt.value === currentStatus) || statusOptions[0]
        
        return (
          <Select
            value={currentStatus}
            onChange={(value) => {
              updateAssignmentStatus(record.id, value)
            }}
            style={{ width: '100%' }}
            size="small"
          >
            {statusOptions.map(option => (
              <Select.Option key={option.value} value={option.value}>
                <Tag color={option.color} style={{ margin: 0 }}>
                  {option.label}
                </Tag>
              </Select.Option>
            ))}
          </Select>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 150,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Button
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleEditAssignment(record)}
            style={{
              color: '#1890ff',
              borderColor: '#1890ff',
            }}
          >
            Sửa
          </Button>
          <Popconfirm
            title="Xóa phân công"
            description="Bạn có chắc chắn muốn xóa phân công này?"
            onConfirm={() => handleDeleteAssignment(record.id)}
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
          >
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
            >
              Xóa
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const taskColumns = [
    {
      title: 'Loại thực hiện',
      dataIndex: 'work_type',
      key: 'work_type',
      render: (type) => {
        const typeMap = {
          maintenance: { label: 'Bảo trì', color: 'blue' },
          incident: { label: 'Sự cố', color: 'red' },
          construction: { label: 'Thi công', color: 'green' },
        }
        const typeInfo = typeMap[type] || { label: type, color: 'default' }
        return <Tag color={typeInfo.color}>{typeInfo.label}</Tag>
      },
    },
    {
      title: 'Công trình',
      dataIndex: 'building_name',
      key: 'building_name',
    },
    {
      title: 'Nhân viên phụ trách',
      dataIndex: 'building_responsible_user',
      key: 'building_responsible_user',
      render: (text) => text || '-',
    },
    {
      title: 'Ngày thực hiện',
      dataIndex: 'execution_date',
      key: 'execution_date',
      sorter: (a, b) => {
        if (!a.execution_date && !b.execution_date) return 0
        if (!a.execution_date) return 1
        if (!b.execution_date) return -1
        return dayjs(b.execution_date).unix() - dayjs(a.execution_date).unix()
      },
      defaultSortOrder: 'descend',
      render: (date) => date ? new Date(date).toLocaleDateString('vi-VN') : '-',
    },
    {
      title: 'Leader',
      dataIndex: 'leader_name',
      key: 'leader',
      render: (text) => text || '-',
    },
    {
      title: 'Số nhân viên',
      dataIndex: 'assignments_count',
      key: 'assignments_count',
    },
    {
      title: 'Số nhật ký',
      dataIndex: 'work_logs_count',
      key: 'work_logs_count',
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 120,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="Nhật ký">
            <Button 
              type="link" 
              icon={<BookOutlined />} 
              onClick={() => handleAddWorkLog(record)}
            />
          </Tooltip>
          <Tooltip title="Sửa">
            <Button 
              type="link" 
              icon={<EditOutlined />} 
              onClick={() => handleEdit(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Xác nhận xóa"
            description="Bạn có chắc chắn muốn xóa nhiệm vụ này?"
            onConfirm={() => handleDelete(record.id)}
            okText="Xóa"
            okType="danger"
          >
            <Tooltip title="Xóa">
              <Button 
                type="link" 
                danger 
                icon={<DeleteOutlined />}
              />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const workLogColumns = [
    {
      title: 'Ngày',
      dataIndex: 'created_at',
      key: 'created_at',
      sorter: (a, b) => {
        if (!a.created_at && !b.created_at) return 0
        if (!a.created_at) return 1
        if (!b.created_at) return -1
        return dayjs(b.created_at).unix() - dayjs(a.created_at).unix()
      },
      defaultSortOrder: 'descend',
      render: (date) => new Date(date).toLocaleString('vi-VN'),
    },
    {
      title: 'Loại thực hiện',
      dataIndex: 'personnel_task_work_type',
      key: 'work_type',
      render: (type) => {
        const typeMap = {
          maintenance: { label: 'Bảo trì', color: 'blue' },
          incident: { label: 'Sự cố', color: 'red' },
          construction: { label: 'Thi công', color: 'green' },
        }
        const typeInfo = typeMap[type] || { label: type, color: 'default' }
        return <Tag color={typeInfo.color}>{typeInfo.label}</Tag>
      },
    },
    {
      title: 'Công trình',
      dataIndex: 'personnel_task_building_name',
      key: 'building',
    },
    {
      title: 'Người ghi',
      dataIndex: 'user_name',
      key: 'user',
    },
    {
      title: 'Nội dung',
      dataIndex: 'content',
      key: 'content',
      ellipsis: true,
    },
  ]

  // Tính toán thống kê
  const activeAssignments = assignments.filter((a) => a.status === 'active')
  const uniqueUsers = new Set(activeAssignments.map((a) => a.user_id)).size
  const uniqueBuildings = new Set(activeAssignments.map((a) => a.building_id)).size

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
              <UserOutlined className="pulse" />
              Quản lý Nhân sự
            </h1>
            <p style={{ color: 'rgba(255,255,255,0.9)', margin: '8px 0 0 0', fontSize: 14 }}>
              Phân công nhân viên theo khu vực/công trình
            </p>
          </Col>
          <Col>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={handleCreate}
              className="btn-ripple"
              size="large"
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: '#fff',
                fontWeight: 600,
                boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
                transition: 'all 0.3s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'rgba(255,255,255,0.3)'
                e.currentTarget.style.transform = 'translateY(-2px)'
                e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.3)'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255,255,255,0.2)'
                e.currentTarget.style.transform = 'translateY(0)'
                e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.2)'
              }}
            >
              Thêm phân công
            </Button>
          </Col>
        </Row>
      </div>

      {/* Statistics */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #1890ff',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            bodyStyle={{ padding: '12px 16px' }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#1890ff', marginBottom: 4 }}>
              {assignments.length}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Tổng phân công</div>
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #52c41a',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            bodyStyle={{ padding: '12px 16px' }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#52c41a', marginBottom: 4 }}>
              {uniqueUsers}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Nhân viên đang làm việc</div>
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card
            className="fade-in card-hover"
            size="small"
            style={{
              textAlign: 'center',
              borderTop: '4px solid #722ed1',
              borderRadius: 12,
              background: 'linear-gradient(135deg, #722ed115 0%, #fff 100%)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            bodyStyle={{ padding: '12px 16px' }}
          >
            <div style={{ fontSize: 24, fontWeight: 'bold', color: '#722ed1', marginBottom: 4 }}>
              {uniqueBuildings}
            </div>
            <div style={{ color: '#666', fontSize: 12 }}>Công trình có nhân sự</div>
          </Card>
        </Col>
      </Row>

      <Card
        className="fade-in glass"
        style={{
          borderRadius: 16,
          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
        }}
      >
        <Tabs activeKey={activeTab} onChange={setActiveTab}>
          <TabPane tab="Phân công nhân sự" key="assignments">
            <Table
              columns={assignmentColumns}
              dataSource={assignments}
              rowKey="id"
              loading={loading}
              pagination={{
                pageSize: 20,
                showSizeChanger: true,
                showTotal: (total) => `Tổng ${total} phân công`,
              }}
            />
          </TabPane>
          <TabPane tab="Nhiệm vụ" key="tasks">
            <Table
              columns={taskColumns}
              dataSource={tasks}
              rowKey="id"
              loading={loading}
              pagination={{
                pageSize: 20,
                showSizeChanger: true,
                showTotal: (total) => `Tổng ${total} nhiệm vụ`,
              }}
            />
          </TabPane>
          <TabPane tab="Nhật ký giao việc" key="worklogs">
            <Table
              columns={workLogColumns}
              dataSource={workLogs}
              rowKey="id"
              loading={loading}
              pagination={{
                pageSize: 20,
                showSizeChanger: true,
                showTotal: (total) => `Tổng ${total} nhật ký`,
              }}
            />
          </TabPane>
        </Tabs>
      </Card>

      {/* Assignment Modal */}
      <Modal
        title={editingTask ? 'Sửa phân công' : 'Thêm phân công mới'}
        open={modalVisible}
        onCancel={() => {
          setModalVisible(false)
          setEditingTask(null)
          setSelectedWorkType(null)
          setSelectedZoneInModal(null)
          setSelectedBuildingInModal(null)
          form.resetFields()
        }}
        onOk={() => form.submit()}
        width={700}
      >
        <Form form={form} layout="vertical" onFinish={handleSubmit}>
          {/* 3. Loại thực hiện - Đặt lên đầu để điều khiển hiển thị các trường khác */}
          <Form.Item
            name="work_type"
            label="Loại thực hiện"
            rules={[{ required: true, message: 'Vui lòng chọn loại thực hiện' }]}
          >
            <Select 
              placeholder="Chọn loại thực hiện"
              onChange={(value) => {
                setSelectedWorkType(value)
                form.setFieldsValue({ zone: null, building_id: null, incident_id: null, system_type_id: null })
                setSelectedZoneInModal(null)
                setSelectedBuildingInModal(null)
              }}
            >
              <Select.Option value="maintenance">Bảo trì</Select.Option>
              <Select.Option value="incident">Sự cố</Select.Option>
              <Select.Option value="construction">Thi công</Select.Option>
            </Select>
          </Form.Item>

          {/* 1. Khu vực - Chỉ hiển thị khi không phải sự cố */}
          <Form.Item
            noStyle
            shouldUpdate={(prevValues, currentValues) => prevValues.work_type !== currentValues.work_type}
          >
            {({ getFieldValue }) => {
              const workType = getFieldValue('work_type') || selectedWorkType
              if (workType === 'incident') {
                return null // Ẩn khu vực khi là sự cố
              }
              return (
                <Form.Item
                  name="zone"
                  label="Khu vực"
                  rules={[{ required: true, message: 'Vui lòng chọn khu vực' }]}
                >
                  <Select
                    placeholder="Chọn khu vực"
                    showSearch
                    filterOption={(input, option) =>
                      option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                    }
                    onChange={(value) => {
                      setSelectedZoneInModal(value)
                      form.setFieldsValue({ building_id: null, system_type_id: null })
                      setSelectedBuildingInModal(null)
                    }}
                  >
                    {getZones().map(zone => (
                      <Select.Option key={zone.id} value={zone.id}>
                        {zone.name}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              )
            }}
          </Form.Item>

          {/* 2. Công trình - Logic khác nhau tùy theo loại thực hiện */}
          <Form.Item
            noStyle
            shouldUpdate={(prevValues, currentValues) => 
              prevValues.work_type !== currentValues.work_type || 
              prevValues.zone !== currentValues.zone
            }
          >
            {({ getFieldValue }) => {
              const workType = getFieldValue('work_type') || selectedWorkType
              
              // Nếu là sự cố, lấy công trình từ danh sách sự cố
              if (workType === 'incident') {
                return (
                  <Form.Item
                    name="incident_id"
                    label="Công trình"
                    rules={[{ required: true, message: 'Vui lòng chọn sự cố' }]}
                  >
                    <Select 
                      placeholder="Chọn sự cố" 
                      showSearch 
                      filterOption={(input, option) =>
                        option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                      }
                      onChange={(value) => {
                        // Khi chọn sự cố, tự động set building_id từ incident
                        const selectedIncident = incidents.find(inc => inc.id === value)
                        if (selectedIncident) {
                          form.setFieldsValue({ building_id: selectedIncident.building, system_type_id: null })
                          setSelectedBuildingInModal(selectedIncident.building)
                        }
                      }}
                    >
                      {incidents.map((incident) => {
                        const statusLabels = {
                          open: 'Chờ xử lý',
                          in_progress: 'Đang Thực Hiện',
                          resolved: 'Đã hoàn thành',
                          closed: 'Đã hoàn thành',
                          transferred: 'Chờ xử lý',
                        }
                        const statusColors = {
                          open: 'orange',
                          in_progress: 'blue',
                          resolved: 'green',
                          closed: 'green',
                          transferred: 'orange',
                        }
                        // Lấy tên công trình từ incident
                        const building = allBuildings.find(b => b.id === incident.building)
                        const buildingName = building ? building.name : `Công trình #${incident.building}`
                        return (
                          <Select.Option key={incident.id} value={incident.id}>
                            <Space>
                              <span>{buildingName} - {incident.title}</span>
                              <Tag color={statusColors[incident.status] || 'default'} size="small">
                                {statusLabels[incident.status] || incident.status}
                              </Tag>
                            </Space>
                          </Select.Option>
                        )
                      })}
                    </Select>
                  </Form.Item>
                )
              }
              
              // Nếu không phải sự cố, lấy công trình từ khu vực
              const selectedZone = getFieldValue('zone') || selectedZoneInModal
              return (
                <Form.Item
                  name="building_id"
                  label="Công trình"
                  rules={[{ required: true, message: 'Vui lòng chọn công trình' }]}
                >
                  <Select
                    placeholder={selectedZone ? "Chọn công trình" : "Vui lòng chọn khu vực trước"}
                    showSearch
                    filterOption={(input, option) =>
                      option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                    }
                    disabled={!selectedZone}
                    onChange={(value) => {
                      setSelectedBuildingInModal(value)
                      form.setFieldsValue({ system_type_id: null })
                    }}
                  >
                    {selectedZone ? getBuildings(selectedZone).map(building => (
                      <Select.Option key={building.id} value={building.id}>
                        {building.name}
                      </Select.Option>
                    )) : null}
                  </Select>
                </Form.Item>
              )
            }}
          </Form.Item>

          {/* 3.5. Đợt - Chỉ hiển thị khi loại thực hiện là bảo trì */}
          <Form.Item
            noStyle
            shouldUpdate={(prevValues, currentValues) => prevValues.work_type !== currentValues.work_type}
          >
            {({ getFieldValue }) => {
              const workType = getFieldValue('work_type') || selectedWorkType
              if (workType === 'maintenance') {
                return (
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
                )
              }
              return null
            }}
          </Form.Item>

          {/* 3.6. Hệ thống - Chỉ hiển thị khi loại thực hiện là bảo trì */}
          <Form.Item
            noStyle
            shouldUpdate={(prevValues, currentValues) => 
              prevValues.work_type !== currentValues.work_type ||
              prevValues.building_id !== currentValues.building_id
            }
          >
            {({ getFieldValue }) => {
              const workType = getFieldValue('work_type') || selectedWorkType
              const buildingId = getFieldValue('building_id') || selectedBuildingInModal
              
              if (workType === 'maintenance') {
                // Lấy danh sách hệ thống của công trình đã chọn
                const building = allBuildings.find(b => b.id === buildingId)
                let availableSystemTypes = []
                
                // Debug: Log để kiểm tra
                console.log('Debug System Types:', {
                  buildingId,
                  building,
                  buildingSystemTypes: building?.system_types,
                  allSystemTypes: systemTypes,
                  allBuildingsLength: allBuildings.length
                })
                
                if (building && building.system_types && Array.isArray(building.system_types)) {
                  // Lọc system types từ danh sách đầy đủ dựa trên system_types của building
                  const buildingSystemTypeIds = building.system_types.map(bst => 
                    typeof bst === 'object' ? bst.id : bst
                  )
                  availableSystemTypes = systemTypes.filter(st => 
                    buildingSystemTypeIds.includes(st.id)
                  )
                }
                
                return (
                  <Form.Item
                    name="system_type_id"
                    label="Hệ thống"
                    rules={[{ required: true, message: 'Vui lòng chọn hệ thống' }]}
                  >
                    <Select
                      placeholder={
                        !buildingId 
                          ? "Vui lòng chọn công trình trước" 
                          : availableSystemTypes.length === 0 
                            ? "Công trình này chưa có hệ thống nào" 
                            : "Chọn hệ thống"
                      }
                      showSearch
                      filterOption={(input, option) =>
                        option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
                      }
                      disabled={!buildingId || availableSystemTypes.length === 0}
                      notFoundContent={
                        availableSystemTypes.length === 0 && buildingId
                          ? "Công trình này chưa có hệ thống nào"
                          : "Không tìm thấy"
                      }
                    >
                      {availableSystemTypes.map(systemType => (
                        <Select.Option key={systemType.id} value={systemType.id}>
                          {systemType.name}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                )
              }
              return null
            }}
          </Form.Item>

          {/* 4. Ngày thực hiện */}
          <Form.Item
            name="execution_date"
            label="Ngày thực hiện"
            rules={[{ required: true, message: 'Vui lòng chọn ngày thực hiện' }]}
          >
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>

          {/* 5. Ngày kết thúc */}
          <Form.Item
            name="end_date"
            label="Ngày kết thúc"
          >
            <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
          </Form.Item>

          <SundayOvertimeFields canEdit={canEditOvertime} />

          {/* 6. Leader */}
          <Form.Item
            name="leader"
            label="Leader"
            rules={[{ required: true, message: 'Vui lòng chọn leader' }]}
          >
            <Select placeholder="Chọn leader" showSearch filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }>
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name} ({user.username})
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          {/* 7. Nhân viên */}
          <Form.Item
            name="user_ids"
            label="Nhân viên"
            rules={[{ required: true, message: 'Vui lòng chọn ít nhất một nhân viên' }]}
          >
            <Select 
              mode="multiple" 
              placeholder="Chọn một hoặc nhiều nhân viên" 
              showSearch 
              filterOption={(input, option) =>
                option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
              }
            >
              {users.map((user) => (
                <Select.Option key={user.id} value={user.id}>
                  {user.full_name} ({user.username})
                </Select.Option>
              ))}
            </Select>
          </Form.Item>

          {/* 8. Mô tả */}
          <Form.Item 
            name="description" 
            label="Mô tả"
            rules={[{ required: true, message: 'Vui lòng nhập mô tả' }]}
          >
            <TextArea rows={3} placeholder="Mô tả nhiệm vụ..." />
          </Form.Item>

          {/* 9. Trạng thái */}
          <Form.Item name="status" label="Trạng thái" initialValue="pending">
            <Select>
              <Select.Option value="pending">Chờ xử lý</Select.Option>
              <Select.Option value="in_progress">Đang Thực Hiện</Select.Option>
              <Select.Option value="completed">Đã hoàn thành</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>

      {/* Work Log Modal */}
      <Modal
        title="Thêm nhật ký giao việc"
        open={workLogModalVisible}
        onCancel={() => {
          setWorkLogModalVisible(false)
          setSelectedTask(null)
        }}
        onOk={() => workLogForm.submit()}
        width={600}
      >
        <Form form={workLogForm} layout="vertical" onFinish={handleWorkLogSubmit}>
          <Form.Item name="personnel_task" hidden>
            <Input />
          </Form.Item>
          <Form.Item label="Nhiệm vụ">
            <Input 
              value={selectedTask ? `${selectedTask.building_name} - ${
                selectedTask.work_type === 'maintenance' ? 'Bảo trì' :
                selectedTask.work_type === 'incident' ? 'Sự cố' :
                selectedTask.work_type === 'construction' ? 'Thi công' : selectedTask.work_type
              }` : ''} 
              disabled 
            />
          </Form.Item>
          <Form.Item
            name="content"
            label="Nội dung nhật ký"
            rules={[{ required: true, message: 'Vui lòng nhập nội dung nhật ký' }]}
          >
            <TextArea rows={6} placeholder="Nhập nội dung nhật ký giao việc..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default Personnel
