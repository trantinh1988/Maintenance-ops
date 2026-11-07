import { memo, useState } from 'react'
import { Select, message } from 'antd'
import api, { getApiErrorMessage } from '../../../../utils/api'
import { STATUS_CONFIG, STATUS_OPTIONS, CELL_BOX, cellWeights } from './constants'

const { Option } = Select

/** Lazy Select — chỉ mount khi click ô */
const AttendanceCell = memo(function AttendanceCell({
  ts, day, employeeId, year, month, isSunday, readOnly = false, onCellChange, compLeft = 0, compNeed,
}) {
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(false)

  const status = ts?.status
  const cfg = STATUS_CONFIG[status]

  // Chủ nhật trống → không chỉnh sửa (giống UI cũ)
  if (isSunday && !ts) {
    return (
      <div
        style={{
          ...CELL_BOX,
          background: '#fff1f0',
          border: '1px solid #e8e8e8',
          cursor: 'default',
          color: '#ffccc7',
          fontSize: 11,
        }}
        title="Chủ nhật"
      >
        CN
      </div>
    )
  }

  const handleChange = async (newStatus) => {
    if (newStatus === status) {
      setEditing(false)
      return
    }
    setLoading(true)
    try {
      let res
      if (ts?.id) {
        res = await api.patch(`/hr/timesheets/${ts.id}/`, { status: newStatus, source: 'MANUAL' })
      } else {
        res = await api.post('/hr/timesheets/', {
          employee: employeeId, year, month, day, status: newStatus, source: 'MANUAL',
        })
      }
      onCellChange?.(res.data)
      setEditing(false)
    } catch (err) {
      message.error(getApiErrorMessage(err, ts?.id ? 'Lỗi cập nhật ô công' : 'Lỗi tạo ô công'))
    } finally {
      setLoading(false)
    }
  }

  if (editing) {
    return (
      <div
        style={{
          ...CELL_BOX,
          background: cfg ? cfg.bg : '#fafafa',
          border: `1px solid ${cfg ? cfg.border : '#e8e8e8'}`,
          color: cfg ? cfg.color : '#ccc',
        }}
      >
        <Select
          size="small"
          autoFocus
          open
          value={status || null}
          onChange={handleChange}
          onDropdownVisibleChange={(visible) => {
            if (!visible) setEditing(false)
          }}
          loading={loading}
          bordered={false}
          placeholder="–"
          style={{ width: 44, fontSize: 13, fontWeight: 700, color: cfg?.color }}
          dropdownStyle={{ minWidth: 200 }}
          popupMatchSelectWidth={false}
        >
          {STATUS_OPTIONS.filter((o) => {
            // B / BS / BC chỉ hiện khi còn đủ giờ OT cho đúng ca đó của ngày này (giờ ca ÷ hệ số; ngày không có
            // giờ hành chính thì không có) — ô đang là nghỉ bù thì trả lại phần của nó trước khi so
            if (!cellWeights(o.value).comp) return true
            if (o.value === status) return true
            const need = compNeed?.[o.value]
            return Boolean(need) && need <= compLeft + (compNeed?.[status] || 0)
          }).map(o => (
            <Option key={o.value} value={o.value}>
              <span style={{ fontWeight: 700, color: STATUS_CONFIG[o.value].color }}>
                {STATUS_CONFIG[o.value].label}
              </span>
              <span style={{ fontSize: 11, color: '#666', marginLeft: 6 }}>
                {STATUS_CONFIG[o.value].title}
              </span>
            </Option>
          ))}
        </Select>
      </div>
    )
  }

  if (readOnly) {
    return (
      <div
        style={{
          ...CELL_BOX,
          background: cfg ? cfg.bg : '#fafafa',
          border: `1px solid ${cfg ? cfg.border : '#e8e8e8'}`,
          color: cfg ? cfg.color : '#ccc',
        }}
        title={cfg ? cfg.title : 'Chưa chấm'}
      >
        {cfg ? cfg.label : '–'}
      </div>
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          setEditing(true)
        }
      }}
      style={{
        ...CELL_BOX,
        background: cfg ? cfg.bg : '#fafafa',
        border: `1px solid ${cfg ? cfg.border : '#e8e8e8'}`,
        cursor: 'pointer',
        color: cfg ? cfg.color : '#ccc',
      }}
      title={cfg ? cfg.title : 'Chưa chấm'}
    >
      {cfg ? cfg.label : '–'}
    </div>
  )
})

export default AttendanceCell
