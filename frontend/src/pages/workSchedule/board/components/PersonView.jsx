import { useMemo } from 'react'
import { Table, Tooltip } from 'antd'
import { dayColClass, DayLabel, todayKey } from '../../../assignments/components/staffingGridParts'
import { fmtHours, SHIFT_SHORT, SHIFT_TEXT } from '../boardModel'

const LEAVE_TEXT = { full: 'Nghỉ phép', half: 'Nghỉ phép nửa buổi' }

const cellTip = (cell, showOt) => [
  cell.leave ? LEAVE_TEXT[cell.leave] : null,
  cell.jobs ? `${cell.jobs} việc${cell.lead_only ? (cell.ot_only ? ' (chỉ Tăng ca)' : ' (phụ trách)') : cell.shift ? ` — ca ${SHIFT_TEXT[cell.shift]}` : ''}` : null,
  showOt && cell.ot_hours ? `OT ${fmtHours(cell.ot_hours)} giờ` : null,
  cell.jobs ? 'Bấm để xem việc ngày này' : null,
].filter(Boolean).join('\n')

/**
 * Theo người: bảng người × ngày giống lưới phân công. Ô = ca (N / S / C), PT = chỉ phụ trách, OT = chỉ Tăng ca,
 * P = nghỉ phép, chấm tím = có OT. Người trong đội không có việc vẫn hiện để thấy ai còn trống.
 */
export default function PersonView({ board, showOt, loading, onOpenCell }) {
  const today = useMemo(todayKey, [])
  const days = board?.days || []
  const people = board?.people || []

  const columns = [
    {
      title: 'Nhân viên',
      key: 'name',
      fixed: 'left',
      width: 190,
      className: 'assignment-col-name',
      render: (_, p) => (
        <div className="wsb-pv-name">
          <span>{p.full_name}</span>
          {p.employee_code ? <span className="wsb-pv-code">{p.employee_code}</span> : null}
        </div>
      ),
    },
    ...days.map((day) => {
      const colClass = dayColClass(day.date, today)
      return {
        title: <span title={day.holiday ? `Lễ: ${day.holiday}` : undefined}><DayLabel date={day.date} /></span>,
        key: day.date,
        width: 46,
        align: 'center',
        onHeaderCell: () => (colClass ? { className: colClass } : {}),
        onCell: () => (colClass ? { className: colClass } : {}),
        render: (_, p) => {
          const cell = p.cells?.[day.date]
          if (!cell) return <span className="assignment-shift-cell assignment-shift-cell--empty wsb-pv-cell">·</span>
          let label = '·'
          let cls = 'assignment-shift-cell--empty'
          if (cell.jobs && !cell.lead_only && cell.shift) {
            label = SHIFT_SHORT[cell.shift]
            cls = `assignment-shift-cell--${cell.shift}`
          } else if (cell.jobs && !cell.lead_only) {
            label = '✓'
            cls = 'assignment-shift-cell--full'
          } else if (cell.jobs && cell.ot_only) {
            label = 'OT'
            cls = 'wsb-pv-lead'
          } else if (cell.jobs) {
            label = 'PT'
            cls = 'wsb-pv-lead'
          } else if (cell.leave) {
            label = cell.leave === 'full' ? 'P' : '½P'
            cls = 'wsb-pv-leave'
          }
          const hasOt = showOt && cell.ot_hours > 0
          return (
            <Tooltip title={<div style={{ whiteSpace: 'pre-line' }}>{cellTip(cell, showOt)}</div>}>
              <button
                type="button"
                className={`assignment-shift-cell ${cls} wsb-pv-cell${hasOt ? ' has-ot' : ''}${cell.leave && cell.jobs ? ' has-leave' : ''}`}
                disabled={!cell.jobs}
                onClick={() => onOpenCell(p, day)}
              >
                {label}
              </button>
            </Tooltip>
          )
        },
      }
    }),
    {
      title: 'Công',
      key: 'work_days',
      fixed: 'right',
      width: 56,
      align: 'center',
      render: (_, p) => (p.work_days ? String(p.work_days).replace('.', ',') : <span className="wsb-muted">0</span>),
    },
    ...(showOt ? [{
      title: 'OT',
      key: 'ot',
      fixed: 'right',
      width: 56,
      align: 'center',
      render: (_, p) => (p.ot_hours ? `${fmtHours(p.ot_hours)}h` : <span className="wsb-muted">—</span>),
    }] : []),
  ]

  return (
    <Table
      className="assignment-daily-staffing-table wsb-person-table"
      size="small"
      bordered
      loading={loading}
      rowKey="user_id"
      columns={columns}
      dataSource={people}
      pagination={false}
      scroll={{ x: 190 + days.length * 46 + 56 + (showOt ? 56 : 0) }}
      locale={{ emptyText: 'Không có nhân viên' }}
    />
  )
}
