import { useMemo, useState } from 'react'
import { Alert, Button, Popconfirm, Select, Space, Table } from 'antd'
import { CopyOutlined, DeleteOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  enumerateTaskDates,
  getCellShift,
  nextShiftInCycle,
  SHIFT_LABEL_SHORT,
  weightFromShift,
} from '../staffingUtils'
import './assignmentDailyStaffing.css'

const fmtDayHeader = (d) => dayjs(d).format('DD/MM')
const isSundayDate = (d) => dayjs(d).day() === 0

/**
 * Lưới phân công NV theo ngày — controlled.
 * checked: Map<userId, Map<dateStr, shift>>  shift = am|pm|full
 */
const AssignmentDailyStaffingGrid = ({
  startDate,
  endDate,
  users = [],
  /** @type {Record<number|string, string>} tên dự phòng khi user không còn trong pool active */
  nameById = {},
  checked,
  onChange,
  canEdit = true,
}) => {
  const [extraUserIds, setExtraUserIds] = useState([])
  const [removedUserIds, setRemovedUserIds] = useState([])

  const dateColumns = useMemo(
    () => enumerateTaskDates(startDate, endDate || startDate),
    [startDate, endDate],
  )

  const usersById = useMemo(
    () => Object.fromEntries(
      (users || [])
        .filter((u) => u?.id != null)
        .map((u) => [Number(u.id), u]),
    ),
    [users],
  )

  const setChecked = (updater) => {
    const next = typeof updater === 'function' ? updater(checked || new Map()) : updater
    onChange?.(next)
  }

  const removeUserFromGrid = (userId) => {
    setRemovedUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]))
    setExtraUserIds((prev) => prev.filter((id) => id !== userId))
    setChecked((prev) => {
      const next = new Map(prev)
      next.delete(userId)
      return next
    })
  }

  const rowUserIds = useMemo(() => {
    const removed = new Set(removedUserIds)
    const ids = new Set(extraUserIds.filter((id) => !removed.has(id)))
    ;(checked || new Map()).forEach((_, uid) => {
      if (!removed.has(Number(uid))) ids.add(Number(uid))
    })
    return Array.from(ids).sort((a, b) => a - b)
  }, [checked, extraUserIds, removedUserIds])

  const getRowMap = (checkedMap, userId) => {
    const id = Number(userId)
    return checkedMap?.get(id) ?? checkedMap?.get(userId) ?? null
  }

  const cycleCell = (userId, dateStr) => {
    if (!canEdit) return
    const id = Number(userId)
    // Giữ hàng NV trên lưới kể cả khi xóa hết ca — chỉ nút Xóa mới bỏ NV.
    setExtraUserIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    setChecked((prev) => {
      const next = new Map(prev)
      const row = new Map(getRowMap(next, id) || [])
      const current = row.get(dateStr) || null
      const upcoming = nextShiftInCycle(current)
      if (!upcoming) row.delete(dateStr)
      else row.set(dateStr, upcoming)
      // Xóa key cũ (string) nếu có để tránh lệch id
      next.delete(userId)
      next.set(id, row)
      return next
    })
  }

  const copyFromPreviousDay = () => {
    if (!canEdit || dateColumns.length < 2) return
    setChecked((prev) => {
      const next = new Map(prev)
      for (let i = 1; i < dateColumns.length; i += 1) {
        const prevDate = dateColumns[i - 1]
        const curDate = dateColumns[i]
        rowUserIds.forEach((uid) => {
          const shift = getCellShift(next, uid, prevDate)
          if (!shift) return
          if (!next.has(uid)) next.set(uid, new Map())
          next.get(uid).set(curDate, shift)
        })
      }
      return next
    })
  }

  const dailyTotals = useMemo(() => {
    const totals = {}
    dateColumns.forEach((d) => {
      let headcount = 0
      let personDays = 0
      rowUserIds.forEach((uid) => {
        const shift = getCellShift(checked, uid, d)
        if (!shift) return
        headcount += 1
        personDays += weightFromShift(shift)
      })
      totals[d] = { headcount, personDays: Math.round(personDays * 100) / 100 }
    })
    return totals
  }, [dateColumns, rowUserIds, checked])

  // Chỉ NV còn trong pool active — không đưa ghost / đã nghỉ vào dropdown thêm
  const addableUsers = (users || []).filter((u) => {
    if (u?.id == null || u.is_terminated) return false
    return !rowUserIds.includes(Number(u.id))
  })

  if (!startDate) {
    return (
      <Alert
        type="info"
        showIcon
        message="Chọn ngày bắt đầu để lập phân công theo ngày"
        style={{ marginTop: 8 }}
      />
    )
  }

  if (!dateColumns.length) {
    return (
      <Alert
        type="warning"
        showIcon
        message="Khoảng ngày không hợp lệ"
        description="Ngày kết thúc phải sau hoặc bằng ngày bắt đầu."
        style={{ marginTop: 8 }}
      />
    )
  }

  const columns = [
    {
      title: 'Nhân viên',
      dataIndex: 'userId',
      key: 'user',
      fixed: 'left',
      width: 150,
      render: (userId) => {
        const uid = Number(userId)
        const u = usersById[uid]
        const code = u?.employee_code ? ` [${u.employee_code}]` : ''
        const base =
          u?.full_name ||
          u?.username ||
          nameById?.[uid] ||
          nameById?.[userId] ||
          `#${userId}`
        return `${base}${code}`
      },
    },
    ...dateColumns.map((d) => {
      const sunday = isSundayDate(d)
      return {
        title: (
          <span className={sunday ? 'assignment-day-header assignment-day-header--sunday' : undefined} title={sunday ? 'Chủ nhật' : undefined}>
            {fmtDayHeader(d)}
          </span>
        ),
        key: d,
        width: 44,
        align: 'center',
        onHeaderCell: () => (sunday ? { className: 'assignment-col-sunday' } : {}),
        onCell: () => (sunday ? { className: 'assignment-col-sunday' } : {}),
        render: (_, row) => {
          const shift = getCellShift(checked, row.userId, d)
          const label = shift ? SHIFT_LABEL_SHORT[shift] : '·'
          return (
            <button
              type="button"
              className={`assignment-shift-cell assignment-shift-cell--${shift || 'empty'}${sunday ? ' assignment-shift-cell--sunday' : ''}`}
              title={sunday ? 'Chủ nhật' : undefined}
              disabled={!canEdit}
              onClick={() => cycleCell(row.userId, d)}
            >
              {label}
            </button>
          )
        },
      }
    }),
    ...(canEdit
      ? [{
          title: '',
          key: 'actions',
          fixed: 'right',
          width: 40,
          align: 'center',
          render: (_, row) => (
            <Popconfirm
              title="Xóa nhân viên khỏi lưới?"
              onConfirm={() => removeUserFromGrid(row.userId)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} />
            </Popconfirm>
          ),
        }]
      : []),
  ]

  const dataSource = rowUserIds.map((userId) => ({ key: userId, userId }))

  return (
    <div className="assignment-daily-staffing">
      <div className="assignment-daily-staffing-header">
        <div className="assignment-daily-staffing-title">Phân công theo ngày</div>
        <div className="assignment-daily-staffing-meta">
          {dayjs(startDate).format('DD/MM/YYYY')}
          {' — '}
          {dayjs(endDate || startDate).format('DD/MM/YYYY')}
        </div>
        {canEdit && dateColumns.length > 1 && (
          <Space>
            <Button size="small" icon={<CopyOutlined />} onClick={copyFromPreviousDay}>
              Sao chép ngày trước
            </Button>
          </Space>
        )}
      </div>

      <Table
        className="assignment-daily-staffing-table"
        size="small"
        bordered
        pagination={false}
        scroll={{ x: 150 + dateColumns.length * 44 + (canEdit ? 40 : 0), y: 220 }}
        columns={columns}
        dataSource={dataSource}
        locale={{ emptyText: 'Thêm nhân viên vào lưới bên dưới' }}
        summary={() => (
          <Table.Summary fixed>
            <Table.Summary.Row>
              <Table.Summary.Cell index={0}>
                <strong>Tổng NS / NC</strong>
              </Table.Summary.Cell>
              {dateColumns.map((d, i) => {
                const sunday = isSundayDate(d)
                return (
                  <Table.Summary.Cell
                    key={d}
                    index={i + 1}
                    align="center"
                    className={sunday ? 'assignment-col-sunday' : undefined}
                  >
                    <strong className={sunday ? 'assignment-day-header--sunday' : undefined} title={sunday ? 'Chủ nhật' : undefined}>
                      {dailyTotals[d]?.headcount || 0}
                      <span style={{ opacity: 0.65, fontWeight: 500 }}>
                        /{dailyTotals[d]?.personDays || 0}
                      </span>
                    </strong>
                  </Table.Summary.Cell>
                )
              })}
              {canEdit ? <Table.Summary.Cell index={dateColumns.length + 1} /> : null}
            </Table.Summary.Row>
          </Table.Summary>
        )}
      />

      {canEdit && (
        <div className="assignment-daily-staffing-add">
          <Select
            showSearch
            allowClear
            placeholder="+ Thêm nhân viên"
            style={{ width: '100%', maxWidth: 320 }}
            optionFilterProp="label"
            options={addableUsers.map((u) => {
              const code = u.employee_code ? ` [${u.employee_code}]` : ''
              return {
                value: u.id,
                label: `${u.full_name || u.username || ''}${code}`.trim(),
              }
            })}
            filterOption={(input, option) =>
              (option?.label || '').toLowerCase().includes(input.toLowerCase().trim())
            }
            onChange={(id) => {
              if (id && !extraUserIds.includes(id) && !rowUserIds.includes(id)) {
                setRemovedUserIds((prev) => prev.filter((x) => x !== id))
                setExtraUserIds((prev) => [...prev, id])
                // Hàng NV mới: các ô ngày để trống — user tự chọn ca (F/S/C)
                setChecked((prev) => {
                  const next = new Map(prev)
                  next.set(Number(id), new Map())
                  return next
                })
              }
            }}
          />
        </div>
      )}
    </div>
  )
}

export default AssignmentDailyStaffingGrid
