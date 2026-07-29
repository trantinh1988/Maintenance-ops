import { Badge, Button, Empty, Table, Typography } from 'antd'
import { HistoryOutlined } from '@ant-design/icons'
import { STAFF_STATS_SOURCES } from './constants'

const { Text } = Typography

const SOURCE_COL_SHORT = {
  project: 'Dự án',
  construction: 'HM nhỏ',
  repair: 'Sửa chữa',
  incident: 'Sự cố',
  maintenance: 'Bảo trì',
}

function SourceColumnsHeader() {
  return (
    <div className="sas-source-cols sas-source-cols--head" role="row">
      {STAFF_STATS_SOURCES.map(({ value, label }) => (
        <div key={value} className="sas-source-cols__cell" title={label}>
          {SOURCE_COL_SHORT[value] || label}
        </div>
      ))}
    </div>
  )
}

function SourceColumnsCell({ row, onOpenSource }) {
  return (
    <div className="sas-source-cols" role="row">
      {STAFF_STATS_SOURCES.map(({ value, label }) => {
        const count = Number(row.by_source?.[value] || 0)
        if (!count) {
          return (
            <div key={value} className="sas-source-cols__cell is-empty" title={`${label}: 0`}>
              —
            </div>
          )
        }
        return (
          <button
            key={value}
            type="button"
            className="sas-source-cols__cell is-link"
            title={`Xem chi tiết ${label}: ${count}`}
            onClick={(e) => {
              e.stopPropagation()
              onOpenSource?.(row, value)
            }}
          >
            {count}
          </button>
        )
      })}
    </div>
  )
}

export default function StaffAssignSummaryTable({
  employees = [],
  loading = false,
  onOpenLead,
  onOpenWorker,
  onOpenSource,
  onOpenTimeline,
  isMobile = false,
}) {
  const columns = [
    {
      title: 'Nhân viên',
      key: 'employee',
      fixed: isMobile ? undefined : 'left',
      width: isMobile ? 220 : 300,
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
      width: 100,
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
      width: 100,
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
      title: <SourceColumnsHeader />,
      key: 'by_source',
      width: 380,
      className: 'sas-source-cols-th',
      onHeaderCell: () => ({ className: 'sas-source-cols-th' }),
      onCell: () => ({ className: 'sas-source-cols-th' }),
      render: (_, row) => (
        <SourceColumnsCell row={row} onOpenSource={onOpenSource} />
      ),
    },
    {
      title: 'Ngày PC',
      dataIndex: 'assigned_days',
      key: 'assigned_days',
      width: 90,
      align: 'center',
      sorter: (a, b) => (Number(a.assigned_days) || 0) - (Number(b.assigned_days) || 0),
      render: (days) => {
        const value = Number(days) || 0
        return value ? value.toFixed(1) : '—'
      },
    },
    {
      title: 'Điểm KPI',
      dataIndex: 'kpi_score',
      key: 'kpi_score',
      width: 100,
      align: 'center',
      sorter: (a, b) => (Number(a.kpi_score) || 0) - (Number(b.kpi_score) || 0),
      defaultSortOrder: 'descend',
      render: (score) => {
        const value = Number(score) || 0
        return (
          <Text strong style={{ color: value ? '#1677ff' : undefined }}>
            {value.toFixed(2)}
          </Text>
        )
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: isMobile ? 100 : 160,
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
      scroll={{ x: isMobile ? 1150 : 1290 }}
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
