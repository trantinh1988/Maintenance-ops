import { useEffect, useState, useCallback } from 'react'
import { Card, Table, Tag, Typography, Select, message, Button, Space, Alert } from 'antd'
import { ReloadOutlined, HeartOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import taskApi from '../utils/taskApi'

const typeLabels = {
  maintenance: 'Bảo trì',
  repair: 'Sửa chữa',
  incident: 'Sự cố',
}

export default function Tasks() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [dlq, setDlq] = useState({ unresolved_count: 0, recent: [] })

  const loadDlq = useCallback(async () => {
    try {
      const { data } = await taskApi.get('/dlq/summary', { params: { limit: 20 } })
      setDlq(
        data && typeof data.unresolved_count === 'number'
          ? data
          : { unresolved_count: 0, recent: [] }
      )
    } catch {
      setDlq({ unresolved_count: 0, recent: [] })
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await taskApi.get('/tasks', { params: { limit: 200 } })
      setRows(Array.isArray(data) ? data : [])
    } catch (e) {
      const detail = e.response?.data?.detail || e.message
      message.error(`Không tải được Task: ${detail}`)
      setRows([])
    } finally {
      try {
        await loadDlq()
      } catch {
        /* DLQ tùy chọn — không chặn trang */
      }
      setLoading(false)
    }
  }, [loadDlq])

  useEffect(() => {
    load()
  }, [load])

  const onStatusChange = async (record, next) => {
    try {
      await taskApi.patch(`/tasks/${record.id}`, { status: next })
      message.success('Đã cập nhật trạng thái')
      load()
    } catch (e) {
      const detail = e.response?.data?.detail || e.message
      message.error(detail)
    }
  }

  const resolveDlq = async (dlqId) => {
    try {
      await taskApi.patch(`/dlq/${dlqId}/resolve`)
      message.success('Đã đánh dấu xử lý DLQ')
      loadDlq()
    } catch (e) {
      message.error(e.response?.data?.detail || e.message)
    }
  }

  const columns = [
    { title: 'ID', dataIndex: 'id', width: 70 },
    { title: 'Tiêu đề', dataIndex: 'title', ellipsis: true },
    {
      title: 'Loại',
      dataIndex: 'task_type',
      width: 110,
      render: (t) => typeLabels[t] || t,
    },
    {
      title: 'Công trình',
      key: 'b',
      width: 160,
      ellipsis: true,
      render: (_, r) => r.building_display || (r.building_id != null ? `#${r.building_id}` : '—'),
    },
    {
      title: 'Người',
      key: 'a',
      width: 140,
      ellipsis: true,
      render: (_, r) => r.assignee_display || (r.assignee_id != null ? `#${r.assignee_id}` : '—'),
    },
    {
      title: 'Thử TG',
      dataIndex: 'telegram_try_count',
      width: 72,
      render: (n) => (n != null ? n : 0),
    },
    {
      title: 'Đã nhắc',
      dataIndex: 'reminder_sent_at',
      width: 140,
      render: (v) => (v ? dayjs(v).format('DD/MM HH:mm') : '—'),
    },
    {
      title: 'Deadline',
      dataIndex: 'due_time',
      width: 170,
      render: (v) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—'),
    },
    {
      title: 'Nguồn',
      key: 'src',
      width: 120,
      render: (_, r) => `${r.source || ''} #${r.source_id ?? '—'}`,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 150,
      render: (s, record) => (
        <Select
          size="small"
          value={s}
          style={{ width: 130 }}
          onChange={(v) => onStatusChange(record, v)}
          options={[
            { value: 'pending', label: 'Chờ xử lý' },
            { value: 'in_progress', label: 'Đang làm' },
            { value: 'done', label: 'Hoàn thành' },
          ]}
        />
      ),
    },
    {
      title: 'Telegram',
      key: 'tg',
      width: 100,
      render: (_, r) =>
        r.telegram_sent_at ? (
          <Tag color="green">Đã gửi</Tag>
        ) : r.telegram_last_error ? (
          <Tag color="red" title={r.telegram_last_error}>
            Lỗi
          </Tag>
        ) : (
          <Tag>—</Tag>
        ),
    },
  ]

  const dlqColumns = [
    { title: 'DLQ', dataIndex: 'id', width: 60 },
    { title: 'Task', dataIndex: 'task_id', width: 70 },
    { title: 'Tiêu đề', dataIndex: 'task_title', ellipsis: true },
    { title: 'Lỗi', dataIndex: 'error_message', ellipsis: true },
    {
      title: 'Thời điểm',
      dataIndex: 'created_at',
      width: 160,
      render: (v) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—'),
    },
    {
      title: '',
      key: 'act',
      width: 120,
      render: (_, r) => (
        <Button type="link" size="small" onClick={() => resolveDlq(r.id)}>
          Đã xử lý
        </Button>
      ),
    },
  ]

  return (
    <div style={{ padding: 24 }}>
      {dlq.unresolved_count > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={`Hàng đợi lỗi (DLQ): ${dlq.unresolved_count} bản ghi chưa xử lý`}
        />
      )}

      <Card
        title={
          <Space>
            <Typography.Title level={4} style={{ margin: 0 }}>
              Task công việc (Telegram queue)
            </Typography.Title>
            <Tag color="blue">Microservice</Tag>
          </Space>
        }
        extra={
          <Space>
            <Button onClick={() => navigate('/tasks/create')}>Tạo Task</Button>
            <Button icon={<HeartOutlined />} onClick={() => navigate('/tasks/health')}>
              Sức khỏe dịch vụ
            </Button>
            <Button icon={<ReloadOutlined />} onClick={load}>
              Làm mới
            </Button>
          </Space>
        }
      >
        <Typography.Paragraph type="secondary">
          Danh sách đồng bộ từ Maintenance-ops (kế hoạch bảo trì, sự cố, sửa chữa). Tạo task{' '}
          <strong>idempotent</strong> theo (source, task_type, source_id). Thông báo Telegram hiển thị tên công trình /
          người khi Django gửi kèm. Metrics Prometheus: <code>/metrics</code> (mạng nội bộ).
        </Typography.Paragraph>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={rows}
          columns={columns}
          pagination={{ pageSize: 20, showSizeChanger: true }}
          scroll={{ x: 1280 }}
        />
      </Card>

      {dlq.recent && dlq.recent.length > 0 && (
        <Card title="Lỗi gửi Telegram (DLQ — sau hết retry)" style={{ marginTop: 24 }}>
          <Typography.Paragraph type="secondary">
            Đánh dấu &quot;Đã xử lý&quot; khi đã kiểm tra Telegram hoặc cấu hình bot. Không ảnh hưởng dữ liệu Django.
          </Typography.Paragraph>
          <Table
            rowKey="id"
            size="small"
            dataSource={dlq.recent}
            columns={dlqColumns}
            pagination={false}
          />
        </Card>
      )}
    </div>
  )
}
