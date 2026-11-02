import { useMemo, useState } from 'react'
import { Empty, Segmented, Table, Typography } from 'antd'
import dayjs from 'dayjs'
import useIsMobile from '../../../../hooks/useIsMobile'
import { PageToolbar } from '../../../../components/ui'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import '../../../Maintenance/maintenance.css'

const { Text } = Typography

/**
 * Nhân viên đã nghỉ việc — chỉ xem (xác nhận / khôi phục ở trang Nhân viên).
 * Mặc định lọc người nghỉ trong tháng đang xem; từ ngày nghỉ, bảng công để trống.
 */
const TerminatedTab = ({ employees, year, month }) => {
  const isMobile = useIsMobile()
  const [scope, setScope] = useState('month')

  const terminated = useMemo(() => (employees || [])
    .filter((e) => e.is_terminated)
    .sort((a, b) => (b.termination_date || '').localeCompare(a.termination_date || '')), [employees])
  const inMonth = terminated.filter((e) => {
    const d = e.termination_date ? dayjs(e.termination_date) : null
    return d && d.year() === year && d.month() + 1 === month
  })
  const rows = scope === 'month' ? inMonth : terminated

  const columns = [
    {
      title: 'Nhân viên',
      key: 'emp',
      render: (_, r) => (
        <div>
          <b>{r.full_name}</b>
          <div><Text type="secondary" style={{ fontSize: 12 }}>{r.employee_code || r.username}</Text></div>
        </div>
      ),
    },
    { title: 'Phòng ban', dataIndex: 'department', key: 'dept', width: 160, render: (t) => t || '—' },
    {
      title: 'Ngày nghỉ việc',
      dataIndex: 'termination_date',
      key: 'term_date',
      width: 140,
      render: (d) => (d ? dayjs(d).format('DD/MM/YYYY') : '—'),
    },
    { title: 'Lý do', dataIndex: 'termination_reason', key: 'reason', ellipsis: true, render: (t) => t || '—' },
  ]

  return (
    <>
      <PageToolbar
        left={(
          <Segmented
            value={scope}
            onChange={setScope}
            options={[
              { label: `Tháng ${month}/${year} (${inMonth.length})`, value: 'month' },
              { label: `Tất cả (${terminated.length})`, value: 'all' },
            ]}
          />
        )}
        right={!isMobile && <Text type="secondary">Xác nhận / khôi phục nghỉ việc ở trang Nhân viên</Text>}
      />
      {isMobile ? (
        rows.length === 0 ? (
          <Empty description="Không có nhân viên nghỉ việc" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <div className="mnt-m-card-list">
            {rows.map((r) => (
              <MaintenanceMobileCard key={r.id}>
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">{r.full_name}</span>
                  <Text type="secondary">{r.termination_date ? dayjs(r.termination_date).format('DD/MM/YYYY') : '—'}</Text>
                </div>
                <div className="mnt-m-card-subtitle">{r.employee_code || r.username || '—'} · {r.department || '—'}</div>
                {r.termination_reason ? <div className="mnt-m-card-meta"><span>{r.termination_reason}</span></div> : null}
              </MaintenanceMobileCard>
            ))}
          </div>
        )
      ) : (
        <Table
          rowKey="id"
          dataSource={rows}
          columns={columns}
          size="small"
          pagination={{ pageSize: 20, showTotal: (t) => `${t} người`, hideOnSinglePage: true }}
          locale={{ emptyText: <Empty description="Không có nhân viên nghỉ việc" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        />
      )}
    </>
  )
}

export default TerminatedTab
