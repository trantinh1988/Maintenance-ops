import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  message,
  Select,
  Space,
  Typography,
} from 'antd'
import dayjs from 'dayjs'
import api from '../utils/api'
import taskApi from '../utils/taskApi'

export default function TaskCreateCentral() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [buildings, setBuildings] = useState([])
  const [systems, setSystems] = useState([])
  const [users, setUsers] = useState([])

  const [form] = Form.useForm()

  const systemOptions = useMemo(
    () =>
      systems.map((s) => ({
        value: s.id,
        label: s.name || s.code || `System #${s.id}`,
      })),
    [systems]
  )

  const systemIdToName = useMemo(() => {
    const m = new Map()
    systems.forEach((s) => m.set(s.id, s.name || s.code || String(s.id)))
    return m
  }, [systems])

  const buildingOptions = useMemo(
    () =>
      buildings.map((b) => ({
        value: b.id,
        label: b.name || `Building #${b.id}`,
      })),
    [buildings]
  )

  const userOptions = useMemo(
    () =>
      users.map((u) => ({
        value: u.id,
        label: u.full_name || u.username || `User #${u.id}`,
      })),
    [users]
  )

  const fetchAll = async () => {
    setLoading(true)
    try {
      const [bRes, sRes, uRes] = await Promise.allSettled([
        api.get('/buildings/', { params: { page: 1, page_size: 5000 } }),
        api.get('/system-types/'),
        api.get('/users/'),
      ])

      const bData = bRes.status === 'fulfilled' ? (bRes.value.data?.results || bRes.value.data || []) : []
      const sData = sRes.status === 'fulfilled' ? (sRes.value.data?.results || sRes.value.data || []) : []
      const uData = uRes.status === 'fulfilled' ? (uRes.value.data?.results || uRes.value.data || []) : []

      setBuildings(Array.isArray(bData) ? bData : [])
      setSystems(Array.isArray(sData) ? sData : [])
      setUsers(Array.isArray(uData) ? uData : [])
    } catch (e) {
      message.error('Không tải được danh sách dữ liệu để tạo Task')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAll()
  }, [])

  const taskTypeOptions = [
    { value: 'maintenance', label: 'maintenance' },
    { value: 'incident', label: 'incident' },
    { value: 'construction', label: 'construction' },
    { value: 'repair', label: 'repair' },
  ]

  const getRedirectPath = (taskType) => {
    if (taskType === 'maintenance') return '/maintenance'
    if (taskType === 'incident') return '/incidents'
    if (taskType === 'construction') return '/construction'
    if (taskType === 'repair') return '/repairs'
    return '/tasks'
  }

  const onSubmit = async (values) => {
    // Frontend validation fail-fast
    if (!values.system_ids || values.system_ids.length === 0) {
      message.error('Hệ thống không được rỗng')
      return
    }

    const st = values.start_time
    const et = values.end_time
    if (!st || !et) {
      message.error('Start time và End time là bắt buộc')
      return
    }
    if (et.isSame(st) || et.isBefore(st)) {
      message.error('end_time phải lớn hơn start_time')
      return
    }

    const payload = {
      title: values.title,
      description: values.description || null,
      task_type: values.task_type,
      building_id: values.building_id,
      system_ids: values.system_ids,
      system_names: (values.system_ids || []).map((id) => systemIdToName.get(id) || String(id)),
      start_time: st.toISOString(),
      end_time: et.toISOString(),
      assignee_id: values.assignee_id,
    }

    try {
      const idem = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : undefined
      const { data } = await taskApi.post('/tasks/v2', payload, {
        headers: idem ? { 'Idempotency-Key': idem } : undefined,
      })
      message.success('Đã tạo Task thành công')
      navigate(getRedirectPath(values.task_type))
    } catch (e) {
      message.error(e?.response?.data?.detail || e.message || 'Tạo Task thất bại')
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 920 }}>
      <Card title="Tạo Task (Trung tâm)">
        {loading && <Alert type="info" message="Đang tải dữ liệu..." style={{ marginBottom: 16 }} />}

        <Form
          form={form}
          layout="vertical"
          onFinish={onSubmit}
          disabled={loading}
          initialValues={{ task_type: 'maintenance' }}
        >
          <Form.Item
            label="Tên Task"
            name="title"
            rules={[{ required: true, message: 'Vui lòng nhập title' }]}
          >
            <Input placeholder="Ví dụ: Bảo trì Camera đợt tháng..." />
          </Form.Item>

          <Form.Item label="Mô tả" name="description">
            <Input.TextArea rows={3} placeholder="Nội dung chi tiết (tuỳ chọn)" />
          </Form.Item>

          <Form.Item
            label="Công trình"
            name="building_id"
            rules={[{ required: true, message: 'Vui lòng chọn building' }]}
          >
            <Select options={buildingOptions} placeholder="Chọn công trình" showSearch optionFilterProp="label" />
          </Form.Item>

          <Form.Item
            label="Hệ thống (multi-select)"
            name="system_ids"
            rules={[{ required: true, message: 'Hệ thống không được rỗng' }]}
          >
            <Select
              mode="multiple"
              options={systemOptions}
              placeholder="Chọn 1 hoặc nhiều hệ"
              showSearch
              optionFilterProp="label"
              onChange={(vals, optionList) => {
                // system_names được tính lại ở onSubmit để đảm bảo nhất quán.
                void vals
                void optionList
              }}
            />
          </Form.Item>

          <Form.Item
            label="Loại công việc"
            name="task_type"
            rules={[{ required: true, message: 'Vui lòng chọn task_type' }]}
          >
            <Select options={taskTypeOptions} />
          </Form.Item>

          <Form.Item
            label="Người thực hiện"
            name="assignee_id"
            rules={[{ required: true, message: 'Vui lòng chọn assignee' }]}
          >
            <Select options={userOptions} placeholder="Chọn người" showSearch optionFilterProp="label" />
          </Form.Item>

          <Space style={{ display: 'flex', width: '100%', gap: 16, justifyContent: 'space-between' }}>
            <Form.Item
              style={{ flex: 1 }}
              label="Start time"
              name="start_time"
              rules={[{ required: true, message: 'Start time là bắt buộc' }]}
            >
              <DatePicker showTime style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              style={{ flex: 1 }}
              label="End time"
              name="end_time"
              rules={[{ required: true, message: 'End time là bắt buộc' }]}
            >
              <DatePicker showTime style={{ width: '100%' }} />
            </Form.Item>
          </Space>

          <div style={{ marginTop: 18 }}>
            <Button type="primary" htmlType="submit" block>
              Tạo Task & gửi Telegram
            </Button>
          </div>

          <Typography.Text type="secondary">
            Task trung tâm: hệ thống sẽ tạo record module tương ứng trong Django và Task service lưu task để Telegram worker gửi đúng người.
          </Typography.Text>
        </Form>
      </Card>
    </div>
  )
}

