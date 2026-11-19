import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Popconfirm, Select, Space, Table, Tooltip } from 'antd'
import { AimOutlined, CopyOutlined, DeleteOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  allowedShiftsForWorkDate,
  enumerateTaskDates,
  fitCheckedToWindow,
  getCellShift,
  nextShiftInCycle,
  shiftWindowHint,
  SHIFT_LABEL_SHORT,
  weightFromShift,
} from '../staffingUtils'
import './assignmentDailyStaffing.css'
import { shiftsOverlap, useStaffingBusy } from '../useStaffingBusy'
import {
  dayColClass, DayLabel, dayInfo, dayTitle, ShiftLegend, todayKey, useScrollToToday,
} from './staffingGridParts'
import useOtGrid from '../../../components/otPlan/useOtGrid'
import { useWorkCalendar } from '../../../utils/workCalendar'

const BUSY_SHIFT_LABEL = { full: 'cả ngày', am: 'sáng', pm: 'chiều' }

const BusyTip = ({ jobs, clash }) => (
  <div style={{ fontSize: 12 }}>
    <strong>{clash ? 'Trùng lịch — đã có việc cùng ca:' : 'Đã có việc khác ngày này:'}</strong>
    {jobs.map((j, i) => (
      <div key={`${j.kind}-${j.id}-${i}`}>
        {j.kind_label}: {j.title} ({BUSY_SHIFT_LABEL[j.shift] || j.shift})
      </div>
    ))}
  </div>
)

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
  /** "userId|YYYY-MM-DD" → việc khác cùng ngày (useStaffingBusy) — tùy chọn */
  busyMap = null,
  /**
   * { exclude: { kind, id } | null } — lưới tự tải «người bận việc khác» cho các dòng đang hiện
   * (GET /staffing-busy/), bỏ chính phiếu đang sửa. Bỏ qua khi đã truyền busyMap.
   */
  busyCheck = null,
  /** { sourceType, sourceId } — phiếu đã lưu: bật ô Tăng ca (OT) trên lưới (đặc tả OT mục 6) */
  otSource = null,
}) => {
  const [extraUserIds, setExtraUserIds] = useState([])
  const [removedUserIds, setRemovedUserIds] = useState([])

  const dateColumns = useMemo(
    () => enumerateTaskDates(startDate, endDate || startDate),
    [startDate, endDate],
  )
  const today = useMemo(todayKey, [])
  const { wrapRef, hasToday, scrollToToday } = useScrollToToday(dateColumns, today)

  // Ca phải nằm trong khung giờ của việc (ngày đầu / cuối) — staffingUtils.allowedShiftsForWorkDate
  const rangeEnd = endDate || startDate
  // Mốc ca S / C + ngày lễ theo Cài đặt OT (utils/workCalendar) — tải xong thì tính lại
  const calendarVersion = useWorkCalendar(startDate)
  const windowKey = `${startDate ? dayjs(startDate).valueOf() : ''}|${rangeEnd ? dayjs(rangeEnd).valueOf() : ''}|${calendarVersion}`
  const limitHints = useMemo(
    () => Object.fromEntries(
      dateColumns
        .map((d) => [d, shiftWindowHint(d, startDate, rangeEnd)])
        .filter(([, hint]) => hint),
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dateColumns, windowKey],
  )
  const [fittedCount, setFittedCount] = useState(0)
  useEffect(() => {
    // Đổi giờ của việc / sao chép ngày → ô không còn hợp lệ được đưa về ca hợp lệ gần nhất
    if (!canEdit || !startDate || !checked) return
    const { next, changed } = fitCheckedToWindow(checked, startDate, rangeEnd)
    if (changed) {
      onChange?.(next)
      setFittedCount((n) => n + changed)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, windowKey, canEdit])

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

  const loadedBusy = useStaffingBusy({
    userIds: rowUserIds,
    startDate,
    endDate: rangeEnd,
    exclude: busyCheck?.exclude || null,
    enabled: Boolean(busyCheck) && !busyMap,
  })
  const busy = busyMap || (busyCheck ? loadedBusy : null)

  const nameOf = (userId) => {
    const uid = Number(userId)
    const u = usersById[uid]
    return u?.full_name || u?.username || nameById?.[uid] || nameById?.[userId] || `#${userId}`
  }

  const ot = useOtGrid({
    source: otSource,
    from: dateColumns[0],
    to: dateColumns[dateColumns.length - 1],
    rowUserIds,
    nameOf,
    jobEnd: endDate || startDate,
    shiftLabelOf: (uid, d) => {
      const shift = getCellShift(checked, uid, d)
      return shift ? SHIFT_LABEL_SHORT[shift] : ''
    },
  })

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
      // Bỏ qua ca nằm ngoài khung giờ của việc (vd. việc kết thúc 11:00 → chỉ trống ↔ S)
      const allowed = allowedShiftsForWorkDate(dateStr, startDate, rangeEnd)
      let upcoming = nextShiftInCycle(current)
      while (upcoming && !allowed.has(upcoming)) upcoming = nextShiftInCycle(upcoming)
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
      const { sunday } = dayInfo(d, today)
      const colClass = dayColClass(d, today)
      return {
        title: (
          <span
            className={limitHints[d] ? 'assignment-day--limited' : undefined}
            title={[dayTitle(d, today), limitHints[d]].filter(Boolean).join(' · ') || undefined}
          >
            <DayLabel date={d} />
          </span>
        ),
        key: d,
        width: 46,
        align: 'center',
        onHeaderCell: () => (colClass ? { className: colClass } : {}),
        onCell: () => (colClass ? { className: colClass } : {}),
        render: (_, row) => {
          const shift = getCellShift(checked, row.userId, d)
          const label = shift ? SHIFT_LABEL_SHORT[shift] : '·'
          const jobs = busy?.[`${row.userId}|${d}`] || null
          // Ô có ca và chồng ca việc khác = trùng (viền cam); ô trống nhưng người đó bận = chấm báo trước
          const clash = Boolean(shift && jobs?.some((j) => shiftsOverlap(shift, j.shift)))
          const busyEmpty = Boolean(!shift && jobs?.length)
          const button = (
            <button
              type="button"
              className={`assignment-shift-cell assignment-shift-cell--${shift || 'empty'}${sunday ? ' assignment-shift-cell--sunday' : ''}${clash ? ' assignment-shift-cell--conflict' : ''}${busyEmpty ? ' assignment-shift-cell--busy' : ''}`}
              title={!jobs ? ([dayTitle(d, today), limitHints[d]].filter(Boolean).join(' · ') || undefined) : undefined}
              disabled={!canEdit}
              onClick={() => cycleCell(row.userId, d)}
            >
              {label}
            </button>
          )
          const cellEl = jobs?.length ? <Tooltip title={<BusyTip jobs={jobs} clash={clash} />}>{button}</Tooltip> : button
          return ot.wrapCell(row.userId, d, shift, cellEl)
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
              <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa nhân viên khỏi lưới" />
            </Popconfirm>
          ),
        }]
      : []),
  ]

  const dataSource = rowUserIds.map((userId) => ({ key: userId, userId }))

  const clashCount = busy
    ? rowUserIds.reduce((sum, uid) => sum + dateColumns.filter((d) => {
        const shift = getCellShift(checked, uid, d)
        return shift && (busy[`${uid}|${d}`] || []).some((j) => shiftsOverlap(shift, j.shift))
      }).length, 0)
    : 0

  const totalPersonDays = Math.round(
    Object.values(dailyTotals).reduce((sum, t) => sum + (t.personDays || 0), 0) * 100,
  ) / 100

  return (
    <div className="assignment-daily-staffing" ref={wrapRef}>
      <div className="assignment-daily-staffing-header">
        <div className="assignment-daily-staffing-heading">
          <div className="assignment-daily-staffing-title">Phân công theo ngày</div>
          <div className="assignment-daily-staffing-meta">
            {dayjs(startDate).format('DD/MM/YYYY')}
            {' – '}
            {dayjs(endDate || startDate).format('DD/MM/YYYY')}
            <span className="assignment-daily-staffing-meta__sep">·</span>
            {dateColumns.length} ngày
            <span className="assignment-daily-staffing-meta__sep">·</span>
            {rowUserIds.length} người
            <span className="assignment-daily-staffing-meta__sep">·</span>
            {totalPersonDays} ngày công
          </div>
        </div>
        <Space size={6} wrap>
          {hasToday && dateColumns.length > 1 && (
            <Button size="small" icon={<AimOutlined />} onClick={() => scrollToToday()}>
              Hôm nay
            </Button>
          )}
          {canEdit && dateColumns.length > 1 && (
            <Button size="small" icon={<CopyOutlined />} onClick={copyFromPreviousDay}>
              Sao chép ngày trước
            </Button>
          )}
          {ot.toolbar}
        </Space>
      </div>

      {fittedCount > 0 && (
        <Alert
          type="info"
          showIcon
          closable
          onClose={() => setFittedCount(0)}
          style={{ marginBottom: 8 }}
          message={`Đã chỉnh ${fittedCount} ô cho khớp giờ bắt đầu / kết thúc của việc — kiểm tra lại trước khi lưu`}
        />
      )}
      {clashCount > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 8 }}
          message={`${clashCount} ô trùng lịch với việc khác cùng ca (viền cam) — rê chuột để xem việc đó`}
        />
      )}
      <Table
        className="assignment-daily-staffing-table"
        size="small"
        bordered
        pagination={false}
        scroll={{ x: 160 + dateColumns.length * 46 + (canEdit ? 40 : 0), y: 260 }}
        columns={columns}
        dataSource={dataSource}
        locale={{ emptyText: canEdit ? 'Chưa có nhân viên — thêm ở ô bên dưới' : 'Chưa phân công nhân viên' }}
        summary={() => (
          <Table.Summary fixed>
            <Table.Summary.Row className="assignment-staffing-total-row">
              <Table.Summary.Cell index={0} className="assignment-col-name">
                <span className="assignment-staffing-total-label" title="Số người / số ngày công trong ngày">
                  Người / công
                </span>
              </Table.Summary.Cell>
              {dateColumns.map((d, i) => {
                const headcount = dailyTotals[d]?.headcount || 0
                return (
                  <Table.Summary.Cell
                    key={d}
                    index={i + 1}
                    align="center"
                    className={dayColClass(d, today)}
                  >
                    <span className={`assignment-staffing-total${headcount ? '' : ' is-zero'}`} title={dayTitle(d, today)}>
                      {headcount}
                      <span className="assignment-staffing-total__days">/{dailyTotals[d]?.personDays || 0}</span>
                    </span>
                  </Table.Summary.Cell>
                )
              })}
              {canEdit ? <Table.Summary.Cell index={dateColumns.length + 1} /> : null}
            </Table.Summary.Row>
          </Table.Summary>
        )}
      />

      {Object.keys(limitHints).length > 0 && (
        <div className="assignment-staffing-limits">
          {Object.entries(limitHints).map(([d, hint]) => (
            <div key={d}>
              <strong>{dayjs(d).format('DD/MM')}:</strong> {hint}
            </div>
          ))}
        </div>
      )}

      <div className="assignment-daily-staffing-footer">
        {canEdit && (
          <Select
            showSearch
            value={null}
            placeholder="+ Thêm nhân viên"
            className="assignment-daily-staffing-add"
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
                // Hàng NV mới: các ô ngày để trống — user tự chọn ca (N/S/C)
                setChecked((prev) => {
                  const next = new Map(prev)
                  next.set(Number(id), new Map())
                  return next
                })
              }
            }}
          />
        )}
        <ShiftLegend canEdit={canEdit} extra={ot.legend} />
      </div>
      {ot.modals}
    </div>
  )
}

export default AssignmentDailyStaffingGrid
