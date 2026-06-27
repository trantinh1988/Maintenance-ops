import { Modal, Descriptions, Table, Tag, Typography } from 'antd'

const { Text } = Typography

const SchedulePreviewModal = ({ open, preview, onConfirm, onCancel, loading }) => {
  const summary = preview?.impact_summary || {}
  const changes = preview?.changes || []

  const columns = [
    { title: 'Loại', dataIndex: 'entity_type', width: 72 },
    { title: 'Tên', dataIndex: 'name', ellipsis: true },
    { title: 'Trường', dataIndex: 'field', width: 100 },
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
    <Modal
      title="Xem trước thay đổi lịch (Auto Schedule)"
      open={open}
      onOk={onConfirm}
      onCancel={onCancel}
      okText="Áp dụng"
      cancelText="Hủy"
      width={820}
      confirmLoading={loading}
      destroyOnClose
    >
      <Descriptions size="small" column={2} bordered style={{ marginBottom: 16 }}>
        <Descriptions.Item label="Task ảnh hưởng">{summary.tasks_affected ?? 0}</Descriptions.Item>
        <Descriptions.Item label="Phase ảnh hưởng">{summary.phases_affected ?? 0}</Descriptions.Item>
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
          scroll={{ y: 280 }}
        />
      )}
    </Modal>
  )
}

export default SchedulePreviewModal
