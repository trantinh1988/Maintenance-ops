import { Badge, Button, Empty, Table, Tooltip, Typography } from 'antd'
import { HistoryOutlined } from '@ant-design/icons'
import { StatusTag } from '../../../components/ui'
import { STAFF_STATS_SOURCES } from './constants'
import {
  GRADE_TONE, attendanceFigure, fmtKpi, kpiBreakdownLines, otOverLimitText, progressFigure, rateTone,
} from './kpiModel'

const { Text } = Typography

const fmtNum = (v) => {
  const n = Math.round((Number(v) || 0) * 100) / 100
  return String(n).replace('.', ',')
}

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
      title: 'Số việc',
      key: 'counts',
      children: [
        {
          title: <Tooltip title="Việc mình là Người phụ trách (chịu trách nhiệm chính). Bấm số để xem">Phụ trách</Tooltip>,
          dataIndex: 'lead_count',
          key: 'lead_count',
          width: 90,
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
          title: <Tooltip title="Việc mình có tên trên lưới phân công. Bấm số để xem">Thực hiện</Tooltip>,
          dataIndex: 'worker_count',
          key: 'worker_count',
          width: 90,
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
      ],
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
      title: <Tooltip title="Có mặt / phải có mặt (ngày). Phải có mặt theo bảng công (trừ lễ, nghỉ phép), có mặt theo ca trên lưới phân công. Dòng dưới: ngày vắng hoặc ngày không có việc">Chuyên cần</Tooltip>,
      key: 'attendance',
      width: 110,
      align: 'center',
      sorter: (a, b) => (a.kpi_detail?.attendance ?? -1) - (b.kpi_detail?.attendance ?? -1),
      render: (_, row) => {
        const d = row.kpi_detail
        if (!d) return '—'
        const absent = Number(d.absent_days) || 0
        const idle = Number(d.idle_days) || 0
        const hasDaily = d.attendance_need != null
        return (
          <Tooltip title={attendanceFigure(d)}>
            <span className="sas-cong">
              <span className={`sas-rate is-${rateTone(d.attendance)}`}>
                {hasDaily
                  ? `${fmtNum(d.attendance_present)}/${fmtNum(d.attendance_need)}`
                  : `${d.attendance ?? '—'}%`}
              </span>
              <span className="sas-cong-sub">
                {absent ? <span className="sas-absent">vắng {fmtNum(absent)}</span> : null}
                {!absent && idle ? <span className="sas-absent">{fmtNum(idle)} ngày không việc</span> : null}
                {!absent && !idle ? `${d.attendance ?? '—'}%` : null}
              </span>
            </span>
          </Tooltip>
        )
      },
    },
    {
      title: <Tooltip title="Công làm / chuẩn (1 công mỗi ngày phải đi làm). Dòng dưới: công phụ trách (điều phối đội). Bằng tổng các việc trong Chi tiết KPI">Công làm</Tooltip>,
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
              {fmtNum(d.worker_points)}<Text type="secondary">/{fmtNum(d.output_target)}</Text>
            </span>
            {d.lead_points > 0 && <span className="sas-cong-lead">+{fmtNum(d.lead_points)} phụ trách</span>}
          </span>
        )
      },
    },
    {
      title: <Tooltip title="Việc đến hạn trong kỳ xong đúng kế hoạch / tổng. Việc có kế hoạch gốc chấm theo mức trễ; rê chuột vào số để xem sớm / trễ">Tiến độ</Tooltip>,
      key: 'completion',
      width: 90,
      align: 'center',
      render: (_, row) => {
        const d = row.kpi_detail
        if (!d || !d.due_total) return <Text type="secondary">—</Text>
        return (
          <Tooltip title={progressFigure(d)}>
            <span className={`sas-rate is-${rateTone(d.completion_rate)}`}>{d.due_done}/{d.due_total}</span>
          </Tooltip>
        )
      },
    },
    {
      title: <Tooltip title="Giờ OT đã duyệt trên Bảng OT. OT đột xuất tính 1,5; có kế hoạch tính 1 — điểm cộng tối đa +10">Tăng ca</Tooltip>,
      key: 'ot',
      width: 90,
      align: 'center',
      sorter: (a, b) => (a.kpi_detail?.ot_hours || 0) - (b.kpi_detail?.ot_hours || 0),
      render: (_, row) => {
        const d = row.kpi_detail
        if (!d || !d.ot_hours) return <Text type="secondary">—</Text>
        const over = otOverLimitText(d)
        return (
          <Tooltip title={over ? `Vượt trần 40 giờ OT/tháng — ${over}` : null}>
            <span className="sas-cong">
              <span className={`sas-rate${over ? ' is-low' : ''}`}>{fmtNum(d.ot_hours)} giờ{over ? ' ⚠' : ''}</span>
              {d.ot_urgent_hours ? <span className="sas-cong-sub">đột xuất {fmtNum(d.ot_urgent_hours)}</span> : null}
              {d.parts?.ot ? <span className="sas-cong-lead">+{d.parts.ot} điểm</span> : null}
            </span>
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
      render: (score, row) => (row.kpi_group === 'manager' ? (
        <Tooltip title="Quản lý — không chấm điểm, không xếp loại, không tính vào KPI trung bình">
          <span><StatusTag tone="neutral">Quản lý</StatusTag></span>
        </Tooltip>
      ) : (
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
      )),
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 120,
      fixed: isMobile ? undefined : 'right',
      render: (_, row) => (
        <Button
          type="link"
          size="small"
          icon={<HistoryOutlined />}
          onClick={() => onOpenTimeline?.(row)}
        >
          Chi tiết KPI
        </Button>
      ),
    },
  ]

  return (
    <Table
      className="sas-summary-table"
      rowKey="user_id"
      rowClassName={(row) => (row.kpi_group === 'manager' ? 'sas-row-manager' : '')}
      columns={columns}
      dataSource={employees}
      loading={loading}
      size="small"
      pagination={{
        pageSize: 20,
        showSizeChanger: true,
        showTotal: (total) => `${total} nhân viên`,
      }}
      scroll={{ x: isMobile ? 1400 : 1500 }}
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
