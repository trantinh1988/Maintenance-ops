import { Badge, Button, Empty, Table, Typography } from 'antd'
import { HistoryOutlined } from '@ant-design/icons'
import { STAFF_STATS_SOURCE_LABELS } from './constants'

const { Text } = Typography

function formatSourceBreakdown(bySource = {}) {
  const parts = Object.entries(bySource)
    .filter(([, count]) => Number(count) > 0)
    .map(([key, count]) => `${STAFF_STATS_SOURCE_LABELS[key] || key}: ${count}`)
  return parts.length ? parts.join(' | ') : '—'
}

export default function StaffAssignSummaryTable({
  employees = [],
  loading = false,
  onOpenLead,
  onOpenWorker,
  onOpenTimeline,
  isMobile = false,
}) {
  const columns = [
    {
      title: 'Nhân viên',
      key: 'employee',
      fixed: isMobile ? undefined : 'left',
      width: isMobile ? 260 : 360,
      render: (_, row) => (
        <div className="sas-emp-cell">
          <div className="sas-emp-name" title={[row.employee_code, row.full_name].filter(Boolean).join(' ')}>
            {row.employee_code ? (
              <Text type="secondary" style={{ marginRight: 6, flexShrink: 0 }}>{row.employee_code}</Text>
            ) : null}
            <Text strong style={{ whiteSpace: 'nowrap' }}>{row.full_name}</Text>
          </div>
        </div>
      ),
    },
    {
      title: 'CV Phụ trách',
      dataIndex: 'lead_count',
      key: 'lead_count',
      width: 120,
      align: 'center',
      sorter: (a, b) => (a.lead_count || 0) - (b.lead_count || 0),
      render: (count, row) => (
        <Badge
          count={count || 0}
          showZero
          overflowCount={9999}
          style={{
            backgroundColor: count ? '#d48806' : '#d9d9d9',
            cursor: count ? 'pointer' : 'default',
          }}
          onClick={() => {
            if (count) onOpenLead?.(row)
          }}
        />
      ),
    },
    {
      title: 'CV Thực hiện',
      dataIndex: 'worker_count',
      key: 'worker_count',
      width: 120,
      align: 'center',
      sorter: (a, b) => (a.worker_count || 0) - (b.worker_count || 0),
      render: (count, row) => (
        <Badge
          count={count || 0}
          showZero
          overflowCount={9999}
          style={{
            backgroundColor: count ? '#237804' : '#d9d9d9',
            cursor: count ? 'pointer' : 'default',
          }}
          onClick={() => {
            if (count) onOpenWorker?.(row)
          }}
        />
      ),
    },
    {
      title: 'Theo nguồn',
      key: 'by_source',
      render: (_, row) => (
        <Text style={{ fontSize: 13 }}>{formatSourceBreakdown(row.by_source)}</Text>
      ),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: isMobile ? 120 : 180,
      fixed: isMobile ? undefined : 'right',
      render: (_, row) => (
        <Button
          type="link"
          size="small"
          icon={<HistoryOutlined />}
          onClick={() => onOpenTimeline?.(row)}
        >
          {isMobile ? 'Nhật ký' : 'Xem chi tiết nhật ký'}
        </Button>
      ),
    },
  ]

  return (
    <Table
      className="sas-summary-table"
      rowKey="user_id"
      columns={columns}
      dataSource={employees}
      loading={loading}
      size="small"
      pagination={{
        pageSize: 20,
        showSizeChanger: true,
        showTotal: (total) => `${total} nhân viên`,
      }}
      scroll={{ x: isMobile ? 900 : 1120 }}
      locale={{
        emptyText: (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Không có dữ liệu phân công trong khoảng đã chọn"
          />
        ),
      }}
    />
  )
}
