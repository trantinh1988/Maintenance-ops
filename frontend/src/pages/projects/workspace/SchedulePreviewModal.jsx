import { Button, Drawer, Descriptions, Space, Table, Tag, Typography } from 'antd'

const { Text } = Typography

const ENTITY_LABELS = {
  task: 'Công việc',
  phase: 'Giai đoạn',
  item: 'Hạng mục',
  project: 'Dự án',
  subtask: 'Công việc con',
}

const FIELD_LABELS = {
  start_date: 'Ngày bắt đầu',
  due_date: 'Ngày kết thúc',
  planned_end_date: 'Ngày kết thúc KH',
  finish_date: 'Ngày kết thúc',
  duration_days: 'Số ngày',
  progress_percent: 'Tiến độ %',
}

const labelEntity = (v) => ENTITY_LABELS[v] || v || '—'
const labelField = (v) => FIELD_LABELS[v] || v || '—'

const SchedulePreviewModal = ({ open, preview, onConfirm, onCancel, loading }) => {
  const summary = preview?.impact_summary || {}
  const changes = preview?.changes || []

  const columns = [
    {
      title: 'Loại',
      dataIndex: 'entity_type',
      width: 100,
      render: (v) => labelEntity(v),
    },
    { title: 'Tên', dataIndex: 'name', ellipsis: true },
    {
      title: 'Trường',
      dataIndex: 'field',
      width: 130,
      render: (v) => labelField(v),
    },
    { title: 'Cũ', dataIndex: 'old_value', width: 100, render: (v) => v || '—' },
    { title: 'Mới', dataIndex: 'new_value', width: 100, render: (v) => v || '—' },
    {
      title: 'Dịch',
      dataIndex: 'shift_days',
      width: 56,
      align: 'center',
      render: (v) => (v ? `${v > 0 ? '+' : ''}${v}` : '—'),
    },
  ]

  return (
    <Drawer
      title="Xem trước thay đổi lịch tự động"
      open={open}
      onClose={loading ? undefined : onCancel}
      width={typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches ? '100%' : 820}
      destroyOnClose
      footer={
        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onCancel} disabled={loading}>
            Hủy
          </Button>
          <Button type="primary" onClick={onConfirm} loading={loading}>
            Áp dụng
          </Button>
        </Space>
      }
    >
      <Descriptions size="small" column={2} bordered style={{ marginBottom: 16 }}>
        <Descriptions.Item label="Công việc ảnh hưởng">{summary.tasks_affected ?? 0}</Descriptions.Item>
        <Descriptions.Item label="Giai đoạn ảnh hưởng">{summary.phases_affected ?? 0}</Descriptions.Item>
        <Descriptions.Item label="Hạng mục ảnh hưởng">{summary.items_affected ?? 0}</Descriptions.Item>
        <Descriptions.Item label="Tổng ngày dịch">{summary.total_shift_days ?? 0}</Descriptions.Item>
        <Descriptions.Item label="KT dự án (cũ)">{summary.project_end_old || '—'}</Descriptions.Item>
        <Descriptions.Item label="KT dự án (mới)">
          <Text type={summary.project_end_delta_days > 0 ? 'danger' : undefined}>
            {summary.project_end_new || '—'}
            {summary.project_end_delta_days
              ? ` (${summary.project_end_delta_days > 0 ? '+' : ''}${summary.project_end_delta_days} ngày)`
              : ''}
          </Text>
        </Descriptions.Item>
      </Descriptions>

      {changes.length === 0 ? (
        <Tag>Không có thay đổi phụ thuộc</Tag>
      ) : (
        <Table
          size="small"
          rowKey={(r, i) => `${r.entity_type}-${r.entity_id}-${r.field}-${i}`}
          columns={columns}
          dataSource={changes}
          pagination={false}
          scroll={{ y: 'calc(100vh - 320px)' }}
        />
      )}
    </Drawer>
  )
}

export default SchedulePreviewModal
