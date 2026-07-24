import { Table, Space, Tag, Avatar, Typography, Empty } from 'antd'
import { UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../../hooks/useIsMobile'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography

const TerminatedTab = ({ employees }) => {
  const isMobile = useIsMobile()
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
      {isMobile ? (
        terminated.length === 0 ? (
          <Empty description="Không có nhân viên nghỉ việc" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="mnt-m-card-list">
            {terminated.map((r) => (
              <MaintenanceMobileCard key={r.id} borderColor="#ff7875">
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">
                    <Avatar icon={<UserOutlined />} style={{ background: '#ff7875', marginRight: 6 }} size="small" />
                    {r.full_name}
                  </span>
                  {r.department ? <Tag color="blue" style={{ margin: 0 }}>{r.department}</Tag> : null}
                </div>
                <div className="mnt-m-card-subtitle">
                  {r.employee_code || r.username || '—'}
                </div>
                <div className="mnt-m-card-meta">
                  <span>
                    Nghỉ: {r.termination_date ? dayjs(r.termination_date).format('DD/MM/YYYY') : '—'}
                  </span>
                  {r.termination_reason ? <span>{r.termination_reason}</span> : null}
                </div>
              </MaintenanceMobileCard>
            ))}
          </div>
        )
      ) : (
        <Table
          rowKey="id"
          dataSource={terminated}
          columns={columns}
          size="small"
          pagination={{ pageSize: 20, showTotal: t => `${t} nhân viên` }}
        />
      )}
    </div>
  )
}

export default TerminatedTab
