import { Badge, Button, Empty, Table, Tooltip, Typography } from 'antd'
import { HistoryOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import { STAFF_STATS_SOURCES } from './constants'
import { GRADE_TONE, fmtKpi, kpiBreakdownLines } from './kpiModel'

const { Text } = Typography

// Tô màu tỉ lệ: ≥ 90% xanh lá · ≥ 60% bình thường · < 60% cam
const rateTone = (pct) => (pct == null ? 'neutral' : pct >= 90 ? 'good' : pct >= 60 ? 'neutral' : 'low')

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
            backgroundColor: count ? '#d48806' : 'var(--c-bg-d9d9d9)',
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
            backgroundColor: count ? '#237804' : 'var(--c-bg-d9d9d9)',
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
      title: <Tooltip title="Ngày có việc trong khoảng lọc — mỗi ngày tối đa 1 (ca sáng / chiều 0,5), nhiều việc cùng ngày không cộng dồn">Ngày PC</Tooltip>,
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
      title: <Tooltip title="Công TH / chuẩn (1 công × ngày công khả dụng), dòng dưới: công PT (điều phối đội). Mỗi việc = số ngày làm (tối thiểu 1 ca = 0,5) × hệ số. Bằng tổng các thẻ trong Chi tiết">Công TH · PT</Tooltip>,
      key: 'output_points',
      width: 110,
      align: 'center',
      sorter: (a, b) => (a.kpi_detail?.output_points || 0) - (b.kpi_detail?.output_points || 0),
      render: (_, row) => {
        const d = row.kpi_detail
        if (!d) return '—'
        return (
          <span className="sas-cong">
            <span className={`sas-rate is-${rateTone(d.output_rate)}`}>
              {d.worker_points}<Text type="secondary">/{d.output_target}</Text>
            </span>
            {d.lead_points > 0 && <span className="sas-cong-lead">+{d.lead_points} PT</span>}
          </span>
        )
      },
    },
    {
      title: <Tooltip title="Phiếu / Công việc có hạn trong kỳ (tới hôm nay) đã xong / tổng. Dự án tính theo hạn của từng Công việc; điểm dùng tỉ lệ theo ngày công">Hoàn thành</Tooltip>,
      key: 'completion',
      width: 100,
      align: 'center',
      render: (_, row) => {
        const d = row.kpi_detail
        if (!d || !d.due_total) return <Text type="secondary">—</Text>
        return (
          <Tooltip title={`${d.completion_rate}% theo ngày công`}>
            <span className={`sas-rate is-${rateTone(d.completion_rate)}`}>{d.due_done}/{d.due_total}</span>
          </Tooltip>
        )
      },
    },
    {
      title: 'KPI',
      dataIndex: 'kpi_score',
      key: 'kpi_score',
      width: 120,
      align: 'center',
      sorter: (a, b) => (a.kpi_score ?? -1) - (b.kpi_score ?? -1),
      defaultSortOrder: 'descend',
      render: (score, row) => (
        <Tooltip
          title={(
            <div className="sas-kpi-tip">
              {kpiBreakdownLines(row.kpi_detail).map((line) => <div key={line}>{line}</div>)}
            </div>
          )}
        >
          <span className="sas-kpi-cell">
            <Text strong>{fmtKpi(score)}</Text>
            {row.kpi_grade && <StatusTag tone={GRADE_TONE[row.kpi_grade]}>{row.kpi_grade}</StatusTag>}
          </span>
        </Tooltip>
      ),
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
      scroll={{ x: isMobile ? 1360 : 1500 }}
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
