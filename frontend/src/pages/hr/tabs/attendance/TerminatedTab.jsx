import { Table, Space, Tag, Avatar, Typography } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

const { Text } = Typography

const TerminatedTab = ({ employees }) => {
  const terminated = employees.filter(e => e.is_terminated)
  const columns = [
    { title: 'STT', key: 'stt', width: 52, align: 'center', render: (_, __, i) => i + 1 },
    {
      title: 'Nhân viên', key: 'emp', width: 220,
      render: (_, r) => (
        <Space>
          <Avatar icon={<UserOutlined />} style={{ background: '#ff7875' }} size="small" />
          <div>
            <div style={{ fontWeight: 600 }}>{r.full_name}</div>
            <Text type="secondary" style={{ fontSize: 11 }}>{r.employee_code || r.username}</Text>
          </div>
        </Space>
      ),
    },
    { title: 'Phòng ban', dataIndex: 'department', key: 'dept', render: t => t ? <Tag color="blue">{t}</Tag> : '-' },
    {
      title: 'Ngày nghỉ việc', dataIndex: 'termination_date', key: 'term_date', width: 130,
      render: d => d ? dayjs(d).format('DD/MM/YYYY') : '-',
    },
    {
      title: 'Lý do', dataIndex: 'termination_reason', key: 'reason',
      render: t => <Text ellipsis style={{ maxWidth: 280 }}>{t || '-'}</Text>,
    },
  ]

  return (
    <div>
      <div style={{ marginBottom: 8 }}>
        <Text type="secondary">Danh sách nhân viên đã nghỉ việc — chỉ xem, không thêm mới tại đây.</Text>
      </div>
      <Table
        rowKey="id"
        dataSource={terminated}
        columns={columns}
        size="small"
        pagination={{ pageSize: 20, showTotal: t => `${t} nhân viên` }}
      />
    </div>
  )
}

export default TerminatedTab
